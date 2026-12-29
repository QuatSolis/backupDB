import { decryptSecret, encryptSecret, maskSecret } from "./crypto";
import type {
  D1DatabaseInfo,
  SystemSettings,
  SystemSettingsPublic,
  WorkerStatusInfo,
} from "./types";

const CF_API_BASE = "https://api.cloudflare.com/client/v4";

// 进程内缓存解析到的 D1 Database UUID，避免每次请求重复调列表接口
let cachedD1DatabaseId: string | null = null;

export function getCloudflareCredentials() {
  const accountId = process.env.CF_ACCOUNT_ID?.trim() || "";
  const apiToken = process.env.CF_API_TOKEN?.trim() || "";
  const envDbId = process.env.CF_D1_DATABASE_ID?.trim() || "";
  const defaultDbName = process.env.CF_D1_DATABASE_NAME?.trim() || "backup-hub-d1";

  return {
    accountId,
    apiToken,
    envDbId,
    defaultDbName,
    isConfigured: Boolean(accountId && apiToken),
  };
}

export function setCachedD1DatabaseId(uuid: string | null) {
  cachedD1DatabaseId = uuid;
}

interface CfApiEnvelope<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T;
}

async function cfFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const { accountId, apiToken, isConfigured } = getCloudflareCredentials();
  if (!isConfigured) {
    throw new Error("未配置环境变量 CF_ACCOUNT_ID 或 CF_API_TOKEN");
  }

  const url = `${CF_API_BASE}/accounts/${accountId}${path}`;
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${apiToken}`);
  if (!headers.has("Content-Type") && !(init?.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    headers,
    cache: "no-store",
  });

  const text = await res.text();
  let json: CfApiEnvelope<T>;
  try {
    json = JSON.parse(text) as CfApiEnvelope<T>;
  } catch {
    throw new Error(`Cloudflare API 响应非 JSON (${res.status}): ${text.slice(0, 240)}`);
  }

  if (!res.ok || !json.success) {
    const errDetail =
      json.errors?.map((e) => `[${e.code}] ${e.message}`).join("; ") ||
      `HTTP ${res.status}`;
    throw new Error(`Cloudflare API 调用失败: ${errDetail}`);
  }

  return json.result;
}

export async function listD1Databases(): Promise<D1DatabaseInfo[]> {
  const result = await cfFetch<D1DatabaseInfo[]>("/d1/database?per_page=50", {
    method: "GET",
  });
  return Array.isArray(result) ? result : [];
}

export async function createD1Database(name: string): Promise<D1DatabaseInfo> {
  const created = await cfFetch<D1DatabaseInfo>("/d1/database", {
    method: "POST",
    body: JSON.stringify({ name: name.trim() }),
  });
  cachedD1DatabaseId = created.uuid;
  return created;
}

/**
 * 自动定位当前项目使用的 D1 数据库 ID：
 * 1. 显式传入 overrideId
 * 2. 环境变量 CF_D1_DATABASE_ID
 * 3. 内存缓存的 UUID
 * 4. 按 CF_D1_DATABASE_NAME (默认 backup-hub-d1) 从账号下查找同名 D1 库
 */
export async function resolveD1DatabaseId(overrideId?: string): Promise<string> {
  if (overrideId?.trim()) return overrideId.trim();
  const { envDbId, defaultDbName } = getCloudflareCredentials();
  if (envDbId) return envDbId;
  if (cachedD1DatabaseId) return cachedD1DatabaseId;

  const list = await listD1Databases();
  const matched = list.find((db) => db.name === defaultDbName);
  if (matched) {
    cachedD1DatabaseId = matched.uuid;
    return matched.uuid;
  }

  throw new Error(
    `尚未绑定 D1 基表数据库：未设置 CF_D1_DATABASE_ID，且账号下未找到名为 "${defaultDbName}" 的 D1 数据库。请前往 Settings 页面一键创建或初始化。`
  );
}

interface D1QueryResultItem<T> {
  results: T[];
  success: boolean;
  meta?: {
    changes?: number;
    duration?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
  };
}

export async function queryD1<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  overrideDbId?: string
): Promise<{ results: T[]; meta?: D1QueryResultItem<T>["meta"] }> {
  const dbId = await resolveD1DatabaseId(overrideDbId);
  const res = await cfFetch<Array<D1QueryResultItem<T>>>(`/d1/database/${dbId}/query`, {
    method: "POST",
    body: JSON.stringify({ sql, params }),
  });

  const first = res?.[0];
  return {
    results: first?.results || [],
    meta: first?.meta,
  };
}

/**
 * 初始化 D1 三张核心表：
 * 1. basis: 远端 MySQL/MariaDB 数据库连接与备份排期基表
 * 2. backup_logs: 备份执行历史与 R2 文件记录表
 * 3. system_settings: R2 / Worker / 通知等动态配置表
 */
export async function initD1Schema(overrideDbId?: string): Promise<string> {
  const dbId = await resolveD1DatabaseId(overrideDbId);

  const statements = [
    `CREATE TABLE IF NOT EXISTS basis (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 3306,
      database_name TEXT NOT NULL,
      username TEXT NOT NULL,
      encrypted_password TEXT NOT NULL,
      ssl_mode TEXT NOT NULL DEFAULT 'preferred',
      tables_filter TEXT NOT NULL DEFAULT '',
      cron_expr TEXT NOT NULL DEFAULT '0 2 * * *',
      timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      retention_days INTEGER NOT NULL DEFAULT 30,
      r2_prefix TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_status TEXT NOT NULL DEFAULT 'idle',
      last_run_at TEXT,
      next_run_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_basis_schedule ON basis(enabled, next_run_at);`,
    `CREATE TABLE IF NOT EXISTS backup_logs (
      id TEXT PRIMARY KEY,
      db_id TEXT NOT NULL,
      db_name TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      status TEXT NOT NULL,
      r2_key TEXT,
      file_size INTEGER NOT NULL DEFAULT 0,
      table_count INTEGER NOT NULL DEFAULT 0,
      row_count INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT
    );`,
    `CREATE INDEX IF NOT EXISTS idx_logs_started ON backup_logs(started_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_logs_db ON backup_logs(db_id, started_at DESC);`,
    `CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      is_secret INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );`,
  ];

  for (const sql of statements) {
    await queryD1(sql, [], dbId);
  }

  cachedD1DatabaseId = dbId;
  return dbId;
}

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  r2_endpoint: "",
  r2_bucket_name: "",
  r2_access_key_id: "",
  r2_secret_access_key: "",
  r2_region: "auto",
  worker_name: "mysql-backup-scheduler",
  worker_cron: "*/5 * * * *",
  app_base_url: "",
  webhook_url: "",
  notify_on_success: false,
};

export async function getSystemSettings(): Promise<SystemSettings> {
  const { accountId } = getCloudflareCredentials();
  const defaults: SystemSettings = {
    ...DEFAULT_SYSTEM_SETTINGS,
    r2_endpoint: accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "",
  };

  const { results } = await queryD1<{
    key: string;
    value: string;
    is_secret: number;
  }>("SELECT key, value, is_secret FROM system_settings");

  const map = new Map<string, string>();
  for (const row of results) {
    if (row.is_secret === 1 && row.value) {
      try {
        map.set(row.key, decryptSecret(row.value));
      } catch {
        map.set(row.key, "");
      }
    } else {
      map.set(row.key, row.value);
    }
  }

  return {
    r2_endpoint: map.get("r2_endpoint") || defaults.r2_endpoint,
    r2_bucket_name: map.get("r2_bucket_name") ?? defaults.r2_bucket_name,
    r2_access_key_id: map.get("r2_access_key_id") ?? defaults.r2_access_key_id,
    r2_secret_access_key: map.get("r2_secret_access_key") ?? defaults.r2_secret_access_key,
    r2_region: map.get("r2_region") || defaults.r2_region,
    worker_name: map.get("worker_name") || defaults.worker_name,
    worker_cron: map.get("worker_cron") || defaults.worker_cron,
    app_base_url: map.get("app_base_url") ?? defaults.app_base_url,
    webhook_url: map.get("webhook_url") ?? defaults.webhook_url,
    notify_on_success: map.get("notify_on_success") === "1",
  };
}

export function toPublicSettings(settings: SystemSettings): SystemSettingsPublic {
  const { r2_secret_access_key, ...rest } = settings;
  return {
    ...rest,
    has_r2_secret: Boolean(r2_secret_access_key),
    r2_secret_preview: maskSecret(r2_secret_access_key),
  };
}

export async function saveSystemSettings(
  input: Partial<SystemSettings>
): Promise<SystemSettings> {
  const now = new Date().toISOString();
  const entries: Array<{ key: string; value: string; isSecret: boolean }> = [];

  const stringFields: Array<keyof Omit<SystemSettings, "notify_on_success" | "r2_secret_access_key">> = [
    "r2_endpoint",
    "r2_bucket_name",
    "r2_access_key_id",
    "r2_region",
    "worker_name",
    "worker_cron",
    "app_base_url",
    "webhook_url",
  ];

  for (const field of stringFields) {
    if (input[field] !== undefined) {
      entries.push({
        key: field,
        value: String(input[field]).trim(),
        isSecret: false,
      });
    }
  }

  if (input.notify_on_success !== undefined) {
    entries.push({
      key: "notify_on_success",
      value: input.notify_on_success ? "1" : "0",
      isSecret: false,
    });
  }

  // r2_secret_access_key 仅在用户显式输入非空新值时覆盖加密存储
  if (input.r2_secret_access_key && input.r2_secret_access_key.trim()) {
    entries.push({
      key: "r2_secret_access_key",
      value: encryptSecret(input.r2_secret_access_key.trim()),
      isSecret: true,
    });
  }

  for (const item of entries) {
    await queryD1(
      `INSERT INTO system_settings (key, value, is_secret, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         is_secret = excluded.is_secret,
         updated_at = excluded.updated_at`,
      [item.key, item.value, item.isSecret ? 1 : 0, now]
    );
  }

  return getSystemSettings();
}

/**
 * 生成部署到 Cloudflare Workers 的单心跳并发调度脚本 (ES Module)
 */
export function generateSchedulerWorkerScript(): string {
  return `// Auto-generated by CF-Vercel MySQL Backup Hub
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "mysql-backup-scheduler",
        appBaseUrl: env.APP_BASE_URL || null,
        timestamp: new Date().toISOString(),
      });
    }
    return new Response("MySQL Backup Scheduler Worker is active.", { status: 200 });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(dispatchDueBackups(env));
  },
};

async function dispatchDueBackups(env) {
  const nowIso = new Date().toISOString();
  const staleThreshold = new Date(Date.now() - 12 * 60 * 1000).toISOString();

  // 1. 自动释放超过 12 分钟可能因超时卡住的 running 锁
  await env.DB.prepare(
    "UPDATE basis SET last_status = 'failed', last_error = '任务执行超时自动释放锁', updated_at = ? WHERE last_status = 'running' AND updated_at < ?"
  ).bind(nowIso, staleThreshold).run();

  // 2. 查询已启用且到达下次执行时间的数据库记录
  const { results } = await env.DB.prepare(
    "SELECT id, name FROM basis WHERE enabled = 1 AND last_status != 'running' AND (next_run_at IS NULL OR next_run_at <= ?) LIMIT 25"
  ).bind(nowIso).all();

  if (!results || results.length === 0) {
    return;
  }

  const baseUrl = (env.APP_BASE_URL || "").replace(/\\/+$/, "");
  if (!baseUrl) {
    console.error("APP_BASE_URL is not configured on scheduler worker.");
    return;
  }

  // 3. 按单库并发派发给 Vercel 执行备份（每个数据库在 Vercel 独占独立实例与内存/时长配额）
  const tasks = results.map(async (row) => {
    const lockRes = await env.DB.prepare(
      "UPDATE basis SET last_status = 'running', updated_at = ? WHERE id = ? AND last_status != 'running'"
    ).bind(nowIso, row.id).run();

    if (!lockRes?.meta?.changes) {
      return;
    }

    try {
      const res = await fetch(baseUrl + "/api/backup/run", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.AUTH_BEARER_TOKEN,
          "Content-Type": "application/json",
          "User-Agent": "CF-Backup-Scheduler-Worker/1.0",
        },
        body: JSON.stringify({
          dbId: row.id,
          triggerType: "scheduled",
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error("Backup callback failed for " + row.name + ":", res.status, errText);
      }
    } catch (err) {
      console.error("Network error calling Vercel for " + row.name + ":", err);
      await env.DB.prepare(
        "UPDATE basis SET last_status = 'failed', last_error = ?, updated_at = ? WHERE id = ?"
      ).bind("Worker 回调 Vercel 失败: " + String(err), new Date().toISOString(), row.id).run();
    }
  });

  await Promise.allSettled(tasks);
}
`;
}

/**
 * 通过 Cloudflare REST API 在线创建/更新调度 Worker 并绑定 D1 + Secret + Cron
 */
export async function deploySchedulerWorker(params: {
  workerName: string;
  workerCron: string;
  appBaseUrl: string;
  bearerToken: string;
  d1DatabaseId?: string;
}): Promise<WorkerStatusInfo> {
  const workerName = params.workerName.trim();
  if (!/^[a-z0-9][a-z0-9-_]{1,61}$/i.test(workerName)) {
    throw new Error("Worker 名称仅允许字母、数字、连字符和下划线（长度 2~62）");
  }

  const appBaseUrl = params.appBaseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(appBaseUrl)) {
    throw new Error("请填写完整的 Vercel 项目公网地址（以 https:// 开头），供 Worker 定时回调");
  }

  const dbId = await resolveD1DatabaseId(params.d1DatabaseId);
  const scriptContent = generateSchedulerWorkerScript();

  const metadata = {
    main_module: "worker.mjs",
    compatibility_date: "2025-01-01",
    bindings: [
      {
        type: "d1",
        name: "DB",
        id: dbId,
      },
      {
        type: "plain_text",
        name: "APP_BASE_URL",
        text: appBaseUrl,
      },
      {
        type: "secret_text",
        name: "AUTH_BEARER_TOKEN",
        text: params.bearerToken,
      },
    ],
  };

  const formData = new FormData();
  formData.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" }),
    "metadata.json"
  );
  formData.append(
    "worker.mjs",
    new Blob([scriptContent], { type: "application/javascript+module" }),
    "worker.mjs"
  );

  await cfFetch(`/workers/scripts/${encodeURIComponent(workerName)}`, {
    method: "PUT",
    body: formData,
  });

  const schedules = params.workerCron.trim()
    ? [{ cron: params.workerCron.trim() }]
    : [];

  await cfFetch(`/workers/scripts/${encodeURIComponent(workerName)}/schedules`, {
    method: "PUT",
    body: JSON.stringify(schedules),
  });

  return getWorkerStatus(workerName);
}

export async function updateWorkerSchedules(
  workerName: string,
  crons: string[]
): Promise<WorkerStatusInfo> {
  const payload = crons.filter(Boolean).map((c) => ({ cron: c.trim() }));
  await cfFetch(`/workers/scripts/${encodeURIComponent(workerName)}/schedules`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return getWorkerStatus(workerName);
}

export async function getWorkerStatus(workerName: string): Promise<WorkerStatusInfo> {
  try {
    const res = await cfFetch<{
      schedules?: Array<{ cron: string; created_on?: string; modified_on?: string }>;
    }>(`/workers/scripts/${encodeURIComponent(workerName)}/schedules`, {
      method: "GET",
    });
    return {
      exists: true,
      workerName,
      schedules: res?.schedules || [],
    };
  } catch {
    return {
      exists: false,
      workerName,
      schedules: [],
    };
  }
}
