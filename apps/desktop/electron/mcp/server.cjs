const http = require("node:http");
const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const {
  StreamableHTTPServerTransport,
} = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} = require("@modelcontextprotocol/sdk/types.js");
const {
  loadMcpConfig,
  saveMcpConfig,
  generateToken,
  DEFAULT_PORT,
} = require("./config.cjs");
const {
  getAnnouncedTools,
  invokeRendererTool,
  clearPending,
} = require("./bridge.cjs");
const { getFallbackToolDefs } = require("./toolDefs.cjs");
const { MCP_INSTRUCTIONS } = require("./instructions.cjs");

/** @type {http.Server | null} */
let httpServer = null;
/** @type {string | null} */
let lastError = null;
/** @type {number | null} */
let listeningPort = null;

function isAllowedHost(hostHeader, port) {
  if (!hostHeader || typeof hostHeader !== "string") return false;
  const host = hostHeader.trim().toLowerCase();
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    `[::1]:${port}`,
  ]);
  return allowed.has(host);
}

function isAllowedOrigin(origin) {
  if (origin == null || origin === "") return true;
  if (typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    return (
      url.hostname === "127.0.0.1" ||
      url.hostname === "localhost" ||
      url.hostname === "::1"
    );
  } catch {
    return false;
  }
}

function readBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function listToolsForMcp() {
  const announced = getAnnouncedTools();
  const defs = announced && announced.length > 0 ? announced : getFallbackToolDefs();
  return defs.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
}

/**
 * @param {{ token: string, port: number }} opts
 */
async function createMcpServer(opts) {
  const server = new Server(
    { name: "indiecut", version: "1.1.0" },
    {
      capabilities: { tools: {} },
      instructions: MCP_INSTRUCTIONS,
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: listToolsForMcp(),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const args =
      request.params.arguments && typeof request.params.arguments === "object"
        ? /** @type {Record<string, unknown>} */ (request.params.arguments)
        : {};

    try {
      const result = await invokeRendererTool(name, args);
      if (
        result &&
        typeof result === "object" &&
        Array.isArray(/** @type {{ content?: unknown }} */ (result).content)
      ) {
        return /** @type {{ content: unknown[], isError?: boolean }} */ (result);
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result ?? null),
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text", text: message }],
        isError: true,
      };
    }
  });

  return server;
}

/**
 * Parse JSON body for POST when express middleware is absent.
 * @param {http.IncomingMessage} req
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : undefined);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

/**
 * SDK 1.32+ forbids reusing a stateless StreamableHTTPServerTransport across
 * requests. Create a fresh Server + transport per HTTP request.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {unknown} parsedBody
 */
async function handleMcpRequest(req, res, parsedBody) {
  const mcpServer = await createMcpServer({});
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    void transport.close().catch(() => undefined);
    void mcpServer.close().catch(() => undefined);
  };
  res.on("close", cleanup);
  res.on("finish", cleanup);

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * @param {{ token: string, port: number }} opts
 */
async function startHttpServer(opts) {
  const { token, port } = opts;

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      if (!isAllowedHost(host, port)) {
        sendJson(res, 403, { error: "Forbidden host" });
        return;
      }
      if (!isAllowedOrigin(req.headers.origin)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }

      const provided = readBearerToken(req);
      if (!provided || provided !== token) {
        res.writeHead(401, {
          "Content-Type": "application/json",
          "WWW-Authenticate": "Bearer",
        });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }

      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      if (url.pathname !== "/mcp") {
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      let parsedBody;
      if (req.method === "POST") {
        try {
          parsedBody = await readJsonBody(req);
        } catch {
          sendJson(res, 400, { error: "Invalid JSON body" });
          return;
        }
      }

      await handleMcpRequest(req, res, parsedBody);
    } catch (err) {
      console.error("[indiecut-mcp] request error", err);
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: "Internal server error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(undefined);
    });
  });

  httpServer = server;
  listeningPort = port;
  lastError = null;

  server.on("close", () => {
    clearPending("MCP server stopped");
  });

  return { port };
}

async function stopMcpServer() {
  const server = httpServer;
  httpServer = null;
  listeningPort = null;
  if (!server) return;
  clearPending("MCP server stopped");
  await new Promise((resolve) => {
    server.close(() => resolve(undefined));
  });
}

async function getMcpStatus() {
  const config = await loadMcpConfig();
  return {
    enabled: config.enabled,
    running: Boolean(httpServer && listeningPort != null),
    port: listeningPort ?? config.port,
    host: "127.0.0.1",
    url: `http://127.0.0.1:${listeningPort ?? config.port}/mcp`,
    token: config.token,
    error: lastError,
  };
}

/**
 * Apply config changes and start/stop the server to match `enabled`.
 * @param {Partial<{ enabled: boolean, port: number }>} patch
 */
async function applyMcpConfig(patch) {
  const current = await loadMcpConfig();
  const next = {
    ...current,
    ...patch,
    token: current.token || generateToken(),
  };
  if (
    typeof patch.port === "number" &&
    (patch.port < 1024 || patch.port > 65535 || !Number.isInteger(patch.port))
  ) {
    throw new Error("Port must be an integer between 1024 and 65535");
  }
  const saved = await saveMcpConfig(next);

  await stopMcpServer();
  lastError = null;

  if (!saved.enabled) {
    return getMcpStatus();
  }

  try {
    await startHttpServer({ token: saved.token, port: saved.port });
  } catch (err) {
    lastError =
      err instanceof Error
        ? err.message
        : `Failed to bind 127.0.0.1:${saved.port}`;
    console.error("[indiecut-mcp] failed to start", err);
  }
  return getMcpStatus();
}

async function regenerateMcpToken() {
  const current = await loadMcpConfig();
  const saved = await saveMcpConfig({
    ...current,
    token: generateToken(),
  });
  if (saved.enabled) {
    await stopMcpServer();
    try {
      await startHttpServer({ token: saved.token, port: saved.port });
      lastError = null;
    } catch (err) {
      lastError =
        err instanceof Error
          ? err.message
          : `Failed to bind 127.0.0.1:${saved.port}`;
    }
  }
  return getMcpStatus();
}

/**
 * Boot from disk prefs after app ready (no-op if disabled).
 */
async function bootMcpFromConfig() {
  const config = await loadMcpConfig();
  if (!config.enabled) {
    lastError = null;
    return getMcpStatus();
  }
  try {
    await stopMcpServer();
    await startHttpServer({ token: config.token, port: config.port });
    lastError = null;
  } catch (err) {
    lastError =
      err instanceof Error
        ? err.message
        : `Failed to bind 127.0.0.1:${config.port}`;
    console.error("[indiecut-mcp] boot failed", err);
  }
  return getMcpStatus();
}

module.exports = {
  DEFAULT_PORT,
  getMcpStatus,
  applyMcpConfig,
  regenerateMcpToken,
  bootMcpFromConfig,
  stopMcpServer,
};
