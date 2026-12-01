import { inferPackageKind, type PackageAnalysis, type PackageKind, type RiskBadge } from "./analyzer.js";

export interface GraphEdge {
  from: string;
  to: string;
}

export interface GraphNode {
  pkgPath: string;
  kind: PackageKind;
  riskBadge: RiskBadge;
  riskScore: number;
  exportedFuncCount: number;
  crossingFuncCount: number;
  hasRender: boolean;
  usesBanker: boolean;
  usesOriginSend: boolean;
  usesOriginCaller: boolean;
  usesIsUserCall: boolean;
  gnoImports: string[];
  stdlibImports: string[];
  importedBy: string[];
  blastRadiusCount: number;
}

export interface DependencyGraph {
  nodes: Record<string, GraphNode>;
  edges: GraphEdge[];
  adjacency: Record<string, string[]>;
  reverseIndex: Record<string, string[]>;
  externalTargets: string[];
  cycles: string[][];
}

export interface BlastRadiusResult {
  target: string;
  count: number;
  affectedPackages: string[];
  depthByPackage: Record<string, number>;
  criticalAffectedCount: number;
}

export interface HubRankEntry {
  pkgPath: string;
  kind: PackageKind;
  analyzed: boolean;
  riskBadge: RiskBadge | "EXTERNAL";
  inDegree: number;
  blastRadiusCount: number;
}

export interface BatchRegisterEntry {
  pkgPath: string;
  kind: PackageKind;
  riskBadge: RiskBadge;
  riskScore: number;
  exportedFuncCount: number;
  crossingFuncCount: number;
  hasRender: boolean;
  usesBanker: boolean;
  usesOriginSend: boolean;
  gnoImports: string[];
  stdlibImports: string[];
  importedByCount: number;
  blastRadiusCount: number;
}

export interface BatchRegisterPayload {
  registryPath: string;
  totalEntries: number;
  chunks: Array<{
    chunkIndex: number;
    entries: BatchRegisterEntry[];
    encodedBatch: string;
    gnokeyCallArgs: string[];
    gnokeyCommand: string;
  }>;
  entries: BatchRegisterEntry[];
  encodedAll: string;
}

/** Build a directed dependency graph (importer -> imported) with reverse index, cycles, and blast radius. */
export function buildDependencyGraph(analyses: PackageAnalysis[]): DependencyGraph {
  const sortedAnalyses = [...analyses].sort((a, b) => a.pkgPath.localeCompare(b.pkgPath));
  const nodeMap: Record<string, GraphNode> = {};
  const adjacency: Record<string, string[]> = {};
  const reverseSets: Record<string, Set<string>> = {};
  const edges: GraphEdge[] = [];
  const externalSet = new Set<string>();

  for (const item of sortedAnalyses) {
    nodeMap[item.pkgPath] = {
      pkgPath: item.pkgPath,
      kind: item.kind,
      riskBadge: item.riskBadge,
      riskScore: item.riskScore,
      exportedFuncCount: item.surface.exportedFuncCount,
      crossingFuncCount: item.surface.crossingFuncCount,
      hasRender: item.surface.hasRender,
      usesBanker: item.surface.usesBanker,
      usesOriginSend: item.surface.usesOriginSend,
      usesOriginCaller: item.surface.usesOriginCaller,
      usesIsUserCall: item.surface.usesIsUserCall,
      gnoImports: [...item.imports.gnoImports],
      stdlibImports: [...item.imports.stdlibImports],
      importedBy: [],
      blastRadiusCount: 0,
    };
    adjacency[item.pkgPath] = [...item.imports.gnoImports];
    if (!reverseSets[item.pkgPath]) {
      reverseSets[item.pkgPath] = new Set<string>();
    }
  }

  for (const item of sortedAnalyses) {
    for (const target of item.imports.gnoImports) {
      edges.push({ from: item.pkgPath, to: target });
      if (!reverseSets[target]) {
        reverseSets[target] = new Set<string>();
      }
      reverseSets[target]!.add(item.pkgPath);
      if (!nodeMap[target]) {
        externalSet.add(target);
      }
    }
  }

  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const reverseIndex: Record<string, string[]> = {};
  for (const [pkg, set] of Object.entries(reverseSets)) {
    reverseIndex[pkg] = [...set].sort();
  }

  const graph: DependencyGraph = {
    nodes: nodeMap,
    edges,
    adjacency,
    reverseIndex,
    externalTargets: [...externalSet].sort(),
    cycles: [],
  };

  for (const pkgPath of Object.keys(nodeMap)) {
    const node = nodeMap[pkgPath]!;
    node.importedBy = reverseIndex[pkgPath] ?? [];
    node.blastRadiusCount = computeBlastRadius(graph, pkgPath).count;
  }

  graph.cycles = detectCycles(graph);
  return graph;
}

/** Compute transitive reverse-dependency blast radius for any package or realm path. */
export function computeBlastRadius(
  graph: DependencyGraph,
  targetPkgPath: string
): BlastRadiusResult {
  const visited = new Set<string>([targetPkgPath]);
  const depthByPackage: Record<string, number> = {};
  const queue: Array<{ pkg: string; depth: number }> = [];

  for (const directDependent of graph.reverseIndex[targetPkgPath] ?? []) {
    if (!visited.has(directDependent)) {
      visited.add(directDependent);
      depthByPackage[directDependent] = 1;
      queue.push({ pkg: directDependent, depth: 1 });
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++]!;
    for (const nextDep of graph.reverseIndex[current.pkg] ?? []) {
      if (!visited.has(nextDep)) {
        visited.add(nextDep);
        depthByPackage[nextDep] = current.depth + 1;
        queue.push({ pkg: nextDep, depth: current.depth + 1 });
      }
    }
  }

  const affectedPackages = Object.keys(depthByPackage).sort();
  let criticalAffectedCount = 0;
  for (const pkg of affectedPackages) {
    const node = graph.nodes[pkg];
    if (node && (node.riskBadge === "TREASURY_CRITICAL" || node.riskBadge === "STATEFUL")) {
      criticalAffectedCount++;
    }
  }

  return {
    target: targetPkgPath,
    count: affectedPackages.length,
    affectedPackages,
    depthByPackage,
    criticalAffectedCount,
  };
}

/** Detect dependency cycles via Tarjan strongly connected components (including self-loops). */
export function detectCycles(graph: DependencyGraph): string[][] {
  const allNodes = new Set<string>([
    ...Object.keys(graph.nodes),
    ...Object.keys(graph.adjacency),
  ]);

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  function strongConnect(v: string): void {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of graph.adjacency[v] ?? []) {
      if (!allNodes.has(w)) continue;
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);

      const hasSelfLoop =
        scc.length === 1 && (graph.adjacency[v] ?? []).includes(v);
      if (scc.length > 1 || hasSelfLoop) {
        cycles.push(scc.sort());
      }
    }
  }

  for (const node of [...allNodes].sort()) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }

  return cycles.sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));
}

/** Rank the most-imported hub packages in the dependency graph. */
export function rankHubs(graph: DependencyGraph, limit = 15): HubRankEntry[] {
  const candidates = new Set<string>([
    ...Object.keys(graph.nodes),
    ...Object.keys(graph.reverseIndex),
  ]);

  const entries: HubRankEntry[] = [];
  for (const pkgPath of candidates) {
    const node = graph.nodes[pkgPath];
    const inDegree = (graph.reverseIndex[pkgPath] ?? []).length;
    const blastRadiusCount = node
      ? node.blastRadiusCount
      : computeBlastRadius(graph, pkgPath).count;

    entries.push({
      pkgPath,
      kind: node ? node.kind : inferPackageKind(pkgPath),
      analyzed: Boolean(node),
      riskBadge: node ? node.riskBadge : "EXTERNAL",
      inDegree,
      blastRadiusCount,
    });
  }

  entries.sort(
    (a, b) =>
      b.inDegree - a.inDegree ||
      b.blastRadiusCount - a.blastRadiusCount ||
      a.pkgPath.localeCompare(b.pkgPath)
  );

  return entries.slice(0, Math.max(0, limit));
}

/** Render a dependency graph as a Mermaid flowchart with risk badge styling. */
export function toMermaidGraph(
  graph: DependencyGraph,
  options: { includeExternal?: boolean } = {}
): string {
  const includeExternal = options.includeExternal ?? true;
  const idMap = new Map<string, string>();
  let seq = 0;

  function getId(pkgPath: string): string {
    let id = idMap.get(pkgPath);
    if (!id) {
      id = `n${seq++}`;
      idMap.set(pkgPath, id);
    }
    return id;
  }

  const lines: string[] = [
    "flowchart LR",
    "  classDef treasury fill:#450a0a,stroke:#ef4444,color:#fecaca",
    "  classDef stateful fill:#422006,stroke:#f59e0b,color:#fde68a",
    "  classDef readonly fill:#082f49,stroke:#38bdf8,color:#bae6fd",
    "  classDef pure fill:#052e16,stroke:#22c55e,color:#bbf7d0",
    "  classDef external fill:#1e293b,stroke:#64748b,color:#cbd5e1,stroke-dasharray: 4 2",
  ];

  const badgeClass: Record<RiskBadge, string> = {
    TREASURY_CRITICAL: "treasury",
    STATEFUL: "stateful",
    READ_ONLY: "readonly",
    PURE: "pure",
  };

  for (const pkgPath of Object.keys(graph.nodes).sort()) {
    const node = graph.nodes[pkgPath]!;
    const id = getId(pkgPath);
    const shortLabel = pkgPath.replace(/^gno\.land\//, "");
    lines.push(`  ${id}["${shortLabel}\\n(${node.riskBadge})"]:::${badgeClass[node.riskBadge]}`);
  }

  if (includeExternal) {
    for (const ext of graph.externalTargets) {
      const id = getId(ext);
      const shortLabel = ext.replace(/^gno\.land\//, "");
      lines.push(`  ${id}["${shortLabel}\\n(EXTERNAL)"]:::external`);
    }
  }

  for (const edge of graph.edges) {
    if (!includeExternal && !graph.nodes[edge.to]) continue;
    lines.push(`  ${getId(edge.from)} --> ${getId(edge.to)}`);
  }

  return lines.join("\n");
}

/** Deterministically serialize graph nodes into on-chain `/r/cartograph` BatchRegister payloads. */
export function serializeBatchRegisterPayload(
  graph: DependencyGraph,
  options: { registryPath?: string; batchSize?: number } = {}
): BatchRegisterPayload {
  const registryPath = options.registryPath ?? "gno.land/r/cartograph/registry";
  const batchSize = Math.max(1, options.batchSize ?? 25);

  const entries: BatchRegisterEntry[] = Object.keys(graph.nodes)
    .sort()
    .map((pkgPath) => {
      const node = graph.nodes[pkgPath]!;
      return {
        pkgPath: node.pkgPath,
        kind: node.kind,
        riskBadge: node.riskBadge,
        riskScore: node.riskScore,
        exportedFuncCount: node.exportedFuncCount,
        crossingFuncCount: node.crossingFuncCount,
        hasRender: node.hasRender,
        usesBanker: node.usesBanker,
        usesOriginSend: node.usesOriginSend,
        gnoImports: [...node.gnoImports].sort(),
        stdlibImports: [...node.stdlibImports].sort(),
        importedByCount: node.importedBy.length,
        blastRadiusCount: node.blastRadiusCount,
      };
    });

  // Deterministic canonical line encoding:
  // pkgPath|kind|riskBadge|riskScore|exportedCount|crossingCount|hasRender|usesBanker|usesOriginSend|blastRadius|commaSeparatedGnoImports
  const encodeEntry = (e: BatchRegisterEntry): string =>
    [
      e.pkgPath,
      e.kind,
      e.riskBadge,
      String(e.riskScore),
      String(e.exportedFuncCount),
      String(e.crossingFuncCount),
      e.hasRender ? "1" : "0",
      e.usesBanker ? "1" : "0",
      e.usesOriginSend ? "1" : "0",
      String(e.blastRadiusCount),
      e.gnoImports.join(","),
    ].join("|");

  const chunks: BatchRegisterPayload["chunks"] = [];
  for (let i = 0; i < entries.length; i += batchSize) {
    const slice = entries.slice(i, i + batchSize);
    const encodedBatch = slice.map(encodeEntry).join("\n");
    const escapedArg = encodedBatch.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const gnokeyCommand = `gnokey maketx call -pkgpath "${registryPath}" -func "BatchRegister" -args "${escapedArg}" -gas-fee 1000000ugnot -gas-wanted 10000000 -broadcast <KEY_NAME>`;
    chunks.push({
      chunkIndex: chunks.length,
      entries: slice,
      encodedBatch,
      gnokeyCallArgs: [encodedBatch],
      gnokeyCommand,
    });
  }

  return {
    registryPath,
    totalEntries: entries.length,
    chunks,
    entries,
    encodedAll: entries.map(encodeEntry).join("\n"),
  };
}
