/**
 * Status BC para o menu ACESSAR VM (somente leitura).
 * Não inicia sincronização. Sem vínculo → situacao = nao_configurada.
 */
const { restRpc } = require("./dk-bc-registro.cjs");

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function unwrapRpc(res) {
  if (!res) return { ok: false, rows: [] };
  const data = res.data;
  const rows = Array.isArray(data) ? data : data != null ? [data] : [];
  return { ok: res.ok !== false, rows };
}

/**
 * @returns {Promise<{ok:boolean, byCpf:Map<string,object>, central:object|null, items:object[]}>}
 */
async function listarStatusMenuBc(io) {
  try {
    let rpcRes;
    if (io && typeof io.rpc === "function") {
      rpcRes = { ok: true, data: await io.rpc("dk_bc_vm_listar_status_menu", {}) };
    } else {
      rpcRes = await restRpc("dk_bc_vm_listar_status_menu", {}, io);
    }
    const { ok, rows } = unwrapRpc(rpcRes);
    if (!ok) return { ok: false, byCpf: new Map(), central: null, items: [], reason: "rpc_fail" };

    const byCpf = new Map();
    let central = null;
    for (const row of rows || []) {
      if (!central && row.bc_central_no != null) {
        central = {
          last_bc_no: Number(row.bc_central_no) || 0,
          last_bc_codigo: row.bc_central_codigo || null,
        };
      }
      const cpf = onlyDigits(row.colaborador_ref);
      if (cpf.length === 11) {
        byCpf.set(cpf, {
          prefixo: row.prefixo || null,
          vm_id: row.vm_id || null,
          configurada: row.configurada === true,
          last_bc_no: Number(row.last_bc_no) || 0,
          last_bc_codigo: row.last_bc_codigo || null,
          bc_central_no: Number(row.bc_central_no) || 0,
          bc_central_codigo: row.bc_central_codigo || null,
          situacao_sync: row.situacao_sync || "nao_configurada",
        });
      }
    }
    return { ok: true, byCpf, central, items: rows || [] };
  } catch (e) {
    return {
      ok: false,
      byCpf: new Map(),
      central: null,
      items: [],
      reason: String(e.message || e).slice(0, 120),
    };
  }
}

module.exports = {
  listarStatusMenuBc,
  onlyDigits,
};
