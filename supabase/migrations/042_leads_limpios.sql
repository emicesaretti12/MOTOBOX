-- MOTOBOX — Leads limpios: teléfono en un solo formato y nombre sin basura, para todo lead que entra o se edita.
-- Por qué: el bot y los webhooks buscan si el lead ya existe con ilike sobre los últimos 6 dígitos del teléfono
-- guardado. Si estaba guardado como "+54 9 11 3096-2255" o "‪+54 9 3512 03‑7165‬" no lo encontraban y creaban
-- otro lead. Con todo en +549XXXXXXXXXX la búsqueda siempre encuentra al cliente.
-- Teléfonos argentinos → +549 + 10 dígitos (acepta 0351…, 351…, 54351…, 0351 15…, con espacios, guiones o
-- caracteres invisibles copiados de WhatsApp). Extranjeros → + y dígitos. Lo que no se puede interpretar queda igual.
-- Nombres: sin espacios de más; "x", ".", una sola letra o solo emojis → "Sin nombre".
-- Reversa: 042_leads_limpios.down.sql (el respaldo de los valores anteriores queda en _respaldo_limpieza_20261219).

create or replace function public.normalizar_telefono(t text)
returns text language plpgsql immutable as $$
declare
  s text := btrim(regexp_replace(coalesce(t, ''), '[\u200e\u200f\u202a-\u202e\u2060\ufeff]', '', 'g'));
  d text;
  m text[];
begin
  d := regexp_replace(s, '\D', '', 'g');
  if d = '' then return nullif(s, ''); end if;
  d := regexp_replace(d, '^00', '');
  if s like '+%' and d !~ '^54' then return '+' || d; end if;
  if d ~ '^549\d{10}$' then return '+' || d; end if;
  if d ~ '^54\d{10}$' then return '+549' || right(d, 10); end if;
  if d ~ '^0\d{10}$' then return '+549' || substr(d, 2); end if;
  if d ~ '^\d{10}$' then return '+549' || d; end if;
  m := regexp_match(d, '^0?(\d{2,4})15(\d{6,8})$');
  if m is not null and length(m[1] || m[2]) = 10 then return '+549' || m[1] || m[2]; end if;
  return s;
end;
$$;

create or replace function public.limpiar_nombre(n text)
returns text language sql immutable as $$
  select case
    when n is null then 'Sin nombre'
    when btrim(regexp_replace(n, '\s+', ' ', 'g')) !~ '[[:alpha:]0-9]' then 'Sin nombre'
    when length(btrim(n)) < 2 then 'Sin nombre'
    when lower(btrim(n)) in ('xx', 'xxx', 'sin dato', 'sin datos', 'na', 'n/a') then 'Sin nombre'
    else btrim(regexp_replace(n, '\s+', ' ', 'g'))
  end
$$;

create or replace function public.leads_limpiar()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.telefono is distinct from old.telefono then
    new.telefono := public.normalizar_telefono(new.telefono);
  end if;
  if tg_op = 'INSERT' or new.nombre is distinct from old.nombre then
    new.nombre := public.limpiar_nombre(new.nombre);
  end if;
  return new;
end;
$$;

-- a00_ corre antes que a0_clasificar y que cualquier otro disparador.
drop trigger if exists a00_limpiar on public.leads;
create trigger a00_limpiar
  before insert or update of telefono, nombre on public.leads
  for each row execute function public.leads_limpiar();

-- Limpieza de lo que ya está cargado (con respaldo y sin llenar el historial de cambios).
create table if not exists public._respaldo_limpieza_20261219 as select id, telefono, nombre from public.leads;
alter table public._respaldo_limpieza_20261219 enable row level security;
revoke all on public._respaldo_limpieza_20261219 from anon, authenticated;

alter table public.leads disable trigger trg_audit_leads_changes;
update public.leads set telefono = public.normalizar_telefono(telefono), nombre = public.limpiar_nombre(nombre)
where telefono is distinct from public.normalizar_telefono(telefono) or nombre is distinct from public.limpiar_nombre(nombre);
alter table public.leads enable trigger trg_audit_leads_changes;
