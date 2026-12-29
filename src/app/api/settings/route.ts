import { NextResponse } from "next/server";
import { requireBearerAuth } from "@/lib/auth";
import {
  getCloudflareCredentials,
  getSystemSettings,
  getWorkerStatus,
  listD1Databases,
  queryD1,
  resolveD1DatabaseId,
  saveSystemSettings,
  toPublicSettings,
} from "@/lib/cloudflare";
import { isEncryptionKeyConfigured } from "@/lib/crypto";
import type { D1DatabaseInfo, SystemSettingsPublic, WorkerStatusInfo } from "@/lib/types";

export async function GET(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  const cf = getCloudflareCredentials();
  const hasEncryptionKey = isEncryptionKeyConfigured();

  let d1Databases: D1DatabaseInfo[] = [];
  let activeD1Id: string | null = null;
  let schemaReady = false;
  let settings: SystemSettingsPublic | null = null;
  let workerStatus: WorkerStatusInfo | null = null;
  let cfError: string | null = null;

  if (cf.isConfigured) {
    try {
      d1Databases = await listD1Databases();
    } catch (err) {
      cfError = err instanceof Error ? err.message : String(err);
    }

    if (!cfError) {
      try {
        activeD1Id = await resolveD1DatabaseId();
      } catch {
        activeD1Id = null;
      }
    }

    if (activeD1Id) {
      try {
        const { results } = await queryD1<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('basis', 'backup_logs', 'system_settings')",
          [],
          activeD1Id
        );
        schemaReady = results.length === 3;
      } catch {
        schemaReady = false;
      }

      if (schemaReady) {
        try {
          const fullSettings = await getSystemSettings();
          settings = toPublicSettings(fullSettings);
          workerStatus = await getWorkerStatus(fullSettings.worker_name);
        } catch (err) {
          cfError = err instanceof Error ? err.message : String(err);
        }
      }
    }
  }

  return NextResponse.json({
    ok: true,
    envStatus: {
      hasBearerToken: true,
      hasEncryptionKey,
      hasCfAccountId: Boolean(cf.accountId),
      hasCfApiToken: Boolean(cf.apiToken),
      cfAccountIdPreview: cf.accountId
        ? `${cf.accountId.slice(0, 6)}...${cf.accountId.slice(-4)}`
        : "",
      envD1DatabaseId: cf.envDbId || "",
      defaultD1DatabaseName: cf.defaultDbName,
      isVercel: Boolean(process.env.VERCEL),
    },
    d1: {
      databases: d1Databases,
      activeD1Id,
      schemaReady,
    },
    settings,
    workerStatus,
    cfError,
  });
}

export async function PUT(req: Request) {
  const authError = requireBearerAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const updated = await saveSystemSettings({
      r2_endpoint: body.r2_endpoint,
      r2_bucket_name: body.r2_bucket_name,
      r2_access_key_id: body.r2_access_key_id,
      r2_secret_access_key: body.r2_secret_access_key,
      r2_region: body.r2_region,
      worker_name: body.worker_name,
      worker_cron: body.worker_cron,
      app_base_url: body.app_base_url,
      webhook_url: body.webhook_url,
      notify_on_success: body.notify_on_success,
    });

    return NextResponse.json({
      ok: true,
      settings: toPublicSettings(updated),
    });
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
