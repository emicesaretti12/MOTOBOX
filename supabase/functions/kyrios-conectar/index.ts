// Supabase Edge Function: kyrios-conectar
// Asistente de alta de Kyrios: conecta Meta (Facebook Login for Business) y SendPulse de la cuenta del admin
// que llama, guarda los tokens en cuenta_secretos (solo servidor) y lo que se puede mostrar en cuenta_conexiones.
// También crea la campaña de plantilla (pausada) en la cuenta publicitaria elegida.
//
// Autenticación: JWT del usuario (verify_jwt = true). Solo admins, y siempre sobre SU cuenta.
// Secretos: META_APP_ID, META_APP_SECRET, META_GRAPH_VERSION (opcional), SENDPULSE_API_URL (opcional).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  ErrorConexion, limpiarError, cambiarCodigoMeta, leerActivosMeta, validarEleccionMeta, armarCampana, graph, graphPost,
  tokenSendPulse, botsSendPulse, validarBots, urlEntrada, type ConfigMeta,
} from './logica.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const SUPABASE_URL = env('SUPABASE_URL')
const db = createClient(SUPABASE_URL, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const meta: ConfigMeta = { appId: env('META_APP_ID'), appSecret: env('META_APP_SECRET'), version: env('META_GRAPH_VERSION') || 'v23.0' }
const SENDPULSE_API = env('SENDPULSE_API_URL') || 'https://api.sendpulse.com'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function adminDe(req: Request) {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) throw new ErrorConexion('SIN_SESION', 'Iniciá sesión de nuevo', 401)
  const { data, error } = await db.auth.getUser(jwt)
  if (error || !data.user) throw new ErrorConexion('SIN_SESION', 'Iniciá sesión de nuevo', 401)
  const { data: perfil } = await db.from('profiles').select('id, role, cuenta_id').eq('id', data.user.id).maybeSingle()
  if (!perfil || perfil.role !== 'admin') throw new ErrorConexion('SIN_PERMISO', 'Solo un administrador puede conectar cuentas', 403)
  return perfil as { id: string; role: string; cuenta_id: string }
}

async function guardarSecreto(cuenta: string, proveedor: string, valor: string, expira: string | null = null) {
  const { error } = await db.from('cuenta_secretos').upsert({ cuenta_id: cuenta, proveedor, valor, expira_at: expira, updated_at: new Date().toISOString() })
  if (error) throw new ErrorConexion('GUARDAR', 'No se pudo guardar la conexión', 500)
}

async function leerSecreto(cuenta: string, proveedor: string): Promise<string> {
  const { data } = await db.from('cuenta_secretos').select('valor').eq('cuenta_id', cuenta).eq('proveedor', proveedor).maybeSingle()
  if (!data?.valor) throw new ErrorConexion('SIN_CONEXION', proveedor === 'meta' ? 'Primero conectá Facebook' : 'Primero conectá SendPulse')
  return data.valor
}

async function guardarConexion(cuenta: string, proveedor: string, datos: Record<string, unknown>, quien: string, estado = 'conectada') {
  const { error } = await db.from('cuenta_conexiones').upsert({
    cuenta_id: cuenta, proveedor, estado, datos, error: null, conectada_por: quien, updated_at: new Date().toISOString(),
  })
  if (error) throw new ErrorConexion('GUARDAR', 'No se pudo guardar la conexión', 500)
}

async function marcarPaso(cuenta: string, paso: string) {
  const { data } = await db.from('cuentas').select('pasos').eq('id', cuenta).maybeSingle()
  await db.from('cuentas').update({ pasos: { ...(data?.pasos ?? {}), [paso]: new Date().toISOString() }, updated_at: new Date().toISOString() }).eq('id', cuenta)
}

function exigirMeta() {
  if (!meta.appId || !meta.appSecret) throw new ErrorConexion('META_NO_CONFIGURADO', 'La conexión con Meta todavía no está habilitada en Kyrios', 503)
}

async function accion(req: Request, body: Record<string, any>) {
  const yo = await adminDe(req)
  const cuenta = yo.cuenta_id

  switch (body.accion) {
    case 'meta_codigo': {
      exigirMeta()
      const redirect = String(body.redirect_uri ?? '')
      if (!/^https:\/\/[^/]+\/conectar\/meta$/.test(redirect) && !/^http:\/\/localhost(:\d+)?\/conectar\/meta$/.test(redirect)) {
        throw new ErrorConexion('REDIRECT_INVALIDO', 'Dirección de regreso inválida')
      }
      const { token, expira } = await cambiarCodigoMeta(fetch, meta, String(body.codigo ?? ''), redirect)
      const activos = await leerActivosMeta(fetch, meta, token)
      await guardarSecreto(cuenta, 'meta', token, expira)
      await guardarConexion(cuenta, 'meta', { ...activos, eleccion: null }, yo.id)
      return activos
    }
    case 'meta_elegir': {
      exigirMeta()
      const token = await leerSecreto(cuenta, 'meta')
      const activos = await leerActivosMeta(fetch, meta, token)
      const eleccion = validarEleccionMeta(activos, body)
      await guardarConexion(cuenta, 'meta', { ...activos, eleccion }, yo.id)
      await marcarPaso(cuenta, 'meta')
      return { eleccion }
    }
    case 'meta_campana': {
      exigirMeta()
      const token = await leerSecreto(cuenta, 'meta')
      const [{ data: conexion }, { data: plantilla }, { data: c }] = await Promise.all([
        db.from('cuenta_conexiones').select('datos').eq('cuenta_id', cuenta).eq('proveedor', 'meta').maybeSingle(),
        db.from('plantillas').select('id, tipo, datos').eq('id', String(body.plantilla_id ?? '')).eq('activa', true).maybeSingle(),
        db.from('cuentas').select('nombre, rubro, ciudad').eq('id', cuenta).maybeSingle(),
      ])
      const eleccion = (conexion?.datos as { eleccion?: any })?.eleccion
      if (!eleccion?.cuenta_publicitaria) throw new ErrorConexion('SIN_ELECCION', 'Elegí la cuenta publicitaria y la página')
      if (!plantilla || plantilla.tipo !== 'meta_campana') throw new ErrorConexion('PLANTILLA', 'Esa plantilla no existe')

      let ciudadKey: string | null = null
      if (c?.ciudad) {
        try {
          const r = await graph(fetch, meta, 'search', token, { type: 'adgeolocation', location_types: '["city"]', q: c.ciudad, country_code: 'AR', limit: '1' })
          ciudadKey = r.data?.[0]?.key ? String(r.data[0].key) : null
        } catch { ciudadKey = null }
      }
      const armado = armarCampana(plantilla.datos as any, c as any, eleccion, { presupuestoDiario: Number(body.presupuesto) || undefined, ciudadKey })
      const campana = await graphPost(fetch, meta, `${eleccion.cuenta_publicitaria}/campaigns`, token, armado.campana)
      let conjunto: { id?: string } = {}
      let aviso: string | null = null
      try {
        conjunto = await graphPost(fetch, meta, `${eleccion.cuenta_publicitaria}/adsets`, token, { ...armado.conjunto, campaign_id: campana.id })
      } catch (e) {
        // La campaña quedó creada (pausada). El conjunto se puede terminar a mano desde el Administrador de anuncios.
        aviso = e instanceof ErrorConexion ? e.message : 'No se pudo crear el conjunto de anuncios'
      }
      const act = String(eleccion.cuenta_publicitaria).replace(/^act_/, '')
      const link = `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act}&selected_campaign_ids=${campana.id}`
      const detalle = { campana_id: campana.id, conjunto_id: conjunto.id ?? null, link, texto_sugerido: armado.texto, titulo_sugerido: armado.titulo, aviso }
      await db.from('cuenta_plantillas').upsert({ cuenta_id: cuenta, plantilla_id: plantilla.id, estado: aviso ? 'error' : 'lista', detalle, aplicada_por: yo.id, updated_at: new Date().toISOString() })
      return detalle
    }
    case 'sendpulse_conectar': {
      const id = String(body.id ?? '').trim()
      const secreto = String(body.secreto ?? '').trim()
      const token = await tokenSendPulse(fetch, SENDPULSE_API, id, secreto)
      const bots = await botsSendPulse(fetch, SENDPULSE_API, token)
      await guardarSecreto(cuenta, 'sendpulse', JSON.stringify({ id, secreto }))
      await guardarConexion(cuenta, 'sendpulse', { bots, bots_elegidos: [] }, yo.id)
      return { bots }
    }
    case 'sendpulse_elegir': {
      const cred = JSON.parse(await leerSecreto(cuenta, 'sendpulse'))
      const token = await tokenSendPulse(fetch, SENDPULSE_API, cred.id, cred.secreto)
      const bots = await botsSendPulse(fetch, SENDPULSE_API, token)
      const elegidos = validarBots(bots, body.bots)
      await guardarConexion(cuenta, 'sendpulse', { bots, bots_elegidos: elegidos }, yo.id)
      await marcarPaso(cuenta, 'sendpulse')
      const { data: clave } = await db.from('cuenta_secretos').select('valor').eq('cuenta_id', cuenta).eq('proveedor', 'entrada').maybeSingle()
      return { bots_elegidos: elegidos, url_entrada: clave?.valor ? urlEntrada(SUPABASE_URL, clave.valor) : null }
    }
    case 'desconectar': {
      const proveedor = body.proveedor === 'meta' ? 'meta' : body.proveedor === 'sendpulse' ? 'sendpulse' : null
      if (!proveedor) throw new ErrorConexion('PROVEEDOR', 'Proveedor inválido')
      await db.from('cuenta_secretos').delete().eq('cuenta_id', cuenta).eq('proveedor', proveedor)
      await guardarConexion(cuenta, proveedor, {}, yo.id, 'desconectada')
      return { ok: true }
    }
    default:
      throw new ErrorConexion('ACCION', 'Acción desconocida')
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)
  let body: Record<string, any>
  try { body = await req.json() } catch { return json({ error: 'Pedido inválido' }, 400) }
  try {
    return json(await accion(req, body))
  } catch (e) {
    if (e instanceof ErrorConexion) return json({ error: e.message, codigo: e.codigo }, e.status)
    console.error('kyrios-conectar', limpiarError(e instanceof Error ? e.message : e))
    return json({ error: 'Algo falló. Probá de nuevo en un rato.' }, 500)
  }
})
