# konzertmeister-mcp

> **Disclaimer:** This is an independent, unofficial project. It is **not** related to, affiliated with, endorsed by,
> sponsored by or supported by Konzertmeister (konzertmeister.app) or its operator in any way. The name
> "Konzertmeister" is used only to say which API this code connects to, and all rights to it remain with its owner.
> Please don't contact Konzertmeister for support with this code. You use it at your own risk.

A local [MCP](https://modelcontextprotocol.io) server (stdio) for the
[Konzertmeister API](https://konzertmeister.app/de/help/konzertmeister-api), so that AI agents in VS Code can work with
your association's appointments and members.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it works.

## Setup

Requires Node.js 22 or newer.

```sh
npm install
npm run build
cp .env.example .env   # then put your API key into .env
```

Create the API key in the Konzertmeister web app: association details > *Edit* > *Public API*. It requires the leader
role and is only shown once.

## Connect to VS Code

This repository contains [`.mcp.json`](.mcp.json), so the server is available when the folder is open. Run
**MCP: List Servers** from the Command Palette to start it, confirm that you trust it, and check its output.

To use it from any workspace, add it to `~/.copilot/mcp-config.json` with an absolute path:

```json
{
  "mcpServers": {
    "konzertmeister": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/konzertmeister-mcp/dist/index.js"],
      "tools": ["*"]
    }
  }
}
```

Then ask an agent, for example: *"Who has not replied yet for the next rehearsal?"*

## Tools

| Tool | API operation | Changes data |
| --- | --- | --- |
| `list_appointments` | `POST /api/v4/org/m2m/appointments` | no |
| `get_appointment_replies` | `GET /api/v4/att/m2m/{appId}` | no |
| `get_appointment_attendances` | `GET /api/v2/attreal/m2m/{appId}` | no |
| `list_members` | `GET /api/v4/org/m2m/members` | no |
| `create_appointment` | `POST /api/v4/app/m2m/create` | yes |
| `add_member` | `POST /api/v4/org/m2m/addmember` | yes |
| `update_member` | `POST /api/v4/org/m2m/updatemember` | yes |

The tools that change data are only registered with `KM_ENABLE_WRITE=true`. Note that `add_member` can send invitation
e-mails and that the API has no way to delete members or appointments.

Before each change the server asks you to confirm the values to be written. This needs an MCP client that supports
elicitation, such as VS Code. In other clients the write tools return an error and nothing is changed.

## Configuration

Set these in `.env` or in the environment of the server process.

| Variable | Default | Purpose |
| --- | --- | --- |
| `KM_API_KEY` | | API key, sent as `X-KM-ORG-API-KEY` |
| `KM_ENABLE_WRITE` | `false` | Enable tools that change data |
| `KM_BASE_URL` | `https://rest.konzertmeister.app` | API base URL |

## Security and privacy

- Tool results contain personal data of your members (names, e-mail addresses, phone numbers, addresses), which is
  passed to the AI model you use. Make sure your association allows this.
- `.env` is ignored by git, but agents with file access to this folder can read it. If that is a concern, provide
  `KM_API_KEY` through the environment instead.
- Organisation objects in responses are reduced to id and name, so tokens, billing data and private links are not
  forwarded.
- Names, comments and other free text can be written by third parties and could try to instruct the AI model. Results
  are marked as untrusted, which lowers but does not remove this risk. The confirmation protects changes made through
  this server, not other tools your agent has, so read what you approve.

## Test locally with MCP Inspector

[MCP Inspector](https://github.com/modelcontextprotocol/inspector) lets you call the tools by hand. These commands run
it against a [mock API](mock/api.mjs), so no API key is needed and the real backend is never contacted:

```sh
npm run inspect        # web UI: connect the server, then open the Tools tab

npm run inspect:cli -- --method tools/list
npm run inspect:cli -- --method tools/call --tool-name get_appointment_replies --tool-arg appointmentId=1002
```

- The write tools are enabled. Each request the server sends is logged in the terminal as `[mock] ...`.
- Try the write tools in the web UI, which shows the confirmation. The CLI cannot ask, so it refuses them.
- The mock data is made up and held in memory, so restarting resets it. Useful values: appointment ids `1001`–`1004`,
  template id `tpl-rehearsal`, member `anna@example.com`.
- The mock URL and key override anything in `.env`. Don't change them in the Inspector UI.
- Inspector needs Node.js 22.23.4+, 24.22.1+ or 26.12.1+.

To try the mock with an agent in VS Code, run `npm run mock`, set the following in `.env` and restart the server.
Remove both lines again to return to the real API.

```sh
KM_BASE_URL=http://127.0.0.1:4010
KM_API_KEY=mock-api-key
```

The mock follows the paths and field names of the OpenAPI document. Its error responses, page size (10) and validation
rules are assumptions, so still check important behaviour against the real API.

## Development

```sh
npm test    # builds, then runs the server against local fake APIs
```

The API reference is the [OpenAPI document](https://rest.konzertmeister.app/v3/api-docs/m2m). To add an operation,
register a tool in [`src/tools/`](src/tools).

The project [`.npmrc`](.npmrc) pins the public npm registry.
