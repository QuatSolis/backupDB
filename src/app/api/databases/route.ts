import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { queryD1 } from "@/lib/cloudflare";
import { computeNextRunIso } from "@/lib/cron";
import { encryptSecret } from "@/lib/crypto";
import type { BasisDatabasePublic, BasisDatabaseRow, SslMode } from "@/lib/types";

function toPublicDb(row: BasisDatabaseRow): BasisDatabasePublic {
  const { encrypted_password, ...rest } = row;
  return {
    ...rest,
    has_password: Boolean(encrypted_password),
  };
}

export async function GET(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const { results } = await queryD1<BasisDatabaseRow>(
      "SELECT * FROM basis ORDER BY created_at DESC"
    );
    return NextResponse.json({
      ok: true,
      databases: results.map(toPublicDb),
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

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    const host = String(body.host || "").trim();
    const port = Number(body.port || 3306);
    const databaseName = String(body.database_name || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const sslMode = (body.ssl_mode || "preferred") as SslMode;
    const tablesFilter = String(body.tables_filter || "").trim();
    const cronExpr = String(body.cron_expr || "0 2 * * *").trim();
    const timezone = String(body.timezone || "Asia/Shanghai").trim();
    const retentionDays = Math.max(0, Number(body.retention_days ?? 30));
    const r2Prefix = String(body.r2_prefix || "").trim();
    const enabled = body.enabled === false || body.enabled === 0 ? 0 : 1;

    if (!name || !host || !databaseName || !username) {
      throw new Error("名称、主机地址、数据库名、用户名均为必填项");
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("端口号必须在 1 ~ 65535 之间");
    }

    const nextRunAt = computeNextRunIso(cronExpr, timezone);
    const encryptedPassword = encryptSecret(password);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await queryD1(
      `INSERT INTO basis (
        id, name, host, port, database_name, username, encrypted_password,
        ssl_mode, tables_filter, cron_expr, timezone, retention_days, r2_prefix,
        enabled, last_status, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?, ?, ?)`,
      [
        id,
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
        now,
      ]
    );

    const { results } = await queryD1<BasisDatabaseRow>(
      "SELECT * FROM basis WHERE id = ?",
      [id]
    );

    return NextResponse.json({
      ok: true,
      database: results[0] ? toPublicDb(results[0]) : null,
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
