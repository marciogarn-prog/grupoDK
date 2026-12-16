/**
 * Envia o backup pendente mais recente para a nuvem (append-only, 1 chave por lote).
 * Uso: node scripts/dk-backup-pc-push-once.mjs
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = "C:\\DK-BACKUP\\almox";
const INDEX = path.join(DIR, "index.json");
const ENV = "C:\\DK-BACKUP\\dk-backup-pc.env";
const CLOUD = "https://grupodkempreendimentos.com.br";
const MAX = 900_000;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (k && !process.env[k]) process.env[k] = v;
  }
}
loadEnv(ENV);

const token = String(process.env.DK_PORTAL_SYNC_TOKEN || "").trim();
if (!token) {
  console.error("sem DK_PORTAL_SYNC_TOKEN");
  process.exit(2);
}

function log(m) {
  console.log(`[${new Date().toISOString()}] ${m}`);
}

function byteLen(v) {
  return Buffer.byteLength(JSON.stringify(v), "utf8");
}

function sliceArray(key, arr) {
  const out = [];
  let cur = [];
  let n = 64;
  for (const item of arr) {
    const b = byteLen(item) + 8;
    if (cur.length && n + b > MAX) {
      out.push({ [key]: cur });
      cur = [];
      n = 64;
    }
    cur.push(item);
    n += b;
  }
  if (cur.length) out.push({ [key]: cur });
  return out;
}

const KEYS = [
  "dk_funcionarios_access",
  "dk_clientes_cadastro",
  "dk_veiculos_cadastro",
  "dk_locacoes_cadastro",
  "dk_manutencoes_cadastro",
  "dk_manutencoes_rapidas_v1",
  "dk_pagamentos_locacao_espelho_v1",
  "dk_financeiro_ceo_despesas_v1",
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

async function getRev() {
  const r = await fetch(`${CLOUD}/api/dk-cloud-snapshot?label=default&nocache=${Date.now()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-DK-Portal-Token": token,
      Accept: "application/json",
      "X-DK-Client-Protocol": "20260913",
    },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`get ${r.status}`);
  return j.updated_at || j.revision;
}

async function postChunk(payload, baseRev) {
  const updated_at = new Date().toISOString();
  const body = JSON.stringify({
    payload,
    updated_at,
    mode: "append_only",
    base_revision: baseRev,
  });
  const r = await fetch(`${CLOUD}/api/dk-cloud-snapshot?nocache=${Date.now()}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-DK-Portal-Token": token,
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-DK-Client-Protocol": "20260913",
      "X-DK-Upload-Mode": "append_only",
    },
    body,
  });
  const text = await r.text();
  let j = {};
  try {
    j = JSON.parse(text);
  } catch {
    j = { raw: text.slice(0, 300) };
  }
  return { ok: r.ok && (j.ok === true || j.success === true), status: r.status, j, bytes: Buffer.byteLength(body) };
}

async function main() {
  const idx = JSON.parse(fs.readFileSync(INDEX, "utf8"));
  const pend = (idx.items || []).filter((x) => !x.enviadoNuvemAt).sort((a, b) => String(b.id).localeCompare(String(a.id)));
  if (!pend.length) {
    log("sem pendentes");
    return;
  }
  const item = pend[0];
  const env = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, item.file))).toString("utf8"));
  const payload = env.payload;
  log(`item=${item.id}`);

  let baseRev = await getRev();
  log(`baseRev=${baseRev}`);

  let ok = 0;
  let fail = 0;
  for (const key of KEYS) {
    const val = payload[key];
    if (val == null) continue;
    if (Array.isArray(val) && !val.length) continue;
    const chunks = Array.isArray(val) && byteLen({ [key]: val }) > MAX ? sliceArray(key, val) : [{ [key]: val }];
    for (let i = 0; i < chunks.length; i++) {
      let done = false;
      for (let attempt = 0; attempt < 8 && !done; attempt++) {
        const res = await postChunk(chunks[i], baseRev);
        const reason = res.j.reason || res.j.message || res.j.raw || "";
        if (res.ok) {
          ok += 1;
          baseRev = res.j.updated_at || res.j.revision || baseRev;
          log(`OK ${key} part=${i + 1}/${chunks.length} bytes=${res.bytes} rev=${baseRev}`);
          done = true;
          await new Promise((r) => setTimeout(r, 1500));
        } else if (reason === "revisao_conflito") {
          baseRev = res.j.updated_at || res.j.revision || (await getRev());
          log(`RETRY conflito ${key} baseRev=${baseRev}`);
          await new Promise((r) => setTimeout(r, 1000));
        } else if (/busy/i.test(String(reason))) {
          const w = 12000 + attempt * 4000;
          log(`WAIT busy ${key} ${w}ms`);
          await new Promise((r) => setTimeout(r, w));
          try {
            baseRev = await getRev();
          } catch {
            /* ignore */
          }
        } else {
          fail += 1;
          log(`FAIL ${key} status=${res.status} ${JSON.stringify(reason).slice(0, 200)}`);
          done = true;
        }
      }
      if (!done) {
        fail += 1;
        log(`FAIL ${key} esgotou tentativas`);
      }
    }
  }

  if (fail === 0 && ok > 0) {
    item.enviadoNuvemAt = new Date().toISOString();
    item.envioMeta = { via: "push-once", ok, revision: baseRev };
    fs.writeFileSync(INDEX, JSON.stringify(idx, null, 2));
    log(`DONE ok=${ok} marcado enviado`);
    process.exit(0);
  }
  log(`DONE ok=${ok} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
