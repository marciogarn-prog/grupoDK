-- Indicador do menu ACESSAR VM (somente leitura).
-- Não altera vínculos, escopos, bootstrap, workers nem registros BC.
-- Posição da VM = dk_bc_vm_sync_state.last_applied_bc_no.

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

revoke all on function public.dk_bc_vm_listar_status_menu()
  from public, anon, authenticated;
grant execute on function public.dk_bc_vm_listar_status_menu()
  to service_role;

notify pgrst, 'reload schema';
