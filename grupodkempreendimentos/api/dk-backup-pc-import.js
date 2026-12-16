/**
 * Importa backup do PC CEO (puxado do almox) para a nuvem oficial.
 * POST /api/dk-backup-pc-import
 * Auth: sessão equipa viva + CPF Administrador CEO.
 * Body: { payload, updated_at?, backupId?, pulledAt? }
 * Merge append-only (neverLoseCadastroPayload) — nuvem nunca perde histórico.
 */
const {
  applyApiCors,
  requireLiveSession,
  onlyDigits,
} = require("../lib/dk-portal-auth.cjs");
const { neverLoseCadastroPayload } = require("../lib/dk-append-only-merge.cjs");
const {
  isSupabaseDoormanConfigured,
  fetchSnapshotByLabel,
  upsertSnapshotByLabel,
} = require("../lib/dk-supabase-doorman.cjs");

const CEO_CPF = "03037897430";

function countKeys(payload) {
  const counts = {};
  if (!payload || typeof payload !== "object") return counts;
  for (const [k, v] of Object.entries(payload)) {
    if (Array.isArray(v)) counts[k] = v.length;
    else if (v && typeof v === "object") counts[k] = Object.keys(v).length;
    else if (v != null) counts[k] = 1;
  }
  return counts;
}

module.exports = async function handler(req, res) {
  applyApiCors(res);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, reason: "method" });
  }

  const gate = await requireLiveSession(req, { allowCliente: false, allowEquipa: true });
  if (!gate.ok) {
    return res.status(gate.status || 401).json({ ok: false, reason: gate.reason || "unauthorized" });
  }

  const cpf = onlyDigits(gate.cpf || "");
  const role = String(gate.role || "").trim();
  if (cpf !== CEO_CPF || role !== "owner") {
    return res.status(403).json({ ok: false, reason: "ceo_only" });
  }

  if (!isSupabaseDoormanConfigured()) {
    return res.status(503).json({ ok: false, reason: "supabase_not_configured" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  body = body && typeof body === "object" ? body : {};

  const payload = body.payload && typeof body.payload === "object" ? body.payload : null;
  if (!payload) {
    return res.status(400).json({ ok: false, reason: "payload_required" });
  }

  const label = "default";
  const existing = await fetchSnapshotByLabel(label);
  const existingPayload =
    existing?.ok && existing.payload && typeof existing.payload === "object" ? existing.payload : {};

  const merged = neverLoseCadastroPayload(existingPayload, payload);
  const now = new Date().toISOString();
  const updatedAt = String(body.updated_at || now);

  const up = await upsertSnapshotByLabel(label, merged, updatedAt);
  if (!up || up.ok === false) {
    return res.status(502).json({
      ok: false,
      reason: up?.reason || "upsert_failed",
      detail: up?.detail || null,
    });
  }

  return res.status(200).json({
    ok: true,
    label,
    revision: updatedAt,
    counts: countKeys(merged),
    backupId: body.backupId || null,
  });
};
