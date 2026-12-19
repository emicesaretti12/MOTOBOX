import { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { FORMA_PAGO_LABELS } from '../lib/verificacion'
import { ordenarCalientes, nombreVisible } from '../lib/calientes'
import { financiaSinAprobar, esListo } from '../lib/hoy'
import { Flame, BellRing } from 'lucide-react'

// Alerta arriba de todo el CRM: leads calientes (contado, tarjeta, anticipo o BCRA apto) que nadie contactó.
// Se actualiza sola (tiempo real), suena y manda una notificación del navegador cuando entra uno nuevo.
// Desaparece cuando el vendedor toca "Listo" o el lead cambia de estado. Un lead sin atender sigue
// en la lista hasta 14 días: antes se ocultaba a las 48 h y se perdía sin que nadie le escribiera.
const HORAS = 14 * 24

function motivo(l) {
  if (l.caliente_motivo === 'asesor') return 'Pidió hablar con un asesor'
  if (l.caliente_motivo === 'datos_nuevos') return '🆕 Datos nuevos: escribió y nadie le respondió'
  return FORMA_PAGO_LABELS[l.forma_pago] || 'BCRA apto'
}

function sonar() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    ;[0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(0.2, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2)
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2)
    })
  } catch { /* sin audio */ }
}

export default function AlertaCalientes() {
  const { profile, isAdmin } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [leads, setLeads] = useState([])
  const [permiso, setPermiso] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'denied'))
  const vistos = useRef(null)

  useEffect(() => {
    if (!profile?.id) return
    let activo = true
    const desde = () => new Date(Date.now() - HORAS * 36e5).toISOString()
    async function cargar() {
      let q = supabase.from('leads')
        .select('id, nombre, telefono, notas, modelo_interes, forma_pago, prioridad, bcra_resultado, estado_dni, caliente_at, caliente_motivo, estado, origen, created_at, vendedor:profiles!vendedor_asignado(full_name)')
        // Listos para comprar + todo lead nuevo que nadie contactó todavía.
        .or(`caliente_at.gte.${desde()},and(estado.eq.nuevo,created_at.gte.${desde()},ultimo_contacto_at.is.null)`)
        .in('estado', ['nuevo', 'contactado'])
        .is('caliente_atendido_at', null)
        .is('duplicado_de', null)
        .order('created_at', { ascending: false })
        .limit(200)
      if (!isAdmin) q = q.eq('vendedor_asignado', profile.id)
      const { data } = await q
      if (!activo || !data) return
      const nuevos = vistos.current ? data.filter((l) => !vistos.current.has(l.id)) : []
      vistos.current = new Set(data.map((l) => l.id))
      setLeads(ordenarCalientes(data.filter((l) => !financiaSinAprobar(l))))
      // En el celular el aviso va como número rojo sobre la pestaña "Hoy" (lo dibuja Layout).
      window.dispatchEvent(new CustomEvent('calientes-pendientes', { detail: data.length }))
      if (nuevos.length) {
        sonar()
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const l = nuevos[0]
          const titulo = '🔥 Lead caliente'
          const opciones = { body: `${nombreVisible(l)} — ${motivo(l)}. Escribile ya.`, tag: l.id, icon: '/icons/icon-192.png', data: { url: '/hoy' } }
          // En la app instalada (Android) las notificaciones tienen que salir por el service worker.
          navigator.serviceWorker?.getRegistration().then((reg) => {
            if (reg) return reg.showNotification(titulo, opciones)
            const n = new Notification(titulo, opciones)
            n.onclick = () => { window.focus(); navigate('/hoy') }
          }).catch(() => {})
        }
      }
    }
    cargar()
    const canal = supabase.channel(`alerta-calientes-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => cargar())
      .subscribe()
    const reloj = setInterval(cargar, 120000)
    return () => { activo = false; supabase.removeChannel(canal); clearInterval(reloj) }
  }, [profile?.id, isAdmin])

  // "Listo para comprar" es solo el que de verdad puede comprar (contado, tarjeta, DNI aprobado o pidió asesor);
  // el resto son nuevos a los que todavía nadie les habló.
  const listos = leads.filter((l) => l.prioridad === 'alta' && (l.caliente_at || esListo(l))).length
  const nuevosSinHablar = leads.length - listos
  // En "Para vender hoy" ya está la lista completa: acá solo avisamos y llevamos ahí.
  // Tampoco en las pantallas de configuración (usuarios, web, sorteo, perfil): ahí distrae y no ayuda a vender.
  const sinAviso = ['/hoy', '/usuarios', '/web-config', '/sorteo', '/perfil'].includes(location.pathname)
  if (leads.length === 0 || sinAviso) return null

  return (
    <div className="alerta-calientes compacta">
      <span className="alerta-calientes-titulo">
        <Flame size={16} /> {[
          listos ? `${listos} ${listos === 1 ? 'listo para comprar' : 'listos para comprar'}` : '',
          nuevosSinHablar ? `${nuevosSinHablar} ${nuevosSinHablar === 1 ? 'nuevo' : 'nuevos'} sin hablar` : '',
        ].filter(Boolean).join(' · ')}
      </span>
      {permiso === 'default' && (
        <button className="btn btn-sm btn-ghost alerta-avisos" onClick={() => Notification.requestPermission().then(setPermiso)}>
          <BellRing size={14} /> Activar avisos
        </button>
      )}
      <button className="btn btn-sm btn-primary" onClick={() => navigate('/hoy')}>Atender ahora</button>
    </div>
  )
}
