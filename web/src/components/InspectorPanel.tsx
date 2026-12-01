"use client";

import React, { useEffect, useState } from "react";
import type { InspectApiResponse, RenderApiResponse, ScanApiResponse } from "@/lib/types";
import { RiskBadge } from "./RiskBadge";

type InspectorTab = "abi" | "render" | "docs";

interface InspectorPanelProps {
  selectedPath: string;
  inspectData: InspectApiResponse | null;
  loading: boolean;
  error: string | null;
  scanData: ScanApiResponse | null;
  onInspectPath: (pkgPath: string) => void;
}

function formatParams(
  items: Array<{ name: string; type: string }>
): string {
  return items
    .map((p) => {
      const t = p.type.includes(".uverse.realm") ? "realm" : p.type;
      return p.name ? `${p.name} ${t}` : t;
    })
    .join(", ");
}

export function InspectorPanel({
  selectedPath,
  inspectData,
  loading,
  error,
  scanData,
  onInspectPath,
}: InspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("abi");
  const [subPathInput, setSubPathInput] = useState("");
  const [customRenderText, setCustomRenderText] = useState<string | null>(null);
  const [customRenderLoading, setCustomRenderLoading] = useState(false);
  const [customRenderError, setCustomRenderError] = useState<string | null>(null);

  // Reset subpath state when switching inspected package
  useEffect(() => {
    setSubPathInput("");
    setCustomRenderText(null);
    setCustomRenderError(null);
  }, [selectedPath]);

  const analysis = inspectData?.analysis;
  const doc = inspectData?.doc;
  const blast = selectedPath ? scanData?.blastRadii[selectedPath] : undefined;
  const directDependents = selectedPath ? scanData?.reverseIndex[selectedPath] ?? [] : [];

  async function handleRenderSubpath(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPath) return;
    setCustomRenderLoading(true);
    setCustomRenderError(null);
    try {
      const params = new URLSearchParams({
        path: selectedPath,
        subpath: subPathInput.trim(),
      });
      const res = await fetch(`/api/render?${params.toString()}`);
      const json = (await res.json()) as RenderApiResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setCustomRenderText(json.rendered);
    } catch (err) {
      setCustomRenderError(err instanceof Error ? err.message : String(err));
    } finally {
      setCustomRenderLoading(false);
    }
  }

  const displayedRender =
    customRenderText !== null ? customRenderText : inspectData?.renderPreview ?? null;

  return (
    <aside className="panel-card" id="inspect-panel" aria-label="Deep Realm Inspector">
      <div className="panel-header">
        <div className="panel-title-wrap">
          <h2 className="panel-title">Deep Realm &amp; ABI Inspector</h2>
          <p className="panel-subtitle">
            Live <span className="mono">vm/qfuncs</span>, crossing surface,{" "}
            <span className="mono">vm/qdoc</span> &amp; <span className="mono">vm/qrender</span>
          </p>
        </div>
        {inspectData?.status && (
          <span className="mini-pill">
            #{inspectData.status.latestBlockHeight.toLocaleString()}
          </span>
        )}
      </div>

      <div className="inspector-body">
        {!selectedPath ? (
          <div className="empty-state">
            Click any node in the graph or enter a Gno path above to inspect its live ABI,
            crossing surface, and <span className="mono">Render()</span> output.
          </div>
        ) : null}

        {loading && (
          <div className="empty-state" style={{ padding: "18px 12px" }}>
            Inspecting <span className="mono">{selectedPath}</span> on live{" "}
            <span className="mono">onyx-1</span>...
          </div>
        )}

        {error && !loading && (
          <div className="alert-banner" style={{ marginBottom: 0 }}>
            <span>{error}</span>
          </div>
        )}

        {analysis && !loading && (
          <>
            {/* Identity & Risk Header */}
            <div className="inspector-path-header">
              <div className="inspector-path-title">{analysis.pkgPath}</div>
              <div className="inspector-badges-row">
                <RiskBadge badge={analysis.riskBadge} />
                <span className="mini-pill">score {analysis.riskScore}/100</span>
                <span className="mini-pill">{analysis.kind}</span>
                <span className="mini-pill">{analysis.gnoSourceFiles.length} .gno files</span>
                {inspectData?.cached && <span className="mini-pill">cached</span>}
              </div>
              {analysis.reasons.length > 0 && (
                <ul className="reason-list">
                  {analysis.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Security Surface Grid */}
            <div>
              <div className="section-micro-label" style={{ marginBottom: 6 }}>
                Crossing &amp; Treasury Surface
              </div>
              <div className="surface-grid">
                <div className="surface-cell">
                  <span className="surface-cell-label">Crossing (cur realm)</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.crossingFuncCount > 0 ? "val-warn" : "val-muted"
                    }`}
                  >
                    {analysis.surface.crossingFuncCount} / {analysis.surface.exportedFuncCount}
                  </span>
                </div>

                <div className="surface-cell">
                  <span className="surface-cell-label">chain/banker</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.usesBanker ? "val-danger" : "val-safe"
                    }`}
                  >
                    {analysis.surface.usesBanker ? "DETECTED" : "No"}
                  </span>
                </div>

                <div className="surface-cell">
                  <span className="surface-cell-label">OriginSend</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.usesOriginSend ? "val-danger" : "val-safe"
                    }`}
                  >
                    {analysis.surface.usesOriginSend ? "DETECTED" : "No"}
                  </span>
                </div>

                <div className="surface-cell">
                  <span className="surface-cell-label">IsUserCall Guard</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.usesIsUserCall || analysis.surface.usesAssertOriginCall
                        ? "val-safe"
                        : analysis.surface.crossingFuncCount > 0
                          ? "val-warn"
                          : "val-muted"
                    }`}
                  >
                    {analysis.surface.usesIsUserCall
                      ? "IsUserCall"
                      : analysis.surface.usesAssertOriginCall
                        ? "AssertOriginCall"
                        : "None"}
                  </span>
                </div>

                <div className="surface-cell">
                  <span className="surface-cell-label">OriginCaller</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.usesOriginCaller ? "val-info" : "val-muted"
                    }`}
                  >
                    {analysis.surface.usesOriginCaller ? "Yes" : "No"}
                  </span>
                </div>

                <div className="surface-cell">
                  <span className="surface-cell-label">gnoweb Render()</span>
                  <span
                    className={`surface-cell-val ${
                      analysis.surface.hasRender ? "val-info" : "val-muted"
                    }`}
                  >
                    {analysis.surface.hasRender ? "Exposed" : "None"}
                  </span>
                </div>
              </div>
            </div>

            {/* Transitive Blast Radius */}
            <div>
              <div className="section-micro-label" style={{ marginBottom: 6 }}>
                Who Depends on This? (Blast Radius:{" "}
                {blast ? `${blast.count} transitive / ${directDependents.length} direct` : "not in current scan"}
                )
              </div>
              {blast && blast.affectedPackages.length > 0 ? (
                <div className="chip-list">
                  {blast.affectedPackages.map((depPath) => {
                    const depth = blast.depthByPackage[depPath] ?? 1;
                    return (
                      <button
                        key={depPath}
                        type="button"
                        className="dep-chip blast"
                        onClick={() => onInspectPath(depPath)}
                        title={`Depth ${depth} dependent — click to inspect`}
                      >
                        d{depth}: {depPath.replace(/^gno\.land\//, "")}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  No scanned dependents in the active <span className="mono">{scanData?.prefix}</span> scope.
                </div>
              )}
            </div>

            {/* Direct Gno & Stdlib Imports */}
            <div>
              <div className="section-micro-label" style={{ marginBottom: 6 }}>
                Direct Imports ({analysis.imports.gnoImports.length} Gno ·{" "}
                {analysis.imports.stdlibImports.length} stdlib)
              </div>
              {analysis.imports.gnoImports.length > 0 ? (
                <div className="chip-list" style={{ marginBottom: 6 }}>
                  {analysis.imports.gnoImports.map((imp) => (
                    <button
                      key={imp}
                      type="button"
                      className="dep-chip"
                      onClick={() => onInspectPath(imp)}
                      title={`Jump to inspect ${imp}`}
                    >
                      → {imp}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
                  No Gno realm/package imports.
                </div>
              )}

              {analysis.imports.stdlibImports.length > 0 && (
                <div className="chip-list">
                  {analysis.imports.stdlibImports.map((std) => (
                    <span key={std} className="dep-chip stdlib">
                      {std}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Sub-tabs: ABI / Render / Docs */}
            <div>
              <div className="tab-group" style={{ marginBottom: 10 }}>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "abi" ? "active" : ""}`}
                  onClick={() => setActiveTab("abi")}
                >
                  Exported ABI ({analysis.funcs.length})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "render" ? "active" : ""}`}
                  onClick={() => setActiveTab("render")}
                >
                  gnoweb Render()
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "docs" ? "active" : ""}`}
                  onClick={() => setActiveTab("docs")}
                >
                  Files &amp; Docs ({analysis.files.length})
                </button>
              </div>

              {activeTab === "abi" && (
                <div className="abi-list">
                  {analysis.funcs.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      No exported <span className="mono">vm/qfuncs</span> signatures returned for this path.
                    </div>
                  ) : (
                    analysis.funcs.map((fn, idx) => {
                      const paramsStr = formatParams(fn.params);
                      const resultsStr = formatParams(fn.results);
                      const sig = `func ${fn.funcName}(${paramsStr})${
                        resultsStr
                          ? fn.results.length > 1
                            ? ` (${resultsStr})`
                            : ` ${resultsStr}`
                          : ""
                      }`;
                      return (
                        <div key={`${fn.funcName}-${idx}`} className="abi-item">
                          <div className="abi-item-top">
                            <span className="mono" style={{ fontWeight: 700, color: "#f8fafc", fontSize: 12 }}>
                              {fn.funcName}
                            </span>
                            <span className={fn.isCrossing ? "tag-crossing" : "tag-readonly"}>
                              {fn.isCrossing ? "CROSSING" : "READ"}
                            </span>
                          </div>
                          <div className="abi-sig">{sig}</div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {activeTab === "render" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <form className="inline-form" onSubmit={handleRenderSubpath}>
                    <input
                      type="text"
                      className="field-input"
                      placeholder='Render subpath (e.g. "" or "foo/bar")'
                      value={subPathInput}
                      onChange={(e) => setSubPathInput(e.target.value)}
                      aria-label="Render subpath"
                    />
                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={customRenderLoading}
                    >
                      {customRenderLoading ? "Rendering..." : "Fetch Render"}
                    </button>
                  </form>

                  {customRenderError && (
                    <div className="alert-banner" style={{ marginBottom: 0 }}>
                      <span>{customRenderError}</span>
                    </div>
                  )}

                  {inspectData?.renderError && customRenderText === null && (
                    <div style={{ fontSize: 12, color: "var(--amber)" }}>
                      Render error: {inspectData.renderError}
                    </div>
                  )}

                  {displayedRender !== null ? (
                    <pre className="render-preview-box">{displayedRender || "(empty Render output)"}</pre>
                  ) : (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      This {analysis.kind} does not expose a <span className="mono">Render(string) string</span> entrypoint.
                    </div>
                  )}
                </div>
              )}

              {activeTab === "docs" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {doc?.packageLine && (
                    <div className="code-box">{doc.packageLine}</div>
                  )}
                  {doc?.packageDoc ? (
                    <div className="code-box">{doc.packageDoc}</div>
                  ) : (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      No package-level doc comment in <span className="mono">vm/qdoc</span>.
                    </div>
                  )}
                  <div>
                    <div className="section-micro-label" style={{ marginBottom: 6 }}>
                      On-Chain Files ({analysis.files.length})
                    </div>
                    <div className="chip-list">
                      {analysis.files.map((f) => (
                        <span key={f} className="mini-pill">
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
