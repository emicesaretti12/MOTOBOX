// 042: teléfonos en un solo formato y nombres sin basura.
import { it, expect } from 'vitest'
import { crearBaseKyrios, leerSql, filas } from './helpers.js'

it('normaliza teléfonos y nombres al entrar y al editar', async () => {
  const db = await crearBaseKyrios()
  await db.exec(leerSql('supabase/migrations/042_leads_limpios.sql'))
  const tel = async (t) => (await filas(db, 'SELECT public.normalizar_telefono($1) t', [t]))[0].t
  expect(await tel('+54 9 11 3096-2255')).toBe('+5491130962255')
  expect(await tel('\u202a+54 9 3512 03\u20117165\u202c')).toBe('+5493512037165')
  expect(await tel('03518072211')).toBe('+5493518072211')
  expect(await tel('3518072211')).toBe('+5493518072211')
  expect(await tel('543518072211')).toBe('+5493518072211')
  expect(await tel('0351 15 5123456')).toBe('+5493515123456')
  expect(await tel('+54 9 3512 64-4672 No es un contacto')).toBe('+5493512644672')
  expect(await tel('+57 313 4164846')).toBe('+573134164846')
  expect(await tel('23432338')).toBe('23432338')
  expect(await tel(null)).toBe(null)

  const [l] = await filas(db, `INSERT INTO public.leads (nombre, origen, estado, telefono) VALUES ('  x ', 'presencial', 'nuevo', '351 555-1234') RETURNING nombre, telefono, id`)
  expect(l.nombre).toBe('Sin nombre')
  expect(l.telefono).toBe('+5493515551234')
  await filas(db, `UPDATE public.leads SET nombre = '  Juan   Pérez ', telefono = '0351 4445566' WHERE id = $1`, [l.id])
  const [e] = await filas(db, 'SELECT nombre, telefono FROM public.leads WHERE id = $1', [l.id])
  expect(e).toEqual({ nombre: 'Juan Pérez', telefono: '+5493514445566' })
  expect((await filas(db, `INSERT INTO public.leads (nombre, origen, estado) VALUES ('😎', 'whatsapp', 'nuevo') RETURNING nombre`))[0].nombre).toBe('Sin nombre')
})
