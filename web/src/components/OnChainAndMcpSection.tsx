"use client";

import React, { useEffect, useState } from "react";
import { MarkdownRenderer } from "@/lib/markdown";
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
  const [atlasError, setAtlasError] = useState<string | null>(null);
  const [atlasLoading, setAtlasLoading] = useState(false);
  const [atlasMode, setAtlasMode] = useState<"formatted" | "raw">("formatted");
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
    <div className="lower-stack">
      {/* Section 1: On-Chain Cartograph Atlas */}
      <section
        className="arch-section"
        id="onchain-atlas"
        aria-label="On-Chain Cartograph Atlas"
      >
        <div className="arch-section-header">
          <div className="arch-section-title-group">
            <h2 className="arch-section-title">On-Chain Cartograph Atlas</h2>
            <p className="arch-section-sub">{configuredRealm}</p>
          </div>

          <div className="arch-section-actions">
            <div className="seg-tabs" role="tablist" aria-label="Atlas render format">
              <button
                type="button"
                role="tab"
                aria-selected={atlasMode === "formatted"}
                className={`seg-tab ${atlasMode === "formatted" ? "active" : ""}`}
                onClick={() => setAtlasMode("formatted")}
              >
                Formatted
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={atlasMode === "raw"}
                className={`seg-tab ${atlasMode === "raw" ? "active" : ""}`}
                onClick={() => setAtlasMode("raw")}
              >
                Raw
              </button>
            </div>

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
              >
                gnoweb ↗
              </a>
            )}
          </div>
        </div>

        <div className="arch-section-body">
          {atlasLoading && (
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              Fetching live <span className="mono">vm/qrender</span> state from{" "}
              <span className="mono">{configuredRealm}</span>...
            </div>
          )}

          {atlasError && (
            <div className="alert-banner" style={{ marginBottom: 0 }}>
              <span>Failed to render realm: {atlasError}</span>
            </div>
          )}

          {atlasRender !== null && !atlasLoading && (
            atlasMode === "formatted" ? (
              <MarkdownRenderer
                source={atlasRender || "(empty Render output)"}
                onInspectPath={onInspectPath}
              />
            ) : (
              <div className="code-well">
                <div className="code-well-header">
                  <span>vm/qrender · raw markdown</span>
                </div>
                <pre className="code-well-body wrap" style={{ maxHeight: 420 }}>
                  {atlasRender || "(empty Render output)"}
                </pre>
              </div>
            )
          )}
        </div>
      </section>

      {/* Section 2: Developer & AI Agent Integration */}
      <section
        className="arch-section"
        id="mcp-cli"
        aria-label="Developer and AI Agent Integration"
      >
        <div className="arch-section-header">
          <div className="arch-section-title-group">
            <h2 className="arch-section-title">Developer &amp; AI Agent Integration</h2>
            <p className="arch-section-sub">MCP Server · 6 Tools &amp; CLI</p>
          </div>
        </div>

        <div className="arch-section-body">
          <div className="mcp-grid">
            {MCP_TOOLS.map((t) => (
              <div key={t.name} className="mcp-cell">
                <div className="mcp-tool-name">{t.name}</div>
                <div className="mcp-tool-desc">{t.desc}</div>
              </div>
            ))}
          </div>

          <div className="code-wells-grid">
            <div className="code-well">
              <div className="code-well-header">
                <span>MCP Config (JSON)</span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void copySnippet("mcp", MCP_CONFIG_JSON)}
                >
                  {copiedKey === "mcp" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="code-well-body">{MCP_CONFIG_JSON}</pre>
            </div>

            <div className="code-well">
              <div className="code-well-header">
                <span>CLI Quickstart</span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void copySnippet("cli", CLI_COMMANDS)}
                >
                  {copiedKey === "cli" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="code-well-body">{CLI_COMMANDS}</pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
