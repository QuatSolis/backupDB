import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import { queryD1 } from "@/lib/cloudflare";
import { decryptSecret } from "@/lib/crypto";
import { testMysqlConnection } from "@/lib/mysql-backup";
import type { BasisDatabaseRow, SslMode } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    let password = String(body.password || "");

    // 编辑模式下未重新填密码时，支持读取已保存的加密密码测试连通性
    if (!password && body.dbId) {
      const { results } = await queryD1<BasisDatabaseRow>(
        "SELECT encrypted_password FROM basis WHERE id = ?",
        [String(body.dbId)]
      );
      if (results[0]?.encrypted_password) {
        password = decryptSecret(results[0].encrypted_password);
      }
    }

    const host = String(body.host || "").trim();
    const port = Number(body.port || 3306);
    const user = String(body.username || "").trim();
    const database = String(body.database_name || "").trim();
    const sslMode = (body.ssl_mode || "preferred") as SslMode;

    if (!host || !user || !database) {
      throw new Error("请先填写主机地址、用户名与数据库名");
    }

    const info = await testMysqlConnection({
      host,
      port,
      user,
      password,
      database,
      sslMode,
    });

    return NextResponse.json({
      ok: true,
      info,
      message: `连接成功！MySQL 版本: ${info.version}，共检测到 ${info.tableCount} 张表/视图 (${info.latencyMs}ms)`,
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
