/**
 * Após escrita de negócio bem-sucedida: confirma BC se DK_BC_CUTOVER=1.
 */
const { cutoverFlagLigada } = require("./dk-bc-cutover.cjs");
const { confirmarOperacaoBc } = require("./dk-bc-operacao-escrita.cjs");

async function anexarConfirmacaoBc(gate, bodyOut, params) {
  if (!cutoverFlagLigada()) {
    return { ok: true, skipped: true, body: bodyOut };
  }
  const bc = await confirmarOperacaoBc(gate, params);
  if (!bc.ok) {
    return {
      ok: false,
      status: bc.status || 503,
      body: {
        ok: false,
        reason: bc.reason || "bc_confirmacao_falhou",
        impedimentos: bc.impedimentos || null,
        registro_persistido: true,
        bc,
        hint: "Registro gravado no PostgreSQL; BC não confirmou — repetir com o mesmo operation_id.",
      },
    };
  }
  const next = bodyOut && typeof bodyOut === "object" ? { ...bodyOut } : { ok: true };
  next.bc = {
    prov_id: bc.prov_id,
    bc_codigo: bc.bc_codigo,
    bc_no: bc.bc_no,
    prefixo: bc.prefixo,
    idempotent: bc.idempotent,
  };
  return { ok: true, skipped: false, body: next };
}

module.exports = { anexarConfirmacaoBc };
