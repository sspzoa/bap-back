import { setTimeout as sleep } from "node:timers/promises";
import { CONFIG } from "@/core/config";
import { logger } from "@/core/logger";

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly url?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

type Parser<T> = (response: Response) => Promise<T>;

interface FetchOptions<T> extends RequestInit {
  timeout?: number;
  retries?: number;
  baseDelay?: number;
  parser?: Parser<T>;
}

async function fetchAndParse<T>(url: string, init: RequestInit, parser: Parser<T>): Promise<T> {
  const response = await fetch(url, init).catch((error: unknown) => {
    init.signal?.throwIfAborted();
    throw new HttpError(500, `Fetch failed: ${error instanceof Error ? error.message : "Unknown error"}`, url);
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new HttpError(response.status, `HTTP ${response.status}: ${response.statusText}`, url);
  }
  // Parsing failures such as malformed JSON must not look like network errors.
  return parser(response);
}

async function fetchOnce<T>(url: string, init: RequestInit, timeout: number, parser: Parser<T>): Promise<T> {
  init.signal?.throwIfAborted();
  const controller = new AbortController();
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(new HttpError(408, "Request timeout", url)), timeout);

  // Abort fetch and body reads, and bound custom parsers that await other work.
  const aborted = Promise.withResolvers<never>();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([fetchAndParse(url, { ...init, signal }, parser), aborted.promise]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

/** Each attempt gets a fresh deadline. Use only with requests that are safe to replay. */
export async function fetchWithRetry<T = unknown>(url: string, options: FetchOptions<T> = {}): Promise<T> {
  const {
    retries = CONFIG.HTTP.RETRY.COUNT,
    baseDelay = CONFIG.HTTP.RETRY.BASE_DELAY,
    timeout = 30_000,
    parser = (response) => response.json() as Promise<T>,
    headers = { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    ...init
  } = options;
  if (!Number.isSafeInteger(retries) || retries < 0) throw new RangeError("Invalid retry count");

  for (let attempt = 0; ; attempt++) {
    try {
      if (attempt > 0) {
        const delay = baseDelay * 2 ** (attempt - 1);
        logger.operation("fetch-retry").warn(`Retry ${attempt}/${retries} after ${delay}ms`, { url });
        await sleep(delay, undefined, { signal: init.signal ?? undefined });
      }
      return await fetchOnce(url, { ...init, headers }, timeout, parser);
    } catch (error) {
      init.signal?.throwIfAborted();
      if (attempt >= retries || !(error instanceof HttpError) || !RETRYABLE_STATUSES.has(error.status)) throw error;
    }
  }
}
