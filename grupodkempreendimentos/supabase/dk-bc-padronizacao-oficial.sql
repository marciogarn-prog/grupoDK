-- PADRONIZAÇÃO OFICIAL X/A–J + BC — Sistema DK
-- ADITIVO: preserva bc_id/bc_no/PK/FK; não renumera contador; não cria VM-X.
-- Código oficial: LETRA + SEQ_ORIGEM(>=6) + BC + SEQ_CENTRAL(>=6) sem hífen.
-- Histórico: X000001BC000001 … X003648BC003648 (posição = bc_no).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Funções canônicas de formatação
-- ---------------------------------------------------------------------------
create or replace function public.dk_bc_pad_seq(p_no bigint)
returns text
language sql
immutable
as $$
  select case
    when p_no is null or p_no < 1 then null
    else lpad(p_no::text, greatest(6, length(p_no::text)), '0')
  end;
$$;

create or replace function public.dk_bc_codigo_oficial(
  p_letra text,
  p_origem_seq bigint,
  p_bc_no bigint
)
returns text
language plpgsql
immutable
as $$
declare
  v_letra text;
begin
  v_letra := upper(nullif(btrim(coalesce(p_letra, '')), ''));
  if v_letra is null or v_letra !~ '^[A-JX]$' then
    raise exception 'dk_bc_codigo_letra_invalida' using errcode = '22023';
  end if;
  if p_origem_seq is null or p_origem_seq < 1 then
    raise exception 'dk_bc_codigo_origem_seq_invalida' using errcode = '22023';
  end if;
  if p_bc_no is null or p_bc_no < 1 then
    raise exception 'dk_bc_codigo_bc_no_invalido' using errcode = '22023';
  end if;
  return v_letra
    || public.dk_bc_pad_seq(p_origem_seq)
    || 'BC'
    || public.dk_bc_pad_seq(p_bc_no);
end;
$$;

comment on function public.dk_bc_codigo_oficial(text, bigint, bigint) is
  'Identificador oficial: LETRA+SEQ_ORIGEM+BC+SEQ_CENTRAL (mín. 6 dígitos, sem hífen). X=histórico pré-VM.';

-- ---------------------------------------------------------------------------
-- 2) Colunas canônicas aditivas (sem reescrever PK/FK)
-- ---------------------------------------------------------------------------
alter table public.dk_bc_registro
  add column if not exists bc_codigo text;

alter table public.dk_bc_registro
  add column if not exists origem_letra char(1);

alter table public.dk_bc_registro
  add column if not exists origem_seq bigint;

comment on column public.dk_bc_registro.bc_codigo is
  'Identificador oficial persistente (X/A–J + seq origem + BC + seq central).';
comment on column public.dk_bc_registro.origem_letra is
  'Letra de origem: X=histórico pré-VM; A–J=VM operacional. Nunca inventar origem.';
comment on column public.dk_bc_registro.origem_seq is
  'Sequencial da origem (X alinhado a bc_no histórico; A–J = contador provisório da VM).';

create or replace function public.dk_bc_codigo_do_no(p_bc_no bigint)
returns text
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select r.bc_codigo
    from public.dk_bc_registro r
   where r.bc_no = p_bc_no;
$$;

create or replace function public.dk_bc_ultimo_codigo_oficial()
returns table (
  last_bc_no bigint,
  bc_codigo text,
  bc_id text,
  origem_letra char(1)
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select s.last_bc_no,
         r.bc_codigo,
         r.bc_id,
         r.origem_letra
    from public.dk_bc_state s
    left join public.dk_bc_registro r on r.bc_no = s.last_bc_no
   where s.id = 1;
$$;

-- Preenchimento idempotente dos 3.648 históricos (não consome contador BC).
update public.dk_bc_registro r
   set bc_codigo = public.dk_bc_codigo_oficial('X', r.bc_no, r.bc_no),
       origem_letra = 'X',
       origem_seq = r.bc_no
 where r.bc_codigo is null
    or r.origem_letra is null
    or r.origem_seq is null;

-- Alinha bc_composto apresentado (operação) ao código oficial, sem alterar bc_id.
update public.dk_bc_operacao o
   set bc_composto = r.bc_codigo,
       updated_at = now()
  from public.dk_bc_registro r
 where o.bc_id = r.bc_id
   and o.status = 'confirmado'
   and r.bc_codigo is not null
   and o.bc_composto is distinct from r.bc_codigo;

-- Constraints / índices (após fill)
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'dk_bc_registro_bc_codigo_fmt'
       and conrelid = 'public.dk_bc_registro'::regclass
  ) then
    alter table public.dk_bc_registro
      add constraint dk_bc_registro_bc_codigo_fmt
      check (bc_codigo is null or bc_codigo ~ '^[A-JX][0-9]{6,}BC[0-9]{6,}$');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'dk_bc_registro_origem_letra_chk'
       and conrelid = 'public.dk_bc_registro'::regclass
  ) then
    alter table public.dk_bc_registro
      add constraint dk_bc_registro_origem_letra_chk
      check (origem_letra is null or origem_letra ~ '^[A-JX]$');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'dk_bc_registro_origem_seq_chk'
       and conrelid = 'public.dk_bc_registro'::regclass
  ) then
    alter table public.dk_bc_registro
      add constraint dk_bc_registro_origem_seq_chk
      check (origem_seq is null or origem_seq >= 1);
  end if;
end $$;

create unique index if not exists dk_bc_registro_bc_codigo_uidx
  on public.dk_bc_registro (bc_codigo)
  where bc_codigo is not null;

create index if not exists dk_bc_registro_origem_letra_seq_idx
  on public.dk_bc_registro (origem_letra, origem_seq);

-- NOT NULL após fill completo
do $$
declare
  v_nulls bigint;
begin
  select count(*) into v_nulls
    from public.dk_bc_registro
   where bc_codigo is null or origem_letra is null or origem_seq is null;
  if v_nulls = 0 then
    alter table public.dk_bc_registro alter column bc_codigo set not null;
    alter table public.dk_bc_registro alter column origem_letra set not null;
    alter table public.dk_bc_registro alter column origem_seq set not null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Proteção: códigos oficiais imutáveis; DELETE já bloqueado
-- ---------------------------------------------------------------------------
create or replace function public.dk_bc_registro_proteger()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'dk_bc_registro_imutavel' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.bc_id is distinct from old.bc_id
       or new.bc_no is distinct from old.bc_no
       or new.categoria is distinct from old.categoria
       or new.subcategoria is distinct from old.subcategoria
       or new.origem is distinct from old.origem
       or new.registro_id is distinct from old.registro_id
       or new.empresa_id is distinct from old.empresa_id
       or new.filial_id is distinct from old.filial_id
       or new.versao_bc is distinct from old.versao_bc
       or new.bc_anterior is distinct from old.bc_anterior
       or new.confirmado_em is distinct from old.confirmado_em
       or new.hash_integridade is distinct from old.hash_integridade
       or new.historico_ref is distinct from old.historico_ref
       or new.conteudo_hash is distinct from old.conteudo_hash
       or new.payload is distinct from old.payload
       or new.estado is distinct from old.estado
       or new.created_at is distinct from old.created_at then
      raise exception 'dk_bc_registro_historico_imutavel' using errcode = '42501';
    end if;

    -- Códigos oficiais: uma vez atribuídos, nunca mudam.
    if old.bc_codigo is not null
       and new.bc_codigo is distinct from old.bc_codigo then
      raise exception 'dk_bc_codigo_imutavel' using errcode = '42501';
    end if;
    if old.origem_letra is not null
       and new.origem_letra is distinct from old.origem_letra then
      raise exception 'dk_bc_origem_letra_imutavel' using errcode = '42501';
    end if;
    if old.origem_seq is not null
       and new.origem_seq is distinct from old.origem_seq then
      raise exception 'dk_bc_origem_seq_imutavel' using errcode = '42501';
    end if;

    if old.vigente = false and new.vigente = true then
      raise exception 'dk_bc_registro_nao_reativa' using errcode = '42501';
    end if;

    if old.substituido_por is not null
       and new.substituido_por is distinct from old.substituido_por then
      raise exception 'dk_bc_registro_substituido_por_imutavel' using errcode = '42501';
    end if;

    if old.substituido_por is null and new.substituido_por is not null then
      if not exists (
        select 1 from public.dk_bc_registro s
         where s.bc_id = new.substituido_por
           and s.bc_anterior = old.bc_id
           and s.origem = old.origem
           and s.registro_id = old.registro_id
           and coalesce(s.empresa_id,'') = coalesce(old.empresa_id,'')
           and coalesce(s.filial_id,'') = coalesce(old.filial_id,'')
      ) then
        raise exception 'dk_bc_registro_sucessor_invalido' using errcode = '23514';
      end if;
      if new.vigente is not false then
        raise exception 'dk_bc_registro_substituido_deve_nao_vigente' using errcode = '23514';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_dk_bc_registro_proteger on public.dk_bc_registro;
create trigger trg_dk_bc_registro_proteger
  before update or delete on public.dk_bc_registro
  for each row execute function public.dk_bc_registro_proteger();

-- INSERT: X nunca nasce por INSERT (histórico só via UPDATE da migração).
create or replace function public.dk_bc_registro_codigo_insert_chk()
returns trigger
language plpgsql
as $$
begin
  if new.origem_letra = 'X' then
    raise exception 'dk_bc_x_somente_historico' using errcode = '23514';
  end if;
  if new.origem_letra is not null and new.origem_letra !~ '^[A-J]$' then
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

drop trigger if exists trg_dk_bc_registro_codigo_insert_chk on public.dk_bc_registro;
create trigger trg_dk_bc_registro_codigo_insert_chk
  before insert on public.dk_bc_registro
  for each row execute function public.dk_bc_registro_codigo_insert_chk();

-- ---------------------------------------------------------------------------
-- 4) VM-X proibida (nunca cadastrar / autenticar / emitir)
-- ---------------------------------------------------------------------------
create or replace function public.dk_bc_vm_bloquear_x()
returns trigger
language plpgsql
as $$
begin
  if upper(coalesce(new.prefixo::text, '')) = 'X'
     or upper(coalesce(new.vm_id, '')) in ('X', 'VM-X', 'VMX')
     or upper(coalesce(new.vm_id, '')) like '%VM-X%' then
    raise exception 'dk_bc_vm_x_proibida' using errcode = '23514';
  end if;
  if new.prefixo is not null and new.prefixo::text !~ '^[A-J]$' then
    raise exception 'dk_bc_vm_prefixo_invalido' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_dk_bc_vm_bloquear_x on public.dk_bc_vm;
create trigger trg_dk_bc_vm_bloquear_x
  before insert or update on public.dk_bc_vm
  for each row execute function public.dk_bc_vm_bloquear_x();

create or replace function public.dk_bc_vm_x_existe()
returns boolean
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select exists (
    select 1 from public.dk_bc_vm v
     where v.prefixo::text = 'X'
        or upper(v.vm_id) in ('X', 'VM-X', 'VMX')
  );
$$;

-- ---------------------------------------------------------------------------
-- 5) Confirmação: composto oficial sem hífen; preenche bc_codigo; exige A–J
-- ---------------------------------------------------------------------------
create or replace function public.dk_bc_confirmar(
  p_operation_id uuid,
  p_vm_provisorio text,
  p_categoria text,
  p_subcategoria text,
  p_origem text,
  p_registro_id text,
  p_empresa_id text,
  p_filial_id text,
  p_estado text,
  p_bc_anterior text,
  p_hash_integridade text,
  p_historico_ref text,
  p_payload jsonb
)
returns table (
  ok boolean,
  bc_id text,
  bc_no bigint,
  bc_composto text,
  status text,
  idempotent boolean,
  reason text
)
language plpgsql
security invoker
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_exist public.dk_bc_operacao%rowtype;
  v_exist_vm public.dk_bc_operacao%rowtype;
  v_prev public.dk_bc_registro%rowtype;
  v_vig public.dk_bc_registro%rowtype;
  v_had_op boolean := false;
  v_has_vig boolean := false;
  v_no bigint;
  v_bc text;
  v_composto text;
  v_prefix text;
  v_prov text;
  v_origem_seq bigint;
  v_estado text;
  v_sub text;
  v_payload jsonb;
  v_emp text;
  v_fil text;
  v_ant text;
  v_hash text;
  v_hash_int text;
  v_hist text;
  v_tipo text;
begin
  if p_operation_id is null then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'operation_id_ausente';
    return next; return;
  end if;
  if p_categoria is null or btrim(p_categoria) = '' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'categoria_vazia';
    return next; return;
  end if;
  if p_origem is null or btrim(p_origem) = '' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'origem_vazia';
    return next; return;
  end if;
  if p_registro_id is null or btrim(p_registro_id) = '' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'registro_id_vazio';
    return next; return;
  end if;

  v_payload := coalesce(p_payload, '{}'::jsonb);
  if jsonb_typeof(v_payload) <> 'object' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'payload_invalido';
    return next; return;
  end if;

  v_prov := nullif(btrim(coalesce(p_vm_provisorio, '')), '');
  v_prefix := null;
  v_origem_seq := null;
  if v_prov is null then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'origem_operacional_requer_vm';
    return next; return;
  end if;
  if v_prov !~ '^[A-J][0-9]{1,}$' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'vm_provisorio_invalido';
    return next; return;
  end if;
  v_prefix := substr(v_prov, 1, 1);
  if v_prefix = 'X' then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'vm_x_proibida';
    return next; return;
  end if;
  begin
    v_origem_seq := substr(v_prov, 2)::bigint;
  exception when others then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'vm_provisorio_invalido';
    return next; return;
  end;
  if v_origem_seq is null or v_origem_seq < 1 then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'vm_provisorio_invalido';
    return next; return;
  end if;

  v_estado := coalesce(nullif(btrim(coalesce(p_estado, '')), ''), 'consolidado');
  v_sub := coalesce(p_subcategoria, '');
  v_emp := nullif(btrim(coalesce(p_empresa_id, '')), '');
  v_fil := nullif(btrim(coalesce(p_filial_id, '')), '');
  v_ant := nullif(btrim(coalesce(p_bc_anterior, '')), '');
  v_hash_int := nullif(btrim(coalesce(p_hash_integridade, '')), '');
  v_hist := nullif(btrim(coalesce(p_historico_ref, '')), '');
  v_hash := public.dk_bc_conteudo_hash(
    btrim(p_categoria), v_sub, btrim(p_origem), btrim(p_registro_id),
    coalesce(v_emp, ''), coalesce(v_fil, ''), v_estado,
    coalesce(v_ant, ''), coalesce(v_hash_int, ''), coalesce(v_hist, ''), v_payload
  );
  v_tipo := public.dk_bc_tipo_alteracao(v_estado, v_ant);

  perform 1 from public.dk_bc_state where id = 1 for update;

  select * into v_exist from public.dk_bc_operacao where operation_id = p_operation_id;
  if found then
    v_had_op := true;
    if v_exist.status = 'confirmado' then
      if coalesce(v_exist.conteudo_hash, '') <> '' and v_exist.conteudo_hash <> v_hash then
        ok := false; bc_id := null; bc_no := null; bc_composto := null;
        status := 'confirmado'; idempotent := false; reason := 'conteudo_divergente';
        return next; return;
      end if;
      ok := true;
      bc_id := v_exist.bc_id;
      bc_no := (select r.bc_no from public.dk_bc_registro r where r.bc_id = v_exist.bc_id);
      bc_composto := coalesce(
        (select r.bc_codigo from public.dk_bc_registro r where r.bc_id = v_exist.bc_id),
        v_exist.bc_composto
      );
      status := 'confirmado';
      idempotent := true;
      reason := null;
      return next; return;
    end if;
    if v_exist.status = 'rejeitado' then
      ok := false;
      bc_id := null; bc_no := null; bc_composto := null;
      status := 'rejeitado';
      idempotent := true;
      reason := coalesce(v_exist.motivo_rejeicao, 'ja_rejeitado');
      return next; return;
    end if;
  end if;

  if v_prov is not null then
    select * into v_exist_vm from public.dk_bc_operacao where vm_provisorio = v_prov;
    if found then
      if v_exist_vm.operation_id <> p_operation_id then
        ok := false; bc_id := null; bc_no := null; bc_composto := null;
        status := v_exist_vm.status; idempotent := false;
        reason := 'vm_provisorio_em_uso';
        return next; return;
      end if;
      if v_exist_vm.status = 'confirmado' then
        if coalesce(v_exist_vm.conteudo_hash, '') <> '' and v_exist_vm.conteudo_hash <> v_hash then
          ok := false; bc_id := null; bc_no := null; bc_composto := null;
          status := 'confirmado'; idempotent := false; reason := 'conteudo_divergente';
          return next; return;
        end if;
        ok := true;
        bc_id := v_exist_vm.bc_id;
        bc_no := (select r.bc_no from public.dk_bc_registro r where r.bc_id = v_exist_vm.bc_id);
        bc_composto := coalesce(
          (select r.bc_codigo from public.dk_bc_registro r where r.bc_id = v_exist_vm.bc_id),
          v_exist_vm.bc_composto
        );
        status := 'confirmado';
        idempotent := true;
        reason := null;
        return next; return;
      end if;
    end if;
  end if;

  select * into v_vig
    from public.dk_bc_registro r
   where r.origem = btrim(p_origem)
     and r.registro_id = btrim(p_registro_id)
     and coalesce(r.empresa_id, '') = coalesce(v_emp, '')
     and coalesce(r.filial_id, '') = coalesce(v_fil, '')
     and r.vigente = true
   limit 1;
  v_has_vig := found;

  if v_ant is not null then
    select * into v_prev from public.dk_bc_registro r where r.bc_id = v_ant;
    if not found then
      ok := false; bc_id := null; bc_no := null; bc_composto := null;
      status := null; idempotent := false; reason := 'bc_anterior_inexistente';
      return next; return;
    end if;
    if v_prev.origem <> btrim(p_origem)
       or v_prev.registro_id <> btrim(p_registro_id)
       or coalesce(v_prev.empresa_id, '') <> coalesce(v_emp, '')
       or coalesce(v_prev.filial_id, '') <> coalesce(v_fil, '') then
      ok := false; bc_id := null; bc_no := null; bc_composto := null;
      status := null; idempotent := false; reason := 'bc_anterior_entidade_diferente';
      return next; return;
    end if;
    if v_prev.vigente is not true then
      ok := false; bc_id := null; bc_no := null; bc_composto := null;
      status := null; idempotent := false; reason := 'versao_ultrapassada';
      return next; return;
    end if;
    if v_has_vig and v_vig.bc_id <> v_ant then
      ok := false; bc_id := null; bc_no := null; bc_composto := null;
      status := null; idempotent := false; reason := 'versao_ultrapassada';
      return next; return;
    end if;
  else
    if v_has_vig then
      ok := false; bc_id := null; bc_no := null; bc_composto := null;
      status := null; idempotent := false; reason := 'bc_anterior_obrigatorio';
      return next; return;
    end if;
  end if;

  update public.dk_bc_state
     set last_bc_no = last_bc_no + 1,
         updated_at = now()
   where id = 1
  returning last_bc_no into v_no;

  if v_no is null then
    ok := false; bc_id := null; bc_no := null; bc_composto := null;
    status := null; idempotent := false; reason := 'contador_ausente';
    return next; return;
  end if;

  v_bc := public.dk_bc_format(v_no);
  v_composto := public.dk_bc_codigo_oficial(v_prefix, v_origem_seq, v_no);

  if v_ant is not null then
    update public.dk_bc_registro
       set vigente = false
     where bc_id = v_ant
       and vigente = true;
  end if;

  insert into public.dk_bc_registro (
    bc_id, bc_no, categoria, subcategoria, origem, registro_id,
    empresa_id, filial_id, estado, versao_bc, bc_anterior, vigente,
    confirmado_em, hash_integridade, historico_ref, conteudo_hash, payload,
    bc_codigo, origem_letra, origem_seq
  ) values (
    v_bc, v_no, btrim(p_categoria), v_sub, btrim(p_origem), btrim(p_registro_id),
    v_emp, v_fil, v_estado, v_bc, v_ant, true,
    now(), v_hash_int, v_hist, v_hash, v_payload,
    v_composto, v_prefix::char(1), v_origem_seq
  );

  if v_ant is not null then
    update public.dk_bc_registro
       set substituido_por = v_bc
     where bc_id = v_ant
       and substituido_por is null;
  end if;

  if v_had_op then
    update public.dk_bc_operacao
       set status = 'confirmado',
           bc_id = v_bc,
           bc_composto = v_composto,
           vm_provisorio = coalesce(vm_provisorio, v_prov),
           vm_prefix = coalesce(vm_prefix, v_prefix),
           categoria = btrim(p_categoria),
           subcategoria = v_sub,
           origem = btrim(p_origem),
           registro_id = btrim(p_registro_id),
           empresa_id = v_emp,
           filial_id = v_fil,
           hash_integridade = v_hash_int,
           conteudo_hash = v_hash,
           payload = v_payload,
           motivo_rejeicao = null,
           updated_at = now()
     where id = v_exist.id;
  else
    insert into public.dk_bc_operacao (
      operation_id, vm_provisorio, vm_prefix, status, bc_id, bc_composto,
      categoria, subcategoria, origem, registro_id, empresa_id, filial_id,
      hash_integridade, conteudo_hash, payload
    ) values (
      p_operation_id, v_prov, v_prefix, 'confirmado', v_bc, v_composto,
      btrim(p_categoria), v_sub, btrim(p_origem), btrim(p_registro_id),
      v_emp, v_fil, v_hash_int, v_hash, v_payload
    );
  end if;

  insert into public.dk_bc_evento_versao (
    bc_id, bc_no, bc_anterior, operation_id, vm_prefix, vm_prov_id,
    origem, registro_id, empresa_id, filial_id, categoria, subcategoria,
    estado, tipo_alteracao, hash_integridade, conteudo_hash, payload, confirmado_em
  ) values (
    v_bc, v_no, v_ant, p_operation_id, v_prefix, v_prov,
    btrim(p_origem), btrim(p_registro_id), v_emp, v_fil, btrim(p_categoria), v_sub,
    v_estado, v_tipo, v_hash_int, v_hash, v_payload, now()
  );

  ok := true;
  bc_id := v_bc;
  bc_no := v_no;
  bc_composto := v_composto;
  status := 'confirmado';
  idempotent := false;
  reason := null;
  return next;
end;
$$;

-- Idempotência VM: composto oficial sem hífen.
create or replace function public.dk_bc_vm_composto_esperado(p_prov_id text, p_bc_no bigint)
returns text
language sql
immutable
as $$
  select case
    when p_prov_id is null or p_prov_id !~ '^[A-J][0-9]{1,}$' or p_bc_no is null then null
    else public.dk_bc_codigo_oficial(
      substr(p_prov_id, 1, 1),
      substr(p_prov_id, 2)::bigint,
      p_bc_no
    )
  end;
$$;

create or replace function public.dk_bc_vm_confirmar_oficial_composto_ok(
  p_prov_id text,
  p_bc_id text,
  p_bc_composto text
)
returns boolean
language plpgsql
stable
as $$
declare
  v_no bigint;
  v_esperado text;
  v_codigo text;
begin
  select r.bc_no, r.bc_codigo into v_no, v_codigo
    from public.dk_bc_registro r where r.bc_id = p_bc_id;
  if v_no is null then
    return false;
  end if;
  v_esperado := public.dk_bc_vm_composto_esperado(p_prov_id, v_no);
  return p_bc_composto is not distinct from v_esperado
      or p_bc_composto is not distinct from v_codigo;
end;
$$;

-- Patch idempotência em dk_bc_vm_confirmar_oficial (troca hífen legado pelo helper).
do $$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'dk_bc_vm_confirmar_oficial'
   limit 1;
  if v_def is null then
    raise notice 'dk_bc_vm_confirmar_oficial ausente — skip patch';
    return;
  end if;
  v_new := replace(
    v_def,
    'v_op.bc_composto is distinct from (v_op.prov_id || ''-'' || v_op.bc_id)',
    'not public.dk_bc_vm_confirmar_oficial_composto_ok(v_op.prov_id, v_op.bc_id, v_op.bc_composto)'
  );
  if v_new is not distinct from v_def then
    -- Já patchado ou formato diferente (aspas).
    v_new := replace(
      v_def,
      'v_op.bc_composto is distinct from (v_op.prov_id || ''-'' || v_op.bc_id)',
      'not public.dk_bc_vm_confirmar_oficial_composto_ok(v_op.prov_id, v_op.bc_id, v_op.bc_composto)'
    );
  end if;
  if v_new is distinct from v_def then
    execute v_new;
  else
    raise notice 'dk_bc_vm_confirmar_oficial: padrão hífen não encontrado (pode já estar patchado)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6) Grants (service_role) — leitura de helpers de monitoramento
-- ---------------------------------------------------------------------------
revoke all on function public.dk_bc_pad_seq(bigint) from public, anon, authenticated;
grant execute on function public.dk_bc_pad_seq(bigint) to service_role;

revoke all on function public.dk_bc_codigo_oficial(text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.dk_bc_codigo_oficial(text, bigint, bigint) to service_role;

revoke all on function public.dk_bc_codigo_do_no(bigint) from public, anon, authenticated;
grant execute on function public.dk_bc_codigo_do_no(bigint) to service_role;

revoke all on function public.dk_bc_ultimo_codigo_oficial() from public, anon, authenticated;
grant execute on function public.dk_bc_ultimo_codigo_oficial() to service_role;

revoke all on function public.dk_bc_vm_x_existe() from public, anon, authenticated;
grant execute on function public.dk_bc_vm_x_existe() to service_role;

revoke all on function public.dk_bc_vm_composto_esperado(text, bigint) from public, anon, authenticated;
grant execute on function public.dk_bc_vm_composto_esperado(text, bigint) to service_role;

revoke all on function public.dk_bc_vm_confirmar_oficial_composto_ok(text, text, text) from public, anon, authenticated;
grant execute on function public.dk_bc_vm_confirmar_oficial_composto_ok(text, text, text) to service_role;

notify pgrst, 'reload schema';
