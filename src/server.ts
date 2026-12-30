import { McpServer } from "@modelcontextprotocol/server";
import type { KonzertmeisterClient } from "./client.js";
import { registerAppointmentTools } from "./tools/appointments.js";
import { registerMemberTools } from "./tools/members.js";

export function createServer(client: KonzertmeisterClient, enableWrite: boolean): McpServer {
  const server = new McpServer({ name: "konzertmeister", version: "0.1.0" });
  registerAppointmentTools(server, client, enableWrite);
  registerMemberTools(server, client, enableWrite);
  return server;
}
