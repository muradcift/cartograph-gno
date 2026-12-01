import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_RPC_URL, inspectRemotePackage } from "@cartograph/core";
import { TtlCache } from "@/lib/cache";
import type { InspectApiResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const inspectCache = new TtlCache<InspectApiResponse>(20_000, 128);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawPath = searchParams.get("path")?.trim() ?? "";
  if (!rawPath) {
    return NextResponse.json(
      { error: "Missing required query parameter: path (e.g. gno.land/r/sys/users)" },
      { status: 400 }
    );
  }

  const pkgPath = rawPath.startsWith("gno.land/") ? rawPath : `gno.land/${rawPath.replace(/^\/+/, "")}`;
  const subPath = searchParams.get("subpath") ?? "";
  const fresh = searchParams.get("fresh") === "1";
  const rpcUrl = process.env.CARTOGRAPH_RPC_URL || DEFAULT_RPC_URL;

  const cacheKey = `${rpcUrl}::${pkgPath}::${subPath}`;
  if (!fresh) {
    const cached = inspectCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ ...cached, cached: true });
    }
  }

  try {
    const result = await inspectRemotePackage(pkgPath, {
      rpcUrl,
      subPath,
    });

    const payload: InspectApiResponse = {
      ...result,
      cached: false,
    };
    inspectCache.set(cacheKey, payload);
    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Failed to inspect ${pkgPath}: ${message}` },
      { status: 502 }
    );
  }
}
