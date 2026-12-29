import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { getSystemSettings } from "@/lib/cloudflare";
import { testR2Connection } from "@/lib/r2";

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const saved = await getSystemSettings();

    const merged = {
      ...saved,
      r2_endpoint:
        body.r2_endpoint !== undefined ? String(body.r2_endpoint) : saved.r2_endpoint,
      r2_bucket_name:
        body.r2_bucket_name !== undefined
          ? String(body.r2_bucket_name)
          : saved.r2_bucket_name,
      r2_access_key_id:
        body.r2_access_key_id !== undefined
          ? String(body.r2_access_key_id)
          : saved.r2_access_key_id,
      r2_secret_access_key:
        body.r2_secret_access_key && String(body.r2_secret_access_key).trim()
          ? String(body.r2_secret_access_key).trim()
          : saved.r2_secret_access_key,
      r2_region:
        body.r2_region !== undefined ? String(body.r2_region) : saved.r2_region,
    };

    const result = await testR2Connection(merged);
    return NextResponse.json({
      ok: true,
      result,
      message: `R2 存储桶 "${result.bucket}" 连通性验证通过`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 400 }
    );
  }
}
