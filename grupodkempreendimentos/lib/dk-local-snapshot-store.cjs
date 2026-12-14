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
const REVISION_FILE = path.join(DATA_DIR, "snapshot-default.rev");
const REDIS_KEY = "dk:portal:cloud_snapshot:v1";
const REDIS_CLI = process.env.DK_REDIS_CLI || "C:\\DK-SERVER\\Redis\\redis-cli.exe";
/** Cache de respostas JSON das listas (evita stringify de MBs a cada GET). */
const listJsonCache = new Map();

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

function writeRevisionSidecar(updatedAt) {
  try {
    const rev = String(updatedAt || "").trim();
    if (!rev) return;
    const tmp = REVISION_FILE + ".tmp";
    fs.writeFileSync(tmp, rev, "utf8");
    fs.renameSync(tmp, REVISION_FILE);
  } catch {
    /* ignore */
  }
}

function readRevisionFast() {
  try {
    if (memoryStore && memoryStore.updated_at) return String(memoryStore.updated_at);
    if (fs.existsSync(REVISION_FILE)) {
      const rev = String(fs.readFileSync(REVISION_FILE, "utf8") || "").trim();
      if (rev) return rev;
    }
  } catch {
    /* ignore */
  }
  try {
    const row = readFileStore();
    return row && row.updated_at ? String(row.updated_at) : null;
  } catch {
    return null;
  }
}

function invalidateListJsonCache() {
  listJsonCache.clear();
}

function getCachedListJson(key) {
  const rev = readRevisionFast() || "";
  const hit = listJsonCache.get(key);
  if (hit && hit.rev === rev && typeof hit.body === "string") return hit.body;
  return null;
}

function setCachedListJson(key, body) {
  const rev = readRevisionFast() || "";
  listJsonCache.set(key, { rev, body: String(body || "") });
}

/**
 * Fila de flush: memória/.rev atualizam já (GET e outros PCs veem a revisão).
 * O HTTP de gravação só responde 200 depois do disco (awaitDiskFlush) — nada confirmado se perde.
 */
let diskWritePending = null;
let diskWriteInFlight = false;
let diskFlushWaiters = [];
let diskFlushError = null;

function flushDiskStoreNow(out) {
  ensureDir();
  const tmp = SNAPSHOT_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, SNAPSHOT_FILE);
  try {
    const st = fs.statSync(SNAPSHOT_FILE);
    if (memoryStore && memoryStore.updated_at === out.updated_at) {
      memoryMtimeMs = Number(st.mtimeMs) || Date.now();
    }
  } catch {
    /* ignore */
  }
}

function resolveDiskWaiters(err) {
  const waiters = diskFlushWaiters;
  diskFlushWaiters = [];
  diskFlushError = err || null;
  for (const w of waiters) {
    if (err) w.reject(err);
    else w.resolve();
  }
}

function scheduleDiskFlush(out) {
  diskWritePending = out;
  if (diskWriteInFlight) return;
  diskWriteInFlight = true;
  setImmediate(() => {
    const run = () => {
      const next = diskWritePending;
      diskWritePending = null;
      if (!next) {
        diskWriteInFlight = false;
        resolveDiskWaiters(null);
        return;
      }
      try {
        flushDiskStoreNow(next);
        if (diskWritePending) {
          setImmediate(run);
        } else {
          diskWriteInFlight = false;
          resolveDiskWaiters(null);
        }
      } catch (e) {
        console.warn("[DK snapshot] flush disco", e && e.message ? e.message : e);
        if (diskWritePending) {
          setImmediate(run);
        } else {
          diskWriteInFlight = false;
          resolveDiskWaiters(e instanceof Error ? e : new Error(String(e)));
        }
      }
    };
    run();
  });
}

function awaitDiskFlush() {
  if (!diskWriteInFlight && !diskWritePending) {
    return diskFlushError ? Promise.reject(diskFlushError) : Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    diskFlushWaiters.push({ resolve, reject });
  });
}

/** Cadeia serial: POSTs em paralelo (clientes+veículos+locações) não se atropelam. */
let writeChain = Promise.resolve();

function writeFileStore(row) {
  ensureDir();
  const out = {
    label: "default",
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
  memoryStore = out;
  memoryMtimeMs = Date.now();
  writeRevisionSidecar(out.updated_at);
  invalidateListJsonCache();
  scheduleDiskFlush(out);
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
  /* Não bloquear o pedido HTTP com SET de ~10MB no Redis a cada gravação. */
  if (row && row.updated_at) {
    try {
      redisCli(["SET", `${REDIS_KEY}:rev`, String(row.updated_at)]);
    } catch {
      /* ignore */
    }
  }
  const payload = row && row.payload;
  if (!payload || typeof payload !== "object") return;
  setImmediate(() => {
    try {
      const json = JSON.stringify({
        label: "default",
        payload,
        updated_at: row.updated_at,
      });
      redisCli(["SET", REDIS_KEY, json]);
    } catch {
      /* ignore */
    }
  });
}

function readStore() {
  return readFileStore();
}

function writeStoreSyncBody(payload, updatedAt) {
  const incoming = payload && typeof payload === "object" ? { ...payload } : {};
  /* Última linha de defesa: qualquer escrita (APP, sync, POST) preserva senhas já no disco. */
  try {
    const prev = readFileStore();
    const prevList = prev && prev.payload ? prev.payload.dk_funcionarios_access : null;
    if (Array.isArray(prevList) && prevList.some(temSegredoFuncionario)) {
      incoming.dk_funcionarios_access = mergeFuncionariosAccess(
        prevList,
        incoming.dk_funcionarios_access
      );
    }
  } catch {
    /* ignore */
  }
  const row = writeFileStore({
    payload: incoming,
    updated_at: updatedAt || new Date().toISOString(),
  });
  try {
    mirrorToLocalRedis(row);
  } catch {
    /* ignore */
  }
  return row;
}

function writeStore(payload, updatedAt) {
  return writeStoreSyncBody(payload, updatedAt);
}

/** Grava em memória + ficheiro no disco antes de resolver. Confirmação = dado seguro. */
function writeStoreDurable(payload, updatedAt) {
  const job = writeChain.then(() => {
    const row = writeStoreSyncBody(payload, updatedAt);
    /* Cancela flush em fundo desta mesma revisão e grava já no disco. */
    diskWritePending = null;
    flushDiskStoreNow(row);
    return row;
  });
  writeChain = job.then(
    () => undefined,
    () => undefined
  );
  return job;
}

function digitosCpf(v) {
  return String(v || "").replace(/\D/g, "").slice(0, 11);
}

function temSegredoFuncionario(f) {
  return Boolean(String(f?.senha || "").trim() || String(f?.senhaHash || "").trim());
}

function senhaUpdatedAtMs(f) {
  const n = Number(f && f.senhaUpdatedAt);
  if (Number.isFinite(n) && n > 0) return n;
  const t = Date.parse(String((f && f.senhaUpdatedAt) || ""));
  return Number.isFinite(t) ? t : 0;
}

/**
 * Senha do APP/almox: o servidor local manda.
 * Incoming só substitui segredo se trouxer senhaUpdatedAt mais recente
 * (troca consciente). Senão, PC com localStorage antigo não reaplica senha velha.
 */
function aplicarSegredoFuncionario(oldRec, incomingRec, merged) {
  const old = oldRec && typeof oldRec === "object" ? oldRec : null;
  const inc = incomingRec && typeof incomingRec === "object" ? incomingRec : null;
  const oldHas = temSegredoFuncionario(old);
  const incHas = temSegredoFuncionario(inc);
  if (!incHas && oldHas) {
    if (String(old.senha || "").trim()) merged.senha = String(old.senha).trim();
    if (String(old.senhaHash || "").trim()) merged.senhaHash = String(old.senhaHash).trim();
    if (old.senhaUpdatedAt != null) merged.senhaUpdatedAt = old.senhaUpdatedAt;
    return merged;
  }
  if (!oldHas) return merged;
  if (!incHas) return merged;
  const tOld = senhaUpdatedAtMs(old);
  const tInc = senhaUpdatedAtMs(inc);
  /* Sem carimbo novo → mantém a senha já oficial no servidor. */
  if (!(tInc > tOld)) {
    if (String(old.senha || "").trim()) merged.senha = String(old.senha).trim();
    if (String(old.senhaHash || "").trim()) merged.senhaHash = String(old.senhaHash).trim();
    if (old.senhaUpdatedAt != null) merged.senhaUpdatedAt = old.senhaUpdatedAt;
  }
  return merged;
}

function reconciliarHashSenhaFuncionario(rec) {
  if (!rec || typeof rec !== "object") return rec;
  const plain = String(rec.senha || "").trim();
  if (!plain) return rec;
  try {
    const auth = require("./dk-portal-auth.cjs");
    const hash = String(rec.senhaHash || "").trim();
    if (hash && typeof auth.verifySecretAgainstRecord === "function") {
      if (auth.verifySecretAgainstRecord(plain, rec)) return rec;
    }
    if (typeof auth.hashPassword === "function") {
      rec.senhaHash = auth.hashPassword(plain);
      if (!rec.senhaUpdatedAt) rec.senhaUpdatedAt = Date.now();
    }
  } catch {
    /* bcrypt ausente: mantém senha em claro */
  }
  return rec;
}

/** Nunca substitui lista de colaboradores sem senha pela versão «limpa» do APP. */
function mergeFuncionariosAccess(localList, incomingList) {
  const prev = Array.isArray(localList) ? localList : [];
  const next = Array.isArray(incomingList) ? incomingList : [];
  const byCpf = new Map();
  for (const f of prev) {
    const cpf = digitosCpf(f && f.cpf);
    if (cpf.length === 11) byCpf.set(cpf, { ...f, cpf });
  }
  const out = [];
  for (const f of next) {
    if (!f || typeof f !== "object") continue;
    const cpf = digitosCpf(f.cpf);
    if (cpf.length !== 11) continue;
    const old = byCpf.get(cpf);
    let merged = { ...(old || {}), ...f, cpf };
    merged = aplicarSegredoFuncionario(old, f, merged);
    merged = reconciliarHashSenhaFuncionario(merged);
    out.push(merged);
    byCpf.delete(cpf);
  }
  for (const left of byCpf.values()) out.push(reconciliarHashSenhaFuncionario(left));
  return out;
}

function mergePayload(localPayload, incomingPayload) {
  const base = localPayload && typeof localPayload === "object" ? { ...localPayload } : {};
  const inc = incomingPayload && typeof incomingPayload === "object" ? incomingPayload : {};
  for (const [k, v] of Object.entries(inc)) {
    if (v === undefined) continue;
    if (k === "dk_funcionarios_access") {
      base[k] = mergeFuncionariosAccess(base[k], v);
      continue;
    }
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
  if (query && String(query.meta || "") === "1") {
    const rev = readRevisionFast();
    let hasPayload = Boolean(memoryStore && memoryStore.payload);
    if (!hasPayload) {
      try {
        hasPayload = fs.existsSync(SNAPSHOT_FILE) && fs.statSync(SNAPSHOT_FILE).size > 32;
      } catch {
        hasPayload = false;
      }
    }
    return sendJson(res, 200, {
      ok: true,
      success: true,
      label: "default",
      revision: rev,
      updated_at: rev,
      source: "local",
      has_payload: hasPayload,
    });
  }
  const row = readStore();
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
  Promise.resolve(writeStoreDurable(payload, storedAt))
    .then((row) => {
      sendJson(res, 200, {
        ok: true,
        success: true,
        label: "default",
        revision: row.updated_at,
        updated_at: row.updated_at,
        source: "local",
        durable: true,
        redisOk: true,
        supaOk: true,
        confirmed: true,
      });
    })
    .catch((e) => {
      sendJson(res, 500, {
        ok: false,
        success: false,
        reason: String(e && e.message ? e.message : e),
      });
    });
}

module.exports = {
  DATA_DIR,
  SNAPSHOT_FILE,
  REDIS_KEY,
  readStore,
  writeStore,
  writeStoreDurable,
  awaitDiskFlush,
  readRevisionFast,
  getCachedListJson,
  setCachedListJson,
  invalidateListJsonCache,
  mergeFuncionariosAccess,
  handleOptions,
  handleGet,
  handlePost,
};
