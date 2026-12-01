import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCartographMcpServer } from "./server.js";

const EXPECTED_TOOLS = [
  "list_onyx_paths",
  "inspect_realm_abi",
  "analyze_realm_security",
  "trace_dependency_graph",
  "preview_gnoweb_render",
  "generate_registry_seed",
];

function extractText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as Array<{ type: string; text?: string }>;
  return content
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text!)
    .join("\n");
}

async function runSmokeTest(): Promise<void> {
  const server = createCartographMcpServer();
  const client = new Client({
    name: "cartograph-smoke-client",
    version: "0.1.0",
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    const listed = await client.listTools();
    const toolNames = listed.tools.map((t) => t.name);
    console.log(`Tools registered (${toolNames.length}/6): ${toolNames.join(", ")}`);
    assert.equal(toolNames.length, 6, `Expected 6 tools, got ${toolNames.length}`);
    for (const expected of EXPECTED_TOOLS) {
      assert.ok(toolNames.includes(expected), `Missing expected MCP tool: ${expected}`);
    }

    // 1. Live list_onyx_paths
    const pathsRes = await client.callTool({
      name: "list_onyx_paths",
      arguments: { prefix: "gno.land/r/sys", limit: 10 },
    });
    assert.notEqual(pathsRes.isError, true, "list_onyx_paths returned isError=true");
    const pathsJson = JSON.parse(extractText(pathsRes)) as {
      chainId: string;
      latestBlockHeight: number;
      paths: string[];
    };
    assert.equal(pathsJson.chainId, "onyx-1");
    assert.ok(pathsJson.latestBlockHeight > 0);
    assert.ok(pathsJson.paths.includes("gno.land/r/sys/users"));
    console.log(
      `[1/3] list_onyx_paths OK: chain=${pathsJson.chainId} height=${pathsJson.latestBlockHeight} paths=${pathsJson.paths.length}`
    );

    // 2. Live inspect_realm_abi on gno.land/r/sys/users
    const abiRes = await client.callTool({
      name: "inspect_realm_abi",
      arguments: { pkgPath: "gno.land/r/sys/users" },
    });
    assert.notEqual(abiRes.isError, true, "inspect_realm_abi returned isError=true");
    const abiJson = JSON.parse(extractText(abiRes)) as {
      pkgPath: string;
      totalFuncs: number;
      crossingFuncs: string[];
    };
    assert.equal(abiJson.pkgPath, "gno.land/r/sys/users");
    assert.ok(abiJson.totalFuncs > 0);
    assert.ok(abiJson.crossingFuncs.length > 0);
    console.log(
      `[2/3] inspect_realm_abi OK: pkg=${abiJson.pkgPath} totalFuncs=${abiJson.totalFuncs} crossing=${abiJson.crossingFuncs.length}`
    );

    // 3. Live analyze_realm_security on gno.land/r/sys/users
    const secRes = await client.callTool({
      name: "analyze_realm_security",
      arguments: { pkgPath: "gno.land/r/sys/users" },
    });
    assert.notEqual(secRes.isError, true, "analyze_realm_security returned isError=true");
    const secJson = JSON.parse(extractText(secRes)) as {
      pkgPath: string;
      riskBadge: string;
      riskScore: number;
      surface: { crossingFuncCount: number; hasRender: boolean };
    };
    assert.equal(secJson.pkgPath, "gno.land/r/sys/users");
    assert.ok(["PURE", "READ_ONLY", "STATEFUL", "TREASURY_CRITICAL"].includes(secJson.riskBadge));
    console.log(
      `[3/3] analyze_realm_security OK: pkg=${secJson.pkgPath} risk=${secJson.riskBadge} score=${secJson.riskScore} crossing=${secJson.surface.crossingFuncCount} render=${secJson.surface.hasRender}`
    );

    console.log("MCP SMOKE TEST PASSED (6/6 tools listed, 3 live onyx-1 tool calls verified).");
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

runSmokeTest().catch((err) => {
  console.error("MCP SMOKE TEST FAILED:", err);
  process.exit(1);
});
