const APP_TIME_ZONE = "Europe/London";

function getDateParts(date: Date = new Date(), timeZone = APP_TIME_ZONE) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
  });

  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const weekday = parts.find((part) => part.type === "weekday")?.value || "Monday";

  return { year, month, day, weekday };
}

function parseDateOnly(value: string) {
  return new Date(`${value}T12:00:00Z`);
}

export function getTodayDateString() {
  const { year, month, day } = getDateParts();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatDateOnly(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getMondayDateString(baseDate = getTodayDateString()) {
  const date = parseDateOnly(baseDate);
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diff);
  return formatDateOnly(date);
}

export function addDays(dateString: string, days: number) {
  const date = parseDateOnly(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateOnly(date);
}

export function formatDisplayDate(dateString: string, options?: Intl.DateTimeFormatOptions) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString("en-GB", {
    timeZone: APP_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...options,
  });
}

export const NIGHT_SHIFT_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday"] as const;
