#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  DEFAULT_RPC_URL,
  inspectRemotePackage,
  scanOnyx,
  serializeBatchRegisterPayload,
  toMermaidGraph,
} from "@cartograph/core";

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(rawArgv: string[]): ParsedArgs {
  const argv = rawArgv.filter((token) => token !== "--");
  const command = argv[0] && !argv[0].startsWith("-") ? argv[0] : "help";
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  const startIdx = command === "help" && argv[0]?.startsWith("-") ? 0 : 1;
  for (let i = startIdx; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      const key = arg.slice(1);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(arg);
    }
  }

  return { command, positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  name: string,
  fallback?: string
): string | undefined {
  const v = flags[name];
  if (typeof v === "string") return v;
  return fallback;
}

function getNumberFlag(
  flags: Record<string, string | boolean>,
  name: string,
  fallback: number
): number {
  const v = flags[name];
  if (typeof v === "string") {
    const parsed = Number.parseInt(v, 10);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function padRight(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width - 1) + " ";
  return text + " ".repeat(width - text.length);
}

function printHelp(): void {
  console.log(`Cartograph CLI — Live Gno.land onyx-1 Dependency & Security Indexer

Usage:
  cartograph scan [--prefix gno.land/r/] [--limit 30] [--out snapshot.json] [--seed-out batch-seed.txt] [--rpc <url>]
  cartograph inspect <pkgPath> [--subpath ""] [--rpc <url>]
  cartograph graph [--prefix gno.land/r/] [--limit 30] [--mermaid] [--rpc <url>]

Options:
  --rpc <url>        Gno TM2 RPC URL (default: ${DEFAULT_RPC_URL})
  --prefix <prefix>  Path prefix to crawl (default: gno.land/r/)
  --limit <n>        Maximum packages to scan (default: 30, 0 = all)
  --out <file>       Write JSON scan snapshot to file
  --seed-out <file>  Write BatchRegister seed payload to file
  --mermaid          Output dependency DAG in Mermaid flowchart format
  --help             Show this help message
`);
}

async function runScan(args: ParsedArgs): Promise<void> {
  const rpcUrl = getStringFlag(args.flags, "rpc", DEFAULT_RPC_URL)!;
  const prefix = getStringFlag(args.flags, "prefix", "gno.land/r/")!;
  const limit = getNumberFlag(args.flags, "limit", 30);
  const outFile = getStringFlag(args.flags, "out");
  const seedFile = getStringFlag(args.flags, "seed-out");

  console.log(`Scanning ${rpcUrl} (prefix="${prefix}", limit=${limit})...`);
  const snapshot = await scanOnyx({ rpcUrl, prefix, limit });

  console.log(
    `\nChain: ${snapshot.status.chainId} | Height: ${snapshot.status.latestBlockHeight} | Matched: ${snapshot.totalMatchingPaths} | Scanned: ${snapshot.scannedCount} | Failures: ${snapshot.failures.length}\n`
  );

  const header =
    padRight("PACKAGE PATH", 48) +
    padRight("RISK", 19) +
    padRight("FUNCS(X)", 10) +
    padRight("IMPS", 6) +
    padRight("IN", 5) +
    "BLAST";
  console.log(header);
  console.log("-".repeat(header.length + 4));

  for (const pkg of snapshot.packages) {
    const node = snapshot.graph.nodes[pkg.pkgPath]!;
    const funcSummary = `${pkg.surface.exportedFuncCount}(${pkg.surface.crossingFuncCount})`;
    console.log(
      padRight(pkg.pkgPath, 48) +
        padRight(pkg.riskBadge, 19) +
        padRight(funcSummary, 10) +
        padRight(String(pkg.imports.gnoImports.length), 6) +
        padRight(String(node.importedBy.length), 5) +
        String(node.blastRadiusCount)
    );
  }

  if (snapshot.topHubs.length > 0) {
    console.log("\nTop Dependency Hubs:");
    for (const hub of snapshot.topHubs.slice(0, 8)) {
      if (hub.inDegree === 0) continue;
      console.log(
        `  - ${hub.pkgPath} [${hub.riskBadge}] (in-degree=${hub.inDegree}, blast-radius=${hub.blastRadiusCount})`
      );
    }
  }

  if (snapshot.graph.cycles.length > 0) {
    console.log(`\nCycles Detected (${snapshot.graph.cycles.length}):`);
    for (const cycle of snapshot.graph.cycles) {
      console.log(`  - ${cycle.join(" <-> ")}`);
    }
  }

  if (snapshot.failures.length > 0) {
    console.log(`\nFailures (${snapshot.failures.length}):`);
    for (const fail of snapshot.failures) {
      console.log(`  - ${fail.pkgPath}: ${fail.error}`);
    }
  }

  if (outFile) {
    const absOut = resolve(outFile);
    await writeFile(absOut, JSON.stringify(snapshot, null, 2), "utf8");
    console.log(`\nSaved JSON snapshot -> ${absOut}`);
  }

  if (seedFile) {
    const absSeed = resolve(seedFile);
    const seed = serializeBatchRegisterPayload(snapshot.graph);
    await writeFile(absSeed, seed.encodedAll + "\n", "utf8");
    console.log(
      `Saved BatchRegister seed (${seed.totalEntries} entries, ${seed.chunks.length} chunk(s)) -> ${absSeed}`
    );
  }
}

async function runInspect(args: ParsedArgs): Promise<void> {
  const pkgPath = args.positionals[0];
  if (!pkgPath) {
    console.error("Error: <pkgPath> is required. Example: cartograph inspect gno.land/r/sys/users");
    process.exitCode = 1;
    return;
  }

  const rpcUrl = getStringFlag(args.flags, "rpc", DEFAULT_RPC_URL)!;
  const subPath = getStringFlag(args.flags, "subpath", "")!;
  const res = await inspectRemotePackage(pkgPath, { rpcUrl, subPath });
  const a = res.analysis;

  console.log(`\n=== ${a.pkgPath} ===`);
  console.log(
    `Chain: ${res.status.chainId} @ height ${res.status.latestBlockHeight} | Kind: ${a.kind} | Risk: ${a.riskBadge} (score ${a.riskScore}/100)`
  );
  console.log(`Files (${a.files.length}): ${a.files.join(", ")}`);
  console.log(
    `Surface: exported=${a.surface.exportedFuncCount}, crossing=${a.surface.crossingFuncCount}, render=${a.surface.hasRender}, banker=${a.surface.usesBanker}, originSend=${a.surface.usesOriginSend}, originCaller=${a.surface.usesOriginCaller}, isUserCall=${a.surface.usesIsUserCall}`
  );

  console.log("\nRisk Reasons:");
  for (const r of a.reasons) {
    console.log(`  - ${r}`);
  }

  console.log(`\nGno Imports (${a.imports.gnoImports.length}):`);
  for (const imp of a.imports.gnoImports) {
    console.log(`  - ${imp}`);
  }

  console.log(`\nStdlib Imports (${a.imports.stdlibImports.length}):`);
  for (const imp of a.imports.stdlibImports) {
    console.log(`  - ${imp}`);
  }

  console.log(`\nExported Functions (${a.funcs.length}):`);
  for (const fn of a.funcs) {
    const params = fn.params.map((p) => `${p.name || "_"} ${p.type}`).join(", ");
    const results = fn.results.map((r) => (r.name ? `${r.name} ${r.type}` : r.type)).join(", ");
    const tag = fn.isCrossing ? "[CROSSING]" : "[READ]";
    console.log(`  ${tag} func ${fn.funcName}(${params})${results ? ` (${results})` : ""}`);
  }

  if (res.renderPreview !== null) {
    const lines = res.renderPreview.split(/\r?\n/).slice(0, 20);
    console.log(`\nRender("${subPath}") Preview:`);
    console.log(lines.join("\n"));
  } else if (res.renderError) {
    console.log(`\nRender unavailable: ${res.renderError}`);
  }
}

async function runGraph(args: ParsedArgs): Promise<void> {
  const rpcUrl = getStringFlag(args.flags, "rpc", DEFAULT_RPC_URL)!;
  const prefix = getStringFlag(args.flags, "prefix", "gno.land/r/")!;
  const limit = getNumberFlag(args.flags, "limit", 30);
  const mermaid = Boolean(args.flags["mermaid"]);

  const snapshot = await scanOnyx({ rpcUrl, prefix, limit });
  if (mermaid) {
    console.log(toMermaidGraph(snapshot.graph));
    return;
  }

  console.log(
    JSON.stringify(
      {
        chainId: snapshot.status.chainId,
        latestBlockHeight: snapshot.status.latestBlockHeight,
        prefix: snapshot.prefix,
        scannedCount: snapshot.scannedCount,
        topHubs: snapshot.topHubs,
        cycles: snapshot.graph.cycles,
        edges: snapshot.graph.edges,
        nodes: snapshot.graph.nodes,
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.flags["help"] || args.flags["h"] || args.command === "help") {
    printHelp();
    return;
  }

  switch (args.command) {
    case "scan":
      await runScan(args);
      break;
    case "inspect":
      await runInspect(args);
      break;
    case "graph":
      await runGraph(args);
      break;
    default:
      console.error(`Unknown command: ${args.command}`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Fatal error:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
