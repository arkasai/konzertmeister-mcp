import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMockApi, MOCK_API_KEY } from "../mock/api.mjs";

const requests = [];
let api;

before(async () => {
  api = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, key: req.headers["x-km-org-api-key"], body });

    if (req.url === "/api/v4/org/m2m/appointments") {
      res.end(JSON.stringify([{ id: 1, org: { id: 2, name: "Band", token: "secret" }, privateLinkURL: "x" }]));
    } else if (req.url === "/api/v4/org/m2m/addmember") {
      res.end();
    } else {
      res.writeHead(401).end("bad key");
    }
  }).listen(0, "127.0.0.1");
  await once(api, "listening");
});

after(() => api.close());

const approve = { action: "accept", content: { confirm: true } };

async function connect(
  t,
  enableWrite,
  { baseUrl = `http://127.0.0.1:${api.address().port}`, apiKey = "test-key", answer = approve } = {},
) {
  // answer === null stands for a client that cannot ask the user.
  const client = new Client(
    { name: "test", version: "1.0.0" },
    { capabilities: answer ? { elicitation: {} } : {} },
  );
  if (answer) client.setRequestHandler("elicitation/create", async () => answer);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
      // Explicit values keep a developer's .env from leaking into the test.
      env: {
        KM_API_KEY: apiKey,
        KM_BASE_URL: baseUrl,
        KM_ENABLE_WRITE: String(enableWrite),
      },
      stderr: "ignore",
    }),
  );
  t.after(() => client.close());
  return client;
}

test("write tools are only offered when enabled", async (t) => {
  const names = async (enableWrite) => {
    const { tools } = await (await connect(t, enableWrite)).listTools();
    return tools.map((tool) => tool.name).sort();
  };
  const readTools = ["get_appointment_attendances", "get_appointment_replies", "list_appointments", "list_members"];

  assert.deepEqual(await names(false), readTools);
  assert.deepEqual(await names(true), [...readTools, "add_member", "create_appointment", "update_member"].sort());
});

test("list_appointments sends the key and type ids and strips sensitive fields", async (t) => {
  const client = await connect(t, false);
  const result = await client.callTool({ name: "list_appointments", arguments: { types: ["performance"] } });

  assert.equal(requests.at(-1).key, "test-key");
  assert.deepEqual(JSON.parse(requests.at(-1).body), { page: 0, typeIds: [2] });
  assert.deepEqual(JSON.parse(result.content[0].text), [{ id: 1, org: { id: 2, name: "Band" } }]);
});

test("add_member accepts the API's empty response", async (t) => {
  const client = await connect(t, true);
  const result = await client.callTool({ name: "add_member", arguments: { mail: "a@example.com" } });

  assert.notEqual(result.isError, true);
  assert.equal(requests.at(-1).url, "/api/v4/org/m2m/addmember");
});

test("nothing is written without the user's confirmation", async (t) => {
  const calls = [
    ["add_member", { mail: "a@example.com" }],
    ["update_member", { mail: "a@example.com" }],
    [
      "create_appointment",
      { appointmentTemplateExtId: "t", creatorMail: "a@example.com", startZoned: "2099-01-01T19:00:00+01:00" },
    ],
  ];
  const sent = requests.length;

  for (const answer of [{ action: "decline" }, { action: "accept", content: { confirm: false } }, null]) {
    const client = await connect(t, true, { answer });
    for (const [name, args] of calls) {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, true, `${name} with ${JSON.stringify(answer)}`);
    }
  }
  assert.equal(requests.length, sent);
});

test("changes made against the mock API can be read back", async (t) => {
  const mock = createMockApi().listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => mock.close());
  const baseUrl = `http://127.0.0.1:${mock.address().port}`;
  const client = await connect(t, true, { baseUrl, apiKey: MOCK_API_KEY });
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };

  await call("add_member", { mail: "new@example.com", firstname: "Nina" });
  await call("update_member", { mail: "new@example.com", lastname: "Neu" });
  const added = (await call("list_members")).find((m) => m.mail === "new@example.com");
  assert.equal(`${added.firstname} ${added.lastname}`, "Nina Neu");

  const created = await call("create_appointment", {
    appointmentTemplateExtId: "tpl-rehearsal",
    creatorMail: "anna@example.com",
    startZoned: "2099-01-01T19:00:00+01:00",
  });
  const upcoming = await call("list_appointments", { types: ["rehearsal"] });
  assert.equal(upcoming.at(-1).id, created.id);
});

test("API errors are reported as tool errors", async (t) => {
  const client = await connect(t, false);
  const result = await client.callTool({ name: "list_members" });

  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /401 bad key/);
});
