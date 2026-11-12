/**
 * Status BC para o menu ACESSAR VM (somente leitura).
 * Posição oficial da VM = dk_bc_vm_sync_state.last_applied_bc_no
 * (nunca fila de entrega, nunca Redis/localStorage, nunca dk_bc_vm_sinal).
 */
const { isSupabaseDoormanConfigured } = require("./dk-supabase-doorman.cjs");

const DEFAULT_URL = "https://ppxtwqvzgujllfzarpuz.supabase.co";

function supabaseUrl() {
  return String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_URL)
    .trim()
    .replace(/\/$/, "");
}

function serviceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function maskCpf(cpf) {
  const d = onlyDigits(cpf);
  if (d.length !== 11) return "";
  return d.slice(0, 3) + ".***.***-" + d.slice(-2);
}

/**
 * Classifica a sincronização BC→VM.
 * @param {object} row
 * @returns {string}
 */
function classificarSituacaoSync(row) {
  const r = row && typeof row === "object" ? row : {};
  const temColab = Boolean(String(r.colaborador_ref || "").trim());
  const temEscopo = r.tem_escopo === true;
  const bootstrap = r.bootstrap_done === true;
  const lastNo = Number(r.last_bc_no) || 0;
  const centralNo = Number(r.bc_central_no) || 0;
  const syncStatus = String(r.sync_status || "").trim().toLowerCase();
  const pending = Number(r.pending_count) || 0;
  const hasFalhaEntrega = r.has_falha_entrega === true;
  const hasFalhaReg = r.has_falha_reg === true;
  const lastError = String(r.last_error || "").trim();

  if (!temColab || !temEscopo || !bootstrap) return "nao_configurada";
  if (syncStatus === "erro" || hasFalhaEntrega || hasFalhaReg) return "erro";
  if (syncStatus === "sincronizando" || syncStatus === "recuperando") return "sincronizando";
  if (lastNo <= 0) return "nao_sincronizada";
  if (lastNo > centralNo && centralNo > 0) return "erro";
  if (lastNo < centralNo || pending > 0) return "atrasada";
  if (
    lastNo === centralNo &&
    centralNo > 0 &&
    pending === 0 &&
    !hasFalhaEntrega &&
    !hasFalhaReg &&
    !lastError &&
    (syncStatus === "ociosa" || syncStatus === "")
  ) {
    return "atualizada";
  }
  return "nao_verificavel";
}

async function restGet(path, io) {
  if (io && typeof io.get === "function") return io.get(path);
  if (!isSupabaseDoormanConfigured()) {
    return { ok: false, status: 503, data: null, reason: "doorman_key_missing" };
  }
  const key = serviceRoleKey();
  if (!key || key.length < 40 || key.includes("SENSITIVE")) {
    return { ok: false, status: 503, data: null, reason: "service_role_missing" };
  }
  const res = await fetch(`${supabaseUrl()}/rest/v1/${path}`, {
    method: "GET",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      Accept: "application/json",
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

function indexByPrefixo(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const p = String(row.prefixo || "").toUpperCase();
    if (/^[A-J]$/.test(p)) map.set(p, row);
  }
  return map;
}

function montarItens({ vms, states, escopos, centralNo, centralCodigo, pendentes, falhasEnt, falhasReg, codigoByNo }) {
  const byCpf = new Map();
  const byPrefixo = new Map();
  const items = [];
  const central = {
    last_bc_no: centralNo,
    last_bc_codigo: centralCodigo,
  };

  for (const v of vms) {
    const prefixo = String(v.prefixo || "").toUpperCase();
    if (!/^[A-J]$/.test(prefixo)) continue;
    const st = states.get(prefixo) || {};
    const lastNo = Number(st.last_applied_bc_no) || 0;
    const pendingCount = (Number(st.pending_count) || 0) + (pendentes.has(prefixo) ? 1 : 0);
    const base = {
      prefixo,
      vm_id: v.vm_id || null,
      status_vm: v.status || null,
      colaborador_ref: v.colaborador_ref || null,
      colaborador_cpf_mask: maskCpf(v.colaborador_ref),
      tem_escopo: escopos.has(prefixo),
      bootstrap_done: st.bootstrap_done === true,
      sync_status: st.status || "ociosa",
      last_error: st.last_error || null,
      pending_count: pendingCount,
      has_falha_entrega: falhasEnt.has(prefixo),
      has_falha_reg: falhasReg.has(prefixo),
      last_bc_no: lastNo,
      last_bc_codigo: lastNo > 0 ? (codigoByNo && codigoByNo.get(lastNo)) || null : null,
      bc_central_no: centralNo,
      bc_central_codigo: centralCodigo,
    };
    const situacao_sync = classificarSituacaoSync(base);
    const item = {
      ...base,
      configurada: situacao_sync !== "nao_configurada",
      situacao_sync,
    };
    items.push(item);
    byPrefixo.set(prefixo, item);
    const cpf = onlyDigits(v.colaborador_ref);
    if (cpf.length === 11) byCpf.set(cpf, item);
  }

  items.sort((a, b) => String(a.prefixo).localeCompare(String(b.prefixo)));
  return { ok: true, byCpf, byPrefixo, central, items };
}

/**
 * Monta status a partir de linhas já lidas (ex.: psql), sem REST.
 * Cada row: prefixo, vm_id, status_vm, colaborador_ref, last_applied_bc_no,
 * bootstrap_done, sync_status, pending_count, last_error, tem_escopo,
 * q_pend, q_falhou, q_falha, bc_central_no, bc_central_codigo, last_bc_codigo
 */
function montarDeRowsBrutos(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return { ok: false, byCpf: new Map(), byPrefixo: new Map(), central: null, items: [], reason: "vazio" };
  }
  const centralNo = Number(list[0].bc_central_no) || 0;
  const centralCodigo = list[0].bc_central_codigo || null;
  const vms = [];
  const states = new Map();
  const escopos = new Set();
  const pendentes = new Set();
  const falhasEnt = new Set();
  const falhasReg = new Set();
  const codigoByNo = new Map();

  for (const r of list) {
    const prefixo = String(r.prefixo || "").toUpperCase();
    vms.push({
      prefixo,
      vm_id: r.vm_id,
      status: r.status_vm || r.status,
      colaborador_ref: r.colaborador_ref,
    });
    states.set(prefixo, {
      last_applied_bc_no: Number(r.last_applied_bc_no ?? r.last_bc_no) || 0,
      bootstrap_done: r.bootstrap_done === true || r.bootstrap_done === "t" || r.bootstrap_done === "true",
      status: r.sync_status || r.status_sync || "ociosa",
      pending_count: Number(r.pending_count) || 0,
      last_error: r.last_error || null,
    });
    if (r.tem_escopo === true || r.tem_escopo === "t" || r.tem_escopo === "true" || Number(r.tem_escopo) > 0) {
      escopos.add(prefixo);
    }
    if (Number(r.q_pend) > 0) pendentes.add(prefixo);
    if (Number(r.q_falhou) > 0) falhasEnt.add(prefixo);
    if (Number(r.q_falha) > 0) falhasReg.add(prefixo);
    const lastNo = Number(r.last_applied_bc_no ?? r.last_bc_no) || 0;
    if (lastNo > 0 && r.last_bc_codigo) codigoByNo.set(lastNo, r.last_bc_codigo);
  }

  return montarItens({
    vms,
    states,
    escopos,
    centralNo,
    centralCodigo,
    pendentes,
    falhasEnt,
    falhasReg,
    codigoByNo,
  });
}

/**
 * @returns {Promise<{ok:boolean, byCpf:Map, byPrefixo:Map, central:object|null, items:object[], reason?:string}>}
 */
async function listarStatusMenuBc(io) {
  try {
    if (io && typeof io.rows === "function") {
      return montarDeRowsBrutos(await io.rows());
    }

    const [vmsRes, stateRes, escopoRes, centralRes, pendRes, falhaEntRes, falhaRegRes] = await Promise.all([
      restGet(
        "dk_bc_vm?select=prefixo,vm_id,status,colaborador_ref&prefixo=in.(A,B,C,D,E,F,G,H,I,J)&order=prefixo.asc",
        io
      ),
      restGet(
        "dk_bc_vm_sync_state?select=prefixo,last_applied_bc_no,bootstrap_done,status,pending_count,last_error&prefixo=in.(A,B,C,D,E,F,G,H,I,J)",
        io
      ),
      restGet("dk_bc_vm_escopo?select=prefixo&prefixo=in.(A,B,C,D,E,F,G,H,I,J)", io),
      restGet("dk_bc_state?id=eq.1&select=last_bc_no", io),
      restGet(
        "dk_bc_vm_sync_entrega?select=prefixo&status=eq.pendente&prefixo=in.(A,B,C,D,E,F,G,H,I,J)",
        io
      ),
      restGet(
        "dk_bc_vm_sync_entrega?select=prefixo&status=eq.falhou&prefixo=in.(A,B,C,D,E,F,G,H,I,J)",
        io
      ),
      restGet("dk_bc_vm_sync_falha?select=prefixo&prefixo=in.(A,B,C,D,E,F,G,H,I,J)", io),
    ]);

    if (!vmsRes.ok || !stateRes.ok || !centralRes.ok) {
      return {
        ok: false,
        byCpf: new Map(),
        byPrefixo: new Map(),
        central: null,
        items: [],
        reason: vmsRes.reason || stateRes.reason || centralRes.reason || "consulta_falhou",
        status: vmsRes.status || stateRes.status || centralRes.status || 0,
      };
    }

    const vms = Array.isArray(vmsRes.data) ? vmsRes.data : [];
    const states = indexByPrefixo(Array.isArray(stateRes.data) ? stateRes.data : []);
    const escopos = new Set(
      (Array.isArray(escopoRes.data) ? escopoRes.data : []).map((r) => String(r.prefixo || "").toUpperCase())
    );
    const pendentes = new Set(
      (Array.isArray(pendRes.data) ? pendRes.data : []).map((r) => String(r.prefixo || "").toUpperCase())
    );
    const falhasEnt = new Set(
      (Array.isArray(falhaEntRes.data) ? falhaEntRes.data : []).map((r) => String(r.prefixo || "").toUpperCase())
    );
    const falhasReg = new Set(
      (Array.isArray(falhaRegRes.data) ? falhaRegRes.data : []).map((r) => String(r.prefixo || "").toUpperCase())
    );

    const centralNo = Number(
      Array.isArray(centralRes.data) && centralRes.data[0] ? centralRes.data[0].last_bc_no : 0
    );
    let centralCodigo = null;
    if (centralNo > 0) {
      const codRes = await restGet(`dk_bc_registro?bc_no=eq.${centralNo}&select=bc_codigo&limit=1`, io);
      if (codRes.ok && Array.isArray(codRes.data) && codRes.data[0]) {
        centralCodigo = codRes.data[0].bc_codigo || null;
      }
    }

    const appliedNos = [
      ...new Set(
        [...states.values()]
          .map((s) => Number(s.last_applied_bc_no) || 0)
          .filter((n) => n > 0)
      ),
    ];
    const codigoByNo = new Map();
    if (appliedNos.length) {
      const codRows = await restGet(
        `dk_bc_registro?bc_no=in.(${appliedNos.join(",")})&select=bc_no,bc_codigo`,
        io
      );
      if (codRows.ok && Array.isArray(codRows.data)) {
        for (const row of codRows.data) {
          codigoByNo.set(Number(row.bc_no), row.bc_codigo || null);
        }
      }
    }

    return montarItens({
      vms,
      states,
      escopos,
      centralNo,
      centralCodigo,
      pendentes,
      falhasEnt,
      falhasReg,
      codigoByNo,
    });
  } catch (e) {
    return {
      ok: false,
      byCpf: new Map(),
      byPrefixo: new Map(),
      central: null,
      items: [],
      reason: String(e.message || e).slice(0, 160),
    };
  }
}

function rotuloSituacao(sit) {
  switch (String(sit || "")) {
    case "atualizada":
      return "ATUALIZADA";
    case "atrasada":
      return "ATRASADA";
    case "sincronizando":
      return "SINCRONIZANDO";
    case "erro":
      return "ERRO";
    case "nao_sincronizada":
      return "NÃO SINCRONIZADA";
    case "nao_configurada":
      return "NÃO CONFIGURADA";
    case "nao_verificavel":
      return "NÃO VERIFICÁVEL";
    default:
      return "NÃO VERIFICÁVEL";
  }
}

module.exports = {
  listarStatusMenuBc,
  classificarSituacaoSync,
  montarDeRowsBrutos,
  rotuloSituacao,
  onlyDigits,
  maskCpf,
};
