-- MOTOBOX — El modelo que el cliente nombra en el chat queda guardado en el lead.
-- Antes solo se guardaba si el agente de SendPulse llenaba lead_modelo al salir del bloque, y casi nunca pasaba
-- (49 de 753 leads de WhatsApp en 45 días tenían modelo). Ahora, si el lead no tiene un modelo válido, se toma la
-- última moto que nombró el cliente en sus mensajes (agente_eventos). Lo que carga un vendedor no se toca.
-- (043 queda reservada para "Valen en código", PR #75.)
-- Reversa: 044_modelo_desde_chat.down.sql

create or replace function public.modelo_de_texto(t text)
returns text language plpgsql immutable as $$
declare
  x text := public.texto_plano(t);
  -- patrón (sobre texto sin acentos, en minúscula) → nombre que ve el vendedor. Los más específicos primero.
  pares text[][] := array[
    array['\mcrono\s*(full|fl)\M', 'Keller Crono Full'], array['\mcrono\s*eco\M', 'Keller Crono Eco'],
    array['\mcrono\s*classic\M', 'Keller Crono Classic'], array['\m(keller\s*)?crono\M', 'Keller Crono'],
    array['\mstratus\M', 'Keller Stratus'], array['\mquasar\M', 'Keller Quasar'],
    array['\mwave\M|\mwawe\M', 'Honda Wave S'], array['\mbiz\M', 'Honda Biz'], array['\mnavi\M', 'Honda Navi'],
    array['\mglh\M', 'Honda GLH 150'], array['\mxr\s*190\M', 'Honda XR 190'], array['\mxr\s*150\M', 'Honda XR 150'],
    array['\mxr\s*250\M|\mtornado\M', 'Honda Tornado'], array['\mtwister\M|\mcb\s*300\M', 'Honda Twister 300'],
    array['\mcb\s*125\M', 'Honda CB 125 Twister'], array['\mcb\s*190', 'Honda CB 190R'], array['\mxr\M', 'Honda XR'],
    array['\msmash\M', 'Gilera Smash 110'], array['\msahel\M', 'Gilera Sahel'],
    array['\mskua\M', 'Motomel Skua'], array['\mblitz\M', 'Motomel Blitz'], array['\mserie\s*2\M|\ms2\M', 'Motomel S2'],
    array['\mtriax\M', 'Corven Triax'], array['\menergy\M', 'Corven Energy'], array['\mmirage\M', 'Corven Mirage'],
    array['\mhunter\M', 'Corven Hunter'], array['\mrouser\M', 'Bajaj Rouser'], array['\mdominar\M', 'Bajaj Dominar'],
    array['\mboxer\M', 'Bajaj Boxer'], array['\mxtz\M', 'Yamaha XTZ'], array['\mcrypton\M', 'Yamaha Crypton'],
    array['\mfz\M', 'Yamaha FZ'], array['\mz\s*900\M', 'Kawasaki Z900'], array['\mklx\M', 'Kawasaki KLX'],
    array['\mkove\M', 'Kove'], array['\mbenelli\M', 'Benelli']
  ];
  mejor text; mejor_pos int := -1; pos int; i int;
begin
  if x = '' then return null; end if;
  for i in 1 .. array_length(pares, 1) loop
    -- posición de la ÚLTIMA vez que nombró esa moto: gana la más reciente.
    pos := length(substring(x from '^(.*(?:' || pares[i][1] || '))'));
    if pos is not null and pos > mejor_pos then mejor_pos := pos; mejor := pares[i][2]; end if;
  end loop;
  return mejor;
end;
$$;

-- Modelo "válido": lo mismo que usa el seguimiento automático (no es un relleno del bot).
create or replace function public.modelo_valido(m text)
returns boolean language sql immutable as $$
  select coalesce(length(btrim(m)), 0) >= 3 and btrim(m) !~ '^\d+$'
    and btrim(m) !~* '(consultar|no sabe|ningun|pendiente|definir|cualquier|no dijo|sin dato|^-$|^null$|^undefined$|^contado$|^tarjeta$|^cuotas$)'
$$;

-- El disparador de 040 + completar el modelo desde el chat (solo cuando escribe el bot o el sistema).
create or replace function public.leads_clasificar()
returns trigger language plpgsql set search_path = public as $$
declare r record; txt text; m text;
begin
  if new.estado in ('venta_cerrada', 'perdido') then return new; end if;
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.prioridad is not null then
        new.clasificacion_manual := true;
        new.clasificacion_motivo := 'puesta a mano por un vendedor';
        return new;
      end if;
    elsif new.prioridad is distinct from old.prioridad or new.forma_pago is distinct from old.forma_pago then
      new.clasificacion_manual := true;
      new.clasificacion_motivo := 'puesta a mano por un vendedor';
      return new;
    elsif new.clasificacion_manual then
      return new;
    end if;
  end if;
  txt := public.texto_cliente(new.id);
  if auth.uid() is null and not public.modelo_valido(new.modelo_interes) then
    m := public.modelo_de_texto(txt);
    if m is not null then new.modelo_interes := m; end if;
  end if;
  if new.clasificacion_manual then return new; end if;
  select * into r from public.clasificar_lead(new, txt);
  new.prioridad := r.prioridad;
  new.forma_pago := r.forma_pago;
  new.clasificacion_motivo := r.motivo;
  return new;
end;
$$;

-- Lo que ya está cargado: leads abiertos sin modelo válido (sin llenar el historial de cambios).
alter table public.leads disable trigger trg_audit_leads_changes;
update public.leads l set modelo_interes = public.modelo_de_texto(public.texto_cliente(l.id))
where l.estado in ('nuevo', 'contactado', 'en_negociacion') and l.duplicado_de is null and not l.clasificacion_manual
  and not public.modelo_valido(l.modelo_interes) and public.modelo_de_texto(public.texto_cliente(l.id)) is not null;
alter table public.leads enable trigger trg_audit_leads_changes;
