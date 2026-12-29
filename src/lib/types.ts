export type SslMode = "disabled" | "preferred" | "required";
export type BackupStatus = "idle" | "running" | "success" | "failed";

export interface BasisDatabaseRow {
  id: string;
  name: string;
  host: string;
  port: number;
  database_name: string;
  username: string;
  encrypted_password: string;
  ssl_mode: SslMode;
  tables_filter: string;
  cron_expr: string;
  timezone: string;
  retention_days: number;
  r2_prefix: string;
  enabled: number;
  last_status: BackupStatus;
  last_run_at: string | null;
  next_run_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export type BasisDatabasePublic = Omit<BasisDatabaseRow, "encrypted_password"> & {
  has_password: boolean;
};

export interface BackupLogRow {
  id: string;
  db_id: string;
  db_name: string;
  trigger_type: "scheduled" | "manual";
  status: "running" | "success" | "failed";
  r2_key: string | null;
  file_size: number;
  table_count: number;
  row_count: number;
  duration_ms: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface SystemSettings {
  r2_endpoint: string;
  r2_bucket_name: string;
  r2_access_key_id: string;
  r2_secret_access_key: string;
  r2_region: string;
  worker_name: string;
  worker_cron: string;
  app_base_url: string;
  webhook_url: string;
  notify_on_success: boolean;
}

export interface SystemSettingsPublic extends Omit<SystemSettings, "r2_secret_access_key"> {
  has_r2_secret: boolean;
  r2_secret_preview: string;
}

export interface D1DatabaseInfo {
  uuid: string;
  name: string;
  created_at?: string;
  version?: string;
}

export interface WorkerStatusInfo {
  exists: boolean;
  workerName: string;
  schedules: Array<{ cron: string; created_on?: string; modified_on?: string }>;
}
