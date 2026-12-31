const FRONTEND_ORIGINS = ["https://밥.net", "https://xn--rh3b.net", "https://www.xn--rh3b.net"];
const DEV_ORIGINS = ["http://localhost:3000", "http://localhost:3001"];

export function allowedFrontendOrigins(): string[] {
  return process.env.NODE_ENV === "production" ? FRONTEND_ORIGINS : [...FRONTEND_ORIGINS, ...DEV_ORIGINS];
}

const MCP_CORS = {
  methods: ["GET", "POST", "DELETE", "OPTIONS"] as const,
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Accept",
    "MCP-Protocol-Version",
    "Mcp-Session-Id",
    "Last-Event-ID",
  ],
  exposeHeaders: ["MCP-Protocol-Version", "Mcp-Session-Id"],
};

const FRONTEND_CORS = {
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

/** Elysia onRequest hooks run across plugins. Select one policy before handling preflight. */
export function corsHeaders(request: Request, frontendOrigins: readonly string[]): Record<string, string> {
  const path = new URL(request.url).pathname;
  const isMcp = path === "/mcp" || path === "/mcp/";
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = { vary: "Origin" };
  if (!origin || !(isMcp || frontendOrigins.includes(origin))) return headers;

  const policy = isMcp ? MCP_CORS : FRONTEND_CORS;
  headers["access-control-allow-origin"] = origin;
  headers["access-control-allow-credentials"] = "true";
  if (isMcp) headers["access-control-expose-headers"] = MCP_CORS.exposeHeaders.join(", ");
  if (request.method === "OPTIONS") {
    headers["access-control-allow-methods"] = policy.methods.join(", ");
    headers["access-control-allow-headers"] = policy.allowedHeaders.join(", ");
    headers["access-control-max-age"] = "5";
  }
  return headers;
}
