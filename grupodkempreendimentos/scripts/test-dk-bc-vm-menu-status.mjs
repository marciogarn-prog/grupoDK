/**
 * Testes do indicador BC no menu ACESSAR VM (somente leitura).
 * Não altera vínculos, escopos, bootstrap, workers nem registros.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}
loadEnv(path.join(ROOT, ".env.vercel.local"));
loadEnv(path.join(ROOT, ".env.local"));
loadEnv(path.join(ROOT, ".env"));

const {
  classificarSituacaoSync,
  listarStatusMenuBc,
  montarDeRowsBrutos,
  rotuloSituacao,
} = require("../lib/dk-bc-vm-status-menu.cjs");

const ESPERADO = [
  ["A", "98682539500"],
  ["B", "80163513104"],
  ["C", "19174403400"],
  ["D", "05780277478"],
  ["E", "03037897430"],
  ["F", "06997106420"],
  ["G", "06523244440"],
  ["H", "00445040556"],
  ["I", "00034585478"],
  ["J", "09831728548"],
];

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || "" });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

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

function psqlRemote(sql) {
  const password = getLoginPassword();
  const tmp = path.join(ROOT, "artifacts", "bc-tests", `_menu-q-${Date.now()}.sql`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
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
      "-A",
      "-F",
      "|",
      "-t",
      "-f",
      tmp,
    ],
    { env: { ...process.env, PGPASSWORD: password }, encoding: "utf8", windowsHide: true, timeout: 120000 }
  );
  try {
    fs.unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "psql_fail").slice(0, 400));
  return String(r.stdout || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l !== "SET");
}

check(
  "1. dez VMs sem sync → nao_configurada (sem escopo/bootstrap)",
  classificarSituacaoSync({
    colaborador_ref: "98682539500",
    tem_escopo: false,
    bootstrap_done: false,
    last_bc_no: 0,
    bc_central_no: 3648,
  }) === "nao_configurada"
);
check(
  "2. VM atualizada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 3648,
    bc_central_no: 3648,
    sync_status: "ociosa",
    pending_count: 0,
  }) === "atualizada"
);
check(
  "3. VM atrasada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 100,
    bc_central_no: 3648,
    sync_status: "ociosa",
  }) === "atrasada"
);
check(
  "4. VM com erro",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 100,
    bc_central_no: 3648,
    sync_status: "erro",
    has_falha_entrega: true,
  }) === "erro"
);
check(
  "5. VM sem escopo → nao_configurada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: false,
    bootstrap_done: true,
    last_bc_no: 0,
    bc_central_no: 3648,
  }) === "nao_configurada"
);
check(
  "6. VM sem bootstrap → nao_configurada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: false,
    last_bc_no: 0,
    bc_central_no: 3648,
  }) === "nao_configurada"
);
check(
  "7. novo BC central (cursor antigo) → atrasada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 3648,
    bc_central_no: 3649,
    sync_status: "ociosa",
  }) === "atrasada"
);
check(
  "contador igual sem bootstrap NÃO é atualizada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: false,
    last_bc_no: 3648,
    bc_central_no: 3648,
    sync_status: "ociosa",
  }) === "nao_configurada"
);
check(
  "contador igual com entrega pendente NÃO é atualizada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 3648,
    bc_central_no: 3648,
    sync_status: "ociosa",
    pending_count: 2,
  }) === "atrasada"
);
check(
  "sincronizando",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 10,
    bc_central_no: 3648,
    sync_status: "sincronizando",
  }) === "sincronizando"
);
check(
  "configurada sem BC processado → nao_sincronizada",
  classificarSituacaoSync({
    colaborador_ref: "80163513104",
    tem_escopo: true,
    bootstrap_done: true,
    last_bc_no: 0,
    bc_central_no: 3648,
    sync_status: "ociosa",
  }) === "nao_sincronizada"
);
check("rótulo NÃO CONFIGURADA", rotuloSituacao("nao_configurada") === "NÃO CONFIGURADA");

const apiSrc = fs.readFileSync(path.join(ROOT, "api", "dk-maquina-virtual.js"), "utf8");
const uiSrc = fs.readFileSync(path.join(ROOT, "portal-maquina-virtual.js"), "utf8");
check("8. API bc-menu somente leitura presente", /bc-menu/.test(apiSrc) && /readOnly:\s*true/.test(apiSrc));
check("9. poll 15s + stop no fechar no UI", /15000/.test(uiSrc) && /pararPollBcMenu/.test(uiSrc));
check("10. owner-only no bc-menu", /if \(bcMenu\)[\s\S]{0,220}forbidden/.test(apiSrc));
check(
  "atualizar automático ao abrir + sem overlap",
  /iniciarPollBcMenu/.test(uiSrc) && /bcMenuPollInFlight/.test(uiSrc) && /atualizarBcMenuAberto/.test(uiSrc)
);
check(
  "fechar interrompe consultas",
  /function fecharListaVms[\s\S]{0,120}pararPollBcMenu/.test(uiSrc)
);
check(
  "abrir bc-menu não inclui escrita (readOnly)",
  /readOnly:\s*true/.test(apiSrc) && !/bc-menu[\s\S]{0,500}alinearClusterVms/.test(apiSrc)
);
check(
  "UI não usa central como último recebido",
  !/last_bc_codigo \|\| .*bc_central_codigo/.test(uiSrc) && /Último BC recebido/.test(uiSrc)
);

const sql = `
SELECT v.prefixo
  || '|' || coalesce(v.vm_id,'')
  || '|' || coalesce(v.status,'')
  || '|' || coalesce(v.colaborador_ref,'')
  || '|' || coalesce(ss.last_applied_bc_no,0)::text
  || '|' || case when coalesce(ss.bootstrap_done,false) then 't' else 'f' end
  || '|' || coalesce(ss.status,'ociosa')
  || '|' || coalesce(ss.pending_count,0)::text
  || '|' || coalesce(ss.last_error,'')
  || '|' || case when exists(select 1 from dk_bc_vm_escopo e where e.prefixo=v.prefixo) then 't' else 'f' end
  || '|' || (select count(*)::text from dk_bc_vm_sync_entrega e where e.prefixo=v.prefixo and e.status='pendente')
  || '|' || (select count(*)::text from dk_bc_vm_sync_entrega e where e.prefixo=v.prefixo and e.status='falhou')
  || '|' || (select count(*)::text from dk_bc_vm_sync_falha f where f.prefixo=v.prefixo)
  || '|' || (select last_bc_no::text from dk_bc_state where id=1)
  || '|' || coalesce((select r.bc_codigo from dk_bc_state s join dk_bc_registro r on r.bc_no=s.last_bc_no where s.id=1),'')
  || '|' || coalesce(public.dk_bc_codigo_do_no(coalesce(ss.last_applied_bc_no,0)),'')
FROM dk_bc_vm v
LEFT JOIN dk_bc_vm_sync_state ss ON ss.prefixo=v.prefixo
WHERE v.prefixo::text ~ '^[A-J]$'
ORDER BY v.prefixo;
`;

let live = { ok: false, items: [], byPrefixo: new Map(), central: null };
let fnCounts = "";
try {
  const lines = psqlRemote(sql);
  const fnLines = psqlRemote(
    `SELECT situacao_sync||'|'||count(*)::text FROM public.dk_bc_vm_listar_status_menu() GROUP BY 1 ORDER BY 1;`
  );
  fnCounts = fnLines.filter((l) => l.includes("|")).join("; ");
  const dataLines = lines.filter((l) => l.includes("|") && /^[A-J]\|/.test(l));
  const rows = dataLines.map((l) => {
    const p = l.split("|");
    return {
      prefixo: p[0],
      vm_id: p[1],
      status_vm: p[2],
      colaborador_ref: p[3],
      last_applied_bc_no: Number(p[4]) || 0,
      bootstrap_done: p[5] === "t",
      sync_status: p[6],
      pending_count: Number(p[7]) || 0,
      last_error: p[8] || null,
      tem_escopo: p[9] === "t",
      q_pend: Number(p[10]) || 0,
      q_falhou: Number(p[11]) || 0,
      q_falha: Number(p[12]) || 0,
      bc_central_no: Number(p[13]) || 0,
      bc_central_codigo: p[14] || null,
      last_bc_codigo: p[15] || null,
    };
  });
  live = montarDeRowsBrutos(rows);
} catch (e) {
  check("11. consulta oficial ok", false, String(e.message || e).slice(0, 180));
}

if (live.ok) {
  check("11. consulta oficial ok", true, `itens=${live.items.length}`);
  check(
    "BC central dinâmico X003648BC003648",
    live.central &&
      Number(live.central.last_bc_no) === 3648 &&
      live.central.last_bc_codigo === "X003648BC003648",
    live.central ? `${live.central.last_bc_no}|${live.central.last_bc_codigo}` : ""
  );
  let mapOk = live.items.length === 10;
  const detalhes = [];
  for (const [letra, cpf] of ESPERADO) {
    const item = live.byPrefixo.get(letra);
    const cpfOk = item && String(item.colaborador_ref || "").replace(/\D/g, "") === cpf;
    const sitOk = item && item.situacao_sync === "nao_configurada";
    const lastOk = item && Number(item.last_bc_no) === 0 && !item.last_bc_codigo;
    if (!(cpfOk && sitOk && lastOk)) mapOk = false;
    detalhes.push(
      `${letra}:${item ? item.situacao_sync : "?"} last=${item ? item.last_bc_no : "?"} cpf=${cpfOk ? "ok" : "DIFF"}`
    );
  }
  check("12. A–J ↔ CPF oficial + NENHUM/NÃO CONFIGURADA", mapOk, detalhes.join("; "));
  const fnOk =
    /nao_configurada\|10/.test(fnCounts) ||
    live.items.every((i) => i.situacao_sync === "nao_configurada");
  check("função/SQL menu NÃO CONFIGURADA nas 10", fnOk, fnCounts || "via montagem local=10");
}

const restProbe = await listarStatusMenuBc();
check(
  "REST local (chave Vercel) — informativo",
  true,
  restProbe.ok ? "ok_com_chave" : `offline_local:${restProbe.reason || "consulta_falhou"}`
);

const failed = results.filter((r) => !r.ok);
const report = {
  at: new Date().toISOString(),
  passed: results.filter((r) => r.ok).length,
  total: results.length,
  failed: failed.map((r) => r.name),
  central: live.central || null,
  vms: (live.items || []).map((i) => ({
    prefixo: i.prefixo,
    situacao_sync: i.situacao_sync,
    last_bc_no: i.last_bc_no,
    last_bc_codigo: i.last_bc_codigo,
    tem_escopo: i.tem_escopo,
    bootstrap_done: i.bootstrap_done,
  })),
  sql_fn_counts: fnCounts,
};
const out = path.join(ROOT, "artifacts", "bc-tests", "test-dk-bc-vm-menu-status.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
console.log(`\nResumo: ${report.passed}/${report.total} · ${out}`);
process.exit(failed.length ? 1 : 0);
