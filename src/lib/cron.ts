import parser from "cron-parser";

export const SUPPORTED_TIMEZONES = [
  { value: "Asia/Shanghai", label: "Asia/Shanghai (北京时间 UTC+8)" },
  { value: "UTC", label: "UTC (协调世界时)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (东京 UTC+9)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (新加坡 UTC+8)" },
  { value: "Europe/London", label: "Europe/London (伦敦)" },
  { value: "America/New_York", label: "America/New_York (美东)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (美西)" },
];

/**
 * 验证 5 段式 Cron 表达式并计算下一次执行的 UTC ISO 时间字符串
 */
export function computeNextRunIso(
  cronExpr: string,
  timezone = "Asia/Shanghai",
  fromDate = new Date()
): string {
  const trimmed = cronExpr.trim();
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Cron 表达式 "${cronExpr}" 必须为标准 5 段格式（分 时 日 月 周），例如 "0 2 * * *"`);
  }

  try {
    const interval = parser.parseExpression(trimmed, {
      currentDate: fromDate,
      tz: timezone || "Asia/Shanghai",
    });
    return interval.next().toDate().toISOString();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Cron 表达式 "${cronExpr}" 解析失败: ${msg}`);
  }
}
