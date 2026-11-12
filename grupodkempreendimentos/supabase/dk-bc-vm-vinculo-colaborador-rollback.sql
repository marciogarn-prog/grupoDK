-- Rollback estrutural da integração VM↔BC (não remove letras A–J nem registros BC).
-- Atenção: limpa colaborador_ref se tiver sido preenchido por engano.

begin;
update public.dk_bc_vm
   set colaborador_ref = null,
       updated_at = now()
 where colaborador_ref is not null;

drop function if exists public.dk_bc_vm_vincular_colaborador(text, text, text, text);
drop function if exists public.dk_bc_vm_listar_status_menu();
drop table if exists public.dk_bc_vm_vinculo_proposta;
drop table if exists public.dk_bc_vm_vinculo_audit;
commit;

notify pgrst, 'reload schema';
