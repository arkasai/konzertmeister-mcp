# Architecture

How the Konzertmeister MCP server works. For setup and usage, see the [README](README.md).

## Overview

The server is a local Node.js process that translates MCP tool calls into Konzertmeister REST requests. The MCP client
(VS Code or MCP Inspector) starts it and exchanges JSON-RPC messages with it over stdin and stdout. It opens no network
port and keeps no data between calls.

```mermaid
flowchart LR
    Model[AI model] <--> Client[MCP client<br>VS Code / Inspector]
    Client <-- "JSON-RPC over stdio" --> Server[MCP server<br>dist/index.js]
    Server <-- "HTTPS + API key" --> API[Konzertmeister API]
    Env[.env / environment] -.-> Server
```

The AI model never contacts the API and is never sent the API key by the server.

## Modules

| File | Responsibility |
| --- | --- |
| [`src/index.ts`](src/index.ts) | Entry point: loads configuration, creates the API client, serves MCP over stdio |
| [`src/server.ts`](src/server.ts) | Creates the `McpServer` and registers the tool groups |
| [`src/tools/appointments.ts`](src/tools/appointments.ts) | Appointment, reply and attendance tools |
| [`src/tools/members.ts`](src/tools/members.ts) | Member tools |
| [`src/tools/common.ts`](src/tools/common.ts) | Shared input types, annotations, result formatting and write confirmation |
| [`src/client.ts`](src/client.ts) | HTTP access to the API |
| [`src/sanitize.ts`](src/sanitize.ts) | Removes sensitive fields from responses |

The MCP protocol is handled by the official SDK (`@modelcontextprotocol/server`), and tool inputs are described with
`zod` schemas.

## Startup

1. `index.ts` loads `.env` from the project folder, if present. Variables already set in the environment win.
2. It creates the API client. A base URL that is not HTTPS is rejected, except for `localhost` and `127.0.0.1`.
3. It starts serving on stdio and registers the tools. Write tools are registered only if `KM_ENABLE_WRITE=true`.

A missing API key does not stop the server: tools are listed, and each call returns an explanatory error.

Logs go to stderr because stdout carries the protocol.

## A tool call

```mermaid
sequenceDiagram
    participant C as MCP client
    participant S as Tool handler
    participant K as API client
    participant A as Konzertmeister API
    C->>S: tools/call list_appointments
    Note over S: SDK has validated the arguments
    S->>K: post(path, filter)
    K->>A: POST with X-KM-ORG-API-KEY
    A-->>K: JSON
    K-->>S: parsed response
    Note over S: sanitize
    S-->>C: result as JSON text
```

- **Validation:** arguments that do not match the schema are rejected before any request is sent.
- **Translation:** handlers adapt inputs where useful, for example type names such as `rehearsal` become the API's
  numeric `typeIds`.
- **Errors:** HTTP errors, timeouts (30 s) and a missing key become tool results with `isError: true`, so the agent can
  read the reason.

## Safety

| Measure | Where | Purpose |
| --- | --- | --- |
| Write tools are opt-in | tool registration | An agent cannot call a tool that was never registered |
| Tool annotations (`readOnlyHint`, `destructiveHint`) | tool definitions | Hints for the client's approval prompts, not enforced |
| Writes need confirmation by the user | `whenConfirmed` in `tools/common.ts` | The model cannot approve a change itself; clients without elicitation are refused |
| Results are marked as untrusted | `json` in `tools/common.ts` | Tells the model not to follow instructions in third-party text (advisory only) |
| Redirects are refused | `client.ts` | The API key is not forwarded to another host |
| Response filtering | `sanitize.ts` | Organisations are reduced to id and name; private links are dropped |

Member data such as names, e-mail addresses and phone numbers is **not** filtered and reaches the AI model. The filter
lists the fields to remove, so review it when the API adds new ones.

## Local testing

```mermaid
flowchart LR
    Tests[npm test] --> Server[MCP server]
    Inspector[npm run inspect] --> Server
    Server --> Mock[Mock API<br>mock/api.mjs]
```

`KM_BASE_URL` points the unchanged server at a local fake API. [`test/server.test.mjs`](test/server.test.mjs) drives the
built server over stdio like a real client. [`scripts/inspect.mjs`](scripts/inspect.mjs) starts the mock and MCP
Inspector together.

## Adding a tool

1. Check the operation in the [OpenAPI document](https://rest.konzertmeister.app/v3/api-docs/m2m).
2. Register it in a file under [`src/tools/`](src/tools), with an input schema and annotations. Put tools that change
   data behind `enableWrite` and wrap the API call in `whenConfirmed`.
3. Add the route to the mock API and cover new behaviour in the tests.
4. Extend the tool table in the README.
