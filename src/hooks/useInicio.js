// Datos de la pantalla de inicio (computadora y celular): la cola de "Para vender hoy", los números del negocio
// y las series de los gráficos (leads por día y de dónde vienen).
import { useCallback, useEffect, useState } from 'react'
import { supabase, traerTodos } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useRefrescoAuto } from './useRefrescoAuto'
import { colaDeHoy } from '../lib/hoy'
import { numerosDelDia, atenderPrimero, serieDiaria, porOrigen, variacion, ventasComparadas } from '../lib/modulos'

const CAMPOS = 'id, nombre, telefono, created_at, modelo_interes, forma_pago, anticipo, bcra_resultado, estado_dni, estado, origen, prioridad, ' +
  'puntaje_compra, updated_at, fecha_agenda, caliente_at, caliente_atendido_at, caliente_motivo, dni_actualizado_at, duplicado_de, ' +
  'proximo_contacto_at, ultimo_contacto_at, contacto_intentos, vendedor_asignado'

const contar = async (q) => { const { count } = await q; return count ?? 0 }

export function useInicio() {
  const { profile, isAdmin } = useAuth()
  const [datos, setDatos] = useState(null)

  const cargar = useCallback(async () => {
    if (!profile?.id) return
    const ahora = new Date()
    const hace14 = new Date(ahora.getTime() - 14 * 864e5).toISOString()
    const hace62 = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1).toISOString()
    const mios = (q) => (isAdmin ? q : q.eq('vendedor_asignado', profile.id))
    const [cola, recientes, ventas, stock] = await Promise.all([
      traerTodos(() => mios(supabase.from('leads').select(CAMPOS)
        .in('estado', ['nuevo', 'contactado', 'en_negociacion']).is('duplicado_de', null)
        .or('prioridad.eq.alta,estado.eq.nuevo,forma_pago.in.(contado,tarjeta),estado_dni.eq.aprobado').order('id'))),
      traerTodos(() => mios(supabase.from('leads').select('id, created_at, origen').gte('created_at', hace14).is('duplicado_de', null).order('id'))),
      supabase.from('ventas').select('fecha_venta').gte('fecha_venta', hace62).limit(2000),
      contar(supabase.from('inventario_motos').select('id', { count: 'exact', head: true }).eq('estado', 'disponible').or('notas.is.null,notas.not.like."Catálogo oficial*"')), // solo stock propio, no el catálogo de marcas
    ])
    const c = colaDeHoy(cola.data || [], ahora)
    const serie = serieDiaria((recientes.data || []).map((l) => l.created_at), ahora, 14)
    const hoyN = serie[serie.length - 1]?.n ?? 0
    const ayerN = serie[serie.length - 2]?.n ?? 0
    const vc = ventasComparadas((ventas.data || []).map((v) => v.fecha_venta), ahora)
    setDatos({
      error: !!cola.error,
      cola: c,
      numeros: numerosDelDia(c),
      primeros: atenderPrimero(c, 6),
      entraronHoy: hoyN,
      entraronAyer: ayerN,
      variacionHoy: variacion(hoyN, ayerN),
      serie,
      leads14: serie.reduce((a, d) => a + d.n, 0),
      origenes: porOrigen((recientes.data || []).map((l) => l.origen)),
      ventasMes: vc.este,
      variacionVentas: variacion(vc.este, vc.pasado),
      stock,
    })
  }, [profile?.id, isAdmin])

  useEffect(() => { cargar() }, [cargar])
  useRefrescoAuto(() => cargar(), 60000)
  return { datos, recargar: cargar }
}
