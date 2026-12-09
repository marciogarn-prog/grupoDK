/**
 * Sincronização horária: só o servidor almoxarifado fala com a nuvem.
 * 1) Puxa snapshot da nuvem (Redis Upstash e/ou API oficial)
 * 2) Funde com o snapshot local (LAN)
 * 3) Publica o resultado na nuvem (atraso máximo ~1h fora da rede)
 *
 * Agendar: schtasks DK-Sync-Hora-Nuvem (já criado)
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const logFile = path.join("C:\\DK-SERVER", "sync-hora-nuvem.log");
const dataDir = process.env.DK_LOCAL_DATA_DIR || "C:\\DK-SERVER\\data";
const snapshotFile = path.join(dataDir, "snapshot-default.json");
const REDIS_KEY = "dk:portal:cloud_snapshot:v1";

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(logFile, line + "\n", "utf8");
  } catch {
    /* ignore */
  }
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k && process.env[k] == null) process.env[k] = v;
  }
}

loadEnvFile(path.join("C:\\DK-SERVER", "dk-local.env"));
loadEnvFile(path.join(root, ".env.local"));
loadEnvFile(path.join(root, ".env.vercel.pull"));

const officialBase = String(process.env.DK_CLOUD_SYNC_URL || "https://grupodkempreendimentos.com.br").replace(
  /\/$/,
  ""
);
const token = String(process.env.DK_PORTAL_SYNC_TOKEN || process.env.DK_API_TOKEN || "").trim();
const kvUrl = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
const kvToken = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();

function ensureDir() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    /* ignore */
  }
}

function readLocal() {
  try {
    if (!fs.existsSync(snapshotFile)) return null;
    const row = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
    if (!row || typeof row.payload !== "object" || !row.payload) return null;
    return {
      label: row.label || "default",
      payload: row.payload,
      updated_at: row.updated_at || null,
    };
  } catch {
    return null;
  }
}

function writeLocal(row) {
  ensureDir();
  const out = {
    label: "default",
    payload: row.payload || {},
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
  const tmp = snapshotFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, snapshotFile);
  return out;
}

function mergePayload(a, b, preferB) {
  const out = { ...(a && typeof a === "object" ? a : {}) };
  const src = b && typeof b === "object" ? b : {};
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue;
    if (preferB || out[k] === undefined) out[k] = v;
  }
  return out;
}

function newerIso(a, b) {
  const ta = Date.parse(String(a || ""));
  const tb = Date.parse(String(b || ""));
  if (!Number.isFinite(ta)) return false;
  if (!Number.isFinite(tb)) return true;
  return ta >= tb;
}

async function kvCommand(command) {
  if (!kvUrl || !kvToken) return { ok: false, reason: "kv_missing" };
  const r = await fetch(`${kvUrl}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kvToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  const text = await r.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!r.ok) return { ok: false, reason: `kv_http_${r.status}`, data };
  return { ok: true, data };
}

function parseRedisRow(raw) {
  if (raw == null) return null;
  let row = raw;
  if (typeof raw === "string") {
    try {
      row = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (row && typeof row === "object" && row.result != null && typeof row.result === "string") {
    try {
      row = JSON.parse(row.result);
    } catch {
      /* keep */
    }
  }
  if (!row || typeof row !== "object" || !row.payload || typeof row.payload !== "object") return null;
  return {
    label: row.label || "default",
    payload: row.payload,
    updated_at: row.updated_at || null,
  };
}

async function pullFromUpstash() {
  const got = await kvCommand(["GET", REDIS_KEY]);
  if (!got.ok) return got;
  const result = got.data && Object.prototype.hasOwnProperty.call(got.data, "result") ? got.data.result : got.data;
  const row = parseRedisRow(result);
  if (!row) return { ok: false, reason: "kv_empty" };
  return { ok: true, row, source: "upstash" };
}

async function pushToUpstash(row) {
  const json = JSON.stringify({
    label: "default",
    payload: row.payload,
    updated_at: row.updated_at,
  });
  const set = await kvCommand(["SET", REDIS_KEY, json]);
  if (!set.ok) return set;
  await kvCommand(["SET", `${REDIS_KEY}:rev`, String(row.updated_at || "")]);
  return { ok: true, source: "upstash" };
}

function withTimeout(ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, clear: () => clearTimeout(t) };
}

async function pullFromOfficialApi() {
  if (!token) return { ok: false, reason: "token_missing" };
  const url = `${officialBase}/api/dk-cloud-snapshot?nocache=${Date.now()}`;
  const to = withTimeout(45000);
  try {
    const r = await fetch(url, {
      method: "GET",
      signal: to.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "X-DK-Client-Protocol": "20260913",
      },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, reason: `api_http_${r.status}`, detail: data && data.reason };
    if (!data || !data.payload || typeof data.payload !== "object") {
      return { ok: false, reason: "api_empty", revision: data && data.updated_at };
    }
    return {
      ok: true,
      row: {
        label: "default",
        payload: data.payload,
        updated_at: data.updated_at || data.revision || null,
      },
      source: "api",
    };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "api_timeout" : String(e && e.message ? e.message : e) };
  } finally {
    to.clear();
  }
}

async function pushToOfficialApi(row) {
  if (!token) return { ok: false, reason: "token_missing" };
  const url = `${officialBase}/api/dk-cloud-snapshot?nocache=${Date.now()}`;
  const to = withTimeout(60000);
  try {
    const r = await fetch(url, {
      method: "POST",
      signal: to.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-DK-Client-Protocol": "20260913",
      },
      body: JSON.stringify({
        payload: row.payload,
        updated_at: row.updated_at,
        base_revision: row.updated_at,
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, reason: `api_http_${r.status}`, detail: data && data.reason };
    return { ok: true, source: "api", data };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "api_timeout" : String(e && e.message ? e.message : e) };
  } finally {
    to.clear();
  }
}

async function pingLocal() {
  const local = String(process.env.DK_SERVIDOR_LOCAL || "http://127.0.0.1:3000").replace(/\/$/, "");
  const r = await fetch(local + "/");
  return r.ok;
}

async function main() {
  log("INICIO sync horário servidor → nuvem");
  try {
    const localOk = await pingLocal();
    log(localOk ? "portal local OK" : "portal local indisponível");
  } catch (e) {
    log("portal local erro: " + (e && e.message ? e.message : e));
  }

  let cloud = null;
  if (kvUrl && kvToken) {
    try {
      const p = await pullFromUpstash();
      log("upstash GET: " + (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason));
      if (p.ok) cloud = p.row;
    } catch (e) {
      log("upstash GET erro: " + (e && e.message ? e.message : e));
    }
  } else {
    log("AVISO: sem KV_REST_API_* — pulando Redis nuvem");
  }

  if (!cloud && token) {
    try {
      const p = await pullFromOfficialApi();
      log("api GET: " + (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason + (p.detail ? " " + p.detail : "")));
      if (p.ok) cloud = p.row;
    } catch (e) {
      log("api GET erro: " + (e && e.message ? e.message : e));
    }
  } else if (!token) {
    log("AVISO: sem DK_PORTAL_SYNC_TOKEN — API oficial só via Redis se disponível");
  }

  const local = readLocal();
  log("local: " + (local ? "ok rev=" + local.updated_at : "vazio"));

  let mergedPayload = {};
  let mergedAt = new Date().toISOString();

  if (!local && cloud) {
    mergedPayload = cloud.payload;
    mergedAt = cloud.updated_at || mergedAt;
    log("merge: só nuvem → local");
  } else if (local && !cloud) {
    mergedPayload = local.payload;
    mergedAt = local.updated_at || mergedAt;
    log("merge: só local → nuvem");
  } else if (local && cloud) {
    const localNewer = newerIso(local.updated_at, cloud.updated_at);
    if (localNewer) {
      mergedPayload = mergePayload(cloud.payload, local.payload, true);
      mergedAt = local.updated_at || mergedAt;
      log("merge: local mais novo (prevalece) + completa com nuvem");
    } else {
      mergedPayload = mergePayload(local.payload, cloud.payload, true);
      mergedAt = cloud.updated_at || mergedAt;
      log("merge: nuvem mais nova (prevalece) + completa com local");
    }
  } else {
    log("nada para sincronizar (local e nuvem vazios)");
    log("FIM sync horário");
    return;
  }

  const saved = writeLocal({ payload: mergedPayload, updated_at: mergedAt });
  log("local gravado rev=" + saved.updated_at + " keys=" + Object.keys(saved.payload || {}).length);

  if (kvUrl && kvToken) {
    try {
      const u = await pushToUpstash(saved);
      log("upstash SET: " + (u.ok ? "ok" : u.reason));
    } catch (e) {
      log("upstash SET erro: " + (e && e.message ? e.message : e));
    }
  }

  if (token) {
    try {
      const u = await pushToOfficialApi(saved);
      log("api POST: " + (u.ok ? "ok" : u.reason + (u.detail ? " " + u.detail : "")));
    } catch (e) {
      log("api POST erro: " + (e && e.message ? e.message : e));
    }
  }

  log("FIM sync horário");
}

main().catch((e) => {
  log("FATAL " + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
});
