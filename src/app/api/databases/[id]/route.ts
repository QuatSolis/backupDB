import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { queryD1 } from "@/lib/cloudflare";
import { computeNextRunIso } from "@/lib/cron";
import { encryptSecret } from "@/lib/crypto";
import type { BasisDatabaseRow, SslMode } from "@/lib/types";

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const { results: existingRows } = await queryD1<BasisDatabaseRow>(
      "SELECT * FROM basis WHERE id = ?",
      [id]
    );
    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ ok: false, error: "目标数据库记录不存在" }, { status: 404 });
    }

    const body = await req.json();
    const name = body.name !== undefined ? String(body.name).trim() : existing.name;
    const host = body.host !== undefined ? String(body.host).trim() : existing.host;
    const port = body.port !== undefined ? Number(body.port) : existing.port;
    const databaseName =
      body.database_name !== undefined
        ? String(body.database_name).trim()
        : existing.database_name;
    const username =
      body.username !== undefined ? String(body.username).trim() : existing.username;
    const sslMode = (body.ssl_mode || existing.ssl_mode) as SslMode;
    const tablesFilter =
      body.tables_filter !== undefined
        ? String(body.tables_filter).trim()
        : existing.tables_filter;
    const cronExpr =
      body.cron_expr !== undefined ? String(body.cron_expr).trim() : existing.cron_expr;
    const timezone =
      body.timezone !== undefined ? String(body.timezone).trim() : existing.timezone;
    const retentionDays =
      body.retention_days !== undefined
        ? Math.max(0, Number(body.retention_days))
        : existing.retention_days;
    const r2Prefix =
      body.r2_prefix !== undefined ? String(body.r2_prefix).trim() : existing.r2_prefix;
    const enabled =
      body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled;

    const encryptedPassword =
      body.password !== undefined && String(body.password) !== ""
        ? encryptSecret(String(body.password))
        : existing.encrypted_password;

    const nextRunAt = computeNextRunIso(cronExpr, timezone);
    const now = new Date().toISOString();

    await queryD1(
      `UPDATE basis
       SET name = ?, host = ?, port = ?, database_name = ?, username = ?,
           encrypted_password = ?, ssl_mode = ?, tables_filter = ?,
           cron_expr = ?, timezone = ?, retention_days = ?, r2_prefix = ?,
           enabled = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        name,
        host,
        port,
        databaseName,
        username,
        encryptedPassword,
        sslMode,
        tablesFilter,
        cronExpr,
        timezone,
        retentionDays,
        r2Prefix,
        enabled,
        nextRunAt,
        now,
        id,
      ]
    );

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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    await queryD1("DELETE FROM basis WHERE id = ?", [id]);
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
