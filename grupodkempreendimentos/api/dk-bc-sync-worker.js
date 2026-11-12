/**
 * POST /api/dk-bc-sync-worker — aplica lote incremental BC→VM (service/cron/owner).
 * Não usa Redis como autoridade. Cursor = dk_bc_vm_sync_state.last_applied_bc_no.
 */
const { applyApiCors, enforceRateLimit, requireLiveSession } = require("../lib/dk-portal-auth.cjs");
const { restRpc } = require("../lib/dk-bc-registro.cjs");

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
  if (req.method !== "POST") return res.status(405).json({ ok: false, reason: "method" });
  if (await enforceRateLimit(req, res, "bc-sync-worker", 60)) return;

  const cronSecret = String(process.env.CRON_SECRET || "").trim();
  const authHeader = String(req.headers.authorization || "");
  const isCron =
    Boolean(cronSecret) &&
    (authHeader === `Bearer ${cronSecret}` || String(req.headers["x-dk-backup-secret"] || "") === cronSecret);

  let gate = { ok: false };
  if (isCron) {
    gate = { ok: true, service: true, role: "owner" };
  } else {
    gate = await requireLiveSession(req, { allowCliente: false, allowEquipa: true });
    if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, reason: gate.reason || "unauthorized" });
    if (!isOwner(gate)) return res.status(403).json({ ok: false, reason: "forbidden" });
  }

  const body = parseBody(req);
  const prefixo = String(body.prefixo || "").trim().toUpperCase();
  const limite = Math.min(Math.max(Number(body.limite || body.limit || 50), 1), 200);
  const letras = /^[A-J]$/.test(prefixo) ? [prefixo] : "ABCDEFGHIJ".split("");

  const resultados = [];
  for (const p of letras) {
    const rpc = await restRpc("dk_bc_sync_aplicar_lote", { p_prefixo: p, p_limite: limite });
    const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
    resultados.push({
      prefixo: p,
      ok: Boolean(rpc.ok && row && row.ok),
      aplicados: row && row.aplicados != null ? Number(row.aplicados) : 0,
      last_bc_no: row && row.last_bc_no != null ? Number(row.last_bc_no) : null,
      reason: (row && row.reason) || (!rpc.ok ? "rpc_falhou" : null),
    });
  }

  return res.status(200).json({
    ok: true,
    readAuthority: "postgresql",
    resultados,
  });
};
