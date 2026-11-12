-- Rotina administrativa: incorpora registros centrais pré-corte sem BC à base histórica X.
-- Exceção controlada ao bloqueio dk_bc_x_somente_historico via set_config local.
-- Não usa VMs A–J. Não serve para operações normais após ativação.

create or replace function public.dk_bc_registro_codigo_insert_chk()
returns trigger
language plpgsql
as $$
begin
  if new.origem_letra = 'X' then
    if coalesce(current_setting('dk.bc_allow_x_catalog', true), '') is distinct from '1' then
      raise exception 'dk_bc_x_somente_historico' using errcode = '23514';
    end if;
  elsif new.origem_letra is not null and new.origem_letra !~ '^[A-J]$' then
    raise exception 'dk_bc_origem_letra_operacional_invalida' using errcode = '22023';
  end if;
  if new.bc_codigo is not null
     and new.origem_letra is not null
     and new.origem_seq is not null
     and new.bc_codigo is distinct from
         public.dk_bc_codigo_oficial(new.origem_letra, new.origem_seq, new.bc_no) then
    raise exception 'dk_bc_codigo_inconsistente' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.dk_bc_catalogar_historico_x(
  p_operation_id uuid,
  p_categoria text,
  p_origem text,
  p_registro_id text,
  p_payload jsonb default '{}'::jsonb,
  p_hash_integridade text default null,
  p_historico_ref text default null
)
returns table (
  ok boolean,
  bc_id text,
  bc_no bigint,
  bc_codigo text,
  idempotent boolean,
  reason text
)
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_exist public.dk_bc_operacao%rowtype;
  v_vig public.dk_bc_registro%rowtype;
  v_no bigint;
  v_bc text;
  v_seq bigint;
  v_codigo text;
  v_hash text;
  v_payload jsonb;
  v_cat text;
  v_origem text;
  v_reg text;
begin
  if p_operation_id is null then
    ok := false; bc_id := null; bc_no := null; bc_codigo := null; idempotent := false;
    reason := 'operation_id_ausente'; return next; return;
  end if;

  v_cat := nullif(btrim(coalesce(p_categoria, '')), '');
  v_origem := nullif(btrim(coalesce(p_origem, '')), '');
  v_reg := nullif(btrim(coalesce(p_registro_id, '')), '');
  if v_cat is null or v_origem is null or v_reg is null then
    ok := false; bc_id := null; bc_no := null; bc_codigo := null; idempotent := false;
    reason := 'parametros_obrigatorios'; return next; return;
  end if;

  v_payload := coalesce(p_payload, '{}'::jsonb);
  if jsonb_typeof(v_payload) <> 'object' then
    ok := false; bc_id := null; bc_no := null; bc_codigo := null; idempotent := false;
    reason := 'payload_invalido'; return next; return;
  end if;

  v_hash := public.dk_bc_conteudo_hash(
    v_cat, '', v_origem, v_reg, '', '', 'consolidado',
    '', coalesce(nullif(btrim(coalesce(p_hash_integridade, '')), ''), ''),
    coalesce(nullif(btrim(coalesce(p_historico_ref, '')), ''), ''),
    v_payload
  );

  perform 1 from public.dk_bc_state where id = 1 for update;

  select * into v_exist from public.dk_bc_operacao where operation_id = p_operation_id;
  if found and v_exist.status = 'confirmado' then
    ok := true;
    bc_id := v_exist.bc_id;
    bc_no := (select r.bc_no from public.dk_bc_registro r where r.bc_id = v_exist.bc_id);
    bc_codigo := coalesce(
      (select r.bc_codigo from public.dk_bc_registro r where r.bc_id = v_exist.bc_id),
      v_exist.bc_composto
    );
    idempotent := true;
    reason := null;
    return next; return;
  end if;

  select * into v_vig
    from public.dk_bc_registro r
   where r.origem = v_origem
     and r.registro_id = v_reg
     and coalesce(r.empresa_id, '') = ''
     and coalesce(r.filial_id, '') = ''
     and r.vigente = true
   limit 1;
  if found then
    ok := true;
    bc_id := v_vig.bc_id;
    bc_no := v_vig.bc_no;
    bc_codigo := v_vig.bc_codigo;
    idempotent := true;
    reason := 'ja_catalogado';
    return next; return;
  end if;

  select coalesce(max(origem_seq), 0) + 1 into v_seq
    from public.dk_bc_registro
   where origem_letra = 'X';

  update public.dk_bc_state
     set last_bc_no = last_bc_no + 1, updated_at = now()
   where id = 1
  returning last_bc_no into v_no;

  v_bc := public.dk_bc_format(v_no);
  v_codigo := public.dk_bc_codigo_oficial('X', v_seq, v_no);

  perform set_config('dk.bc_allow_x_catalog', '1', true);

  insert into public.dk_bc_registro (
    bc_id, bc_no, categoria, subcategoria, origem, registro_id,
    empresa_id, filial_id, estado, versao_bc, bc_anterior, vigente,
    confirmado_em, hash_integridade, historico_ref, conteudo_hash, payload,
    bc_codigo, origem_letra, origem_seq
  ) values (
    v_bc, v_no, v_cat, '', v_origem, v_reg,
    null, null, 'consolidado', v_bc, null, true,
    now(), nullif(btrim(coalesce(p_hash_integridade, '')), ''),
    nullif(btrim(coalesce(p_historico_ref, '')), ''),
    v_hash, v_payload || jsonb_build_object('catalogacao_historica_x', true, 'transicao', true),
    v_codigo, 'X', v_seq
  );

  insert into public.dk_bc_operacao (
    operation_id, status, bc_id, bc_composto, conteudo_hash, payload,
    categoria, origem, registro_id, updated_at
  ) values (
    p_operation_id, 'confirmado', v_bc, v_codigo, v_hash,
    jsonb_build_object('catalogacao_historica_x', true),
    v_cat, v_origem, v_reg, now()
  )
  on conflict (operation_id) do update
    set status = 'confirmado',
        bc_id = excluded.bc_id,
        bc_composto = excluded.bc_composto,
        conteudo_hash = excluded.conteudo_hash,
        payload = excluded.payload,
        updated_at = now();

  ok := true; bc_id := v_bc; bc_no := v_no; bc_codigo := v_codigo;
  idempotent := false; reason := null;
  return next;
end;
$$;

revoke all on function public.dk_bc_catalogar_historico_x(uuid, text, text, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.dk_bc_catalogar_historico_x(uuid, text, text, text, jsonb, text, text)
  to service_role;

notify pgrst, 'reload schema';
