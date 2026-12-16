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

async function pushPendenteParaNuvem(portalToken) {
  const list = listPendentes();
  if (!list.length) return { ok: true, reason: "sem_pendentes", enviados: 0 };
  const item = list[0];
  const env = loadItemPayload(item);
  const payload = env.payload;
  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "payload_invalido", id: item.id };
  }

  let neverLose;
  try {
    neverLose = require("../lib/dk-append-only-merge.cjs").neverLoseCadastroPayload;
  } catch (e) {
    return { ok: false, reason: "merge_lib", detail: String(e && e.message) };
  }

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const tok = String(portalToken || "").trim();
  const service =
    String(process.env.DK_PORTAL_SYNC_TOKEN || process.env.DK_API_TOKEN || process.env.CRON_SECRET || "").trim();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
    headers["X-DK-Portal-Token"] = tok;
  } else if (service) {
    headers.Authorization = `Bearer ${service}`;
    headers["X-DK-Portal-Token"] = service;
    headers["x-dk-backup-secret"] = service;
  } else {
    return { ok: false, reason: "sem_token" };
  }

  // 1) Lê revisão atual na nuvem
  let existingPayload = {};
  let baseRevision = null;
  try {
    const g = await fetch(`${CLOUD}/api/dk-cloud-snapshot?label=default`, { headers });
    const gj = await g.json().catch(() => ({}));
    if (g.ok && gj && gj.payload && typeof gj.payload === "object") {
      existingPayload = gj.payload;
      baseRevision = gj.updated_at || gj.revision || null;
    }
  } catch (e) {
    log(`push get nuvem err ${e && e.message}`);
  }

  const merged = neverLose(existingPayload, payload);
  const updated_at = new Date().toISOString();

  // Preferência: upsert direto no Supabase (evita limite ~4.5MB do Vercel).
  const supaUrl = String(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      "https://ppxtwqvzgujllfzarpuz.supabase.co"
  ).replace(/\/$/, "");
  const supaKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (supaUrl && supaKey) {
    try {
      const corpo = JSON.stringify({
        label: "default",
        payload: merged,
        updated_at,
      });
      const res = await fetch(`${supaUrl}/rest/v1/dk_cloud_snapshots?on_conflict=label`, {
        method: "POST",
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: corpo,
      });
      if (res.ok) {
        const marked = marcarEnviado(item.id, { revision: updated_at, via: "supabase_direct" });
        log(`PUSH ok id=${item.id} via=supabase_direct bytes=${corpo.length}`);
        return { ok: true, enviados: 1, id: item.id, via: "supabase_direct", marked, revision: updated_at };
      }
      const detail = await res.text().catch(() => "");
      log(`PUSH supabase_fail ${res.status} ${detail.slice(0, 180)}`);
    } catch (e) {
      log(`PUSH supabase_err ${e && e.message}`);
    }
  }

  // Fallback HTTP portal (pode falhar se payload grande)
  const tryBodies = [
    {
      url: `${CLOUD}/api/dk-backup-pc-import`,
      body: {
        payload: merged,
        updated_at,
        backupId: item.id,
        pulledAt: item.pulledAt || env.pulledAt || null,
      },
    },
    {
      url: `${CLOUD}/api/dk-cloud-snapshot`,
      body: {
        label: "default",
        payload: merged,
        updated_at,
        base_revision: baseRevision,
        source: "dk-backup-pc",
      },
    },
  ];

  let lastFail = null;
  for (const t of tryBodies) {
    try {
      const res = await fetch(t.url, {
        method: "POST",
        headers,
        body: JSON.stringify(t.body),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && (j.ok === true || j.success === true)) {
        const marked = marcarEnviado(item.id, {
          revision: j.revision || j.updated_at || updated_at,
          via: t.url,
        });
        log(`PUSH ok id=${item.id} via=${t.url}`);
        return { ok: true, enviados: 1, id: item.id, via: t.url, marked };
      }
      lastFail = { status: res.status, reason: j.reason || j.error || `http_${res.status}`, via: t.url };
      log(`PUSH fail ${JSON.stringify(lastFail)}`);
    } catch (e) {
      lastFail = { reason: String(e && e.message), via: t.url };
      log(`PUSH err ${JSON.stringify(lastFail)}`);
    }
  }
  return { ok: false, reason: "push_failed", detail: lastFail, id: item.id };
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
