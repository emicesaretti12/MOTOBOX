import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { leadsParaRecuperar, linkRecupero } from '../lib/recupero'
import { nivelPuntaje } from '../lib/verificacion'
import { MessageCircle, Check, RotateCcw, ChevronDown } from 'lucide-react'
import { LEAD_ORIGEN_LABELS } from '../lib/constants'

const DE_A = 15
// Cerrado muestra solo los primeros: así la tabla de leads queda a la vista sin tener que bajar.
const RESUMEN = 3

function ahoraAR() {
  return new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false })
}

// Leads fríos o perdidos con chances de compra, ordenados por probabilidad. El vendedor toca WhatsApp
// (se abre el chat con el mensaje escrito), lo manda desde su celular y marca "Listo".
export default function ParaRecuperar({ leads, isAdmin }) {
  const navigate = useNavigate()
  const [hechos, setHechos] = useState(() => new Set())
  const [mostrar, setMostrar] = useState(DE_A)
  const [abierto, setAbierto] = useState(() => { try { return localStorage.getItem('k-recuperar') === '1' } catch { return false } })
  function alternar() { setAbierto((v) => { try { localStorage.setItem('k-recuperar', v ? '0' : '1') } catch { /* sin almacenamiento */ } return !v }) }
  const lista = useMemo(() => leadsParaRecuperar(leads), [leads])
  const pendientes = lista.filter(l => !hechos.has(l.id))
  if (pendientes.length === 0) return null

  async function marcar(l) {
    const nota = `[${ahoraAR()}] Recuperación manual: se le escribió por WhatsApp`
    const { error } = await supabase.from('leads')
      .update({ notas: [l.notas, nota].filter(Boolean).join('\n'), ...(l.estado === 'perdido' ? { estado: 'contactado' } : {}) })
      .eq('id', l.id)
    if (!error) setHechos(prev => new Set(prev).add(l.id))
  }

  return (
    <div className="card contactar-card recuperar" style={{ marginBottom: 20 }}>
      <div className="card-header">
        <h3><RotateCcw size={16} /> Para recuperar ({pendientes.length})</h3>
        <span className="aviso-detalle">Fríos o perdidos con chances, de mayor a menor probabilidad. Escribile y marcá Listo.</span>
        {pendientes.length > RESUMEN && (
          <button type="button" className="btn btn-ghost btn-sm recuperar-alternar" onClick={alternar} aria-expanded={abierto}>
            {abierto ? 'Mostrar menos' : `Ver los ${pendientes.length}`} <ChevronDown size={14} style={{ transform: abierto ? 'rotate(180deg)' : 'none' }} />
          </button>
        )}
      </div>
      <div className="card-body">
        {pendientes.slice(0, abierto ? mostrar : RESUMEN).map(l => {
          const nivel = nivelPuntaje(l.puntaje_compra)
          const wa = linkRecupero(l)
          return (
            <div key={l.id} className="contactar-fila">
              <button className="contactar-nombre" onClick={() => navigate(`/leads/${l.id}`)}>
                {l.nombre}
                <span className="aviso-detalle">
                  <span className={`badge badge-puntaje-${nivel}`} title={l.puntaje_motivo || ''}>{l.puntaje_compra}</span>
                  {' '}{l.estado === 'perdido' ? 'Perdido · ' : ''}{l.modelo_interes || 'sin modelo'} · {LEAD_ORIGEN_LABELS[l.origen] || l.origen || 'Sin origen'}
                  {isAdmin && ` · ${l.vendedor?.full_name || 'Sin asignar'}`}
                </span>
              </button>
              <div className="recuperar-acciones">
                {wa && (
                  <a className="btn btn-sm btn-whatsapp-contactar" href={wa} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                )}
                <button className="btn btn-sm btn-secondary" onClick={() => marcar(l)} title="Ya le escribí">
                  <Check size={14} /> Listo
                </button>
              </div>
            </div>
          )
        })}
        {abierto && pendientes.length > mostrar && (
          <button className="btn-link" onClick={() => setMostrar(m => m + DE_A)}>Ver {Math.min(DE_A, pendientes.length - mostrar)} más</button>
        )}
      </div>
    </div>
  )
}
