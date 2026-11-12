-- Integração VM existente ↔ letra BC A–J
-- ADITIVO. NÃO aplica vínculos automaticamente.
-- Funções seguras + auditoria + listagem para menu ACESSAR VM.
-- Efetivação de colaborador_ref só via dk_bc_vm_vincular_colaborador com p_aprovado_por.

create extension if not exists pgcrypto;

create table if not exists public.dk_bc_vm_vinculo_audit (
  id bigserial primary key,
  prefixo char(1) not null check (prefixo ~ '^[A-J]$'),
  colaborador_ref text not null,
  acao text not null check (acao in ('vincular', 'desvincular', 'recusar_proposta')),
  aprovado_por text not null,
  motivo text null,
  antes jsonb not null default '{}'::jsonb,
  depois jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists dk_bc_vm_vinculo_audit_prefixo_idx
  on public.dk_bc_vm_vinculo_audit (prefixo, created_at desc);

comment on table public.dk_bc_vm_vinculo_audit is
  'Auditoria de vínculos colaborador↔letra BC. Sem PII além do colaborador_ref técnico.';

alter table public.dk_bc_vm_vinculo_audit enable row level security;
revoke all on table public.dk_bc_vm_vinculo_audit from public, anon, authenticated;
grant select, insert on table public.dk_bc_vm_vinculo_audit to service_role;
grant usage, select on sequence public.dk_bc_vm_vinculo_audit_id_seq to service_role;

-- Propostas pendentes (não alteram dk_bc_vm.colaborador_ref).
create table if not exists public.dk_bc_vm_vinculo_proposta (
  id uuid primary key default gen_random_uuid(),
  colaborador_ref text not null,
  nome_exibicao text not null default '',
  vm_redis_ref text not null default '',
  prefixo_proposto char(1) null check (prefixo_proposto is null or prefixo_proposto ~ '^[A-J]$'),
  status text not null default 'aguardando_aprovacao'
    check (status in ('aguardando_aprovacao', 'aprovada', 'recusada', 'substituida')),
  motivo text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists dk_bc_vm_vinculo_proposta_aguardando_uidx
  on public.dk_bc_vm_vinculo_proposta (colaborador_ref)
  where status = 'aguardando_aprovacao';

comment on table public.dk_bc_vm_vinculo_proposta is
  'Propostas de associação VM Redis ↔ letra A–J. Letras nulas = pendente de decisão do proprietário.';

alter table public.dk_bc_vm_vinculo_proposta enable row level security;
revoke all on table public.dk_bc_vm_vinculo_proposta from public, anon, authenticated;
grant select, insert, update on table public.dk_bc_vm_vinculo_proposta to service_role;

create or replace function public.dk_bc_vm_vincular_colaborador(
  p_prefixo text,
  p_colaborador_ref text,
  p_aprovado_por text,
  p_motivo text default null
)
returns table (
  ok boolean,
  prefixo char(1),
  colaborador_ref text,
  reason text
)
language plpgsql
security invoker
set search_path = public, extensions
as $$
#variable_conflict use_variable
declare
  v_prefix char(1);
  v_cpf text;
  v_aprov text;
  v_row public.dk_bc_vm%rowtype;
  v_other public.dk_bc_vm%rowtype;
begin
  v_prefix := upper(nullif(btrim(coalesce(p_prefixo, '')), ''))::char(1);
  v_cpf := regexp_replace(coalesce(p_colaborador_ref, ''), '\D', '', 'g');
  v_aprov := nullif(btrim(coalesce(p_aprovado_por, '')), '');

  if v_prefix is null or v_prefix::text !~ '^[A-J]$' then
    ok := false; prefixo := null; colaborador_ref := null; reason := 'prefixo_invalido';
    return next; return;
  end if;
  if v_prefix = 'X' then
    ok := false; prefixo := null; colaborador_ref := null; reason := 'vm_x_proibida';
    return next; return;
  end if;
  if length(v_cpf) <> 11 then
    ok := false; prefixo := v_prefix; colaborador_ref := null; reason := 'colaborador_ref_invalido';
    return next; return;
  end if;
  if v_aprov is null then
    ok := false; prefixo := v_prefix; colaborador_ref := v_cpf; reason := 'aprovacao_obrigatoria';
    return next; return;
  end if;

  select * into v_row from public.dk_bc_vm v where v.prefixo = v_prefix for update;
  if not found then
    ok := false; prefixo := v_prefix; colaborador_ref := v_cpf; reason := 'vm_inexistente';
    return next; return;
  end if;

  if v_row.colaborador_ref is not null
     and regexp_replace(v_row.colaborador_ref, '\D', '', 'g') = v_cpf then
    ok := true; prefixo := v_prefix; colaborador_ref := v_cpf; reason := 'idempotente';
    return next; return;
  end if;

  if v_row.colaborador_ref is not null
     and regexp_replace(v_row.colaborador_ref, '\D', '', 'g') <> v_cpf then
    ok := false; prefixo := v_prefix; colaborador_ref := v_cpf; reason := 'letra_ja_vinculada_outro';
    return next; return;
  end if;

  select * into v_other
    from public.dk_bc_vm v
   where regexp_replace(coalesce(v.colaborador_ref, ''), '\D', '', 'g') = v_cpf
     and v.prefixo <> v_prefix
   limit 1;
  if found then
    ok := false; prefixo := v_prefix; colaborador_ref := v_cpf; reason := 'colaborador_ja_tem_letra';
    return next; return;
  end if;

  update public.dk_bc_vm v
     set colaborador_ref = v_cpf,
         updated_at = now()
   where v.prefixo = v_prefix;

  insert into public.dk_bc_vm_vinculo_audit (
    prefixo, colaborador_ref, acao, aprovado_por, motivo, antes, depois
  ) values (
    v_prefix, v_cpf, 'vincular', v_aprov, p_motivo,
    jsonb_build_object('colaborador_ref', v_row.colaborador_ref, 'status', v_row.status),
    jsonb_build_object('colaborador_ref', v_cpf, 'status', v_row.status)
  );

  ok := true; prefixo := v_prefix; colaborador_ref := v_cpf; reason := null;
  return next;
end;
$$;

-- Status do menu ACESSAR VM: último BC = last_applied_bc_no (não sinal, não fila).
create or replace function public.dk_bc_vm_listar_status_menu()
returns table (
  prefixo char(1),
  vm_id text,
  status_vm text,
  colaborador_ref text,
  configurada boolean,
  last_bc_no bigint,
  last_bc_codigo text,
  bc_central_no bigint,
  bc_central_codigo text,
  situacao_sync text
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with central as (
    select s.last_bc_no,
           r.bc_codigo
      from public.dk_bc_state s
      left join public.dk_bc_registro r on r.bc_no = s.last_bc_no
     where s.id = 1
  ),
  escopo as (
    select e.prefixo, true as tem_escopo
      from public.dk_bc_vm_escopo e
     group by e.prefixo
  ),
  pend as (
    select e.prefixo,
           count(*) filter (where e.status = 'pendente')::int as q_pend,
           count(*) filter (where e.status = 'falhou')::int as q_falhou
      from public.dk_bc_vm_sync_entrega e
     group by e.prefixo
  ),
  falhas as (
    select f.prefixo, count(*)::int as q_falha
      from public.dk_bc_vm_sync_falha f
     group by f.prefixo
  )
  select
    v.prefixo,
    v.vm_id,
    v.status,
    v.colaborador_ref,
    (
      v.colaborador_ref is not null
      and btrim(v.colaborador_ref) <> ''
      and coalesce(es.tem_escopo, false)
      and coalesce(ss.bootstrap_done, false)
    ) as configurada,
    coalesce(ss.last_applied_bc_no, 0)::bigint as last_bc_no,
    case
      when coalesce(ss.last_applied_bc_no, 0) > 0
        then public.dk_bc_codigo_do_no(ss.last_applied_bc_no)
      else null
    end as last_bc_codigo,
    c.last_bc_no as bc_central_no,
    c.bc_codigo as bc_central_codigo,
    case
      when v.colaborador_ref is null or btrim(v.colaborador_ref) = '' then 'nao_configurada'
      when not coalesce(es.tem_escopo, false) then 'nao_configurada'
      when not coalesce(ss.bootstrap_done, false) then 'nao_configurada'
      when coalesce(ss.status, 'ociosa') = 'erro'
        or coalesce(p.q_falhou, 0) > 0
        or coalesce(f.q_falha, 0) > 0
        then 'erro'
      when coalesce(ss.status, 'ociosa') in ('sincronizando', 'recuperando') then 'sincronizando'
      when coalesce(ss.last_applied_bc_no, 0) = 0 then 'nao_sincronizada'
      when coalesce(ss.last_applied_bc_no, 0) > c.last_bc_no then 'erro'
      when coalesce(ss.last_applied_bc_no, 0) < c.last_bc_no
        or coalesce(ss.pending_count, 0) > 0
        or coalesce(p.q_pend, 0) > 0
        then 'atrasada'
      when coalesce(ss.last_applied_bc_no, 0) = c.last_bc_no
        and c.last_bc_no > 0
        and coalesce(ss.pending_count, 0) = 0
        and coalesce(p.q_pend, 0) = 0
        and coalesce(p.q_falhou, 0) = 0
        and coalesce(f.q_falha, 0) = 0
        and coalesce(ss.status, 'ociosa') = 'ociosa'
        then 'atualizada'
      else 'nao_verificavel'
    end as situacao_sync
  from public.dk_bc_vm v
  cross join central c
  left join public.dk_bc_vm_sync_state ss on ss.prefixo = v.prefixo
  left join escopo es on es.prefixo = v.prefixo
  left join pend p on p.prefixo = v.prefixo
  left join falhas f on f.prefixo = v.prefixo
  where v.prefixo::text ~ '^[A-J]$'
  order by v.prefixo;
$$;

revoke all on function public.dk_bc_vm_vincular_colaborador(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.dk_bc_vm_vincular_colaborador(text, text, text, text)
  to service_role;

revoke all on function public.dk_bc_vm_listar_status_menu()
  from public, anon, authenticated;
grant execute on function public.dk_bc_vm_listar_status_menu()
  to service_role;

notify pgrst, 'reload schema';
