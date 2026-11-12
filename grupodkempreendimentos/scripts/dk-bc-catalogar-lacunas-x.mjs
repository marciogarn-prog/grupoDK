/**
 * Cataloga no histórico X os registros centrais pré-corte sem BC.
 * Idempotente. Não usa VMs A–J. Não ativa cutover.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";
const OUT = path.join(ROOT, "artifacts", "bc-tests");
fs.mkdirSync(OUT, { recursive: true });

function getLoginPassword() {
  const r = spawnSync("npx.cmd", ["--yes", "supabase", "db", "dump", "--remote", "--dry-run", "-f", "NUL"], {
    cwd: ROOT,
    encoding: "utf8",
    shell: true,
  });
  const m = `${r.stdout || ""}\n${r.stderr || ""}`.match(/PGPASSWORD="([^"]+)"/);
  if (!m) throw new Error("login_role_password_unavailable");
  return m[1];
}

function psql(sql) {
  const password = getLoginPassword();
  const tmp = path.join(OUT, `_cat-${Date.now()}.sql`);
  fs.writeFileSync(tmp, `SET ROLE postgres;\n${sql}\n`, "utf8");
  const r = spawnSync(
    path.join(PG_BIN, "psql.exe"),
    [
      "-h",
      "db.ppxtwqvzgujllfzarpuz.supabase.co",
      "-p",
      "5432",
      "-U",
      "cli_login_postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-A",
      "-F",
      "|",
      "-t",
      "-f",
      tmp,
    ],
    { env: { ...process.env, PGPASSWORD: password }, encoding: "utf8", windowsHide: true, timeout: 180000 }
  );
  try {
    fs.unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "psql_fail").slice(0, 500));
  return String(r.stdout || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l !== "SET");
}

const applySql = fs.readFileSync(path.join(ROOT, "supabase", "dk-bc-catalogar-historico-x.sql"), "utf8");
console.log("Aplicando função dk_bc_catalogar_historico_x…");
psql(applySql);

const before = {
  last: psql(`SELECT last_bc_no::text FROM dk_bc_state WHERE id=1;`)[0],
  x: psql(`SELECT count(*)::text FROM dk_bc_registro WHERE origem_letra='X';`)[0],
  locGap: psql(
    `SELECT l.id::text FROM dk_locacao l WHERE NOT EXISTS (SELECT 1 FROM dk_bc_registro r WHERE r.origem='dk_locacao' AND r.registro_id=l.id::text AND r.vigente);`
  ),
  manGap: psql(
    `SELECT m.id::text FROM dk_manutencao m WHERE NOT EXISTS (SELECT 1 FROM dk_bc_registro r WHERE r.origem='dk_manutencao' AND r.registro_id=m.id::text AND r.vigente);`
  ),
};

const results = [];
for (const id of before.locGap) {
  const op = crypto.randomUUID();
  const line = psql(
    `SELECT ok::text||'|'||coalesce(bc_no::text,'')||'|'||coalesce(bc_codigo,'')||'|'||idempotent::text||'|'||coalesce(reason,'')
     FROM public.dk_bc_catalogar_historico_x('${op}'::uuid,'locacao','dk_locacao','${id}',jsonb_build_object('id','${id}','transicao',true),null,'catalogacao_lacuna_pre_corte');`
  )[0];
  results.push({ tipo: "locacao", id, line });
}
for (const id of before.manGap) {
  const op = crypto.randomUUID();
  const safeId = id.replace(/'/g, "''");
  const line = psql(
    `SELECT ok::text||'|'||coalesce(bc_no::text,'')||'|'||coalesce(bc_codigo,'')||'|'||idempotent::text||'|'||coalesce(reason,'')
     FROM public.dk_bc_catalogar_historico_x('${op}'::uuid,'manutencao','dk_manutencao','${safeId}',jsonb_build_object('id','${safeId}','transicao',true),null,'catalogacao_lacuna_pre_corte');`
  )[0];
  results.push({ tipo: "manutencao", id, line });
}

const after = {
  last: psql(`SELECT last_bc_no::text FROM dk_bc_state WHERE id=1;`)[0],
  x: psql(`SELECT count(*)::text FROM dk_bc_registro WHERE origem_letra='X';`)[0],
  locGap: psql(
    `SELECT count(*)::text FROM dk_locacao l WHERE NOT EXISTS (SELECT 1 FROM dk_bc_registro r WHERE r.origem='dk_locacao' AND r.registro_id=l.id::text AND r.vigente);`
  )[0],
  manGap: psql(
    `SELECT count(*)::text FROM dk_manutencao m WHERE NOT EXISTS (SELECT 1 FROM dk_bc_registro r WHERE r.origem='dk_manutencao' AND r.registro_id=m.id::text AND r.vigente);`
  )[0],
  ultimo: psql(`SELECT bc_codigo FROM dk_bc_registro ORDER BY bc_no DESC LIMIT 1;`)[0],
};

const report = { at: new Date().toISOString(), before, results, after };
fs.writeFileSync(path.join(OUT, "catalogar-lacunas-x.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (after.locGap !== "0" || after.manGap !== "0") process.exit(1);
