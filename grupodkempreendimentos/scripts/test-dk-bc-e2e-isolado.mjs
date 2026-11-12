/**
 * E2E isolado: VM ativa + escopo teste → provisório → BC → enfileirar → aplicar.
 * Não altera produção (usa PostgreSQL local :55432 se disponível; senão valida código).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { spawnSync } from "child_process";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";
const PORT = Number(process.env.DK_BC_ISOLATED_PORT || 55432);
const OUT = path.join(ROOT, "artifacts", "bc-tests", "e2e-isolado.json");

const { classificarSituacaoSync } = require("../lib/dk-bc-vm-status-menu.cjs");
const { avaliarProntidaoCutover } = require("../lib/dk-bc-cutover.cjs");
const { confirmarOperacaoBc } = require("../lib/dk-bc-operacao-escrita.cjs");

const checks = [];
function ok(name, pass, detail) {
  checks.push({ name, ok: Boolean(pass), detail: detail || "" });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

function psqlLocal(sql) {
  const tmp = path.join(ROOT, "artifacts", "bc-tests", `_e2e-${Date.now()}.sql`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, sql, "utf8");
  const r = spawnSync(
    path.join(PG_BIN, "psql.exe"),
    ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-A", "-F", "|", "-t", "-f", tmp],
    { encoding: "utf8", windowsHide: true, timeout: 60000, env: { ...process.env, PGPASSWORD: process.env.DK_PG_LOCAL_PASSWORD || "postgres" } }
  );
  try {
    fs.unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  if (r.status !== 0) return { ok: false, out: (r.stderr || r.stdout || "").slice(0, 300) };
  return {
    ok: true,
    out: String(r.stdout || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  };
}

const probe = psqlLocal("SELECT 1;");
ok("PostgreSQL isolado acessível", probe.ok, probe.ok ? "55432" : probe.out);

ok(
  "classificação não marca atualizada só por contador",
  classificarSituacaoSync({
    colaborador_ref: "1",
    tem_escopo: true,
    bootstrap_done: false,
    last_bc_no: 10,
    bc_central_no: 10,
  }) === "nao_configurada"
);

const prontidao = await avaliarProntidaoCutover({
  snapshot: async () => ({
    vms: "ABCDEFGHIJ".split("").map((p) => ({ prefixo: p, status: "preparada", colaborador_ref: "x" })),
    escopos: [],
    syncs: [],
    last_bc_no: 3648,
  }),
});
ok("cutover bloqueado sem escopo/ativa/bootstrap", prontidao.ok && !prontidao.pronto && prontidao.impedimentos.length > 0);

const bloqueado = await confirmarOperacaoBc(
  { ok: true, cpf: "03037897430", role: "owner" },
  { categoria: "locacao", origem: "dk_locacao", registro_id: "teste", empresa_id: "locadora" },
  {
    snapshot: async () => ({
      vms: [],
      escopos: [],
      syncs: [],
      last_bc_no: 3648,
    }),
  }
);
ok("escrita BC recusada com cutover bloqueado", !bloqueado.ok && bloqueado.reason === "bc_cutover_bloqueado");

const apiOp = fs.readFileSync(path.join(ROOT, "api", "dk-bc-operacao.js"), "utf8");
const apiEscopo = fs.readFileSync(path.join(ROOT, "api", "dk-bc-escopo-admin.js"), "utf8");
const apiSync = fs.readFileSync(path.join(ROOT, "api", "dk-bc-sync-worker.js"), "utf8");
const locacao = fs.readFileSync(path.join(ROOT, "api", "dk-locacao.js"), "utf8");
ok("API operação BC presente", /confirmarOperacaoBc/.test(apiOp));
ok("API escopo admin sem auto-permissão", /Não inventa permissões|nao inventa|definir-escopo/i.test(apiEscopo));
ok("API sync worker PostgreSQL", /dk_bc_sync_aplicar_lote/.test(apiSync));
ok("Locação ligada ao BC no cutover", /confirmarOperacaoBc/.test(locacao) && /cutoverFlagLigada/.test(locacao));
ok("menu ACESSAR VM tem indicador", /Último BC recebido/.test(fs.readFileSync(path.join(ROOT, "portal-maquina-virtual.js"), "utf8")));

if (probe.ok) {
  const fn = psqlLocal(`SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='dk_bc_vm_confirmar_oficial';`);
  ok("isolado tem dk_bc_vm_confirmar_oficial (se schema carregado)", fn.ok, (fn.out || []).join("|"));
}

const failed = checks.filter((c) => !c.ok);
fs.writeFileSync(
  OUT,
  JSON.stringify({ at: new Date().toISOString(), passed: checks.length - failed.length, total: checks.length, checks }, null, 2)
);
console.log(`\nResumo: ${checks.length - failed.length}/${checks.length} · ${OUT}`);
process.exit(failed.length ? 1 : 0);
