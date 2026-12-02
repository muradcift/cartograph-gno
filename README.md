# Cartograph

![Cartograph Cover](demo/preview-cover.png)

**On-chain dependency atlas, crossing & banker surface risk profiler, CLI, 6-tool MCP server, and live `onyx-1` Web Explorer for `gno.land`.**

- **Live Web Explorer:** https://cartograph-gno.vercel.app/
- **Live `onyx-1` Realm:** https://onyx.testnets.gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph
- **Live `onyx-1` Package:** https://onyx.testnets.gno.land/p/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph/
- **65s Silent Demo Video:** [cartograph-demo.mp4](https://github.com/muradcift/cartograph-gno/raw/main/demo/cartograph-demo.mp4) (`demo/cartograph-demo.mp4`)

Cartograph maps the real-time import DAG of deployed realms and packages on `gno.land`, detects dependency cycles, ranks high-impact ecosystem hubs, computes transitive blast radius, and exposes an on-chain Gno registry (`p/cartograph` + `r/cartograph`) alongside off-chain TypeScript tooling (`@cartograph/core`, `@cartograph/cli`, `@cartograph/mcp`, and the Next.js Web Explorer).

---

## Live `onyx-1` Deployment

| Artifact | On-Chain Path | Live Link | Block Height | Tx Hash (Base64) |
| --- | --- | --- | --- | --- |
| Pure Package (`p/cartograph`) | `gno.land/p/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph` | [View on gnoweb](https://onyx.testnets.gno.land/p/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph/) | `1556633` | `HjLGrAy35gM40aaSjns/d6A6rAeW1U7CsD6RIJc4BcM=` |
| Stateful Realm (`r/cartograph`) | `gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph` | [Atlas Home](https://onyx.testnets.gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph) | `1556644` | `9MTIY11dxGDnDaAjmC0/Ptdtq7dV3e5fXbIyf3UaFQk=` |
| Live Registry Seed (`BatchRegister`, 22 nodes / 89 edges) | `gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph` | [Ecosystem Graph](https://onyx.testnets.gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph:graph) | `1556690` | `G5n2SxB4kiBNMZeYQVGij8yiaifC6DrZOm8LVdltQ/A=` |
| Live Endorsement (`Endorse("gno.land/r/sys/users")`) | `gno.land/r/sys/users` | [Node Detail + SVG](https://onyx.testnets.gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph:node/gno.land/r/sys/users) | `1556695` | `M3zLlw0rcjze6amVSK4DCKyUcEfZC11y2E1GIXZyb3o=` |

- **Chain ID:** `onyx-1`
- **RPC Endpoint:** `https://rpc.onyx.testnets.gno.land`
- **Deployer Address:** `g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk`

### Seeded `onyx-1` Snapshot Summary

- **22 indexed nodes** (`18` realms, `4` packages) and **89 dependency edges** scanned directly from live `onyx-1` RPC (`gno.land/r/sys/*`, `gno.land/r/gov/dao/*`, `gno.land/r/gnoland/blog`, `gno.land/p/nt/{avl,bptree,ufmt}/v0`, and Cartograph itself).
- **Top Dependency Hubs:** `gno.land/r/gov/dao` (13 direct dependents), `gno.land/p/nt/ufmt/v0` (12), `gno.land/p/nt/bptree/v0` (7), `gno.land/p/moul/md/v0` (5), `gno.land/r/gov/dao/memberstore/v0` (4).
- **Surface Risk Breakdown:** `PURE` (4), `READ_ONLY` (2), `STATEFUL` (14), `TREASURY_CRITICAL` (2).

---

## Architecture

```
cartograph-gno/
├── gno/
│   ├── p/cartograph/          # Pure Gno package: Node manifest, path/kind validation,
│   │                          #   3-color DFS cycle detection, BFS blast radius, RiskScore, SVG graph renderer
│   └── r/cartograph/          # Stateful Gno realm: AVL forward/reverse indexes, RegisterNode,
│                              #   BatchRegister, Endorse (IsUserCall), gnoweb Render() + :graph + :node/*
├── packages/
│   ├── core/                  # @cartograph/core: zero-dep TM2 ABCI RPC client, AST/ABI security analyzer,
│   │                          #   Tarjan SCC cycle detector, hub ranker, blast radius, Mermaid & BatchRegister serializer
│   ├── cli/                   # @cartograph/cli: `scan`, `inspect`, and `graph` commands
│   └── mcp/                   # @cartograph/mcp: 6-tool stdio MCP server for AI agents
└── web/                       # Next.js 15 Web Explorer wired to live onyx-1 RPC + r/cartograph
```

### On-Chain Gno Contracts (`gno/`)

- **`gno/p/cartograph`** ([manifest.gno](gno/p/cartograph/manifest.gno), [svg.gno](gno/p/cartograph/svg.gno))
  - Canonical path & kind validation (`ValidatePath`, `ValidateKind`, `ParseCSVList`)
  - Deterministic `HasCycle` (3-color DFS) and `ComputeBlastRadius` (sorted BFS over reverse adjacency)
  - `RiskScore` surface profiler (`PURE`, `READ_ONLY`, `STATEFUL`, `TREASURY_CRITICAL`)
  - `RenderDependencyMarkdown` generating base64 `data:image/svg+xml` dependency diagrams compatible with `gnoweb`
- **`gno/r/cartograph`** ([cartograph.gno](gno/r/cartograph/cartograph.gno), [render.gno](gno/r/cartograph/render.gno))
  - `avl.Tree` forward (`nodes`) and reverse (`reverseDeps`) indexes for `O(log n)` dependent lookups
  - `RegisterNode` & `BatchRegister` (`pkgPath|kind|category|summary|importsCSV|exportsCount|crossingCount|usesBanker|hasRender`)
  - `Endorse` enforcing `cur.Previous().IsUserCall()` and single-vote-per-address deduplication
  - `Render()` routes: `""` (Atlas KPIs, top hubs, risk breakdown, filterable table), `:graph` (adjacency matrix + Mermaid topology), `:node/<pkgPath>` (node profile, embedded SVG diagram, imports, direct dependents, and transitive blast radius)

---

## Verification & Tests

### Gno Unit Tests (`11/11` passing)

```bash
cd gno
gno test ./p/cartograph ./r/cartograph -v
```

- `p/cartograph` (`6/6`): `TestParseCSVList`, `TestValidatePath`, `TestHasCycle`, `TestComputeBlastRadius`, `TestRiskScore`, `TestRenderDependencySVG`
- `r/cartograph` (`5/5`): `TestRegisterAndUpdate`, `TestReverseDepsAndBlastRadius`, `TestBatchRegister`, `TestEndorseNoDoubleVote`, `TestRenderRoutes`

### Query Live On-Chain Render Output

```bash
gnokey query vm/qrender --data "gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph:" --remote https://rpc.onyx.testnets.gno.land
gnokey query vm/qrender --data "gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph:graph" --remote https://rpc.onyx.testnets.gno.land
```

---

## TypeScript Workspace (`pnpm`)

Install and build all packages:

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

---

## CLI (`@cartograph/cli`)

```bash
# Scan live onyx-1 realms, rank hubs, and optionally save snapshot / seed files
node packages/cli/dist/index.js scan --prefix gno.land/r/sys --limit 18 --out snapshot.json

# Deep-inspect a live realm or package (ABI, crossing functions, banker/OriginSend surface, Render preview)
node packages/cli/dist/index.js inspect gno.land/r/sys/users

# Export dependency DAG as JSON or Mermaid flowchart
node packages/cli/dist/index.js graph --prefix gno.land/r/sys --limit 18 --mermaid
```

---

## MCP Server (`@cartograph/mcp` — 6 Tools)

Run over stdio:

```bash
node packages/mcp/dist/index.js
```

Client configuration:

```json
{
  "mcpServers": {
    "cartograph": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js"],
      "env": {
        "CARTOGRAPH_RPC_URL": "https://rpc.onyx.testnets.gno.land"
      }
    }
  }
}
```

Available MCP tools:
1. `list_onyx_paths` — Browse live `/r/` realms and `/p/` packages on `onyx-1` by prefix.
2. `inspect_realm_abi` — Inspect live `vm/qfuncs` ABI, `vm/qdoc`, file list, and crossing functions.
3. `analyze_realm_security` — Analyze crossing mutators, `chain/banker`, `OriginSend`/`OriginCaller`, `IsUserCall` guards, and risk badge.
4. `trace_dependency_graph` — Crawl `onyx-1` DAG, detect cycles (Tarjan SCC), rank hubs, and compute transitive blast radius.
5. `preview_gnoweb_render` — Fetch live `vm/qrender` output for any realm and subpath.
6. `generate_registry_seed` — Crawl packages and serialize deterministic `BatchRegister` payloads.

---

## Web Explorer (`web/`)

Next.js 15 explorer pre-wired to `onyx-1` (`https://rpc.onyx.testnets.gno.land`) and our live `gno.land/r/g1svdvf043npqdw4ecqap2qvyqx7dfet7uzlywpk/cartograph` realm by default (override optionally with `NEXT_PUBLIC_CARTOGRAPH_REALM`).

```bash
pnpm web:dev
# or production build
pnpm --filter web typecheck && pnpm --filter web build
```

API routes:
- `GET /api/scan` — Live `onyx-1` crawl, risk scoring, hub ranking, and graph topology
- `GET /api/inspect?path=...` — Deep inspection of any realm or package
- `GET /api/render?path=...` — Live `vm/qrender` preview streamed directly from `onyx-1`
