"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Database,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Copy,
  Check,
} from "lucide-react";

const STORAGE_KEY = "cf_backup_hub_bearer_token";

interface AuthContextValue {
  token: string;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

function randomHex(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [token, setToken] = useState<string>("");
  const [inputToken, setInputToken] = useState<string>("");
  const [rememberDevice, setRememberDevice] = useState<boolean>(true);
  const [checking, setChecking] = useState<boolean>(true);
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [envTokenMissing, setEnvTokenMissing] = useState<boolean>(false);
  const [sampleSecrets, setSampleSecrets] = useState<{ bearer: string; enc: string } | null>(null);
  const [copiedSample, setCopiedSample] = useState<boolean>(false);

  const verifyWithServer = useCallback(async (candidate: string, persist: boolean) => {
    setChecking(true);
    setErrorMsg("");
    setEnvTokenMissing(false);

    try {
      const res = await fetch("/api/auth/verify", {
        headers: {
          Authorization: `Bearer ${candidate}`,
        },
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.ok) {
        setToken(candidate);
        setUnlocked(true);
        if (persist) {
          localStorage.setItem(STORAGE_KEY, candidate);
        } else {
          sessionStorage.setItem(STORAGE_KEY, candidate);
        }
        return true;
      }

      if (data.code === "ENV_TOKEN_MISSING") {
        setEnvTokenMissing(true);
        setErrorMsg(data.error || "服务端尚未配置环境变量 AUTH_BEARER_TOKEN");
      } else {
        setErrorMsg(data.error || "Bearer Token 校验未通过，请核对 Vercel 环境变量 AUTH_BEARER_TOKEN");
      }
      setUnlocked(false);
      return false;
    } catch (err) {
      setErrorMsg(`无法连接后端服务: ${err instanceof Error ? err.message : String(err)}`);
      setUnlocked(false);
      return false;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const saved =
      localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY) || "";
    if (saved) {
      setInputToken(saved);
      verifyWithServer(saved, Boolean(localStorage.getItem(STORAGE_KEY)));
    } else {
      // 先探测服务端是否已配置 AUTH_BEARER_TOKEN
      fetch("/api/auth/verify")
        .then((r) => r.json())
        .then((data) => {
          if (data?.code === "ENV_TOKEN_MISSING") {
            setEnvTokenMissing(true);
            setErrorMsg(data.error);
          }
        })
        .catch(() => {})
        .finally(() => setChecking(false));
    }
  }, [verifyWithServer]);

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    setToken("");
    setInputToken("");
    setUnlocked(false);
  }, []);

  const apiFetch = useCallback(
    async (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      if (!headers.has("Content-Type") && init?.body && !(init.body instanceof FormData)) {
        headers.set("Content-Type", "application/json");
      }
      const res = await fetch(input, {
        ...init,
        headers,
      });
      if (res.status === 401) {
        logout();
      }
      return res;
    },
    [token, logout]
  );

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputToken.trim()) {
      setErrorMsg("请输入 AUTH_BEARER_TOKEN");
      return;
    }
    await verifyWithServer(inputToken.trim(), rememberDevice);
  };

  const generateSampleEnv = () => {
    setSampleSecrets({
      bearer: randomHex(32),
      enc: randomHex(32),
    });
    setCopiedSample(false);
  };

  const copyEnvSnippet = async () => {
    if (!sampleSecrets) return;
    const snippet = `AUTH_BEARER_TOKEN=${sampleSecrets.bearer}\nENCRYPTION_KEY=${sampleSecrets.enc}\nCF_ACCOUNT_ID=\nCF_API_TOKEN=\nCF_D1_DATABASE_NAME=backup-hub-d1\n`;
    await navigator.clipboard.writeText(snippet);
    setCopiedSample(true);
    setTimeout(() => setCopiedSample(false), 2500);
  };

  if (checking && !unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200">
        <div className="flex items-center gap-3 text-sm">
          <RefreshCw className="w-5 h-5 animate-spin text-indigo-400" />
          <span>正在验证访问凭据...</span>
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-12">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-8 text-slate-100">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">MySQL 云端备份中心</h1>
              <p className="text-xs text-slate-400">Vercel + Cloudflare D1 / Workers / R2</p>
            </div>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                访问密钥 (Bearer Token)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={inputToken}
                  onChange={(e) => setInputToken(e.target.value)}
                  placeholder="输入环境变量 AUTH_BEARER_TOKEN"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-500 focus:ring-0"
              />
              在此浏览器记住 Bearer Token
            </label>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 leading-relaxed">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={checking}
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-2 transition"
            >
              <Lock className="w-4 h-4" />
              {checking ? "验证中..." : "验证并进入控制台"}
            </button>
          </form>

          {envTokenMissing && (
            <div className="mt-6 pt-5 border-t border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-amber-300">
                  首次初始化：快速生成机密环境变量
                </span>
                <button
                  type="button"
                  onClick={generateSampleEnv}
                  className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  生成随机密钥
                </button>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                本地开发请在项目根目录新建 <code className="text-slate-200">.env.local</code>{" "}
                （Vercel 部署请在后台 Environment Variables 填写），配置后重启服务即可解锁：
              </p>
              {sampleSecrets && (
                <div className="relative bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-300 overflow-x-auto">
                  <button
                    type="button"
                    onClick={copyEnvSnippet}
                    className="absolute right-2.5 top-2.5 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 text-[11px]"
                  >
                    {copiedSample ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedSample ? "已复制" : "复制"}
                  </button>
                  <div>AUTH_BEARER_TOKEN={sampleSecrets.bearer}</div>
                  <div>ENCRYPTION_KEY={sampleSecrets.enc}</div>
                  <div>CF_ACCOUNT_ID=你的Cloudflare账号ID</div>
                  <div>CF_API_TOKEN=你的Cloudflare_API_Token</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ token, apiFetch, logout }}>
      <div className="min-h-screen flex flex-col">
        <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
            <div className="flex items-center gap-6">
              <Link href="/" className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold tracking-tight">MySQL Backup Hub</div>
                  <div className="text-[11px] text-slate-400 hidden sm:block">
                    D1 基表 · Workers 调度 · Vercel 流式导出 · R2 归档
                  </div>
                </div>
              </Link>

              <nav className="flex items-center gap-1 ml-2">
                <Link
                  href="/"
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                    pathname === "/"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  数据源与备份
                </Link>
                <Link
                  href="/settings"
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                    pathname?.startsWith("/settings")
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                  系统配置 (Settings)
                </Link>
              </nav>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                Bearer 已认证
              </span>
              <button
                type="button"
                onClick={logout}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1.5 transition"
                title="清除本地 Bearer Token 并锁定"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">锁定</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
          {children}
        </main>
      </div>
    </AuthContext.Provider>
  );
}
