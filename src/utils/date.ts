const seoulCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function seoulDate(now = new Date()): string {
  return seoulCalendar.format(now);
}

export function formatDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function isValidDate(dateString: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return false;
  }

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Return the Monday key without allocating the entire week's date list. */
export function weekMonday(date: string): string {
  const day = parseLocalDate(date);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return formatDate(day);
}

/** Monday–Saturday of the operating week. Sunday belongs to the previous week. */
export function getWeekDates(date: string): string[] {
  const cursor = parseLocalDate(weekMonday(date));
  return Array.from({ length: 6 }, () => {
    const current = formatDate(cursor);
    cursor.setDate(cursor.getDate() + 1);
    return current;
  });
}
