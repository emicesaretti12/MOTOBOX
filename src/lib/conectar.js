import { supabase } from './supabase'

// Llama a la edge function kyrios-conectar y devuelve los datos, o lanza el mensaje de error que mandó el servidor.
export async function conectar(accion, datos = {}) {
  const { data, error } = await supabase.functions.invoke('kyrios-conectar', { body: { accion, ...datos } })
  if (error) {
    let mensaje = 'No se pudo completar. Probá de nuevo.'
    try {
      const cuerpo = await error.context?.json?.()
      if (cuerpo?.error) mensaje = cuerpo.error
    } catch { /* respuesta sin cuerpo */ }
    throw new Error(mensaje)
  }
  return data
}

export const META_APP_ID = import.meta.env.VITE_META_APP_ID ?? ''
export const META_CONFIG_ID = import.meta.env.VITE_META_CONFIG_ID ?? ''
export const metaHabilitado = () => Boolean(META_APP_ID && META_CONFIG_ID)

const CLAVE_ESTADO = 'kyrios:meta:estado'
export function guardarEstadoMeta(estado) {
  try { sessionStorage.setItem(CLAVE_ESTADO, estado) } catch { /* modo privado */ }
}
export function leerEstadoMeta() {
  try {
    const v = sessionStorage.getItem(CLAVE_ESTADO)
    sessionStorage.removeItem(CLAVE_ESTADO)
    return v
  } catch {
    return null
  }
}
