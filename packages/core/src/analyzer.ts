import type { GnoDoc, GnoFuncSig } from "./rpc.js";

export type PackageKind = "realm" | "package";

export type RiskBadge = "PURE" | "READ_ONLY" | "STATEFUL" | "TREASURY_CRITICAL";

export interface ParsedImports {
  allImports: string[];
  gnoImports: string[];
  realmImports: string[];
  packageImports: string[];
  stdlibImports: string[];
}

export interface CrossingSurface {
  exportedFuncCount: number;
  crossingFuncCount: number;
  crossingFuncNames: string[];
  readOnlyFuncCount: number;
  readOnlyFuncNames: string[];
  hasRender: boolean;
  usesBanker: boolean;
  usesOriginSend: boolean;
  usesOriginCaller: boolean;
  usesIsUserCall: boolean;
  usesAssertOriginCall: boolean;
}

export interface PackageAnalysis {
  pkgPath: string;
  kind: PackageKind;
  files: string[];
  gnoSourceFiles: string[];
  imports: ParsedImports;
  surface: CrossingSurface;
  riskBadge: RiskBadge;
  riskScore: number;
  reasons: string[];
  funcs: GnoFuncSig[];
  docSummary: string;
}

/** Strip line comments (`//...`) and block comments (`/*...*\/`) while preserving string literals. */
export function stripGnoComments(source: string): string {
  let out = "";
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i]!;
    const next = source[i + 1];

    // Raw string literal `...`
    if (ch === "`") {
      out += ch;
      i++;
      while (i < n && source[i] !== "`") {
        out += source[i];
        i++;
      }
      if (i < n) {
        out += source[i];
        i++;
      }
      continue;
    }

    // Interpreted string literal "..."
    if (ch === '"') {
      out += ch;
      i++;
      while (i < n) {
        const c = source[i]!;
        out += c;
        i++;
        if (c === "\\" && i < n) {
          out += source[i];
          i++;
        } else if (c === '"') {
          break;
        }
      }
      continue;
    }

    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") {
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n - 1 && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/** Classify a list of import paths into Gno realm/package imports vs stdlib imports. */
export function classifyImports(importPaths: Iterable<string>): ParsedImports {
  const seen = new Set<string>();
  const allImports: string[] = [];
  const gnoImports: string[] = [];
  const realmImports: string[] = [];
  const packageImports: string[] = [];
  const stdlibImports: string[] = [];

  for (const raw of importPaths) {
    const pkg = raw.trim();
    if (!pkg || seen.has(pkg)) continue;
    seen.add(pkg);
    allImports.push(pkg);

    if (pkg.startsWith("gno.land/r/")) {
      gnoImports.push(pkg);
      realmImports.push(pkg);
    } else if (pkg.startsWith("gno.land/p/")) {
      gnoImports.push(pkg);
      packageImports.push(pkg);
    } else if (pkg.startsWith("gno.land/")) {
      gnoImports.push(pkg);
    } else {
      stdlibImports.push(pkg);
    }
  }

  allImports.sort();
  gnoImports.sort();
  realmImports.sort();
  packageImports.sort();
  stdlibImports.sort();

  return {
    allImports,
    gnoImports,
    realmImports,
    packageImports,
    stdlibImports,
  };
}

/** Extract the Go/Gno file preamble (package + import declarations) before top-level code declarations. */
export function extractImportPreamble(cleanedSource: string): string {
  const lines = cleanedSource.split(/\r?\n/);
  const preamble: string[] = [];
  let inImportBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (inImportBlock) {
      preamble.push(line);
      if (trimmed.includes(")")) {
        inImportBlock = false;
      }
      continue;
    }
    if (/^\s*import\s*\(/.test(line) && !trimmed.includes(")")) {
      inImportBlock = true;
      preamble.push(line);
      continue;
    }
    if (/^(?:func|type|var|const)\b/.test(trimmed)) {
      break;
    }
    preamble.push(line);
  }
  return preamble.join("\n");
}

/** Parse single-line `import "..."` and multi-line `import (...)` statements from Gno source code. */
export function parseGnoImports(source: string): ParsedImports {
  const cleaned = extractImportPreamble(stripGnoComments(source));
  const found: string[] = [];

  // Multi-line or parenthesized import block: import ( ... )
  const blockRegex = /\bimport\s*\(([\s\S]*?)\)/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(cleaned)) !== null) {
    const block = match[1] ?? "";
    const lineRegex = /(?:[A-Za-z_][A-Za-z0-9_]*|\.)?\s*"([^"\r\n]+)"/g;
    let lineMatch: RegExpExecArray | null;
    while ((lineMatch = lineRegex.exec(block)) !== null) {
      if (lineMatch[1]) found.push(lineMatch[1]);
    }
  }

  // Single-line import: import [alias|.|_] "path"
  const singleRegex = /\bimport\s+(?:[A-Za-z_][A-Za-z0-9_]*|\.)?\s*"([^"\r\n]+)"/g;
  while ((match = singleRegex.exec(cleaned)) !== null) {
    if (match[1]) found.push(match[1]);
  }

  return classifyImports(found);
}

/** Determine whether a package path is a realm (`gno.land/r/...`) or a pure package (`gno.land/p/...`). */
export function inferPackageKind(pkgPath: string): PackageKind {
  return pkgPath.startsWith("gno.land/r/") ? "realm" : "package";
}

/** Detect source-level crossing mutator signatures `func Foo(cur realm, ...)` or `func Foo(_ realm, ...)`. */
export function detectSourceCrossingFuncs(source: string): string[] {
  const cleaned = stripGnoComments(source);
  const names = new Set<string>();
  const fnRegex = /\bfunc\s+([A-Z][A-Za-z0-9_]*)\s*\(\s*(?:[A-Za-z_][A-Za-z0-9_]*\s+)?realm\b/g;
  let m: RegExpExecArray | null;
  while ((m = fnRegex.exec(cleaned)) !== null) {
    if (m[1]) names.add(m[1]);
  }
  return [...names].sort();
}

/** Compute deterministic RiskBadge and explainable risk score from crossing surface and package kind. */
export function computeRiskBadge(
  kind: PackageKind,
  surface: CrossingSurface
): { riskBadge: RiskBadge; riskScore: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  if (surface.usesBanker) {
    score += 45;
    reasons.push("Imports or invokes chain/banker coin transfer primitives");
  }
  if (surface.usesOriginSend) {
    score += 35;
    reasons.push("Reads attached transaction coins via OriginSend");
  }
  if (surface.crossingFuncCount > 0) {
    score += Math.min(35, 15 + surface.crossingFuncCount * 4);
    reasons.push(`${surface.crossingFuncCount} crossing mutator function(s) taking realm parameter`);
  }
  if (surface.usesOriginCaller) {
    score += 10;
    reasons.push("Inspects caller identity via OriginCaller");
  }
  if (surface.usesIsUserCall || surface.usesAssertOriginCall) {
    reasons.push("Contains explicit caller guard (IsUserCall / AssertOriginCall)");
  } else if (surface.crossingFuncCount > 0 && kind === "realm") {
    score += 5;
    reasons.push("Crossing functions without explicit IsUserCall/AssertOriginCall guard detected");
  }
  if (surface.hasRender) {
    reasons.push("Exposes gnoweb Render(string) string entrypoint");
  }

  let riskBadge: RiskBadge;
  if (surface.usesBanker || surface.usesOriginSend) {
    riskBadge = "TREASURY_CRITICAL";
  } else if (surface.crossingFuncCount > 0) {
    riskBadge = "STATEFUL";
  } else if (kind === "realm" || surface.hasRender) {
    riskBadge = "READ_ONLY";
  } else {
    riskBadge = "PURE";
  }

  if (riskBadge === "PURE" && reasons.length === 0) {
    reasons.push("Pure library package with no realm crossing or treasury primitives");
  } else if (riskBadge === "READ_ONLY" && reasons.length === 0) {
    reasons.push("No crossing mutators or banker/OriginSend usage detected");
  }

  return {
    riskBadge,
    riskScore: Math.min(100, score),
    reasons,
  };
}

export interface AnalyzePackageInput {
  pkgPath: string;
  files?: string[];
  sources?: Record<string, string>;
  funcs?: GnoFuncSig[];
  doc?: GnoDoc;
}

/** Analyze a Gno package/realm from its files, source code, vm/qfuncs ABI, and vm/qdoc metadata. */
export function analyzePackage(input: AnalyzePackageInput): PackageAnalysis {
  const { pkgPath } = input;
  const kind = inferPackageKind(pkgPath);
  const files = input.files ?? Object.keys(input.sources ?? {});
  const sourcesMap = input.sources ?? {};

  const gnoSourceFiles = files.filter(
    (f) => f.endsWith(".gno") && !f.endsWith("_test.gno") && !f.endsWith("_filetest.gno")
  );

  // Merge imports from both non-test .gno sources and vm/qdoc
  const combinedImports = new Set<string>(input.doc?.imports ?? []);
  const combinedSourceParts: string[] = [];

  for (const [fileName, code] of Object.entries(sourcesMap)) {
    if (fileName.endsWith("_test.gno") || fileName.endsWith("_filetest.gno")) continue;
    combinedSourceParts.push(code);
    const parsed = parseGnoImports(code);
    for (const imp of parsed.allImports) {
      combinedImports.add(imp);
    }
  }

  const imports = classifyImports(combinedImports);
  const combinedSource = combinedSourceParts.join("\n");
  const cleanedSource = stripGnoComments(combinedSource);

  const funcs = input.funcs ?? [];
  const sourceCrossing = new Set(detectSourceCrossingFuncs(combinedSource));

  const crossingNames = new Set<string>();
  const readOnlyNames = new Set<string>();

  for (const fn of funcs) {
    if (!fn.funcName || !/^[A-Z]/.test(fn.funcName)) continue;
    if (fn.isCrossing || sourceCrossing.has(fn.funcName)) {
      crossingNames.add(fn.funcName);
    } else {
      readOnlyNames.add(fn.funcName);
    }
  }

  // Include source-detected crossing funcs if vm/qfuncs was empty or omitted
  if (funcs.length === 0) {
    for (const name of sourceCrossing) {
      crossingNames.add(name);
    }
  }

  const hasRenderInFuncs = funcs.some(
    (f) =>
      f.funcName === "Render" &&
      f.params.length === 1 &&
      f.params[0]?.type === "string"
  );
  const hasRenderInSource = /\bfunc\s+Render\s*\(\s*[A-Za-z_][A-Za-z0-9_]*\s+string\s*\)\s+string\b/.test(
    cleanedSource
  );

  const usesBanker =
    imports.allImports.includes("chain/banker") ||
    imports.allImports.includes("std") && /\bbanker\b/.test(cleanedSource) ||
    /\bbanker\.NewBanker\b/.test(cleanedSource);

  const usesOriginSend =
    /\bOriginSend\s*\(/.test(cleanedSource) ||
    /\bunsafe\.OriginSend\b/.test(cleanedSource);

  const usesOriginCaller =
    /\bOriginCaller\s*\(/.test(cleanedSource) ||
    /\bunsafe\.OriginCaller\b/.test(cleanedSource);

  const usesIsUserCall = /\bIsUserCall\s*\(/.test(cleanedSource);
  const usesAssertOriginCall = /\bAssertOriginCall\s*\(/.test(cleanedSource);

  const crossingFuncNames = [...crossingNames].sort();
  const readOnlyFuncNames = [...readOnlyNames].sort();
  const exportedFuncCount =
    funcs.length > 0
      ? funcs.filter((f) => /^[A-Z]/.test(f.funcName)).length
      : crossingFuncNames.length;

  const surface: CrossingSurface = {
    exportedFuncCount,
    crossingFuncCount: crossingFuncNames.length,
    crossingFuncNames,
    readOnlyFuncCount: readOnlyFuncNames.length,
    readOnlyFuncNames,
    hasRender: hasRenderInFuncs || hasRenderInSource,
    usesBanker,
    usesOriginSend,
    usesOriginCaller,
    usesIsUserCall,
    usesAssertOriginCall,
  };

  const { riskBadge, riskScore, reasons } = computeRiskBadge(kind, surface);

  return {
    pkgPath,
    kind,
    files: [...files].sort(),
    gnoSourceFiles: [...gnoSourceFiles].sort(),
    imports,
    surface,
    riskBadge,
    riskScore,
    reasons,
    funcs,
    docSummary: input.doc?.packageDoc?.trim() ?? "",
  };
}
