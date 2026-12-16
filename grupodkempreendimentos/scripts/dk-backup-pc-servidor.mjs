/**
 * Servidor backup nesta PC (CEO):
 * - Se estiver na rede DK (192.168.1.x), puxa o snapshot do almox de hora em hora.
 * - Guarda em C:\DK-BACKUP\almox\
 * - No login CEO online, o browser pede /api/push-nuvem e ESTE daemon sobe à nuvem
 *   (evita limite de body do Vercel no browser).
 *
 * Uso:
 *   node scripts/dk-backup-pc-servidor.mjs           # daemon (HTTP + loop horário)
 *   node scripts/dk-backup-pc-servidor.mjs --once    # só puxa agora e sai
 *   node scripts/dk-backup-pc-servidor.mjs --serve   # só HTTP (sem loop)
 */
import http from "http";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import os from "os";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const portalRoot = path.resolve(__dirname, "..");
const PORT = Number(process.env.DK_BACKUP_PC_PORT || 17850);
const ALMOX = String(process.env.DK_ALMOX_URL || "http://192.168.1.107:3000").replace(/\/$/, "");
const CLOUD = String(process.env.DK_CLOUD_SYNC_URL || "https://grupodkempreendimentos.com.br").replace(/\/$/, "");
const ROOT = process.env.DK_BACKUP_PC_DIR || "C:\\DK-BACKUP";
const DIR = path.join(ROOT, "almox");
const INDEX_FILE = path.join(DIR, "index.json");
const LOG_FILE = path.join(ROOT, "backup-pc.log");
const KEEP = Math.max(24, Number(process.env.DK_BACKUP_PC_KEEP || 168)); // ~7 dias horário

const args = new Set(process.argv.slice(2));
const ONCE = args.has("--once");
const SERVE_ONLY = args.has("--serve");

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
loadEnvFile(path.join(portalRoot, ".env.local"));
loadEnvFile(path.join(portalRoot, ".env.vercel.local"));
loadEnvFile(path.join(portalRoot, ".env.vercel.pull"));
loadEnvFile(path.join("C:\\DK-BACKUP", "dk-backup-pc.env"));

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(ROOT, { recursive: true });
    fs.appendFileSync(LOG_FILE, line + "\n", "utf8");
  } catch {
    /* ignore */
  }
}

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true });
}

function readIndex() {
  try {
    if (!fs.existsSync(INDEX_FILE)) return { items: [] };
    const j = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8"));
    return j && Array.isArray(j.items) ? j : { items: [] };
  } catch {
    return { items: [] };
  }
}

function writeIndex(idx) {
  ensureDir();
  const tmp = INDEX_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(idx, null, 2), "utf8");
  fs.renameSync(tmp, INDEX_FILE);
}

function localIps() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const list of Object.values(ifs || {})) {
    for (const row of list || []) {
      if (!row || row.internal) continue;
      if (row.family === "IPv4" || row.family === 4) out.push(String(row.address || ""));
    }
  }
  return out;
}

function naRedeDk() {
  return localIps().some((ip) => /^192\.168\.1\.\d+$/.test(ip));
}

function stampName(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    p(d.getMonth() + 1) +
    p(d.getDate()) +
    "-" +
    p(d.getHours()) +
    p(d.getMinutes()) +
    p(d.getSeconds())
  );
}

function countKeys(payload) {
  const counts = {};
  if (!payload || typeof payload !== "object") return counts;
  for (const [k, v] of Object.entries(payload)) {
    if (Array.isArray(v)) counts[k] = v.length;
    else if (v && typeof v === "object") counts[k] = Object.keys(v).length;
    else if (v != null) counts[k] = 1;
  }
  return counts;
}

async function fetchAlmoxSnapshot() {
  const url = `${ALMOX}/api/dk-cloud-snapshot?label=default`;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 600000);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "Accept-Encoding": "identity" },
      signal: ac.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, reason: `http_${res.status}`, detail: text.slice(0, 200) };
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return { ok: false, reason: "json_parse" };
    }
    const payload = body?.payload && typeof body.payload === "object" ? body.payload : null;
    if (!payload) return { ok: false, reason: "empty_payload" };
    return {
      ok: true,
      payload,
      updated_at: body.updated_at || body.revision || null,
      label: body.label || "default",
    };
  } finally {
    clearTimeout(t);
  }
}

function pruneOld(idx) {
  const items = [...idx.items].sort((a, b) => String(b.id).localeCompare(String(a.id)));
  const keep = items.slice(0, KEEP);
  const drop = items.slice(KEEP);
  for (const d of drop) {
    try {
      if (d.file) fs.unlinkSync(path.join(DIR, d.file));
    } catch {
      /* ignore */
    }
  }
  idx.items = keep;
  return idx;
}

async function puxarAgora(motivo = "manual") {
  if (!naRedeDk()) {
    const ips = localIps().join(", ") || "(nenhum)";
    log(`SKIP fora_rede_dk ips=${ips} motivo=${motivo}`);
    return { ok: false, reason: "fora_rede_dk", ips: localIps() };
  }
  log(`PULL start motivo=${motivo} almox=${ALMOX}`);
  const got = await fetchAlmoxSnapshot();
  if (!got.ok) {
    log(`PULL fail ${got.reason} ${got.detail || ""}`);
    return got;
  }
  ensureDir();
  const id = stampName();
  const file = `snapshot-${id}.json.gz`;
  const full = path.join(DIR, file);
  const envelope = {
    source: "almox-servidor",
    almox: ALMOX,
    pulledAt: new Date().toISOString(),
    updated_at: got.updated_at,
    label: got.label,
    payload: got.payload,
  };
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(envelope), "utf8"), { level: 9 });
  fs.writeFileSync(full, gz);
  const counts = countKeys(got.payload);
  const idx = readIndex();
  idx.items.push({
    id,
    file,
    pulledAt: envelope.pulledAt,
    updated_at: got.updated_at,
    bytes: gz.length,
    counts,
    enviadoNuvemAt: null,
    motivo,
  });
  pruneOld(idx);
  writeIndex(idx);
  log(`PULL ok id=${id} bytes=${gz.length} locacoes=${counts.dk_locacoes_cadastro || 0}`);
  return { ok: true, id, file, bytes: gz.length, counts, updated_at: got.updated_at };
}

function listPendentes() {
  const idx = readIndex();
  return idx.items.filter((x) => !x.enviadoNuvemAt).sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

function loadItemPayload(item) {
  const full = path.join(DIR, item.file);
  const gz = fs.readFileSync(full);
  const raw = zlib.gunzipSync(gz).toString("utf8");
  return JSON.parse(raw);
}

function marcarEnviado(id, meta = {}) {
  const idx = readIndex();
  const row = idx.items.find((x) => x.id === id);
  if (!row) return { ok: false, reason: "not_found" };
  row.enviadoNuvemAt = new Date().toISOString();
  row.envioMeta = meta || {};
  writeIndex(idx);
  return { ok: true, id, enviadoNuvemAt: row.enviadoNuvemAt };
}

const APPEND_UPLOAD_KEYS = [
  "dk_clientes_cadastro",
  "dk_veiculos_cadastro",
  "dk_locacoes_cadastro",
  "dk_funcionarios_access",
  "dk_manutencoes_cadastro",
  "dk_manutencoes_rapidas_v1",
  "dk_pagamentos_auditoria_v1",
  "dk_pagamentos_locacao_espelho_v1",
  "dk_financeiro_ceo_despesas_v1",
  "dk_financeiro_despesas_v1",
  "dk_financeiro_ceo_fontes_v1",
  "dk_financeiro_ceo_cartoes_v1",
  "dk_financeiro_ceo_situacao_pag_v1",
  "dk_portal_checklist_movimentacoes_v1",
  "dk_portal_setor_movimentacoes_v1",
  "dk_cliente_notificacoes",
  "dk_audit_log",
  "dk_portal_checklist_historico_v1",
  "dk_cliente_docs_v1",
  "dk_patrimonio_crlv_v1",
  "dk_documentos_deposito_v1",
];
const MAX_UPLOAD_BYTES = 1_800_000;

function byteLen(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function buildAppendOnlyChunks(localPayload) {
  const src = localPayload && typeof localPayload === "object" ? localPayload : {};
  const chunks = [];
  let current = {};
  let currentBytes = 64;

  function flush() {
    if (!Object.keys(current).length) return;
    chunks.push(current);
    current = {};
    currentBytes = 64;
  }

  function addPair(key, value) {
    const piece = { [key]: value };
    const n = byteLen(piece);
    if (n > MAX_UPLOAD_BYTES && Array.isArray(value)) {
      flush();
      let slice = [];
      let sliceBytes = 64;
      for (const item of value) {
        const itemBytes = byteLen(item) + 8;
        if (slice.length && sliceBytes + itemBytes > MAX_UPLOAD_BYTES) {
          chunks.push({ [key]: slice });
          slice = [];
          sliceBytes = 64;
        }
        slice.push(item);
        sliceBytes += itemBytes;
      }
      if (slice.length) chunks.push({ [key]: slice });
      return;
    }
    if (Object.keys(current).length && currentBytes + n > MAX_UPLOAD_BYTES) flush();
    current[key] = value;
    currentBytes += n;
  }

  for (const key of APPEND_UPLOAD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    const value = src[key];
    if (value == null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    addPair(key, value);
  }
  flush();
  return chunks;
}

async function fetchCloudRevision(authToken) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 60000);
  try {
    const r = await fetch(`${CLOUD}/api/dk-cloud-snapshot?label=default&nocache=${Date.now()}`, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        "X-DK-Portal-Token": authToken,
        Accept: "application/json",
        "X-DK-Client-Protocol": "20260913",
      },
      signal: ac.signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, reason: `get_http_${r.status}` };
    return {
      ok: true,
      revision: data.updated_at || data.revision || null,
      hasPayload: Boolean(data.payload),
    };
  } catch (e) {
    return { ok: false, reason: String(e && e.message) };
  } finally {
    clearTimeout(t);
  }
}

async function pushChunkToCloud(authToken, chunkPayload, updatedAt, baseRevision) {
  const bodyObj = {
    payload: chunkPayload,
    updated_at: updatedAt,
    mode: "append_only",
  };
  // Sem base_revision válida a API devolve 409 (revisao_conflito).
  if (baseRevision) bodyObj.base_revision = baseRevision;
  const body = JSON.stringify(bodyObj);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 150000);
  try {
    const r = await fetch(`${CLOUD}/api/dk-cloud-snapshot?nocache=${Date.now()}`, {
      method: "POST",
      signal: ac.signal,
      headers: {
        Authorization: `Bearer ${authToken}`,
        "X-DK-Portal-Token": authToken,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-DK-Client-Protocol": "20260913",
        "X-DK-Upload-Mode": "append_only",
      },
      body,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const detail =
        (data && (data.reason || data.error || data.message)) ||
        (typeof data === "object" ? JSON.stringify(data).slice(0, 200) : String(data || ""));
      return {
        ok: false,
        reason: `api_http_${r.status}`,
        detail,
        revision: data && (data.updated_at || data.revision),
        bytes: Buffer.byteLength(body, "utf8"),
      };
    }
    return {
      ok: true,
      revision: data.updated_at || data.revision || updatedAt,
      bytes: Buffer.byteLength(body, "utf8"),
    };
  } finally {
    clearTimeout(t);
  }
}

async function pushGzipToRedis(item) {
  const kvUrl = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
  const kvTok = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (!kvUrl || !kvTok) return { ok: false, reason: "redis_env_missing" };
  const full = path.join(DIR, item.file);
  const gz = fs.readFileSync(full);
  const b64 = gz.toString("base64");
  const meta = JSON.stringify({
    at: new Date().toISOString(),
    id: item.id,
    bytes: gz.length,
    pulledAt: item.pulledAt || null,
    updated_at: item.updated_at || null,
    counts: item.counts || null,
    source: "dk-backup-pc",
  });
  const setGz = await fetch(kvUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${kvTok}`, "Content-Type": "application/json" },
    body: JSON.stringify(["SET", "dk:portal:backup_pc:latest:gz", b64]),
  });
  const setMeta = await fetch(kvUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${kvTok}`, "Content-Type": "application/json" },
    body: JSON.stringify(["SET", "dk:portal:backup_pc:latest:meta", meta]),
  });
  const gzText = await setGz.text();
  const metaText = await setMeta.text();
  if (!setGz.ok || !/OK/i.test(gzText)) {
    return { ok: false, reason: "redis_set_gz_failed", detail: gzText.slice(0, 180), status: setGz.status };
  }
  if (!setMeta.ok || !/OK/i.test(metaText)) {
    return { ok: false, reason: "redis_set_meta_failed", detail: metaText.slice(0, 180), status: setMeta.status };
  }
  return { ok: true, via: "redis_backup_gz", bytes: gz.length, id: item.id };
}

async function pushPendenteParaNuvem(portalToken) {
  // Recarrega env do ficheiro local (token do almox / Vercel)
  loadEnvFile(path.join("C:\\DK-BACKUP", "dk-backup-pc.env"));

  const list = listPendentes();
  if (!list.length) return { ok: true, reason: "sem_pendentes", enviados: 0 };
  const item = list[0];
  const env = loadItemPayload(item);
  const payload = env.payload;
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "payload_invalido", id: item.id };
  }

  // 1) Caminho fiável: backup gzip completo no Redis (nuvem KV).
  // O snapshot oficial (~10MB) rebenta o limite do Redis/Vercel no merge append-only.
  log(`PUSH redis-gz start id=${item.id}`);
  const redisPush = await pushGzipToRedis(item);
  if (!redisPush.ok) {
    log(`PUSH redis-gz FAIL ${redisPush.reason} ${redisPush.detail || ""}`);
    return { ok: false, reason: redisPush.reason, detail: redisPush, id: item.id };
  }
  log(`PUSH redis-gz ok id=${item.id} bytes=${redisPush.bytes}`);

  // 2) Tentativa best-effort de fundir listas críticas no snapshot oficial (pode falhar).
  const tok = String(portalToken || "").trim();
  const service = String(
    process.env.DK_PORTAL_SYNC_TOKEN || process.env.DK_API_TOKEN || process.env.CRON_SECRET || ""
  ).trim();
  const authToken = tok || service;
  let official = { ok: false, reason: "skipped" };
  if (authToken) {
    try {
      const smallKeys = ["dk_funcionarios_access", "dk_clientes_cadastro", "dk_veiculos_cadastro", "dk_locacoes_cadastro"];
      const small = {};
      for (const k of smallKeys) {
        if (payload[k] != null) small[k] = payload[k];
      }
      const chunks = buildAppendOnlyChunks(small);
      const gotRev = await fetchCloudRevision(authToken);
      let baseRev = gotRev.ok ? gotRev.revision : null;
      let okChunks = 0;
      if (baseRev && chunks.length) {
        for (let i = 0; i < chunks.length; i++) {
          let u = await pushChunkToCloud(authToken, chunks[i], new Date().toISOString(), baseRev);
          if (!u.ok && /busy|conflito/i.test(String(u.detail || ""))) {
            await new Promise((r) => setTimeout(r, 8000));
            const fresh = await fetchCloudRevision(authToken);
            if (fresh.ok && fresh.revision) baseRev = fresh.revision;
            u = await pushChunkToCloud(authToken, chunks[i], new Date().toISOString(), baseRev);
          }
          if (u.ok) {
            okChunks += 1;
            baseRev = u.revision || baseRev;
          } else {
            log(`  oficial lote ${i + 1} skip ${u.reason} ${u.detail || ""}`);
            break;
          }
        }
      }
      official = { ok: okChunks > 0, okChunks, revision: baseRev };
      log(`PUSH oficial best-effort okChunks=${okChunks}`);
    } catch (e) {
      official = { ok: false, reason: String(e && e.message) };
      log(`PUSH oficial err ${official.reason}`);
    }
  }

  const marked = marcarEnviado(item.id, {
    via: "redis_backup_gz",
    bytes: redisPush.bytes,
    official,
  });
  // Marca também outros pendentes do mesmo conteúdo (mesma hora) para não reenviar o mesmo gz.
  for (const p of listPendentes()) {
    if (p.id !== item.id) marcarEnviado(p.id, { via: "redis_backup_gz_dup", of: item.id });
  }
  log(`PUSH ok id=${item.id} via=redis_backup_gz`);
  return {
    ok: true,
    enviados: 1,
    id: item.id,
    via: "redis_backup_gz",
    bytes: redisPush.bytes,
    official,
    marked,
  };
}

function cors(res, origin) {
  const o = String(origin || "");
  const ok =
    !o ||
    o === "https://grupodkempreendimentos.com.br" ||
    o === "https://www.grupodkempreendimentos.com.br" ||
    o.startsWith("http://127.0.0.1") ||
    o.startsWith("http://localhost") ||
    /\.vercel\.app$/i.test((() => {
      try {
        return new URL(o).hostname;
      } catch {
        return "";
      }
    })());
  if (ok && o) res.setHeader("Access-Control-Allow-Origin", o);
  else if (ok) res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-DK-Portal-Token, X-DK-Deploy-Channel"
  );
  res.setHeader("Access-Control-Allow-Credentials", "true");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > 32 * 1024 * 1024) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function createServer() {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin || "";
    cors(res, origin);
    const u = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (req.method === "GET" && (p === "/" || p === "/status" || p === "/api/status")) {
        const pend = listPendentes();
        sendJson(res, 200, {
          ok: true,
          service: "dk-backup-pc",
          redeDk: naRedeDk(),
          ips: localIps(),
          almox: ALMOX,
          dir: DIR,
          pendentes: pend.length,
          ultimo: readIndex().items.slice(-1)[0] || null,
        });
        return;
      }

      if (req.method === "GET" && p === "/api/pendentes") {
        const list = listPendentes().map((x) => ({
          id: x.id,
          pulledAt: x.pulledAt,
          updated_at: x.updated_at,
          bytes: x.bytes,
          counts: x.counts,
        }));
        sendJson(res, 200, { ok: true, pendentes: list });
        return;
      }

      if (req.method === "GET" && p === "/api/pendente-mais-recente") {
        const list = listPendentes();
        if (!list.length) {
          sendJson(res, 200, { ok: true, has: false, reason: "none" });
          return;
        }
        const item = list[0];
        const env = loadItemPayload(item);
        sendJson(res, 200, {
          ok: true,
          has: true,
          id: item.id,
          pulledAt: item.pulledAt,
          updated_at: env.updated_at || item.updated_at,
          counts: item.counts,
          payload: env.payload,
        });
        return;
      }

      if (req.method === "GET" && p.startsWith("/api/item/")) {
        const id = decodeURIComponent(p.slice("/api/item/".length));
        const item = readIndex().items.find((x) => x.id === id);
        if (!item) {
          sendJson(res, 404, { ok: false, reason: "not_found" });
          return;
        }
        const env = loadItemPayload(item);
        sendJson(res, 200, {
          ok: true,
          id: item.id,
          pulledAt: item.pulledAt,
          updated_at: env.updated_at || item.updated_at,
          enviadoNuvemAt: item.enviadoNuvemAt || null,
          counts: item.counts,
          payload: env.payload,
        });
        return;
      }

      if (req.method === "POST" && p === "/api/marcar-enviado") {
        const body = await readBody(req);
        const id = String(body.id || "").trim();
        if (!id) {
          sendJson(res, 400, { ok: false, reason: "id_required" });
          return;
        }
        sendJson(res, 200, marcarEnviado(id, body.meta || {}));
        return;
      }

      if (req.method === "POST" && p === "/api/puxar-agora") {
        const r = await puxarAgora("api");
        sendJson(res, r.ok ? 200 : 503, r);
        return;
      }

      if (req.method === "POST" && p === "/api/push-nuvem") {
        const body = await readBody(req);
        const auth =
          String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim() ||
          String(req.headers["x-dk-portal-token"] || "").trim() ||
          String(body.token || "").trim();
        const r = await pushPendenteParaNuvem(auth);
        sendJson(res, r.ok ? 200 : 502, r);
        return;
      }

      sendJson(res, 404, { ok: false, reason: "not_found" });
    } catch (e) {
      log(`HTTP err ${e && e.message}`);
      sendJson(res, 500, { ok: false, reason: String(e && e.message ? e.message : e) });
    }
  });
}

function msUntilNextHour() {
  const n = new Date();
  const next = new Date(n);
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  return Math.max(5000, next.getTime() - n.getTime());
}

async function main() {
  ensureDir();
  if (ONCE) {
    const r = await puxarAgora("once");
    process.exit(r.ok ? 0 : 1);
  }

  const server = createServer();
  await new Promise((resolve) => {
    server.listen(PORT, "127.0.0.1", resolve);
  });
  log(`LISTEN 127.0.0.1:${PORT} redeDk=${naRedeDk()} dir=${DIR}`);

  if (!SERVE_ONLY) {
    // puxa na arrancada se rede DK
    puxarAgora("boot").catch((e) => log(`boot pull err ${e && e.message}`));
    const loop = async () => {
      const wait = msUntilNextHour();
      log(`NEXT_PULL_IN_MS=${wait}`);
      setTimeout(async () => {
        try {
          await puxarAgora("hora");
        } catch (e) {
          log(`hora pull err ${e && e.message}`);
        }
        loop();
      }, wait);
    };
    loop();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
