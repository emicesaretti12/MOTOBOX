// Datos de la pantalla de inicio (computadora y celular): la cola de "Para vender hoy" y algunos números del negocio.
import { useCallback, useEffect, useState } from 'react'
import { supabase, traerTodos } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useRefrescoAuto } from './useRefrescoAuto'
import { colaDeHoy, inicioDelDia } from '../lib/hoy'
import { numerosDelDia, atenderPrimero } from '../lib/modulos'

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
    const hoy0 = new Date(inicioDelDia(ahora)).toISOString()
    const mes0 = new Date(ahora.getFullYear(), ahora.getMonth(), 1).toISOString()
    const mios = (q) => (isAdmin ? q : q.eq('vendedor_asignado', profile.id))
    const [cola, entraronHoy, ventasMes, stock] = await Promise.all([
      traerTodos(() => mios(supabase.from('leads').select(CAMPOS)
        .in('estado', ['nuevo', 'contactado', 'en_negociacion']).is('duplicado_de', null)
        .or('prioridad.eq.alta,estado.eq.nuevo').order('id'))),
      contar(mios(supabase.from('leads').select('id', { count: 'exact', head: true }).gte('created_at', hoy0).is('duplicado_de', null))),
      contar(supabase.from('ventas').select('id', { count: 'exact', head: true }).gte('fecha_venta', mes0)),
      contar(supabase.from('inventario_motos').select('id', { count: 'exact', head: true }).eq('estado', 'disponible')),
    ])
    const c = colaDeHoy(cola.data || [], ahora)
    setDatos({ error: !!cola.error, cola: c, numeros: numerosDelDia(c), primeros: atenderPrimero(c, 6), entraronHoy, ventasMes, stock })
  }, [profile?.id, isAdmin])

  useEffect(() => { cargar() }, [cargar])
  useRefrescoAuto(() => cargar(), 60000)
  return { datos, recargar: cargar }
}
