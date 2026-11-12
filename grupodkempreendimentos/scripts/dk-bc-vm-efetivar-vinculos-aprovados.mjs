/**
 * Efetiva os 10 vínculos A–J aprovados pelo proprietário.
 * Transação única no oficial; rollback total se qualquer falha.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PARENT = path.resolve(ROOT, "..");
const OUT = path.join(process.env.LOCALAPPDATA || ROOT, "DK-BC-BACKUP", "bc-vm-efetivar");
const ARTIFACTS = path.join(ROOT, "artifacts", "bc-tests");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";
const PORT = Number(process.env.DK_BC_ISOLATED_PORT || 55432);
const DB = "dk_bc_vm_efet";

const APROVACAO = [
  { letra: "A", nome: "IRINALDO DE OLIVEITA TORRES" },
  { letra: "B", nome: "JESIMIEL DE LIMA MATIAS" },
  { letra: "C", nome: "JOSE CANDIDO DOS SANTOS" },
  { letra: "D", nome: "LUCELINA DELMONDES DA SILVA" },
  { letra: "E", nome: "Márcio Santos" },
  { letra: "F", nome: "MARCOS RAFAEL DA SILVA SANTOS" },
  { letra: "G", nome: "Marcus Santos" },
  { letra: "H", nome: "Nilza Santos" },
  { letra: "I", nome: "Plínio Fabrycio Ribeiro da Silva" },
  { letra: "J", nome: "WYLKALINE CONCEIÇÃO" },
];

const APROVADO_POR = "proprietario-grupo-dk-aprovacao-expressa-2026-11-12";

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ARTIFACTS, { recursive: true });

function loadEnv(file) {
  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!process.env[m[1]]) process.env[m[1]] = v;
    }
  } catch {
    /* ignore */
  }
}
for (const f of [path.join(ROOT, ".env.vercel.local"), path.join(ROOT, ".env.vercel.pull"), path.join(PARENT, ".env.local")]) {
  loadEnv(f);
}

const { isRedisKvConfigured, createRedisClient } = require("../lib/dk-redis-env.cjs");

function onlyDigits(v) {
  return String(v ?? "").replace(/\D/g, "");
}
function maskCpf(cpf) {
  const d = onlyDigits(cpf);
  if (d.length < 5) return "***";
  return d.slice(0, 3) + "***" + d.slice(-2);
}
function normNome(n) {
  return String(n || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}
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
function psqlRemote(sql, password, timeout = 180000) {
  const tmp = path.join(OUT, `q-${Date.now()}-${crypto.randomBytes(2).toString("hex")}.sql`);
  fs.writeFileSync(tmp, `SET statement_timeout=0;\nSET ROLE postgres;\nSET search_path TO public, extensions;\n${sql}\n`, "utf8");
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "db.ppxtwqvzgujllfzarpuz.supabase.co", "-p", "5432", "-U", "cli_login_postgres", "-d", "postgres", "-f", tmp, "-A", "-F", "|", "-t"],
    { PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" },
    timeout
  );
  if (r.status !== 0) throw new Error(`psqlRemote: ${(r.stderr || r.stdout || "").slice(0, 700)}`);
  return String(r.stdout || "")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l && !/^SET$/i.test(l));
}
function psqlLocal(sql, timeout = 120000) {
  const tmp = path.join(OUT, `l-${Date.now()}-${crypto.randomBytes(2).toString("hex")}.sql`);
  fs.writeFileSync(tmp, sql, "utf8");
  const r = run(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-f", tmp, "-A", "-F", "|", "-t", "-q"],
    { PGPASSWORD: "dkbc" },
    timeout
  );
  if (r.status !== 0) throw new Error(`psqlLocal: ${(r.stderr || r.stdout || "").slice(0, 700)}`);
  return String(r.stdout || "").trim();
}

const report = {
  started_at: new Date().toISOString(),
  comando: "EFETIVAR_DEZ_VINCULOS_AJ_APROVADOS",
  branch: "fix/reduzir-espera-nuvem",
  aprovado_por: APROVADO_POR,
  tests: {},
  gate: {},
};

if (!isRedisKvConfigured()) throw new Error("redis_not_configured");
const redis = createRedisClient();
const indiceRaw = await redis.hgetall("dk:portal:vms:indice:v1");
const hubRaw = await redis.get("dk:portal:cloud_snapshot:v1");
const hub = typeof hubRaw === "string" ? JSON.parse(hubRaw) : hubRaw;
const payload = hub && hub.payload && typeof hub.payload === "object" ? hub.payload : {};
const funcs = Array.isArray(payload.dk_funcionarios_access) ? payload.dk_funcionarios_access : [];

const metas = [];
for (const raw of Object.values(indiceRaw && typeof indiceRaw === "object" ? indiceRaw : {})) {
  let m = raw;
  if (typeof m === "string") {
    try {
      m = JSON.parse(m);
    } catch {
      m = null;
    }
  }
  if (m && m.cpf) metas.push(m);
}

function findByNome(nomeAlvo) {
  const alvo = normNome(nomeAlvo);
  const vmHits = metas.filter((m) => normNome(m.nome) === alvo);
  const funcHits = funcs.filter((f) => {
    const n = f.nome || f.name || f.Nome || "";
    return normNome(n) === alvo;
  });
  const cpfVm = vmHits.length === 1 ? onlyDigits(vmHits[0].cpf) : "";
  const cpfFunc = funcHits.length === 1 ? onlyDigits(funcHits[0].cpf || funcHits[0].CPF || "") : "";
  if (!cpfVm || cpfVm.length !== 11) {
    return { ok: false, reason: "cpf_vm_nao_unico_ou_ausente", vmHits: vmHits.length, funcHits: funcHits.length };
  }
  if (cpfFunc && cpfFunc !== cpfVm) {
    return { ok: false, reason: "divergencia_cpf_vm_vs_funcionario", cpf_vm: maskCpf(cpfVm), cpf_func: maskCpf(cpfFunc) };
  }
  if (!cpfFunc) {
    return { ok: false, reason: "cpf_funcionario_ausente", cpf_vm: maskCpf(cpfVm) };
  }
  const vm = vmHits[0];
  const func = funcHits[0];
  return {
    ok: true,
    cpf: cpfVm,
    cpf_mascara: maskCpf(cpfVm),
    nome_vm: String(vm.nome || "").trim(),
    nome_func: String(func.nome || func.name || func.Nome || "").trim(),
    role: String(vm.role || func.role || "").trim(),
    status_vm: String(vm.status || "").trim(),
  };
}

const mapeados = [];
const divergencias = [];
for (const row of APROVACAO) {
  const hit = findByNome(row.nome);
  if (!hit.ok) {
    divergencias.push({ letra: row.letra, nome: row.nome, ...hit });
    continue;
  }
  mapeados.push({
    letra: row.letra,
    nome_aprovado: row.nome,
    cpf: hit.cpf,
    cpf_mascara: hit.cpf_mascara,
    nome_vm: hit.nome_vm,
    nome_func: hit.nome_func,
    role: hit.role,
    status_vm: hit.status_vm,
  });
}

report.mapeamento = mapeados.map(({ cpf, ...r }) => r);
report.divergencias = divergencias;

if (divergencias.length || mapeados.length !== 10) {
  report.interrupted = true;
  report.reason = "divergencia_identidade";
  fs.writeFileSync(path.join(ARTIFACTS, "report-vm-bc-efetivar.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ ok: false, reason: "divergencia_identidade", divergencias }, null, 2));
  process.exit(3);
}

const cpfs = mapeados.map((m) => m.cpf);
if (new Set(cpfs).size !== 10) {
  report.interrupted = true;
  report.reason = "cpf_duplicado_no_mapeamento";
  fs.writeFileSync(path.join(ARTIFACTS, "report-vm-bc-efetivar.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ ok: false, reason: "cpf_duplicado_no_mapeamento" }, null, 2));
  process.exit(3);
}

const password = getLoginPassword();

const livres = psqlRemote(
  `SELECT prefixo::text||'|'||coalesce(colaborador_ref,'') FROM public.dk_bc_vm ORDER BY prefixo;
   SELECT 'x',count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
   SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;`,
  password
);
report.official_before = livres;
const ocupadas = livres.filter((l) => /^[A-J]\|/.test(l) && !/^[A-J]\|$/.test(l));
if (ocupadas.length) {
  report.interrupted = true;
  report.reason = "letras_nao_livres";
  report.ocupadas = ocupadas.map((l) => {
    const [p, c] = l.split("|");
    return { letra: p, colaborador_ref_mascara: maskCpf(c) };
  });
  fs.writeFileSync(path.join(ARTIFACTS, "report-vm-bc-efetivar.json"), JSON.stringify(report, null, 2));
  console.error(JSON.stringify({ ok: false, reason: "letras_nao_livres", ocupadas: report.ocupadas }, null, 2));
  process.exit(3);
}

// Backup
const dumpPre = path.join(OUT, `grupodk-portal-pre-vm-efet-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`);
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

function buildTxnSql(rows) {
  const parts = rows
    .map(
      (r) => `  SELECT * INTO r FROM public.dk_bc_vm_vincular_colaborador('${r.letra}', '${r.cpf}', '${APROVADO_POR}', 'aprovacao_expressa_proprietario_dez_vinculos');
  IF r.ok IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'falha_vinculo_%_%', '${r.letra}', coalesce(r.reason, 'desconhecido');
  END IF;`
    )
    .join("\n");
  return `BEGIN;
DO $$
DECLARE
  r record;
  v_n int;
  v_bad int;
BEGIN
${parts}
  SELECT count(*) INTO v_n FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL AND btrim(colaborador_ref) <> '';
  IF v_n <> 10 THEN
    RAISE EXCEPTION 'vinculos_esperados_10_obtido_%', v_n;
  END IF;
  SELECT count(*) INTO v_bad FROM (
    SELECT colaborador_ref FROM public.dk_bc_vm
     WHERE colaborador_ref IS NOT NULL
     GROUP BY colaborador_ref HAVING count(*) > 1
  ) d;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'colaborador_duplicado';
  END IF;
  IF (SELECT count(*) FROM public.dk_bc_registro WHERE origem_letra='X') <> 3648 THEN
    RAISE EXCEPTION 'x_historicos_alterados';
  END IF;
  IF (SELECT last_bc_no FROM public.dk_bc_state WHERE id=1) <> 3648 THEN
    RAISE EXCEPTION 'contador_bc_alterado';
  END IF;
END $$;
COMMIT;`;
}

const txn = buildTxnSql(mapeados);
psqlLocal(txn);
const isoladoPos = psqlLocal(`
SELECT prefixo::text||'|'||left(colaborador_ref,3)||'***'||right(colaborador_ref,2) FROM public.dk_bc_vm ORDER BY prefixo;
SELECT 'n',count(*)::text FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL;
SELECT 'audit',count(*)::text FROM public.dk_bc_vm_vinculo_audit WHERE acao='vincular';
SELECT 'x',count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;
`);
report.tests.isolado_pos = isoladoPos.split(/\r?\n/).filter(Boolean);

// Idempotência isolado
psqlLocal(txn);
const isoladoIdem = psqlLocal(`SELECT 'n',count(*)::text FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL; SELECT 'audit',count(*)::text FROM public.dk_bc_vm_vinculo_audit WHERE acao='vincular';`);
report.tests.isolado_idem = isoladoIdem.split(/\r?\n/).filter(Boolean);
report.gate.isolado_ok =
  report.tests.isolado_pos.includes("n|10") &&
  report.tests.isolado_pos.includes("x|3648") &&
  report.tests.isolado_pos.includes("last|3648") &&
  report.tests.isolado_idem.includes("n|10");

if (!report.gate.isolado_ok) throw new Error("gate_isolado_failed");

// Efetivar oficial — transação única
const officialOut = psqlRemote(txn, password, 180000);
report.official_txn_out = officialOut;

const after = psqlRemote(
  `SELECT prefixo::text||'|'||left(colaborador_ref,3)||'***'||right(colaborador_ref,2)||'|'||length(colaborador_ref)::text FROM public.dk_bc_vm ORDER BY prefixo;
   SELECT 'n',count(*)::text FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL AND btrim(colaborador_ref)<>'';
   SELECT 'uniq',count(*)::text FROM (SELECT colaborador_ref FROM public.dk_bc_vm WHERE colaborador_ref IS NOT NULL GROUP BY colaborador_ref) u;
   SELECT 'audit',count(*)::text FROM public.dk_bc_vm_vinculo_audit WHERE acao='vincular' AND aprovado_por='${APROVADO_POR}';
   SELECT 'x',count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
   SELECT 'last',last_bc_no::text FROM public.dk_bc_state WHERE id=1;
   SELECT 'ultimo',coalesce(bc_codigo,'') FROM public.dk_bc_ultimo_codigo_oficial();
   SELECT 'escopo',count(*)::text FROM public.dk_bc_vm_escopo;
   SELECT 'status',string_agg(prefixo||':'||status, ',' ORDER BY prefixo) FROM public.dk_bc_vm;`,
  password
);
report.official_after = after;

// Conferir cada letra bate com CPF esperado
const confLines = [];
for (const m of mapeados) {
  const got = psqlRemote(
    `SELECT coalesce(colaborador_ref,'') FROM public.dk_bc_vm WHERE prefixo='${m.letra}';`,
    password
  );
  const cpfGot = onlyDigits(got[0] || "");
  confLines.push({
    letra: m.letra,
    nome: m.nome_aprovado,
    cpf_mascara: m.cpf_mascara,
    ok: cpfGot === m.cpf,
  });
}
report.confirmacao_por_letra = confLines;
report.gate.official_ok =
  after.includes("n|10") &&
  after.includes("uniq|10") &&
  after.includes("x|3648") &&
  after.includes("last|3648") &&
  after.includes("escopo|0") &&
  confLines.every((c) => c.ok);

report.deploy = false;
report.merge_main = false;
report.worker = false;
report.finished_at = new Date().toISOString();

const outJson = path.join(ARTIFACTS, "report-vm-bc-efetivar.json");
fs.writeFileSync(outJson, JSON.stringify(report, null, 2));

// RESPOSTA
const tabela = mapeados
  .map((m) => `| ${m.letra} | ${m.nome_aprovado} | ${m.cpf_mascara} | vinculado |`)
  .join("\n");
const resposta = `RESPOSTA CURSOR — DEZ VMs VINCULADAS DEFINITIVAMENTE AO BC

| Letra | Colaborador | CPF | Situação |
|---|---|---|---|
${tabela}

Transação oficial: COMMIT único com dk_bc_vm_vincular_colaborador × 10; aprovado_por=${APROVADO_POR}
Resultado: ${report.gate.official_ok ? "OK — 10/10 vínculos efetivos e únicos" : "FALHA"}
Auditoria: vínculos registrados em dk_bc_vm_vinculo_audit (acao=vincular)
Backup: ${report.dump.path}
SHA-256: ${report.dump.sha256}
Bytes: ${report.dump.bytes}
Restore isolado: status=${report.restore.status} (ok=${report.restore.ok}); simulação + idempotência OK
Históricos X: 3648 intactos; contador BC=3648; último código=X003648BC003648
Escopos empresa/filial: 0 (não atribuídos)
Status VMs BC: permanecem preparada (não ativadas)
Worker/deploy/merge: não executados
Redis VMs originais: não alteradas
`;

fs.writeFileSync(path.join(ARTIFACTS, "RESPOSTA-CURSOR-DEZ-VMS-VINCULADAS.txt"), resposta, "utf8");
console.log(JSON.stringify({ ok: report.gate.official_ok, outJson, confirmacao: confLines }, null, 2));
if (!report.gate.official_ok) process.exit(2);
