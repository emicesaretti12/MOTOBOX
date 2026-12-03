import { describe, it, expect, beforeEach } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { leerSql } from './helpers.js'

// 036: ningún lead abierto queda sin próximo paso.
describe('siempre hay próximo paso (036)', () => {
  let db
  beforeEach(async () => {
    db = new PGlite()
    await db.exec(`create table public.leads (id serial primary key, estado text, caliente_at timestamptz, caliente_atendido_at timestamptz,
      ultimo_contacto_at timestamptz, proximo_contacto_at timestamptz, fecha_agenda timestamptz)`)
    await db.exec(leerSql('supabase/migrations/036_siempre_proximo_paso.sql'))
  })
  const fila = async (id) => (await db.query('select * from leads where id = $1', [id])).rows[0]
  const nuevo = async (extra = '') => (await db.query(`insert into leads (estado${extra ? ', ' + extra.split('=')[0] : ''}) values ('nuevo'${extra ? ', ' + extra.split('=')[1] : ''}) returning id`)).rows[0].id

  it('pasarlo a contactado sin resultado anota el contacto y lo trae mañana a las 10', async () => {
    const id = await nuevo('caliente_at=now()')
    await db.query(`update leads set estado = 'contactado' where id = $1`, [id])
    const l = await fila(id)
    expect(l.ultimo_contacto_at).not.toBeNull()
    expect(l.caliente_atendido_at).not.toBeNull()
    const local = (await db.query(`select to_char($1::timestamptz at time zone 'America/Argentina/Cordoba', 'HH24:MI') h, extract(dow from $1::timestamptz at time zone 'America/Argentina/Cordoba') d`, [l.proximo_contacto_at])).rows[0]
    expect(local.h).toBe('10:00')
    expect(Number(local.d)).not.toBe(0)
  })

  it('respeta el próximo paso que cargó el vendedor y las visitas agendadas', async () => {
    const a = await nuevo()
    await db.query(`update leads set estado = 'contactado', proximo_contacto_at = '2030-01-05T13:00:00Z' where id = $1`, [a])
    expect((await fila(a)).proximo_contacto_at.toISOString()).toBe('2030-01-05T13:00:00.000Z')
    const b = await nuevo()
    await db.query(`update leads set estado = 'en_negociacion', fecha_agenda = now() + interval '2 days' where id = $1`, [b])
    expect((await fila(b)).proximo_contacto_at).toBeNull()
  })

  it('marcar atendido un caliente sin próximo paso también lo trae mañana; perdido no', async () => {
    const a = (await db.query(`insert into leads (estado, caliente_at) values ('contactado', now()) returning id`)).rows[0].id
    await db.query(`update leads set caliente_atendido_at = now() where id = $1`, [a])
    expect((await fila(a)).proximo_contacto_at).not.toBeNull()
    const b = await nuevo()
    await db.query(`update leads set estado = 'perdido' where id = $1`, [b])
    expect((await fila(b)).proximo_contacto_at).toBeNull()
  })
})
