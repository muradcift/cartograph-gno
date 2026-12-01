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

export function CartographExplorer() {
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
    async (rawPrefix: string, nextLimit: number, autoSelectDefault = true) => {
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

  return (
    <div className="app-shell">
      {/* Sticky Header */}
      <header className="site-header">
        <div className="header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="#22d3ee" strokeWidth="1.7" />
                <circle cx="12" cy="5" r="2" fill="#10b981" />
                <circle cx="6.5" cy="16.5" r="2" fill="#f59e0b" />
                <circle cx="17.5" cy="16.5" r="2" fill="#f43f5e" />
                <path
                  d="M12 7V12M12 12L7.8 15.2M12 12L16.2 15.2"
                  stroke="#94a3b8"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">CARTOGRAPH</h1>
              <p className="brand-sub">Live onyx-1 Dependency &amp; Crossing-Surface Atlas</p>
            </div>
          </div>

          <div className="header-right">
            <nav className="nav-links" aria-label="Quick navigation">
              <a className="nav-link" href="#explorer">
                Explorer
              </a>
              <a className="nav-link" href="#inspect-panel">
                Inspect Path
              </a>
              <a className="nav-link" href="#onchain-atlas">
                On-Chain Atlas
              </a>
              <a className="nav-link" href="#mcp-cli">
                MCP / CLI
              </a>
            </nav>

            <div
              className={`chain-pill ${
                scanError && !liveStatus ? "error" : scanLoading && !liveStatus ? "loading" : ""
              }`}
              title="Live TM2 RPC chain status"
            >
              <span className="pulse-dot" />
              <span className="mono">
                {liveStatus
                  ? `${liveStatus.chainId} · #${liveStatus.latestBlockHeight.toLocaleString()}`
                  : scanError
                    ? "RPC offline"
                    : "Connecting onyx-1..."}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Control Bar */}
      <section className="control-card" aria-label="Scan and Inspect Controls">
        <div className="control-row">
          <div className="preset-group">
            <span className="section-micro-label">Live Scopes</span>
            {PRESET_SCOPES.map((preset) => (
              <button
                key={preset.prefix}
                type="button"
                className={`preset-btn ${activePrefix === preset.prefix ? "active" : ""}`}
                onClick={() => handlePresetClick(preset.prefix)}
                disabled={scanLoading}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Zero wallet required · Server-proxied <span className="mono">rpc.onyx.testnets.gno.land</span>
          </span>
        </div>

        <div className="search-forms">
          <form className="inline-form" onSubmit={handleScanSubmit}>
            <input
              type="text"
              className="field-input"
              value={prefixInput}
              onChange={(e) => setPrefixInput(e.target.value)}
              placeholder="Prefix to crawl (e.g. gno.land/r/sys)"
              aria-label="Prefix to scan"
            />
            <select
              className="field-select"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              aria-label="Scan package limit"
            >
              <option value={8}>8 nodes</option>
              <option value={12}>12 nodes</option>
              <option value={18}>18 nodes</option>
              <option value={30}>30 nodes</option>
              <option value={45}>45 nodes</option>
            </select>
            <button type="submit" className="btn-primary" disabled={scanLoading}>
              {scanLoading ? "Scanning..." : "Scan Scope"}
            </button>
          </form>

          <form className="inline-form" onSubmit={handleInspectSubmit}>
            <input
              type="text"
              className="field-input"
              value={inspectInput}
              onChange={(e) => setInspectInput(e.target.value)}
              placeholder="Inspect any path (e.g. gno.land/r/sys/users)"
              aria-label="Inspect any path"
            />
            <button type="submit" className="btn-secondary" disabled={inspectLoading}>
              {inspectLoading ? "Loading..." : "Inspect Path"}
            </button>
          </form>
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

      {/* KPI Strip */}
      <section className="kpi-strip" aria-label="Live Chain and Graph Metrics">
        <div className="kpi-card">
          <span className="kpi-label">onyx-1 Block Height</span>
          <span className="kpi-value">
            {liveStatus ? `#${liveStatus.latestBlockHeight.toLocaleString()}` : "—"}
          </span>
          <span className="kpi-sub">
            {liveStatus ? `${liveStatus.chainId} · live RPC` : "Waiting for status"}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Indexed Nodes</span>
          <span className="kpi-value">{scanData ? scanData.scannedCount : "—"}</span>
          <span className="kpi-sub">
            {scanData
              ? `${scanData.totalMatchingPaths} matched · ${scanData.externalTargets.length} external`
              : "Crawling vm/qpaths"}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Dependency Edges</span>
          <span className="kpi-value">{scanData ? scanData.edges.length : "—"}</span>
          <span className="kpi-sub">
            {scanData ? `${scanData.cycles.length} cycle(s) detected` : "Directed import DAG"}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Critical / Stateful</span>
          <span className="kpi-value">
            {scanData ? `${kpis.treasuryCount} / ${kpis.statefulCount}` : "—"}
          </span>
          <span className="kpi-sub">TREASURY_CRITICAL / STATEFUL</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Top Dependency Hub</span>
          {kpis.topHub ? (
            <>
              <button
                type="button"
                className="kpi-value-link"
                onClick={() => void runInspect(kpis.topHub!.pkgPath)}
                title={kpis.topHub.pkgPath}
              >
                {kpis.topHub.pkgPath.replace(/^gno\.land\//, "")}
              </button>
              <span className="kpi-sub">
                Blast radius: {kpis.topHub.blastRadiusCount} · in-deg {kpis.topHub.inDegree}
              </span>
            </>
          ) : (
            <>
              <span className="kpi-value">—</span>
              <span className="kpi-sub">No hub ranked yet</span>
            </>
          )}
        </div>
      </section>

      {/* Main Split Workspace */}
      <main className="workspace-grid">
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

      {/* On-Chain Atlas & MCP/CLI Integration */}
      <OnChainAndMcpSection onInspectPath={(pkgPath) => void runInspect(pkgPath)} />
    </div>
  );
}
