#!/usr/bin/env node
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { KonzertmeisterClient } from "./client.js";
import { createServer } from "./server.js";

// Resolved relative to this file so it works from any working directory.
// Variables already set in the environment take precedence.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const client = new KonzertmeisterClient(process.env.KM_API_KEY, process.env.KM_BASE_URL || undefined);
const enableWrite = process.env.KM_ENABLE_WRITE === "true";

// stdout carries the MCP protocol, so log to stderr only.
serveStdio(() => createServer(client, enableWrite));
console.error(`Konzertmeister MCP server running (write tools ${enableWrite ? "enabled" : "disabled"})`);
