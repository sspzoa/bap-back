import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { fetchWithRetry, HttpError } from "./fetch";

const url = "https://example.invalid/menu";
afterEach(() => mock.restore());

describe("fetchWithRetry", () => {
  test("preserves form requests and custom parsers", async () => {
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response("주간 식단"));
    const form = { method: "POST", body: "date=2026-12-31", headers: { Referer: "https://example.invalid" } };
    const html = await fetchWithRetry(url, { ...form, parser: (response) => response.text() });
    expect(html).toBe("주간 식단");
    expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining(form));
  });

  test("retries network failures and transient statuses with a fresh signal per attempt", async () => {
    const fetch = spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Connection failed"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ menus: [] }));
    expect(await fetchWithRetry<{ menus: string[] }>(url, { retries: 2, baseDelay: 0 })).toEqual({ menus: [] });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(new Set(fetch.mock.calls.map(([, init]) => init?.signal)).size).toBe(3);
  });

  test("stops at the retry limit and retains the last HTTP status", async () => {
    const fetch = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(fetchWithRetry(url, { retries: 1, baseDelay: 0 })).rejects.toMatchObject({ status: 429, url });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("does not retry permanent HTTP errors or malformed JSON", async () => {
    const fetch = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("missing", { status: 404 }))
      .mockResolvedValueOnce(new Response("not JSON"));
    await expect(fetchWithRetry(url, { baseDelay: 0 })).rejects.toMatchObject({ status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(fetchWithRetry(url, { baseDelay: 0 })).rejects.toBeInstanceOf(SyntaxError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("keeps the deadline active while reading a stalled response body", async () => {
    const body = new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array([65])) });
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
    const pending = fetchWithRetry(url, { timeout: 5, retries: 0, parser: (response) => response.text() });
    await expect(pending).rejects.toMatchObject({ status: 408, url });
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  test("retries a timeout with a fresh deadline", async () => {
    const fetch = spyOn(globalThis, "fetch")
      .mockReturnValueOnce(new Promise<never>(() => {}))
      .mockResolvedValueOnce(Response.json("ok"));
    expect(await fetchWithRetry<string>(url, { timeout: 5, retries: 1, baseDelay: 0 })).toBe("ok");
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(false);
  });

  test("does not start a request after cancellation", async () => {
    const fetch = spyOn(globalThis, "fetch");
    const reason = new Error("cancelled");
    await expect(fetchWithRetry(url, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    expect(fetch).not.toHaveBeenCalled();
  });

  test("interrupts retry backoff as soon as the caller cancels", async () => {
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 429 }));
    const controller = new AbortController();
    const reason = new Error("cancelled");
    const pending = fetchWithRetry(url, { signal: controller.signal, baseDelay: 60_000 });
    await Bun.sleep(1);
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("propagates an external abort during parsing even if its reason is retryable", async () => {
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    const controller = new AbortController();
    const reason = new HttpError(503, "stopping");
    const pending = fetchWithRetry(url, {
      signal: controller.signal,
      parser: async () => {
        controller.abort(reason);
        return new Promise<never>(() => {});
      },
    });
    await expect(pending).rejects.toBe(reason);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
