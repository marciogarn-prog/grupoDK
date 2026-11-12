/**
 * Admin: escopo empresa/filial das VMs A–J + ativação controlada.
 * Não inventa permissões: só grava o que o owner enviar explicitamente.
 * GET  ?lista=1 — estado
 * POST acao=definir-escopo | limpar-escopo | ativar-vm | preparar-vm
 */
const { applyApiCors, enforceRateLimit, requireLiveSession } = require("../lib/dk-portal-auth.cjs");
const { isSupabaseDoormanConfigured } = require("../lib/dk-supabase-doorman.cjs");
const { avaliarProntidaoCutover } = require("../lib/dk-bc-cutover.cjs");

const DEFAULT_URL = "https://ppxtwqvzgujllfzarpuz.supabase.co";

function supabaseUrl() {
  return String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_URL)
    .trim()
    .replace(/\/$/, "");
}
function serviceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}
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

async function rest(method, path, body) {
  if (!isSupabaseDoormanConfigured()) return { ok: false, status: 503, data: { reason: "doorman_key_missing" } };
  const key = serviceRoleKey();
  if (!key || key.length < 40 || key.includes("SENSITIVE")) {
    return { ok: false, status: 503, data: { reason: "service_role_missing" } };
  }
  const res = await fetch(`${supabaseUrl()}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      Accept: "application/json",
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : "return=minimal",
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { ok: res.ok, status: res.status, data };
}

module.exports = async function handler(req, res) {
  applyApiCors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (await enforceRateLimit(req, res, "bc-escopo-admin", 40)) return;

  const gate = await requireLiveSession(req, { allowCliente: false, allowEquipa: true });
  if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, reason: gate.reason || "unauthorized" });
  if (!isOwner(gate)) return res.status(403).json({ ok: false, reason: "forbidden" });

  try {
    if (req.method === "GET") {
      const vms = await rest("GET", "dk_bc_vm?select=prefixo,vm_id,status,colaborador_ref&prefixo=in.(A,B,C,D,E,F,G,H,I,J)&order=prefixo.asc");
      const escopos = await rest("GET", "dk_bc_vm_escopo?select=id,prefixo,empresa_id,filial_id,created_at&prefixo=in.(A,B,C,D,E,F,G,H,I,J)&order=prefixo.asc");
      const prontidao = await avaliarProntidaoCutover();
      return res.status(200).json({
        ok: true,
        vms: vms.ok ? vms.data : [],
        escopos: escopos.ok ? escopos.data : [],
        prontidao,
        aviso: "Escopos só são gravados por comando explícito do proprietário. Nada é atribuído automaticamente.",
      });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const acao = String(body.acao || body.action || "").trim().toLowerCase();
      const prefixo = String(body.prefixo || "").trim().toUpperCase();
      if (!/^[A-J]$/.test(prefixo)) return res.status(400).json({ ok: false, reason: "prefixo" });

      if (acao === "definir-escopo") {
        const empresaId = String(body.empresa_id || body.empresaId || "").trim();
        const filialId = body.filial_id != null || body.filialId != null ? String(body.filial_id || body.filialId || "").trim() : null;
        if (!empresaId) return res.status(400).json({ ok: false, reason: "empresa_id_obrigatorio" });
        const out = await rest("POST", "dk_bc_vm_escopo", {
          prefixo,
          empresa_id: empresaId,
          filial_id: filialId || null,
        });
        return res.status(out.ok ? 200 : out.status || 500).json({
          ok: out.ok,
          acao,
          prefixo,
          data: out.data,
          reason: out.ok ? null : "gravação_escopo_falhou",
        });
      }

      if (acao === "limpar-escopo") {
        const out = await rest("DELETE", `dk_bc_vm_escopo?prefixo=eq.${prefixo}`);
        return res.status(out.ok ? 200 : out.status || 500).json({ ok: out.ok, acao, prefixo });
      }

      if (acao === "ativar-vm") {
        /* Ativação explícita — não faz bootstrap nem cutover. */
        const out = await rest("PATCH", `dk_bc_vm?prefixo=eq.${prefixo}`, { status: "ativa", updated_at: new Date().toISOString() });
        return res.status(out.ok ? 200 : out.status || 500).json({ ok: out.ok, acao, prefixo, status: "ativa" });
      }

      if (acao === "preparar-vm") {
        const out = await rest("PATCH", `dk_bc_vm?prefixo=eq.${prefixo}`, {
          status: "preparada",
          updated_at: new Date().toISOString(),
        });
        return res.status(out.ok ? 200 : out.status || 500).json({ ok: out.ok, acao, prefixo, status: "preparada" });
      }

      return res.status(400).json({
        ok: false,
        reason: "acao",
        message: "Use acao: definir-escopo | limpar-escopo | ativar-vm | preparar-vm",
      });
    }
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }

  return res.status(405).json({ ok: false, reason: "method" });
};
