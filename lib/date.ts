export function formatLocalDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayLocal() {
  return formatLocalDate(new Date());
}

export function isFutureOrToday(dateStr: string) {
  return dateStr >= todayLocal();
}

export function weekdayNameFromDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-GB", { weekday: "long" });
}

export function sortByDateAsc<T extends { shift_date?: string; week_start_date?: string }>(
  items: T[],
  field: "shift_date" | "week_start_date"
) {
  return [...items].sort((a, b) => (a[field] || "").localeCompare(b[field] || ""));
}