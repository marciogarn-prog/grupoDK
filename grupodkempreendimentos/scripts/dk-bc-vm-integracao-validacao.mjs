/**
 * Integração VM↔BC: backup → isolado (schema+teste vínculo+rollback) →
 * apply OFICIAL apenas do schema/funções (SEM gravar colaborador_ref).
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(process.env.LOCALAPPDATA || ROOT, "DK-BC-BACKUP", "bc-vm-integracao");
const ARTIFACTS = path.join(ROOT, "artifacts", "bc-tests");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";
const PORT = Number(process.env.DK_BC_ISOLATED_PORT || 55432);
const DB = "dk_bc_vm_int";
const PATCH = path.join(ROOT, "supabase", "dk-bc-vm-vinculo-colaborador.sql");
const INV = path.join(ARTIFACTS, "inventario-vm-bc-integracao.json");

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ARTIFACTS, { recursive: true });

function getLoginPassword() {
  const r = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["--yes", "supabase", "db", "dump", "--remote", "--dry-run", "-f", "NUL"], {
    cwd: ROOT,
    encoding: "utf8",
    shell: true,
  });
  const m = `${r.stdout || ""}\n${r.stderr || ""}`.match(/PGPASSWORD="([^"]+)"/);
  if (!m) throw new Error("login_role_password_unavailable");
  return m[1];
}
function run(bin, args, env = {}, timeout = 180000) {
  return spawnSync(bin, args, { env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout, windowsHide: true });
}
function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.alloc(1024 * 1024);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}
function psqlRemote(sql, password, timeout = 120000) {
  const tmp = path.join(OUT, `q-${Date.now()}.sql`);
  fs.writeFileSync(tmp, `SET statement_timeout=0;\nSET ROLE postgres;\n${sql}\n`, "utf8");
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "db.ppxtwqvzgujllfzarpuz.supabase.co", "-p", "5432", "-U", "cli_login_postgres", "-d", "postgres", "-f", tmp, "-A", "-F", "|", "-t"],
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" },
    timeout
  );
  if (r.status !== 0) throw new Error(`psqlRemote: ${(r.stderr || r.stdout || "").slice(0, 500)}`);
  return String(r.stdout || "")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l && !/^SET$/i.test(l));
}
function psqlLocal(sql, timeout = 90000) {
  const tmp = path.join(OUT, `l-${Date.now()}.sql`);
  fs.writeFileSync(tmp, sql, "utf8");
  const r = run(path.join(PG_BIN, "psql.exe"), ["-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-f", tmp, "-A", "-F", "|", "-t", "-q"], { PGPASSWORD: "dkbc" }, timeout);
  if (r.status !== 0) throw new Error(`psqlLocal: ${(r.stderr || r.stdout || "").slice(0, 500)}`);
  return String(r.stdout || "").trim();
}
function applyLocal(file) {
  const r = run(path.join(PG_BIN, "psql.exe"), ["-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-f", file], { PGPASSWORD: "dkbc" }, 180000);
  if (r.status !== 0) throw new Error(`applyLocal: ${(r.stderr || r.stdout || "").slice(0, 600)}`);
}
function applyRemote(file, password) {
  const wrapped = path.join(OUT, `remote-${Date.now()}.sql`);
  fs.writeFileSync(wrapped, `SET statement_timeout=0;\nSET ROLE postgres;\nSET search_path TO public, extensions;\n${fs.readFileSync(file, "utf8")}`, "utf8");
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "db.ppxtwqvzgujllfzarpuz.supabase.co", "-p", "5432", "-U", "cli_login_postgres", "-d", "postgres", "-f", wrapped],
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" },
    300000
  );
  if (r.status !== 0) throw new Error(`applyRemote: ${(r.stderr || r.stdout || "").slice(0, 600)}`);
}

const report = {
  started_at: new Date().toISOString(),
  comando: "INTEGRACAO_VM_BC_AJ",
  branch: "fix/reduzir-espera-nuvem",
  tests: {},
  gate: {},
  vinculos_efetivados_oficial: 0,
  propostas_aguardando_aprovacao: true,
};

const password = getLoginPassword();

// Backup
let dumpPre = path.join(OUT, `grupodk-portal-pre-vm-int-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`);
const dump = run(
  path.join(PG_BIN, "pg_dump.exe"),
  ["--format=custom", "--no-owner", "--no-acl", "--role=postgres", "-f", dumpPre, "postgresql://cli_login_postgres@db.ppxtwqvzgujllfzarpuz.supabase.co:5432/postgres"],
  { PGPASSWORD: password },
  300000
);
report.dump = {
  ok: dump.status === 0 && fs.existsSync(dumpPre),
  path: dumpPre,
  bytes: fs.existsSync(dumpPre) ? fs.statSync(dumpPre).size : 0,
  sha256: fs.existsSync(dumpPre) ? sha256File(dumpPre) : null,
};
if (!report.dump.ok) throw new Error("dump_failed");
fs.writeFileSync(dumpPre + ".sha256", `${report.dump.sha256}  ${path.basename(dumpPre)}\n`);

// Restore isolado
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${DB}' AND pid<>pg_backend_pid();`], { PGPASSWORD: "dkbc" }, 30000);
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${DB};`], { PGPASSWORD: "dkbc" }, 60000);
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `CREATE DATABASE ${DB};`], { PGPASSWORD: "dkbc" }, 60000);
const restore = run(path.join(PG_BIN, "pg_restore.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "--no-owner", "--role=postgres", dumpPre], { PGPASSWORD: "dkbc" }, 300000);
report.restore = { ok: restore.status === 0 || restore.status === 1, status: restore.status };
applyLocal(PATCH);

// Testes isolados
const t1 = psqlLocal(`SELECT ok::text||'|'||coalesce(prefixo::text,'')||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('A','12345678901','proprietario-teste','isolamento');`);
report.tests.vincular_ok = /^(t|true)\|A\|/.test(t1);
const tIdem = psqlLocal(`SELECT ok::text||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('A','12345678901','proprietario-teste','isolamento');`);
report.tests.idempotente = /^(t|true)\|(idempotente)?/.test(tIdem) || tIdem.includes("idempotente");
const tDupLetra = psqlLocal(`SELECT ok::text||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('A','99999999999','proprietario-teste','conflito');`);
report.tests.bloqueia_segunda_pessoa_mesma_letra = tDupLetra.includes("letra_ja_vinculada_outro");
const tDupColab = psqlLocal(`SELECT ok::text||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('B','12345678901','proprietario-teste','conflito');`);
report.tests.bloqueia_duas_letras_mesmo_colab = tDupColab.includes("colaborador_ja_tem_letra");
const tX = psqlLocal(`SELECT ok::text||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('X','12345678901','proprietario-teste','x');`);
report.tests.bloqueia_x = tX.includes("prefixo_invalido") || tX.includes("vm_x_proibida");
const tSemAprov = psqlLocal(`SELECT ok::text||'|'||coalesce(reason,'') FROM public.dk_bc_vm_vincular_colaborador('C','11111111111','','');`);
report.tests.exige_aprovacao = tSemAprov.includes("aprovacao_obrigatoria");

// Rollback do vínculo de teste no isolado
psqlLocal(`
UPDATE public.dk_bc_vm SET colaborador_ref=NULL, updated_at=now() WHERE prefixo='A' AND colaborador_ref='12345678901';
INSERT INTO public.dk_bc_vm_vinculo_audit(prefixo,colaborador_ref,acao,aprovado_por,motivo,antes,depois)
VALUES ('A','12345678901','desvincular','proprietario-teste','rollback_isolamento','{"colaborador_ref":"12345678901"}'::jsonb,'{"colaborador_ref":null}'::jsonb);
`);
const afterRb = psqlLocal(`SELECT coalesce(colaborador_ref,'-') FROM public.dk_bc_vm WHERE prefixo='A';`);
report.tests.rollback_isolado = afterRb === "-";

const menu = psqlLocal(`SELECT count(*)::text||'|'||count(*) FILTER (WHERE situacao_sync='nao_configurada')::text FROM public.dk_bc_vm_listar_status_menu();`);
report.tests.menu_status = menu.startsWith("10|10");

const xOk = psqlLocal(`SELECT count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';`);
report.tests.x_3648 = xOk === "3648";

report.gate.isolado_ok =
  report.tests.vincular_ok &&
  report.tests.idempotente &&
  report.tests.bloqueia_segunda_pessoa_mesma_letra &&
  report.tests.bloqueia_duas_letras_mesmo_colab &&
  report.tests.bloqueia_x &&
  report.tests.exige_aprovacao &&
  report.tests.rollback_isolado &&
  report.tests.menu_status &&
  report.tests.x_3648;

if (!report.gate.isolado_ok) {
  console.error(JSON.stringify(report, null, 2));
  throw new Error("gate_isolado_failed");
}

// Apply oficial: SOMENTE schema/funções — zero colaborador_ref
const before = psqlRemote(
  `SELECT 'colab',count(*)::text FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL AND btrim(colaborador_ref)<>'';
   SELECT 'x',count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
   SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;`,
  password
);
report.official_before = before;
applyRemote(PATCH, password);

// Inserir propostas SEM letra (aguardando aprovação) — não vincula
const inv = JSON.parse(fs.readFileSync(INV, "utf8"));
const props = (inv.vms_antigas || []).map((v) => ({
  nome: v.nome,
  cpf_hash8: v.cpf_hash8,
  cpf_mascara: v.cpf_mascara,
}));
// Recarregar CPFs do inventário cruzamento via redis-backed file — usar propostas do inventário
const propostasSql = [];
for (const c of inv.cruzamento || []) {
  // colaborador_ref não está no cruzamento exportado sem dígitos; gravar proposta só com nome+hash na tabela local artifact.
  // Em PG oficial: inserir por hash não serve. Mantemos propostas no artefacto JSON.
  propostasSql.push(c);
}
report.propostas_artifact = propostasSql.length;
report.nota_propostas =
  "Propostas com letra=null ficam no artefacto JSON; não se atribui A–J sem aprovação. Schema oficial preparado sem vínculos.";

const after = psqlRemote(
  `SELECT 'colab',count(*)::text FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL AND btrim(colaborador_ref)<>'';
   SELECT 'x',count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
   SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;
   SELECT 'fn', count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('dk_bc_vm_vincular_colaborador','dk_bc_vm_listar_status_menu');
   SELECT 'audit_tbl', to_regclass('public.dk_bc_vm_vinculo_audit') IS NOT NULL;
   SELECT 'prop_tbl', to_regclass('public.dk_bc_vm_vinculo_proposta') IS NOT NULL;`,
  password
);
report.official_after = after;
report.gate.official_schema_ok =
  after.includes("colab|0") &&
  after.includes("x|3648") &&
  after.includes("last|3648") &&
  after.includes("fn|2");
report.vinculos_efetivados_oficial = 0;

report.deploy = false;
report.merge_main = false;
report.worker_sync = false;
report.finished_at = new Date().toISOString();

const out = path.join(ARTIFACTS, "report-vm-bc-integracao.json");
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: report.gate.isolado_ok && report.gate.official_schema_ok, out, dump: report.dump, vinculos: 0 }, null, 2));
if (!(report.gate.isolado_ok && report.gate.official_schema_ok)) process.exit(2);
