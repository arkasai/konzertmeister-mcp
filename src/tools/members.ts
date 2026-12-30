import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { KonzertmeisterClient } from "../client.js";
import { dateTime, json, READ_ONLY, whenConfirmed } from "./common.js";

const memberProperty = z.object({
  propertyExtId: z.string().min(1).describe("External id of the data field (see list_members)"),
  valueString: z.string().optional(),
  valueNumber: z.number().optional(),
  valueDate: dateTime.optional(),
  valueBoolean: z.boolean().optional(),
});

const member = z.object({
  mail: z.email().describe("E-mail address identifying the person"),
  firstname: z.string().optional(),
  lastname: z.string().optional(),
  mobilePhone: z.string().optional(),
  properties: z.array(memberProperty).optional().describe("Data fields to set"),
});

export function registerMemberTools(server: McpServer, client: KonzertmeisterClient, enableWrite: boolean): void {
  server.registerTool(
    "list_members",
    {
      title: "List members",
      description: "List all members of the association with contact data, sub-groups and data fields.",
      annotations: READ_ONLY,
    },
    async () => json(await client.get("/api/v4/org/m2m/members")),
  );

  if (!enableWrite) return;

  server.registerTool(
    "add_member",
    {
      title: "Add member",
      description:
        "Add a person to the association. If no account exists for the e-mail address, an invitation e-mail is sent. The API cannot remove members again.",
      inputSchema: member,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async (input, ctx) =>
      whenConfirmed(ctx, "Add this member", input, async () => {
        await client.post("/api/v4/org/m2m/addmember", input);
        return json({ success: true, mail: input.mail });
      }),
  );

  server.registerTool(
    "update_member",
    {
      title: "Update member",
      description:
        "Update the data of an existing member, identified by e-mail address. First and last name can only be changed while the account is not signed up.",
      inputSchema: member,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (input, ctx) =>
      whenConfirmed(ctx, "Update this member", input, async () => {
        await client.post("/api/v4/org/m2m/updatemember", input);
        return json({ success: true, mail: input.mail });
      }),
  );
}
