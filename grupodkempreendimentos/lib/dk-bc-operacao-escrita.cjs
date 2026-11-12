/**
 * Escrita oficial BC: sessão → VM A–J (servidor) → provisório → confirmar → evento.
 * Nunca confia no prefixo enviado pelo browser.
 */
const crypto = require("crypto");
const { restRpc } = require("./dk-bc-registro.cjs");
const { resolverVmDaSessao } = require("./dk-bc-vm-sessao.cjs");
const { avaliarProntidaoCutover } = require("./dk-bc-cutover.cjs");

function uuidV4() {
  return crypto.randomUUID();
}

function unwrapRow(res) {
  if (!res || res.ok === false) return { ok: false, row: null, status: (res && res.status) || 503, reason: "rpc_falhou" };
  const data = res.data;
  const row = Array.isArray(data) ? data[0] : data;
  return { ok: true, row, status: res.status || 200 };
}

/**
 * Confirma operação de negócio no BC a partir da sessão autenticada.
 * @param {object} gate requireLiveSession
 * @param {object} params
 */
async function confirmarOperacaoBc(gate, params, io) {
  const p = params && typeof params === "object" ? params : {};
  const prontidao = await avaliarProntidaoCutover(io);
  if (!prontidao.ok || !prontidao.pronto) {
    return {
      ok: false,
      status: 503,
      reason: "bc_cutover_bloqueado",
      impedimentos: prontidao.impedimentos || [],
      detalhe: prontidao,
    };
  }

  const resolved = await resolverVmDaSessao(gate, io);
  if (!resolved.ok || !resolved.autorizada || !resolved.prefixo) {
    return {
      ok: false,
      status: resolved.status || 403,
      reason: resolved.reason || "vm_nao_autorizada",
      acesso: resolved.acesso || "pendente",
    };
  }

  const operationId = String(p.operation_id || p.operationId || "").trim() || uuidV4();
  const args = {
    p_operation_id: operationId,
    p_prefixo: resolved.prefixo,
    p_categoria: String(p.categoria || "").trim(),
    p_subcategoria: String(p.subcategoria || ""),
    p_origem: String(p.origem || "").trim(),
    p_registro_id: String(p.registro_id || p.registroId || "").trim(),
    p_empresa_id: p.empresa_id || p.empresaId || null,
    p_filial_id: p.filial_id || p.filialId || null,
    p_estado: p.estado || "consolidado",
    p_bc_anterior: p.bc_anterior || p.bcAnterior || null,
    p_hash_integridade: p.hash_integridade || p.hashIntegridade || null,
    p_historico_ref: p.historico_ref || p.historicoRef || null,
    p_payload: p.payload && typeof p.payload === "object" ? p.payload : {},
  };

  if (!args.p_categoria || !args.p_origem || !args.p_registro_id) {
    return { ok: false, status: 400, reason: "parametros_obrigatorios" };
  }
  if (!args.p_empresa_id) {
    return { ok: false, status: 400, reason: "empresa_obrigatoria_pos_corte" };
  }

  /* Bloqueio exclusivo atômico (opcional): fencing na mesma chamada RPC se fornecido. */
  if (p.bloqueio && p.bloqueio.tela) {
    const lockArgs = {
      p_prefixo: resolved.prefixo,
      p_tela: String(p.bloqueio.tela),
      p_empresa_id: args.p_empresa_id,
      p_filial_id: args.p_filial_id,
      p_session_id: String(p.bloqueio.session_id || gate.sessionId || gate.session_id || ""),
      p_fencing_token: p.bloqueio.fencing_token != null ? Number(p.bloqueio.fencing_token) : null,
    };
    let lockRes;
    if (io && typeof io.rpc === "function") {
      lockRes = { ok: true, data: await io.rpc("dk_bc_tela_bloqueio_validar", lockArgs) };
    } else {
      lockRes = await restRpc("dk_bc_tela_bloqueio_validar", lockArgs, io);
    }
    const lockRow = unwrapRow(lockRes).row;
    if (!lockRow || lockRow.ok !== true) {
      return {
        ok: false,
        status: 409,
        reason: (lockRow && lockRow.reason) || "bloqueio_invalido",
        bloqueio: lockRow || null,
      };
    }
  }

  let rpcRes;
  if (io && typeof io.rpc === "function") {
    rpcRes = { ok: true, data: await io.rpc("dk_bc_vm_confirmar_oficial", args) };
  } else {
    rpcRes = await restRpc("dk_bc_vm_confirmar_oficial", args, io);
  }
  const { ok: rpcOk, row, status, reason } = unwrapRow(rpcRes);
  if (!rpcOk || !row) {
    return { ok: false, status: status || 502, reason: reason || "confirmacao_indisponivel" };
  }
  if (row.ok !== true) {
    return {
      ok: false,
      status: 409,
      reason: row.reason || "confirmacao_recusada",
      prov_id: row.prov_id || null,
      status_bc: row.status || null,
      idempotent: Boolean(row.idempotent),
    };
  }

  return {
    ok: true,
    status: 200,
    prefixo: resolved.prefixo,
    operation_id: operationId,
    prov_id: row.prov_id || null,
    bc_id: row.bc_id || null,
    bc_no: row.bc_no != null ? Number(row.bc_no) : null,
    bc_codigo: row.bc_composto || null,
    idempotent: Boolean(row.idempotent),
    persistencia_oficial: "postgresql",
  };
}

module.exports = {
  confirmarOperacaoBc,
  uuidV4,
};
