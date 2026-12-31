import OpenAI from "openai";
import { CONFIG } from "@/core/config";
import type { MongoDBService } from "@/core/mongodb";
import { cachedWeeklyMenu } from "@/providers/shared/ocrCache";
import { breakfastMenuTool, menuTool, type WeeklyMeals } from "@/providers/shared/ocrSchema";
import { fetchImage, type MenuImage } from "@/providers/shared/scrape";
import { parseLocalDate } from "@/utils/date";

const GATEWAY_BASE_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway";
const OCR_MODEL = "gpt-6-luna";
const TOOL_NAME = menuTool.function.name;
const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

function buildPrompt(instructions: string[], dates: string[], includeBreakfast: boolean): string {
  const times = includeBreakfast ? "조식·중식·석식" : "중식·석식";
  return [
    ...instructions,
    "",
    `아래 날짜들이 이 표의 각 요일 열에 순서대로 대응됩니다. 각 날짜마다 그 열의 ${times}과 모든 코너를 추출하세요.`,
    ...dates.map((date) => `- ${date} (${WEEKDAY_LABELS[parseLocalDate(date).getDay()]}요일)`),
    "",
    includeBreakfast ? "- meals[].time 은 '조식', '중식' 또는 '석식'." : "- meals[].time 은 '중식' 또는 '석식'.",
    "- corners[].name 은 코너 이름만 넣으세요.",
    "- corners[].items 에는 음식 이름만 넣고 가격(원/₩)·원산지·운영시간·빈 줄은 제외. 대표 메뉴를 맨 앞에.",
    "- price 는 숫자와 콤마만 (예: '6,500'). 없으면 빈 문자열 ''.",
    "- operatingHours 는 해당 식사 시간의 운영 시간 (예: '11:30~14:00'). 없으면 빈 문자열 ''.",
    "- 메뉴가 비어 있는 날짜는 meals 를 빈 배열로 두되, 요청된 날짜는 모두 days 에 포함하세요.",
    `- ${TOOL_NAME} 도구로만 결과를 제출하세요.`,
  ].join("\n");
}

export async function extractWeeklyMenu(
  db: MongoDBService,
  imageUrl: string | null,
  dates: string[],
  instructions: string[],
  { includeBreakfast = false } = {},
): Promise<WeeklyMeals> {
  if (!imageUrl) throw new Error("No menu image found for weekly menu");
  const image = await fetchImage(imageUrl);
  const prompt = buildPrompt(instructions, dates, includeBreakfast);
  const tool = includeBreakfast ? breakfastMenuTool : menuTool;
  const request = { image, dates, prompt, model: OCR_MODEL, schema: tool.function, includeBreakfast };
  return cachedWeeklyMenu(db, request, () => runOcr(image, prompt, tool));
}

async function runOcr(image: MenuImage, prompt: string, tool: typeof menuTool): Promise<unknown> {
  if (!CONFIG.MINDLOGIC_KEY) throw new Error("MINDLOGIC_KEY is not configured; cannot run menu OCR");
  const client = new OpenAI({ apiKey: CONFIG.MINDLOGIC_KEY, baseURL: GATEWAY_BASE_URL });
  const response = await client.chat.completions.create({
    model: OCR_MODEL,
    max_completion_tokens: 16000,
    reasoning_effort: "none",
    tools: [tool],
    tool_choice: { type: "function", function: { name: TOOL_NAME } },
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: `data:${image.mediaType};base64,${image.bytes.toString("base64")}` } },
          { type: "text", text: prompt },
        ],
      },
    ],
  });

  const toolCall = response.choices[0]?.message.tool_calls?.[0];
  if (toolCall?.type !== "function" || toolCall.function.name !== TOOL_NAME) {
    throw new Error(`Menu OCR did not call ${TOOL_NAME}`);
  }
  return JSON.parse(toolCall.function.arguments);
}
