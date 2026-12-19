import { useState, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, traerTodos } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { Plus, Search, X, LayoutGrid, List, Download, Phone, MessageCircle, Trash2, Edit, CheckSquare, SlidersHorizontal } from 'lucide-react'
import { ESTADO_DNI_LABELS, BCRA_LABELS, PRIORIDAD_LABELS, FORMA_PAGO_LABELS, detalleBcra, nivelPuntaje } from '../lib/verificacion'
import { yaContactado, nombreVisible } from '../lib/calientes'
import { useRefrescoAuto } from '../hooks/useRefrescoAuto'
import { aInputLocal, citaParaGuardar } from '../lib/fechas'
import { colaDeHoy } from '../lib/hoy'
import { ColaHoy } from './HoyPage'
import RegistrarVenta from '../components/RegistrarVenta'

const STATUS_LABELS = { nuevo: 'Nuevo', contactado: 'Contactado', en_negociacion: 'En negociación', venta_cerrada: 'Venta cerrada', perdido: 'Perdido' }
const ORIGEN_LABELS = { whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram', presencial: 'Presencial', referido: 'Referido', otro: 'Otro' }
const STATUS_ORDER = ['nuevo', 'contactado', 'en_negociacion', 'venta_cerrada', 'perdido']
const EMPTY_LEAD = { nombre: '', telefono: '', email: '', modelo_interes: '', origen: 'presencial', estado: 'nuevo', vendedor_asignado: '', presupuesto_estimado: '', fecha_agenda: '', notas: '' }

function getWaLink(ph) { if (!ph) return null; const c = ph.replace(/\D/g, ''); return 'https://wa.me/' + (c.startsWith('54') ? c : '54' + c) }
// Etiquetas que van al lado del nombre: prioridad, forma de pago, resultado del Banco Central y estado del DNI.
function EtiquetasLead({ l }) {
  return (
    <>
      {l.puntaje_compra != null && <span className={`badge badge-puntaje badge-puntaje-${nivelPuntaje(l.puntaje_compra)} badge-dni-mini`} title={`Probabilidad de compra: ${l.puntaje_compra}/100${l.puntaje_motivo ? ` — ${l.puntaje_motivo}` : ''}`}>{l.puntaje_compra}</span>}
      {l.duplicado_de && <span className="badge badge-duplicado badge-dni-mini" title="Hay otro lead con el mismo teléfono">Duplicado</span>}
      {l.prioridad && l.prioridad !== 'media' && <span className={`badge badge-prioridad-${l.prioridad} badge-dni-mini`} title={l.clasificacion_motivo || undefined}>Prioridad {PRIORIDAD_LABELS[l.prioridad]?.toLowerCase()}</span>}
      {l.forma_pago && l.forma_pago !== 'cuotas' && <span className={`badge badge-pago-${l.forma_pago} badge-dni-mini`}>{FORMA_PAGO_LABELS[l.forma_pago] || l.forma_pago}</span>}
      {l.bcra_resultado && <span className={`badge badge-bcra-${l.bcra_resultado} badge-dni-mini`} title={detalleBcra(l)}>{BCRA_LABELS[l.bcra_resultado]}</span>}
      {l.estado_dni && <span className={`badge badge-dni-${l.estado_dni} badge-dni-mini`}>DNI {ESTADO_DNI_LABELS[l.estado_dni]?.toLowerCase()}</span>}
    </>
  )
}

function fmt$(v) { return v ? '$' + Number(v).toLocaleString('es-AR') : '-' }

export default function LeadsPage() {
  const navigate = useNavigate()
  const { profile, isAdmin, user } = useAuth()
  const { addToast } = useToast()
  const [leads, setLeads] = useState([])
  const [vendedores, setVendedores] = useState([])
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewMode] = useState('table')
  const [params, setParams] = useSearchParams()
  // Una sola sección de leads con dos vistas: "Para hoy" (a quién hablarle ahora) y "Todos los leads" (la base completa).
  // Las dos usan la misma lista: lo que se cambia en una se ve en la otra al instante.
  const vista = params.get('vista') || (params.get('q') ? 'todos' : 'hoy')
  function cambiarVista(v) { setParams((p) => { const n = new URLSearchParams(p); n.set('vista', v); return n }, { replace: true }) }
  const [venta, setVenta] = useState(null)
  const [search, setSearch] = useState(() => params.get('q') || '')
  // La búsqueda de la barra de arriba llega como ?q=
  useEffect(() => { const q = params.get('q'); if (q != null) setSearch(q) }, [params])
  const [filterEstado, setFilterEstado] = useState('')
  const [filterOrigen, setFilterOrigen] = useState('')
  const [filterVendedor, setFilterVendedor] = useState('')
  const [filterDni, setFilterDni] = useState('')
  const [filterPrioridad, setFilterPrioridad] = useState('')
  const [filterBcra, setFilterBcra] = useState('')
  const [orden, setOrden] = useState('actividad')
  const [verDuplicados, setVerDuplicados] = useState(false)
  // Filtros secundarios agrupados en un solo botón: cuántos están puestos y cómo sacarlos todos.
  const filtrosActivos = [filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra].filter(Boolean).length + (verDuplicados ? 1 : 0)
  // El panel de filtros se cierra al hacer clic afuera o con Escape, como un menú de escritorio.
  useEffect(() => {
    const cerrar = (e) => {
      const d = document.querySelector('details.filtros-mas[open]')
      if (d && (e.key === 'Escape' || (e.type === 'mousedown' && !d.contains(e.target)))) d.open = false
    }
    document.addEventListener('mousedown', cerrar)
    document.addEventListener('keydown', cerrar)
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', cerrar) }
  }, [])
  function limpiarFiltros() {
    setFilterEstado(''); setFilterOrigen(''); setFilterVendedor(''); setFilterDni(''); setFilterPrioridad(''); setFilterBcra(''); setVerDuplicados(false)
  }
  const [filtroContacto, setFiltroContacto] = useState(() => params.get('contacto') || '')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLead, setEditingLead] = useState(null)
  const [formData, setFormData] = useState(EMPTY_LEAD)
  const [saving, setSaving] = useState(false)
  // Bulk selection (admin only)
  const [selected, setSelected] = useState([])
  const [bulkAction, setBulkAction] = useState('')

  useEffect(() => {
    fetchLeads()
    if (isAdmin) supabase.from('profiles').select('id, full_name').order('full_name').then(({ data }) => setVendedores(data || []))
    const h = () => openModal()
    window.addEventListener('open-new-lead', h)

    const channel = supabase
      .channel('leads-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => {
        fetchLeads()
      })
      .subscribe()

    return () => {
      window.removeEventListener('open-new-lead', h)
      supabase.removeChannel(channel)
    }
  }, [])

  useRefrescoAuto(() => fetchLeads(), 120000)

  async function fetchLeads() {
    try {
      const { data, error } = await traerTodos(() => {
        let q = supabase.from('leads').select('*, vendedor:profiles!vendedor_asignado(id, full_name)').order('created_at', { ascending: false }).order('id')
        if (!isAdmin) q = q.eq('vendedor_asignado', profile.id)
        return q
      })
      if (error) throw error
      // Arriba lo último que pasó: un lead viejo que vuelve a escribirle al bot sube, no queda enterrado por su fecha de alta.
      const actividad = (l) => Math.max(Date.parse(l.created_at) || 0, Date.parse(l.bot_ultimo_evento_at) || 0)
      setLeads((data || []).sort((a, b) => actividad(b) - actividad(a)))
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  const filtered = useMemo(() => leads.filter(l => {
    if (!verDuplicados && l.duplicado_de) return false
    if (search && !l.nombre?.toLowerCase().includes(search.toLowerCase()) && !l.telefono?.includes(search) && !l.modelo_interes?.toLowerCase().includes(search.toLowerCase())) return false
    if (filterEstado && l.estado !== filterEstado) return false
    if (filterOrigen && l.origen !== filterOrigen) return false
    if (filterVendedor && l.vendedor_asignado !== filterVendedor) return false
    if (filterDni === 'sin_dni' && l.estado_dni) return false
    if (filterDni && filterDni !== 'sin_dni' && l.estado_dni !== filterDni) return false
    if (filterPrioridad && (l.prioridad || 'media') !== filterPrioridad) return false
    if (filterBcra && l.bcra_resultado !== filterBcra) return false
    if (filtroContacto === 'sin_hablar' && yaContactado(l)) return false
    if (filtroContacto === 'hablados' && !yaContactado(l)) return false
    return true
  }).sort((a, b) => orden === 'puntaje' ? (b.puntaje_compra ?? -1) - (a.puntaje_compra ?? -1) : 0),
  [leads, search, filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra, orden, verDuplicados, filtroContacto])

  // Para los contadores de "Sin hablar" / "Ya hablados": abiertos y sin duplicados.
  const abiertos = useMemo(() => leads.filter(l => !l.duplicado_de && ['nuevo', 'contactado', 'en_negociacion'].includes(l.estado)), [leads])
  const cuentaSinHablar = abiertos.filter(l => !yaContactado(l)).length
  const cuentaHablados = abiertos.filter(l => yaContactado(l)).length
  const paraHoy = useMemo(() => colaDeHoy(leads).total, [leads])
  const totalLeads = useMemo(() => leads.filter(l => !l.duplicado_de).length, [leads])

  // Abrir el WhatsApp de un lead cuenta como que le escribió: así todos ven a quién ya se le habló.
  async function marcarHablado(l) {
    if (yaContactado(l) && l.ultimo_contacto_at && Date.now() - Date.parse(l.ultimo_contacto_at) < 10 * 60e3) return
    const cambios = { ultimo_contacto_at: new Date().toISOString(), contacto_intentos: (l.contacto_intentos || 0) + 1, ...(l.estado === 'nuevo' ? { estado: 'contactado' } : {}) }
    setLeads(prev => prev.map(x => x.id === l.id ? { ...x, ...cambios } : x))
    const { error } = await supabase.from('leads').update(cambios).eq('id', l.id)
    if (error) addToast('No se pudo marcar como hablado', 'error')
  }

  // Cambiar el estado desde la lista, sin abrir la ficha. "Venta cerrada" abre el registro de la venta.
  async function cambiarEstado(l, estado) {
    if (estado === l.estado) return
    if (estado === 'venta_cerrada') { setVenta(l); return }
    const previo = l.estado
    setLeads(prev => prev.map(x => x.id === l.id ? { ...x, estado } : x))
    const { error } = await supabase.from('leads').update({ estado }).eq('id', l.id)
    if (error) { setLeads(prev => prev.map(x => x.id === l.id ? { ...x, estado: previo } : x)); addToast('No se pudo cambiar el estado', 'error'); return }
    addToast(`${nombreVisible(l)}: ${STATUS_LABELS[estado].toLowerCase()}`, 'success')
  }

  function openModal(lead) {
    if (lead) {
      // Empleados no pueden editar si no es su lead
      if (!isAdmin && lead.vendedor_asignado !== profile.id) {
        addToast('No tenés permiso para editar este lead', 'error')
        return
      }
      setEditingLead(lead)
      setFormData({
        nombre: lead.nombre || '', telefono: lead.telefono || '', email: lead.email || '',
        modelo_interes: lead.modelo_interes || '', origen: lead.origen || 'presencial',
        estado: lead.estado || 'nuevo', vendedor_asignado: lead.vendedor_asignado || '',
        presupuesto_estimado: lead.presupuesto_estimado || '',
        fecha_agenda: aInputLocal(lead.fecha_agenda), notas: lead.notas || ''
      })
    } else {
      setEditingLead(null)
      setFormData({ ...EMPTY_LEAD, vendedor_asignado: isAdmin ? '' : profile?.id || '' })
    }
    setIsModalOpen(true)
  }

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...formData, vendedor_asignado: formData.vendedor_asignado || null, presupuesto_estimado: formData.presupuesto_estimado ? Number(formData.presupuesto_estimado) : null, fecha_agenda: citaParaGuardar(formData.fecha_agenda, editingLead?.fecha_agenda) }

      // Empleado no puede modificar teléfono si está editando
      if (!isAdmin && editingLead && editingLead.telefono) {
        payload.telefono = editingLead.telefono
      }

      if (editingLead) {
        // Historial de cambios
        const changes = []
        const labels = { nombre: 'Nombre', telefono: 'Teléfono', email: 'Email', modelo_interes: 'Modelo', origen: 'Origen', estado: 'Estado', presupuesto_estimado: 'Presupuesto', fecha_agenda: 'Cita', notas: 'Notas' }
        for (const k of Object.keys(labels)) {
          if (String(editingLead[k] || '') !== String(payload[k] || ''))
            changes.push({ lead_id: editingLead.id, usuario_id: user.id, campo: labels[k], valor_anterior: String(editingLead[k] || '') || null, valor_nuevo: String(payload[k] || '') || null })
        }

        const { error } = await supabase.from('leads').update(payload).eq('id', editingLead.id)
        if (error) throw error
        if (changes.length > 0) await supabase.from('historial_cambios').insert(changes)
        addToast('Lead actualizado', 'success')
      } else {
        const { error } = await supabase.from('leads').insert([payload])
        if (error) throw error
        addToast('Lead creado', 'success')
      }
      setIsModalOpen(false)
      setSelected([])
      fetchLeads()
    } catch (e) { addToast('Error al guardar', 'error'); console.error(e) }
    finally { setSaving(false) }
  }

  // Admin: Eliminar lead
  async function handleDelete(leadId) {
    if (!isAdmin) return
    if (!window.confirm('¿Estás seguro de eliminar este lead? Esta acción no se puede deshacer.')) return
    try {
      const { error } = await supabase.from('leads').delete().eq('id', leadId)
      if (error) throw error
      addToast('Lead eliminado', 'success')
      fetchLeads()
    } catch (e) { addToast('Error al eliminar', 'error') }
  }

  // Admin: Bulk actions
  async function handleBulkAction() {
    if (!isAdmin || selected.length === 0 || !bulkAction) return
    try {
      if (bulkAction === 'delete') {
        if (!window.confirm(`¿Eliminar ${selected.length} leads?`)) return
        const { error } = await supabase.from('leads').delete().in('id', selected)
        if (error) throw error
        addToast(`${selected.length} leads eliminados`, 'success')
      } else if (bulkAction.startsWith('estado:')) {
        const newEstado = bulkAction.replace('estado:', '')
        const { error } = await supabase.from('leads').update({ estado: newEstado }).in('id', selected)
        if (error) throw error
        addToast(`${selected.length} leads actualizados a ${STATUS_LABELS[newEstado]}`, 'success')
      } else if (bulkAction.startsWith('asignar:')) {
        const vendedorId = bulkAction.replace('asignar:', '')
        const { error } = await supabase.from('leads').update({ vendedor_asignado: vendedorId || null }).in('id', selected)
        if (error) throw error
        const vName = vendedores.find(v => v.id === vendedorId)?.full_name || 'Sin asignar'
        addToast(`${selected.length} leads asignados a ${vName}`, 'success')
      }
      setSelected([])
      setBulkAction('')
      fetchLeads()
    } catch (e) { addToast('Error en acción masiva', 'error') }
  }

  function toggleSelect(id) {
    setSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])
  }

  function toggleSelectAll() {
    if (selected.length === filtered.length) setSelected([])
    else setSelected(filtered.map(l => l.id))
  }

  function exportCSV() {
    if (!isAdmin) return // solo administradores pueden descargar la base de leads
    const rows = [['Nombre', 'Teléfono', 'Email', 'Modelo', 'Origen', 'Estado', 'Presupuesto', 'Vendedor', 'Cita', 'Creado']]
    filtered.forEach(l => rows.push([l.nombre, l.telefono || '', l.email || '', l.modelo_interes || '', ORIGEN_LABELS[l.origen] || l.origen, STATUS_LABELS[l.estado], l.presupuesto_estimado || '', l.vendedor?.full_name || '', l.fecha_agenda || '', new Date(l.created_at).toLocaleDateString('es-AR')]))
    const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `leads_${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    addToast('CSV exportado', 'success')
  }

  if (loading) return <div className="spinner-overlay"><div className="spinner" /></div>

  return (
    <div className="leads-pagina">
      {venta && <RegistrarVenta lead={venta} onClose={() => setVenta(null)} onGuardada={() => { setLeads(prev => prev.map(x => x.id === venta.id ? { ...x, estado: 'venta_cerrada' } : x)); setVenta(null) }} />}
      <div className="leads-vistas" role="tablist" aria-label="Vista de leads">
        <button type="button" role="tab" aria-selected={vista === 'hoy'} className={`leads-vista ${vista === 'hoy' ? 'activa' : ''}`} onClick={() => cambiarVista('hoy')}>
          Para hoy <span className="leads-vista-n">{paraHoy}</span>
        </button>
        <button type="button" role="tab" aria-selected={vista === 'todos'} className={`leads-vista ${vista === 'todos' ? 'activa' : ''}`} onClick={() => cambiarVista('todos')}>
          Todos los leads <span className="leads-vista-n">{totalLeads}</span>
        </button>
      </div>

      {vista === 'hoy' && <ColaHoy leads={leads} setLeads={setLeads} />}

      {vista === 'todos' && <>
      <div className="contacto-chips" role="group" aria-label="A quién ya se le habló">
        {[['', 'Todos'], ['sin_hablar', `Sin hablar (${cuentaSinHablar})`], ['hablados', `Ya hablados (${cuentaHablados})`]].map(([v, t]) => (
          <button key={v || 'todos'} type="button" className={`contacto-chip ${v} ${filtroContacto === v ? 'activo' : ''}`} aria-pressed={filtroContacto === v} onClick={() => setFiltroContacto(v)}>{t}</button>
        ))}
      </div>

      {/* Filters */}
      <div className="filters-bar">
        <div className="search-input-wrap">
          <Search size={16} />
          <input placeholder="Buscar nombre, teléfono o modelo..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <details className="filtros-mas">
          <summary className="btn btn-secondary btn-sm"><SlidersHorizontal size={14} /> Filtros{filtrosActivos > 0 && <span className="filtros-mas-cuenta">{filtrosActivos}</span>}</summary>
          <div className="filtros-mas-panel">
            <select className="filter-select" value={filterEstado} onChange={e => setFilterEstado(e.target.value)}>
              <option value="">Todos los estados</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="filter-select" value={filterOrigen} onChange={e => setFilterOrigen(e.target.value)}>
              <option value="">Todo origen</option>
              {Object.entries(ORIGEN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="filter-select" value={filterDni} onChange={e => setFilterDni(e.target.value)}>
              <option value="">Todo DNI</option>
              {Object.entries(ESTADO_DNI_LABELS).map(([k, v]) => <option key={k} value={k}>DNI {v.toLowerCase()}</option>)}
              <option value="sin_dni">Sin DNI</option>
            </select>
            <select className="filter-select" value={filterPrioridad} onChange={e => setFilterPrioridad(e.target.value)}>
              <option value="">Toda prioridad</option>
              {Object.entries(PRIORIDAD_LABELS).map(([k, v]) => <option key={k} value={k}>Prioridad {v.toLowerCase()}</option>)}
            </select>
            <select className="filter-select" value={filterBcra} onChange={e => setFilterBcra(e.target.value)}>
              <option value="">Todo BCRA</option>
              {Object.entries(BCRA_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {isAdmin && (
              <select className="filter-select" value={filterVendedor} onChange={e => setFilterVendedor(e.target.value)}>
                <option value="">Todos los vendedores</option>
                {vendedores.map(v => <option key={v.id} value={v.id}>{v.full_name}</option>)}
              </select>
            )}
            <label className="filter-check"><input type="checkbox" checked={verDuplicados} onChange={e => setVerDuplicados(e.target.checked)} /> Ver duplicados</label>
            {filtrosActivos > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={limpiarFiltros}>Sacar filtros</button>}
          </div>
        </details>
        <select className="filter-select" value={orden} onChange={e => setOrden(e.target.value)} title="Orden de la lista">
          <option value="actividad">Más recientes primero</option>
          <option value="puntaje">Más probables de comprar primero</option>
        </select>
        <div className="view-toggle">
          <button className={`view-toggle-btn ${viewMode === 'table' ? 'active' : ''}`} onClick={() => setViewMode('table')}><List size={14} /> Tabla</button>
          <button className={`view-toggle-btn ${viewMode === 'kanban' ? 'active' : ''}`} onClick={() => setViewMode('kanban')}><LayoutGrid size={14} /> Kanban</button>
        </div>
        {isAdmin && <button className="btn btn-secondary btn-sm" onClick={exportCSV}><Download size={14} /> CSV</button>}
        <span className="results-count">{filtered.length} leads</span>
      </div>

      {/* Bulk Actions Bar (admin only) */}
      {isAdmin && selected.length > 0 && (
        <div className="bulk-bar">
          <span className="bulk-count">{selected.length} seleccionados</span>
          <select className="filter-select" value={bulkAction} onChange={e => setBulkAction(e.target.value)}>
            <option value="">Acción masiva...</option>
            <optgroup label="Cambiar Estado">
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={`estado:${k}`}>{v}</option>)}
            </optgroup>
            <optgroup label="Asignar a Vendedor">
              {vendedores.map(v => <option key={v.id} value={`asignar:${v.id}`}>{v.full_name}</option>)}
              <option value="asignar:">Sin asignar</option>
            </optgroup>
            <optgroup label="Peligro">
              <option value="delete">🗑️ Eliminar seleccionados</option>
            </optgroup>
          </select>
          <button className="btn btn-primary btn-sm" onClick={handleBulkAction} disabled={!bulkAction}>Aplicar</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected([])}>Cancelar</button>
        </div>
      )}

      {/* TABLE VIEW */}
      {viewMode === 'table' && (
        <div className="card">
          <div className="card-body-flush">
            <table className="data-table leads-tabla">
              <thead>
                <tr>
                  {isAdmin && <th style={{ width: 36 }}><input type="checkbox" checked={selected.length === filtered.length && filtered.length > 0} onChange={toggleSelectAll} /></th>}
                  <th>Nombre</th><th>Contacto</th><th>Teléfono</th><th>Modelo</th><th>Origen</th><th>Estado</th><th>Presupuesto</th>
                  {isAdmin && <th>Vendedor</th>}<th>Cita</th><th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 12 : 9}><div className="empty-state"><p>No hay leads con estos filtros. Probá con otra búsqueda o sacá algún filtro.</p></div></td></tr>
                ) : filtered.map(l => (
                  <tr key={l.id} className={`clickable ${selected.includes(l.id) ? 'selected' : ''}`}>
                    {isAdmin && <td data-m="check" onClick={e => e.stopPropagation()}><input type="checkbox" checked={selected.includes(l.id)} onChange={() => toggleSelect(l.id)} /></td>}
                    <td data-m="nombre" className="table-cell-primary" onClick={() => navigate(`/leads/${l.id}`)}>
                      <span className="lead-nombre">{nombreVisible(l)}</span>
                      <span className="lead-etiquetas"><EtiquetasLead l={l} /></span>
                    </td>
                    <td data-m="contacto" onClick={() => navigate(`/leads/${l.id}`)}><EstadoContacto l={l} /></td>
                    <td data-m="tel" onClick={() => navigate(`/leads/${l.id}`)}>{l.telefono || '-'}</td>
                    <td data-m="modelo" onClick={() => navigate(`/leads/${l.id}`)}>{l.modelo_interes || '-'}</td>
                    <td data-m="origen" onClick={() => navigate(`/leads/${l.id}`)}>{ORIGEN_LABELS[l.origen] || l.origen}</td>
                    <td data-m="estado" onClick={e => e.stopPropagation()}>
                      <select className={`estado-rapido badge-${l.estado}`} value={l.estado} onChange={e => cambiarEstado(l, e.target.value)} aria-label={`Estado de ${nombreVisible(l)}`}>
                        {STATUS_ORDER.map(k => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
                      </select>
                    </td>
                    <td data-m="presu" onClick={() => navigate(`/leads/${l.id}`)}>{fmt$(l.presupuesto_estimado)}</td>
                    {isAdmin && <td data-m="vend" className="table-cell-secondary" onClick={() => navigate(`/leads/${l.id}`)}>{l.vendedor?.full_name || '-'}</td>}
                    <td data-m="cita" className="table-cell-secondary" onClick={() => navigate(`/leads/${l.id}`)}>{l.fecha_agenda ? new Date(l.fecha_agenda).toLocaleDateString('es-AR') : '-'}</td>
                    <td data-m="acc">
                      <div className="table-actions" onClick={e => e.stopPropagation()}>
                        {l.telefono && getWaLink(l.telefono) && <a href={getWaLink(l.telefono)} target="_blank" rel="noopener" className="btn-icon whatsapp" title="WhatsApp (queda marcado como hablado)" onClick={() => marcarHablado(l)}><MessageCircle size={16} /></a>}
                        {l.telefono && <a href={`tel:${l.telefono}`} className="btn-icon phone" title="Llamar"><Phone size={16} /></a>}
                        <button className="btn-icon" title="Editar" onClick={() => openModal(l)}><Edit size={16} /></button>
                        {isAdmin && <button className="btn-icon danger" title="Eliminar" onClick={() => handleDelete(l.id)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' && (
        <div className="kanban-board">
          {STATUS_ORDER.map(status => {
            const items = filtered.filter(l => l.estado === status)
            return (
              <div key={status} className="kanban-column" data-status={status}>
                <div className="kanban-column-header">
                  <span className="kanban-column-title">{STATUS_LABELS[status]}</span>
                  <span className="kanban-column-count">{items.length}</span>
                </div>
                <div className="kanban-cards">
                  {items.map(l => (
                    <div key={l.id} className="kanban-card" onClick={() => navigate(`/leads/${l.id}`)}>
                      <div className="kanban-card-name">{nombreVisible(l)}</div>
                      <EstadoContacto l={l} />
                      <EtiquetasLead l={l} />
                      {l.modelo_interes && <div className="kanban-card-model">{l.modelo_interes}</div>}
                      {l.telefono && <div className="kanban-card-meta"><Phone size={11} /> {l.telefono}</div>}
                      {l.fecha_agenda && <div className="kanban-card-meta">📅 {new Date(l.fecha_agenda).toLocaleDateString('es-AR')}</div>}
                      <div className="kanban-card-footer">
                        <span className="kanban-card-budget">{fmt$(l.presupuesto_estimado)}</span>
                        {isAdmin && <span className="kanban-card-vendor">{l.vendedor?.full_name || ''}</span>}
                      </div>
                    </div>
                  ))}
                  {items.length === 0 && <div className="empty-state"><p>Vacío</p></div>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      </>}

      {/* MODAL */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingLead ? 'Editar Lead' : 'Nuevo Lead'}</h3>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Nombre *</label>
                    <input className="form-input" value={formData.nombre} onChange={e => setFormData({ ...formData, nombre: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Teléfono {!isAdmin && editingLead && editingLead.telefono ? '🔒' : ''}</label>
                    <input
                      className="form-input"
                      value={formData.telefono}
                      onChange={e => setFormData({ ...formData, telefono: e.target.value })}
                      disabled={!isAdmin && editingLead && !!editingLead.telefono}
                    />
                    {!isAdmin && editingLead && editingLead.telefono && <div className="form-hint">Solo el admin puede modificar el teléfono</div>}
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Email</label>
                    <input className="form-input" type="email" value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Modelo de Interés</label>
                    <input className="form-input" value={formData.modelo_interes} onChange={e => setFormData({ ...formData, modelo_interes: e.target.value })} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Origen</label>
                    <select className="form-input" value={formData.origen} onChange={e => setFormData({ ...formData, origen: e.target.value })}>
                      {Object.entries(ORIGEN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Estado</label>
                    <select className="form-input" value={formData.estado} onChange={e => setFormData({ ...formData, estado: e.target.value })}>
                      {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Presupuesto</label>
                    <input className="form-input" type="number" value={formData.presupuesto_estimado} onChange={e => setFormData({ ...formData, presupuesto_estimado: e.target.value })} />
                  </div>
                  {isAdmin && (
                    <div className="form-group">
                      <label className="form-label">Vendedor</label>
                      <select className="form-input" value={formData.vendedor_asignado} onChange={e => setFormData({ ...formData, vendedor_asignado: e.target.value })}>
                        <option value="">Sin asignar</option>
                        {vendedores.map(v => <option key={v.id} value={v.id}>{v.full_name}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Fecha y Hora de Cita</label>
                  <input className="form-input" type="datetime-local" value={formData.fecha_agenda} onChange={e => setFormData({ ...formData, fecha_agenda: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notas</label>
                  <textarea className="form-input" rows="3" value={formData.notas} onChange={e => setFormData({ ...formData, notas: e.target.value })}></textarea>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Guardando...' : 'Guardar Lead'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

// Hace cuánto: "hace 5 min", "hace 3 h", "hace 2 días".
function hace(fecha) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(fecha)) / 60000))
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`
}

// Se ve de un vistazo si alguien ya le habló y cuándo, o hace cuánto espera.
function EstadoContacto({ l }) {
  if (yaContactado(l)) {
    const cuando = l.ultimo_contacto_at || l.caliente_atendido_at
    return <span className="contacto-estado hablado" title="Alguien del equipo ya le habló">✓ Hablado{cuando ? ` ${hace(cuando)}` : ''}</span>
  }
  return <span className="contacto-estado sin-hablar" title="Nadie le habló todavía">Sin hablar · espera {hace(l.created_at).replace('hace ', '')}</span>
}
