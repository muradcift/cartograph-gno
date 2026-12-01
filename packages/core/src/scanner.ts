import { analyzePackage, type PackageAnalysis } from "./analyzer.js";
import { buildDependencyGraph, rankHubs, type DependencyGraph, type HubRankEntry } from "./graph.js";
import {
  createRpcClient,
  type ChainStatus,
  type GnoDoc,
  type GnoFuncSig,
  type GnoRpcClient,
} from "./rpc.js";

export interface ScanOptions {
  rpcUrl?: string;
  rpcClient?: GnoRpcClient;
  prefix?: string;
  pkgPaths?: string[];
  limit?: number;
  concurrency?: number;
  includeRenderPreview?: boolean;
}

export interface ScannedSnapshot {
  scannedAt: string;
  rpcUrl: string;
  status: ChainStatus;
  prefix: string;
  totalMatchingPaths: number;
  scannedCount: number;
  failures: Array<{ pkgPath: string; error: string }>;
  packages: PackageAnalysis[];
  graph: DependencyGraph;
  topHubs: HubRankEntry[];
}

export interface InspectResult {
  status: ChainStatus;
  analysis: PackageAnalysis;
  doc: GnoDoc;
  renderPreview: string | null;
  renderError: string | null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), Math.max(1, items.length)) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

/** Fetch files, sources, ABI, and docs for a single Gno package/realm and analyze it. */
export async function analyzeRemotePackage(
  client: GnoRpcClient,
  pkgPath: string
): Promise<{ analysis: PackageAnalysis; doc: GnoDoc }> {
  const [files, funcs, doc] = await Promise.all([
    client.listFiles(pkgPath),
    client.getFuncs(pkgPath).catch(() => [] as GnoFuncSig[]),
    client.getDoc(pkgPath).catch(
      () =>
        ({
          packagePath: pkgPath,
          packageLine: "",
          packageDoc: "",
          imports: [],
          values: [],
          types: [],
          funcs: [],
          raw: {},
        }) satisfies GnoDoc
    ),
  ]);

  const gnoSourceFiles = files.filter(
    (f) => f.endsWith(".gno") && !f.endsWith("_test.gno") && !f.endsWith("_filetest.gno")
  );

  const sourceEntries = await mapWithConcurrency(gnoSourceFiles, 4, async (fileName) => {
    const code = await client.getFile(pkgPath, fileName);
    return [fileName, code] as const;
  });

  const sources: Record<string, string> = {};
  for (const [fileName, code] of sourceEntries) {
    sources[fileName] = code;
  }

  const analysis = analyzePackage({
    pkgPath,
    files,
    sources,
    funcs,
    doc,
  });

  return { analysis, doc };
}

/** Deep-inspect a single live Gno realm/package including Render("") preview. */
export async function inspectRemotePackage(
  pkgPath: string,
  options: { rpcUrl?: string; rpcClient?: GnoRpcClient; subPath?: string } = {}
): Promise<InspectResult> {
  const client = options.rpcClient ?? createRpcClient({ rpcUrl: options.rpcUrl });
  const [status, pkgData] = await Promise.all([
    client.getStatus(),
    analyzeRemotePackage(client, pkgPath),
  ]);

  let renderPreview: string | null = null;
  let renderError: string | null = null;
  if (pkgData.analysis.surface.hasRender || pkgData.analysis.kind === "realm") {
    try {
      renderPreview = await client.getRender(pkgPath, options.subPath ?? "");
    } catch (err) {
      renderError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    status,
    analysis: pkgData.analysis,
    doc: pkgData.doc,
    renderPreview,
    renderError,
  };
}

/** Crawl live onyx-1 paths via RPC, analyze every package, and build a full dependency graph snapshot. */
export async function scanOnyx(options: ScanOptions = {}): Promise<ScannedSnapshot> {
  const client = options.rpcClient ?? createRpcClient({ rpcUrl: options.rpcUrl });
  const prefix = options.prefix ?? "gno.land/r/";
  const limit = options.limit ?? 30;
  const concurrency = options.concurrency ?? 4;

  const status = await client.getStatus();

  const matchingPaths =
    options.pkgPaths && options.pkgPaths.length > 0
      ? [...new Set(options.pkgPaths)]
      : await client.listPaths(prefix);

  const targetPaths = limit > 0 ? matchingPaths.slice(0, limit) : matchingPaths;

  const packages: PackageAnalysis[] = [];
  const failures: Array<{ pkgPath: string; error: string }> = [];

  await mapWithConcurrency(targetPaths, concurrency, async (pkgPath) => {
    try {
      const { analysis } = await analyzeRemotePackage(client, pkgPath);
      packages.push(analysis);
    } catch (err) {
      failures.push({
        pkgPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  packages.sort((a, b) => a.pkgPath.localeCompare(b.pkgPath));
  failures.sort((a, b) => a.pkgPath.localeCompare(b.pkgPath));

  const graph = buildDependencyGraph(packages);
  const topHubs = rankHubs(graph, 15);

  return {
    scannedAt: new Date().toISOString(),
    rpcUrl: client.rpcUrl,
    status,
    prefix,
    totalMatchingPaths: matchingPaths.length,
    scannedCount: packages.length,
    failures,
    packages,
    graph,
    topHubs,
  };
}
