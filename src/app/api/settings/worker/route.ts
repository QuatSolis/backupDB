import { NextResponse } from "next/server";
import { getConfiguredBearerToken, requireBearerAuth } from "@/lib/auth";
import {
  deploySchedulerWorker,
  getSystemSettings,
  saveSystemSettings,
  updateWorkerSchedules,
} from "@/lib/cloudflare";
import { computeNextRunIso } from "@/lib/cron";

export async function POST(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const action = String(body.action || "deploy");
    const saved = await getSystemSettings();

    const workerName = String(body.worker_name || saved.worker_name || "mysql-backup-scheduler").trim();
    const workerCron = String(body.worker_cron || saved.worker_cron || "*/5 * * * *").trim();
    const appBaseUrl = String(body.app_base_url || saved.app_base_url || "").trim();

    if (action === "deploy") {
      // 校验 Cron 格式合法性
      computeNextRunIso(workerCron, "UTC");

      await saveSystemSettings({
        worker_name: workerName,
        worker_cron: workerCron,
        app_base_url: appBaseUrl,
      });

      const workerStatus = await deploySchedulerWorker({
        workerName,
        workerCron,
        appBaseUrl,
        bearerToken: getConfiguredBearerToken(),
      });

      return NextResponse.json({
        ok: true,
        workerStatus,
        message: `云端调度 Worker "${workerName}" 已成功部署并启用心跳 (${workerCron})`,
      });
    }

    if (action === "pause") {
      const workerStatus = await updateWorkerSchedules(workerName, []);
      return NextResponse.json({
        ok: true,
        workerStatus,
        message: `已暂停 Worker "${workerName}" 的云端 Cron 触发器`,
      });
    }

    if (action === "resume") {
      computeNextRunIso(workerCron, "UTC");
      const workerStatus = await updateWorkerSchedules(workerName, [workerCron]);
      return NextResponse.json({
        ok: true,
        workerStatus,
        message: `已恢复 Worker "${workerName}" 的云端 Cron 触发器 (${workerCron})`,
      });
    }

    throw new Error(`未知操作: ${action}`);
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
