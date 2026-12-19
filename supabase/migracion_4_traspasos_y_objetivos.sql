-- =====================================================================
-- MIGRACIÓN 4 · TRASPASO DE CUENTAS DE FACEBOOK (DEUDA 0) + OBJETIVOS POR SEMANA
-- =====================================================================
-- Pégalo completo en Supabase -> SQL Editor -> New query -> Run.
-- Se puede ejecutar más de una vez sin borrar datos.
-- EJECÚTALO ANTES de subir el código nuevo a GitHub.
-- Requiere haber corrido antes las migraciones 1 (supervisora), 2 (editar todo) y 3 (marcas y turnos).
--
-- Qué hace:
--  1) Guarda QUIÉN atendió cada cuenta de Facebook y desde/hasta cuándo (tabla cuenta_asignaciones).
--     Las cuentas actuales se cargan solas a partir de las publicaciones que ya existen.
--  2) El cambio de vendedora de una cuenta solo lo autoriza la administradora (función traspasar_cuenta):
--     la cuenta empieza desde deuda 0 y el historial se conserva.
--  3) La vendedora nueva VE todo el historial de la cuenta (con el nombre de quien lo hizo), pero solo
--     puede editar lo que registre ella.
--  4) Cada modificación de objetivos queda guardada (tabla metas_historial).
--  5) La supervisora no puede modificar objetivos de semanas anteriores (solo la administradora).
-- =====================================================================

-- ---------- 1) Quién atendió cada cuenta ----------
create table if not exists public.cuenta_asignaciones (
  id bigserial primary key,
  cuenta_id uuid not null references public.facebook_accounts(id) on delete restrict,
  vendedora_id uuid not null references public.profiles(id) on delete restrict,
  vendedora_nombre text not null default '',   -- copia del nombre: la nueva vendedora puede ver con quién trabajó la cuenta
  desde date not null,
  hasta date,                                  -- null = es quien la tiene hoy
  deuda_cerrada boolean not null default false, -- true: al pasar a otra vendedora se cerró su deuda en esta cuenta
  autorizado_por uuid references public.profiles(id) on delete restrict,
  autorizado_en timestamptz,
  motivo text,
  created_at timestamptz not null default now(),
  constraint asig_rango_ok check (hasta is null or hasta >= desde)
);
create index if not exists idx_asig_cuenta on public.cuenta_asignaciones (cuenta_id, desde);
create index if not exists idx_asig_vendedora on public.cuenta_asignaciones (vendedora_id);
-- una cuenta solo puede tener UNA asignación abierta
create unique index if not exists uq_asig_abierta on public.cuenta_asignaciones (cuenta_id) where hasta is null;

-- ¿esta cuenta es o fue mía? (se usa en las reglas de seguridad; security definer evita recursión de políticas)
create or replace function public.fue_mi_cuenta(cid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (select 1 from public.cuenta_asignaciones where cuenta_id = cid and vendedora_id = auth.uid());
$$;

-- Carga inicial (solo si la tabla está vacía): reconstruye quién publicó en cada cuenta y cuándo.
-- Lo cargado aquí NO cierra deudas (deuda_cerrada = false): los números de antes no cambian.
do $$
begin
  if not exists (select 1 from public.cuenta_asignaciones) then
    insert into public.cuenta_asignaciones (cuenta_id, vendedora_id, vendedora_nombre, desde, hasta)
    select o.cuenta_id, o.vendedora_id, coalesce(pr.nombre, ''), o.d_ini,
           case
             when o.sig_ini is not null then o.sig_ini - 1
             when o.vendedora_id = fa.vendedora_id then null
             else o.d_fin
           end
    from (
      select p.*, lead(p.d_ini) over (partition by p.cuenta_id order by p.d_ini) as sig_ini
      from (
        select cuenta_id, vendedora_id, min(fecha) as d_ini, max(fecha) as d_fin
        from public.fb_publicaciones
        where vendedora_id is not null
        group by cuenta_id, vendedora_id
      ) p
    ) o
    join public.facebook_accounts fa on fa.id = o.cuenta_id
    left join public.profiles pr on pr.id = o.vendedora_id;

    -- cuentas cuya vendedora actual todavía no tiene asignación (no publicó aún, o la cuenta es nueva)
    insert into public.cuenta_asignaciones (cuenta_id, vendedora_id, vendedora_nombre, desde)
    select fa.id, fa.vendedora_id, coalesce(pr.nombre, ''),
           case when exists (select 1 from public.fb_publicaciones x where x.cuenta_id = fa.id)
                then current_date else fa.created_at::date end
    from public.facebook_accounts fa
    left join public.profiles pr on pr.id = fa.vendedora_id
    where fa.vendedora_id is not null
      and not exists (select 1 from public.cuenta_asignaciones a where a.cuenta_id = fa.id and a.hasta is null);
  end if;
end $$;

-- ---------- 2) Traspaso: solo la administradora, con deuda 0 ----------
-- Cualquier cambio de vendedora en una cuenta tiene que pasar por traspasar_cuenta(). Una cuenta NUEVA con vendedora
-- crea su primera asignación sola.
create or replace function public.fbacc_asignacion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'INSERT' then
    if new.vendedora_id is not null then
      insert into public.cuenta_asignaciones (cuenta_id, vendedora_id, vendedora_nombre, desde)
      values (new.id, new.vendedora_id, coalesce((select nombre from public.profiles where id = new.vendedora_id), ''), current_date);
    end if;
    return new;
  end if;
  if new.vendedora_id is distinct from old.vendedora_id and coalesce(current_setting('app.traspaso', true), '') <> '1' then
    raise exception 'El cambio de vendedora de una cuenta lo autoriza la administradora (botón de traspaso).';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_fbacc_asignacion on public.facebook_accounts;
create trigger trg_fbacc_asignacion after insert or update on public.facebook_accounts
  for each row execute procedure public.fbacc_asignacion();

create or replace function public.traspasar_cuenta(
  p_cuenta uuid, p_nueva uuid, p_desde date default current_date, p_motivo text default null, p_detalle text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ant uuid; v_nombre_cuenta text; v_abierta_id bigint; v_abierta_desde date; v_nombre text;
begin
  if not public.is_admin() then
    raise exception 'Solo la administradora puede autorizar el traspaso de una cuenta';
  end if;
  select vendedora_id, nombre into v_ant, v_nombre_cuenta from public.facebook_accounts where id = p_cuenta for update;
  if not found then raise exception 'La cuenta no existe'; end if;
  if v_ant is not distinct from p_nueva then return jsonb_build_object('sin_cambio', true); end if;

  select id, desde into v_abierta_id, v_abierta_desde from public.cuenta_asignaciones where cuenta_id = p_cuenta and hasta is null;
  if v_abierta_id is not null and p_desde <= v_abierta_desde then
    raise exception 'La fecha del traspaso debe ser posterior al inicio de la asignación actual (%)', v_abierta_desde;
  end if;
  if p_nueva is not null then
    select nombre into v_nombre from public.profiles where id = p_nueva and rol = 'vendedora';
    if v_nombre is null then raise exception 'La vendedora no existe o no está activa'; end if;
  end if;

  perform set_config('app.traspaso', '1', true);   -- permite el cambio de vendedora solo dentro de esta función

  if v_abierta_id is not null then
    -- la asignación anterior termina el día anterior y su deuda en esta cuenta queda CERRADA (no se arrastra)
    update public.cuenta_asignaciones
       set hasta = p_desde - 1, deuda_cerrada = true, autorizado_por = auth.uid(), autorizado_en = now(), motivo = p_motivo
     where id = v_abierta_id;
  end if;
  if p_nueva is not null then
    insert into public.cuenta_asignaciones (cuenta_id, vendedora_id, vendedora_nombre, desde)
    values (p_cuenta, p_nueva, v_nombre, p_desde);
  end if;
  update public.facebook_accounts set vendedora_id = p_nueva where id = p_cuenta;

  insert into public.auditoria (vendedora_id, admin_id, accion, motivo, tabla_afectada, registro_id)
  values (coalesce(v_ant, p_nueva), auth.uid(), 'Traspaso de cuenta Facebook · deuda en 0',
          left(coalesce(p_detalle, '«' || v_nombre_cuenta || '» traspasada desde ' || p_desde::text), 500), 'facebook_accounts', p_cuenta::text);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.traspasar_cuenta(uuid, uuid, date, text, text) from public, anon;
grant execute on function public.traspasar_cuenta(uuid, uuid, date, text, text) to authenticated;

-- ---------- 3) Seguridad (RLS) ----------
alter table public.cuenta_asignaciones enable row level security;
drop policy if exists sel_asig on public.cuenta_asignaciones;
create policy sel_asig on public.cuenta_asignaciones for select
  using (public.is_staff() or vendedora_id = auth.uid() or public.fue_mi_cuenta(cuenta_id));
-- sin políticas de insert/update/delete: solo se modifica mediante traspasar_cuenta() y el trigger de arriba

-- fb_publicaciones: la vendedora ve TODO el historial de las cuentas que tiene hoy (incluido lo de la compañera anterior),
-- pero solo puede crear/editar lo suyo de hoy, y solo en cuentas que son suyas.
drop policy if exists sel_fbpub on public.fb_publicaciones;
create policy sel_fbpub on public.fb_publicaciones for select
  using (
    public.is_staff() or vendedora_id = auth.uid()
    or exists (select 1 from public.facebook_accounts fa where fa.id = fb_publicaciones.cuenta_id and fa.vendedora_id = auth.uid())
  );
drop policy if exists ins_fbpub on public.fb_publicaciones;
create policy ins_fbpub on public.fb_publicaciones for insert
  with check (
    public.is_staff()
    or (vendedora_id = auth.uid() and fecha = current_date
        and exists (select 1 from public.facebook_accounts fa where fa.id = fb_publicaciones.cuenta_id and fa.vendedora_id = auth.uid()))
  );
-- (upd_fbpub no cambia: solo "vendedora_id = auth.uid() and fecha = current_date", es decir, lo suyo de hoy)

-- metas por cuenta: la vendedora ve las de las cuentas que tiene o tuvo (para calcular su avance y su bono)
drop policy if exists sel_metasc on public.metas_cuenta;
create policy sel_metasc on public.metas_cuenta for select
  using (
    public.is_staff() or public.fue_mi_cuenta(cuenta_id)
    or exists (select 1 from public.facebook_accounts fa where fa.id = metas_cuenta.cuenta_id and fa.vendedora_id = auth.uid())
  );

-- objetivos: la supervisora puede modificar la semana actual y las siguientes; las semanas anteriores, solo la administradora
drop policy if exists ins_metasg on public.metas_globales;
create policy ins_metasg on public.metas_globales for insert
  with check (public.is_admin() or (public.is_staff() and vigente_desde >= date_trunc('week', current_date)::date));
drop policy if exists ins_metasc on public.metas_cuenta;
create policy ins_metasc on public.metas_cuenta for insert
  with check (public.is_admin() or (public.is_staff() and vigente_desde >= date_trunc('week', current_date)::date));

-- ---------- 4) Cada modificación de objetivos queda guardada ----------
create table if not exists public.metas_historial (
  id bigserial primary key,
  fecha timestamptz not null default now(),
  admin_id uuid references public.profiles(id) on delete restrict,       -- quién hizo el cambio
  vendedora_id uuid references public.profiles(id) on delete restrict,   -- a quién afecta
  cuenta_id uuid references public.facebook_accounts(id) on delete restrict,
  variable text not null check (variable in ('copy','app','cuenta')),
  semana date,                                                            -- lunes de la semana modificada
  antes jsonb not null,                                                   -- objetivos Lun..Dom antes del cambio
  despues jsonb not null,                                                 -- objetivos Lun..Dom después del cambio
  motivo text
);
create index if not exists idx_metas_hist_fecha on public.metas_historial (fecha desc);
alter table public.metas_historial enable row level security;
drop policy if exists sel_metas_hist on public.metas_historial;
create policy sel_metas_hist on public.metas_historial for select using (public.is_staff());
drop policy if exists ins_metas_hist on public.metas_historial;
create policy ins_metas_hist on public.metas_historial for insert with check (public.is_staff() and admin_id = auth.uid());

-- ---------- Comprobación (después de correrlo, en una query NUEVA) ----------
--   select c.nombre, a.vendedora_nombre, a.desde, a.hasta, a.deuda_cerrada
--     from public.cuenta_asignaciones a join public.facebook_accounts c on c.id = a.cuenta_id order by c.nombre, a.desde;
--   select proname from pg_proc where proname in ('traspasar_cuenta','fue_mi_cuenta','fbacc_asignacion');
