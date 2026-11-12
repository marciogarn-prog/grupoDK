/**
 * Canário de leitura. Um contrato por vez. Não grava e não liga na tela.
 */
const {
  applyApiCors,
  enforceRateLimit,
  requirePortalAuth,
  assertEquipaClientProtocol,
  onlyDigits,
  loadOfficialSnapshotPayload,
} = require("../lib/dk-portal-auth.cjs");
const { decidirAcessoLocacao } = require("../lib/dk-locacao-pg.cjs");
const store = require("../lib/dk-pagamento-locacao-store.cjs");
const canary = require("../lib/dk-pagamento-write-canary.cjs");

function corpoJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

module.exports = async function handler(req, res) {
  applyApiCors(res);
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ ok: false, reason: "method", fallback: false });
  }
  const gate = requirePortalAuth(req, { allowCliente: false, allowEquipa: true });
  if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, reason: gate.reason || "unauthorized", fallback: false });
  const protoGate = assertEquipaClientProtocol(gate, req);
  if (!protoGate.ok) return res.status(protoGate.status || 403).json({ ok: false, reason: protoGate.reason || "forbidden", fallback: false });
  const ident = onlyDigits(gate.cpf).slice(0, 11) || String(gate.role || "equipa");
  if (await enforceRateLimit(req, res, "pagamento-locacao-leitura", 60, { identity: ident })) return;

  let funcionarios = null;
  if (!(gate.service || String(gate.role || "").trim() === "owner")) {
    try {
      const payload = await loadOfficialSnapshotPayload();
      funcionarios = payload && Array.isArray(payload.dk_funcionarios_access) ? payload.dk_funcionarios_access : [];
    } catch {
      return res.status(503).json({ ok: false, reason: "acesso_indisponivel", fallback: false });
    }
  }
  const acesso = decidirAcessoLocacao(gate, funcionarios);
  if (!acesso.ok) {
    return res.status(acesso.status || 403).json({ ok: false, reason: acesso.reason || "forbidden", fallback: false });
  }

  const q = req.query || {};
  try {
    if (req.method === "POST") {
      const body = corpoJson(req);
      if (body.mode !== "write_probe") {
        const opId = body.operation_id || body.operationId;
        if (opId) {
          const { normalizarOperacao } = require("../lib/dk-pagamento-operacao.cjs");
          const atomicLpm = require("../lib/dk-atomic-write-lpm.cjs");
          const atom = await atomicLpm.mutarPagamentoAtomico({
            operacao: normalizarOperacao(body.operacao) || body.operacao,
            pagamento: body.pagamento,
            id: body.id,
            numeroContrato: body.numeroContrato,
            expectedVersion: body.version,
            operationId: opId,
            actorUserId: onlyDigits(gate.cpf).slice(0, 11) || null,
            actorSessionId: gate.sid || null,
            route: "/api/dk-pagamento-locacao",
            method: "POST",
          });
          const bodyOut = atom.body || atom;
          if (atom.ok || (bodyOut && bodyOut.ok)) {
            const { anexarConfirmacaoBc } = require("../lib/dk-bc-pos-escrita.cjs");
            const registroId = String(
              (bodyOut.pagamento && (bodyOut.pagamento.id || bodyOut.pagamento.pgId)) || body.id || ""
            );
            const bcOut = await anexarConfirmacaoBc(gate, bodyOut, {
              operation_id: opId,
              categoria: "pagamento_locacao",
              origem: "dk_pagamento_locacao",
              registro_id: registroId,
              empresa_id: body.empresa_id || body.empresaId,
              filial_id: body.filial_id || body.filialId || null,
              estado: "consolidado",
              payload: { operacao: body.operacao || null, numeroContrato: body.numeroContrato || null },
              bloqueio: body.bloqueio || null,
            });
            if (!bcOut.ok) return res.status(bcOut.status || 503).json(bcOut.body);
            return res.status(atom.status || 200).json(bcOut.body);
          }
          return res.status(atom.status || 400).json(bodyOut);
        }
        const decisao = canary.avaliarEscritaCanario(
          {
            autenticado: true,
            numeroContrato: body.numeroContrato,
            operacao: body.operacao,
            pagamento: body.pagamento,
            version: body.version,
            id: body.id,
          },
          process.env
        );
        const http = canary.respostaHttp(decisao);
        return res.status(http.status).json(http.body);
      }
      const chaves = Object.keys(body);
      if (chaves.length !== 1) {
        return res.status(400).json({
          ok: false,
          reason: "payload_rejeitado",
          probe: true,
          mutated: false,
          inserted: 0,
          updated: 0,
          fallback: false,
        });
      }
      const out = await store.probeEscrita();
      return res.status(out.status || (out.ok ? 200 : 503)).json(out);
    }
    const numero = String(q.numeroContrato || q.numero || "").trim();
    const removidos = String(q.scope || "").trim() === "removidos";
    const out = removidos
      ? await store.listarRemovidosPorContrato(numero)
      : await store.listarPorContrato(numero);
    return res.status(out.ok ? 200 : out.status || 503).json(out);
  } catch (err) {
    console.error("[dk-pagamento-locacao]", err && err.message ? err.message : "erro");
    return res.status(500).json({ ok: false, reason: "erro_interno", source: store.FONTE, fallback: false });
  }
};
