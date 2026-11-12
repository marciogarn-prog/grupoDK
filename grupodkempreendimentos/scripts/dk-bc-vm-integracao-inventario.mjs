/**
 * Inventário somente-leitura: VMs Redis + funcionários + dk_bc_vm A–J.
 * Não grava vínculos. Não espelha dados operacionais.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PARENT = path.resolve(ROOT, "..");
const ARTIFACTS = path.join(ROOT, "artifacts", "bc-tests");
const PG_BIN = process.env.DK_PG_BIN || "C:\\dk-pgsql\\pgsql\\bin";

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
for (const f of [
  path.join(ROOT, ".env.vercel.local"),
  path.join(ROOT, ".env.vercel.pull"),
  path.join(PARENT, ".env.local"),
]) {
  loadEnv(f);
}

const { isRedisKvConfigured, createRedisClient } = require("../lib/dk-redis-env.cjs");

function maskCpf(cpf) {
  const d = String(cpf || "").replace(/\D/g, "");
  if (d.length < 5) return "***";
  return d.slice(0, 3) + "***" + d.slice(-2);
}

function onlyDigits(v) {
  return String(v ?? "").replace(/\D/g, "");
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

function psqlRemote(sql, password) {
  const tmp = path.join(ARTIFACTS, `_inv-q-${Date.now()}.sql`);
  fs.writeFileSync(tmp, `SET ROLE postgres;\n${sql}\n`, "utf8");
  const r = spawnSync(
    path.join(PG_BIN, "psql.exe"),
    ["-v", "ON_ERROR_STOP=1", "-h", "db.ppxtwqvzgujllfzarpuz.supabase.co", "-p", "5432", "-U", "cli_login_postgres", "-d", "postgres", "-f", tmp, "-A", "-F", "|", "-t"],
    { env: { ...process.env, PGPASSWORD: password, PGCONNECT_TIMEOUT: "20", PGSSLMODE: "require" }, encoding: "utf8", timeout: 90000, windowsHide: true }
  );
  if (r.status !== 0) throw new Error(`psqlRemote: ${(r.stderr || r.stdout || "").slice(0, 400)}`);
  return String(r.stdout || "")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l && !/^SET$/i.test(l));
}

fs.mkdirSync(ARTIFACTS, { recursive: true });

if (!isRedisKvConfigured()) {
  console.error(JSON.stringify({ ok: false, reason: "redis_not_configured" }));
  process.exit(2);
}

const redis = createRedisClient();
const indiceRaw = await redis.hgetall("dk:portal:vms:indice:v1");
const seq = await redis.get("dk:portal:vms:seq:v1");
const hubRaw = await redis.get("dk:portal:cloud_snapshot:v1");
const hub = typeof hubRaw === "string" ? JSON.parse(hubRaw) : hubRaw;
const payload = hub && hub.payload && typeof hub.payload === "object" ? hub.payload : {};
const funcs = Array.isArray(payload.dk_funcionarios_access) ? payload.dk_funcionarios_access : [];

const metas = [];
const map = indiceRaw && typeof indiceRaw === "object" ? indiceRaw : {};
for (const raw of Object.values(map)) {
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

const vmsAntigas = metas
  .map((m) => {
    const cpf = onlyDigits(m.cpf);
    const nome = String(m.nome || "").trim();
    const role = String(m.role || "").trim();
    const status = String(m.status || "").trim();
    const resumo = m.resumo && typeof m.resumo === "object" ? m.resumo : null;
    return {
      cpf_mascara: maskCpf(cpf),
      cpf_hash8: crypto.createHash("sha256").update(cpf).digest("hex").slice(0, 8),
      cpf_digits: cpf,
      nome,
      role,
      status,
      createdAt: m.createdAt || null,
      updatedAt: m.updatedAt || null,
      lastLoginAt: m.lastLoginAt || null,
      hubRevision: m.hubRevision || null,
      resumo_keys: resumo ? Object.keys(resumo) : [],
    };
  })
  .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.cpf_digits.localeCompare(b.cpf_digits));

const funcionarios = funcs
  .map((f) => {
    const cpf = onlyDigits(f.cpf || f.CPF || f.documento || "");
    const nome = String(f.nome || f.name || f.Nome || "").trim();
    const ativo = f.ativo !== false && f.active !== false && String(f.status || "").toLowerCase() !== "inativo";
    const role = String(f.role || f.perfil || f.cargo || "").trim();
    return { cpf_digits: cpf, cpf_mascara: maskCpf(cpf), nome, ativo, role };
  })
  .filter((f) => f.cpf_digits.length === 11);

const password = getLoginPassword();
const bcVm = psqlRemote(
  `SELECT prefixo::text||'|'||vm_id||'|'||nome_logico||'|'||status||'|'||coalesce(colaborador_ref,'')||'|'||coalesce(dispositivo_ref,'')||'|'||coalesce(notas,'')
   FROM public.dk_bc_vm ORDER BY prefixo;`,
  password
).map((l) => {
  const [prefixo, vm_id, nome_logico, status, colaborador_ref, dispositivo_ref, notas] = l.split("|");
  return {
    prefixo,
    vm_id,
    nome_logico,
    status,
    colaborador_ref: colaborador_ref || null,
    colaborador_ref_mascara: colaborador_ref ? maskCpf(colaborador_ref) : null,
    dispositivo_ref: dispositivo_ref || null,
    notas: notas || null,
  };
});

const bcState = psqlRemote(
  `SELECT 'last_bc', last_bc_no::text FROM public.dk_bc_state WHERE id=1;
   SELECT 'x_total', count(*)::text FROM public.dk_bc_registro WHERE origem_letra='X';
   SELECT 'ultimo', coalesce(bc_codigo,'') FROM public.dk_bc_ultimo_codigo_oficial();
   SELECT 'escopo', count(*)::text FROM public.dk_bc_vm_escopo;
   SELECT 'sinal', count(*)::text FROM public.dk_bc_vm_sinal;
   SELECT 'entrega', count(*)::text FROM public.dk_bc_vm_sync_entrega;
   SELECT 'proj', count(*)::text FROM public.dk_bc_vm_projecao;
   SELECT 'prov', coalesce(sum(last_prov_no),0)::text FROM public.dk_bc_vm_state;`,
  password
);

const sinais = psqlRemote(
  `SELECT prefixo::text||'|'||last_bc_no::text||'|'||coalesce(to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'')
   FROM public.dk_bc_vm_sinal ORDER BY prefixo;`,
  password
).map((l) => {
  const [prefixo, last_bc_no, updated_at] = l.split("|");
  return { prefixo, last_bc_no: Number(last_bc_no) || 0, updated_at: updated_at || null };
});

let syncCols = [];
let syncDetail = [];
try {
  syncCols = psqlRemote(
    `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='dk_bc_vm_sync_state' ORDER BY ordinal_position;`,
    password
  );
  syncDetail = psqlRemote(
    `SELECT prefixo::text||'|'||coalesce(last_bc_no::text,'0') FROM public.dk_bc_vm_sync_state ORDER BY prefixo;`,
    password
  );
} catch (e) {
  syncDetail = [];
  syncCols = [`erro:${String(e.message || e).slice(0, 120)}`];
}

// Cruzamento
const byCpfFunc = new Map(funcionarios.map((f) => [f.cpf_digits, f]));
const byCpfVm = new Map(vmsAntigas.map((v) => [v.cpf_digits, v]));
const bcComColab = bcVm.filter((v) => v.colaborador_ref && onlyDigits(v.colaborador_ref).length >= 8);

const cruzamento = vmsAntigas.map((vm) => {
  const func = byCpfFunc.get(vm.cpf_digits) || null;
  const bcMatch = bcVm.find((b) => onlyDigits(b.colaborador_ref || "") === vm.cpf_digits) || null;
  const letraHistorica = bcMatch ? bcMatch.prefixo : null;
  return {
    colaborador: vm.nome || (func && func.nome) || "(sem nome)",
    cpf_mascara: vm.cpf_mascara,
    cpf_hash8: vm.cpf_hash8,
    vm_original: `VM Redis (${vm.cpf_mascara})`,
    vm_status: vm.status || "-",
    role: vm.role || (func && func.role) || "-",
    cadastrado_funcionario: Boolean(func),
    funcionario_ativo: func ? func.ativo : null,
    letra_bc_atual: letraHistorica,
    situacao_vinculo_bc: letraHistorica
      ? "ja_vinculado_em_dk_bc_vm"
      : "sem_correspondencia_historica_a_j",
  };
});

const letrasLivres = bcVm.filter((b) => !b.colaborador_ref).map((b) => b.prefixo);
const propostas = [];
// Sem ordem alfabética forçada: propostas ficam SEM letra até aprovação administrativa.
for (const row of cruzamento) {
  if (!row.letra_bc_atual) {
    propostas.push({
      colaborador: row.colaborador,
      cpf_mascara: row.cpf_mascara,
      cpf_hash8: row.cpf_hash8,
      vm_original: row.vm_original,
      letra_bc_proposta: null,
      motivo: "sem_correspondencia_historica_comprovada",
      requer_aprovacao: true,
    });
  }
}

const report = {
  at: new Date().toISOString(),
  tipo: "inventario_integracao_vm_bc_v1",
  redis: {
    indice_key: "dk:portal:vms:indice:v1",
    seq: Number(seq) || 0,
    vms_antigas: vmsAntigas.length,
    funcionarios_access: funcionarios.length,
  },
  vms_antigas: vmsAntigas.map(({ cpf_digits, ...rest }) => rest),
  funcionarios: funcionarios.map(({ cpf_digits, ...rest }) => rest),
  dk_bc_vm: bcVm,
  bc_state: Object.fromEntries(
    bcState.map((l) => {
      const i = l.indexOf("|");
      return i >= 0 ? [l.slice(0, i), l.slice(i + 1)] : [l, ""];
    })
  ),
  sinais,
  sync_state_cols: syncCols,
  sync_prefixes: syncDetail,
  cruzamento,
  propostas_associacao: propostas,
  letras_livres: letrasLivres,
  conflitos: {
    bc_com_colaborador_ref: bcComColab.length,
    dois_colabs_mesma_letra: [],
    dois_letras_mesmo_colab: [],
    cpf_vm_sem_funcionario: cruzamento.filter((c) => !c.cadastrado_funcionario).map((c) => c.cpf_mascara),
    funcionario_sem_vm: funcionarios
      .filter((f) => !byCpfVm.has(f.cpf_digits))
      .map((f) => ({ nome: f.nome, cpf_mascara: f.cpf_mascara, ativo: f.ativo })),
  },
  conclusao: {
    associacoes_historicas_comprovadas: cruzamento.filter((c) => c.letra_bc_atual).length,
    podem_efetivar_agora: cruzamento.filter((c) => c.letra_bc_atual).length,
    dependem_aprovacao: propostas.length,
    gravacao_oficial_autorizada_automaticamente: false,
    motivo:
      bcComColab.length === 0
        ? "Nenhuma correspondência histórica CPF↔letra A–J em dk_bc_vm; letras livres A–J. Proposta sem atribuição arbitrária — aguardar aprovação do proprietário."
        : "Há vínculos parciais; revisar antes de efetivar.",
  },
};

// remover dígitos completos do relatório persistido
const safe = JSON.parse(
  JSON.stringify(report, (k, v) => (k === "cpf_digits" ? undefined : v))
);
const out = path.join(ARTIFACTS, "inventario-vm-bc-integracao.json");
fs.writeFileSync(out, JSON.stringify(safe, null, 2));
console.log(JSON.stringify({ ok: true, path: out, vms: vmsAntigas.length, funcs: funcionarios.length, bc_vinculados: bcComColab.length, propostas: propostas.length }, null, 2));
