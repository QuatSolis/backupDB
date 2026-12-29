import crypto from "crypto";
import { once } from "events";
import { PassThrough, Transform } from "stream";
import zlib from "zlib";
import { Upload } from "@aws-sdk/lib-storage";
import mysql from "mysql2";
import { queryD1 } from "./cloudflare";
import { computeNextRunIso } from "./cron";
import { decryptSecret } from "./crypto";
import { cleanupExpiredR2Backups, createR2Client } from "./r2";
import type { BasisDatabaseRow, SslMode, SystemSettings } from "./types";

export interface MysqlConnectParams {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  sslMode: SslMode;
}

function createRawConnection(
  params: MysqlConnectParams,
  useSsl: boolean
): mysql.Connection {
  return mysql.createConnection({
    host: params.host,
    port: params.port,
    user: params.user,
    password: params.password,
    database: params.database,
    charset: "utf8mb4",
    connectTimeout: 15000,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
}

/**
 * 建立 MySQL / MariaDB 连接，支持 SSL preferred 自动降级
 */
async function connectMysqlWithSslFallback(
  params: MysqlConnectParams
): Promise<mysql.Connection> {
  const tryConnect = (useSsl: boolean) =>
    new Promise<mysql.Connection>((resolve, reject) => {
      const conn = createRawConnection(params, useSsl);
      conn.connect((err) => {
        if (err) {
          conn.destroy();
          reject(err);
        } else {
          resolve(conn);
        }
      });
    });

  if (params.sslMode === "disabled") {
    return tryConnect(false);
  }
  if (params.sslMode === "required") {
    return tryConnect(true);
  }

  // preferred: 优先尝试 SSL，若目标 MySQL 未开启 SSL 则自动回退普通 TCP 连接
  try {
    return await tryConnect(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      /does not support secure|SSL|HANDSHAKE_NO_SSL_SUPPORT|ER_NOT_SUPPORTED_AUTH_MODE/i.test(
        msg
      )
    ) {
      return tryConnect(false);
    }
    throw err;
  }
}

export async function testMysqlConnection(params: MysqlConnectParams): Promise<{
  version: string;
  tableCount: number;
  latencyMs: number;
}> {
  const start = Date.now();
  const conn = await connectMysqlWithSslFallback(params);
  try {
    const promiseConn = conn.promise();
    const [versionRows] = await promiseConn.query<mysql.RowDataPacket[]>(
      "SELECT VERSION() AS version"
    );
    const [tableRows] = await promiseConn.query<mysql.RowDataPacket[]>(
      "SHOW FULL TABLES"
    );
    return {
      version: String(versionRows?.[0]?.version || "Unknown"),
      tableCount: Array.isArray(tableRows) ? tableRows.length : 0,
      latencyMs: Date.now() - start,
    };
  } finally {
    conn.end();
  }
}

function escapeIdentifier(id: string): string {
  return `\`${id.replace(/`/g, "``")}\``;
}

function serializeSqlValue(val: unknown): string {
  if (val === null || val === undefined) {
    return "NULL";
  }
  if (Buffer.isBuffer(val)) {
    return `X'${val.toString("hex")}'`;
  }
  if (typeof val === "boolean") {
    return val ? "1" : "0";
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? String(val) : "NULL";
  }
  if (typeof val === "bigint") {
    return val.toString();
  }
  if (typeof val === "object") {
    return mysql.escape(JSON.stringify(val));
  }
  return mysql.escape(String(val));
}

function sanitizeIdentifierForPath(input: string): string {
  return (
    input
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "mysql-db"
  );
}

async function sendBackupWebhook(
  settings: SystemSettings,
  payload: {
    success: boolean;
    dbName: string;
    r2Key?: string;
    fileSize?: number;
    durationMs: number;
    errorMessage?: string;
  }
) {
  const url = settings.webhook_url?.trim();
  if (!url) return;
  if (payload.success && !settings.notify_on_success) return;

  const sizeText = payload.fileSize
    ? `${(payload.fileSize / 1024 / 1024).toFixed(2)} MB`
    : "0 MB";
  const summary = payload.success
    ? `[数据库备份成功] ${payload.dbName}\n文件: ${payload.r2Key}\n大小: ${sizeText}\n耗时: ${(
        payload.durationMs / 1000
      ).toFixed(1)}s`
    : `[数据库备份失败] ${payload.dbName}\n耗时: ${(payload.durationMs / 1000).toFixed(
        1
      )}s\n原因: ${payload.errorMessage}`;

  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // 同时兼容飞书/企微/钉钉/Slack 文本字段与通用 JSON Webhook
      body: JSON.stringify({
        msg_type: "text",
        msgtype: "text",
        text: summary,
        content: { text: summary },
        ...payload,
      }),
    });
  } catch (err) {
    console.warn("Webhook 通知发送失败:", err);
  }
}

/**
 * 核心流式导出与上传引擎：
 * MySQL Cursor Stream -> SQL 序列化 -> Gzip 流式压缩 -> R2 S3 Multipart 流式直传
 */
export async function executeMysqlBackupToR2(params: {
  dbRow: BasisDatabaseRow;
  settings: SystemSettings;
  triggerType: "scheduled" | "manual";
}): Promise<{
  logId: string;
  r2Key: string;
  fileSize: number;
  tableCount: number;
  rowCount: number;
  durationMs: number;
  cleanedExpiredCount: number;
}> {
  const { dbRow, settings, triggerType } = params;
  const startedAtDate = new Date();
  const startedAtIso = startedAtDate.toISOString();
  const logId = crypto.randomUUID();

  // 1. 记录开始状态到 D1
  await queryD1(
    `INSERT INTO backup_logs (
      id, db_id, db_name, trigger_type, status, file_size, table_count, row_count, duration_ms, started_at
    ) VALUES (?, ?, ?, ?, 'running', 0, 0, 0, 0, ?)`,
    [logId, dbRow.id, dbRow.name, triggerType, startedAtIso]
  );

  await queryD1(
    `UPDATE basis SET last_status = 'running', updated_at = ? WHERE id = ?`,
    [startedAtIso, dbRow.id]
  );

  let conn: mysql.Connection | null = null;

  try {
    const password = decryptSecret(dbRow.encrypted_password);
    const r2Client = createR2Client(settings);

    conn = await connectMysqlWithSslFallback({
      host: dbRow.host,
      port: dbRow.port,
      user: dbRow.username,
      password,
      database: dbRow.database_name,
      sslMode: dbRow.ssl_mode || "preferred",
    });

    const promiseConn = conn.promise();

    // 2. 构建 R2 对象存储路径
    const prefixDir =
      dbRow.r2_prefix?.trim().replace(/^\/+|\/+$/g, "") ||
      `backups/${sanitizeIdentifierForPath(dbRow.name)}`;
    const timestampTag = startedAtIso.replace(/[:.]/g, "-");
    const r2Key = `${prefixDir}/${sanitizeIdentifierForPath(
      dbRow.database_name
    )}-${timestampTag}.sql.gz`;

    // 3. 建立带背压的流管道: sqlInput -> gzip -> byteCounter -> R2 Multipart Upload
    const sqlInput = new PassThrough({ highWaterMark: 256 * 1024 });
    const gzip = zlib.createGzip({ level: 6 });
    let compressedBytes = 0;

    const byteCounter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        compressedBytes += chunk.length;
        callback(null, chunk);
      },
    });

    sqlInput.pipe(gzip).pipe(byteCounter);

    const upload = new Upload({
      client: r2Client,
      params: {
        Bucket: settings.r2_bucket_name.trim(),
        Key: r2Key,
        Body: byteCounter,
        ContentType: "application/gzip",
      },
      queueSize: 2,
      partSize: 5 * 1024 * 1024,
      leavePartsOnError: false,
    });

    const uploadPromise = upload.done();

    const writeSql = async (chunk: string) => {
      if (!sqlInput.write(chunk, "utf8")) {
        await once(sqlInput, "drain");
      }
    };

    // 4. 写入标准 SQL 文件头
    await writeSql(
      [
        `-- ============================================================`,
        `-- CF-Vercel MySQL Backup Hub SQL Dump`,
        `-- Source Name : ${dbRow.name}`,
        `-- Host        : ${dbRow.host}:${dbRow.port}`,
        `-- Database    : ${dbRow.database_name}`,
        `-- Generated At: ${startedAtIso}`,
        `-- ============================================================`,
        ``,
        `SET NAMES utf8mb4;`,
        `SET TIME_ZONE = '+00:00';`,
        `SET FOREIGN_KEY_CHECKS = 0;`,
        `SET UNIQUE_CHECKS = 0;`,
        `SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';`,
        ``,
      ].join("\n")
    );

    // 5. 获取所有表与视图
    const [fullTables] = await promiseConn.query<mysql.RowDataPacket[]>(
      "SHOW FULL TABLES"
    );

    const filterSet = new Set(
      (dbRow.tables_filter || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );

    const baseTables: string[] = [];
    const views: string[] = [];

    for (const row of fullTables) {
      const values = Object.values(row);
      const tableName = String(values[0] || "");
      const tableType = String(values[1] || "BASE TABLE").toUpperCase();
      if (!tableName) continue;
      if (filterSet.size > 0 && !filterSet.has(tableName)) continue;

      if (tableType === "VIEW") {
        views.push(tableName);
      } else {
        baseTables.push(tableName);
      }
    }

    let totalRows = 0;
    const BATCH_ROW_SIZE = 250;

    // 6. 逐张基表导出结构与流式数据行
    for (const tableName of baseTables) {
      const quotedTable = escapeIdentifier(tableName);
      const [createRows] = await promiseConn.query<mysql.RowDataPacket[]>(
        `SHOW CREATE TABLE ${quotedTable}`
      );
      const createInfo = createRows?.[0] || {};
      const createDdl = String(
        createInfo["Create Table"] || Object.values(createInfo)[1] || ""
      );

      await writeSql(
        [
          `-- ------------------------------------------------------------`,
          `-- Table structure for ${quotedTable}`,
          `-- ------------------------------------------------------------`,
          `DROP TABLE IF EXISTS ${quotedTable};`,
          `${createDdl};`,
          ``,
        ].join("\n")
      );

      // 流式游标读取全表数据，避免大表一次性读爆内存
      const rowStream = conn
        .query(`SELECT * FROM ${quotedTable}`)
        .stream({ highWaterMark: 400 });

      let columnHeaderSql = "";
      let batchValues: string[] = [];
      let batchCharLen = 0;

      for await (const rawRow of rowStream) {
        const record = rawRow as Record<string, unknown>;
        const keys = Object.keys(record);
        if (!columnHeaderSql) {
          const cols = keys.map(escapeIdentifier).join(", ");
          columnHeaderSql = `INSERT INTO ${quotedTable} (${cols}) VALUES\n`;
        }

        const tuple = `(${keys.map((k) => serializeSqlValue(record[k])).join(",")})`;
        batchValues.push(tuple);
        batchCharLen += tuple.length;
        totalRows += 1;

        if (batchValues.length >= BATCH_ROW_SIZE || batchCharLen >= 256 * 1024) {
          await writeSql(`${columnHeaderSql}${batchValues.join(",\n")};\n`);
          batchValues = [];
          batchCharLen = 0;
        }
      }

      if (batchValues.length > 0) {
        await writeSql(`${columnHeaderSql}${batchValues.join(",\n")};\n`);
      }
      await writeSql("\n");
    }

    // 7. 导出视图 (剥离账号专属 DEFINER 以便跨环境恢复不报权限错)
    for (const viewName of views) {
      const quotedView = escapeIdentifier(viewName);
      const [viewRows] = await promiseConn.query<mysql.RowDataPacket[]>(
        `SHOW CREATE VIEW ${quotedView}`
      );
      const viewInfo = viewRows?.[0] || {};
      let viewDdl = String(
        viewInfo["Create View"] || Object.values(viewInfo)[1] || ""
      );
      viewDdl = viewDdl.replace(/\s+DEFINER=`[^`]+`@`[^`]+`/gi, "");
      viewDdl = viewDdl.replace(/\s+SQL SECURITY DEFINER/gi, "");

      if (viewDdl) {
        await writeSql(
          [
            `-- ------------------------------------------------------------`,
            `-- View structure for ${quotedView}`,
            `-- ------------------------------------------------------------`,
            `DROP TABLE IF EXISTS ${quotedView};`,
            `DROP VIEW IF EXISTS ${quotedView};`,
            `${viewDdl};`,
            ``,
          ].join("\n")
        );
      }
    }

    await writeSql(`SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n`);
    sqlInput.end();

    // 等待 Gzip 与 R2 分片上传彻底落盘
    await uploadPromise;

    const finishedAtDate = new Date();
    const finishedAtIso = finishedAtDate.toISOString();
    const durationMs = finishedAtDate.getTime() - startedAtDate.getTime();
    const exportedCount = baseTables.length + views.length;

    let nextRunAt = dbRow.next_run_at;
    try {
      nextRunAt = computeNextRunIso(
        dbRow.cron_expr,
        dbRow.timezone || "Asia/Shanghai",
        finishedAtDate
      );
    } catch {
      // keep existing nextRunAt if cron invalid
    }

    await queryD1(
      `UPDATE backup_logs
       SET status = 'success',
           r2_key = ?,
           file_size = ?,
           table_count = ?,
           row_count = ?,
           duration_ms = ?,
           finished_at = ?
       WHERE id = ?`,
      [r2Key, compressedBytes, exportedCount, totalRows, durationMs, finishedAtIso, logId]
    );

    await queryD1(
      `UPDATE basis
       SET last_status = 'success',
           last_run_at = ?,
           next_run_at = ?,
           last_error = NULL,
           updated_at = ?
       WHERE id = ?`,
      [finishedAtIso, nextRunAt, finishedAtIso, dbRow.id]
    );

    // 8. 过期备份自动清理
    let cleanedExpiredCount = 0;
    if (dbRow.retention_days > 0) {
      try {
        cleanedExpiredCount = await cleanupExpiredR2Backups(
          settings,
          prefixDir,
          dbRow.retention_days
        );
      } catch (cleanupErr) {
        console.warn("清理过期备份失败:", cleanupErr);
      }
    }

    await sendBackupWebhook(settings, {
      success: true,
      dbName: dbRow.name,
      r2Key,
      fileSize: compressedBytes,
      durationMs,
    });

    return {
      logId,
      r2Key,
      fileSize: compressedBytes,
      tableCount: exportedCount,
      rowCount: totalRows,
      durationMs,
      cleanedExpiredCount,
    };
  } catch (err) {
    const finishedAtDate = new Date();
    const finishedAtIso = finishedAtDate.toISOString();
    const durationMs = finishedAtDate.getTime() - startedAtDate.getTime();
    const errorMessage = err instanceof Error ? err.message : String(err);

    // 定时任务即使失败也推进到下一个排期周期，避免高频心跳死循环轰炸
    let nextRunAt = dbRow.next_run_at;
    if (triggerType === "scheduled") {
      try {
        nextRunAt = computeNextRunIso(
          dbRow.cron_expr,
          dbRow.timezone || "Asia/Shanghai",
          finishedAtDate
        );
      } catch {
        // ignore
      }
    }

    await queryD1(
      `UPDATE backup_logs
       SET status = 'failed',
           duration_ms = ?,
           error_message = ?,
           finished_at = ?
       WHERE id = ?`,
      [durationMs, errorMessage.slice(0, 1000), finishedAtIso, logId]
    ).catch(() => {});

    await queryD1(
      `UPDATE basis
       SET last_status = 'failed',
           last_run_at = ?,
           next_run_at = ?,
           last_error = ?,
           updated_at = ?
       WHERE id = ?`,
      [finishedAtIso, nextRunAt, errorMessage.slice(0, 500), finishedAtIso, dbRow.id]
    ).catch(() => {});

    await sendBackupWebhook(settings, {
      success: false,
      dbName: dbRow.name,
      durationMs,
      errorMessage,
    });

    throw err;
  } finally {
    if (conn) {
      conn.end();
    }
  }
}
