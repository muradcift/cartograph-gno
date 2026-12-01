import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzePackage,
  buildDependencyGraph,
  computeBlastRadius,
  createRpcClient,
  decodeBase64Utf8,
  detectCycles,
  encodeUtf8Hex,
  isRealmParamType,
  parseGnoImports,
  rankHubs,
  serializeBatchRegisterPayload,
  toMermaidGraph,
  type GnoFuncSig,
} from "../dist/index.js";

describe("parseGnoImports", () => {
  it("parses single-line, block, aliased, and blank imports while ignoring comments", () => {
    const src = `
package vault

// import "gno.land/r/fake/commented"
/*
import (
  "gno.land/p/fake/blockcomment"
)
*/
import "chain/banker"
import (
  "chain/runtime"
  ufmt "gno.land/p/nt/ufmt/v0"
  _ "gno.land/r/sys/users"
  . "gno.land/p/nt/avl/v0"
  "strings"
)

const ignored = \`import "gno.land/r/fake/rawstring"\`
`;
    const parsed = parseGnoImports(src);
    assert.deepEqual(parsed.stdlibImports, ["chain/banker", "chain/runtime", "strings"]);
    assert.deepEqual(parsed.gnoImports, [
      "gno.land/p/nt/avl/v0",
      "gno.land/p/nt/ufmt/v0",
      "gno.land/r/sys/users",
    ]);
    assert.deepEqual(parsed.packageImports, [
      "gno.land/p/nt/avl/v0",
      "gno.land/p/nt/ufmt/v0",
    ]);
    assert.deepEqual(parsed.realmImports, ["gno.land/r/sys/users"]);
  });
});

describe("analyzePackage & risk scoring", () => {
  it("detects TREASURY_CRITICAL when chain/banker and OriginSend are used", () => {
    const code = `
package escrow

import (
  "chain/banker"
  "chain/runtime"
  "gno.land/p/nt/ufmt/v0"
)

func Deposit(cur realm) {
  if !cur.IsUserCall() {
    panic("only direct user calls")
  }
  _ = runtime.OriginSend()
  _ = banker.NewBanker(banker.BankerTypeRealmSend)
}

func Render(path string) string {
  return ufmt.Sprintf("escrow:%s", path)
}
`;
    const funcs: GnoFuncSig[] = [
      {
        funcName: "Deposit",
        params: [
          {
            name: "cur",
            type: "interface {.seal func(); Address func() .uverse.address; IsUserCall func() bool}",
            value: "",
          },
        ],
        results: [],
        isCrossing: true,
      },
      {
        funcName: "Render",
        params: [{ name: "path", type: "string", value: "" }],
        results: [{ name: "", type: "string", value: "" }],
        isCrossing: false,
      },
    ];

    const res = analyzePackage({
      pkgPath: "gno.land/r/demo/escrow",
      files: ["escrow.gno", "escrow_test.gno"],
      sources: {
        "escrow.gno": code,
        "escrow_test.gno": `package escrow\nimport "gno.land/p/demo/testonly"\n`,
      },
      funcs,
    });

    assert.equal(res.kind, "realm");
    assert.equal(res.riskBadge, "TREASURY_CRITICAL");
    assert.equal(res.surface.usesBanker, true);
    assert.equal(res.surface.usesOriginSend, true);
    assert.equal(res.surface.usesIsUserCall, true);
    assert.equal(res.surface.hasRender, true);
    assert.equal(res.surface.crossingFuncCount, 1);
    assert.deepEqual(res.surface.crossingFuncNames, ["Deposit"]);
    assert.equal(res.imports.gnoImports.includes("gno.land/p/demo/testonly"), false);
  });

  it("classifies STATEFUL vs READ_ONLY vs PURE correctly", () => {
    const stateful = analyzePackage({
      pkgPath: "gno.land/r/demo/counter",
      sources: {
        "counter.gno": `package counter\nfunc Inc(cur realm) {}\nfunc Get() int { return 1 }`,
      },
    });
    assert.equal(stateful.riskBadge, "STATEFUL");
    assert.equal(stateful.surface.crossingFuncCount, 1);

    const readOnly = analyzePackage({
      pkgPath: "gno.land/r/demo/hello",
      sources: {
        "hello.gno": `package hello\nfunc Render(path string) string { return "hi" }`,
      },
      funcs: [
        {
          funcName: "Render",
          params: [{ name: "path", type: "string", value: "" }],
          results: [{ name: "", type: "string", value: "" }],
          isCrossing: false,
        },
      ],
    });
    assert.equal(readOnly.riskBadge, "READ_ONLY");

    const purePkg = analyzePackage({
      pkgPath: "gno.land/p/nt/mathx",
      sources: {
        "mathx.gno": `package mathx\nfunc Add(a, b int) int { return a + b }`,
      },
      funcs: [
        {
          funcName: "Add",
          params: [
            { name: "a", type: "int", value: "" },
            { name: "b", type: "int", value: "" },
          ],
          results: [{ name: "", type: "int", value: "" }],
          isCrossing: false,
        },
      ],
    });
    assert.equal(purePkg.kind, "package");
    assert.equal(purePkg.riskBadge, "PURE");
  });
});

describe("dependency graph, blast radius, cycles, and BatchRegister", () => {
  it("computes transitive blast radius, hub ranking, cycles, and deterministic seed payloads", () => {
    const pkgA = analyzePackage({
      pkgPath: "gno.land/p/demo/corelib",
      sources: { "core.gno": `package corelib\nfunc Ping() string { return "ok" }` },
    });
    const realmB = analyzePackage({
      pkgPath: "gno.land/r/demo/registry",
      sources: {
        "reg.gno": `package registry\nimport "gno.land/p/demo/corelib"\nfunc Set(cur realm) {}`,
      },
    });
    const realmC = analyzePackage({
      pkgPath: "gno.land/r/demo/treasury",
      sources: {
        "t.gno": `package treasury\nimport (\n  "chain/banker"\n  "gno.land/r/demo/registry"\n)\nfunc Pay(cur realm) {}`,
      },
    });
    const cycleX = analyzePackage({
      pkgPath: "gno.land/r/demo/cyclex",
      sources: {
        "x.gno": `package cyclex\nimport "gno.land/r/demo/cycley"`,
      },
    });
    const cycleY = analyzePackage({
      pkgPath: "gno.land/r/demo/cycley",
      sources: {
        "y.gno": `package cycley\nimport "gno.land/r/demo/cyclex"`,
      },
    });

    const graph = buildDependencyGraph([realmC, cycleY, pkgA, realmB, cycleX]);

    const blast = computeBlastRadius(graph, "gno.land/p/demo/corelib");
    assert.equal(blast.count, 2);
    assert.deepEqual(blast.affectedPackages, [
      "gno.land/r/demo/registry",
      "gno.land/r/demo/treasury",
    ]);
    assert.equal(blast.depthByPackage["gno.land/r/demo/registry"], 1);
    assert.equal(blast.depthByPackage["gno.land/r/demo/treasury"], 2);
    assert.equal(blast.criticalAffectedCount, 2);

    const cycles = detectCycles(graph);
    assert.deepEqual(cycles, [["gno.land/r/demo/cyclex", "gno.land/r/demo/cycley"]]);

    const hubs = rankHubs(graph, 5);
    assert.equal(hubs[0]?.pkgPath, "gno.land/p/demo/corelib");
    assert.equal(hubs[0]?.inDegree, 1);

    const mermaid = toMermaidGraph(graph);
    assert.ok(mermaid.startsWith("flowchart LR"));
    assert.ok(mermaid.includes("TREASURY_CRITICAL"));

    const seed1 = serializeBatchRegisterPayload(graph, { batchSize: 2 });
    const seed2 = serializeBatchRegisterPayload(graph, { batchSize: 2 });
    assert.equal(seed1.totalEntries, 5);
    assert.equal(seed1.chunks.length, 3);
    assert.equal(seed1.encodedAll, seed2.encodedAll);
  });
});

describe("RPC helpers & client decoding", () => {
  it("encodes UTF-8 hex, decodes base64 UTF-8, and parses mocked ABCI responses", async () => {
    assert.equal(encodeUtf8Hex("gno.land/r/sys"), "0x676e6f2e6c616e642f722f737973");
    assert.equal(
      decodeBase64Utf8(Buffer.from("gno.land/r/sys/users", "utf8").toString("base64")),
      "gno.land/r/sys/users"
    );
    assert.equal(isRealmParamType("realm"), true);
    assert.equal(isRealmParamType(".uverse.realm"), true);
    assert.equal(isRealmParamType("string"), false);

    const mockClient = createRpcClient({
      rpcUrl: "https://mock.rpc",
      fetchImpl: (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith("/status")) {
          return new Response(
            JSON.stringify({
              result: {
                node_info: { network: "onyx-1", moniker: "test-node" },
                sync_info: { latest_block_height: "1555483", catching_up: false },
              },
            }),
            { status: 200 }
          );
        }
        const payload = JSON.stringify([
          {
            FuncName: "Propose",
            Params: [{ Name: "cur", Type: "interface {.seal func(); Address func() .uverse.address; IsUserCall func() bool}", Value: "" }],
            Results: null,
          },
        ]);
        return new Response(
          JSON.stringify({
            result: {
              response: {
                Height: "1555483",
                ResponseBase: {
                  Data: Buffer.from(payload, "utf8").toString("base64"),
                  Error: null,
                  Log: "",
                },
              },
            },
          }),
          { status: 200 }
        );
      }) as typeof fetch,
    });

    const status = await mockClient.getStatus();
    assert.equal(status.chainId, "onyx-1");
    assert.equal(status.latestBlockHeight, 1555483);

    const funcs = await mockClient.getFuncs("gno.land/r/sys/users");
    assert.equal(funcs.length, 1);
    assert.equal(funcs[0]?.isCrossing, true);
  });
});
