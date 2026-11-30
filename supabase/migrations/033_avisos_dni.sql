-- 033: registro de los pedidos de consulta de DNI al vendedor por WhatsApp y de su respuesta (botones Aprobado / No aprobado).
create table if not exists public.avisos_dni (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  telefono text not null,
  dni text,
  enviado_at timestamptz not null default now(),
  resultado text check (resultado in ('aprobado', 'rechazado')),
  resuelto_at timestamptz
);
create index if not exists avisos_dni_pendientes_idx on public.avisos_dni (enviado_at desc) where resultado is null;
alter table public.avisos_dni enable row level security;
revoke all on public.avisos_dni from anon, authenticated;

insert into public.crm_config (clave, valor, descripcion) values
  ('aviso_dni_vendedor_id', '"1586253d-4bd9-462e-96d9-efb66faa6596"'::jsonb, 'Vendedor que consulta los DNI: se le asignan los aprobados')
on conflict (clave) do nothing;
