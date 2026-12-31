<div align="center">

# 🗄️ MySQL Backup Hub

**Serverless Multi-Source MySQL / MariaDB Scheduled Backup Center**  
**基于 Vercel + Cloudflare (D1 · Workers · R2) 的零成本多源 MySQL 自动定时备份中心**

[简体中文](#简体中文) · [English](#english)

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%7C%20D1%20%7C%20R2-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](#license)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FQuatSolis%2FbackupDB&env=AUTH_BEARER_TOKEN,ENCRYPTION_KEY,CF_ACCOUNT_ID,CF_API_TOKEN&project-name=mysql-backup-hub&repository-name=mysql-backup-hub)

</div>

---

<a id="简体中文"></a>

## 🇨🇳 简体中文

**MySQL Backup Hub** 是一套完全运行在免费 Serverless 额度内的**多数据源 MySQL / MariaDB 集中定时备份与归档管理平台**。无需购买或维护任何常驻 VPS 服务器，也无需在本地安装 `wrangler` 或 `mysqldump` 命令行工具，全流程通过 Web 界面完成配置、调度与恢复下载。

### ✨ 核心亮点

- **突破双平台免费限制的“黄金互补架构”**：
  - **Cloudflare Workers** 免费版支持高达**每分钟 1 次（`* * * * *`）**的 Cron 触发，但单次 CPU 时间仅 `10ms`、内存 `128MB`，难以直接导出大表；
  - **Vercel (Fluid Compute)** 免费版拥有完整 Node.js 环境、最高 **`2GB` 内存** 与 **`300 秒（5 分钟）`** 单次执行时长，但免费 Cron 限制每天仅能触发 1 次。
  - **本项目将两者结合**：由 **1 个单心跳 Cloudflare Worker** 定时扫描 **Cloudflare D1** 中的 `basis` 数据源基表，按到期时间将各数据库**并发独立派发**给 **Vercel** 实例执行流式 SQL 导出与 Gzip 压缩，并直传至 **Cloudflare R2**（免费 10GB + 零下行流量费）。
- **零本地 CLI 依赖（Web 一键云端初始化）**：在前端 `/settings` 页面一键调用 Cloudflare API 自动创建 D1 数据库、初始化表结构、以及在线部署/更新/暂停云端调度 Worker。
- **低内存流式背压管道**：基于 `mysql2` 游标流 -> SQL 序列化（无损支持 64 位 `BIGINT`、日期字符串、`BLOB` 二进制、自动剥离视图 `DEFINER`） -> `zlib.createGzip()` 实时压缩 -> S3 Multipart 分片流式上传至 R2，避免大表撑爆内存。
- **密钥与密文物理隔离**：
  - 全站接口与 Worker 回调统一采用常量时间防时序攻击的 `Authorization: Bearer <AUTH_BEARER_TOKEN>` 鉴权；
  - 远端数据库密码与 R2 Secret Key 均通过 **`AES-256-GCM`** 加密后存入 D1，主密钥 `ENCRYPTION_KEY` 仅保存在 Vercel 机密环境变量中。
- **生命周期管理与告警**：支持按数据库独立配置 Cron 表达式与时区、R2 过期备份按天自动清理、5 分钟预签名直链下载 `.sql.gz`、以及飞书 / 企业微信 / 钉钉 / Slack / 自定义 Webhook 备份通知。

### 🏗️ 系统架构

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Next.js Web 管理控制台 (Vercel)                       │
│   数据源增删改查 · MySQL 连通性实测 · 手动立即备份 · R2 预签名下载 · Settings │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Cloudflare D1 REST API (AES-256-GCM 加密凭据)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         Cloudflare D1 (SQLite)                          │
│  • basis 表          : 远端 MySQL 主机/加密密码/SSL/Cron排期/保留天数      │
│  • backup_logs 表    : 每次备份状态/耗时/表数/行数/R2对象路径与压缩体积     │
│  • system_settings 表: R2 存储配置 / Worker 调度配置 / Webhook 通知配置    │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ 原生内网 D1 Binding (仅占 1 条免费 Cron)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              Cloudflare Worker 单心跳调度器 (如 */5 * * * *)             │
│  1. 原子乐观锁扫描 enabled = 1 且 next_run_at <= NOW() 的到期数据库        │
│  2. 按单库并发发起 POST /api/backup/run (携带 Bearer Token 鉴权)          │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ 每个数据库独占一个 Vercel 实例 (2GB RAM / 300s)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 Vercel Node.js 流式导出引擎 (/api/backup/run)            │
│  MySQL Row Stream ──► SQL Batching ──► Gzip Stream ──► R2 Multipart Put │
└───────────────────────────────┬─────────────────────────────────────────┘
                                ▼
                  [ Cloudflare R2 对象存储 (.sql.gz) ]
```

### 🚀 快速部署指南

#### 第一步：准备 Cloudflare API Token 与 R2 存储桶

1. 登录 Cloudflare 控制台，在首页右侧复制你的 **Account ID**（`CF_ACCOUNT_ID`）。
2. 前往 **My Profile -> API Tokens -> Create Custom Token** 创建自定义令牌（`CF_API_TOKEN`），授予以下两项权限：
   - `Account` -> **`D1`** -> **`Edit`**
   - `Account` -> **`Workers Scripts`** -> **`Edit`**
3. 前往左侧 **R2 Object Storage**：
   - 创建一个用于存放备份的存储桶（例如 `mysql-backups`）；
   - 点击右侧 **Manage R2 API Tokens**，创建仅限该存储桶 **`Object Read & Write`** 权限的 S3 API 密钥（记录 `Access Key ID`、`Secret Access Key` 与 `S3 Endpoint`）。

#### 第二步：一键部署到 Vercel

点击顶部的 **Deploy with Vercel** 按钮（或 Fork 本仓库后在 Vercel 导入），在 **Environment Variables** 中配置以下 **4 个根机密环境变量**：

| 变量名 | 必填 | 说明 |
| :--- | :---: | :--- |
| `AUTH_BEARER_TOKEN` | ✅ | 访问 Web 控制台及 Worker 回调 API 的统一 Bearer 密钥（建议 32 位以上随机字符串） |
| `ENCRYPTION_KEY` | ✅ | 用于 `AES-256-GCM` 加密数据库密码与 R2 密钥的主密钥（建议 32 位以上随机字符串） |
| `CF_ACCOUNT_ID` | ✅ | 你的 Cloudflare Account ID |
| `CF_API_TOKEN` | ✅ | 具备 `D1:Edit` 与 `Workers Scripts:Edit` 权限的 Cloudflare API Token |
| `CF_D1_DATABASE_ID` | 可选 | 若已有 D1 数据库可填其 UUID；留空可在 `/settings` 页面一键自动创建 |

#### 第三步：在 `/settings` 页面完成三步在线初始化

1. 打开部署后的 Vercel 域名，输入你的 `AUTH_BEARER_TOKEN` 解锁进入控制台，点击顶部 **系统配置 (Settings)**。
2. **绑定 D1 基表**：在卡片 2 点击 **「一键创建并初始化基表」**，系统将自动创建 `backup-hub-d1` 并建立核心表结构。
3. **连接 R2 存储桶**：在卡片 3 填入 R2 Endpoint、Bucket 名称与 R2 API 密钥，点击 **「测试 R2 存储桶连通性」** 验证通过后点击保存。
4. **部署云端调度器**：在卡片 4 确认心跳频率（默认 `*/5 * * * *`，最高支持 `* * * * *` 每分钟一次）与当前 Vercel 公网地址，点击 **「一键创建并部署云端 Worker」**。
5. 回到首页 **数据源与备份**，点击 **「添加数据库」** 即可开始添加远端 MySQL（**安全建议**：请为备份专门创建仅具备 `SELECT`、`SHOW VIEW` 权限的只读 MySQL 账号）。

### 💻 本地开发

```bash
# 1. 安装依赖
npm install

# 2. 复制环境变量模板并填入真实配置
cp .env.example .env.local

# 3. 启动开发服务器 (http://localhost:3000)
npm run dev

# 4. 类型检查与生产构建验证
npm run typecheck
npm run build
```

---

<a id="english"></a>

## 🌐 English

**MySQL Backup Hub** is a zero-cost, serverless multi-database **MySQL / MariaDB automated backup and archive platform** powered by **Vercel (Next.js App Router)** and **Cloudflare (D1 + Workers + R2)**. It requires no dedicated VPS, no local `wrangler` CLI, and no system `mysqldump` binaries—everything is configured, scheduled, tested, and managed through a clean Web UI.

### ✨ Key Features

- **Best-of-Both-Worlds Serverless Architecture**:
  - **Cloudflare Workers** offers free per-minute Cron Triggers (`* * * * *`), but has a strict `10ms` CPU / `128MB` RAM limit on the free tier.
  - **Vercel (Fluid Compute)** provides a full Node.js runtime with up to **`2GB` RAM** and **`300s (5 minutes)`** execution duration on the Hobby tier, while limiting free native Cron jobs to once per day.
  - **Combined**: A single lightweight **Cloudflare Worker heartbeat** queries the **Cloudflare D1** `basis` schedule table and fans out due database jobs **concurrently** (one HTTP request per database) to **Vercel**, which streams SQL dumps through Gzip directly into **Cloudflare R2** (10GB free storage, zero egress fees).
- **Zero-CLI One-Click Cloud Provisioning**: Create & initialize your Cloudflare D1 database and deploy/update/pause the Cloudflare Worker scheduler directly from the `/settings` UI via Cloudflare REST APIs.
- **Backpressure-Safe Streaming Dump Engine**: Streams table schemas, rows, and views (`DEFINER`-sanitized, `BIGINT`-safe, timezone-safe `DATETIME`, hex-encoded `BLOB`s) via `mysql2` cursors -> `zlib.createGzip()` -> S3 Multipart Upload to R2 with minimal memory footprint.
- **Zero-Knowledge Secret Separation**:
  - Constant-time `Authorization: Bearer <AUTH_BEARER_TOKEN>` authentication across both Web UI and Worker callbacks.
  - All remote MySQL passwords and R2 Secret Access Keys are encrypted with **`AES-256-GCM`** before being stored in D1, while the master `ENCRYPTION_KEY` lives exclusively in Vercel secret environment variables.
- **Retention & Alerts**: Per-database Cron schedules & timezones, automated R2 expired-backup cleanup, 5-minute presigned `.sql.gz` download links, and optional Webhook alerts (Slack / Feishu / WeCom / DingTalk / Generic JSON).

### 🚀 Quick Start

1. **Cloudflare Credentials**:
   - Copy your **Cloudflare Account ID** (`CF_ACCOUNT_ID`).
   - Create a Custom **Cloudflare API Token** (`CF_API_TOKEN`) with `Account -> D1 -> Edit` and `Account -> Workers Scripts -> Edit` permissions.
   - Create a **Cloudflare R2 Bucket** (e.g., `mysql-backups`) and generate an **R2 S3 API Token** (`Object Read & Write` scoped to that bucket).
2. **Deploy to Vercel**:
   - Click the **Deploy with Vercel** button at the top (or import your forked repo into Vercel) and set the 4 required secret environment variables:
     - `AUTH_BEARER_TOKEN`: Master Bearer Token for Web UI unlock & Worker callback auth.
     - `ENCRYPTION_KEY`: Master secret used to derive the 32-byte `AES-256-GCM` encryption key.
     - `CF_ACCOUNT_ID`: Your Cloudflare Account ID.
     - `CF_API_TOKEN`: Your Cloudflare API Token.
3. **One-Click Web Initialization (`/settings`)**:
   - Open your deployed Vercel URL, unlock with `AUTH_BEARER_TOKEN`, and navigate to **Settings (`/settings`)**.
   - Click **Create & Initialize D1 Tables** -> enter & test your **R2 Storage Credentials** -> click **Deploy Cloud Worker Scheduler**.
   - Return to the Dashboard and add your remote MySQL / MariaDB instances (using a read-only MySQL user with `SELECT` and `SHOW VIEW` privileges is strongly recommended).

---

<a id="license"></a>

## 📄 License

Released under the [MIT License](https://opensource.org/licenses/MIT).
