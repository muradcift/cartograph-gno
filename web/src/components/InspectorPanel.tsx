"use client";

import React, { useEffect, useState } from "react";
import type { InspectApiResponse, RenderApiResponse, ScanApiResponse } from "@/lib/types";
import { RiskBadge } from "./RiskBadge";

type InspectorTab = "abi" | "render" | "files";

interface InspectorPanelProps {
  selectedPath: string;
  inspectData: InspectApiResponse | null;
  loading: boolean;
  error: string | null;
  scanData: ScanApiResponse | null;
  onInspectPath: (pkgPath: string) => void;
}

function formatParams(items: Array<{ name: string; type: string }>): string {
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

  const displayPath = analysis?.pkgPath || selectedPath || "No package selected";
  const gnowebHref = selectedPath
    ? `https://onyx.testnets.gno.land/${selectedPath.replace(/^gno\.land\//, "")}`
    : null;

  const hasGuard = Boolean(
    analysis?.surface.usesIsUserCall || analysis?.surface.usesAssertOriginCall
  );

  return (
    <aside
      className="workbench-pane inspector-pane"
      id="inspect-panel"
      aria-label="Deep Realm Inspector"
    >
      {/* Sticky Compact Header */}
      <div className="inspector-header">
        <div className="inspector-header-top">
          <div className="inspector-path" title={displayPath}>
            {displayPath}
          </div>
          {gnowebHref && (
            <a
              href={gnowebHref}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost"
            >
              gnoweb ↗
            </a>
          )}
        </div>

        {analysis && !loading ? (
          <div className="inspector-meta-line">
            <RiskBadge badge={analysis.riskBadge} />
            <span>·</span>
            <span>Score {analysis.riskScore}/100</span>
            <span>·</span>
            <span>{analysis.kind}</span>
            <span>·</span>
            <span>{analysis.gnoSourceFiles.length} files</span>
          </div>
        ) : (
          <div className="inspector-meta-line" style={{ color: "var(--text-muted)" }}>
            {loading
              ? `Inspecting ${selectedPath} on onyx-1...`
              : "Select a node or enter a path to inspect"}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="inspector-scroll">
        {!selectedPath && (
          <div className="empty-state">
            Click any node in the graph or enter a Gno path above to inspect its ABI,
            crossing surface, and <span className="mono">Render()</span> output.
          </div>
        )}

        {loading && (
          <div className="empty-state">
            Fetching <span className="mono">vm/qfuncs</span>,{" "}
            <span className="mono">vm/qdoc</span> &amp;{" "}
            <span className="mono">vm/qrender</span>...
          </div>
        )}

        {error && !loading && (
          <div className="alert-banner" style={{ marginBottom: 0 }}>
            <span>{error}</span>
          </div>
        )}

        {analysis && !loading && (
          <>
            {/* 2-Column Hairline Key-Value Specification Table */}
            <div>
              <div className="section-micro-label">Crossing &amp; Treasury Surface</div>
              <div className="spec-table">
                <div className="spec-cell">
                  <span className="spec-key">Crossing</span>
                  <span
                    className={`spec-val ${
                      analysis.surface.crossingFuncCount > 0 ? "val-warn" : "val-muted"
                    }`}
                  >
                    {analysis.surface.crossingFuncCount} / {analysis.surface.exportedFuncCount}
                  </span>
                </div>

                <div className="spec-cell">
                  <span className="spec-key">chain/banker</span>
                  <span
                    className={`spec-val ${
                      analysis.surface.usesBanker ? "val-danger" : "val-muted"
                    }`}
                  >
                    {analysis.surface.usesBanker ? "DETECTED" : "—"}
                  </span>
                </div>

                <div className="spec-cell">
                  <span className="spec-key">OriginSend</span>
                  <span
                    className={`spec-val ${
                      analysis.surface.usesOriginSend ? "val-danger" : "val-muted"
                    }`}
                  >
                    {analysis.surface.usesOriginSend ? "DETECTED" : "—"}
                  </span>
                </div>

                <div className="spec-cell">
                  <span className="spec-key">IsUserCall Guard</span>
                  <span
                    className={`spec-val ${
                      hasGuard
                        ? "val-safe"
                        : analysis.surface.crossingFuncCount > 0
                          ? "val-warn"
                          : "val-muted"
                    }`}
                    title={
                      analysis.surface.usesIsUserCall
                        ? "IsUserCall detected"
                        : analysis.surface.usesAssertOriginCall
                          ? "AssertOriginCall detected"
                          : "No caller guard detected"
                    }
                  >
                    {hasGuard ? "Present" : "None"}
                  </span>
                </div>

                <div className="spec-cell">
                  <span className="spec-key">OriginCaller</span>
                  <span
                    className={`spec-val ${
                      analysis.surface.usesOriginCaller ? "val-neutral" : "val-muted"
                    }`}
                  >
                    {analysis.surface.usesOriginCaller ? "DETECTED" : "—"}
                  </span>
                </div>

                <div className="spec-cell">
                  <span className="spec-key">gnoweb Render()</span>
                  <span
                    className={`spec-val ${
                      analysis.surface.hasRender ? "val-neutral" : "val-muted"
                    }`}
                  >
                    {analysis.surface.hasRender ? "Exposed" : "—"}
                  </span>
                </div>
              </div>

              {analysis.reasons.length > 0 && (
                <ul className="reason-list" style={{ marginTop: 8 }}>
                  {analysis.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Blast Radius / Direct Dependents */}
            <div>
              <div className="section-micro-label">
                Dependents &amp; Blast Radius (
                {blast
                  ? `${blast.count} transitive · ${directDependents.length} direct`
                  : "not in current scan"}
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
                        className="neutral-chip"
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
                  No scanned dependents under <span className="mono">{scanData?.prefix}</span>.
                </div>
              )}
            </div>

            {/* Direct Imports */}
            <div>
              <div className="section-micro-label">
                Direct Imports ({analysis.imports.gnoImports.length} Gno ·{" "}
                {analysis.imports.stdlibImports.length} stdlib)
              </div>
              {analysis.imports.gnoImports.length > 0 ? (
                <div className="chip-list">
                  {analysis.imports.gnoImports.map((imp) => (
                    <button
                      key={imp}
                      type="button"
                      className="neutral-chip"
                      onClick={() => onInspectPath(imp)}
                      title={`Inspect ${imp}`}
                    >
                      {imp.replace(/^gno\.land\//, "")}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  No Gno realm or package imports.
                </div>
              )}

              {analysis.imports.stdlibImports.length > 0 && (
                <div className="stdlib-line">
                  stdlib: {analysis.imports.stdlibImports.join(", ")}
                </div>
              )}
            </div>

            {/* Inner Tabs: ABI / Render() / Files */}
            <div>
              <div className="inner-tabs" role="tablist" aria-label="Inspector details">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "abi"}
                  className={`inner-tab ${activeTab === "abi" ? "active" : ""}`}
                  onClick={() => setActiveTab("abi")}
                >
                  ABI ({analysis.funcs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "render"}
                  className={`inner-tab ${activeTab === "render" ? "active" : ""}`}
                  onClick={() => setActiveTab("render")}
                >
                  Render()
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "files"}
                  className={`inner-tab ${activeTab === "files" ? "active" : ""}`}
                  onClick={() => setActiveTab("files")}
                >
                  Files ({analysis.files.length})
                </button>
              </div>

              {activeTab === "abi" && (
                <div>
                  {analysis.funcs.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      No exported <span className="mono">vm/qfuncs</span> signatures returned.
                    </div>
                  ) : (
                    analysis.funcs.map((fn, idx) => {
                      const paramsStr = formatParams(fn.params);
                      const resultsStr = formatParams(fn.results);
                      const retStr = resultsStr
                        ? fn.results.length > 1
                          ? ` (${resultsStr})`
                          : ` ${resultsStr}`
                        : "";
                      return (
                        <div key={`${fn.funcName}-${idx}`} className="abi-row">
                          <div className="abi-sig">
                            <span style={{ fontWeight: 600 }}>{fn.funcName}</span>
                            <span className="abi-params">({paramsStr})</span>
                            {retStr && <span className="abi-ret">{retStr}</span>}
                          </div>
                          <span
                            className={
                              fn.isCrossing ? "abi-tag-crossing" : "abi-tag-read"
                            }
                          >
                            {fn.isCrossing ? "CROSSING" : "READ"}
                          </span>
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
                      placeholder='Subpath (e.g. "" or "users")'
                      value={subPathInput}
                      onChange={(e) => setSubPathInput(e.target.value)}
                      aria-label="Render subpath"
                    />
                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={customRenderLoading}
                    >
                      {customRenderLoading ? "..." : "Go"}
                    </button>
                  </form>

                  {customRenderError && (
                    <div className="alert-banner" style={{ marginBottom: 0 }}>
                      <span>{customRenderError}</span>
                    </div>
                  )}

                  {inspectData?.renderError && customRenderText === null && (
                    <div style={{ fontSize: 12, color: "var(--risk-stateful)" }}>
                      Render error: {inspectData.renderError}
                    </div>
                  )}

                  {displayedRender !== null ? (
                    <pre className="render-well">
                      {displayedRender || "(empty Render output)"}
                    </pre>
                  ) : (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      This {analysis.kind} does not expose a{" "}
                      <span className="mono">Render(string) string</span> entrypoint.
                    </div>
                  )}
                </div>
              )}

              {activeTab === "files" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {doc?.packageLine && (
                    <div className="code-well">
                      <pre className="code-well-body wrap">{doc.packageLine}</pre>
                    </div>
                  )}
                  {doc?.packageDoc ? (
                    <div className="code-well">
                      <pre className="code-well-body wrap">{doc.packageDoc}</pre>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      No package-level doc comment in <span className="mono">vm/qdoc</span>.
                    </div>
                  )}
                  <div>
                    <div className="section-micro-label">
                      On-Chain Files ({analysis.files.length})
                    </div>
                    <div className="chip-list">
                      {analysis.files.map((f) => (
                        <span
                          key={f}
                          className="neutral-chip"
                          style={{ cursor: "default" }}
                        >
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
