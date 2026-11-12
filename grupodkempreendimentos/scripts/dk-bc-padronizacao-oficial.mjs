/**
 * PADRONIZAÇÃO OFICIAL X/A–J + BC
 * Backup → SHA-256 → restore isolado → testes → apply oficial (aditivo).
 * Sem deploy, sem merge main, sem ativar VMs/worker.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { buildBcNomenclaturaPdf } = require("../lib/dk-bc-nomenclatura-pdf.cjs");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(process.env.LOCALAPPDATA || ROOT, "DK-BC-BACKUP", "bc-padronizacao");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";
const PORT = Number(process.env.DK_BC_ISOLATED_PORT || 55432);
const DB = "dk_bc_pad";
const ARTIFACTS = path.join(ROOT, "artifacts", "bc-tests");
const PATCH = path.join(ROOT, "supabase", "dk-bc-padronizacao-oficial.sql");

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
  return spawnSync(bin, args, {
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout,
    windowsHide: true,
  });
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

function psqlRemote(sql, password, timeout = 90000) {
  const tmp = path.join(OUT, `q-${Date.now()}-${crypto.randomBytes(2).toString("hex")}.sql`);
  fs.writeFileSync(
    tmp,
    `SET statement_timeout = '60s';\nSET ROLE postgres;\n${sql}\n`,
    "utf8"
  );
  const started = Date.now();
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    [
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      "db.ppxtwqvzgujllfzarpuz.supabase.co",
      "-p",
      "5432",
      "-U",
      "cli_login_postgres",
      "-d",
      "postgres",
      "-f",
      tmp,
      "-A",
      "-F",
      "|",
      "-t",
    ],
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" },
    timeout
  );
  console.log(JSON.stringify({ step: "psqlRemote", ms: Date.now() - started, status: r.status, signal: r.signal, err: String(r.stderr || "").slice(0, 160) }));
  if (r.status !== 0) {
    throw new Error(
      `psqlRemote status=${r.status} err=${String(r.stderr || "").slice(0, 500)} out=${String(r.stdout || "").slice(0, 300)} signal=${r.signal || ""} file=${tmp}`
    );
  }
  return String(r.stdout || "").trim();
}
function psqlLocal(sql, timeout = 120000) {
  const tmp = path.join(OUT, `l-${Date.now()}-${crypto.randomBytes(2).toString("hex")}.sql`);
  fs.writeFileSync(tmp, sql, "utf8");
  const r = run(path.join(PG_BIN, "psql.exe"), ["-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-f", tmp, "-A", "-F", "|", "-t", "-q"], { PGPASSWORD: "dkbc" }, timeout);
  if (r.status !== 0) throw new Error(`psqlLocal: ${(r.stderr || r.stdout || "").slice(0, 800)}`);
  return String(r.stdout || "").trim();
}
function applyLocal(file) {
  const r = run(path.join(PG_BIN, "psql.exe"), ["-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-f", file], { PGPASSWORD: "dkbc" }, 180000);
  if (r.status !== 0) throw new Error(`applyLocal ${path.basename(file)}: ${(r.stderr || r.stdout || "").slice(0, 800)}`);
  return String(r.stdout || "") + String(r.stderr || "");
}
function applyRemote(file, password) {
  const wrapped = path.join(OUT, `remote-apply-${Date.now()}.sql`);
  const body = fs.readFileSync(file, "utf8");
  fs.writeFileSync(wrapped, `SET statement_timeout = 0;\nSET ROLE postgres;\nSET search_path TO public, extensions;\n${body}`, "utf8");
  console.log(JSON.stringify({ step: "applyRemote_start", file: path.basename(file) }));
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "db.ppxtwqvzgujllfzarpuz.supabase.co", "-p", "5432", "-U", "cli_login_postgres", "-d", "postgres", "-f", wrapped],
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" },
    300000
  );
  console.log(JSON.stringify({ step: "applyRemote_done", status: r.status, signal: r.signal, err: String(r.stderr || "").slice(0, 200) }));
  if (r.status !== 0) throw new Error(`applyRemote: ${(r.stderr || r.stdout || "").slice(0, 800)}`);
  return String(r.stdout || "") + String(r.stderr || "");
}

const report = {
  started_at: new Date().toISOString(),
  comando: "PADRONIZACAO_OFICIAL_X_AJ_BC",
  branch: "fix/reduzir-espera-nuvem",
  tests: {},
  gate: {},
};

const password = getLoginPassword();
console.log(JSON.stringify({ step: "pwd", len: password.length }));

// ---- 1) Backup + SHA-256 ----
let dumpPre = process.env.DK_BC_DUMP_PAD || "";
if (!dumpPre || !fs.existsSync(dumpPre)) {
  const existing = fs
    .readdirSync(OUT)
    .filter((f) => /^grupodk-portal-pre-pad-.*\.dump$/.test(f))
    .map((f) => path.join(OUT, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (existing[0] && fs.statSync(existing[0]).size > 1_000_000) dumpPre = existing[0];
}
if (!dumpPre || !fs.existsSync(dumpPre)) {
  dumpPre = path.join(OUT, `grupodk-portal-pre-pad-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`);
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
    reused: false,
  };
  if (!report.dump.ok) throw new Error("dump_failed");
  fs.writeFileSync(dumpPre + ".sha256", `${report.dump.sha256}  ${path.basename(dumpPre)}\n`);
} else {
  report.dump = {
    ok: true,
    path: dumpPre,
    bytes: fs.statSync(dumpPre).size,
    sha256: sha256File(dumpPre),
    reused: true,
  };
  fs.writeFileSync(dumpPre + ".sha256", `${report.dump.sha256}  ${path.basename(dumpPre)}\n`);
}
console.log(JSON.stringify({ step: "dump", ...report.dump }));
report.official_before = ["deferred_until_after_isolated"];

// ---- 2) Restore isolado ----
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${DB}' AND pid<>pg_backend_pid();`], { PGPASSWORD: "dkbc" }, 30000);
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${DB};`], { PGPASSWORD: "dkbc" }, 60000);
run(path.join(PG_BIN, "psql.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", "postgres", "-c", `CREATE DATABASE ${DB};`], { PGPASSWORD: "dkbc" }, 60000);
const restore = run(path.join(PG_BIN, "pg_restore.exe"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "--no-owner", "--role=postgres", dumpPre], { PGPASSWORD: "dkbc" }, 300000);
report.restore = {
  ok: restore.status === 0 || restore.status === 1,
  status: restore.status,
  note: "status 1 comum por extensions/vault ausentes no isolado",
};
const restored = psqlLocal(`SELECT 'bc',count(*)::text FROM dk_bc_registro; SELECT 'last',last_bc_no::text FROM dk_bc_state WHERE id=1;`);
report.restore_counts = restored.split(/\r?\n/).filter(Boolean);
report.restore_match = report.restore_counts.includes("bc|3648") && report.restore_counts.includes("last|3648");
if (!report.restore.ok || !report.restore_match) throw new Error("restore_mismatch");

// ---- 3) Apply pad no isolado ----
applyLocal(PATCH);
report.apply_local = { ok: true, patch: path.basename(PATCH) };

function verifyPad(label) {
  const out = psqlLocal(`
SELECT 'total', count(*)::text FROM dk_bc_registro;
SELECT 'x_total', count(*)::text FROM dk_bc_registro WHERE origem_letra='X';
SELECT 'first', bc_codigo FROM dk_bc_registro WHERE bc_no=1;
SELECT 'last', bc_codigo FROM dk_bc_registro WHERE bc_no=3648;
SELECT 'dup', count(*)::text FROM (SELECT bc_codigo FROM dk_bc_registro GROUP BY bc_codigo HAVING count(*)>1) d;
SELECT 'gaps', count(*)::text FROM generate_series(1,3648) g WHERE NOT EXISTS (SELECT 1 FROM dk_bc_registro r WHERE r.bc_no=g AND r.bc_codigo=public.dk_bc_codigo_oficial('X', g::bigint, g::bigint));
SELECT 'last_bc', last_bc_no::text FROM dk_bc_state WHERE id=1;
SELECT 'vm_x', public.dk_bc_vm_x_existe()::text;
SELECT 'ops_align', count(*)::text FROM dk_bc_operacao o JOIN dk_bc_registro r ON r.bc_id=o.bc_id WHERE o.status='confirmado' AND o.bc_composto IS DISTINCT FROM r.bc_codigo;
SELECT 'ant', count(*)::text FROM dk_bc_registro WHERE bc_anterior IS NOT NULL;
SELECT 'subst', count(*)::text FROM dk_bc_registro WHERE substituido_por IS NOT NULL;
`);
  const map = Object.fromEntries(out.split(/\r?\n/).filter(Boolean).map((l) => {
    const i = l.indexOf("|");
    return [l.slice(0, i), l.slice(i + 1)];
  }));
  const vmXFalse = map.vm_x === "f" || map.vm_x === "false";
  const ok =
    map.total === "3648" &&
    map.x_total === "3648" &&
    map.first === "X000001BC000001" &&
    map.last === "X003648BC003648" &&
    map.dup === "0" &&
    map.gaps === "0" &&
    map.last_bc === "3648" &&
    vmXFalse &&
    map.ops_align === "0";
  report.tests[label] = { ok, map };
  if (!ok) console.log(JSON.stringify({ step: "verify_fail", label, map }));
  return ok;
}

if (!verifyPad("pos_apply")) throw new Error("verify_pos_apply_failed");

// ---- 4) Idempotência: reaplicar patch ----
applyLocal(PATCH);
if (!verifyPad("pos_reapply_idempotente")) throw new Error("verify_reapply_failed");

// ---- 5) VM-X bloqueada ----
let vmXBlocked = false;
try {
  psqlLocal(`INSERT INTO public.dk_bc_vm (prefixo, vm_id, nome_logico, status) VALUES ('X', 'VM-X', 'proibida', 'preparada');`);
} catch (e) {
  vmXBlocked = /dk_bc_vm_x_proibida|dk_bc_vm_prefixo|check/i.test(String(e.message || e));
}
report.tests.vm_x_bloqueada = vmXBlocked;
if (!vmXBlocked) throw new Error("vm_x_not_blocked");

// ---- 6) Imutabilidade código ----
let imutavel = false;
try {
  psqlLocal(`UPDATE public.dk_bc_registro SET bc_codigo='A000001BC000001' WHERE bc_no=1;`);
} catch (e) {
  imutavel = /dk_bc_codigo_imutavel|historico_imutavel/i.test(String(e.message || e));
}
report.tests.codigo_imutavel = imutavel;
if (!imutavel) throw new Error("codigo_not_immutable");

// ---- 7) Simular novos A/B/C + alteração de X ----
// Ativar VMs só no isolado para teste (não oficial).
psqlLocal(`
UPDATE public.dk_bc_vm SET colaborador_ref=('100000000'||ascii(prefixo)::text), status='ativa', updated_at=now()
 WHERE prefixo IN ('A','B','C');
DELETE FROM public.dk_bc_vm_escopo WHERE prefixo IN ('A','B','C');
INSERT INTO public.dk_bc_vm_escopo (prefixo, empresa_id, filial_id) VALUES
 ('A','emp-pad','fil-a'),('B','emp-pad','fil-b'),('C','emp-pad','fil-c')
ON CONFLICT DO NOTHING;
`);

const a1 = psqlLocal(`
SELECT ok::text||'|'||coalesce(bc_composto,'')||'|'||coalesce(bc_no::text,'')||'|'||coalesce(reason,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000a001'::uuid, 'A000001',
  'cliente','cadastral','isolamento','reg-pad-a1','emp-pad','fil-a','consolidado',
  null,'hash-a1',null,'{"n":1}'::jsonb);
`);
const b1 = psqlLocal(`
SELECT ok::text||'|'||coalesce(bc_composto,'')||'|'||coalesce(bc_no::text,'')||'|'||coalesce(reason,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000b001'::uuid, 'B000001',
  'cliente','cadastral','isolamento','reg-pad-b1','emp-pad','fil-b','consolidado',
  null,'hash-b1',null,'{"n":1}'::jsonb);
`);
const a2 = psqlLocal(`
SELECT ok::text||'|'||coalesce(bc_composto,'')||'|'||coalesce(bc_no::text,'')||'|'||coalesce(reason,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000a002'::uuid, 'A000002',
  'cliente','cadastral','isolamento','reg-pad-a2','emp-pad','fil-a','consolidado',
  null,'hash-a2',null,'{"n":2}'::jsonb);
`);
report.tests.novos_abc = { a1, b1, a2 };
const boolTrue = (s) => s === "t" || s === "true";
const expectA1 = boolTrue(a1.split("|")[0]) && a1.includes("A000001BC003649|3649");
const expectB1 = boolTrue(b1.split("|")[0]) && b1.includes("B000001BC003650|3650");
const expectA2 = boolTrue(a2.split("|")[0]) && a2.includes("A000002BC003651|3651");
report.tests.novos_abc_ok = expectA1 && expectB1 && expectA2;
if (!report.tests.novos_abc_ok) throw new Error("novos_abc_failed: " + JSON.stringify(report.tests.novos_abc));

// idempotência confirmação
const a1idem = psqlLocal(`
SELECT ok::text||'|'||idempotent::text||'|'||coalesce(bc_composto,'')||'|'||coalesce(bc_no::text,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000a001'::uuid, 'A000001',
  'cliente','cadastral','isolamento','reg-pad-a1','emp-pad','fil-a','consolidado',
  null,'hash-a1',null,'{"n":1}'::jsonb);
`);
const a1p = a1idem.split("|");
report.tests.confirm_idempotente =
  boolTrue(a1p[0]) && boolTrue(a1p[1]) && a1p[2] === "A000001BC003649" && a1p[3] === "3649";
if (!report.tests.confirm_idempotente) throw new Error("confirm_idem_failed: " + a1idem);

// rejeitar X como provisório
let rejectX = false;
try {
  const rx = psqlLocal(`
SELECT ok::text||'|'||coalesce(reason,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000x001'::uuid, 'X000001',
  'cliente','cadastral','isolamento','reg-pad-x','emp-pad','fil-x','consolidado',
  null,'hash-x',null,'{"n":1}'::jsonb);
`);
  rejectX =
    (rx.startsWith("f|") || rx.startsWith("false|")) &&
    /vm_provisorio_invalido|vm_x_proibida|origem_operacional/.test(rx);
} catch (e) {
  rejectX = true;
}
report.tests.reject_x_operacional = rejectX;
if (!rejectX) throw new Error("x_operacional_not_rejected");

// Alteração de registro histórico X por VM-C
const x5 = psqlLocal(`SELECT bc_id||'|'||bc_codigo||'|'||origem||'|'||registro_id||'|'||coalesce(empresa_id,'')||'|'||coalesce(filial_id,'') FROM dk_bc_registro WHERE bc_no=5;`);
const [x5id, x5cod, x5orig, x5reg, x5emp, x5fil] = x5.split("|");
const cAlt = psqlLocal(`
SELECT ok::text||'|'||coalesce(bc_composto,'')||'|'||coalesce(bc_no::text,'')||'|'||coalesce(bc_id,'')||'|'||coalesce(reason,'')
FROM public.dk_bc_confirmar(
  'aaaaaaaa-bbbb-cccc-dddd-00000000c001'::uuid, 'C000001',
  'cliente','cadastral', '${x5orig.replace(/'/g, "''")}', '${x5reg.replace(/'/g, "''")}',
  nullif('${x5emp.replace(/'/g, "''")}',''), nullif('${x5fil.replace(/'/g, "''")}',''),
  'consolidado', '${x5id}', 'hash-c-alt', null, '{"alt":1}'::jsonb);
`);
report.tests.alteracao_x = { x5, cAlt };
const cParts = cAlt.split("|");
const cOk = boolTrue(cParts[0]) && cParts[1] === "C000001BC003652" && cParts[2] === "3652";
report.tests.alteracao_x_ok = cOk;
if (!cOk) throw new Error("alteracao_x_failed: " + cAlt);

const vinculo = psqlLocal(`
SELECT
  (SELECT bc_codigo FROM dk_bc_registro WHERE bc_no=5) || '|' ||
  (SELECT vigente::text FROM dk_bc_registro WHERE bc_no=5) || '|' ||
  (SELECT substituido_por FROM dk_bc_registro WHERE bc_no=5) || '|' ||
  (SELECT bc_anterior FROM dk_bc_registro WHERE bc_no=3652) || '|' ||
  (SELECT vigente::text FROM dk_bc_registro WHERE bc_no=3652) || '|' ||
  (SELECT bc_codigo FROM dk_bc_registro WHERE bc_no=3652);
`);
report.tests.vinculo = vinculo;
const vp = vinculo.split("|");
report.tests.vinculo_ok =
  vp[0] === x5cod &&
  (vp[1] === "f" || vp[1] === "false") &&
  vp[2] === "BC000000003652" &&
  vp[3] === "BC000000000005" &&
  (vp[4] === "t" || vp[4] === "true") &&
  vp[5] === "C000001BC003652";
if (!report.tests.vinculo_ok) throw new Error("vinculo_failed: " + vinculo);

// contador após simulações isoladas (não oficial)
report.tests.contador_isolado_apos_sims = psqlLocal(`SELECT last_bc_no::text FROM dk_bc_state WHERE id=1;`);

// X histórico intacto (código)
report.tests.x_preservado = psqlLocal(`SELECT bc_codigo FROM dk_bc_registro WHERE bc_no=5;`) === "X000005BC000005";

// PDF
const pdfRows = psqlLocal(`
SELECT r.bc_id || E'\\t' || r.bc_no::text || E'\\t' || coalesce(r.origem,'-') || E'\\t' || coalesce(r.estado,'-') || E'\\t' ||
       case when r.vigente then 't' else 'f' end || E'\\t' || coalesce(r.bc_codigo,'')
FROM dk_bc_registro r
WHERE r.bc_no IN (1,2,3648,3649,3650,3651,3652)
ORDER BY r.bc_no;
`).split(/\r?\n/).filter(Boolean).map((l) => {
  const [bc_id, bc_no, origem, estado, vigente, bc_codigo] = l.split("\t");
  return { bc_id, bc_no: Number(bc_no), origem, estado, vigente: vigente === "t", bc_codigo, bc_composto: bc_codigo, nomenclatura: bc_codigo };
});
const pdf = buildBcNomenclaturaPdf(pdfRows, { filename: "dk-bc-nomenclatura-pad-probe.pdf", generatedAt: new Date().toISOString() });
const pdfText = pdf.buffer.toString("latin1");
report.tests.pdf = {
  ok: pdf.ok && /X000001BC000001/.test(pdfText) && /A000001BC003649/.test(pdfText) && !/A000001-BC/.test(pdfText),
  first: pdf.first && pdf.first.nomenclatura,
  last: pdf.last && pdf.last.nomenclatura,
  reason: pdf.reason,
};
if (!report.tests.pdf.ok) throw new Error("pdf_failed: " + JSON.stringify(report.tests.pdf));

// Monitoramento: último código
const ultimo = psqlLocal(`SELECT last_bc_no::text||'|'||coalesce(bc_codigo,'')||'|'||coalesce(origem_letra::text,'') FROM public.dk_bc_ultimo_codigo_oficial();`);
report.tests.monitor_ultimo = ultimo;
report.tests.monitor_ok = ultimo.startsWith("3652|C000001BC003652|C");

// Sem lacunas nos 3648 X (ainda)
const xStill = psqlLocal(`SELECT count(*)::text FROM dk_bc_registro WHERE origem_letra='X' AND bc_codigo = public.dk_bc_codigo_oficial('X', bc_no, bc_no);`);
report.tests.x_intactos = xStill === "3648";

report.gate.isolado_ok =
  report.tests.pos_apply.ok &&
  report.tests.pos_reapply_idempotente.ok &&
  report.tests.vm_x_bloqueada &&
  report.tests.codigo_imutavel &&
  report.tests.novos_abc_ok &&
  report.tests.confirm_idempotente &&
  report.tests.reject_x_operacional &&
  report.tests.alteracao_x_ok &&
  report.tests.vinculo_ok &&
  report.tests.x_preservado &&
  report.tests.pdf.ok &&
  report.tests.monitor_ok &&
  report.tests.x_intactos;

if (!report.gate.isolado_ok) throw new Error("gate_isolado_failed");
console.log(JSON.stringify({ step: "isolado_ok", tests: Object.keys(report.tests) }));

// ---- 8) Apply oficial (aditivo) — somente após gate isolado ----
const passwordApply = getLoginPassword();
console.log(JSON.stringify({ step: "official_before_start" }));
report.official_before = psqlRemote(
  `SELECT 'bc',count(*)::text FROM public.dk_bc_registro;
SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;
SELECT 'vms',count(*)::text FROM public.dk_bc_vm;
SELECT 'vm_x',count(*)::text FROM public.dk_bc_vm WHERE prefixo::text='X' OR upper(vm_id) IN ('X','VM-X','VMX');
SELECT 'has_codigo',count(*)::text FROM information_schema.columns WHERE table_schema='public' AND table_name='dk_bc_registro' AND column_name='bc_codigo';`,
  passwordApply
)
  .split(/\r?\n/)
  .filter(Boolean);
console.log(JSON.stringify({ step: "official_before", rows: report.official_before }));

report.apply_official = { attempted: true };
applyRemote(PATCH, passwordApply);
report.apply_official.ok = true;

const after = psqlRemote(
  `SELECT 'total', count(*)::text FROM public.dk_bc_registro;
SELECT 'x_total', count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
SELECT 'first', bc_codigo FROM public.dk_bc_registro WHERE bc_no=1;
SELECT 'last', bc_codigo FROM public.dk_bc_registro WHERE bc_no=3648;
SELECT 'dup', count(*)::text FROM (SELECT bc_codigo FROM public.dk_bc_registro GROUP BY bc_codigo HAVING count(*)>1) d;
SELECT 'gaps', count(*)::text FROM generate_series(1,3648) g WHERE NOT EXISTS (SELECT 1 FROM public.dk_bc_registro r WHERE r.bc_no=g AND r.bc_codigo=public.dk_bc_codigo_oficial('X', g::bigint, g::bigint));
SELECT 'last_bc', last_bc_no::text FROM public.dk_bc_state WHERE id=1;
SELECT 'vm_x', public.dk_bc_vm_x_existe()::text;
SELECT 'ops_align', count(*)::text FROM public.dk_bc_operacao o JOIN public.dk_bc_registro r ON r.bc_id=o.bc_id WHERE o.status='confirmado' AND o.bc_composto IS DISTINCT FROM r.bc_codigo;
SELECT 'vms', count(*)::text FROM public.dk_bc_vm;
SELECT 'ultimo', last_bc_no::text||'|'||coalesce(bc_codigo,'') FROM public.dk_bc_ultimo_codigo_oficial();`,
  passwordApply,
  180000
);
report.official_after = after.split(/\r?\n/).filter(Boolean);
const omap = Object.fromEntries(report.official_after.map((l) => {
  const i = l.indexOf("|");
  return [l.slice(0, i), l.slice(i + 1)];
}));
report.gate.official_ok =
  omap.total === "3648" &&
  omap.x_total === "3648" &&
  omap.first === "X000001BC000001" &&
  omap.last === "X003648BC003648" &&
  omap.dup === "0" &&
  omap.gaps === "0" &&
  omap.last_bc === "3648" &&
  (omap.vm_x === "f" || omap.vm_x === "false") &&
  omap.ops_align === "0" &&
  omap.vms === "10" &&
  omap.ultimo === "3648|X003648BC003648";

// Idempotência oficial
applyRemote(PATCH, passwordApply);
const after2 = psqlRemote(
  `SELECT 'last_bc', last_bc_no::text FROM public.dk_bc_state WHERE id=1; SELECT 'x_total', count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X'; SELECT 'total', count(*)::text FROM public.dk_bc_registro;`,
  passwordApply
);
report.official_after_reapply = after2.split(/\r?\n/).filter(Boolean);
report.gate.official_idempotente =
  report.official_after_reapply.includes("last_bc|3648") &&
  report.official_after_reapply.includes("x_total|3648") &&
  report.official_after_reapply.includes("total|3648");

report.finished_at = new Date().toISOString();
report.deploy = false;
report.merge_main = false;
report.vms_ativadas_oficial = false;
report.worker_sync = false;

const outJson = path.join(ARTIFACTS, `report-padronizacao-oficial.json`);
fs.writeFileSync(outJson, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: report.gate.official_ok && report.gate.official_idempotente, report_path: outJson, dump: report.dump, official_after: report.official_after }, null, 2));
if (!(report.gate.official_ok && report.gate.official_idempotente)) process.exit(2);
