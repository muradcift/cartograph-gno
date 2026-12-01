"use client";

import React, { useEffect, useState } from "react";
import type { RenderApiResponse } from "@/lib/types";

const MCP_TOOLS = [
  {
    name: "list_onyx_paths",
    desc: "Browse live /r/ realms & /p/ packages on onyx-1 by prefix.",
  },
  {
    name: "inspect_realm_abi",
    desc: "Inspect vm/qfuncs ABI, vm/qdoc, files, and crossing functions.",
  },
  {
    name: "analyze_realm_security",
    desc: "Detect crossing mutators, chain/banker, OriginSend, IsUserCall guards.",
  },
  {
    name: "trace_dependency_graph",
    desc: "Crawl onyx-1 DAG, detect cycles, rank hubs, and compute blast radius.",
  },
  {
    name: "preview_gnoweb_render",
    desc: "Fetch live vm/qrender gnoweb output for any realm and subpath.",
  },
  {
    name: "generate_registry_seed",
    desc: "Serialize deterministic BatchRegister payloads for on-chain registry.",
  },
];

const MCP_CONFIG_JSON = `{
  "mcpServers": {
    "cartograph": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js"],
      "env": {
        "CARTOGRAPH_RPC_URL": "https://rpc.onyx.testnets.gno.land"
      }
    }
  }
}`;

const CLI_COMMANDS = `pnpm scan -- --prefix gno.land/r/sys --limit 18 --out snapshot.json
node packages/cli/dist/index.js inspect gno.land/r/sys/users
node packages/cli/dist/index.js graph --prefix gno.land/r/sys --limit 18 --mermaid`;

interface OnChainAndMcpSectionProps {
  onInspectPath: (pkgPath: string) => void;
}

const DEFAULT_CARTOGRAPH_REALM =
  "gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph";

export function OnChainAndMcpSection({ onInspectPath }: OnChainAndMcpSectionProps) {
  const configuredRealm =
    (process.env.NEXT_PUBLIC_CARTOGRAPH_REALM ?? "").trim() || DEFAULT_CARTOGRAPH_REALM;
  const [atlasRender, setAtlasRender] = useState<string | null>(null);
  const [atlasBlock, setAtlasBlock] = useState<number | null>(null);
  const [atlasError, setAtlasError] = useState<string | null>(null);
  const [atlasLoading, setAtlasLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"mcp" | "cli" | null>(null);

  useEffect(() => {
    if (!configuredRealm) return;
    let cancelled = false;
    setAtlasLoading(true);
    setAtlasError(null);
    fetch(`/api/render?path=${encodeURIComponent(configuredRealm)}`)
      .then(async (res) => {
        const json = (await res.json()) as RenderApiResponse & { error?: string };
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        return json;
      })
      .then((data) => {
        if (!cancelled) {
          setAtlasRender(data.rendered);
          setAtlasBlock(data.status.latestBlockHeight);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAtlasError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setAtlasLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [configuredRealm]);

  async function copySnippet(kind: "mcp" | "cli", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const gnowebUrl = configuredRealm
    ? `https://onyx.testnets.gno.land/${configuredRealm.replace(/^gno\.land\//, "")}`
    : null;

  return (
    <section className="bottom-grid" aria-label="On-Chain Atlas and MCP Integration">
      {/* On-Chain Registry Atlas */}
      <div className="panel-card" id="onchain-atlas">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h2 className="panel-title">On-Chain Cartograph Atlas</h2>
            <p className="panel-subtitle">
              Deterministic registry state synced via <span className="mono">BatchRegister</span>{" "}
              on <span className="mono">onyx-1</span>
            </p>
          </div>
          {configuredRealm && atlasBlock !== null ? (
            <span className="mini-pill">live #{atlasBlock.toLocaleString()}</span>
          ) : (
            <span className="mini-pill">realm-ready</span>
          )}
        </div>

        <div className="section-body">
          {configuredRealm ? (
            <>
              <div className="copy-row" style={{ flexWrap: "wrap" }}>
                <span className="mono" style={{ fontSize: 12.5, color: "#67e8f9", overflowWrap: "anywhere" }}>
                  {configuredRealm}
                </span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onInspectPath(configuredRealm)}
                  >
                    Inspect Realm
                  </button>
                  {gnowebUrl && (
                    <a
                      href={gnowebUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary"
                      style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}
                    >
                      Open on gnoweb ↗
                    </a>
                  )}
                </div>
              </div>

              {atlasLoading && (
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Fetching live <span className="mono">Render(&quot;&quot;)</span> from{" "}
                  <span className="mono">{configuredRealm}</span>...
                </div>
              )}

              {atlasError && (
                <div className="alert-banner" style={{ marginBottom: 0 }}>
                  <span>Failed to render configured realm: {atlasError}</span>
                </div>
              )}

              {atlasRender !== null && (
                <pre className="render-preview-box" style={{ maxHeight: 260 }}>
                  {atlasRender || "(empty Render output)"}
                </pre>
              )}
            </>
          ) : (
            <>
              <div
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 9,
                  padding: 12,
                  fontSize: 12.5,
                  color: "var(--text-secondary)",
                }}
              >
                <div style={{ color: "#f8fafc", fontWeight: 600, marginBottom: 4 }}>
                  Awaiting <span className="mono">NEXT_PUBLIC_CARTOGRAPH_REALM</span> deployment path
                </div>
                Set <span className="mono">NEXT_PUBLIC_CARTOGRAPH_REALM=gno.land/r/&lt;addr&gt;/cartograph</span>{" "}
                once deployed to <span className="mono">onyx-1</span> to stream its live{" "}
                <span className="mono">Render(&quot;&quot;)</span> atlas and direct{" "}
                <span className="mono">onyx.testnets.gno.land/r/...</span> link here.
              </div>

              <div>
                <div className="section-micro-label" style={{ marginBottom: 6 }}>
                  Canonical On-Chain BatchRegister Payload Format
                </div>
                <pre className="code-box">{`# pkgPath|kind|riskBadge|riskScore|exports|crossing|render|banker|originSend|blast|imports
gno.land/r/sys/users|realm|STATEFUL|39|21|6|1|0|0|1|gno.land/p/nt/avl,gno.land/p/nt/seqid`}</pre>
              </div>
            </>
          )}
        </div>
      </div>

      {/* MCP Server (6 tools) & CLI */}
      <div className="panel-card" id="mcp-cli">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <h2 className="panel-title">MCP Server (6 Tools) &amp; CLI</h2>
            <p className="panel-subtitle">
              Zero-dependency <span className="mono">@cartograph/core</span> intelligence for AI agents &amp; CI
            </p>
          </div>
          <span className="mini-pill">stdio MCP</span>
        </div>

        <div className="section-body">
          <div className="tool-grid">
            {MCP_TOOLS.map((t) => (
              <div key={t.name} className="tool-card">
                <div className="tool-name">{t.name}</div>
                <div className="tool-desc">{t.desc}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="copy-row" style={{ marginBottom: 6 }}>
              <span className="section-micro-label">MCP Client Config</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => copySnippet("mcp", MCP_CONFIG_JSON)}
              >
                {copiedKey === "mcp" ? "Copied!" : "Copy Config"}
              </button>
            </div>
            <pre className="code-box">{MCP_CONFIG_JSON}</pre>
          </div>

          <div>
            <div className="copy-row" style={{ marginBottom: 6 }}>
              <span className="section-micro-label">CLI Quick Commands</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => copySnippet("cli", CLI_COMMANDS)}
              >
                {copiedKey === "cli" ? "Copied!" : "Copy CLI"}
              </button>
            </div>
            <pre className="code-box">{CLI_COMMANDS}</pre>
          </div>
        </div>
      </div>
    </section>
  );
}
