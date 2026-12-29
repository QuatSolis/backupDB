import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { getSystemSettings, queryD1 } from "@/lib/cloudflare";
import { executeMysqlBackupToR2 } from "@/lib/mysql-backup";
import type { BasisDatabaseRow } from "@/lib/types";

export const runtime = "nodejs";
// Vercel Fluid Compute Hobby 免费版支持最高 300 秒 (5 分钟)
export const maxDuration = 300;

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const dbId = String(body.dbId || "").trim();
    const triggerType = body.triggerType === "scheduled" ? "scheduled" : "manual";

    if (!dbId) {
      return NextResponse.json({ ok: false, error: "缺少参数 dbId" }, { status: 400 });
    }

    const { results } = await queryD1<BasisDatabaseRow>(
      "SELECT * FROM basis WHERE id = ?",
      [dbId]
    );
    const dbRow = results[0];
    if (!dbRow) {
      return NextResponse.json(
        { ok: false, error: `未找到 ID 为 ${dbId} 的数据库配置` },
        { status: 404 }
      );
    }

    const settings = await getSystemSettings();
    const result = await executeMysqlBackupToR2({
      dbRow,
      settings,
      triggerType,
    });

    return NextResponse.json({
      ok: true,
      result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
