/**
 * POST /api/dk-bc-operacao — confirma operação no Banco Central (VM da sessão).
 * GET  /api/dk-bc-operacao?prontidao=1 — critérios de corte (owner).
 */
const crypto = require("crypto");
const { applyApiCors, enforceRateLimit, requireLiveSession } = require("../lib/dk-portal-auth.cjs");
const { confirmarOperacaoBc } = require("../lib/dk-bc-operacao-escrita.cjs");
const { avaliarProntidaoCutover } = require("../lib/dk-bc-cutover.cjs");

function parseBody(req) {
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  return body && typeof body === "object" ? body : {};
}

function isOwner(gate) {
  return Boolean(gate && (gate.service || String(gate.role || "").trim() === "owner"));
}

module.exports = async function handler(req, res) {
  applyApiCors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (await enforceRateLimit(req, res, "bc-operacao", 90)) return;

  const gate = await requireLiveSession(req, { allowCliente: false, allowEquipa: true });
  if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, reason: gate.reason || "unauthorized" });

  try {
    if (req.method === "GET") {
      if (String((req.query && req.query.prontidao) || "") === "1") {
        if (!isOwner(gate)) return res.status(403).json({ ok: false, reason: "forbidden" });
        const out = await avaliarProntidaoCutover();
        return res.status(200).json({ ...out, success: out.ok });
      }
      return res.status(400).json({ ok: false, reason: "query", message: "Use ?prontidao=1" });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const out = await confirmarOperacaoBc(gate, {
        operation_id: body.operation_id || body.operationId || crypto.randomUUID(),
        categoria: body.categoria,
        subcategoria: body.subcategoria,
        origem: body.origem,
        registro_id: body.registro_id || body.registroId,
        empresa_id: body.empresa_id || body.empresaId,
        filial_id: body.filial_id || body.filialId,
        estado: body.estado,
        bc_anterior: body.bc_anterior || body.bcAnterior,
        hash_integridade: body.hash_integridade || body.hashIntegridade,
        historico_ref: body.historico_ref || body.historicoRef,
        payload: body.payload,
        bloqueio: body.bloqueio || null,
      });
      return res.status(out.ok ? 200 : out.status || 409).json({ ...out, success: out.ok });
    }
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }

  return res.status(405).json({ ok: false, reason: "method" });
};
