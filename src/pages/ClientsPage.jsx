import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { Plus, Search, X, Edit, Phone, MessageCircle, Briefcase } from 'lucide-react'

function getWaLink(ph) { if (!ph) return null; const c = ph.replace(/\D/g, ''); return 'https://wa.me/' + (c.startsWith('54') ? c : '54' + c) }

export default function ClientsPage() {
  const { isAdmin, profile } = useAuth()
  const { addToast } = useToast()
  const navigate = useNavigate()
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => { fetchClients() }, [])

  async function fetchClients() {
    try {
      // Clientes = leads con venta cerrada
      let q = supabase.from('leads').select('*, vendedor:profiles!vendedor_asignado(full_name)').eq('estado', 'venta_cerrada').order('updated_at', { ascending: false })
      if (!isAdmin) q = q.eq('vendedor_asignado', profile.id)
      const { data, error } = await q
      if (error) throw error
      // Lo que realmente pagó cada cliente sale de sus ventas, no del presupuesto estimado del lead.
      const ids = (data || []).map((l) => l.id)
      const ventasPorLead = {}
      if (ids.length) {
        const { data: ventas } = await supabase.from('ventas')
          .select('lead_id, precio_venta, modelo, fecha_venta, moto:inventario_motos!moto_id(marca, modelo)')
          .in('lead_id', ids).order('fecha_venta', { ascending: false })
        for (const v of ventas || []) (ventasPorLead[v.lead_id] ??= []).push(v)
      }
      setLeads((data || []).map((l) => {
        const vs = ventasPorLead[l.id] || []
        const ultima = vs[0]
        return {
          ...l,
          montoCompra: vs.length ? vs.reduce((t, v) => t + (Number(v.precio_venta) || 0), 0) : null,
          modeloCompra: ultima ? (ultima.moto ? `${ultima.moto.marca} ${ultima.moto.modelo}` : ultima.modelo) : null,
        }
      }))
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  const filtered = useMemo(() => leads.filter(l => {
    if (search && !l.nombre?.toLowerCase().includes(search.toLowerCase()) && !l.telefono?.includes(search) && !l.email?.toLowerCase().includes(search.toLowerCase())) return false
    return true
  }), [leads, search])

  const stats = useMemo(() => ({
    total: leads.length,
    revenue: leads.reduce((s, l) => s + (Number(l.montoCompra) || 0), 0),
    conEmail: leads.filter(l => l.email).length,
    conTelefono: leads.filter(l => l.telefono).length
  }), [leads])

  if (loading) return <div className="spinner-overlay"><div className="spinner" /></div>

  return (
    <div>
      <div className="stats-row">
        <div className="stat-card">
          <div className="stat-card-header"><div className="stat-card-icon green"><Briefcase size={20} /></div></div>
          <div className="stat-card-value">{stats.total}</div>
          <div className="stat-card-label">Clientes</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header"><div className="stat-card-icon blue"><Briefcase size={20} /></div></div>
          <div className="stat-card-value">${Number(stats.revenue).toLocaleString('es-AR')}</div>
          <div className="stat-card-label">Facturado</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header"><div className="stat-card-icon purple"><Phone size={20} /></div></div>
          <div className="stat-card-value">{stats.conTelefono}</div>
          <div className="stat-card-label">Con teléfono</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-header"><div className="stat-card-icon red"><Briefcase size={20} /></div></div>
          <div className="stat-card-value">{stats.conEmail}</div>
          <div className="stat-card-label">Con email</div>
        </div>
      </div>

      <div className="filters-bar">
        <div className="search-input-wrap">
          <Search size={16} />
          <input placeholder="Buscar cliente, teléfono o email..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <span className="results-count">{filtered.length} clientes</span>
      </div>

      <div className="card">
        <div className="card-body-flush">
          <table className="data-table tabla-tarjetas">
            <thead>
              <tr><th>Nombre</th><th>Teléfono</th><th>Email</th><th>Moto comprada</th><th>Monto</th>{isAdmin && <th>Vendedor</th>}<th>Acciones</th></tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={isAdmin ? 7 : 6}><div className="empty-state"><p>Todavía no hay clientes. Cuando cierres una venta, el cliente aparece acá.</p></div></td></tr>
              ) : filtered.map(l => (
                <tr key={l.id} className="clickable" onClick={() => navigate(`/leads/${l.id}`)}>
                  <td className="table-cell-primary tarjeta-titulo">{l.nombre}</td>
                  <td data-label="Teléfono">{l.telefono || '-'}</td>
                  <td data-label="Email">{l.email || '-'}</td>
                  <td data-label="Moto">{l.modeloCompra || l.modelo_interes || '-'}</td>
                  <td className="table-cell-primary" data-label="Monto">{l.montoCompra ? '$' + Number(l.montoCompra).toLocaleString('es-AR') : '-'}</td>
                  {isAdmin && <td className="table-cell-secondary" data-label="Vendedor">{l.vendedor?.full_name || '-'}</td>}
                  <td className="tarjeta-acciones">
                    <div className="table-actions" onClick={e => e.stopPropagation()}>
                      {l.telefono && getWaLink(l.telefono) && <a href={getWaLink(l.telefono)} target="_blank" rel="noopener" className="btn-icon whatsapp" title="WhatsApp"><MessageCircle size={16} /></a>}
                      {l.telefono && <a href={`tel:${l.telefono}`} className="btn-icon phone" title="Llamar"><Phone size={16} /></a>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
