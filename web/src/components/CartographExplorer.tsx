"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InspectApiResponse, ScanApiResponse } from "@/lib/types";
import { DependencyGraph } from "./DependencyGraph";
import { InspectorPanel } from "./InspectorPanel";
import { OnChainAndMcpSection } from "./OnChainAndMcpSection";

const PRESET_SCOPES = [
  { label: "r/sys", prefix: "gno.land/r/sys" },
  { label: "r/gov", prefix: "gno.land/r/gov" },
  { label: "r/gnoland", prefix: "gno.land/r/gnoland" },
  { label: "p/nt", prefix: "gno.land/p/nt" },
  { label: "p/moul", prefix: "gno.land/p/moul" },
] as const;

type NavSection = "explorer" | "atlas" | "mcp";

const NAV_ITEMS: Array<{ id: NavSection; label: string; href: string }> = [
  { id: "explorer", label: "Explorer", href: "#explorer" },
  { id: "atlas", label: "Atlas", href: "#onchain-atlas" },
  { id: "mcp", label: "MCP & CLI", href: "#mcp-cli" },
];

export function CartographExplorer() {
  const [activeNav, setActiveNav] = useState<NavSection>("explorer");
  const [activePrefix, setActivePrefix] = useState("gno.land/r/sys");
  const [prefixInput, setPrefixInput] = useState("gno.land/r/sys");
  const [limit, setLimit] = useState(18);
  const [scanData, setScanData] = useState<ScanApiResponse | null>(null);
  const [scanLoading, setScanLoading] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);

  const [inspectInput, setInspectInput] = useState("gno.land/r/sys/users");
  const [selectedPath, setSelectedPath] = useState("");
  const [inspectData, setInspectData] = useState<InspectApiResponse | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const inspectRequestIdRef = useRef(0);
  const scanRequestIdRef = useRef(0);

  const runInspect = useCallback(async (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    const normalized = trimmed.startsWith("gno.land/")
      ? trimmed
      : `gno.land/${trimmed.replace(/^\/+/, "")}`;

    const reqId = ++inspectRequestIdRef.current;
    setSelectedPath(normalized);
    setInspectInput(normalized);
    setInspectLoading(true);
    setInspectError(null);

    try {
      const params = new URLSearchParams({ path: normalized });
      const res = await fetch(`/api/inspect?${params.toString()}`);
      const json = (await res.json()) as InspectApiResponse & { error?: string };
      if (reqId !== inspectRequestIdRef.current) return;
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setInspectData(json);
    } catch (err) {
      if (reqId !== inspectRequestIdRef.current) return;
      setInspectError(err instanceof Error ? err.message : String(err));
      setInspectData(null);
    } finally {
      if (reqId === inspectRequestIdRef.current) {
        setInspectLoading(false);
      }
    }
  }, []);

  const runScan = useCallback(
    async (rawPrefix: string, nextLimit: number, autoSelectDefault = true, fresh = false) => {
      const trimmed = rawPrefix.trim() || "gno.land/r/sys";
      const normalized = trimmed.startsWith("gno.land/")
        ? trimmed
        : `gno.land/${trimmed.replace(/^\/+/, "")}`;

      const reqId = ++scanRequestIdRef.current;
      setActivePrefix(normalized);
      setPrefixInput(normalized);
      setScanLoading(true);
      setScanError(null);

      try {
        const params = new URLSearchParams({
          prefix: normalized,
          limit: String(nextLimit),
        });
        if (fresh) params.set("fresh", "1");
        const res = await fetch(`/api/scan?${params.toString()}`);
        const json = (await res.json()) as ScanApiResponse & { error?: string };
        if (reqId !== scanRequestIdRef.current) return;
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        setScanData(json);

        if (autoSelectDefault) {
          const nodeKeys = Object.keys(json.nodes);
          const preferred =
            (json.nodes["gno.land/r/sys/users"] ? "gno.land/r/sys/users" : null) ??
            json.topHubs.find((h) => h.analyzed)?.pkgPath ??
            nodeKeys[0];
          if (preferred) {
            void runInspect(preferred);
          }
        }
      } catch (err) {
        if (reqId !== scanRequestIdRef.current) return;
        setScanError(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqId === scanRequestIdRef.current) {
          setScanLoading(false);
        }
      }
    },
    [runInspect]
  );

  // Auto-load gno.land/r/sys LIVE on initial page load
  useEffect(() => {
    void runScan("gno.land/r/sys", 18, true);
  }, [runScan]);

  const kpis = useMemo(() => {
    if (!scanData) {
      return {
        treasuryCount: 0,
        statefulCount: 0,
        topHub: null as ScanApiResponse["topHubs"][number] | null,
      };
    }

    let treasuryCount = 0;
    let statefulCount = 0;
    for (const node of Object.values(scanData.nodes)) {
      if (node.riskBadge === "TREASURY_CRITICAL") treasuryCount++;
      else if (node.riskBadge === "STATEFUL") statefulCount++;
    }

    return {
      treasuryCount,
      statefulCount,
      topHub: scanData.topHubs[0] ?? null,
    };
  }, [scanData]);

  const liveStatus = inspectData?.status ?? scanData?.status ?? null;

  function handlePresetClick(prefix: string) {
    void runScan(prefix, limit, true);
  }

  function handleScanSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runScan(prefixInput, limit, true);
  }

  function handleInspectSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runInspect(inspectInput);
  }

  function handleInspectFromAtlas(pkgPath: string) {
    void runInspect(pkgPath);
    const target = document.getElementById("inspect-panel");
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  const dotClass =
    scanError && !liveStatus
      ? "status-dot error"
      : scanLoading && !liveStatus
        ? "status-dot loading"
        : "status-dot";

  return (
    <>
      {/* 48px Architectural Header */}
      <header className="site-header">
        <div className="header-bar">
          <div className="header-brand">
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
            >
              <line x1="9" y1="3.5" x2="4" y2="13.5" stroke="#52525B" strokeWidth="1.25" />
              <line x1="9" y1="3.5" x2="14" y2="13.5" stroke="#52525B" strokeWidth="1.25" />
              <line x1="4" y1="13.5" x2="14" y2="13.5" stroke="#3F3F46" strokeWidth="1.25" />
              <circle cx="9" cy="3.5" r="2" fill="#FAFAFA" />
              <circle cx="4" cy="13.5" r="2" fill="#A1A1AA" />
              <circle cx="14" cy="13.5" r="2" fill="#A1A1AA" />
            </svg>
            <h1 className="header-title">CARTOGRAPH</h1>
            <span className="header-sep">/</span>
            <span className="header-chain">onyx-1</span>
          </div>

          <nav className="header-nav-desktop" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.id}
                href={item.href}
                className={`header-nav-link ${activeNav === item.id ? "active" : ""}`}
                onClick={() => setActiveNav(item.id)}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <button
            type="button"
            className="block-readout"
            onClick={() => void runScan(activePrefix, limit, false, true)}
            title="rpc.onyx.testnets.gno.land — Click to re-scan"
            disabled={scanLoading}
          >
            <span className={dotClass} aria-hidden="true" />
            <span>
              {liveStatus
                ? `#${liveStatus.latestBlockHeight.toLocaleString()}`
                : scanError
                  ? "offline"
                  : "connecting"}
            </span>
          </button>
        </div>

        {/* Mobile 36px nav strip */}
        <nav className="header-nav-mobile" aria-label="Mobile navigation">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              href={item.href}
              className={`header-nav-link ${activeNav === item.id ? "active" : ""}`}
              onClick={() => setActiveNav(item.id)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="app-shell">
        {/* Unified Command & Telemetry Strip */}
        <section className="command-telemetry" aria-label="Scope Controls and Telemetry">
          <div className="command-bar">
            <div className="scope-group" role="group" aria-label="Preset scopes">
              {PRESET_SCOPES.map((preset) => (
                <button
                  key={preset.prefix}
                  type="button"
                  className={`scope-btn ${activePrefix === preset.prefix ? "active" : ""}`}
                  onClick={() => handlePresetClick(preset.prefix)}
                  disabled={scanLoading}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="command-forms">
              <form className="inline-form scan-form" onSubmit={handleScanSubmit}>
                <input
                  type="text"
                  className="field-input"
                  value={prefixInput}
                  onChange={(e) => setPrefixInput(e.target.value)}
                  placeholder="gno.land/r/sys"
                  aria-label="Prefix to scan"
                />
                <select
                  className="field-select"
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  aria-label="Scan package limit"
                >
                  <option value={10}>10</option>
                  <option value={18}>18</option>
                  <option value={30}>30</option>
                </select>
                <button type="submit" className="btn-primary" disabled={scanLoading}>
                  {scanLoading ? "Scanning" : "Scan"}
                </button>
              </form>

              <form className="inline-form inspect-form" onSubmit={handleInspectSubmit}>
                <input
                  type="text"
                  className="field-input"
                  value={inspectInput}
                  onChange={(e) => setInspectInput(e.target.value)}
                  placeholder="gno.land/r/sys/users"
                  aria-label="Inspect package path"
                />
                <button type="submit" className="btn-secondary" disabled={inspectLoading}>
                  {inspectLoading ? "Loading" : "Inspect"}
                </button>
              </form>
            </div>
          </div>

          <div className="telemetry-strip" aria-label="Scan Telemetry">
            <div className="telemetry-cell">
              <span className="telemetry-label">SCANNED</span>
              <span className="telemetry-value">{scanData ? scanData.scannedCount : "—"}</span>
              <span className="telemetry-meta">
                {scanData ? `(+${scanData.externalTargets.length} ext)` : ""}
              </span>
            </div>

            <div className="telemetry-cell">
              <span className="telemetry-label">EDGES</span>
              <span className="telemetry-value">{scanData ? scanData.edges.length : "—"}</span>
              <span className="telemetry-meta">
                {scanData
                  ? `(${scanData.cycles.length} ${scanData.cycles.length === 1 ? "cycle" : "cycles"})`
                  : ""}
              </span>
            </div>

            <div className="telemetry-cell">
              <span className="telemetry-label">SURFACE</span>
              <span className="telemetry-meta" style={{ color: "var(--text)" }}>
                {scanData
                  ? `${kpis.treasuryCount} critical · ${kpis.statefulCount} stateful`
                  : "—"}
              </span>
            </div>

            <div className="telemetry-cell">
              <span className="telemetry-label">TOP HUB</span>
              {kpis.topHub ? (
                <>
                  <button
                    type="button"
                    className="telemetry-link"
                    onClick={() => void runInspect(kpis.topHub!.pkgPath)}
                    title={kpis.topHub.pkgPath}
                  >
                    {kpis.topHub.pkgPath.replace(/^gno\.land\//, "")}
                  </button>
                  <span className="telemetry-meta">
                    blast {kpis.topHub.blastRadiusCount} · in {kpis.topHub.inDegree}
                  </span>
                </>
              ) : (
                <span className="telemetry-meta">—</span>
              )}
            </div>
          </div>
        </section>

        {scanError && (
          <div className="alert-banner" role="alert">
            <span>{scanError}</span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void runScan(activePrefix, limit, false)}
            >
              Retry
            </button>
          </div>
        )}

        {/* Equal-Height Split-Pane Workbench */}
        <main className="workbench">
          <DependencyGraph
            scanData={scanData}
            loading={scanLoading}
            selectedPath={selectedPath}
            onSelectPath={(pkgPath) => void runInspect(pkgPath)}
          />

          <InspectorPanel
            selectedPath={selectedPath}
            inspectData={inspectData}
            loading={inspectLoading}
            error={inspectError}
            scanData={scanData}
            onInspectPath={(pkgPath) => void runInspect(pkgPath)}
          />
        </main>

        {/* Lower Full-Width Architectural Sections */}
        <OnChainAndMcpSection onInspectPath={handleInspectFromAtlas} />
      </div>
    </>
  );
}
