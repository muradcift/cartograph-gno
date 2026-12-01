import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_RPC_URL,
  computeBlastRadius,
  scanOnyx,
  toMermaidGraph,
  type BlastRadiusResult,
} from "@cartograph/core";
import { TtlCache } from "@/lib/cache";
import type { PackageSummaryMeta, ScanApiResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const scanCache = new TtlCache<ScanApiResponse>(30_000, 64);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawPrefix = searchParams.get("prefix")?.trim() || "gno.land/r/sys";
  const prefix = rawPrefix.startsWith("gno.land/") ? rawPrefix : `gno.land/${rawPrefix.replace(/^\/+/, "")}`;

  const rawLimit = Number.parseInt(searchParams.get("limit") ?? "18", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, rawLimit), 60) : 18;
  const fresh = searchParams.get("fresh") === "1";
  const rpcUrl = process.env.CARTOGRAPH_RPC_URL || DEFAULT_RPC_URL;

  const cacheKey = `${rpcUrl}::${prefix}::${limit}`;
  if (!fresh) {
    const cached = scanCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ ...cached, cached: true });
    }
  }

  try {
    const snapshot = await scanOnyx({
      rpcUrl,
      prefix,
      limit,
      concurrency: 5,
    });

    const blastRadii: Record<string, BlastRadiusResult> = {};
    const blastTargets = new Set<string>([
      ...Object.keys(snapshot.graph.nodes),
      ...snapshot.graph.externalTargets,
    ]);
    for (const target of blastTargets) {
      blastRadii[target] = computeBlastRadius(snapshot.graph, target);
    }

    const packageSummaries: Record<string, PackageSummaryMeta> = {};
    for (const pkg of snapshot.packages) {
      packageSummaries[pkg.pkgPath] = {
        docSummary: pkg.docSummary,
        reasons: pkg.reasons,
        gnoSourceFiles: pkg.gnoSourceFiles,
        stdlibImports: pkg.imports.stdlibImports,
      };
    }

    const payload: ScanApiResponse = {
      scannedAt: snapshot.scannedAt,
      rpcUrl: snapshot.rpcUrl,
      status: snapshot.status,
      prefix: snapshot.prefix,
      limit,
      totalMatchingPaths: snapshot.totalMatchingPaths,
      scannedCount: snapshot.scannedCount,
      failures: snapshot.failures,
      nodes: snapshot.graph.nodes,
      edges: snapshot.graph.edges,
      adjacency: snapshot.graph.adjacency,
      reverseIndex: snapshot.graph.reverseIndex,
      externalTargets: snapshot.graph.externalTargets,
      cycles: snapshot.graph.cycles,
      topHubs: snapshot.topHubs,
      blastRadii,
      mermaid: toMermaidGraph(snapshot.graph, { includeExternal: true }),
      packageSummaries,
      cached: false,
    };

    scanCache.set(cacheKey, payload);
    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Failed to scan onyx-1 (${prefix}): ${message}` },
      { status: 502 }
    );
  }
}
