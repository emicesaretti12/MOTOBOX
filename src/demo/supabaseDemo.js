// MODO DEMO (solo rama de pruebas, nunca a main): Supabase simulado en el navegador con PGlite,
// el esquema real de producción y datos inventados. No toca ninguna base real.
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { createClient } from '@supabase/supabase-js'
import stub from '../../tests/sql/fixtures/supabase_stub.sql?raw'
import prod from '../../tests/sql/fixtures/produccion_completa.sql?raw'
import m038 from '../../supabase/migrations/038_kyrios_multicuenta.sql?raw'
import { crearManejador } from './core.js'
import { sembrar, USUARIOS } from './semilla.js'

// Panel de diagnóstico del modo demo (abajo a la derecha).
const log = []
function anotar(t) {
  log.push(String(t).slice(0, 300)); if (log.length > 12) log.shift()
  let el = document.getElementById('demo-diag')
  if (!el) { el = document.createElement('pre'); el.id = 'demo-diag'; el.style.cssText = 'position:fixed;right:6px;bottom:6px;max-width:520px;max-height:40vh;overflow:auto;z-index:99999;background:#111;color:#0f0;font:11px monospace;padding:6px;opacity:.85;white-space:pre-wrap;pointer-events:none'; document.body?.appendChild(el) }
  el.textContent = log.join('\n')
}
window.__demoAnotar = anotar
window.addEventListener('error', (e) => anotar('ERR ' + e.message))
window.addEventListener('unhandledrejection', (e) => anotar('REJ ' + (e.reason?.message || e.reason)))
const ce = console.error.bind(console)
console.error = (...a) => { anotar('CE ' + a.map((x) => x?.message || (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')); ce(...a) }
anotar('demo: cargando módulo')

let listo
function base() {
  listo ??= (async () => {
    const db = new PGlite('idb://kyrios-demo', { extensions: { pg_trgm } })
    const { rows } = await db.query(`SELECT to_regclass('public.cuentas') IS NOT NULL AS hay`)
    if (!rows[0].hay) {
      await db.exec(stub)
      await db.exec('CREATE EXTENSION pg_trgm')
      await db.exec(prod)
      await db.exec(m038)
      await db.exec(`ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb, ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb`).catch(() => {})
      await sembrar(db)
    }
    window.__demoDb = db
    anotar('demo: base lista')
    return crearManejador(db, USUARIOS)
  })()
  return listo
}

async function fetchDemo(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url)
  const headers = {}
  new Headers(init.headers || (typeof input === 'string' ? undefined : input.headers)).forEach((v, k) => { headers[k] = v })
  const body = init.body == null ? '' : typeof init.body === 'string' ? init.body : await new Response(init.body).text()
  let manejar
  try { manejar = await base() } catch (e) { anotar('BASE ' + e.message); throw e }
  const r = await manejar({ method: (init.method || 'GET').toUpperCase(), url: url.pathname + url.search, headers, body })
  if (r.status >= 400) anotar(`${r.status} ${url.pathname}${url.search.slice(0, 80)} ${r.body.slice(0, 160)}`)
  return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, headers: r.headers })
}

export const supabase = createClient('https://demo.kyrios.invalid', 'demo', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: { fetch: fetchDemo },
})
window.__demoBorrar = async () => { indexedDB.deleteDatabase('/pglite/kyrios-demo'); localStorage.clear(); location.href = '/login' }

export async function executeQuery(query, context = 'Query') {
  try { const r = await query; if (r.error) { console.error(`${context} error:`, r.error); return { data: null, error: r.error } } return r } catch (err) { return { data: null, error: err } }
}
export async function queryWithRetry(fn) { return fn() }
export async function getCurrentSession() {
  const { data: { session }, error } = await supabase.auth.getSession()
  return { session, user: session?.user || null, error }
}
export async function signOut() { const { error } = await supabase.auth.signOut(); return { error } }
export { traerTodos } from '../lib/paginar'

// ?demo=admin | ?demo=vendedor: entra solo (después de que la app ya montó el login), como un login real.
const quien = new URLSearchParams(location.search).get('demo')
if (quien) {
  const u = USUARIOS.find((x) => (quien === 'admin' ? x.role === 'admin' : x.role === 'empleado'))
  setTimeout(() => supabase.auth.signInWithPassword({ email: u.email, password: u.password }), 1500)
}
