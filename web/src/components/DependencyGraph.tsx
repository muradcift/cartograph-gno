"use client";

import React, { useMemo, useState } from "react";
import type { ScanApiResponse } from "@/lib/types";
import { RISK_COLORS, RiskBadge, type DisplayRiskBadge } from "./RiskBadge";

type ViewMode = "graph" | "matrix" | "mermaid";

interface PositionedNode {
  pkgPath: string;
  shortLabel: string;
  riskBadge: DisplayRiskBadge;
  riskScore: number;
  crossingCount: number;
  inDegree: number;
  blastRadiusCount: number;
  isExternal: boolean;
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DependencyGraphProps {
  scanData: ScanApiResponse | null;
  loading: boolean;
  selectedPath: string;
  onSelectPath: (pkgPath: string) => void;
}

function shortenGnoPath(pkgPath: string): string {
  return pkgPath.replace(/^gno\.land\//, "");
}

export function DependencyGraph({
  scanData,
  loading,
  selectedPath,
  onSelectPath,
}: DependencyGraphProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("graph");
  const [showExternal, setShowExternal] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [matrixFilter, setMatrixFilter] = useState("");

  const layout = useMemo(() => {
    if (!scanData) {
      return {
        nodes: [] as PositionedNode[],
        nodeByPath: new Map<string, PositionedNode>(),
        edges: [] as Array<{ from: string; to: string }>,
        svgWidth: 760,
        svgHeight: 420,
      };
    }

    const scannedKeys = Object.keys(scanData.nodes).sort();
    const externalKeys = showExternal ? [...scanData.externalTargets].sort() : [];
    const allKeys = [...scannedKeys, ...externalKeys];
    const keySet = new Set(allKeys);

    const visibleEdges = scanData.edges.filter(
      (e) => keySet.has(e.from) && keySet.has(e.to)
    );

    // Compute deterministic longest-path layer from importers (left) -> imported deps (right)
    const layerMap = new Map<string, number>();
    for (const k of allKeys) {
      layerMap.set(k, 0);
    }

    // Relax edges up to N times (capped for cycles)
    const maxPasses = Math.min(allKeys.length, 10);
    for (let pass = 0; pass < maxPasses; pass++) {
      let changed = false;
      for (const edge of visibleEdges) {
        if (edge.from === edge.to) continue;
        const fromLayer = layerMap.get(edge.from) ?? 0;
        const toLayer = layerMap.get(edge.to) ?? 0;
        if (toLayer <= fromLayer) {
          layerMap.set(edge.to, Math.min(fromLayer + 1, 8));
          changed = true;
        }
      }
      if (!changed) break;
    }

    // Ensure external dependencies always sit in at least layer 1 if they have incoming edges
    let maxScannedLayer = 0;
    for (const k of scannedKeys) {
      maxScannedLayer = Math.max(maxScannedLayer, layerMap.get(k) ?? 0);
    }
    for (const ext of externalKeys) {
      const current = layerMap.get(ext) ?? 0;
      layerMap.set(ext, Math.max(current, Math.min(maxScannedLayer + 1, 8)));
    }

    // Group by layer and sort deterministically (higher degree/risk first, then path)
    const layers = new Map<number, string[]>();
    for (const k of allKeys) {
      const l = layerMap.get(k) ?? 0;
      const bucket = layers.get(l) ?? [];
      bucket.push(k);
      layers.set(l, bucket);
    }

    const sortedLayerNums = [...layers.keys()].sort((a, b) => a - b);
    const nodeWidth = 204;
    const nodeHeight = 56;
    const colGap = 86;
    const rowGap = 20;
    const padX = 28;
    const padY = 28;

    let maxRows = 1;
    for (const l of sortedLayerNums) {
      const list = layers.get(l)!;
      list.sort((a, b) => {
        const degA = (scanData.reverseIndex[a] ?? []).length;
        const degB = (scanData.reverseIndex[b] ?? []).length;
        return degB - degA || a.localeCompare(b);
      });
      maxRows = Math.max(maxRows, list.length);
    }

    const totalHeight = Math.max(
      420,
      padY * 2 + maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap
    );
    const totalWidth = Math.max(
      760,
      padX * 2 +
        sortedLayerNums.length * nodeWidth +
        Math.max(0, sortedLayerNums.length - 1) * colGap
    );

    const positioned: PositionedNode[] = [];
    const nodeByPath = new Map<string, PositionedNode>();

    sortedLayerNums.forEach((layerNum, colIdx) => {
      const list = layers.get(layerNum)!;
      const colHeight = list.length * nodeHeight + Math.max(0, list.length - 1) * rowGap;
      const startY = Math.max(padY, Math.round((totalHeight - colHeight) / 2));
      const x = padX + colIdx * (nodeWidth + colGap);

      list.forEach((pkgPath, rowIdx) => {
        const y = startY + rowIdx * (nodeHeight + rowGap);
        const coreNode = scanData.nodes[pkgPath];
        const inDegree = (scanData.reverseIndex[pkgPath] ?? []).length;
        const blastRadiusCount =
          scanData.blastRadii[pkgPath]?.count ?? coreNode?.blastRadiusCount ?? 0;

        const item: PositionedNode = {
          pkgPath,
          shortLabel: shortenGnoPath(pkgPath),
          riskBadge: coreNode ? coreNode.riskBadge : "EXTERNAL",
          riskScore: coreNode?.riskScore ?? 0,
          crossingCount: coreNode?.crossingFuncCount ?? 0,
          inDegree,
          blastRadiusCount,
          isExternal: !coreNode,
          layer: colIdx,
          x,
          y,
          width: nodeWidth,
          height: nodeHeight,
        };
        positioned.push(item);
        nodeByPath.set(pkgPath, item);
      });
    });

    return {
      nodes: positioned,
      nodeByPath,
      edges: visibleEdges,
      svgWidth: totalWidth,
      svgHeight: totalHeight,
    };
  }, [scanData, showExternal]);

  const highlightSets = useMemo(() => {
    const outgoing = new Set<string>();
    const incoming = new Set<string>();
    const transitiveBlast = new Set<string>();

    if (scanData && selectedPath) {
      for (const imp of scanData.adjacency[selectedPath] ?? []) {
        outgoing.add(imp);
      }
      for (const dep of scanData.reverseIndex[selectedPath] ?? []) {
        incoming.add(dep);
      }
      for (const affected of scanData.blastRadii[selectedPath]?.affectedPackages ?? []) {
        transitiveBlast.add(affected);
      }
    }
    return { outgoing, incoming, transitiveBlast };
  }, [scanData, selectedPath]);

  const matrixRows = useMemo(() => {
    if (!scanData) return [];
    const needle = matrixFilter.trim().toLowerCase();
    const rows = Object.values(scanData.nodes).map((node) => ({
      pkgPath: node.pkgPath,
      kind: node.kind,
      riskBadge: node.riskBadge as DisplayRiskBadge,
      riskScore: node.riskScore,
      exportedFuncCount: node.exportedFuncCount,
      crossingFuncCount: node.crossingFuncCount,
      usesBanker: node.usesBanker,
      usesOriginSend: node.usesOriginSend,
      inDegree: node.importedBy.length,
      blastRadiusCount: scanData.blastRadii[node.pkgPath]?.count ?? node.blastRadiusCount,
      isExternal: false,
    }));

    if (showExternal) {
      for (const ext of scanData.externalTargets) {
        rows.push({
          pkgPath: ext,
          kind: ext.startsWith("gno.land/r/") ? "realm" : "package",
          riskBadge: "EXTERNAL",
          riskScore: 0,
          exportedFuncCount: 0,
          crossingFuncCount: 0,
          usesBanker: false,
          usesOriginSend: false,
          inDegree: (scanData.reverseIndex[ext] ?? []).length,
          blastRadiusCount: scanData.blastRadii[ext]?.count ?? 0,
          isExternal: true,
        });
      }
    }

    return rows
      .filter((r) => !needle || r.pkgPath.toLowerCase().includes(needle) || r.riskBadge.toLowerCase().includes(needle))
      .sort(
        (a, b) =>
          b.riskScore - a.riskScore ||
          b.blastRadiusCount - a.blastRadiusCount ||
          a.pkgPath.localeCompare(b.pkgPath)
      );
  }, [scanData, showExternal, matrixFilter]);

  async function handleCopyMermaid() {
    if (!scanData?.mermaid) return;
    try {
      await navigator.clipboard.writeText(scanData.mermaid);
      setCopiedMermaid(true);
      setTimeout(() => setCopiedMermaid(false), 1800);
    } catch {
      // Clipboard blocked in headless browser; ignore silently
    }
  }

  function handleDownloadSnapshot() {
    if (!scanData) return;
    const blob = new Blob([JSON.stringify(scanData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = scanData.prefix.replace(/[^a-zA-Z0-9_-]+/g, "-");
    a.href = url;
    a.download = `cartograph-${slug}-h${scanData.status.latestBlockHeight}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel-card" id="explorer" aria-label="Dependency Graph Explorer">
      <div className="panel-header">
        <div className="panel-title-wrap">
          <h2 className="panel-title">Dependency Topology &amp; Blast Radius</h2>
          <p className="panel-subtitle">
            {scanData
              ? `${scanData.scannedCount} scanned (${scanData.totalMatchingPaths} matched under ${scanData.prefix}) · ${scanData.edges.length} directed edges · ${scanData.cycles.length} cycle(s)`
              : "Loading live onyx-1 dependency topology..."}
          </p>
        </div>

        <div className="tab-group" role="tablist" aria-label="Explorer view modes">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "graph"}
            className={`tab-btn ${viewMode === "graph" ? "active" : ""}`}
            onClick={() => setViewMode("graph")}
          >
            Graph View
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "matrix"}
            className={`tab-btn ${viewMode === "matrix" ? "active" : ""}`}
            onClick={() => setViewMode("matrix")}
          >
            Matrix Table
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "mermaid"}
            className={`tab-btn ${viewMode === "mermaid" ? "active" : ""}`}
            onClick={() => setViewMode("mermaid")}
          >
            Mermaid Export
          </button>
        </div>
      </div>

      <div className="graph-toolbar">
        <div className="legend-row">
          {(["TREASURY_CRITICAL", "STATEFUL", "READ_ONLY", "PURE", "EXTERNAL"] as DisplayRiskBadge[]).map(
            (badge) => (
              <span key={badge} className="legend-item">
                <span
                  className="legend-dot"
                  style={{ backgroundColor: RISK_COLORS[badge].dot }}
                />
                <span>{badge}</span>
              </span>
            )
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 11.5,
              color: "var(--text-secondary)",
              cursor: "pointer",
              marginRight: 4,
            }}
          >
            <input
              type="checkbox"
              checked={showExternal}
              onChange={(e) => setShowExternal(e.target.checked)}
            />
            External imports
          </label>

          {viewMode === "graph" && (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                title="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setZoom(1)}
                title="Reset zoom"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
                title="Zoom in"
              >
                +
              </button>
            </>
          )}

          <button
            type="button"
            className="btn-secondary"
            onClick={handleDownloadSnapshot}
            disabled={!scanData}
          >
            Snapshot JSON
          </button>
        </div>
      </div>

      {loading && !scanData ? (
        <div className="empty-state">
          Crawling live <span className="mono">rpc.onyx.testnets.gno.land</span> via{" "}
          <span className="mono">vm/qpaths</span>, <span className="mono">vm/qfile</span>, and{" "}
          <span className="mono">vm/qfuncs</span>...
        </div>
      ) : null}

      {scanData && viewMode === "graph" && (
        <div className="svg-viewport">
          {layout.nodes.length === 0 ? (
            <div className="empty-state">
              No packages matched prefix <span className="mono">{scanData.prefix}</span>.
            </div>
          ) : (
            <svg
              className="graph-svg"
              width={Math.round(layout.svgWidth * zoom)}
              height={Math.round(layout.svgHeight * zoom)}
              viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
              role="img"
              aria-label="Interactive dependency graph"
            >
              <defs>
                <marker
                  id="arrow-default"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#475569" />
                </marker>
                <marker
                  id="arrow-outgoing"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#22d3ee" />
                </marker>
                <marker
                  id="arrow-incoming"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f43f5e" />
                </marker>
              </defs>

              {/* Directed edges */}
              {layout.edges.map((edge) => {
                const src = layout.nodeByPath.get(edge.from);
                const dst = layout.nodeByPath.get(edge.to);
                if (!src || !dst) return null;

                const isOutgoingFromSelected = selectedPath === edge.from;
                const isIncomingToSelected =
                  selectedPath === edge.to ||
                  (highlightSets.transitiveBlast.has(edge.from) &&
                    (edge.to === selectedPath || highlightSets.transitiveBlast.has(edge.to)));

                const hasSelection = Boolean(selectedPath && layout.nodeByPath.has(selectedPath));
                const stroke = isOutgoingFromSelected
                  ? "#22d3ee"
                  : isIncomingToSelected
                    ? "#f43f5e"
                    : "#334155";
                const opacity = hasSelection
                  ? isOutgoingFromSelected || isIncomingToSelected
                    ? 0.95
                    : 0.16
                  : 0.55;
                const strokeWidth = isOutgoingFromSelected || isIncomingToSelected ? 2.1 : 1.25;
                const markerEnd = isOutgoingFromSelected
                  ? "url(#arrow-outgoing)"
                  : isIncomingToSelected
                    ? "url(#arrow-incoming)"
                    : "url(#arrow-default)";

                const x1 = src.x + src.width;
                const y1 = src.y + src.height / 2;
                const x2 = dst.x;
                const y2 = dst.y + dst.height / 2;

                let d: string;
                if (x2 >= x1 + 12) {
                  const dx = Math.max(36, (x2 - x1) * 0.5);
                  d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                } else {
                  // Back-edge or same-column edge curves cleanly above/below
                  const curveOffset = src.y <= dst.y ? -42 : 42;
                  const midX = (src.x + dst.x + src.width) / 2;
                  const midY = (y1 + y2) / 2 + curveOffset;
                  d = `M ${src.x + src.width / 2} ${src.y} Q ${midX} ${midY}, ${dst.x + dst.width / 2} ${dst.y}`;
                }

                return (
                  <path
                    key={`${edge.from}->${edge.to}`}
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeOpacity={opacity}
                    markerEnd={markerEnd}
                  />
                );
              })}

              {/* Nodes */}
              {layout.nodes.map((node) => {
                const palette = RISK_COLORS[node.riskBadge];
                const isSelected = node.pkgPath === selectedPath;
                const isImportTarget = highlightSets.outgoing.has(node.pkgPath);
                const isDependent = highlightSets.transitiveBlast.has(node.pkgPath);
                const hasSelection = Boolean(selectedPath && layout.nodeByPath.has(selectedPath));
                const dimmed =
                  hasSelection && !isSelected && !isImportTarget && !isDependent;

                const labelText =
                  node.shortLabel.length > 25
                    ? `…${node.shortLabel.slice(-24)}`
                    : node.shortLabel;

                return (
                  <g
                    key={node.pkgPath}
                    className="graph-node-group"
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={dimmed ? 0.35 : 1}
                    onClick={() => onSelectPath(node.pkgPath)}
                  >
                    <title>{`${node.pkgPath}\nRisk: ${node.riskBadge} (score ${node.riskScore})\nIn-degree: ${node.inDegree} · Blast radius: ${node.blastRadiusCount}`}</title>
                    <rect
                      className="node-box"
                      width={node.width}
                      height={node.height}
                      rx={8}
                      fill={palette.fill}
                      stroke={
                        isSelected
                          ? "#f8fafc"
                          : isImportTarget
                            ? "#22d3ee"
                            : isDependent
                              ? "#f43f5e"
                              : palette.stroke
                      }
                      strokeWidth={isSelected ? 2.4 : isImportTarget || isDependent ? 1.8 : 1.2}
                      strokeDasharray={node.isExternal ? "4 3" : undefined}
                    />
                    <circle cx={14} cy={18} r={4.5} fill={palette.dot} />
                    <text
                      x={25}
                      y={21}
                      fill="#f8fafc"
                      fontSize={11.5}
                      fontWeight={700}
                      fontFamily="var(--font-mono)"
                    >
                      {labelText}
                    </text>
                    <text
                      x={14}
                      y={42}
                      fill={palette.text}
                      fontSize={10}
                      fontFamily="var(--font-mono)"
                    >
                      {node.isExternal
                        ? `EXT · in:${node.inDegree} · blast:${node.blastRadiusCount}`
                        : `${node.riskBadge.slice(0, 8)} · x:${node.crossingCount} · blast:${node.blastRadiusCount}`}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      )}

      {scanData && viewMode === "matrix" && (
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="search"
            className="field-input"
            placeholder="Filter scanned nodes by path or risk badge..."
            value={matrixFilter}
            onChange={(e) => setMatrixFilter(e.target.value)}
            aria-label="Filter matrix rows"
          />
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Package / Realm</th>
                  <th>Risk</th>
                  <th>Score</th>
                  <th>Crossing</th>
                  <th>Primitives</th>
                  <th>In-Deg</th>
                  <th>Blast</th>
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => (
                  <tr
                    key={row.pkgPath}
                    className={row.pkgPath === selectedPath ? "selected-row" : undefined}
                  >
                    <td>
                      <button
                        type="button"
                        className="path-link-btn"
                        onClick={() => onSelectPath(row.pkgPath)}
                      >
                        {row.pkgPath}
                      </button>
                    </td>
                    <td>
                      <RiskBadge badge={row.riskBadge} />
                    </td>
                    <td className="mono">{row.isExternal ? "—" : row.riskScore}</td>
                    <td className="mono">
                      {row.isExternal ? "—" : `${row.crossingFuncCount}/${row.exportedFuncCount}`}
                    </td>
                    <td className="mono" style={{ fontSize: 11 }}>
                      {row.isExternal
                        ? "external"
                        : [
                            row.usesBanker ? "banker" : "",
                            row.usesOriginSend ? "OriginSend" : "",
                          ]
                            .filter(Boolean)
                            .join(", ") || "none"}
                    </td>
                    <td className="mono">{row.inDegree}</td>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {row.blastRadiusCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {scanData && viewMode === "mermaid" && (
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="copy-row">
            <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Generated deterministically by <span className="mono">@cartograph/core</span>{" "}
              <span className="mono">toMermaidGraph()</span>
            </span>
            <button type="button" className="btn-secondary" onClick={handleCopyMermaid}>
              {copiedMermaid ? "Copied Mermaid!" : "Copy Mermaid"}
            </button>
          </div>
          <pre className="code-box" style={{ maxHeight: 480 }}>
            {scanData.mermaid}
          </pre>
        </div>
      )}
    </section>
  );
}
