import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_RPC_URL, createRpcClient } from "@cartograph/core";
import type { RenderApiResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawPath = searchParams.get("path")?.trim() ?? "";
  if (!rawPath) {
    return NextResponse.json(
      { error: "Missing required query parameter: path" },
      { status: 400 }
    );
  }

  const pkgPath = rawPath.startsWith("gno.land/") ? rawPath : `gno.land/${rawPath.replace(/^\/+/, "")}`;
  const subPath = searchParams.get("subpath") ?? "";
  const rpcUrl = process.env.CARTOGRAPH_RPC_URL || DEFAULT_RPC_URL;

  try {
    const client = createRpcClient({ rpcUrl });
    const [status, rendered] = await Promise.all([
      client.getStatus(),
      client.getRender(pkgPath, subPath),
    ]);

    const payload: RenderApiResponse = {
      status,
      pkgPath,
      subPath,
      rendered,
    };
    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Failed to render ${pkgPath}:${subPath}: ${message}` },
      { status: 502 }
    );
  }
}
