import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { getSystemSettings, queryD1 } from "@/lib/cloudflare";
import { createR2DownloadUrl, deleteR2Object } from "@/lib/r2";
import type { BackupLogRow } from "@/lib/types";

export async function GET(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(req.url);
    const dbId = searchParams.get("dbId")?.trim();
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 40)));

    const { results } = dbId
      ? await queryD1<BackupLogRow>(
          "SELECT * FROM backup_logs WHERE db_id = ? ORDER BY started_at DESC LIMIT ?",
          [dbId, limit]
        )
      : await queryD1<BackupLogRow>(
          "SELECT * FROM backup_logs ORDER BY started_at DESC LIMIT ?",
          [limit]
        );

    return NextResponse.json({
      ok: true,
      logs: results,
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

/**
 * 为指定备份记录生成 5 分钟有效的 R2 预签名直链下载 URL
 */
export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const logId = String(body.logId || "").trim();
    if (!logId) throw new Error("缺少 logId");

    const { results } = await queryD1<BackupLogRow>(
      "SELECT * FROM backup_logs WHERE id = ?",
      [logId]
    );
    const log = results[0];
    if (!log || !log.r2_key) {
      throw new Error("未找到对应的 R2 备份文件路径");
    }

    const settings = await getSystemSettings();
    const downloadUrl = await createR2DownloadUrl(settings, log.r2_key, 300);

    return NextResponse.json({
      ok: true,
      downloadUrl,
      r2Key: log.r2_key,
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

/**
 * 删除备份日志记录，并可选同步删除 R2 中的对象文件
 */
export async function DELETE(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(req.url);
    const logId = searchParams.get("logId")?.trim();
    const deleteFile = searchParams.get("deleteFile") !== "0";

    if (!logId) throw new Error("缺少 logId");

    const { results } = await queryD1<BackupLogRow>(
      "SELECT * FROM backup_logs WHERE id = ?",
      [logId]
    );
    const log = results[0];

    if (log?.r2_key && deleteFile) {
      const settings = await getSystemSettings();
      await deleteR2Object(settings, log.r2_key);
    }

    await queryD1("DELETE FROM backup_logs WHERE id = ?", [logId]);

    return NextResponse.json({ ok: true });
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
