import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import {
  createD1Database,
  getCloudflareCredentials,
  initD1Schema,
  listD1Databases,
  setCachedD1DatabaseId,
} from "@/lib/cloudflare";

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const action = String(body.action || "create_and_init");
    const cf = getCloudflareCredentials();

    if (action === "create_and_init") {
      const targetName = String(body.name || cf.defaultDbName).trim();
      if (!targetName) {
        throw new Error("请提供要创建的 D1 数据库名称");
      }

      const existingList = await listD1Databases();
      let db = existingList.find((item) => item.name === targetName);
      let createdNew = false;

      if (!db) {
        db = await createD1Database(targetName);
        createdNew = true;
      }

      await initD1Schema(db.uuid);
      setCachedD1DatabaseId(db.uuid);

      return NextResponse.json({
        ok: true,
        createdNew,
        databaseId: db.uuid,
        databaseName: db.name,
        message: createdNew
          ? `已创建 D1 数据库 "${db.name}" 并完成基表初始化`
          : `已定位已有同名 D1 数据库 "${db.name}" 并完成基表初始化`,
      });
    }

    if (action === "init_existing") {
      const databaseId = String(body.databaseId || cf.envDbId || "").trim();
      if (!databaseId) {
        throw new Error("请选择要初始化表结构的 D1 数据库");
      }
      await initD1Schema(databaseId);
      setCachedD1DatabaseId(databaseId);

      return NextResponse.json({
        ok: true,
        databaseId,
        message: "D1 基表结构（basis / backup_logs / system_settings）初始化成功",
      });
    }

    throw new Error(`未知的操作类型: ${action}`);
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
