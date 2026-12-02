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
  outDegree: number;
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

function formatSvgPathLabel(shortPath: string, maxLen = 25): string {
  if (shortPath.length <= maxLen) return shortPath;
  const keepTail = Math.min(14, Math.floor(maxLen * 0.56));
  const keepHead = maxLen - keepTail - 1;
  return `${shortPath.slice(0, keepHead)}…${shortPath.slice(-keepTail)}`;
}

export function DependencyGraph({
  scanData,
  loading,
  selectedPath,
  onSelectPath,
}: DependencyGraphProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("graph");
  const [showExternal, setShowExternal] = useState(true);
  const [fitMode, setFitMode] = useState(true);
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

    // Deterministic longest-path layering: importers (left) -> imported deps (right)
    const layerMap = new Map<string, number>();
    for (const k of allKeys) {
      layerMap.set(k, 0);
    }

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

    let maxScannedLayer = 0;
    for (const k of scannedKeys) {
      maxScannedLayer = Math.max(maxScannedLayer, layerMap.get(k) ?? 0);
    }
    for (const ext of externalKeys) {
      const current = layerMap.get(ext) ?? 0;
      layerMap.set(ext, Math.max(current, Math.min(maxScannedLayer + 1, 8)));
    }

    const layers = new Map<number, string[]>();
    for (const k of allKeys) {
      const l = layerMap.get(k) ?? 0;
      const bucket = layers.get(l) ?? [];
      bucket.push(k);
      layers.set(l, bucket);
    }

    const sortedLayerNums = [...layers.keys()].sort((a, b) => a - b);
    const nodeWidth = 204;
    const nodeHeight = 44;
    const colGap = 68;
    const subColGap = 24;
    const rowGap = 10;
    const padX = 24;
    const padY = 24;

    const positioned: PositionedNode[] = [];
    const nodeByPath = new Map<string, PositionedNode>();

    let cursorX = padX;
    let maxRight = padX + nodeWidth;
    let maxBottom = padY + nodeHeight;

    sortedLayerNums.forEach((layerNum, layerIdx) => {
      const list = layers.get(layerNum) ?? [];
      list.sort((a, b) => {
        const degA = (scanData.reverseIndex[a] ?? []).length;
        const degB = (scanData.reverseIndex[b] ?? []).length;
        return degB - degA || a.localeCompare(b);
      });

      // Split any tall column (> 8 nodes, especially External) into tidy sub-columns
      const subCols = list.length > 8 ? Math.max(2, Math.ceil(list.length / 9)) : 1;
      const rowsPerSubCol = Math.ceil(list.length / subCols);

      list.forEach((pkgPath, itemIdx) => {
        const subCol = Math.floor(itemIdx / rowsPerSubCol);
        const rowIdx = itemIdx % rowsPerSubCol;
        const x = cursorX + subCol * (nodeWidth + subColGap);
        // Top-align every column at y = 24
        const y = padY + rowIdx * (nodeHeight + rowGap);

        const coreNode = scanData.nodes[pkgPath];
        const inDegree = (scanData.reverseIndex[pkgPath] ?? []).length;
        const outDegree = (scanData.adjacency[pkgPath] ?? []).length;
        const blastRadiusCount =
          scanData.blastRadii[pkgPath]?.count ?? coreNode?.blastRadiusCount ?? 0;

        const item: PositionedNode = {
          pkgPath,
          shortLabel: shortenGnoPath(pkgPath),
          riskBadge: coreNode ? coreNode.riskBadge : "EXTERNAL",
          riskScore: coreNode?.riskScore ?? 0,
          crossingCount: coreNode?.crossingFuncCount ?? 0,
          inDegree,
          outDegree,
          blastRadiusCount,
          isExternal: !coreNode,
          layer: layerIdx,
          x,
          y,
          width: nodeWidth,
          height: nodeHeight,
        };
        positioned.push(item);
        nodeByPath.set(pkgPath, item);

        maxRight = Math.max(maxRight, x + nodeWidth);
        maxBottom = Math.max(maxBottom, y + nodeHeight);
      });

      const layerWidth = subCols * nodeWidth + (subCols - 1) * subColGap;
      cursorX += layerWidth + colGap;
    });

    return {
      nodes: positioned,
      nodeByPath,
      edges: visibleEdges,
      svgWidth: Math.max(480, maxRight + padX),
      svgHeight: Math.max(300, maxBottom + padY),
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
      .filter(
        (r) =>
          !needle ||
          r.pkgPath.toLowerCase().includes(needle) ||
          r.riskBadge.toLowerCase().includes(needle)
      )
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

  function handleZoomOut() {
    setFitMode(false);
    setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))));
  }

  function handleZoomIn() {
    setFitMode(false);
    setZoom((z) => (fitMode ? 1.15 : Math.min(1.8, Number((z + 0.15).toFixed(2)))));
  }

  function handleFitReset() {
    setFitMode(true);
    setZoom(1);
  }

  return (
    <section
      className="workbench-pane explorer-pane"
      id="explorer"
      aria-label="Dependency Graph Explorer"
    >
      {/* 40px Toolbar */}
      <div className="pane-toolbar">
        <div className="seg-tabs" role="tablist" aria-label="Explorer view modes">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "graph"}
            className={`seg-tab ${viewMode === "graph" ? "active" : ""}`}
            onClick={() => setViewMode("graph")}
          >
            Graph
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "matrix"}
            className={`seg-tab ${viewMode === "matrix" ? "active" : ""}`}
            onClick={() => setViewMode("matrix")}
          >
            Matrix
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "mermaid"}
            className={`seg-tab ${viewMode === "mermaid" ? "active" : ""}`}
            onClick={() => setViewMode("mermaid")}
          >
            Mermaid
          </button>
        </div>

        <div className="toolbar-actions">
          <label className="ext-toggle">
            <input
              type="checkbox"
              checked={showExternal}
              onChange={(e) => setShowExternal(e.target.checked)}
            />
            <span>External</span>
          </label>

          {viewMode === "graph" && (
            <div className="zoom-group" role="group" aria-label="Graph zoom controls">
              <button
                type="button"
                className="zoom-btn"
                onClick={handleZoomOut}
                title="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                className={`zoom-btn ${fitMode ? "active" : ""}`}
                onClick={handleFitReset}
                title="Fit graph to canvas"
              >
                Fit
              </button>
              <button
                type="button"
                className="zoom-btn"
                onClick={handleZoomIn}
                title="Zoom in"
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn-ghost"
            onClick={() => void handleCopyMermaid()}
            disabled={!scanData}
            title="Copy Mermaid DAG"
          >
            {copiedMermaid ? "Copied" : "Copy Mermaid"}
          </button>

          <button
            type="button"
            className="btn-ghost"
            onClick={handleDownloadSnapshot}
            disabled={!scanData}
            title="Download Snapshot JSON"
          >
            JSON
          </button>
        </div>
      </div>

      {loading && !scanData ? (
        <div className="svg-viewport">
          <div className="empty-state">
            Crawling <span className="mono">rpc.onyx.testnets.gno.land</span>...
          </div>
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
              width={fitMode ? "100%" : Math.round(layout.svgWidth * zoom)}
              height={fitMode ? "100%" : Math.round(layout.svgHeight * zoom)}
              viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
              preserveAspectRatio="xMidYMin meet"
              role="img"
              aria-label="Interactive dependency graph"
            >
              <defs>
                <marker
                  id="arrow-default"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#3F3F46" />
                </marker>
                <marker
                  id="arrow-outgoing"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#D4D4D8" />
                </marker>
                <marker
                  id="arrow-incoming"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#3B82F6" />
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
                const stroke = isIncomingToSelected
                  ? "#3B82F6"
                  : isOutgoingFromSelected
                    ? "#D4D4D8"
                    : "#27272A";
                const opacity = hasSelection
                  ? isIncomingToSelected || isOutgoingFromSelected
                    ? 0.96
                    : 0.22
                  : 0.9;
                const strokeWidth = isIncomingToSelected
                  ? 1.6
                  : isOutgoingFromSelected
                    ? 1.4
                    : 1;
                const markerEnd = isIncomingToSelected
                  ? "url(#arrow-incoming)"
                  : isOutgoingFromSelected
                    ? "url(#arrow-outgoing)"
                    : "url(#arrow-default)";

                const x1 = src.x + src.width;
                const y1 = src.y + src.height / 2;
                const x2 = dst.x;
                const y2 = dst.y + dst.height / 2;

                let d: string;
                if (x2 >= x1 + 12) {
                  const dx = Math.max(28, (x2 - x1) * 0.48);
                  d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                } else {
                  const curveOffset = src.y <= dst.y ? -36 : 36;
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

                const labelText = formatSvgPathLabel(node.shortLabel, 25);
                const metaText = `${palette.shortLabel} · ${node.inDegree} in · ${node.outDegree} out`;

                return (
                  <g
                    key={node.pkgPath}
                    className="graph-node-group"
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={dimmed ? 0.42 : 1}
                    onClick={() => onSelectPath(node.pkgPath)}
                  >
                    <title>{`${node.pkgPath}\nRisk: ${node.riskBadge} (score ${node.riskScore})\nIn: ${node.inDegree} · Out: ${node.outDegree} · Blast: ${node.blastRadiusCount}`}</title>
                    <rect
                      className="node-box"
                      width={node.width}
                      height={node.height}
                      rx={4}
                      fill={isSelected ? "#18181B" : "#111113"}
                      stroke={
                        isSelected
                          ? "#3B82F6"
                          : isImportTarget || isDependent
                            ? "#52525B"
                            : "#27272A"
                      }
                      strokeWidth={isSelected ? 1.6 : 1}
                      strokeDasharray={node.isExternal ? "3 3" : undefined}
                    />
                    {palette.hollow ? (
                      <circle
                        cx={13}
                        cy={14.5}
                        r={2.5}
                        fill="none"
                        stroke={palette.dot}
                        strokeWidth={1.3}
                      />
                    ) : (
                      <circle cx={13} cy={14.5} r={2.5} fill={palette.dot} />
                    )}
                    <text
                      x={22}
                      y={18}
                      fill="#FAFAFA"
                      fontSize={11}
                      fontWeight={500}
                      fontFamily="var(--font-mono)"
                    >
                      {labelText}
                    </text>
                    <text
                      x={12}
                      y={34}
                      fill={node.isExternal ? "#71717A" : "#A1A1AA"}
                      fontSize={9.5}
                      fontFamily="var(--font-mono)"
                    >
                      {metaText}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      )}

      {scanData && viewMode === "matrix" && (
        <div className="matrix-wrap">
          <div className="matrix-filter-bar">
            <input
              type="search"
              className="field-input"
              style={{ width: "100%" }}
              placeholder="Filter packages or risk level..."
              value={matrixFilter}
              onChange={(e) => setMatrixFilter(e.target.value)}
              aria-label="Filter matrix rows"
            />
          </div>
          <div className="table-scroll">
            <table className="data-table matrix-table">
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
                {matrixRows.map((row) => {
                  const hasGnoPrefix = row.pkgPath.startsWith("gno.land/");
                  const shortName = hasGnoPrefix
                    ? row.pkgPath.slice("gno.land/".length)
                    : row.pkgPath;
                  return (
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
                          {hasGnoPrefix && (
                            <span className="path-prefix-muted">gno.land/</span>
                          )}
                          <span>{shortName}</span>
                        </button>
                      </td>
                      <td>
                        <RiskBadge badge={row.riskBadge} short />
                      </td>
                      <td className="mono">{row.isExternal ? "—" : row.riskScore}</td>
                      <td className="mono">
                        {row.isExternal
                          ? "—"
                          : `${row.crossingFuncCount}/${row.exportedFuncCount}`}
                      </td>
                      <td className="mono" style={{ color: "var(--text-secondary)" }}>
                        {row.isExternal
                          ? "external"
                          : [
                              row.usesBanker ? "banker" : "",
                              row.usesOriginSend ? "OriginSend" : "",
                            ]
                              .filter(Boolean)
                              .join(", ") || "—"}
                      </td>
                      <td className="mono">{row.inDegree}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {row.blastRadiusCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {scanData && viewMode === "mermaid" && (
        <div className="mermaid-wrap">
          <div className="code-well" style={{ flex: "1 1 auto" }}>
            <div className="code-well-header">
              <span>Mermaid DAG · {scanData.prefix}</span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void handleCopyMermaid()}
              >
                {copiedMermaid ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-well-body" style={{ flex: "1 1 auto" }}>
              {scanData.mermaid}
            </pre>
          </div>
        </div>
      )}

      {/* Compact Footer Legend */}
      <div className="graph-footer">
        <div className="legend-row">
          {(
            [
              "TREASURY_CRITICAL",
              "STATEFUL",
              "READ_ONLY",
              "PURE",
              "EXTERNAL",
            ] as DisplayRiskBadge[]
          ).map((badge) => {
            const cfg = RISK_COLORS[badge];
            return (
              <span key={badge} className="legend-item">
                <span
                  className={`risk-dot ${cfg.hollow ? "hollow" : ""}`}
                  style={cfg.hollow ? undefined : { backgroundColor: cfg.dot }}
                />
                <span>{cfg.shortLabel}</span>
              </span>
            );
          })}
        </div>
        {scanData && (
          <div className="legend-row" style={{ color: "var(--text-muted)" }}>
            <span>
              {scanData.scannedCount} scanned · {scanData.edges.length} edges
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
