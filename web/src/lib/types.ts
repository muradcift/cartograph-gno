import type {
  BlastRadiusResult,
  ChainStatus,
  GraphEdge,
  GraphNode,
  HubRankEntry,
  InspectResult,
} from "@cartograph/core";

export interface PackageSummaryMeta {
  docSummary: string;
  reasons: string[];
  gnoSourceFiles: string[];
  stdlibImports: string[];
}

export interface ScanApiResponse {
  scannedAt: string;
  rpcUrl: string;
  status: ChainStatus;
  prefix: string;
  limit: number;
  totalMatchingPaths: number;
  scannedCount: number;
  failures: Array<{ pkgPath: string; error: string }>;
  nodes: Record<string, GraphNode>;
  edges: GraphEdge[];
  adjacency: Record<string, string[]>;
  reverseIndex: Record<string, string[]>;
  externalTargets: string[];
  cycles: string[][];
  topHubs: HubRankEntry[];
  blastRadii: Record<string, BlastRadiusResult>;
  mermaid: string;
  packageSummaries: Record<string, PackageSummaryMeta>;
  cached: boolean;
}

export interface InspectApiResponse extends InspectResult {
  cached: boolean;
}

export interface RenderApiResponse {
  status: ChainStatus;
  pkgPath: string;
  subPath: string;
  rendered: string;
}
