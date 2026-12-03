import i18n from "i18next";

/**
 * One date format for the whole UI: the current language and Hong Kong time,
 * whatever the viewer's device time zone is. Invalid input returns `fallback`
 * (the raw value when none is given).
 */
function locale(): string {
  return i18n.language === "en" ? "en-GB" : "zh-HK";
}

function parse(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatHkDate(value: string | number | Date, fallback?: string): string {
  const date = parse(value);
  if (date === null) return fallback ?? String(value);
  return new Intl.DateTimeFormat(locale(), { timeZone: "Asia/Hong_Kong" }).format(date);
}

export function formatHkDateTime(value: string | number | Date, fallback?: string): string {
  const date = parse(value);
  if (date === null) return fallback ?? String(value);
  return new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Hong_Kong" }).format(date);
}
