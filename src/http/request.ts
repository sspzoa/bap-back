import { Elysia, ElysiaCustomStatusResponse } from "elysia";
import { ApiError, MealNoOperationError, MealNotFoundError } from "@/core/errors";
import { generateRequestId, logger } from "@/core/logger";
import { corsHeaders } from "@/http/cors";

export function requestContext(origins: readonly string[]) {
  return new Elysia({ name: "request-context" })
    .onRequest(({ request, set }) => {
      Object.assign(set.headers, corsHeaders(request, origins));
      if (request.method === "OPTIONS") return new Response(null, { status: 204 });
    })
    .error({ ApiError, MealNotFoundError, MealNoOperationError })
    .derive({ as: "global" }, ({ request }) => {
      const path = new URL(request.url).pathname;
      const requestLogger = logger.request(request.method, path);
      return {
        requestId: requestLogger.context.requestId ?? generateRequestId(),
        timestamp: new Date().toISOString(),
        requestLogger,
        startedAt: Date.now(),
      };
    })
    .onAfterHandle({ as: "global" }, ({ requestLogger, startedAt, set, responseValue }) => {
      const currentStatus = responseValue instanceof Response ? responseValue.status : Number(set.status) || 200;
      requestLogger.response(currentStatus, Date.now() - startedAt);
    })
    .onError({ as: "global" }, ({ code, error, set, requestId, timestamp, requestLogger }) => {
      const id = requestId ?? generateRequestId();
      const ts = timestamp ?? new Date().toISOString();

      if (error instanceof ElysiaCustomStatusResponse) {
        set.status = error.code;
        return error.response;
      }

      if (error instanceof ApiError) {
        set.status = error.status;
        if (error.status >= 500) requestLogger?.error("Request failed", error);
        return { requestId: id, timestamp: ts, error: error.message };
      }

      if (code === "NOT_FOUND") {
        set.status = 404;
        return { requestId: id, timestamp: ts, error: "Endpoint not found" };
      }

      if (code === "VALIDATION" && error.type === "params") {
        set.status = 400;
        return { requestId: id, timestamp: ts, error: "Invalid date format" };
      }

      (requestLogger ?? logger).error("Request error", error);
      set.status = 500;
      return { requestId: id, timestamp: ts, error: "Internal server error" };
    });
}
