/**
 * Snapshot oficial da rede interna (servidor almoxarifado).
 * Fonte local: ficheiro JSON + espelho opcional no Redis local.
 * Clientes LAN usam /api/dk-cloud-snapshot neste servidor — sem nuvem.
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const DATA_DIR = process.env.DK_LOCAL_DATA_DIR || "C:\\DK-SERVER\\data";
const SNAPSHOT_FILE = path.join(DATA_DIR, "snapshot-default.json");
const REDIS_KEY = "dk:portal:cloud_snapshot:v1";
const REDIS_CLI = process.env.DK_REDIS_CLI || "C:\\DK-SERVER\\Redis\\redis-cli.exe";

function ensureDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    /* ignore */
  }
}

/** Cache em memória: evita reler/parsear ~7MB a cada /api/cadastro-*. */
let memoryStore = null;
let memoryMtimeMs = 0;

function readFileStore() {
  try {
    if (!fs.existsSync(SNAPSHOT_FILE)) {
      memoryStore = null;
      memoryMtimeMs = 0;
      return null;
    }
    const st = fs.statSync(SNAPSHOT_FILE);
    const mtimeMs = Number(st.mtimeMs) || 0;
    if (memoryStore && memoryMtimeMs === mtimeMs) {
      return memoryStore;
    }
    const raw = fs.readFileSync(SNAPSHOT_FILE, "utf8");
    const row = JSON.parse(raw);
    if (!row || typeof row !== "object") return null;
    if (!row.payload || typeof row.payload !== "object") return null;
    const normalized = {
      label: row.label || "default",
      payload: row.payload,
      updated_at: row.updated_at || null,
    };
    memoryStore = normalized;
    memoryMtimeMs = mtimeMs;
    return normalized;
  } catch {
    return null;
  }
}

function writeFileStore(row) {
  ensureDir();
  const out = {
    label: "default",
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
  const tmp = SNAPSHOT_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, SNAPSHOT_FILE);
  try {
    const st = fs.statSync(SNAPSHOT_FILE);
    memoryStore = out;
    memoryMtimeMs = Number(st.mtimeMs) || Date.now();
  } catch {
    memoryStore = out;
    memoryMtimeMs = Date.now();
  }
  return out;
}

function redisCli(args) {
  if (!fs.existsSync(REDIS_CLI)) return null;
  try {
    const r = spawnSync(REDIS_CLI, args, { encoding: "utf8", windowsHide: true, timeout: 8000 });
    if (r.status !== 0) return null;
    return String(r.stdout || "").trim();
  } catch {
    return null;
  }
}

function mirrorToLocalRedis(row) {
  const json = JSON.stringify({
    label: "default",
    payload: row.payload,
    updated_at: row.updated_at,
  });
  redisCli(["SET", REDIS_KEY, json]);
  if (row.updated_at) redisCli(["SET", `${REDIS_KEY}:rev`, String(row.updated_at)]);
}

function readStore() {
  return readFileStore();
}

function writeStore(payload, updatedAt) {
  const row = writeFileStore({
    payload,
    updated_at: updatedAt || new Date().toISOString(),
  });
  try {
    mirrorToLocalRedis(row);
  } catch {
    /* ignore */
  }
  return row;
}

function mergePayload(localPayload, incomingPayload) {
  const base = localPayload && typeof localPayload === "object" ? { ...localPayload } : {};
  const inc = incomingPayload && typeof incomingPayload === "object" ? incomingPayload : {};
  for (const [k, v] of Object.entries(inc)) {
    if (v === undefined) continue;
    base[k] = v;
  }
  return base;
}

function handleOptions(res) {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel, X-DK-Client-Protocol, X-DK-User-Active",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end();
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  });
  res.end(data);
}

function handleGet(res, query) {
  const row = readStore();
  if (query && String(query.meta || "") === "1") {
    return sendJson(res, 200, {
      ok: true,
      success: true,
      label: "default",
      revision: row && row.updated_at ? row.updated_at : null,
      updated_at: row && row.updated_at ? row.updated_at : null,
      source: "local",
      has_payload: Boolean(row && row.payload),
    });
  }
  if (!row) {
    return sendJson(res, 200, {
      ok: true,
      success: true,
      label: "default",
      payload: null,
      revision: null,
      updated_at: null,
      source: "local",
    });
  }
  return sendJson(res, 200, {
    ok: true,
    success: true,
    label: "default",
    payload: row.payload,
    revision: row.updated_at,
    updated_at: row.updated_at,
    source: "local",
  });
}

function handlePost(req, res, body) {
  const incoming = body && typeof body === "object" ? body : {};
  const local = readStore();
  const baseRev = String(incoming.base_revision || "").trim();
  if (baseRev && local && local.updated_at && baseRev !== String(local.updated_at)) {
    return sendJson(res, 409, {
      ok: false,
      success: false,
      reason: "revision_conflict",
      revision: local.updated_at,
      updated_at: local.updated_at,
      message: "Outro posto já gravou. Carregue do servidor e tente de novo.",
    });
  }

  let payload = local && local.payload ? { ...local.payload } : {};
  if (incoming.payload && typeof incoming.payload === "object") {
    payload = mergePayload(payload, incoming.payload);
  }
  if (incoming.chave && incoming.registro != null) {
    payload[String(incoming.chave)] = incoming.registro;
  }

  const storedAt = String(incoming.updated_at || new Date().toISOString());
  const row = writeStore(payload, storedAt);
  return sendJson(res, 200, {
    ok: true,
    success: true,
    label: "default",
    revision: row.updated_at,
    updated_at: row.updated_at,
    source: "local",
    redisOk: true,
    supaOk: true,
    confirmed: true,
  });
}

module.exports = {
  DATA_DIR,
  SNAPSHOT_FILE,
  REDIS_KEY,
  readStore,
  writeStore,
  handleOptions,
  handleGet,
  handlePost,
};
