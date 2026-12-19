// 044: el modelo que el cliente nombra en el chat queda en el lead.
import { it, expect } from 'vitest'
import { crearBaseKyrios, leerSql, filas, U } from './helpers.js'

it('toma la última moto que nombró el cliente y respeta lo cargado a mano', async () => {
  const db = await crearBaseKyrios()
  for (const m of ['039_prioridad_real_bot', '040_clasificacion_leads', '041_reclasificar_marca_listo', '042_leads_limpios', '044_modelo_desde_chat']) {
    await db.exec(leerSql(`supabase/migrations/${m}.sql`))
  }
  const modelo = async (t) => (await filas(db, 'SELECT public.modelo_de_texto($1) m', [t]))[0].m
  expect(await modelo('Una keller crono')).toBe('Keller Crono')
  expect(await modelo('Hola MotoBox! Quiero consultar el precio de la Honda Wave S 0km')).toBe('Honda Wave S')
  expect(await modelo('primero la xr 150 | mejor la twister')).toBe('Honda Twister 300')
  expect(await modelo('Precio de moto honda wawe 110')).toBe('Honda Wave S')
  expect(await modelo('hola, info')).toBe(null)

  const [{ id }] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, telefono) VALUES ('Ana', 'whatsapp', 'nuevo', '3511234567') RETURNING id`)
  await filas(db, `INSERT INTO public.agente_eventos (tipo, lead_id, texto) VALUES ('mensaje_entrante', $1, 'me interesa la GLH con tarjeta')`, [id])
  const [l] = await filas(db, 'SELECT modelo_interes, forma_pago, prioridad FROM public.leads WHERE id = $1', [id])
  expect(l).toEqual({ modelo_interes: 'Honda GLH 150', forma_pago: 'tarjeta', prioridad: 'alta' })

  // Un vendedor carga otro modelo: queda el suyo aunque el bot vuelva a escribir (sin auditoría: el usuario de prueba no tiene perfil).
  await db.exec('ALTER TABLE public.leads DISABLE TRIGGER trg_audit_leads_changes')
  await db.exec(`BEGIN; SELECT set_config('request.jwt.claims', '{"sub":"${U.admin}","role":"authenticated"}', true); UPDATE public.leads SET modelo_interes = 'Honda Biz' WHERE id = '${id}'; COMMIT;`)
  await filas(db, `INSERT INTO public.agente_eventos (tipo, lead_id, texto) VALUES ('mensaje_entrante', $1, 'o la wave')`, [id])
  expect((await filas(db, 'SELECT modelo_interes FROM public.leads WHERE id = $1', [id]))[0].modelo_interes).toBe('Honda Biz')
})
