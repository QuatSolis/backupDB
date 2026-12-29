import crypto from "crypto";
import { NextResponse } from "next/server";

export function getConfiguredBearerToken(): string {
  return (process.env.AUTH_BEARER_TOKEN || process.env.API_BEARER_TOKEN || "").trim();
}

export function verifyTokenString(provided: string): boolean {
  const expected = getConfiguredBearerToken();
  if (!expected || !provided) return false;

  const hashA = crypto.createHash("sha256").update(provided, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * 校验请求头 Authorization: Bearer <TOKEN>
 * 验证通过返回 null；未通过返回对应的 401/500 NextResponse
 */
export function requireBearerAuth(req: Request): NextResponse | null {
  const expected = getConfiguredBearerToken();
  if (!expected) {
    return NextResponse.json(
      {
        ok: false,
        code: "ENV_TOKEN_MISSING",
        error: "服务端未配置环境变量 AUTH_BEARER_TOKEN，请先在 Vercel 机密变量或本地 .env.local 中设置",
      },
      { status: 500 }
    );
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim() || "";

  if (!verifyTokenString(provided)) {
    return NextResponse.json(
      {
        ok: false,
        code: "UNAUTHORIZED",
        error: "Bearer Token 无效或未提供",
      },
      { status: 401 }
    );
  }

  return null;
}
