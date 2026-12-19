// Lista de leads compartida por el panel de Leads (y lo que la necesite).
// Por qué existe: antes cada cambio de cualquier lead (el bot toca cientos por hora) hacía volver a bajar TODOS los
// leads con todas sus columnas (~1 MB con las notas) y redibujar la tabla entera, en cada computadora abierta.
// Ahora:
//   * Se baja una vez, solo las columnas que usa la lista (las notas se piden al abrir un lead para editarlo).
//   * Los cambios en tiempo real se aplican fila por fila con lo que manda la base (sin volver a bajar nada).
//   * La lista queda en memoria: al volver de la ficha de un lead aparece al instante y se actualiza por detrás.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, traerTodos } from './supabase'

export const COLUMNAS_LISTA = [
  'id', 'nombre', 'telefono', 'email', 'modelo_interes', 'origen', 'estado', 'presupuesto_estimado', 'vendedor_asignado',
  'fecha_agenda', 'created_at', 'updated_at', 'bot_ultimo_evento_at', 'duplicado_de', 'estado_dni', 'bcra_resultado',
  'bcra_situacion', 'puntaje_compra', 'puntaje_motivo', 'prioridad', 'clasificacion_motivo', 'forma_pago', 'anticipo',
  'ultimo_contacto_at', 'contacto_intentos', 'caliente_at', 'caliente_atendido_at', 'caliente_motivo', 'proximo_contacto_at',
  'dni_actualizado_at', 'cuenta_id',
]
const SELECT = `${COLUMNAS_LISTA.join(', ')}, vendedor:profiles!vendedor_asignado(id, full_name)`

// Arriba lo último que pasó: un lead viejo que vuelve a escribirle al bot sube.
const actividad = (l) => Math.max(Date.parse(l.created_at) || 0, Date.parse(l.bot_ultimo_evento_at) || 0)
export const ordenarPorActividad = (lista) => [...lista].sort((a, b) => actividad(b) - actividad(a))

// Deja en la fila solo las columnas de la lista (lo que manda el tiempo real trae todo, notas incluidas).
export function soloColumnas(fila, columnas = COLUMNAS_LISTA) {
  const r = {}
  for (const c of columnas) if (c in fila) r[c] = fila[c]
  return r
}

// Aplica un cambio en tiempo real a la lista. Pura (se testea sin base).
//   evento: { eventType: 'INSERT' | 'UPDATE' | 'DELETE', new, old }
//   visible(fila): si este usuario debe ver la fila (el vendedor solo ve los suyos).
//   nombreVendedor(id): para completar el vendedor sin otra consulta.
export function aplicarCambio(lista, evento, { visible = () => true, nombreVendedor = () => null, columnas = COLUMNAS_LISTA } = {}) {
  const tipo = evento?.eventType
  if (tipo === 'DELETE') {
    const id = evento.old?.id
    return id ? lista.filter((l) => l.id !== id) : lista
  }
  const nueva = evento?.new
  if (!nueva?.id) return lista
  const i = lista.findIndex((l) => l.id === nueva.id)
  if (!visible(nueva)) return i >= 0 ? lista.filter((l) => l.id !== nueva.id) : lista
  const previa = i >= 0 ? lista[i] : null
  const vendedor = nueva.vendedor_asignado
    ? (previa && previa.vendedor_asignado === nueva.vendedor_asignado && previa.vendedor ? previa.vendedor : { id: nueva.vendedor_asignado, full_name: nombreVendedor(nueva.vendedor_asignado) })
    : null
  const fila = { ...(previa || {}), ...soloColumnas(nueva, columnas), vendedor }
  if (i < 0) return [fila, ...lista]
  const copia = lista.slice()
  copia[i] = fila
  return copia
}

// Memoria entre pantallas (una por usuario).
const memoria = { clave: null, leads: null }

export function useListaLeads({ profileId, isAdmin, vendedores = [] }) {
  const clave = profileId ? `${profileId}:${isAdmin ? 'a' : 'v'}` : null
  const [leads, setLeads] = useState(() => (memoria.clave === clave ? memoria.leads : null))
  const [error, setError] = useState(null)
  const nombres = useRef(new Map())
  useEffect(() => { nombres.current = new Map(vendedores.map((v) => [v.id, v.full_name])) }, [vendedores])

  // Cada cambio queda también en la memoria, para volver a la pantalla al instante.
  const guardar = useCallback((fn) => {
    setLeads((prev) => {
      const next = typeof fn === 'function' ? fn(prev || []) : fn
      memoria.clave = clave; memoria.leads = next
      return next
    })
  }, [clave])

  const cargar = useCallback(async () => {
    if (!profileId) return
    const { data, error: e } = await traerTodos(() => {
      let q = supabase.from('leads').select(SELECT).order('created_at', { ascending: false }).order('id')
      if (!isAdmin) q = q.eq('vendedor_asignado', profileId)
      return q
    })
    if (e) { setError('No se pudo cargar la lista. Revisá la conexión.'); return }
    setError(null)
    guardar(ordenarPorActividad(data || []))
  }, [profileId, isAdmin, guardar])

  useEffect(() => {
    if (!profileId) return
    cargar()
    const visible = (f) => isAdmin || f.vendedor_asignado === profileId
    const canal = supabase
      .channel(`lista-leads-${profileId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, (ev) => {
        guardar((prev) => aplicarCambio(prev, ev, { visible, nombreVendedor: (id) => nombres.current.get(id) ?? null }))
      })
      .subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [profileId, isAdmin, cargar, guardar])

  // Por si se cortó la conexión en tiempo real: una pasada completa cada 5 minutos (con la pantalla a la vista),
  // al volver internet, o al volver a la pestaña si estuvo más de 2 minutos oculta. Volver de WhatsApp al
  // toque no recarga nada: los cambios ya llegaron en vivo.
  useEffect(() => {
    if (!profileId) return
    let oculta = null
    const reloj = setInterval(() => { if (document.visibilityState === 'visible') cargar() }, 300000)
    const cambio = () => {
      if (document.visibilityState === 'hidden') { oculta = Date.now(); return }
      if (oculta && Date.now() - oculta > 120000) cargar()
      oculta = null
    }
    const online = () => cargar()
    document.addEventListener('visibilitychange', cambio)
    window.addEventListener('online', online)
    return () => { clearInterval(reloj); document.removeEventListener('visibilitychange', cambio); window.removeEventListener('online', online) }
  }, [profileId, cargar])

  return { leads, error, cargar, setLeads: guardar }
}
