// El bot (sin usuario) ya no deja en prioridad alta a cualquiera; lo que hace un vendedor no se toca.
import { it, expect } from 'vitest'
import { crearBaseKyrios, leerSql, filas, U } from './helpers.js'

it('prioridad alta del bot solo con motivo real; el vendedor puede poner alta a mano', async () => {
  const db = await crearBaseKyrios()
  await db.exec(leerSql('supabase/migrations/039_prioridad_real_bot.sql'))
  const alta = async (extra = {}) => {
    const cols = ['nombre', 'origen', 'estado', 'prioridad', ...Object.keys(extra)]
    const vals = ['Ana', 'whatsapp', 'nuevo', 'alta', ...Object.values(extra)]
    const [{ prioridad }] = await filas(db, `INSERT INTO public.leads (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING prioridad`, vals)
    return prioridad
  }
  expect(await alta()).toBe('media')
  expect(await alta({ notas: 'Escribió por WhatsApp: "hola"' })).toBe('media')
  expect(await alta({ forma_pago: 'tarjeta' })).toBe('alta')
  expect(await alta({ notas: 'Bot: el cliente pidió hablar con un asesor' })).toBe('alta')
  expect(await alta({ estado_dni: 'aprobado' })).toBe('alta')

  const vendedor = U.admin
  const [{ id }] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, prioridad) VALUES ('Beto', 'presencial', 'nuevo', 'baja') RETURNING id`)
  // Un usuario logueado (auth.uid() con valor) cambia la prioridad: no se toca. Se fija el JWT sin cambiar de rol
  // para probar solo el disparador, sin depender de los permisos de la fila.
  await db.exec(`BEGIN; SELECT set_config('request.jwt.claims', '{"sub":"${vendedor}","role":"authenticated"}', true); UPDATE public.leads SET prioridad = 'alta' WHERE id = '${id}'; COMMIT;`)
  expect((await filas(db, 'SELECT prioridad FROM public.leads WHERE id = $1', [id]))[0].prioridad).toBe('alta')

  await db.exec(leerSql('supabase/migrations/039_prioridad_real_bot.down.sql'))
  expect(await alta()).toBe('alta')
})
