// Los trabajos de cron de Motobox (resumen diario y seguimiento) siguen andando cuando hay más de una cuenta.
// PGlite no trae pg_cron: se imita cron.job y cron.alter_job con los comandos tal como están en producción.
import { it, expect } from 'vitest'
import { crearBaseKyrios, crearUsuarioAuth, como, rpc, leerSql, filas } from './helpers.js'

const RESUMEN = ` select net.http_post( url := (select valor #>> '{}' from public.crm_config where clave = 'aviso_dni_url'), headers := jsonb_build_object('Content-Type', 'application/json'), body := '{"accion":"resumen_diario"}'::jsonb, timeout_milliseconds := 30000) where exists (select 1 from public.crm_config where clave = 'resumen_diario_activo' and valor = 'true'::jsonb); `
const SEGUIMIENTO = ` SELECT net.http_post( url := (SELECT valor #>> '{}' FROM public.crm_config WHERE clave = 'seguimiento_url'), headers := jsonb_build_object('Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 30000) WHERE EXISTS (SELECT 1 FROM public.crm_config WHERE clave = 'seguimiento_activo' AND valor = 'true'::jsonb); `

const cronFalso = async (db) => {
  await db.exec(`
    CREATE SCHEMA cron;
    CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text, command text);
    CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL,
      database text DEFAULT NULL, username text DEFAULT NULL, active boolean DEFAULT NULL) RETURNS void
      LANGUAGE sql AS $$ UPDATE cron.job SET command = COALESCE(alter_job.command, cron.job.command) WHERE jobid = job_id $$;`)
  await db.query('INSERT INTO cron.job (jobname, command) VALUES ($1, $2), ($3, $4)', ['resumen-vendedor', RESUMEN, 'seguimiento-auto', SEGUIMIENTO])
  for (const [clave, valor] of [['aviso_dni_url', '"https://motobox/aviso"'], ['resumen_diario_activo', 'true'], ['seguimiento_url', '"https://motobox/seg"'], ['seguimiento_activo', 'true']])
    await db.query(`INSERT INTO public.crm_config (clave, valor) VALUES ($1, $2::jsonb) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`, [clave, valor])
}

// Corre el comando del cron cambiando el envío HTTP por un SELECT de la URL, para ver qué URL usaría.
const urlDelTrabajo = async (db, nombre) => {
  const [{ command }] = await filas(db, 'SELECT command FROM cron.job WHERE jobname = $1', [nombre])
  const consulta = command.replace(/net\.http_post\(\s*url\s*:=\s*(\(.*?\)),.*?timeout_milliseconds\s*:=\s*\d+\)/is, '$1 AS url')
  return (await filas(db, consulta))[0]?.url
}

it('con una segunda cuenta, los cron usan la configuración de Motobox; la vuelta atrás los deja como estaban', async () => {
  const db = await crearBaseKyrios({ antes: cronFalso })
  await crearUsuarioAuth(db, '00000000-0000-0000-0000-0000000000e2', 'otra@agencia.com')
  await como(db, '00000000-0000-0000-0000-0000000000e2', () => rpc(db, 'crear_cuenta', ['Otra agencia']))
  // La cuenta nueva copió aviso_dni_url y además prende sus propios interruptores.
  const [{ otra }] = await filas(db, `SELECT id AS otra FROM public.cuentas WHERE nombre = 'Otra agencia'`)
  await db.query(`INSERT INTO public.crm_config (cuenta_id, clave, valor) VALUES ($1, 'seguimiento_url', '"https://otra/seg"'), ($1, 'seguimiento_activo', 'true'), ($1, 'resumen_diario_activo', 'true')`, [otra])
  expect((await filas(db, `SELECT count(*)::int n FROM public.crm_config WHERE clave = 'aviso_dni_url'`))[0].n).toBe(2)

  expect(await urlDelTrabajo(db, 'resumen-vendedor')).toBe('https://motobox/aviso')
  expect(await urlDelTrabajo(db, 'seguimiento-auto')).toBe('https://motobox/seg')

  await db.exec(leerSql('supabase/migrations/038_kyrios_multicuenta.down.sql'))
  const comandos = await filas(db, 'SELECT jobname, command FROM cron.job ORDER BY jobname')
  expect(comandos).toEqual([{ jobname: 'resumen-vendedor', command: RESUMEN }, { jobname: 'seguimiento-auto', command: SEGUIMIENTO }])
})
