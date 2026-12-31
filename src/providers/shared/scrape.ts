import { formatDate, isValidDate, parseLocalDate } from "@/utils/date";
import { fetchWithRetry } from "@/utils/fetch";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

export interface WeekRange {
  weekStart: string;
  weekEnd: string;
}

/** A weekly image can describe at most seven consecutive calendar days. */
export function weekRange(weekStart: string, weekEnd: string): WeekRange | null {
  if (!isValidDate(weekStart) || !isValidDate(weekEnd) || weekEnd < weekStart) return null;
  const lastDay = parseLocalDate(weekStart);
  lastDay.setDate(lastDay.getDate() + 6);
  if (weekEnd > formatDate(lastDay)) return null;
  return { weekStart, weekEnd };
}

/** Include both endpoints, even when the first column is not a Monday. */
export function enumerateWeekdays(weekStart: string, weekEnd: string): string[] {
  const dates: string[] = [];
  const cursor = parseLocalDate(weekStart);
  const end = parseLocalDate(weekEnd);
  while (cursor <= end) {
    dates.push(formatDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function fetchText(url: string, headers: Record<string, string>): Promise<string> {
  return fetchWithRetry(url, {
    headers: { "User-Agent": USER_AGENT, ...headers },
    parser: (response) => response.text(),
  });
}

export interface MenuImage {
  bytes: Buffer;
  mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
}

function detectMediaType(bytes: Buffer): MenuImage["mediaType"] {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "image/gif";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.toString("hex", 0, 8) === "89504e470d0a1a0a") return "image/png";
  throw new Error("Unsupported or invalid weekly menu image");
}

export async function fetchImage(url: string, headers: Record<string, string> = {}): Promise<MenuImage> {
  const buffer = await fetchWithRetry(url, {
    headers: { "User-Agent": USER_AGENT, ...headers },
    parser: (response) => response.arrayBuffer(),
  });
  const bytes = Buffer.from(buffer);
  return { bytes, mediaType: detectMediaType(bytes) };
}
