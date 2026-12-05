const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { app } = require("electron");

const DEFAULT_PORT = 41234;

/**
 * @typedef {{ enabled: boolean, port: number, token: string }} McpConfig
 */

function configPath() {
  return path.join(app.getPath("userData"), "mcp-server.json");
}

function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * @param {Partial<McpConfig>} raw
 * @returns {McpConfig}
 */
function normalize(raw) {
  const port =
    typeof raw.port === "number" &&
    Number.isInteger(raw.port) &&
    raw.port >= 1024 &&
    raw.port <= 65535
      ? raw.port
      : DEFAULT_PORT;
  const token =
    typeof raw.token === "string" && raw.token.length >= 32
      ? raw.token
      : generateToken();
  return {
    enabled: Boolean(raw.enabled),
    port,
    token,
  };
}

/**
 * @returns {McpConfig}
 */
function loadMcpConfigSync() {
  try {
    const text = fs.readFileSync(configPath(), "utf8");
    return normalize(JSON.parse(text));
  } catch {
    return normalize({ enabled: false, port: DEFAULT_PORT, token: "" });
  }
}

/**
 * @returns {Promise<McpConfig>}
 */
async function loadMcpConfig() {
  try {
    const text = await fsp.readFile(configPath(), "utf8");
    return normalize(JSON.parse(text));
  } catch {
    return normalize({ enabled: false, port: DEFAULT_PORT, token: "" });
  }
}

/**
 * @param {McpConfig} config
 */
async function saveMcpConfig(config) {
  const next = normalize(config);
  await fsp.mkdir(path.dirname(configPath()), { recursive: true });
  await fsp.writeFile(configPath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

module.exports = {
  DEFAULT_PORT,
  generateToken,
  loadMcpConfigSync,
  loadMcpConfig,
  saveMcpConfig,
  normalize,
};
