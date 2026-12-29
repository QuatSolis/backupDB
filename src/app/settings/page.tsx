"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Database,
  HardDrive,
  Loader2,
  PauseCircle,
  PlayCircle,
  PlugZap,
  Rocket,
  Save,
  Shield,
  Wand2,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { D1DatabaseInfo, WorkerStatusInfo } from "@/lib/types";

const WORKER_CRON_PRESETS = [
  { label: "每 1 分钟 (* * * * *)", value: "* * * * *" },
  { label: "每 5 分钟 (*/5 * * * *)", value: "*/5 * * * *" },
  { label: "每 15 分钟 (*/15 * * * *)", value: "*/15 * * * *" },
  { label: "每小时整点 (0 * * * *)", value: "0 * * * *" },
];

export default function SettingsPage() {
  const { apiFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [envStatus, setEnvStatus] = useState<{
    hasBearerToken: boolean;
    hasEncryptionKey: boolean;
    hasCfAccountId: boolean;
    hasCfApiToken: boolean;
    cfAccountIdPreview: string;
    envD1DatabaseId: string;
    defaultD1DatabaseName: string;
    isVercel: boolean;
  } | null>(null);

  // D1 状态
  const [d1List, setD1List] = useState<D1DatabaseInfo[]>([]);
  const [activeD1Id, setActiveD1Id] = useState<string>("");
  const [selectedExistingD1, setSelectedExistingD1] = useState<string>("");
  const [newD1Name, setNewD1Name] = useState<string>("backup-hub-d1");
  const [schemaReady, setSchemaReady] = useState<boolean>(false);
  const [d1Busy, setD1Busy] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);

  // R2 配置
  const [r2Endpoint, setR2Endpoint] = useState("");
  const [r2BucketName, setR2BucketName] = useState("");
  const [r2AccessKeyId, setR2AccessKeyId] = useState("");
  const [r2SecretAccessKey, setR2SecretAccessKey] = useState("");
  const [r2SecretPreview, setR2SecretPreview] = useState("");
  const [hasR2Secret, setHasR2Secret] = useState(false);
  const [r2Testing, setR2Testing] = useState(false);
  const [r2Saving, setR2Saving] = useState(false);

  // Worker 调度配置
  const [workerName, setWorkerName] = useState("mysql-backup-scheduler");
  const [workerCron, setWorkerCron] = useState("*/5 * * * *");
  const [appBaseUrl, setAppBaseUrl] = useState("");
  const [workerStatus, setWorkerStatus] = useState<WorkerStatusInfo | null>(null);
  const [workerBusy, setWorkerBusy] = useState(false);

  // 告警通知
  const [webhookUrl, setWebhookUrl] = useState("");
  const [notifyOnSuccess, setNotifyOnSuccess] = useState(false);
  const [notifySaving, setNotifySaving] = useState(false);

  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/settings");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "加载系统设置失败");
      }

      setEnvStatus(data.envStatus);
      setNewD1Name(data.envStatus?.defaultD1DatabaseName || "backup-hub-d1");

      const dbs: D1DatabaseInfo[] = data.d1?.databases || [];
      setD1List(dbs);
      setActiveD1Id(data.d1?.activeD1Id || "");
      setSelectedExistingD1(data.d1?.activeD1Id || dbs[0]?.uuid || "");
      setSchemaReady(Boolean(data.d1?.schemaReady));

      if (data.cfError) {
        setToast({ type: "error", text: data.cfError });
      }

      if (data.settings) {
        const s = data.settings;
        setR2Endpoint(s.r2_endpoint || "");
        setR2BucketName(s.r2_bucket_name || "");
        setR2AccessKeyId(s.r2_access_key_id || "");
        setR2SecretAccessKey("");
        setHasR2Secret(Boolean(s.has_r2_secret));
        setR2SecretPreview(s.r2_secret_preview || "");

        setWorkerName(s.worker_name || "mysql-backup-scheduler");
        setWorkerCron(s.worker_cron || "*/5 * * * *");
        setAppBaseUrl(
          s.app_base_url ||
            (typeof window !== "undefined" ? window.location.origin : "")
        );

        setWebhookUrl(s.webhook_url || "");
        setNotifyOnSuccess(Boolean(s.notify_on_success));
      } else if (typeof window !== "undefined") {
        setAppBaseUrl(window.location.origin);
      }

      setWorkerStatus(data.workerStatus || null);
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleCreateAndInitD1 = async () => {
    setD1Busy(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings/d1", {
        method: "POST",
        body: JSON.stringify({
          action: "create_and_init",
          name: newD1Name,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "创建并初始化 D1 失败");
      setToast({ type: "success", text: data.message });
      await loadSettings();
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setD1Busy(false);
    }
  };

  const handleInitExistingD1 = async () => {
    if (!selectedExistingD1) return;
    setD1Busy(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings/d1", {
        method: "POST",
        body: JSON.stringify({
          action: "init_existing",
          databaseId: selectedExistingD1,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "初始化 D1 表结构失败");
      setToast({ type: "success", text: data.message });
      await loadSettings();
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setD1Busy(false);
    }
  };

  const handleSaveR2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setR2Saving(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          r2_endpoint: r2Endpoint,
          r2_bucket_name: r2BucketName,
          r2_access_key_id: r2AccessKeyId,
          r2_secret_access_key: r2SecretAccessKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "保存 R2 配置失败");
      setR2SecretAccessKey("");
      setHasR2Secret(Boolean(data.settings?.has_r2_secret));
      setR2SecretPreview(data.settings?.r2_secret_preview || "");
      setToast({ type: "success", text: "Cloudflare R2 配置已加密保存至 D1" });
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setR2Saving(false);
    }
  };

  const handleTestR2 = async () => {
    setR2Testing(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings/r2-test", {
        method: "POST",
        body: JSON.stringify({
          r2_endpoint: r2Endpoint,
          r2_bucket_name: r2BucketName,
          r2_access_key_id: r2AccessKeyId,
          r2_secret_access_key: r2SecretAccessKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "R2 连通性测试失败");
      setToast({ type: "success", text: data.message });
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setR2Testing(false);
    }
  };

  const handleWorkerAction = async (action: "deploy" | "pause" | "resume") => {
    setWorkerBusy(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings/worker", {
        method: "POST",
        body: JSON.stringify({
          action,
          worker_name: workerName,
          worker_cron: workerCron,
          app_base_url: appBaseUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "操作 Worker 失败");
      setWorkerStatus(data.workerStatus);
      setToast({ type: "success", text: data.message });
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifySaving(true);
    setToast(null);
    try {
      const res = await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          webhook_url: webhookUrl,
          notify_on_success: notifyOnSuccess,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "保存通知配置失败");
      setToast({ type: "success", text: "告警通知配置已保存" });
    } catch (err) {
      setToast({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setNotifySaving(false);
    }
  };

  const copyD1Uuid = async () => {
    if (!activeD1Id) return;
    await navigator.clipboard.writeText(activeD1Id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center text-slate-500 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
        <span>正在读取 Cloudflare 与系统配置...</span>
      </div>
    );
  }

  const activeWorkerCrons = workerStatus?.schedules?.map((s) => s.cron) || [];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-lg font-bold text-slate-900">系统配置中心 (Settings)</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          根引导密钥存放于 Vercel 机密环境变量；其余 D1 表结构、R2 密钥、Worker 心跳任务均在此处可视化管控
        </p>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            toast.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600"
          >
            关闭
          </button>
        </div>
      )}

      {/* 1. 根引导环境变量只读诊断卡片 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              1. 根引导机密环境变量（Vercel Environment Variables / .env.local）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              由于 Vercel Serverless 无持久化本地磁盘，这 4 项底层引导密钥配置在平台环境变量中，实现“主密钥与 D1 数据库密文物理隔离”
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {[
            {
              key: "AUTH_BEARER_TOKEN",
              ok: envStatus?.hasBearerToken,
              desc: "前端控制台与 Worker 回调统一鉴权",
            },
            {
              key: "ENCRYPTION_KEY",
              ok: envStatus?.hasEncryptionKey,
              desc: "AES-256-GCM 加密远端库密码与 R2 密钥",
            },
            {
              key: "CF_ACCOUNT_ID",
              ok: envStatus?.hasCfAccountId,
              desc: envStatus?.cfAccountIdPreview
                ? `已绑定 (${envStatus.cfAccountIdPreview})`
                : "Cloudflare 账号 ID",
            },
            {
              key: "CF_API_TOKEN",
              ok: envStatus?.hasCfApiToken,
              desc: "需包含 D1:Edit 与 Workers Scripts:Edit 权限",
            },
          ].map((item) => (
            <div
              key={item.key}
              className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 flex items-center justify-between gap-2"
            >
              <div>
                <div className="font-mono font-semibold text-slate-800">{item.key}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
              </div>
              {item.ok ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  已就绪
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] shrink-0">
                  <XCircle className="w-3 h-3" />
                  未配置
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 2. Cloudflare D1 基表创建与初始化 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                2. Cloudflare D1 基表绑定与一键建表
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                自动存储远端 MySQL 配置表 (<code className="text-slate-700">basis</code>)、备份记录表 (
                <code className="text-slate-700">backup_logs</code>) 与系统设置表 (
                <code className="text-slate-700">system_settings</code>)
              </p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${
              schemaReady
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-amber-50 text-amber-700 border border-amber-200"
            }`}
          >
            {schemaReady ? "基表已就绪" : "待初始化"}
          </span>
        </div>

        {activeD1Id && (
          <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-700">
              当前激活 D1 UUID:{" "}
              <code className="font-mono font-semibold text-indigo-700">{activeD1Id}</code>
              {!envStatus?.envD1DatabaseId && (
                <span className="ml-2 text-[11px] text-slate-500">
                  (已按库名自动定位，也可复制到环境变量 CF_D1_DATABASE_ID 固定绑定)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={copyD1Uuid}
              className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[11px] inline-flex items-center gap-1 hover:bg-indigo-50"
            >
              {copiedId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedId ? "已复制 UUID" : "复制 UUID"}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-slate-800">
              方式 A：一键自动创建 D1 数据库并建表（推荐新项目）
            </div>
            <input
              value={newD1Name}
              onChange={(e) => setNewD1Name(e.target.value)}
              placeholder="backup-hub-d1"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={d1Busy || !envStatus?.hasCfApiToken}
              onClick={handleCreateAndInitD1}
              className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              {d1Busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              一键创建并初始化基表
            </button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-slate-800">
              方式 B：选择账号下已有的 D1 数据库初始化表结构
            </div>
            <select
              value={selectedExistingD1}
              onChange={(e) => setSelectedExistingD1(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:border-indigo-500"
            >
              {d1List.length === 0 ? (
                <option value="">账号下暂无已有 D1 数据库</option>
              ) : (
                d1List.map((db) => (
                  <option key={db.uuid} value={db.uuid}>
                    {db.name} ({db.uuid.slice(0, 8)}...)
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={d1Busy || !selectedExistingD1}
              onClick={handleInitExistingD1}
              className="w-full py-2 px-3 rounded-xl border border-slate-300 hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              {d1Busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              在所选 D1 库上初始化表结构
            </button>
          </div>
        </div>
      </section>

      {/* 3. Cloudflare R2 存储桶配置 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-50 flex items-center justify-center text-sky-600 shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              3. Cloudflare R2 备份存储配置（加密存储于 D1）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              在 Cloudflare R2 控制台右侧点击「Manage R2 API Tokens」创建具有对象读写权限的 S3 API 密钥填入下方
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveR2} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                R2 S3 Endpoint *
              </label>
              <input
                required
                value={r2Endpoint}
                onChange={(e) => setR2Endpoint(e.target.value)}
                placeholder="https://<account_id>.r2.cloudflarestorage.com"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                R2 Bucket 存储桶名称 *
              </label>
              <input
                required
                value={r2BucketName}
                onChange={(e) => setR2BucketName(e.target.value)}
                placeholder="mysql-backups"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                R2 Access Key ID *
              </label>
              <input
                required
                value={r2AccessKeyId}
                onChange={(e) => setR2AccessKeyId(e.target.value)}
                placeholder="32 位 Access Key ID"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                R2 Secret Access Key {hasR2Secret ? `(已加密保存: ${r2SecretPreview})` : "*"}
              </label>
              <input
                required={!hasR2Secret}
                type="password"
                value={r2SecretAccessKey}
                onChange={(e) => setR2SecretAccessKey(e.target.value)}
                placeholder={hasR2Secret ? "不修改请留空" : "输入 Secret Access Key"}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={!schemaReady || r2Testing}
              onClick={handleTestR2}
              className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 disabled:opacity-45 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
            >
              {r2Testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5 text-amber-500" />
              )}
              测试 R2 存储桶连通性
            </button>

            <button
              type="submit"
              disabled={!schemaReady || r2Saving}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              {r2Saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              保存 R2 配置
            </button>
          </div>
        </form>
      </section>

      {/* 4. Cloudflare Worker 定时调度器在线部署与管控 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center text-orange-600 shrink-0">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                4. Cloudflare Worker 心跳调度器（API 一键云端部署，免本地 Wrangler）
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                只占用账号 1 条免费 Cron 名额，支持无限数量的远端 MySQL 独立排期并发分发给 Vercel 备份
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {workerStatus?.exists ? (
              activeWorkerCrons.length > 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-medium">
                  <Cloud className="w-3.5 h-3.5" />
                  云端运行中 ({activeWorkerCrons.join(", ")})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-medium">
                  已部署 (定时已暂停)
                </span>
              )
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[11px]">
                云端尚未部署
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Worker 脚本名称
            </label>
            <input
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              placeholder="mysql-backup-scheduler"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              心跳检查频率 (Cron)
            </label>
            <input
              value={workerCron}
              onChange={(e) => setWorkerCron(e.target.value)}
              placeholder="*/5 * * * *"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Vercel 回调公网地址 (APP_BASE_URL)
            </label>
            <input
              value={appBaseUrl}
              onChange={(e) => setAppBaseUrl(e.target.value)}
              placeholder="https://your-project.vercel.app"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500 mr-1">快捷心跳预设:</span>
          {WORKER_CRON_PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setWorkerCron(p.value)}
              className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                workerCron === p.value
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            {workerStatus?.exists && activeWorkerCrons.length > 0 && (
              <button
                type="button"
                disabled={workerBusy}
                onClick={() => handleWorkerAction("pause")}
                className="px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                暂停云端定时
              </button>
            )}
            {workerStatus?.exists && activeWorkerCrons.length === 0 && (
              <button
                type="button"
                disabled={workerBusy}
                onClick={() => handleWorkerAction("resume")}
                className="px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                恢复云端定时
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!schemaReady || workerBusy}
            onClick={() => handleWorkerAction("deploy")}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5"
          >
            {workerBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Rocket className="w-3.5 h-3.5" />
            )}
            {workerStatus?.exists ? "更新并同步云端 Worker" : "一键创建并部署云端 Worker"}
          </button>
        </div>
      </section>

      {/* 5. Webhook 告警通知配置 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-violet-50 flex items-center justify-center text-violet-600 shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">5. 备份结果 Webhook 通知（可选）</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              支持飞书、企业微信、钉钉、Slack 机器人或任意自定义 JSON Webhook 地址
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveWebhook} className="space-y-3">
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:border-indigo-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={notifyOnSuccess}
                onChange={(e) => setNotifyOnSuccess(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 border-slate-300"
              />
              备份成功时也发送通知（默认仅在备份失败时告警）
            </label>

            <button
              type="submit"
              disabled={!schemaReady || notifySaving}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              {notifySaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              保存通知设置
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
