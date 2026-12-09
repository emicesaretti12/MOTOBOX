// Buscador rápido (Ctrl+K / ⌘K): salta a cualquier módulo o abre un lead por nombre, teléfono o moto.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, CornerDownLeft, User } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { modulosPrincipales, herramientas } from '../lib/modulos'
import { nombreVisible } from '../lib/calientes'

const normal = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export default function Paleta({ abierta, onCerrar, extras = {} }) {
  const navigate = useNavigate()
  const { profile, cuenta, isAdmin } = useAuth()
  const [texto, setTexto] = useState('')
  const [leads, setLeads] = useState([])
  const [buscando, setBuscando] = useState(false)
  const [activo, setActivo] = useState(0)
  const input = useRef(null)

  useEffect(() => {
    if (!abierta) return
    setTexto(''); setLeads([]); setActivo(0)
    const t = setTimeout(() => input.current?.focus(), 10)
    return () => clearTimeout(t)
  }, [abierta])

  // Leads que coinciden (con una pausa corta para no consultar por cada tecla).
  useEffect(() => {
    const q = texto.trim()
    if (!abierta || q.length < 2) { setLeads([]); return }
    setBuscando(true)
    const t = setTimeout(async () => {
      const limpio = q.replace(/[%,()]/g, ' ')
      let consulta = supabase.from('leads').select('id, nombre, telefono, modelo_interes, origen, estado')
        .or(`nombre.ilike.%${limpio}%,telefono.ilike.%${limpio.replace(/\D/g, '') || limpio}%,modelo_interes.ilike.%${limpio}%`)
        .is('duplicado_de', null).order('created_at', { ascending: false }).limit(6)
      if (!isAdmin && profile?.id) consulta = consulta.eq('vendedor_asignado', profile.id)
      const { data } = await consulta
      setLeads(data || [])
      setBuscando(false)
    }, 220)
    return () => clearTimeout(t)
  }, [texto, abierta, isAdmin, profile?.id])

  const modulos = useMemo(() => {
    const todos = [...modulosPrincipales(cuenta), ...herramientas({ ...extras, cuenta }), { to: '/perfil', titulo: 'Mi perfil', Icono: User }]
    const q = normal(texto.trim())
    return q ? todos.filter((m) => normal(m.titulo).includes(q) || normal(m.desc).includes(q)) : todos.slice(0, 8)
  }, [texto, extras, cuenta])

  const items = [
    ...modulos.map((m) => ({ clave: `m${m.to}`, tipo: 'Ir a', titulo: m.titulo, sub: m.desc, Icono: m.Icono, ir: m.to })),
    ...leads.map((l) => ({ clave: `l${l.id}`, tipo: 'Lead', titulo: nombreVisible(l), sub: [l.modelo_interes, l.telefono].filter(Boolean).join(' · '), Icono: User, ir: `/leads/${l.id}` })),
  ]
  const elegir = (it) => { if (!it) return; onCerrar(); navigate(it.ir) }

  function tecla(e) {
    if (e.key === 'Escape') { e.preventDefault(); onCerrar() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(items.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (items[activo]) elegir(items[activo])
      else if (texto.trim()) { onCerrar(); navigate(`/leads?q=${encodeURIComponent(texto.trim())}`) }
    }
  }
  useEffect(() => { setActivo(0) }, [texto])

  if (!abierta) return null
  const grupos = [['Ir a', items.filter((i) => i.tipo === 'Ir a')], ['Leads', items.filter((i) => i.tipo === 'Lead')]]
  return (
    <div className="k-paleta-fondo" onMouseDown={onCerrar}>
      <div className="k-paleta" role="dialog" aria-label="Buscador rápido" onMouseDown={(e) => e.stopPropagation()}>
        <div className="k-paleta-entrada">
          <Search size={18} />
          <input ref={input} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={tecla} placeholder="Buscá un lead, un teléfono o un módulo…" aria-label="Buscar" />
          <kbd>Esc</kbd>
        </div>
        <div className="k-paleta-lista">
          {grupos.map(([titulo, lista]) => lista.length > 0 && (
            <div key={titulo}>
              <div className="k-paleta-grupo">{titulo}</div>
              {lista.map((it) => {
                const i = items.indexOf(it)
                return (
                  <button key={it.clave} type="button" className={`k-paleta-item ${i === activo ? 'activo' : ''}`} onMouseEnter={() => setActivo(i)} onClick={() => elegir(it)}>
                    <span className="k-paleta-icono"><it.Icono size={16} /></span>
                    <span className="k-paleta-textos"><b>{it.titulo}</b>{it.sub && <small>{it.sub}</small>}</span>
                    {i === activo && <CornerDownLeft size={14} className="k-paleta-enter" />}
                  </button>
                )
              })}
            </div>
          ))}
          {texto.trim().length >= 2 && !buscando && leads.length === 0 && modulos.length === 0 && (
            <div className="k-paleta-vacio">No encontré nada con "{texto.trim()}". Enter para buscar en Leads.</div>
          )}
          {buscando && <div className="k-paleta-vacio">Buscando leads…</div>}
        </div>
        <div className="k-paleta-pie"><span><kbd>↑</kbd><kbd>↓</kbd> moverse</span><span><kbd>↵</kbd> abrir</span><span><kbd>Ctrl</kbd><kbd>K</kbd> abrir el buscador</span></div>
      </div>
    </div>
  )
}
