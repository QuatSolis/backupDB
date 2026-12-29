"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Edit3,
  HardDrive,
  Loader2,
  Play,
  Plus,
  Power,
  RefreshCw,
  Settings,
  Trash2,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { DatabaseModal } from "@/components/DatabaseModal";
import type { BackupLogRow, BasisDatabasePublic } from "@/lib/types";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function DashboardPage() {
  const { apiFetch } = useAuth();

  const [databases, setDatabases] = useState<BasisDatabasePublic[]>([]);
  const [logs, setLogs] = useState<BackupLogRow[]>([]);
  const [filterDbId, setFilterDbId] = useState<string>("");
  const [schemaReady, setSchemaReady] = useState<boolean>(true);
  const [r2Configured, setR2Configured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingDb, setEditingDb] = useState<BasisDatabasePublic | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const settingsRes = await apiFetch("/api/settings");
      const settingsData = await settingsRes.json();

      const isReady = Boolean(settingsData?.d1?.schemaReady);
      setSchemaReady(isReady);
      setR2Configured(
        Boolean(
          settingsData?.settings?.r2_bucket_name &&
            settingsData?.settings?.r2_access_key_id &&
            settingsData?.settings?.has_r2_secret
        )
      );

      if (!isReady) {
        setDatabases([]);
        setLogs([]);
        return;
      }

      const [dbRes, logRes] = await Promise.all([
        apiFetch("/api/databases"),
        apiFetch(`/api/logs?limit=50${filterDbId ? `&dbId=${filterDbId}` : ""}`),
      ]);

      const dbData = await dbRes.json();
      const logData = await logRes.json();

      if (dbData.ok) setDatabases(dbData.databases || []);
      if (logData.ok) setLogs(logData.logs || []);
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [apiFetch, filterDbId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleTriggerBackup = async (db: BasisDatabasePublic) => {
    setRunningIds((prev) => ({ ...prev, [db.id]: true }));
    setBannerMsg(null);
    try {
      const res = await apiFetch("/api/backup/run", {
        method: "POST",
        body: JSON.stringify({ dbId: db.id, triggerType: "manual" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "备份执行失败");
      }
      const r = data.result;
      setBannerMsg({
        type: "success",
        text: `「${db.name}」备份完成！共导出 ${r.tableCount} 张表 (${r.rowCount} 行)，压缩后 ${formatBytes(
          r.fileSize
        )}，耗时 ${(r.durationMs / 1000).toFixed(1)}s`,
      });
      await loadDashboard();
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: `「${db.name}」备份失败: ${err instanceof Error ? err.message : String(err)}`,
      });
      await loadDashboard();
    } finally {
      setRunningIds((prev) => ({ ...prev, [db.id]: false }));
    }
  };

  const handleToggleEnabled = async (db: BasisDatabasePublic) => {
    try {
      const res = await apiFetch(`/api/databases/${db.id}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: db.enabled !== 1 }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "状态切换失败");
      await loadDashboard();
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDeleteDb = async (db: BasisDatabasePublic) => {
    if (!window.confirm(`确定要从 D1 基表中移除数据源「${db.name}」吗？（已上传 R2 的历史备份文件不会被删除）`)) {
      return;
    }
    try {
      const res = await apiFetch(`/api/databases/${db.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "删除失败");
      await loadDashboard();
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDownloadLog = async (log: BackupLogRow) => {
    setDownloadingId(log.id);
    try {
      const res = await apiFetch("/api/logs", {
        method: "POST",
        body: JSON.stringify({ logId: log.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "获取下载链接失败");
      window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteLog = async (log: BackupLogRow) => {
    if (!window.confirm("确定要删除该条备份记录并同步删除 Cloudflare R2 中的 .sql.gz 文件吗？")) {
      return;
    }
    try {
      const res = await apiFetch(`/api/logs?logId=${encodeURIComponent(log.id)}&deleteFile=1`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "删除失败");
      await loadDashboard();
    } catch (err) {
      setBannerMsg({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const totalBytes = logs
    .filter((l) => l.status === "success")
    .reduce((acc, item) => acc + (item.file_size || 0), 0);

  return (
    <div className="space-y-6">
      {/* 初始化引导提示 */}
      {(!schemaReady || !r2Configured) && !loading && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-900">
                {!schemaReady ? "尚未初始化 Cloudflare D1 基表" : "尚未完成 Cloudflare R2 存储桶配置"}
              </h3>
              <p className="text-xs text-amber-700 mt-0.5">
                请先前往 Settings 页面一键初始化 D1 基表、填写 R2 存储凭据并部署云端定时调度 Worker。
              </p>
            </div>
          </div>
          <Link
            href="/settings"
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
          >
            <Settings className="w-3.5 h-3.5" />
            前往 Settings 完成配置
          </Link>
        </div>
      )}

      {/* 全局操作通知条 */}
      {bannerMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            bannerMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-slate-400 hover:text-slate-600"
          >
            关闭
          </button>
        </div>
      )}

      {/* 顶部统计概览 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>MySQL 数据源 (basis)</span>
            <Database className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">{databases.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            已启用定时: {databases.filter((d) => d.enabled === 1).length} 个
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>近期成功备份</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">
            {logs.filter((l) => l.status === "success").length}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            异常记录: {logs.filter((l) => l.status === "failed").length} 条
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>近期归档占用 (Gzip)</span>
            <HardDrive className="w-4 h-4 text-sky-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">{formatBytes(totalBytes)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">存储于 Cloudflare R2</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>快速操作</span>
            <CalendarClock className="w-4 h-4 text-violet-500" />
          </div>
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              disabled={!schemaReady}
              onClick={() => {
                setEditingDb(null);
                setModalOpen(true);
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              添加数据库
            </button>
            <button
              type="button"
              onClick={loadDashboard}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
              title="刷新数据"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 远端数据库列表 (basis 表) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">远端 MySQL 数据源列表 (D1 basis 基表)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cloudflare Worker 定时扫描到期数据源，并发分发至 Vercel 实例执行流式 SQL 导出与 Gzip 上传
            </p>
          </div>
        </div>

        {databases.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs space-y-3">
            <Database className="w-8 h-8 mx-auto text-slate-300" />
            <p>
              {schemaReady
                ? "当前尚未添加任何远端 MySQL 数据库，点击右上角「添加数据库」开始配置"
                : "请先在 Settings 页面完成 Cloudflare D1 基表初始化"}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {databases.map((db) => {
              const isRunning = Boolean(runningIds[db.id]) || db.last_status === "running";
              return (
                <div
                  key={db.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{db.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          db.enabled === 1
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-slate-100 text-slate-500 border border-slate-200"
                        }`}
                      >
                        {db.enabled === 1 ? "定时已启用" : "已暂停"}
                      </span>

                      {db.last_status === "success" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[11px]">
                          <CheckCircle2 className="w-3 h-3" />
                          上次成功
                        </span>
                      )}
                      {db.last_status === "failed" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px]">
                          <XCircle className="w-3 h-3" />
                          上次失败
                        </span>
                      )}
                      {isRunning && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px]">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          备份进行中
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-600 font-mono">
                      {db.username}@{db.host}:{db.port}/{db.database_name}
                      <span className="ml-2 text-slate-400 font-sans">
                        (SSL: {db.ssl_mode} · 保留 {db.retention_days === 0 ? "永久" : `${db.retention_days} 天`})
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Cron: <code className="font-mono text-slate-700">{db.cron_expr}</code> ({db.timezone})
                      </span>
                      <span>下次执行: {db.enabled === 1 ? formatDateTime(db.next_run_at) : "已暂停"}</span>
                      <span>上次执行: {formatDateTime(db.last_run_at)}</span>
                    </div>

                    {db.last_error && db.last_status === "failed" && (
                      <div className="text-[11px] text-rose-600 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5 mt-1">
                        错误详情: {db.last_error}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isRunning || !r2Configured}
                      onClick={() => handleTriggerBackup(db)}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5 transition"
                    >
                      {isRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      {isRunning ? "备份中..." : "立即备份"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(db)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs text-slate-700 inline-flex items-center gap-1"
                      title={db.enabled === 1 ? "暂停定时任务" : "启用定时任务"}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {db.enabled === 1 ? "暂停" : "启用"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingDb(db);
                        setModalOpen(true);
                      }}
                      className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600"
                      title="编辑数据源"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteDb(db)}
                      className="p-2 rounded-xl border border-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-slate-500"
                      title="移除数据源"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 历史备份文件与执行日志 */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">R2 备份归档与执行日志</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              点击下载将自动签发 5 分钟有效的 Cloudflare R2 预签名直链 (.sql.gz)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={filterDbId}
              onChange={(e) => setFilterDbId(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="">全部数据源</option>
              {databases.map((db) => (
                <option key={db.id} value={db.id}>
                  {db.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="py-10 text-center text-slate-400 text-xs space-y-2">
            <Archive className="w-7 h-7 mx-auto text-slate-300" />
            <p>暂无备份执行记录</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">数据库</th>
                  <th className="py-2.5 px-4">状态 / 方式</th>
                  <th className="py-2.5 px-4">R2 存储路径</th>
                  <th className="py-2.5 px-4">表数 / 行数</th>
                  <th className="py-2.5 px-4">压缩大小</th>
                  <th className="py-2.5 px-4">耗时 / 时间</th>
                  <th className="py-2.5 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-medium text-slate-900">{log.db_name}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            log.status === "success"
                              ? "bg-emerald-50 text-emerald-700"
                              : log.status === "failed"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {log.status === "success"
                            ? "成功"
                            : log.status === "failed"
                            ? "失败"
                            : "进行中"}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {log.trigger_type === "scheduled" ? "定时" : "手动"}
                        </span>
                      </div>
                      {log.error_message && (
                        <div className="text-[11px] text-rose-600 mt-1 max-w-xs truncate" title={log.error_message}>
                          {log.error_message}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 max-w-xs truncate" title={log.r2_key || ""}>
                      {log.r2_key || "—"}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {log.table_count} 表 / {log.row_count.toLocaleString()} 行
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-700">
                      {formatBytes(log.file_size)}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      <div>{(log.duration_ms / 1000).toFixed(1)}s</div>
                      <div>{formatDateTime(log.started_at)}</div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {log.status === "success" && log.r2_key && (
                          <button
                            type="button"
                            disabled={downloadingId === log.id}
                            onClick={() => handleDownloadLog(log)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            {downloadingId === log.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            下载
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="删除记录与 R2 文件"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DatabaseModal
        open={modalOpen}
        editing={editingDb}
        onClose={() => setModalOpen(false)}
        onSaved={loadDashboard}
      />
    </div>
  );
}
