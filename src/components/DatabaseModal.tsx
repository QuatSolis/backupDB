"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Loader2, PlugZap, X } from "lucide-react";
import { useAuth } from "./AuthProvider";
import type { BasisDatabasePublic, SslMode } from "@/lib/types";

const CRON_PRESETS = [
  { label: "每天 02:00", value: "0 2 * * *" },
  { label: "每天 04:00", value: "0 4 * * *" },
  { label: "每 12 小时", value: "0 */12 * * *" },
  { label: "每 6 小时", value: "0 */6 * * *" },
  { label: "每周日 03:00", value: "0 3 * * 0" },
];

const TIMEZONES = [
  { value: "Asia/Shanghai", label: "Asia/Shanghai (UTC+8 北京时间)" },
  { value: "UTC", label: "UTC (协调世界时)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (UTC+9 东京)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (UTC+8 新加坡)" },
  { value: "America/New_York", label: "America/New_York (美东)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (美西)" },
  { value: "Europe/London", label: "Europe/London (伦敦)" },
];

interface DatabaseModalProps {
  open: boolean;
  editing: BasisDatabasePublic | null;
  onClose: () => void;
  onSaved: () => void;
}

export function DatabaseModal({ open, editing, onClose, onSaved }: DatabaseModalProps) {
  const { apiFetch } = useAuth();

  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("3306");
  const [databaseName, setDatabaseName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [sslMode, setSslMode] = useState<SslMode>("preferred");
  const [tablesFilter, setTablesFilter] = useState("");
  const [cronExpr, setCronExpr] = useState("0 2 * * *");
  const [timezone, setTimezone] = useState("Asia/Shanghai");
  const [retentionDays, setRetentionDays] = useState("30");
  const [r2Prefix, setR2Prefix] = useState("");
  const [enabled, setEnabled] = useState(true);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    if (editing) {
      setName(editing.name);
      setHost(editing.host);
      setPort(String(editing.port));
      setDatabaseName(editing.database_name);
      setUsername(editing.username);
      setPassword("");
      setSslMode(editing.ssl_mode || "preferred");
      setTablesFilter(editing.tables_filter || "");
      setCronExpr(editing.cron_expr || "0 2 * * *");
      setTimezone(editing.timezone || "Asia/Shanghai");
      setRetentionDays(String(editing.retention_days ?? 30));
      setR2Prefix(editing.r2_prefix || "");
      setEnabled(editing.enabled === 1);
    } else {
      setName("");
      setHost("");
      setPort("3306");
      setDatabaseName("");
      setUsername("");
      setPassword("");
      setSslMode("preferred");
      setTablesFilter("");
      setCronExpr("0 2 * * *");
      setTimezone("Asia/Shanghai");
      setRetentionDays("30");
      setR2Prefix("");
      setEnabled(true);
    }
  }, [open, editing]);

  if (!open) return null;

  const handleTestConnection = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/databases/test", {
        method: "POST",
        body: JSON.stringify({
          dbId: editing?.id,
          host,
          port: Number(port),
          database_name: databaseName,
          username,
          password,
          ssl_mode: sslMode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "连接测试失败");
      }
      setFeedback({ type: "success", text: data.message });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name,
        host,
        port: Number(port),
        database_name: databaseName,
        username,
        password,
        ssl_mode: sslMode,
        tables_filter: tablesFilter,
        cron_expr: cronExpr,
        timezone,
        retention_days: Number(retentionDays),
        r2_prefix: r2Prefix,
        enabled,
      };

      const url = editing ? `/api/databases/${editing.id}` : "/api/databases";
      const method = editing ? "PUT" : "POST";

      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "保存数据库配置失败");
      }

      onSaved();
      onClose();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl my-8 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {editing ? "编辑远端 MySQL 数据源" : "新增远端 MySQL / MariaDB 数据源"}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              连接密码将通过 AES-256-GCM 加密后写入 Cloudflare D1 basis 基表（建议使用 SELECT 只读数据库账号）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                备注名称 *
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：生产订单主库"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                主机地址 (Host) *
              </label>
              <input
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="db.example.com 或公网 IP"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                端口 (Port) *
              </label>
              <input
                required
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="3306"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                数据库名 (Database) *
              </label>
              <input
                required
                value={databaseName}
                onChange={(e) => setDatabaseName(e.target.value)}
                placeholder="app_prod"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                用户名 (只读账号最佳) *
              </label>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="backup_reader"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                密码 {editing ? "(留空则保持原密码)" : "*"}
              </label>
              <input
                required={!editing}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing ? "•••••••• (不修改请留空)" : "输入数据库密码"}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                SSL / TLS 模式
              </label>
              <select
                value={sslMode}
                onChange={(e) => setSslMode(e.target.value as SslMode)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-indigo-500"
              >
                <option value="preferred">优先 SSL（不支持时自动回退普通连接）</option>
                <option value="required">强制要求 SSL / TLS（云数据库推荐）</option>
                <option value="disabled">禁用 SSL</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                仅导出指定表（可选，逗号分隔，留空导出全库）
              </label>
              <input
                value={tablesFilter}
                onChange={(e) => setTablesFilter(e.target.value)}
                placeholder="留空导出全量表，或填 users,orders"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">定时排期与保留策略</span>
              <div className="flex flex-wrap gap-1.5">
                {CRON_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setCronExpr(preset.value)}
                    className={`px-2 py-0.5 rounded-md text-[11px] border transition ${
                      cronExpr === preset.value
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-600 border-slate-200 hover:border-indigo-300"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cron 表达式 (5 段) *
                </label>
                <input
                  required
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  placeholder="0 2 * * *"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  排期时区
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-indigo-500"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  R2 自动保留天数 (0=永久)
                </label>
                <input
                  type="number"
                  min={0}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  自定义 R2 目录前缀（可选）
                </label>
                <input
                  value={r2Prefix}
                  onChange={(e) => setR2Prefix(e.target.value)}
                  placeholder="默认自动按 backups/<名称>/ 归档"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 border-slate-300"
                  />
                  启用定时自动备份
                </label>
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                feedback.type === "success"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border border-rose-200 text-rose-700"
              }`}
            >
              {feedback.type === "success" && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{feedback.text}</span>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing || saving}
              className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5 text-amber-500" />
              )}
              {testing ? "正在连接..." : "测试 MySQL 连通性"}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editing ? "保存修改" : "添加至 D1 基表"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
