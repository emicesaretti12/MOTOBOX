// Una sola regla para calificar leads (040): forma de pago desde lo que escribió el cliente y prioridad con motivo.
import { it, expect, beforeAll } from 'vitest'
import { crearBaseKyrios, leerSql, filas, U } from './helpers.js'

let db
beforeAll(async () => {
  db = await crearBaseKyrios()
  await db.exec(leerSql('supabase/migrations/039_prioridad_real_bot.sql'))
  await db.exec(leerSql('supabase/migrations/040_clasificacion_leads.sql'))
  await db.exec(leerSql('supabase/migrations/041_reclasificar_marca_listo.sql'))
})

const forma = async (t) => (await filas(db, 'SELECT public.forma_pago_de_texto($1) f', [t]))[0].f

it('lee la forma de pago de lo que escribió el cliente', async () => {
  expect(await forma('Con tarjeta naranja 12 cuotas')).toBe('tarjeta')
  expect(await forma('Anticipo más cuotas')).toBe('anticipo_cuotas')
  expect(await forma('no tengo tarjeta, con DNI')).toBe('cuotas')
  expect(await forma('No uso targeta seria en cuotas sin targeta')).toBe('cuotas')
  expect(await forma('Entregando 2millones y despues hacer el cuota se puede | En efectivo')).toBe('anticipo_cuotas')
  expect(await forma('Entregar 4millones y financiar el resto | Naranja crédito')).toBe('tarjeta')
  expect(await forma('Precio contado? | Gilera contado')).toBe('contado')
  expect(await forma('Quiero consultar por disponibilidad y entrega inmediata de la Honda GLH 150 | Financiada con dni')).toBe('cuotas')
  expect(await forma('En cuotas sin entrega. | No tengo para hacer entrega')).toBe('cuotas')
  expect(await forma('la quiero color naranja')).toBe(null)
  expect(await forma('Hola')).toBe(null)
})

async function lead(extra = {}, mensajes = []) {
  const cols = ['nombre', 'origen', 'estado', 'telefono', ...Object.keys(extra)]
  const vals = ['Ana', 'whatsapp', 'nuevo', '3511234567', ...Object.values(extra)]
  const [{ id }] = await filas(db, `INSERT INTO public.leads (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, vals)
  for (const t of mensajes) {
    await filas(db, `INSERT INTO public.agente_eventos (tipo, lead_id, texto) VALUES ('mensaje_entrante', $1, $2)`, [id, t])
  }
  return (await filas(db, 'SELECT prioridad, forma_pago, clasificacion_motivo, caliente_at FROM public.leads WHERE id = $1', [id]))[0]
}

it('un "hola" ya no entra en prioridad alta', async () => {
  const l = await lead({}, ['Hola'])
  expect(l.prioridad).toBe('media')
  expect(l.caliente_at).toBe(null)
})

it('el bot puso contado pero el cliente dijo tarjeta naranja: queda tarjeta', async () => {
  const l = await lead({ forma_pago: 'contado', modelo_interes: 'Honda Wave' }, ['Con tarjeta naranja 12 cuotas'])
  expect(l.forma_pago).toBe('tarjeta')
  expect(l.prioridad).toBe('alta')
})

it('anticipo + cuotas no es "listo para comprar"', async () => {
  const l = await lead({ forma_pago: 'tarjeta' }, ['Anticipo más cuotas'])
  expect(l.forma_pago).toBe('anticipo_cuotas')
  expect(l.prioridad).toBe('media')
  expect(l.caliente_at).toBe(null)
})

it('un mensaje con tarjeta y moto deja el lead listo para comprar', async () => {
  const l = await lead({}, ['La honda wave con tarjeta naranja'])
  expect(l.prioridad).toBe('alta')
  expect(l.caliente_at).not.toBe(null)
})

it('tarjeta pero sin saber qué moto: media', async () => {
  expect((await lead({}, ['tarjeta'])).prioridad).toBe('media')
})

it('pidió asesor o crédito aprobado: alta', async () => {
  expect((await lead({ notas: 'Bot: el cliente pidió hablar con un asesor' })).prioridad).toBe('alta')
  expect((await lead({ estado_dni: 'aprobado' })).prioridad).toBe('alta')
})

it('dice que no le interesa o el DNI fue rechazado sin otra forma: baja', async () => {
  expect((await lead({}, ['ya compré, gracias'])).prioridad).toBe('baja')
  expect((await lead({ estado_dni: 'rechazado' }, ['con dni'])).prioridad).toBe('baja')
})

it('más de 30 días sin actividad: baja', async () => {
  expect((await lead({ created_at: new Date(Date.now() - 40 * 86400e3).toISOString() })).prioridad).toBe('baja')
})

it('lo que pone un vendedor a mano queda fijo aunque el bot vuelva a escribir', async () => {
  const [{ id }] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, telefono) VALUES ('Beto', 'whatsapp', 'nuevo', '3519999999') RETURNING id`)
  await db.exec(`BEGIN; SELECT set_config('request.jwt.claims', '{"sub":"${U.admin}","role":"authenticated"}', true); UPDATE public.leads SET prioridad = 'alta' WHERE id = '${id}'; COMMIT;`)
  await filas(db, `INSERT INTO public.agente_eventos (tipo, lead_id, texto) VALUES ('mensaje_entrante', $1, 'hola')`, [id])
  await filas(db, `UPDATE public.leads SET notas = 'otra cosa' WHERE id = $1`, [id])
  const [l] = await filas(db, 'SELECT prioridad, clasificacion_manual FROM public.leads WHERE id = $1', [id])
  expect(l).toEqual({ prioridad: 'alta', clasificacion_manual: true })
})

it('reclasificar_leads corrige los abiertos y la reversa deja todo como antes', async () => {
  await db.exec(`ALTER TABLE public.leads DISABLE TRIGGER a0_clasificar`)
  const [{ id }] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, telefono, prioridad) VALUES ('Caro', 'whatsapp', 'nuevo', '3518888888', 'alta') RETURNING id`)
  await db.exec(`ALTER TABLE public.leads ENABLE TRIGGER a0_clasificar`)
  expect((await filas(db, 'SELECT public.reclasificar_leads() n'))[0].n).toBeGreaterThan(0)
  expect((await filas(db, 'SELECT prioridad FROM public.leads WHERE id = $1', [id]))[0].prioridad).toBe('media')

  await db.exec(leerSql('supabase/migrations/040_clasificacion_leads.down.sql'))
  const [{ prioridad }] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, forma_pago) VALUES ('Dani', 'whatsapp', 'nuevo', 'tarjeta') RETURNING prioridad`)
  expect(prioridad).toBe('alta')
  expect(await filas(db, `SELECT 1 FROM information_schema.columns WHERE table_name = 'leads' AND column_name = 'clasificacion_motivo'`)).toEqual([])
})
