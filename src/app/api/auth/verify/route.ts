import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { getCloudflareCredentials } from "@/lib/cloudflare";
import { isEncryptionKeyConfigured } from "@/lib/crypto";

export async function GET(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  const cf = getCloudflareCredentials();
  return NextResponse.json({
    ok: true,
    bootstrap: {
      hasBearerToken: true,
      hasEncryptionKey: isEncryptionKeyConfigured(),
      hasCfAccountId: Boolean(cf.accountId),
      hasCfApiToken: Boolean(cf.apiToken),
      envD1DatabaseId: cf.envDbId || null,
      defaultD1DatabaseName: cf.defaultDbName,
      isVercel: Boolean(process.env.VERCEL),
    },
  });
}
