# MySQL Backup Hub (Vercel + Cloudflare D1 / Workers / R2)

一套基于 **Next.js (App Router)** 的无服务器多数据源 **MySQL / MariaDB 自动定时备份中心**。

## 架构设计

- **配置与日志基表 (Cloudflare D1)**：免费存储所有远端 MySQL 数据源加密配置 (`basis`)、备份历史记录 (`backup_logs`) 与系统设置 (`system_settings`)。
- **高频心跳调度器 (Cloudflare Workers)**：在前端 `/settings` 页面通过 Cloudflare API **一键在线创建/更新/暂停**，无需本地安装 `wrangler`。仅占用 1 条免费 Cron（最高支持每分钟 `* * * * *`），按到期时间将各个数据库**并发独立派发**给 Vercel 实例。
- **流式备份执行器 (Vercel Node.js Serverless)**：每个数据库独占 Vercel Fluid Compute 实例（免费版最高 `2GB` 内存 / `300s`），通过 `mysql2` 游标流式读取表结构与数据 -> 实时 `Gzip` 压缩 -> S3 Multipart 流式直传 **Cloudflare R2**，并自动按保留天数清理过期备份。
- **安全机制**：
  - 全接口与前端控制台统一采用 `Authorization: Bearer <AUTH_BEARER_TOKEN>` 常量时间防时序校验。
  - 远端 MySQL 密码与 R2 Secret Key 均通过 `AES-256-GCM`（主密钥 `ENCRYPTION_KEY` 仅存于 Vercel 机密环境变量）加密后才写入 D1。

---

## 快速上手

### 1. 准备 Cloudflare API Token
前往 Cloudflare 控制台 **My Profile -> API Tokens -> Create Custom Token**，授予以下两项权限：
- `Account` -> `D1` -> `Edit`
- `Account` -> `Workers Scripts` -> `Edit`

同时在 Cloudflare 控制台首页右侧复制你的 **Account ID**。

### 2. 配置机密环境变量
- **本地开发**：复制 `.env.example` 为 `.env.local` 并填写：
  ```env
  AUTH_BEARER_TOKEN=自定义高强度随机Token
  ENCRYPTION_KEY=自定义高强度加密主密钥
  CF_ACCOUNT_ID=你的Cloudflare_Account_ID
  CF_API_TOKEN=你的Cloudflare_API_Token
  ```
- **Vercel 部署**：将仓库推送到 GitHub 后导入 Vercel，在 **Project Settings -> Environment Variables** 中添加上述 4 个机密变量并部署。

### 3. 在线初始化 (打开前端 `/settings` 页面)
1. 输入 `AUTH_BEARER_TOKEN` 解锁进入控制台，点击顶部 **系统配置 (Settings)**。
2. 在 **第 2 步 (Cloudflare D1)** 点击【一键创建并初始化基表】，系统将自动在你的 Cloudflare 账号下创建 `backup-hub-d1` 并建好三张核心表。
3. 在 **第 3 步 (Cloudflare R2)** 填入 R2 Endpoint、Bucket 名称与 R2 S3 API 密钥，点击【测试 R2 存储桶连通性】后保存。
4. 在 **第 4 步 (Cloudflare Worker)** 确认你的 Vercel 公网域名与心跳频率（如 `*/5 * * * *`），点击【一键创建并部署云端 Worker】。
5. 回到首页 **数据源与备份**，点击【添加数据库】录入需要定时备份的远端 MySQL（强烈建议为备份创建仅具备 `SELECT`、`SHOW VIEW` 权限的只读数据库账号）。

---

## GitHub 仓库上传文件清单

本项目已配置完善的 `.gitignore`，直接 `git add .` 即可安全提交：
- **需上传文件**：`src/`、`package.json`、`package-lock.json`、`next.config.mjs`、`tsconfig.json`、`tailwind.config.ts`、`postcss.config.mjs`、`.gitignore`、`.env.example`、`README.md`
- **已自动排除（切勿上传）**：`.env` / `.env.local`、`node_modules/`、`.next/`、`*.sql` / `*.sql.gz`
