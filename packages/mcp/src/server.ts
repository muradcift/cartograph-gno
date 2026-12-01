import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  DEFAULT_RPC_URL,
  analyzeRemotePackage,
  computeBlastRadius,
  createRpcClient,
  scanOnyx,
  serializeBatchRegisterPayload,
  toMermaidGraph,
} from "@cartograph/core";

function jsonResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
  };
}

/** Create and configure the 6-tool Cartograph MCP server. */
export function createCartographMcpServer(defaultRpcUrl = DEFAULT_RPC_URL): McpServer {
  const server = new McpServer({
    name: "cartograph-gno",
    version: "0.1.0",
  });

  // 1. list_onyx_paths
  server.tool(
    "list_onyx_paths",
    "Browse live deployed Gno.land /r/ realms and /p/ packages on onyx-1 by path prefix.",
    {
      prefix: z
        .string()
        .default("gno.land/r/")
        .describe("Package path prefix to filter (e.g. 'gno.land/r/sys', 'gno.land/p/nt')."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(50)
        .describe("Maximum number of paths to return."),
      rpcUrl: z
        .string()
        .optional()
        .describe(`Optional Gno TM2 RPC URL (defaults to ${defaultRpcUrl}).`),
    },
    async ({ prefix, limit, rpcUrl }) => {
      try {
        const client = createRpcClient({ rpcUrl: rpcUrl ?? defaultRpcUrl });
        const [status, allPaths] = await Promise.all([
          client.getStatus(),
          client.listPaths(prefix),
        ]);
        const paths = allPaths.slice(0, limit);
        return jsonResult({
          chainId: status.chainId,
          latestBlockHeight: status.latestBlockHeight,
          rpcUrl: client.rpcUrl,
          prefix,
          totalMatched: allPaths.length,
          returnedCount: paths.length,
          paths,
        });
      } catch (err) {
        return errorResult(`list_onyx_paths failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  );

  // 2. inspect_realm_abi
  server.tool(
    "inspect_realm_abi",
    "Inspect live vm/qfuncs ABI, vm/qdoc documentation, file list, and crossing functions for an onyx-1 realm or package.",
    {
      pkgPath: z
        .string()
        .min(1)
        .describe("Full Gno package/realm path (e.g. 'gno.land/r/sys/users')."),
      rpcUrl: z.string().optional().describe("Optional Gno TM2 RPC URL."),
    },
    async ({ pkgPath, rpcUrl }) => {
      try {
        const client = createRpcClient({ rpcUrl: rpcUrl ?? defaultRpcUrl });
        const [status, files, funcs, doc] = await Promise.all([
          client.getStatus(),
          client.listFiles(pkgPath),
          client.getFuncs(pkgPath),
          client.getDoc(pkgPath),
        ]);
        const crossingFuncs = funcs.filter((f) => f.isCrossing).map((f) => f.funcName);
        const readOnlyFuncs = funcs.filter((f) => !f.isCrossing).map((f) => f.funcName);
        return jsonResult({
          chainId: status.chainId,
          latestBlockHeight: status.latestBlockHeight,
          pkgPath,
          files,
          packageLine: doc.packageLine,
          packageDoc: doc.packageDoc,
          docImports: doc.imports,
          totalFuncs: funcs.length,
          crossingFuncs,
          readOnlyFuncs,
          funcs,
        });
      } catch (err) {
        return errorResult(`inspect_realm_abi failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  );

  // 3. analyze_realm_security
  server.tool(
    "analyze_realm_security",
    "Analyze live Gno source & ABI for crossing mutator surface, chain/banker, OriginSend/OriginCaller, IsUserCall guards, and compute risk badge.",
    {
      pkgPath: z
        .string()
        .min(1)
        .describe("Full Gno package/realm path (e.g. 'gno.land/r/sys/users')."),
      rpcUrl: z.string().optional().describe("Optional Gno TM2 RPC URL."),
    },
    async ({ pkgPath, rpcUrl }) => {
      try {
        const client = createRpcClient({ rpcUrl: rpcUrl ?? defaultRpcUrl });
        const [status, { analysis }] = await Promise.all([
          client.getStatus(),
          analyzeRemotePackage(client, pkgPath),
        ]);
        return jsonResult({
          chainId: status.chainId,
          latestBlockHeight: status.latestBlockHeight,
          pkgPath: analysis.pkgPath,
          kind: analysis.kind,
          riskBadge: analysis.riskBadge,
          riskScore: analysis.riskScore,
          reasons: analysis.reasons,
          surface: analysis.surface,
          imports: analysis.imports,
          gnoSourceFiles: analysis.gnoSourceFiles,
        });
      } catch (err) {
        return errorResult(
          `analyze_realm_security failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  );

  // 4. trace_dependency_graph
  server.tool(
    "trace_dependency_graph",
    "Crawl live onyx-1 realms/packages, build the import dependency DAG, detect cycles, rank hubs, and compute transitive blast radius.",
    {
      prefix: z
        .string()
        .default("gno.land/r/sys")
        .describe("Path prefix to crawl when pkgPaths is omitted."),
      pkgPaths: z
        .array(z.string())
        .optional()
        .describe("Optional explicit list of package/realm paths to trace instead of prefix crawling."),
      targetPkg: z
        .string()
        .optional()
        .describe("Optional package/realm path to compute explicit transitive blast radius for."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(15)
        .describe("Maximum packages to scan when crawling by prefix."),
      includeMermaid: z
        .boolean()
        .default(false)
        .describe("Include a Mermaid flowchart representation of the DAG."),
      rpcUrl: z.string().optional().describe("Optional Gno TM2 RPC URL."),
    },
    async ({ prefix, pkgPaths, targetPkg, limit, includeMermaid, rpcUrl }) => {
      try {
        const snapshot = await scanOnyx({
          rpcUrl: rpcUrl ?? defaultRpcUrl,
          prefix,
          pkgPaths,
          limit,
        });
        const blastRadius = targetPkg
          ? computeBlastRadius(snapshot.graph, targetPkg)
          : snapshot.topHubs[0]
            ? computeBlastRadius(snapshot.graph, snapshot.topHubs[0].pkgPath)
            : null;
        return jsonResult({
          chainId: snapshot.status.chainId,
          latestBlockHeight: snapshot.status.latestBlockHeight,
          scannedCount: snapshot.scannedCount,
          failures: snapshot.failures,
          topHubs: snapshot.topHubs,
          cycles: snapshot.graph.cycles,
          blastRadius,
          edgeCount: snapshot.graph.edges.length,
          edges: snapshot.graph.edges,
          ...(includeMermaid ? { mermaid: toMermaidGraph(snapshot.graph) } : {}),
        });
      } catch (err) {
        return errorResult(
          `trace_dependency_graph failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  );

  // 5. preview_gnoweb_render
  server.tool(
    "preview_gnoweb_render",
    "Fetch live vm/qrender Markdown/gnoweb output for any onyx-1 realm and optional subpath.",
    {
      pkgPath: z
        .string()
        .min(1)
        .describe("Full Gno realm path (e.g. 'gno.land/r/sys/users')."),
      subPath: z
        .string()
        .default("")
        .describe("Optional render subpath after ':' (e.g. 'foo/bar')."),
      rpcUrl: z.string().optional().describe("Optional Gno TM2 RPC URL."),
    },
    async ({ pkgPath, subPath, rpcUrl }) => {
      try {
        const client = createRpcClient({ rpcUrl: rpcUrl ?? defaultRpcUrl });
        const [status, rendered] = await Promise.all([
          client.getStatus(),
          client.getRender(pkgPath, subPath),
        ]);
        return jsonResult({
          chainId: status.chainId,
          latestBlockHeight: status.latestBlockHeight,
          pkgPath,
          subPath,
          rendered,
        });
      } catch (err) {
        return errorResult(
          `preview_gnoweb_render failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  );

  // 6. generate_registry_seed
  server.tool(
    "generate_registry_seed",
    "Crawl live onyx-1 packages and serialize a deterministic BatchRegister payload to seed an on-chain /r/cartograph registry realm.",
    {
      prefix: z
        .string()
        .default("gno.land/r/sys")
        .describe("Path prefix to crawl when pkgPaths is omitted."),
      pkgPaths: z
        .array(z.string())
        .optional()
        .describe("Optional explicit list of package/realm paths to serialize."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(15)
        .describe("Maximum packages to scan when crawling by prefix."),
      registryPath: z
        .string()
        .default("gno.land/r/cartograph/registry")
        .describe("Target on-chain Cartograph registry realm path."),
      batchSize: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(25)
        .describe("Entries per BatchRegister transaction chunk."),
      rpcUrl: z.string().optional().describe("Optional Gno TM2 RPC URL."),
    },
    async ({ prefix, pkgPaths, limit, registryPath, batchSize, rpcUrl }) => {
      try {
        const snapshot = await scanOnyx({
          rpcUrl: rpcUrl ?? defaultRpcUrl,
          prefix,
          pkgPaths,
          limit,
        });
        const payload = serializeBatchRegisterPayload(snapshot.graph, {
          registryPath,
          batchSize,
        });
        return jsonResult({
          chainId: snapshot.status.chainId,
          latestBlockHeight: snapshot.status.latestBlockHeight,
          scannedCount: snapshot.scannedCount,
          failures: snapshot.failures,
          ...payload,
        });
      } catch (err) {
        return errorResult(
          `generate_registry_seed failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  );

  return server;
}
