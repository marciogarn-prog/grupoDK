/**
 * Sincronização horária (padrão): SÓ UPLOAD servidor → nuvem (APPEND-ONLY).
 * - Lê o snapshot local do almoxarifado
 * - Lê o que já está na nuvem e funde: a nuvem nunca perde registos pelo envio do servidor
 * - O servidor só pode ACRESCENTAR informações na nuvem
 * - NÃO puxa nada da nuvem para o disco do servidor automaticamente
 *
 * Agenda oficial (titular):
 *   :00 de cada hora → upload servidor → nuvem  (sem flags / mainUploadOnly)
 *   :02 de cada hora → verificação de sincronismo (--verify)
 *       Se faltar dado na nuvem: só sobe de novo (servidor → nuvem).
 *       NUNCA transfere nuvem → servidor neste ciclo.
 *
 * Download nuvem → servidor: SOMENTE com ordem explícita:
 *   node scripts/dk-sync-hora-nuvem.mjs --pull-nuvem
 *   ou: node scripts/dk-pull-nuvem-servidor.mjs
 *
 * Agendar:
 *   DK-Sync-Hora-Upload    → run-sync-hora-upload.cmd
 *   DK-Sync-Hora-Verificar → run-sync-hora-verificar.cmd
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const { neverLoseCadastroPayload } = require("../lib/dk-append-only-merge.cjs");
const relatorioUploadHora = require("../lib/dk-relatorio-upload-hora.cjs");
const logFile = path.join("C:\\DK-SERVER", "sync-hora-nuvem.log");
const dataDir = process.env.DK_LOCAL_DATA_DIR || "C:\\DK-SERVER\\data";
const snapshotFile = path.join(dataDir, "snapshot-default.json");
const spoolDir = path.join(dataDir, "fila-upload-nuvem");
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
  let payload = row.payload && typeof row.payload === "object" ? { ...row.payload } : {};
  try {
    const prev = readLocal();
    const prevList = prev && prev.payload ? prev.payload.dk_funcionarios_access : null;
    if (Array.isArray(prevList) && prevList.some(temSegredoFuncionario)) {
      payload.dk_funcionarios_access = mergeFuncionariosCloudAuth(
        prevList,
        payload.dk_funcionarios_access
      );
    }
  } catch {
    /* ignore */
  }
  const out = {
    label: "default",
    payload,
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
  const tmp = snapshotFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, snapshotFile);
  return out;
}

function onlyDigits(s) {
  return String(s || "").replace(/\D/g, "");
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

/**
 * Chaves de negócio oficiais: a nuvem manda; o servidor local NÃO pode
 * «ganhar» com cópia velha ou inventada nestes campos.
 */
const MIRROR_REPLACE_KEYS = [
  "dk_clientes_cadastro",
  "dk_portal_clientes_cadastro",
  "dk_clientes_validacao_pendente",
  "dk_veiculos_cadastro",
  "dk_portal_veiculos_cadastro",
  "dk_veiculos_frota_planilha",
  "dk_locacoes_cadastro",
  "dk_portal_locacoes_cadastro",
  "dk_locacoes_quadro_geral",
  "dk_manutencoes_cadastro",
  "dk_manutencoes_rapidas_v1",
  "dk_manutencao_rapida_sugestao_oleo_v1",
  "dk_portal_checklist_historico_v1",
  "dk_portal_checklist_movimentacoes_v1",
  "dk_portal_setor_movimentacoes_v1",
  "dk_lancamentos_aluguel",
  "dk_lancamentos_aluguel_cadastro",
  "dk_lancamento_aluguel",
  "dk_lancamento_aluguel_cadastro",
  "dk_comprovantes_banco",
  "dk_comprovantes_cliente_pendentes",
  "dk_documentos_deposito_v1",
  "dk_locacao_documentos_v1",
  "dk_cliente_docs_v1",
  "dk_cliente_notificacoes",
  "dk_comunicacao_operacao_v1",
  "dk_financeiro_ceo_despesas_v1",
  "dk_financeiro_ceo_situacao_pag_v1",
  "dk_financeiro_ceo_fontes_v1",
  "dk_financeiro_ceo_cartoes_v1",
  "dk_financeiro_despesas_v1",
  "dk_financeiro_extratos_v1",
  "dk_unidade_financeiro_v1",
  "dk_quadro_receita_overrides",
  "dk_patrimonio_crlv_v1",
  "dk_patrimonio_fotos_excluidas_v1",
  "dk_funcionarios_access",
  "dk_oficial_cadastro_guard_v1",
  "dk_oficial_frota_planilha_v1",
  "dk_oficial_lancamentos_strict_v1",
  "dk_oficial_locacoes_importadas_v1",
  "dk_oficial_sem_protocolos_v1",
];

/**
 * Espelho pedido pelo titular: nuvem = servidor.
 * 1) Nuvem → servidor (cadastros, pagamentos, manutenção, financeiro, senhas)
 * 2) Servidor → máquinas (intranet lê o snapshot local)
 * Chaves oficiais NÃO são completadas por lixo/local atrasado.
 */
function mergeCloudThenLocal(cloudPayload, localPayload) {
  const cloud = cloudPayload && typeof cloudPayload === "object" ? cloudPayload : {};
  const local = localPayload && typeof localPayload === "object" ? localPayload : {};
  const out = { ...cloud };
  for (const [k, v] of Object.entries(local)) {
    if (v === undefined) continue;
    if (MIRROR_REPLACE_KEYS.includes(k)) continue;
    if (out[k] === undefined) out[k] = v;
  }

  // Acesso/senha: nuvem manda (reset de senha no oficial chega ao almoxarifado)
  if (Array.isArray(cloud.dk_funcionarios_access)) {
    out.dk_funcionarios_access = mergeFuncionariosCloudAuth(
      local.dk_funcionarios_access,
      cloud.dk_funcionarios_access
    );
  }
  return out;
}

function countArr(payload, key) {
  return Array.isArray(payload && payload[key]) ? payload[key].length : 0;
}

function scoreCloudPayload(payload) {
  if (!payload || typeof payload !== "object") return -1;
  return (
    countArr(payload, "dk_clientes_cadastro") * 1000 +
    countArr(payload, "dk_locacoes_cadastro") * 10 +
    countArr(payload, "dk_veiculos_cadastro") +
    countArr(payload, "dk_financeiro_ceo_despesas_v1") +
    countArr(payload, "dk_manutencoes_rapidas_v1")
  );
}

function pickRicherCloud(a, b) {
  const pa = a && a.payload ? a.payload : null;
  const pb = b && b.payload ? b.payload : null;
  if (!pa) return b || a;
  if (!pb) return a || b;
  return scoreCloudPayload(pa) >= scoreCloudPayload(pb) ? a : b;
}

function temSegredoFuncionario(f) {
  return Boolean(String(f?.senha || "").trim() || String(f?.senhaHash || "").trim());
}

function senhaUpdatedAtMsFunc(f) {
  const n = Number(f && f.senhaUpdatedAt);
  if (Number.isFinite(n) && n > 0) return n;
  const t = Date.parse(String((f && f.senhaUpdatedAt) || ""));
  return Number.isFinite(t) ? t : 0;
}

/**
 * Senhas: nunca apagar segredo existente.
 * Se os dois têm senha, vence o carimbo senhaUpdatedAt mais novo;
 * empate → mantém a do servidor local (APP), para não voltar senha antiga da nuvem.
 */
function mergeFuncionariosCloudAuth(localList, cloudList) {
  const byCpf = new Map();
  const put = (f, fromCloud) => {
    if (!f || typeof f !== "object") return;
    const cpf = onlyDigits(f.cpf).slice(0, 11);
    if (cpf.length !== 11) return;
    const prev = byCpf.get(cpf);
    if (!prev) {
      byCpf.set(cpf, { ...f, cpf });
      return;
    }
    const cloudHas = fromCloud && temSegredoFuncionario(f);
    const prevHas = temSegredoFuncionario(prev);
    const merged = { ...prev, ...f, cpf };
    if (cloudHas && prevHas) {
      const tCloud = senhaUpdatedAtMsFunc(f);
      const tPrev = senhaUpdatedAtMsFunc(prev);
      if (tCloud > tPrev) {
        if (String(f.senha || "").trim()) merged.senha = String(f.senha).trim();
        if (String(f.senhaHash || "").trim()) merged.senhaHash = String(f.senhaHash).trim();
        if (f.senhaUpdatedAt != null) merged.senhaUpdatedAt = f.senhaUpdatedAt;
      } else {
        if (String(prev.senha || "").trim()) merged.senha = String(prev.senha).trim();
        if (String(prev.senhaHash || "").trim()) merged.senhaHash = String(prev.senhaHash).trim();
        if (prev.senhaUpdatedAt != null) merged.senhaUpdatedAt = prev.senhaUpdatedAt;
      }
    } else if (cloudHas) {
      if (String(f.senha || "").trim()) merged.senha = String(f.senha).trim();
      if (String(f.senhaHash || "").trim()) merged.senhaHash = String(f.senhaHash).trim();
      if (f.senhaUpdatedAt != null) merged.senhaUpdatedAt = f.senhaUpdatedAt;
    } else if (prevHas) {
      if (String(prev.senha || "").trim()) merged.senha = String(prev.senha).trim();
      if (String(prev.senhaHash || "").trim()) merged.senhaHash = String(prev.senhaHash).trim();
      if (prev.senhaUpdatedAt != null) merged.senhaUpdatedAt = prev.senhaUpdatedAt;
    }
    if (Object.prototype.hasOwnProperty.call(f, "mustChangePassword")) {
      merged.mustChangePassword = Boolean(f.mustChangePassword);
    } else if (Object.prototype.hasOwnProperty.call(prev, "mustChangePassword")) {
      merged.mustChangePassword = Boolean(prev.mustChangePassword);
    }
    if (Object.prototype.hasOwnProperty.call(f, "blocked")) {
      merged.blocked = Boolean(f.blocked);
    } else if (Object.prototype.hasOwnProperty.call(prev, "blocked")) {
      merged.blocked = Boolean(prev.blocked);
    }
    byCpf.set(cpf, merged);
  };
  /* Local primeiro (pode ter segredo); nuvem completa, mas sem apagar segredo. */
  if (Array.isArray(localList)) localList.forEach((f) => put(f, false));
  if (Array.isArray(cloudList)) cloudList.forEach((f) => put(f, true));
  return Array.from(byCpf.values());
}

/** Se a base da nuvem veio «stripped», recupera senhas do outro espelho (Redis/API). */
function preferFuncionariosComSegredo(primaryList, secondaryList) {
  const primarySecrets = (Array.isArray(primaryList) ? primaryList : []).filter(temSegredoFuncionario).length;
  const secondarySecrets = (Array.isArray(secondaryList) ? secondaryList : []).filter(temSegredoFuncionario).length;
  if (secondarySecrets > primarySecrets) return secondaryList;
  return primaryList;
}

function forceResetFuncionarioSenha(payload, cpfAlvo, senhaNova) {
  const list = payload && Array.isArray(payload.dk_funcionarios_access) ? payload.dk_funcionarios_access : null;
  if (!list) return { ok: false, reason: "sem_lista" };
  const dig = onlyDigits(cpfAlvo).slice(0, 11);
  const idx = list.findIndex((f) => onlyDigits(f && f.cpf) === dig);
  if (idx < 0) return { ok: false, reason: "cpf_nao_encontrado" };
  const plain = String(senhaNova || "").trim();
  let hash = "";
  try {
    const auth = require("../lib/dk-portal-auth.cjs");
    if (plain && typeof auth.hashPassword === "function") hash = auth.hashPassword(plain);
  } catch {
    hash = "";
  }
  list[idx] = {
    ...list[idx],
    senha: plain,
    senhaHash: hash,
    senhaUpdatedAt: Date.now(),
    mustChangePassword: false,
  };
  payload.dk_funcionarios_access = list;
  return { ok: true, nome: String(list[idx].nome || "") };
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

/**
 * Monta o payload de upload: nuvem existente + só acréscimos do servidor.
 * NADA que já está na nuvem é apagado pelo que o servidor envia.
 */
async function buildAppendOnlyUpload(row) {
  const localPayload = row && row.payload && typeof row.payload === "object" ? row.payload : {};
  let cloudPayload = null;
  let cloudRev = null;
  let cloudSource = null;

  /* Preferir revisão da API oficial (POST usa essa base; Redis pode estar atrás). */
  try {
    const got = await pullFromOfficialApi();
    if (got.ok && got.row && got.row.payload && typeof got.row.payload === "object") {
      cloudPayload = got.row.payload;
      cloudRev = got.row.updated_at || null;
      cloudSource = "api";
    }
  } catch (e) {
    log("aviso API GET (append-only): " + (e && e.message ? e.message : e));
  }

  if (!cloudPayload) {
    try {
      const got = await pullFromUpstash();
      if (got.ok && got.row && got.row.payload && typeof got.row.payload === "object") {
        cloudPayload = got.row.payload;
        cloudRev = got.row.updated_at || null;
        cloudSource = "upstash";
      }
    } catch (e) {
      log("aviso Redis GET (append-only): " + (e && e.message ? e.message : e));
    }
  }

  const mergedPayload =
    cloudPayload && typeof cloudPayload === "object"
      ? neverLoseCadastroPayload(cloudPayload, localPayload)
      : { ...localPayload };

  /* localList, cloudList — preserva segredo da nuvem se o servidor vier limpo */
  mergedPayload.dk_funcionarios_access = mergeFuncionariosCloudAuth(
    localPayload.dk_funcionarios_access,
    cloudPayload && cloudPayload.dk_funcionarios_access
  );

  const updatedAt = String(row.updated_at || new Date().toISOString());
  return {
    ok: true,
    payload: mergedPayload,
    updated_at: updatedAt,
    base_revision: cloudRev || undefined,
    cloudHadPayload: Boolean(cloudPayload),
    cloudSource,
    cloudPayloadForDiff: cloudPayload && typeof cloudPayload === "object" ? cloudPayload : null,
    localPayloadForDiff: localPayload,
    cli: countArr(mergedPayload, "dk_clientes_cadastro"),
    loc: countArr(mergedPayload, "dk_locacoes_cadastro"),
    authSecrets: Array.isArray(mergedPayload.dk_funcionarios_access)
      ? mergedPayload.dk_funcionarios_access.filter(temSegredoFuncionario).length
      : 0,
  };
}

async function pushToUpstash(upload) {
  const json = JSON.stringify({
    label: "default",
    payload: upload.payload,
    updated_at: upload.updated_at,
    base_revision: upload.base_revision || undefined,
    _dkUploadMode: "append_only",
  });
  const set = await kvCommand(["SET", REDIS_KEY, json]);
  if (!set.ok) return set;
  await kvCommand(["SET", `${REDIS_KEY}:rev`, String(upload.updated_at || "")]);
  return {
    ok: true,
    source: "upstash",
    appendOnly: true,
    cli: upload.cli,
    loc: upload.loc,
  };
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

/** Token de sessão CEO — lê PostgreSQL oficial (cadastro-*), não o espelho Redis atrasado. */
async function loginCeoCloudToken() {
  const senha = String(process.env.DK_OWNER_SENHA || "").trim();
  if (!senha) return { ok: false, reason: "owner_senha_missing" };
  const to = withTimeout(30000);
  try {
    const r = await fetch(`${officialBase}/api/dk-portal-auth`, {
      method: "POST",
      signal: to.signal,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        tipo: "equipa",
        cpf: "03037897430",
        senha,
        confirmarUnico: true,
        deviceId: "dk-sync-hora-nuvem",
      }),
    });
    const data = await r.json().catch(() => ({}));
    const tok = String(data && data.token ? data.token : "").trim();
    if (!r.ok || !tok) return { ok: false, reason: `auth_http_${r.status}`, detail: data && data.reason };
    return { ok: true, token: tok };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "auth_timeout" : String(e && e.message ? e.message : e) };
  } finally {
    to.clear();
  }
}

function authHeaders(authTok) {
  return {
    Authorization: `Bearer ${authTok}`,
    Accept: "application/json",
    "X-DK-Client-Protocol": "20260913",
  };
}

async function resolveCloudAuthToken() {
  let authTok = token;
  const login = await loginCeoCloudToken();
  if (login.ok) authTok = login.token;
  if (!authTok) return { ok: false, reason: login.reason || "token_missing", detail: login.detail };
  return { ok: true, token: authTok, viaCeo: login.ok === true };
}

function sumPortalPagamentos(locs) {
  let total = 0;
  let com = 0;
  for (const l of Array.isArray(locs) ? locs : []) {
    const n = Array.isArray(l && l.portalLancamentosAluguel) ? l.portalLancamentosAluguel.length : 0;
    total += n;
    if (n > 0) com += 1;
  }
  return { total, com };
}

/**
 * Espelho completo: PostgreSQL (clientes/veículos/locações+pagamentos) +
 * APIs oficiais de manutenção/financeiro por cima do snapshot Redis/Supabase.
 */
async function overlayOfficialCadastros(payload) {
  const out = payload && typeof payload === "object" ? { ...payload } : {};
  const auth = await resolveCloudAuthToken();
  if (!auth.ok) return { ok: false, reason: auth.reason, detail: auth.detail };
  const headers = authHeaders(auth.token);
  const counts = { authViaCeo: auth.viaCeo === true };

  async function getJson(path, ms) {
    const to = withTimeout(ms);
    try {
      const r = await fetch(`${officialBase}${path}${path.includes("?") ? "&" : "?"}nocache=${Date.now()}`, {
        method: "GET",
        signal: to.signal,
        headers,
      });
      const data = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, data };
    } catch (e) {
      return {
        ok: false,
        status: 0,
        data: {},
        err: e && e.name === "AbortError" ? "timeout" : String(e && e.message ? e.message : e),
      };
    } finally {
      to.clear();
    }
  }

  {
    const r = await getJson("/api/cadastro-clientes", 90000);
    const list = Array.isArray(r.data?.data)
      ? r.data.data
      : Array.isArray(r.data?.clientes)
        ? r.data.clientes
        : null;
    if (r.ok && list && list.length >= 400) {
      out.dk_clientes_cadastro = list;
      out.dk_portal_clientes_cadastro = list;
      counts.clientes = list.length;
      counts.clientesSource = r.data.source || "api";
    } else {
      counts.clientesErr = r.err || `http_${r.status}_n_${list ? list.length : 0}`;
    }
  }

  {
    const r = await getJson("/api/cadastro-veiculos", 90000);
    const list = Array.isArray(r.data?.data)
      ? r.data.data
      : Array.isArray(r.data?.veiculos)
        ? r.data.veiculos
        : null;
    if (r.ok && list && list.length >= 100) {
      out.dk_veiculos_cadastro = list;
      out.dk_portal_veiculos_cadastro = list;
      counts.veiculos = list.length;
      counts.veiculosSource = r.data.source || "api";
    } else {
      counts.veiculosErr = r.err || `http_${r.status}_n_${list ? list.length : 0}`;
    }
  }

  {
    const r = await getJson("/api/dk-locacao?list=1", 180000);
    const list = Array.isArray(r.data?.locacoes)
      ? r.data.locacoes
      : Array.isArray(r.data?.data)
        ? r.data.data
        : null;
    if (r.ok && list && list.length >= 400) {
      out.dk_locacoes_cadastro = list;
      out.dk_portal_locacoes_cadastro = list;
      counts.locacoes = list.length;
      const pag = sumPortalPagamentos(list);
      counts.pagamentos = pag.total;
      counts.locComPag = pag.com;
      counts.locacoesSource = r.data.source || r.data.schema || "pg";
    } else {
      counts.locacoesErr = r.err || `http_${r.status}_n_${list ? list.length : 0}`;
    }
  }

  /*
   * Pagamentos oficiais (tabela dk_pagamento_locacao).
   * Intervalo grande é truncado pela API (~1678) e perde dias recentes.
   * Por isso baixamos mês a mês e unimos tudo.
   */
  {
    const pags = [];
    const seen = new Set();
    const hoje = new Date();
    let cursor = new Date(2024, 0, 1);
    const last = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    while (cursor <= last) {
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const inicioBr =
        "01/" + String(m + 1).padStart(2, "0") + "/" + y;
      const lastDay = new Date(y, m + 1, 0).getDate();
      const fimBr =
        String(lastDay).padStart(2, "0") +
        "/" +
        String(m + 1).padStart(2, "0") +
        "/" +
        y;
      const r = await getJson(
        "/api/dk-pagamento-locacao?inicio=" +
          encodeURIComponent(inicioBr) +
          "&fim=" +
          encodeURIComponent(fimBr),
        120000
      );
      const chunk = Array.isArray(r.data?.pagamentos) ? r.data.pagamentos : [];
      if (r.ok && chunk.length) {
        for (const p of chunk) {
          if (!p || typeof p !== "object") continue;
          const key =
            String(p.protocoloLancamento || "").trim() ||
            [
              String(p.numeroContrato || "").replace(/\D/g, ""),
              String(p.data || "").trim(),
              String(Number(p.valor) || 0),
            ].join("|");
          if (!key || seen.has(key)) continue;
          seen.add(key);
          pags.push(p);
        }
      }
      cursor = new Date(y, m + 1, 1);
    }
    if (pags.length >= 100) {
      out.dk_pagamentos_locacao_espelho_v1 = pags;
      counts.pagamentosPg = pags.length;
      const locs = Array.isArray(out.dk_locacoes_cadastro) ? out.dk_locacoes_cadastro.map((l) => ({ ...l })) : [];
      const byNc = new Map();
      for (const loc of locs) {
        const nc = String(loc?.numeroContrato || loc?.protocolo || "").replace(/\D/g, "");
        if (nc) byNc.set(nc, loc);
      }
      let injected = 0;
      for (const p of pags) {
        if (!p || typeof p !== "object") continue;
        const nc = String(p.numeroContrato || "").replace(/\D/g, "");
        if (!nc) continue;
        let loc = byNc.get(nc);
        if (!loc) {
          loc = {
            numeroContrato: nc,
            cpf: p.cpfContrato || "",
            placa: p.placaContrato || "",
            nome: p.nomeCliente || p.nome || "",
            portalLancamentosAluguel: [],
          };
          byNc.set(nc, loc);
          locs.push(loc);
        }
        if (!Array.isArray(loc.portalLancamentosAluguel)) loc.portalLancamentosAluguel = [];
        const proto = String(p.protocoloLancamento || "").trim();
        const dataBr = String(p.data || "").trim();
        const valor = Number(p.valor);
        const existe = loc.portalLancamentosAluguel.some((x) => {
          const xp = String(x?.protocoloLancamento || "").trim();
          if (proto && xp && proto === xp) return true;
          return String(x?.data || "").trim() === dataBr && Number(x?.valor) === valor;
        });
        if (!existe) {
          loc.portalLancamentosAluguel.push({ ...p });
          injected += 1;
        }
      }
      out.dk_locacoes_cadastro = locs;
      out.dk_portal_locacoes_cadastro = locs;
      counts.pagamentosInjetados = injected;
      const pag2 = sumPortalPagamentos(locs);
      counts.pagamentos = pag2.total;
      counts.locComPag = pag2.com;
    } else {
      counts.pagamentosPgErr = "poucos_pagamentos_" + pags.length;
    }
  }

  {
    const r = await getJson("/api/cadastro-manutencoes-rapidas", 120000);
    const list = Array.isArray(r.data?.data) ? r.data.data : null;
    if (r.ok && list && list.length >= 50) {
      out.dk_manutencoes_rapidas_v1 = list;
      counts.manutencoesRapidas = list.length;
      counts.manutencoesSource = r.data.source || "api";
    } else {
      counts.manutencoesErr = r.err || `http_${r.status}_n_${list ? list.length : 0}`;
    }
  }

  {
    const r = await getJson("/api/cadastro-financeiro-ceo", 120000);
    const bundle = r.data?.data && typeof r.data.data === "object" ? r.data.data : null;
    if (r.ok && bundle) {
      const desp = Array.isArray(bundle.dk_financeiro_ceo_despesas_v1)
        ? bundle.dk_financeiro_ceo_despesas_v1
        : null;
      const sit = Array.isArray(bundle.dk_financeiro_ceo_situacao_pag_v1)
        ? bundle.dk_financeiro_ceo_situacao_pag_v1
        : null;
      const fontes = Array.isArray(bundle.dk_financeiro_ceo_fontes_v1)
        ? bundle.dk_financeiro_ceo_fontes_v1
        : null;
      const cartoes = Array.isArray(bundle.dk_financeiro_ceo_cartoes_v1)
        ? bundle.dk_financeiro_ceo_cartoes_v1
        : null;
      /* API de linhas pode vir parcial — só substitui se trouxer mais que o snapshot. */
      if (desp && desp.length >= countArr(out, "dk_financeiro_ceo_despesas_v1")) {
        out.dk_financeiro_ceo_despesas_v1 = desp;
        counts.finDespesas = desp.length;
      } else {
        counts.finDespesas = countArr(out, "dk_financeiro_ceo_despesas_v1");
        counts.finDespesasKeptSnapshot = true;
      }
      if (sit && sit.length >= countArr(out, "dk_financeiro_ceo_situacao_pag_v1")) {
        out.dk_financeiro_ceo_situacao_pag_v1 = sit;
        counts.finSituacao = sit.length;
      } else {
        counts.finSituacao = countArr(out, "dk_financeiro_ceo_situacao_pag_v1");
      }
      if (fontes) {
        out.dk_financeiro_ceo_fontes_v1 = fontes;
        counts.finFontes = fontes.length;
      }
      if (cartoes && cartoes.length >= countArr(out, "dk_financeiro_ceo_cartoes_v1")) {
        out.dk_financeiro_ceo_cartoes_v1 = cartoes;
        counts.finCartoes = cartoes.length;
      } else {
        counts.finCartoes = countArr(out, "dk_financeiro_ceo_cartoes_v1");
      }
      if (Array.isArray(bundle.dk_financeiro_despesas_v1)) {
        out.dk_financeiro_despesas_v1 = bundle.dk_financeiro_despesas_v1;
      }
      counts.financeiroSource = r.data.source || "api";
    } else {
      counts.financeiroErr = r.err || `http_${r.status}`;
      counts.finDespesas = countArr(out, "dk_financeiro_ceo_despesas_v1");
      counts.finSituacao = countArr(out, "dk_financeiro_ceo_situacao_pag_v1");
    }
  }

  counts.manutencoes = countArr(out, "dk_manutencoes_cadastro");
  counts.setorMov = countArr(out, "dk_portal_setor_movimentacoes_v1");
  counts.checklistHist = countArr(out, "dk_portal_checklist_historico_v1");

  const ok = Number(counts.clientes || 0) >= 400 && Number(counts.locacoes || 0) >= 400;
  return { ok, counts, payload: out };
}

async function pushToOfficialApi(upload) {
  if (!token) return { ok: false, reason: "token_missing" };
  const url = `${officialBase}/api/dk-cloud-snapshot?nocache=${Date.now()}`;
  const bodyObj = {
    payload: upload.payload,
    updated_at: upload.updated_at,
    /* Nunca mode=replace: a API funde com neverLose e não apaga a nuvem */
    mode: "append_only",
  };
  /* base_revision opcional: omitir evita 409 em sync horário append-only */
  if (upload.base_revision && upload.useBaseRevision) {
    bodyObj.base_revision = upload.base_revision;
  }
  const body = JSON.stringify(bodyObj);
  const to = withTimeout(150000);
  try {
    const r = await fetch(url, {
      method: "POST",
      signal: to.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-DK-Client-Protocol": "20260913",
        "X-DK-Upload-Mode": "append_only",
      },
      body,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      return {
        ok: false,
        reason: `api_http_${r.status}`,
        detail: data && data.reason,
        data,
        bytes: Buffer.byteLength(body, "utf8"),
      };
    }
    return {
      ok: true,
      source: "api",
      appendOnly: true,
      data,
      bytes: Buffer.byteLength(body, "utf8"),
      revision: data && (data.updated_at || data.revision),
    };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "api_timeout" : String(e && e.message ? e.message : e) };
  } finally {
    to.clear();
  }
}

/** Chaves operacionais enviadas em pedaços (append-only). Espelhos portal_* omitidos. */
const APPEND_UPLOAD_KEYS = [
  "dk_clientes_cadastro",
  "dk_veiculos_cadastro",
  "dk_locacoes_cadastro",
  "dk_funcionarios_access",
  "dk_manutencoes_cadastro",
  "dk_manutencoes_rapidas_v1",
  "dk_pagamentos_auditoria_v1",
  "dk_financeiro_ceo_despesas_v1",
  "dk_financeiro_despesas_v1",
  "dk_financeiro_ceo_fontes_v1",
  "dk_financeiro_ceo_cartoes_v1",
  "dk_financeiro_ceo_situacao_pag_v1",
  "dk_portal_checklist_movimentacoes_v1",
  "dk_portal_setor_movimentacoes_v1",
  "dk_cliente_notificacoes",
  "dk_audit_log",
  /* históricos/docs pesados por último (mais demorados) */
  "dk_portal_checklist_historico_v1",
  "dk_cliente_docs_v1",
  "dk_patrimonio_crlv_v1",
  "dk_documentos_deposito_v1",
];

const MAX_UPLOAD_BYTES = 1_800_000;

function byteLen(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/**
 * Parte o payload local em lotes &lt; ~2.8MB.
 * Cada lote é fundido na nuvem (neverLose) — lotes parciais NÃO apagam o resto.
 */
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

  /* flags leves (não listas) no último lote */
  const flags = {};
  for (const k of Object.keys(src)) {
    if (APPEND_UPLOAD_KEYS.includes(k)) continue;
    if (k.startsWith("dk_portal_") && (k.includes("clientes") || k.includes("veiculos") || k.includes("locacoes"))) {
      continue;
    }
    const v = src[k];
    if (v == null) continue;
    if (Array.isArray(v) || (typeof v === "object" && byteLen(v) > 50_000)) continue;
    flags[k] = v;
  }
  if (Object.keys(flags).length) {
    if (chunks.length) {
      const last = chunks[chunks.length - 1];
      if (byteLen(last) + byteLen(flags) < MAX_UPLOAD_BYTES) {
        Object.assign(last, flags);
      } else {
        chunks.push(flags);
      }
    } else {
      chunks.push(flags);
    }
  }

  return chunks;
}

async function pushChunkedAppendOnly(saved, baseRevision) {
  if (!token) return { ok: false, reason: "token_missing", okChunks: 0, failChunks: 0 };
  const chunks = buildAppendOnlyChunks(saved && saved.payload);
  if (!chunks.length) return { ok: true, okChunks: 0, failChunks: 0, reason: "nothing_to_send" };

  log("api POST append-only em " + chunks.length + " lote(s) (nunca replace)");
  let okChunks = 0;
  let failChunks = 0;
  let rev = baseRevision || undefined;
  const updatedAt = String((saved && saved.updated_at) || new Date().toISOString());

  for (let i = 0; i < chunks.length; i++) {
    const payload = chunks[i];
    const keys = Object.keys(payload);
    let u = await pushToOfficialApi({
      payload,
      updated_at: updatedAt,
      base_revision: rev,
      useBaseRevision: Boolean(rev),
    });
    for (let attempt = 0; attempt < 2 && !u.ok; attempt++) {
      if (u.detail === "revisao_conflito") {
        const fresh = (u.data && (u.data.updated_at || u.data.revision)) || null;
        if (!fresh) {
          try {
            const got = await pullFromOfficialApi();
            if (got.ok && got.row) rev = got.row.updated_at || rev;
          } catch {
            /* ignore */
          }
        } else {
          rev = fresh;
        }
        log("  lote " + (i + 1) + " revisao_conflito → retry com baseRev=" + (rev || "-"));
      } else if (u.detail === "locacoes_write_busy" || /_busy$/i.test(String(u.detail || ""))) {
        log("  lote " + (i + 1) + " ocupado (" + u.detail + ") → espera 8s e tenta de novo");
        await new Promise((r) => setTimeout(r, 8000));
      } else {
        break;
      }
      u = await pushToOfficialApi({
        payload,
        updated_at: new Date().toISOString(),
        base_revision: rev,
        useBaseRevision: Boolean(rev),
      });
    }
    if (u.ok) {
      okChunks += 1;
      if (u.revision) rev = u.revision;
      log(
        "  lote " +
          (i + 1) +
          "/" +
          chunks.length +
          " ok keys=" +
          keys.join(",") +
          " bytes=" +
          (u.bytes || "?")
      );
    } else {
      failChunks += 1;
      log(
        "  lote " +
          (i + 1) +
          "/" +
          chunks.length +
          " FALHOU " +
          u.reason +
          (u.detail ? " " + u.detail : "") +
          " keys=" +
          keys.join(",") +
          " bytes=" +
          (u.bytes || byteLen({ payload, mode: "append_only" }))
      );
    }
  }
  return { ok: failChunks === 0 && okChunks > 0, okChunks, failChunks, revision: rev };
}

async function pingLocal() {
  const local = String(process.env.DK_SERVIDOR_LOCAL || "http://127.0.0.1:3000").replace(/\/$/, "");
  const r = await fetch(local + "/");
  return r.ok;
}

function wantsExplicitPull() {
  const args = process.argv.slice(2).map((a) => String(a || "").trim().toLowerCase());
  if (args.includes("--pull-nuvem") || args.includes("--download") || args.includes("--espelhar-nuvem")) {
    return true;
  }
  return String(process.env.DK_SYNC_PULL_NUVEM || "").trim() === "1";
}

function wantsVerifyOnly() {
  const args = process.argv.slice(2).map((a) => String(a || "").trim().toLowerCase());
  return (
    args.includes("--verify") ||
    args.includes("--verificar") ||
    args.includes("--check-sync") ||
    String(process.env.DK_SYNC_VERIFY || "").trim() === "1"
  );
}

function countPagamentosPorDia(locs, diaBr) {
  const day = String(diaBr || "").trim();
  let n = 0;
  let sum = 0;
  for (const l of Array.isArray(locs) ? locs : []) {
    for (const x of Array.isArray(l?.portalLancamentosAluguel) ? l.portalLancamentosAluguel : []) {
      if (String(x?.data || x?.dataPagamento || "").trim() !== day) continue;
      n += 1;
      sum += Number(x?.valor) || 0;
    }
  }
  return { n, sum: Math.round(sum * 100) / 100 };
}

function snapshotMetrics(payload) {
  const p = payload && typeof payload === "object" ? payload : {};
  const pags = sumPortalPagamentos(p.dk_locacoes_cadastro);
  return {
    cli: countArr(p, "dk_clientes_cadastro"),
    vei: countArr(p, "dk_veiculos_cadastro"),
    loc: countArr(p, "dk_locacoes_cadastro"),
    pag: pags.total,
    pagLocCom: pags.com,
    pag0412: countPagamentosPorDia(p.dk_locacoes_cadastro, "04/12/2026"),
    score: scoreCloudPayload(p),
  };
}

function ensureSpoolDir() {
  try {
    fs.mkdirSync(spoolDir, { recursive: true });
  } catch {
    /* ignore */
  }
}

/** Sem internet / falha de upload: grava ficheiro pronto para enviar depois (1 pendente atual). */
function writeSpoolUpload(saved, reason) {
  ensureSpoolDir();
  const file = path.join(spoolDir, "upload-pendente-atual.json");
  const out = {
    criadoEm: new Date().toISOString(),
    reason: String(reason || "pendente"),
    label: "default",
    updated_at: saved && saved.updated_at ? saved.updated_at : new Date().toISOString(),
    payload: saved && saved.payload && typeof saved.payload === "object" ? saved.payload : {},
  };
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, file);
  const aviso = path.join(spoolDir, "PRONTO-PARA-ENVIAR.txt");
  fs.writeFileSync(
    aviso,
    [
      "FILA DE UPLOAD PARA A NUVEM (Grupo DK)",
      "Atualizado: " + out.criadoEm,
      "Motivo: " + out.reason,
      "Ficheiro: upload-pendente-atual.json",
      "Pasta: " + spoolDir,
      "Quando houver internet, o sync horário envia automaticamente.",
      "",
    ].join("\n"),
    "utf8"
  );
  log("fila ficheiro pronto: " + file + " (" + out.reason + ")");
  return file;
}

async function internetDisponivel() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(officialBase + "/dk-versao.json?nocache=" + Date.now(), {
      method: "GET",
      signal: ctrl.signal,
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    });
    return Boolean(r && r.ok);
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Envia o pendente atual (e restos upload-*.json antigos). Para se falhar. */
async function flushSpoolUploads() {
  ensureSpoolDir();
  let files = [];
  try {
    const all = fs.readdirSync(spoolDir);
    if (all.includes("upload-pendente-atual.json")) files.push("upload-pendente-atual.json");
    files = files.concat(
      all.filter((f) => /^upload-.*\.json$/i.test(f) && f !== "upload-pendente-atual.json").sort()
    );
  } catch {
    return { sent: 0, pending: 0 };
  }
  let sent = 0;
  for (const name of files) {
    const full = path.join(spoolDir, name);
    try {
      const row = JSON.parse(fs.readFileSync(full, "utf8"));
      if (!row || !row.payload || typeof row.payload !== "object") {
        fs.renameSync(full, full + ".invalido");
        continue;
      }
      const saved = {
        label: "default",
        payload: row.payload,
        updated_at: row.updated_at || new Date().toISOString(),
      };
      const r = await pushLocalToCloud(saved);
      if (r && r.apiOk) {
        try {
          fs.unlinkSync(full);
        } catch {
          fs.renameSync(full, full + ".enviado");
        }
        sent += 1;
        log("fila enviada OK: " + name);
      } else {
        log("fila ainda pendente (upload falhou): " + name);
        break;
      }
    } catch (e) {
      log("fila erro " + name + ": " + (e && e.message ? e.message : e));
      break;
    }
  }
  let pending = 0;
  try {
    pending = fs
      .readdirSync(spoolDir)
      .filter((f) => f === "upload-pendente-atual.json" || /^upload-.*\.json$/i.test(f)).length;
  } catch {
    pending = 0;
  }
  return { sent, pending };
}

function registrarRelatorioUploadHora(upload, apiOk, motivo) {
  try {
    const cloudPayload =
      upload && upload.cloudPayloadForDiff && typeof upload.cloudPayloadForDiff === "object"
        ? upload.cloudPayloadForDiff
        : {};
    const localPayload =
      upload && upload.localPayloadForDiff && typeof upload.localPayloadForDiff === "object"
        ? upload.localPayloadForDiff
        : upload && upload.payload
          ? upload.payload
          : {};
    const eventos = relatorioUploadHora.listNovidadesUpload(cloudPayload, localPayload);
    const status = apiOk ? (eventos.length ? "ok" : "vazio") : "falhou";
    const slot = relatorioUploadHora.recordHourUpload({
      eventos,
      status,
      ok: apiOk === true,
      motivo: motivo || "",
    });
    log(
      "relatorio-hora: " +
        (slot && slot.hour != null ? slot.hour + ":00" : "?") +
        " status=" +
        status +
        " eventos=" +
        eventos.length
    );
    if (eventos.length) {
      for (const ev of eventos.slice(0, 40)) {
        const linha =
          ev && typeof ev === "object"
            ? String(ev.texto || "")
            : String(ev || "");
        log("  · " + linha);
      }
      if (eventos.length > 40) log("  · … +" + (eventos.length - 40) + " evento(s)");
    }
  } catch (e) {
    log("AVISO relatorio-hora: " + (e && e.message ? e.message : e));
  }
}

async function pushLocalToCloud(saved) {
  let redisOk = false;
  let apiOk = false;

  const upload = await buildAppendOnlyUpload(saved);
  log(
    "upload append-only: cloud=" +
      (upload.cloudHadPayload ? upload.cloudSource || "sim" : "vazia") +
      " merge→ cli=" +
      upload.cli +
      " loc=" +
      upload.loc +
      " authSecrets=" +
      upload.authSecrets +
      " baseRev=" +
      (upload.base_revision || "-")
  );

  /*
   * Regra do titular: NADA na nuvem pode ser apagado pelo que o servidor envia.
   * Envio em lotes append-only; a API oficial funde com neverLoseCadastroPayload.
   * Nunca mode=replace. Nunca SET Redis com blob que substitua a nuvem sem merge.
   */
  let failReason = "";
  if (token) {
    try {
      const u = await pushChunkedAppendOnly(saved, upload.base_revision);
      log(
        "api append-only: okLotes=" +
          u.okChunks +
          " falhas=" +
          u.failChunks +
          (u.ok ? " OK" : " PARCIAL/FALHA")
      );
      apiOk = Boolean(u && u.ok);
      if (!apiOk) failReason = "falha_lotes_" + (u.failChunks || 0);
    } catch (e) {
      failReason = e && e.message ? String(e.message) : "api_post_erro";
      log("api POST erro: " + failReason);
    }
  } else {
    failReason = "token_missing";
    log("AVISO: sem DK_PORTAL_SYNC_TOKEN — upload API pulado");
  }

  if (apiOk) {
    log("redis: atualizado pela API oficial (append-only; sem SET cego do servidor)");
    redisOk = true;
  } else if (kvUrl && kvToken) {
    log("AVISO: API falhou — NÃO faço SET Redis completo (evita apagar/estourar). Nuvem intacta.");
  } else if (!kvUrl || !kvToken) {
    log("AVISO: sem KV_REST_API_*");
  }

  registrarRelatorioUploadHora(upload, apiOk, failReason);
  return { redisOk, apiOk, upload };
}

/** Modo padrão (hora a hora): só sobe o servidor para a nuvem. */
async function mainUploadOnly() {
  log("INICIO sync horário UPLOAD-ONLY servidor → nuvem (sem pull)");
  try {
    const localOk = await pingLocal();
    log(localOk ? "portal local OK" : "portal local indisponível");
  } catch (e) {
    log("portal local erro: " + (e && e.message ? e.message : e));
  }

  const local = readLocal();
  if (!local || !local.payload || typeof local.payload !== "object") {
    log("ABORT: snapshot local vazio — nada para enviar. Sem pull automático.");
    try {
      relatorioUploadHora.recordHourUpload({
        eventos: [],
        status: "vazio",
        ok: false,
        motivo: "snapshot_local_vazio",
      });
    } catch {
      /* ignore */
    }
    log("FIM sync horário UPLOAD-ONLY");
    return;
  }

  const saved = {
    label: "default",
    payload: local.payload,
    updated_at: local.updated_at || new Date().toISOString(),
  };
  const pagSaved = sumPortalPagamentos(saved.payload?.dk_locacoes_cadastro);
  log(
    "envio local rev=" +
      saved.updated_at +
      " keys=" +
      Object.keys(saved.payload || {}).length +
      " cli=" +
      countArr(saved.payload, "dk_clientes_cadastro") +
      " vei=" +
      countArr(saved.payload, "dk_veiculos_cadastro") +
      " loc=" +
      countArr(saved.payload, "dk_locacoes_cadastro") +
      " pag=" +
      pagSaved.total +
      " authSecrets=" +
      (Array.isArray(saved.payload.dk_funcionarios_access)
        ? saved.payload.dk_funcionarios_access.filter(temSegredoFuncionario).length
        : 0)
  );

  const netOk = await internetDisponivel();
  if (!netOk) {
    writeSpoolUpload(saved, "sem_internet");
    log("sem internet — snapshot na fila; APP/servidor continuam offline sem nuvem");
    try {
      relatorioUploadHora.recordHourUpload({
        eventos: [],
        status: "falhou",
        ok: false,
        motivo: "sem_internet",
      });
    } catch {
      /* ignore */
    }
    log("FIM sync horário UPLOAD-ONLY");
    return;
  }

  const flushed = await flushSpoolUploads();
  if (flushed.sent || flushed.pending) {
    log("fila anterior: enviados=" + flushed.sent + " pendentes=" + flushed.pending);
  }

  const result = await pushLocalToCloud(saved);
  if (!result || !result.apiOk) {
    writeSpoolUpload(saved, "falha_upload_com_internet");
    log("upload falhou — ficheiro na fila para nova tentativa na próxima hora");
  } else {
    log("upload horário OK (append-only)");
    try {
      let cloudAfter = null;
      if (kvUrl && kvToken) {
        const p = await pullFromUpstash();
        if (p.ok) cloudAfter = p.row;
      }
      if (!cloudAfter && token) {
        const p = await pullFromOfficialApi();
        if (p.ok) cloudAfter = p.row;
      }
      if (cloudAfter && cloudAfter.payload) {
        const syncMark = relatorioUploadHora.marcarProtocolosSincronizadosNaNuvem(cloudAfter.payload);
        log(
          "protocolos-envio pós-upload: sincronizados=" +
            (syncMark && syncMark.marcados != null ? syncMark.marcados : 0)
        );
      }
    } catch (e) {
      log("AVISO protocolos-envio pós-upload: " + (e && e.message ? e.message : e));
    }
  }
  log("FIM sync horário UPLOAD-ONLY");
}

/**
 * Só com ordem explícita (--pull-nuvem): nuvem → servidor, depois sobe de novo.
 * Não corre no agendamento horário.
 */
async function mainPullNuvemExplicit() {
  log("INICIO PULL explícito nuvem → servidor (ordem Cursor/titular)");
  try {
    const localOk = await pingLocal();
    log(localOk ? "portal local OK" : "portal local indisponível");
  } catch (e) {
    log("portal local erro: " + (e && e.message ? e.message : e));
  }

  let cloudRedis = null;
  let cloudApi = null;
  if (kvUrl && kvToken) {
    try {
      const p = await pullFromUpstash();
      log("upstash GET: " + (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason));
      if (p.ok) cloudRedis = p.row;
    } catch (e) {
      log("upstash GET erro: " + (e && e.message ? e.message : e));
    }
  } else {
    log("AVISO: sem KV_REST_API_* — pulando Redis nuvem");
  }

  if (token) {
    try {
      const p = await pullFromOfficialApi();
      log(
        "api GET: " +
          (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason + (p.detail ? " " + p.detail : ""))
      );
      if (p.ok) cloudApi = p.row;
    } catch (e) {
      log("api GET erro: " + (e && e.message ? e.message : e));
    }
  } else {
    log("AVISO: sem DK_PORTAL_SYNC_TOKEN — snapshot oficial só via Redis se disponível");
  }

  const cloud = pickRicherCloud(cloudApi, cloudRedis);
  if (cloud && cloud.payload) {
    cloud.payload.dk_funcionarios_access = preferFuncionariosComSegredo(
      cloud.payload.dk_funcionarios_access,
      cloudRedis && cloudRedis.payload ? cloudRedis.payload.dk_funcionarios_access : null
    );
    cloud.payload.dk_funcionarios_access = preferFuncionariosComSegredo(
      cloud.payload.dk_funcionarios_access,
      cloudApi && cloudApi.payload ? cloudApi.payload.dk_funcionarios_access : null
    );
    log(
      "nuvem base score=" +
        scoreCloudPayload(cloud.payload) +
        " cli=" +
        countArr(cloud.payload, "dk_clientes_cadastro") +
        " loc=" +
        countArr(cloud.payload, "dk_locacoes_cadastro") +
        " authSecrets=" +
        (Array.isArray(cloud.payload.dk_funcionarios_access)
          ? cloud.payload.dk_funcionarios_access.filter(temSegredoFuncionario).length
          : 0)
    );
  }

  const local = readLocal();
  log("local: " + (local ? "ok rev=" + local.updated_at : "vazio"));

  let mergedPayload = {};
  let mergedAt = new Date().toISOString();

  if (!local && cloud) {
    mergedPayload = cloud.payload;
    mergedAt = cloud.updated_at || mergedAt;
    log("passo1: nuvem → servidor (local vazio)");
  } else if (local && !cloud) {
    mergedPayload = local.payload;
    mergedAt = local.updated_at || mergedAt;
    log("passo1: sem nuvem — mantém servidor");
  } else if (local && cloud) {
    mergedPayload = mergeCloudThenLocal(cloud.payload, local.payload);
    mergedPayload.dk_funcionarios_access = mergeFuncionariosCloudAuth(
      local.payload && local.payload.dk_funcionarios_access,
      cloud.payload && cloud.payload.dk_funcionarios_access
    );
    mergedAt = cloud.updated_at || mergedAt;
    log("passo1: nuvem→servidor (ordem explícita; senhas preservadas)");
  } else {
    log("nada para sincronizar (local e nuvem vazios)");
    log("FIM PULL explícito");
    return;
  }

  try {
    const ov = await overlayOfficialCadastros(mergedPayload);
    if (ov.ok) {
      mergedPayload = ov.payload;
      mergedAt = new Date().toISOString();
      log(
        "passo1b: PG/API oficiais → servidor cli=" +
          (ov.counts.clientes || "?") +
          " vei=" +
          (ov.counts.veiculos || "?") +
          " loc=" +
          (ov.counts.locacoes || "?") +
          " pag=" +
          (ov.counts.pagamentos || "?")
      );
    } else {
      log("AVISO passo1b: " + (ov.reason || JSON.stringify(ov.counts || {})));
    }
  } catch (e) {
    log("AVISO passo1b: " + (e && e.message ? e.message : e));
  }

  /* Senhas: API oficial stripa segredos — repor sempre a partir do Redis. */
  try {
    const redisAuth = await pullFromUpstash();
    if (redisAuth.ok && redisAuth.row && redisAuth.row.payload) {
      mergedPayload.dk_funcionarios_access = mergeFuncionariosCloudAuth(
        mergedPayload.dk_funcionarios_access,
        redisAuth.row.payload.dk_funcionarios_access
      );
      const nSec = Array.isArray(mergedPayload.dk_funcionarios_access)
        ? mergedPayload.dk_funcionarios_access.filter(temSegredoFuncionario).length
        : 0;
      log("passo1c: senhas Redis → servidor authSecrets=" + nSec);
    } else {
      log("AVISO passo1c: Redis sem senhas (" + (redisAuth.reason || "?") + ")");
    }
  } catch (e) {
    log("AVISO passo1c: " + (e && e.message ? e.message : e));
  }

  const saved = writeLocal({ payload: mergedPayload, updated_at: mergedAt });
  const pagDiaProbe = (() => {
    const day = "01/12/2026";
    let n = 0;
    let sum = 0;
    for (const l of Array.isArray(saved.payload?.dk_locacoes_cadastro) ? saved.payload.dk_locacoes_cadastro : []) {
      for (const x of Array.isArray(l?.portalLancamentosAluguel) ? l.portalLancamentosAluguel : []) {
        if (String(x?.data || "").trim() === day) {
          n += 1;
          sum += Number(x?.valor) || 0;
        }
      }
    }
    return { n, sum: Math.round(sum * 100) / 100 };
  })();
  log(
    "servidor atualizado rev=" +
      saved.updated_at +
      " cli=" +
      countArr(saved.payload, "dk_clientes_cadastro") +
      " loc=" +
      countArr(saved.payload, "dk_locacoes_cadastro") +
      " pagEspelho=" +
      countArr(saved.payload, "dk_pagamentos_locacao_espelho_v1") +
      " pag01/12=" +
      pagDiaProbe.n +
      " soma01/12=" +
      pagDiaProbe.sum +
      " authSecrets=" +
      (Array.isArray(saved.payload.dk_funcionarios_access)
        ? saved.payload.dk_funcionarios_access.filter(temSegredoFuncionario).length
        : 0)
  );

  /* Ordem foi só nuvem → servidor. Não reenviar para a nuvem neste comando. */
  log("pull: sem upload de retorno (nuvem intacta; servidor espelhado)");
  log("FIM PULL explícito nuvem → servidor");
}

/**
 * :02 de cada hora — só lê nuvem para comparar; NUNCA grava nuvem→disco local.
 * Se o servidor estiver à frente (ex.: pagamentos a mais), faz upload servidor→nuvem.
 */
async function mainVerifySync() {
  log("INICIO verificação sincronismo :02 (leitura nuvem; escrita só servidor→nuvem se faltar)");
  const local = readLocal();
  if (!local || !local.payload || typeof local.payload !== "object") {
    log("ABORT verify: snapshot local vazio");
    log("FIM verificação sincronismo");
    return;
  }
  const mLocal = snapshotMetrics(local.payload);
  log(
    "servidor cli=" +
      mLocal.cli +
      " vei=" +
      mLocal.vei +
      " loc=" +
      mLocal.loc +
      " pag=" +
      mLocal.pag +
      " pag04/12=" +
      mLocal.pag0412.n +
      " soma04/12=" +
      mLocal.pag0412.sum +
      " rev=" +
      (local.updated_at || "-")
  );

  let cloud = null;
  if (kvUrl && kvToken) {
    try {
      const p = await pullFromUpstash();
      log("nuvem Redis: " + (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason));
      if (p.ok) cloud = p.row;
    } catch (e) {
      log("nuvem Redis erro: " + (e && e.message ? e.message : e));
    }
  } else {
    log("AVISO verify: sem KV_REST_API_*");
  }
  if (!cloud && token) {
    try {
      const p = await pullFromOfficialApi();
      log("nuvem API: " + (p.ok ? "ok rev=" + (p.row && p.row.updated_at) : p.reason));
      if (p.ok) cloud = p.row;
    } catch (e) {
      log("nuvem API erro: " + (e && e.message ? e.message : e));
    }
  }

  if (!cloud || !cloud.payload) {
    log("nuvem indisponível na verificação — a tentar upload servidor→nuvem");
    await mainUploadOnly();
    log("FIM verificação sincronismo");
    return;
  }

  const mCloud = snapshotMetrics(cloud.payload);
  log(
    "nuvem cli=" +
      mCloud.cli +
      " vei=" +
      mCloud.vei +
      " loc=" +
      mCloud.loc +
      " pag=" +
      mCloud.pag +
      " pag04/12=" +
      mCloud.pag0412.n +
      " soma04/12=" +
      mCloud.pag0412.sum +
      " rev=" +
      (cloud.updated_at || "-")
  );

  const atrasado =
    mLocal.pag > mCloud.pag ||
    mLocal.pag0412.n > mCloud.pag0412.n ||
    mLocal.loc > mCloud.loc ||
    mLocal.cli > mCloud.cli ||
    mLocal.vei > mCloud.vei;

  try {
    const syncMark = relatorioUploadHora.marcarProtocolosSincronizadosNaNuvem(cloud.payload);
    log(
      "protocolos-envio: sincronizados nesta verificação=" +
        (syncMark && syncMark.marcados != null ? syncMark.marcados : 0)
    );
  } catch (e) {
    log("AVISO protocolos-envio: " + (e && e.message ? e.message : e));
  }

  if (!atrasado) {
    log("SINCRONO OK — nuvem cobre (ou iguala) o servidor nestes totais; sem transferência");
    log("FIM verificação sincronismo");
    return;
  }

  log(
    "DESSINCRONO: servidor à frente (pag local " +
      mLocal.pag +
      " vs nuvem " +
      mCloud.pag +
      "; pag04/12 " +
      mLocal.pag0412.n +
      " vs " +
      mCloud.pag0412.n +
      ") — upload servidor→nuvem (sem pull)"
  );
  await mainUploadOnly();
  /* Re-lê nuvem e marca protocolos que já chegaram. */
  try {
    let cloud2 = null;
    if (kvUrl && kvToken) {
      const p = await pullFromUpstash();
      if (p.ok) cloud2 = p.row;
    }
    if (!cloud2 && token) {
      const p = await pullFromOfficialApi();
      if (p.ok) cloud2 = p.row;
    }
    if (cloud2 && cloud2.payload) {
      const syncMark2 = relatorioUploadHora.marcarProtocolosSincronizadosNaNuvem(cloud2.payload);
      log(
        "protocolos-envio pós-upload: sincronizados=" +
          (syncMark2 && syncMark2.marcados != null ? syncMark2.marcados : 0)
      );
    }
  } catch (e) {
    log("AVISO protocolos-envio pós-upload: " + (e && e.message ? e.message : e));
  }
  log("FIM verificação sincronismo");
}

async function main() {
  if (wantsExplicitPull()) {
    await mainPullNuvemExplicit();
    return;
  }
  if (wantsVerifyOnly()) {
    await mainVerifySync();
    return;
  }
  await mainUploadOnly();
}

main().catch((e) => {
  log("FATAL " + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
});
