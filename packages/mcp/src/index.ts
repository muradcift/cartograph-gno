#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCartographMcpServer } from "./server.js";

async function main(): Promise<void> {
  const server = createCartographMcpServer(process.env.CARTOGRAPH_RPC_URL);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Cartograph MCP server listening on stdio (6 onyx-1 tools ready)");
}

main().catch((err) => {
  console.error("MCP server fatal error:", err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
