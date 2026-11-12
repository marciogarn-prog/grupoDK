/**
 * Prontidão do corte BC/VM — falha fechada.
 * Não ativa cutover sem critérios comprovados.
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

function cutoverFlagLigada() {
  return String(process.env.DK_BC_CUTOVER || "").trim() === "1";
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
    headers: { apikey: key, Authorization: "Bearer " + key, Accept: "application/json" },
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

/**
 * Avalia se o corte operacional pode ser ativado com segurança.
 */
async function avaliarProntidaoCutover(io) {
  const impedimentos = [];

  if (!cutoverFlagLigada()) {
    impedimentos.push({
      codigo: "flag_dk_bc_cutover_desligada",
      detalhe: "DK_BC_CUTOVER!=1 — escrita BC obrigatória ainda não autorizada no ambiente.",
    });
  }

  if (io && typeof io.snapshot === "function") {
    const snap = await io.snapshot();
    return montar(snap, impedimentos);
  }

  const [vms, escopos, syncs, state] = await Promise.all([
    restGet("dk_bc_vm?select=prefixo,status,colaborador_ref&prefixo=in.(A,B,C,D,E,F,G,H,I,J)", io),
    restGet("dk_bc_vm_escopo?select=prefixo&prefixo=in.(A,B,C,D,E,F,G,H,I,J)", io),
    restGet(
      "dk_bc_vm_sync_state?select=prefixo,bootstrap_done,last_applied_bc_no&prefixo=in.(A,B,C,D,E,F,G,H,I,J)",
      io
    ),
    restGet("dk_bc_state?id=eq.1&select=last_bc_no", io),
  ]);

  if (!vms.ok || !escopos.ok || !syncs.ok || !state.ok) {
    impedimentos.push({
      codigo: "consulta_prontidao_falhou",
      detalhe: "Não foi possível ler estado oficial das VMs/escopos/sync.",
    });
    return { ok: false, pronto: false, impedimentos, cutover_flag: cutoverFlagLigada() };
  }

  const snap = {
    vms: Array.isArray(vms.data) ? vms.data : [],
    escopos: Array.isArray(escopos.data) ? escopos.data : [],
    syncs: Array.isArray(syncs.data) ? syncs.data : [],
    last_bc_no: Array.isArray(state.data) && state.data[0] ? Number(state.data[0].last_bc_no) || 0 : 0,
  };
  return montar(snap, impedimentos);
}

function montar(snap, baseImp) {
  const impedimentos = baseImp.slice();
  const vms = snap.vms || [];
  const escopoSet = new Set((snap.escopos || []).map((e) => String(e.prefixo || "").toUpperCase()));
  const syncBy = new Map((snap.syncs || []).map((s) => [String(s.prefixo || "").toUpperCase(), s]));

  if (vms.length !== 10) {
    impedimentos.push({ codigo: "vms_incompletas", detalhe: `Esperadas 10 VMs A–J; encontradas ${vms.length}.` });
  }

  for (const letra of "ABCDEFGHIJ") {
    const vm = vms.find((v) => String(v.prefixo || "").toUpperCase() === letra);
    if (!vm) {
      impedimentos.push({ codigo: "vm_ausente", detalhe: `VM-${letra} ausente.` });
      continue;
    }
    if (!String(vm.colaborador_ref || "").trim()) {
      impedimentos.push({ codigo: "vm_sem_colaborador", detalhe: `VM-${letra} sem vínculo.` });
    }
    if (String(vm.status || "") !== "ativa") {
      impedimentos.push({
        codigo: "vm_nao_ativa",
        detalhe: `VM-${letra} status=${vm.status || "?"} (precisa ativa após autorização).`,
      });
    }
    if (!escopoSet.has(letra)) {
      impedimentos.push({
        codigo: "escopo_ausente",
        detalhe: `VM-${letra} sem empresa/filial autorizada (decisão do proprietário).`,
      });
    }
    const st = syncBy.get(letra);
    if (!st || st.bootstrap_done !== true) {
      impedimentos.push({
        codigo: "bootstrap_pendente",
        detalhe: `VM-${letra} sem bootstrap concluído.`,
      });
    }
  }

  const pronto = impedimentos.length === 0;
  return {
    ok: true,
    pronto,
    cutover_flag: cutoverFlagLigada(),
    last_bc_no: snap.last_bc_no || 0,
    impedimentos,
    mensagem: pronto
      ? "Critérios de corte satisfeitos."
      : "Corte bloqueado: há impedimentos de segurança/autorização.",
  };
}

module.exports = {
  avaliarProntidaoCutover,
  cutoverFlagLigada,
};
