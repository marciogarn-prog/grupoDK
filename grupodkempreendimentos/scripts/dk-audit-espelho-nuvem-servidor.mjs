/**
 * Audita igualdade nuvem oficial × servidor almoxarifado.
 * Uso no PC com rede DK:
 *   node grupodkempreendimentos/scripts/dk-audit-espelho-nuvem-servidor.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (k && process.env[k] == null) process.env[k] = v;
  }
}

loadEnvFile("C:\\DK-SERVER\\dk-local.env");
loadEnvFile(path.join(root, ".env.local"));
loadEnvFile(path.join(root, ".env.vercel.pull"));

const officialBase = String(process.env.DK_CLOUD_SYNC_URL || "https://grupodkempreendimentos.com.br").replace(/\/$/, "");
const localBase = String(process.env.DK_SERVIDOR_LOCAL || "http://192.168.1.107:3000").replace(/\/$/, "");
const token = String(process.env.DK_PORTAL_SYNC_TOKEN || process.env.DK_API_TOKEN || "").trim();

function countArr(v) {
  return Array.isArray(v) ? v.length : 0;
}

function sumPags(locs) {
  let total = 0;
  let com = 0;
  for (const l of Array.isArray(locs) ? locs : []) {
    const n = Array.isArray(l?.portalLancamentosAluguel) ? l.portalLancamentosAluguel.length : 0;
    total += n;
    if (n > 0) com += 1;
  }
  return { total, com };
}

async function getJson(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(180000) });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

function metricsFromPayload(p) {
  const locs = p?.dk_locacoes_cadastro;
  const pag = sumPags(locs);
  return {
    clientes: countArr(p?.dk_clientes_cadastro),
    veiculos: countArr(p?.dk_veiculos_cadastro),
    locacoes: countArr(locs),
    pagamentos: pag.total,
    locComPag: pag.com,
    manutencoes: countArr(p?.dk_manutencoes_cadastro),
    manutencoesRapidas: countArr(p?.dk_manutencoes_rapidas_v1),
    finDespesas: countArr(p?.dk_financeiro_ceo_despesas_v1),
    finSituacao: countArr(p?.dk_financeiro_ceo_situacao_pag_v1),
    finCartoes: countArr(p?.dk_financeiro_ceo_cartoes_v1),
    setorMov: countArr(p?.dk_portal_setor_movimentacoes_v1),
    checklist: countArr(p?.dk_portal_checklist_historico_v1),
    funcionarios: countArr(p?.dk_funcionarios_access),
  };
}

async function main() {
  if (!token) {
    console.error("FALTA DK_PORTAL_SYNC_TOKEN");
    process.exitCode = 2;
    return;
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "X-DK-Client-Protocol": "20260913",
  };

  const snap = await getJson(`${officialBase}/api/dk-cloud-snapshot?nocache=${Date.now()}`, headers);
  const cli = await getJson(`${officialBase}/api/cadastro-clientes?nocache=${Date.now()}`, headers);
  const vei = await getJson(`${officialBase}/api/cadastro-veiculos?nocache=${Date.now()}`, headers);
  const loc = await getJson(`${officialBase}/api/dk-locacao?list=1&nocache=${Date.now()}`, headers);
  const man = await getJson(`${officialBase}/api/cadastro-manutencoes-rapidas?nocache=${Date.now()}`, headers);
  const fin = await getJson(`${officialBase}/api/cadastro-financeiro-ceo?nocache=${Date.now()}`, headers);

  const cloudPayload = snap.ok && snap.data?.payload ? { ...snap.data.payload } : {};
  const cliList = Array.isArray(cli.data?.data) ? cli.data.data : [];
  const veiList = Array.isArray(vei.data?.data) ? vei.data.data : [];
  const locList = Array.isArray(loc.data?.locacoes)
    ? loc.data.locacoes
    : Array.isArray(loc.data?.data)
      ? loc.data.data
      : [];
  const manList = Array.isArray(man.data?.data) ? man.data.data : [];
  const finBundle = fin.data?.data && typeof fin.data.data === "object" ? fin.data.data : null;
  if (cliList.length) {
    cloudPayload.dk_clientes_cadastro = cliList;
    cloudPayload.dk_portal_clientes_cadastro = cliList;
  }
  if (veiList.length) {
    cloudPayload.dk_veiculos_cadastro = veiList;
    cloudPayload.dk_portal_veiculos_cadastro = veiList;
  }
  if (locList.length) {
    cloudPayload.dk_locacoes_cadastro = locList;
    cloudPayload.dk_portal_locacoes_cadastro = locList;
  }
  if (manList.length) cloudPayload.dk_manutencoes_rapidas_v1 = manList;
  if (finBundle) {
    const sit = Array.isArray(finBundle.dk_financeiro_ceo_situacao_pag_v1)
      ? finBundle.dk_financeiro_ceo_situacao_pag_v1
      : null;
    const desp = Array.isArray(finBundle.dk_financeiro_ceo_despesas_v1)
      ? finBundle.dk_financeiro_ceo_despesas_v1
      : null;
    const cart = Array.isArray(finBundle.dk_financeiro_ceo_cartoes_v1)
      ? finBundle.dk_financeiro_ceo_cartoes_v1
      : null;
    if (sit && sit.length >= countArr(cloudPayload.dk_financeiro_ceo_situacao_pag_v1)) {
      cloudPayload.dk_financeiro_ceo_situacao_pag_v1 = sit;
    }
    if (desp && desp.length >= countArr(cloudPayload.dk_financeiro_ceo_despesas_v1)) {
      cloudPayload.dk_financeiro_ceo_despesas_v1 = desp;
    }
    if (cart && cart.length >= countArr(cloudPayload.dk_financeiro_ceo_cartoes_v1)) {
      cloudPayload.dk_financeiro_ceo_cartoes_v1 = cart;
    }
  }

  const cloud = metricsFromPayload(cloudPayload);

  const localSnapPath = "C:\\DK-SERVER\\data\\snapshot-default.json";
  let local = null;
  if (fs.existsSync(localSnapPath)) {
    const row = JSON.parse(fs.readFileSync(localSnapPath, "utf8"));
    local = metricsFromPayload(row.payload || {});
  } else {
    const localApi = await getJson(`${localBase}/api/cadastro-clientes?nocache=${Date.now()}`, headers);
    // fallback mínimo se o audit rodar fora do almoxarifado
    const locLoc = await getJson(`${localBase}/api/dk-locacao?list=1&nocache=${Date.now()}`, headers);
    const locListLocal = Array.isArray(locLoc.data?.locacoes)
      ? locLoc.data.locacoes
      : Array.isArray(locLoc.data?.data)
        ? locLoc.data.data
        : [];
    local = metricsFromPayload({
      dk_clientes_cadastro: Array.isArray(localApi.data?.data) ? localApi.data.data : [],
      dk_veiculos_cadastro: [],
      dk_locacoes_cadastro: locListLocal,
    });
  }

  const keys = Object.keys(cloud);
  console.log("=== AUDITORIA ESPELHO NUVEM × SERVIDOR ===");
  console.log("nuvem_base=" + officialBase);
  console.log("local_snap=" + (fs.existsSync(localSnapPath) ? localSnapPath : "via_api_" + localBase));
  let fails = 0;
  for (const k of keys) {
    const a = cloud[k];
    const b = local ? local[k] : null;
    const ok = a === b;
    if (!ok) fails += 1;
    console.log(`${ok ? "OK" : "DIFF"} ${k}: nuvem=${a} servidor=${b}`);
  }
  if (fails) {
    console.log(`FALHA: ${fails} divergência(s)`);
    process.exitCode = 1;
  } else {
    console.log("OK: espelho igual nos indicadores auditados");
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
