import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { SystemSettings } from "./types";

export function validateR2Settings(settings: SystemSettings) {
  if (!settings.r2_endpoint?.trim()) {
    throw new Error("未配置 R2 Endpoint，请先在 Settings 页面填写 Cloudflare R2 配置");
  }
  if (!settings.r2_bucket_name?.trim()) {
    throw new Error("未配置 R2 Bucket 名称，请先在 Settings 页面填写");
  }
  if (!settings.r2_access_key_id?.trim() || !settings.r2_secret_access_key?.trim()) {
    throw new Error("未配置 R2 Access Key ID 或 Secret Access Key，请先在 Settings 页面填写");
  }
}

export function createR2Client(settings: SystemSettings): S3Client {
  validateR2Settings(settings);
  return new S3Client({
    region: settings.r2_region?.trim() || "auto",
    endpoint: settings.r2_endpoint.trim().replace(/\/+$/, ""),
    credentials: {
      accessKeyId: settings.r2_access_key_id.trim(),
      secretAccessKey: settings.r2_secret_access_key.trim(),
    },
  });
}

export async function testR2Connection(
  settings: SystemSettings
): Promise<{ bucket: string; sampleObjectCount: number }> {
  const client = createR2Client(settings);
  const bucket = settings.r2_bucket_name.trim();
  const res = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      MaxKeys: 5,
    })
  );
  return {
    bucket,
    sampleObjectCount: res.KeyCount ?? 0,
  };
}

export async function createR2DownloadUrl(
  settings: SystemSettings,
  key: string,
  expiresInSeconds = 300
): Promise<string> {
  const client = createR2Client(settings);
  const fileName = key.split("/").pop() || "backup.sql.gz";
  const command = new GetObjectCommand({
    Bucket: settings.r2_bucket_name.trim(),
    Key: key,
    ResponseContentDisposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
  });
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function deleteR2Object(settings: SystemSettings, key: string): Promise<void> {
  const client = createR2Client(settings);
  await client.send(
    new DeleteObjectCommand({
      Bucket: settings.r2_bucket_name.trim(),
      Key: key,
    })
  );
}

/**
 * 自动清理同一数据库前缀下超过 retentionDays 天的过期备份文件
 */
export async function cleanupExpiredR2Backups(
  settings: SystemSettings,
  prefix: string,
  retentionDays: number
): Promise<number> {
  if (!retentionDays || retentionDays <= 0 || !prefix) return 0;

  const client = createR2Client(settings);
  const bucket = settings.r2_bucket_name.trim();
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

  const listRes = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix.endsWith("/") ? prefix : `${prefix}/`,
    })
  );

  const expiredKeys =
    listRes.Contents?.filter(
      (obj) => obj.Key && obj.LastModified && obj.LastModified.getTime() < cutoffMs
    ).map((obj) => ({ Key: obj.Key! })) || [];

  if (expiredKeys.length === 0) return 0;

  await client.send(
    new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: {
        Objects: expiredKeys,
        Quiet: true,
      },
    })
  );

  return expiredKeys.length;
}
