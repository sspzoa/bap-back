import type { CornerSource } from "@/core/publicMenu";
import type { CornerDayMenu } from "@/providers/shared/provider";

type Time = "중식" | "석식";
const hours = /(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})/;
const won = new Intl.NumberFormat("ko-KR");

function formatPrice(amount: string) {
  return won.format(Number(amount.replaceAll(",", "")));
}

function menuLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line && !/휴무|미운영|오찬장|연장 운영|자율배식|운영 종료|오픈 예정|^\[.*이벤트\]$/.test(line))
    .map((line) => line.replace(/\([^()]*[:：;][^()]*산[^()]*\)?/g, "").trim())
    .filter((line) => line && !/[:：;][가-힣, /]+산/.test(line));
}

// A set menu has one price for the whole corner. À la carte dishes keep their individual prices.
function appendItem(items: string[], line: string) {
  const price = line.match(/^([\d,]+)\s*원$/);
  if (price && items.length) {
    items[items.length - 1] += ` ${formatPrice(price[1])}원`;
  } else {
    items.push(line.replace(/\s*(\d{1,2},?\d{3})\s*원/g, (_, amount) => ` ${formatPrice(amount)}원`).trim());
  }
}

function addCorner(day: CornerDayMenu, time: Time, corner: CornerSource) {
  if (!corner.items.length) return;
  let meal = day.meals.find((entry) => entry.time === time);
  if (!meal) {
    meal = { time, operatingHours: null, corners: [] };
    day.meals.push(meal);
  }
  const existing = meal.corners.find((entry) => entry.name === corner.name);
  if (existing) existing.items.push(...corner.items);
  else meal.corners.push(corner);
}

export function addSetMenu(day: CornerDayMenu, time: Time, label: string, text: string) {
  const corner: CornerSource = { name: label, price: null, items: [] };
  for (const line of menuLines(text)) {
    const price = line.match(/^[￦₩]\s*([\d,]+)$/);
    if (price) corner.price = formatPrice(price[1]);
    else if (hours.test(line)) corner.name += ` · ${line.replace(/\s*\/$/, "")}`;
    else if (/^\*+\d+시/.test(line))
      corner.name = `${corner.name.replace("(한정판매)", "")} · ${line.replaceAll("*", "")}`;
    else if (/^-.*-$/.test(line)) corner.name += ` · ${line.slice(1, -1)}`;
    else appendItem(corner.items, line);
  }
  addCorner(day, time, corner);
}

// 1F combines lunch and dinner in one column. A service break separates the two
// sittings. Some dishes start later, and the noodle counter can close at lunch.
export function addFirstFloorMenu(day: CornerDayMenu, text: string) {
  const lines = menuLines(text);
  const pause = lines.find((line) => line.includes("휴게"))?.match(hours);
  let name = "솥앤누들";
  let start = "";
  let end = "";
  let items: string[] = [];

  function flush() {
    if (!items.length) return;
    if (pause && start && start < pause[1] && end > pause[2]) {
      addCorner(day, "중식", { name: `${name} · ${start}~${pause[1]}`, price: null, items: [...items] });
      addCorner(day, "석식", { name: `${name} · ${pause[2]}~${end}`, price: null, items });
    } else {
      const label = start ? `${name} · ${start}~${end}` : name;
      if (start < "15:00") addCorner(day, "중식", { name: label, price: null, items: [...items] });
      if (end >= "17:00" || start >= "15:00") addCorner(day, "석식", { name: label, price: null, items });
    }
    items = [];
  }

  for (const line of lines) {
    if (line.includes("휴게")) continue;
    const heading = line.match(/^\*{2,}(.+?)\*{2,}$/);
    const range = line.match(hours);
    if (heading) {
      flush();
      name = heading[1].trim();
      start = end = "";
    } else if (range) {
      flush();
      start = range[1].padStart(5, "0");
      end = range[2].padStart(5, "0");
    } else {
      appendItem(items, line);
    }
  }
  flush();
}
