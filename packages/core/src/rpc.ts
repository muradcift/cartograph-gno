export const DEFAULT_RPC_URL = "https://rpc.onyx.testnets.gno.land";

export interface GnoRpcClientOptions {
  rpcUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ChainStatus {
  chainId: string;
  latestBlockHeight: number;
  latestBlockTime: string;
  catchingUp: boolean;
  moniker: string;
}

export interface AbciQueryResult {
  data: string | null;
  height: number;
  log: string;
}

export interface GnoFuncParam {
  name: string;
  type: string;
  value: string;
}

export interface GnoFuncSig {
  funcName: string;
  params: GnoFuncParam[];
  results: GnoFuncParam[];
  isCrossing: boolean;
}

export interface GnoDocEntry {
  signature?: string;
  doc?: string;
  name?: string;
  receiver?: string;
}

export interface GnoDoc {
  packagePath: string;
  packageLine: string;
  packageDoc: string;
  imports: string[];
  values: GnoDocEntry[];
  types: GnoDocEntry[];
  funcs: GnoDocEntry[];
  raw: Record<string, unknown>;
}

export class GnoRpcError extends Error {
  readonly endpoint: string;
  readonly abciPath?: string;
  readonly log?: string;

  constructor(message: string, endpoint: string, abciPath?: string, log?: string) {
    super(message);
    this.name = "GnoRpcError";
    this.endpoint = endpoint;
    this.abciPath = abciPath;
    this.log = log;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

/** Encode a UTF-8 string into a Tendermint/TM2 0x-prefixed hex query parameter. */
export function encodeUtf8Hex(input: string): string {
  const bytes = textEncoder.encode(input);
  let hex = "0x";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

/** Decode base64 UTF-8 string without relying on Node-only Buffer. */
export function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return textDecoder.decode(bytes);
}

/** Detect whether a vm/qfuncs parameter type represents a Gno realm crossing parameter. */
export function isRealmParamType(typeStr: string): boolean {
  const normalized = typeStr.trim();
  return (
    normalized === "realm" ||
    normalized === ".uverse.realm" ||
    normalized.includes(".uverse.realm") ||
    (normalized.includes("IsUserCall func() bool") && normalized.includes("Address func()"))
  );
}

interface RawAbciResponse {
  error?: { code?: number; message?: string; data?: string };
  result?: {
    response?: {
      ResponseBase?: {
        Error?: unknown;
        Data?: string | null;
        Log?: string;
      };
      Height?: string | number;
    };
  };
}

interface RawStatusResponse {
  error?: { message?: string };
  result?: {
    node_info?: {
      network?: string;
      moniker?: string;
    };
    sync_info?: {
      latest_block_height?: string | number;
      latest_block_time?: string;
      catching_up?: boolean;
    };
  };
}

interface RawFuncField {
  Name?: string;
  Type?: string;
  Value?: string;
}

interface RawFuncSig {
  FuncName?: string;
  Params?: RawFuncField[] | null;
  Results?: RawFuncField[] | null;
}

/** Browser-safe and Node-compatible TM2 JSON-RPC client for Gno.land. */
export class GnoRpcClient {
  readonly rpcUrl: string;
  readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GnoRpcClientOptions = {}) {
    this.rpcUrl = (options.rpcUrl ?? DEFAULT_RPC_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async fetchJson<T>(url: string, abciPath?: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new GnoRpcError(
          `RPC HTTP ${res.status} ${res.statusText}`,
          url,
          abciPath
        );
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof GnoRpcError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new GnoRpcError(`RPC request failed: ${msg}`, url, abciPath);
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus(): Promise<ChainStatus> {
    const url = `${this.rpcUrl}/status`;
    const json = await this.fetchJson<RawStatusResponse>(url);
    if (json.error) {
      throw new GnoRpcError(json.error.message ?? "RPC /status error", url);
    }
    const nodeInfo = json.result?.node_info;
    const syncInfo = json.result?.sync_info;
    return {
      chainId: nodeInfo?.network ?? "unknown",
      moniker: nodeInfo?.moniker ?? "unknown",
      latestBlockHeight: Number(syncInfo?.latest_block_height ?? 0),
      latestBlockTime: syncInfo?.latest_block_time ?? "",
      catchingUp: Boolean(syncInfo?.catching_up ?? false),
    };
  }

  async abciQuery(path: string, data = ""): Promise<AbciQueryResult> {
    const hexData = encodeUtf8Hex(data);
    const url = `${this.rpcUrl}/abci_query?path=%22${encodeURIComponent(path)}%22&data=${hexData}`;
    const json = await this.fetchJson<RawAbciResponse>(url, path);

    if (json.error) {
      throw new GnoRpcError(
        json.error.message ?? `RPC error for ${path}`,
        url,
        path,
        json.error.data
      );
    }

    const base = json.result?.response?.ResponseBase;
    if (!base) {
      throw new GnoRpcError(`Malformed ABCI response for ${path}`, url, path);
    }

    if (base.Error) {
      const errDetail =
        typeof base.Error === "string" ? base.Error : JSON.stringify(base.Error);
      throw new GnoRpcError(
        `ABCI query failed (${path}): ${errDetail}${base.Log ? ` — ${base.Log}` : ""}`,
        url,
        path,
        base.Log
      );
    }

    const decoded = base.Data ? decodeBase64Utf8(base.Data) : null;
    return {
      data: decoded,
      height: Number(json.result?.response?.Height ?? 0),
      log: base.Log ?? "",
    };
  }

  async listPaths(prefix = ""): Promise<string[]> {
    const res = await this.abciQuery("vm/qpaths", prefix);
    if (!res.data) return [];
    return res.data
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  async listFiles(pkgPath: string): Promise<string[]> {
    const res = await this.abciQuery("vm/qfile", pkgPath);
    if (!res.data) return [];
    return res.data
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  async getFile(pkgPath: string, fileName: string): Promise<string> {
    const cleanPkg = pkgPath.replace(/\/+$/, "");
    const cleanFile = fileName.replace(/^\/+/, "");
    const res = await this.abciQuery("vm/qfile", `${cleanPkg}/${cleanFile}`);
    return res.data ?? "";
  }

  async getFuncs(pkgPath: string): Promise<GnoFuncSig[]> {
    const res = await this.abciQuery("vm/qfuncs", pkgPath);
    if (!res.data) return [];
    const parsed = JSON.parse(res.data) as RawFuncSig[] | null;
    if (!Array.isArray(parsed)) return [];

    return parsed.map((fn) => {
      const params: GnoFuncParam[] = (fn.Params ?? []).map((p) => ({
        name: p.Name ?? "",
        type: p.Type ?? "",
        value: p.Value ?? "",
      }));
      const results: GnoFuncParam[] = (fn.Results ?? []).map((r) => ({
        name: r.Name ?? "",
        type: r.Type ?? "",
        value: r.Value ?? "",
      }));
      const firstParam = params[0];
      const isCrossing = firstParam ? isRealmParamType(firstParam.type) : false;
      return {
        funcName: fn.FuncName ?? "",
        params,
        results,
        isCrossing,
      };
    });
  }

  async getDoc(pkgPath: string): Promise<GnoDoc> {
    const res = await this.abciQuery("vm/qdoc", pkgPath);
    if (!res.data) {
      return {
        packagePath: pkgPath,
        packageLine: "",
        packageDoc: "",
        imports: [],
        values: [],
        types: [],
        funcs: [],
        raw: {},
      };
    }

    try {
      const parsed = JSON.parse(res.data) as Record<string, unknown>;
      return {
        packagePath: String(parsed.package_path ?? pkgPath),
        packageLine: String(parsed.package_line ?? ""),
        packageDoc: String(parsed.package_doc ?? ""),
        imports: Array.isArray(parsed.imports) ? parsed.imports.map(String) : [],
        values: Array.isArray(parsed.values) ? (parsed.values as GnoDocEntry[]) : [],
        types: Array.isArray(parsed.types) ? (parsed.types as GnoDocEntry[]) : [],
        funcs: Array.isArray(parsed.funcs) ? (parsed.funcs as GnoDocEntry[]) : [],
        raw: parsed,
      };
    } catch {
      return {
        packagePath: pkgPath,
        packageLine: "",
        packageDoc: res.data,
        imports: [],
        values: [],
        types: [],
        funcs: [],
        raw: { text: res.data },
      };
    }
  }

  async getRender(pkgPath: string, subPath = ""): Promise<string> {
    const cleanPkg = pkgPath.replace(/\/+$/, "");
    const cleanSub = subPath.replace(/^\/+/, "");
    const res = await this.abciQuery("vm/qrender", `${cleanPkg}:${cleanSub}`);
    return res.data ?? "";
  }
}

export function createRpcClient(options?: GnoRpcClientOptions): GnoRpcClient {
  return new GnoRpcClient(options);
}
