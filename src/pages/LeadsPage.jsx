import { useState, useEffect, useMemo, useDeferredValue, useRef, Fragment } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { Plus, Search, X, LayoutGrid, List, Download, Phone, MessageCircle, Trash2, Edit, CheckSquare, SlidersHorizontal, ClipboardCheck, PhoneOff, Check, CalendarPlus, Clock, XCircle, BadgeCheck } from 'lucide-react'
import { ESTADO_DNI_LABELS, BCRA_LABELS, PRIORIDAD_LABELS, FORMA_PAGO_LABELS, detalleBcra, nivelPuntaje } from '../lib/verificacion'
import { yaContactado, nombreVisible } from '../lib/calientes'
import { useListaLeads } from '../lib/listaLeads'
import { claveDia, etiquetaDia } from '../lib/dias'
import { aInputLocal, citaParaGuardar } from '../lib/fechas'
import { proximoPaso, hablarHoyPorPaso, habladoHoy, resultadoContacto, MOTIVOS_PERDIDO } from '../lib/hoy'
import { linkCaliente } from '../lib/calientes'
import RegistrarVenta from '../components/RegistrarVenta'

const STATUS_LABELS = { nuevo: 'Nuevo', contactado: 'Contactado', en_negociacion: 'En negociación', venta_cerrada: 'Venta cerrada', perdido: 'Perdido' }
const ORIGEN_LABELS = { whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram', presencial: 'Presencial', referido: 'Referido', otro: 'Otro' }
const STATUS_ORDER = ['nuevo', 'contactado', 'en_negociacion', 'venta_cerrada', 'perdido']
const EMPTY_LEAD = { nombre: '', telefono: '', email: '', modelo_interes: '', origen: 'presencial', estado: 'nuevo', vendedor_asignado: '', presupuesto_estimado: '', fecha_agenda: '', notas: '' }

const TANDA = 100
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
  const [vendedores, setVendedores] = useState([])
  // Una sola lista en memoria: cambios en vivo fila por fila y al volver de una ficha aparece al instante.
  const { leads: listaLeads, setLeads, cargar: fetchLeads } = useListaLeads({ profileId: profile?.id, isAdmin, vendedores })
  const leads = useMemo(() => listaLeads || [], [listaLeads])
  const loading = listaLeads === null
  // Lo que eligió el vendedor (filtros, orden, botón de arriba) queda recordado mientras use el CRM.
  const recordado = useMemo(() => { try { return JSON.parse(sessionStorage.getItem('k-leads-vista-2') || '{}') } catch { return {} } }, [])
  const [viewMode, setViewMode] = useState(recordado.viewMode || 'table')
  const [params, setParams] = useSearchParams()
  const [venta, setVenta] = useState(null)
  const [search, setSearch] = useState(() => params.get('q') ?? recordado.search ?? '')
  // La tabla filtra con un instante de demora mientras se escribe: el cuadro de búsqueda nunca se traba.
  const busqueda = useDeferredValue(search)
  // La búsqueda de la barra de arriba llega como ?q=
  useEffect(() => { const q = params.get('q'); if (q != null) setSearch(q) }, [params])
  const [filterEstado, setFilterEstado] = useState(recordado.estado || '')
  const [filterOrigen, setFilterOrigen] = useState(recordado.origen || '')
  const [filterVendedor, setFilterVendedor] = useState(recordado.vendedor || '')
  const [filterDni, setFilterDni] = useState(recordado.dni || '')
  const [filterPrioridad, setFilterPrioridad] = useState(recordado.prioridad || '')
  const [filterBcra, setFilterBcra] = useState(recordado.bcra || '')
  // Por defecto: lo más nuevo arriba, separado por día (lo que trajo la última campaña primero).
  const [orden, setOrden] = useState(recordado.orden || 'nuevos')
  const [verDuplicados, setVerDuplicados] = useState(!!recordado.duplicados)
  // Filtros secundarios agrupados en un solo botón: cuántos están puestos y cómo sacarlos todos.
  const filtrosActivos = [filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra].filter(Boolean).length + (verDuplicados ? 1 : 0)
  function limpiarFiltros() {
    setFilterEstado(''); setFilterOrigen(''); setFilterVendedor(''); setFilterDni(''); setFilterPrioridad(''); setFilterBcra(''); setVerDuplicados(false)
  }
  const [filtroContacto, setFiltroContacto] = useState(() => params.get('contacto') ?? recordado.contacto ?? '')
  // Los accesos del Inicio y la campanita llegan con ?contacto= (ej. hablar_hoy)
  useEffect(() => { const c = params.get('contacto'); if (c != null) setFiltroContacto(c) }, [params])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLead, setEditingLead] = useState(null)
  const [formData, setFormData] = useState(EMPTY_LEAD)
  const [saving, setSaving] = useState(false)
  // Bulk selection (admin only)
  const [selected, setSelected] = useState([])
  const [bulkAction, setBulkAction] = useState('')

  useEffect(() => {
    if (isAdmin) supabase.from('profiles').select('id, full_name').order('full_name').then(({ data }) => setVendedores(data || []))
    const h = () => openModal()
    window.addEventListener('open-new-lead', h)
    return () => window.removeEventListener('open-new-lead', h)
  }, [])

  useEffect(() => {
    try { sessionStorage.setItem('k-leads-vista-2', JSON.stringify({ viewMode, estado: filterEstado, origen: filterOrigen, vendedor: filterVendedor, dni: filterDni, prioridad: filterPrioridad, bcra: filterBcra, orden, duplicados: verDuplicados, contacto: filtroContacto, search })) } catch { /* sin almacenamiento */ }
  }, [viewMode, filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra, orden, verDuplicados, filtroContacto, search])

  // El próximo paso de cada lead se calcula una sola vez por cambio (y cada minuto, porque depende de la hora).
  const [minuto, setMinuto] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setMinuto(Date.now()), 60000); return () => clearInterval(t) }, [])
  const pasos = useMemo(() => { const ahora = new Date(minuto); return new Map(leads.map(l => [l.id, proximoPaso(l, ahora)])) }, [leads, minuto])
  const pasoDe = (l) => pasos.get(l.id) || proximoPaso(l)

  const filtered = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const qDigitos = q.replace(/\D/g, '')
    return leads.filter(l => {
    if (!verDuplicados && l.duplicado_de) return false
    if (q && !(l.nombre?.toLowerCase().includes(q) || (qDigitos.length >= 3 && (l.telefono || '').replace(/\D/g, '').includes(qDigitos)) || l.modelo_interes?.toLowerCase().includes(q))) return false
    if (filterEstado && l.estado !== filterEstado) return false
    if (filterOrigen && l.origen !== filterOrigen) return false
    if (filterVendedor && l.vendedor_asignado !== filterVendedor) return false
    if (filterDni === 'sin_dni' && l.estado_dni) return false
    if (filterDni && filterDni !== 'sin_dni' && l.estado_dni !== filterDni) return false
    if (filterPrioridad && (l.prioridad || 'media') !== filterPrioridad) return false
    if (filterBcra && l.bcra_resultado !== filterBcra) return false
    const abierto = ['nuevo', 'contactado', 'en_negociacion'].includes(l.estado)
    if (filtroContacto === 'sin_hablar' && (yaContactado(l) || !abierto)) return false
    if (filtroContacto === 'hablados' && (!yaContactado(l) || !abierto)) return false
    if (filtroContacto === 'hablar_hoy' && !hablarHoyPorPaso(pasoDe(l))) return false
    if (filtroContacto === 'atrasados' && pasoDe(l).clave !== 'atrasado') return false
    if (filtroContacto === 'hablados_hoy' && !habladoHoy(l)) return false
    return true
  }).sort((a, b) => orden === 'puntaje' ? (b.puntaje_compra ?? -1) - (a.puntaje_compra ?? -1)
    : orden === 'nuevos' ? (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
    : orden === 'urgente' ? (pasoDe(a).orden - pasoDe(b).orden) || ((b.prioridad === 'alta') - (a.prioridad === 'alta'))
    : 0)
  }, [leads, pasos, busqueda, filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra, orden, verDuplicados, filtroContacto])

  // Para los contadores de "Sin hablar" / "Ya hablados": abiertos y sin duplicados.
  const abiertos = useMemo(() => leads.filter(l => !l.duplicado_de && ['nuevo', 'contactado', 'en_negociacion'].includes(l.estado)), [leads])
  const cuentaSinHablar = abiertos.filter(l => !yaContactado(l)).length
  const cuentaHablados = abiertos.filter(l => yaContactado(l)).length
  const cuentaHablarHoy = abiertos.filter(l => hablarHoyPorPaso(pasoDe(l))).length
  const cuentaHabladosHoy = leads.filter(l => !l.duplicado_de && habladoHoy(l)).length
  const cuentaAtrasados = abiertos.filter(l => pasoDe(l).clave === 'atrasado').length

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

  // Dibujar de a tandas: con 1.900 leads la tabla entera trababa la pantalla. Se agregan más al bajar.
  const [mostrar, setMostrar] = useState(TANDA)
  useEffect(() => { setMostrar(TANDA) }, [busqueda, filterEstado, filterOrigen, filterVendedor, filterDni, filterPrioridad, filterBcra, orden, verDuplicados, filtroContacto])
  const visibles = useMemo(() => filtered.slice(0, mostrar), [filtered, mostrar])
  // Separadores por día: cuántos entraron, cuántos de prioridad alta y cuántos siguen sin hablar.
  const porDia = orden === 'nuevos'
  const resumenDias = useMemo(() => {
    const m = new Map()
    if (!porDia) return m
    for (const l of filtered) {
      const k = claveDia(l.created_at)
      const r = m.get(k) || { n: 0, alta: 0, sinHablar: 0 }
      r.n++
      if (l.prioridad === 'alta') r.alta++
      if (!yaContactado(l) && ['nuevo', 'contactado', 'en_negociacion'].includes(l.estado)) r.sinHablar++
      m.set(k, r)
    }
    return m
  }, [filtered, porDia])
  const sensorMas = useRef(null)
  useEffect(() => {
    const el = sensorMas.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver((e) => { if (e[0].isIntersecting) setMostrar(m => m + TANDA) }, { rootMargin: '400px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [visibles.length, filtered.length])
  const seleccionados = useMemo(() => new Set(selected), [selected])

  // "¿Cómo te fue?" desde la misma fila: se abre solo después de tocar WhatsApp o Llamar.
  const [anotando, setAnotando] = useState(null)
  const recienMarcados = useRef(new Map())
  function abrirWhatsApp(l) {
    recienMarcados.current.set(l.id, Date.now())
    marcarHablado(l)
    setAnotando(l.id)
  }
  async function registrarResultado(l, tipo, datos) {
    if (tipo === 'vendio') { setVenta(l); setAnotando(null); return true }
    // Las notas no están en la lista (pesan): se traen al momento para sumar la línea del resultado.
    const { data: fila, error: e1 } = await supabase.from('leads').select('notas, contacto_intentos').eq('id', l.id).maybeSingle()
    if (e1) { addToast('No se pudo guardar. Probá de nuevo.', 'error'); return false }
    const base = { ...l, notas: fila?.notas ?? '', contacto_intentos: fila?.contacto_intentos ?? l.contacto_intentos ?? 0 }
    // Si recién tocó WhatsApp (ya contó un intento), "Le escribí" / "No contesta" no lo cuentan dos veces.
    const marcado = recienMarcados.current.get(l.id)
    if (marcado && Date.now() - marcado < 15 * 60e3 && base.contacto_intentos > 0) base.contacto_intentos -= 1
    let cambios
    try { cambios = resultadoContacto(base, tipo, datos, new Date(), profile?.full_name) } catch (e) { addToast(e.message, 'error'); return false }
    if (!l.vendedor_asignado) cambios.vendedor_asignado = profile.id
    const { error } = await supabase.from('leads').update(cambios).eq('id', l.id)
    if (error) { addToast('No se pudo guardar. Probá de nuevo.', 'error'); return false }
    const { notas: _n, ...enLista } = cambios
    setLeads(prev => prev.map(x => x.id === l.id ? { ...x, ...enLista } : x))
    recienMarcados.current.delete(l.id)
    setAnotando(null)
    addToast({ escribi: 'Anotado: le escribiste. Vuelve a la lista mañana si no avanza.', no_contesta: 'Anotado: no contesta. Vuelve en 2 días.', visita: 'Visita agendada.', posponer: 'Listo, te lo recuerdo ese día.', perdido: 'Marcado como perdido.' }[tipo], 'success')
    return true
  }

  // "/" lleva al buscador desde cualquier lado de la pantalla (como en las apps de escritorio).
  const buscador = useRef(null)
  useEffect(() => {
    const h = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      e.preventDefault(); buscador.current?.focus(); buscador.current?.select()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  async function openModal(lead) {
    if (lead) {
      // Empleados no pueden editar si no es su lead
      if (!isAdmin && lead.vendedor_asignado !== profile.id) {
        addToast('No tenés permiso para editar este lead', 'error')
        return
      }
      // Las notas no vienen en la lista: se traen antes de editar para no pisarlas.
      const { data: extra } = await supabase.from('leads').select('notas').eq('id', lead.id).maybeSingle()
      lead = { ...lead, notas: extra?.notas ?? '' }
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
      {/* De un vistazo: a quién hay que hablarle y a quién ya se le habló. Cada botón filtra la misma lista. */}
      <div className="contacto-chips" role="group" aria-label="A quién hablarle">
        {[
          ['', 'Todos', null, 'Todos los leads'],
          ['hablar_hoy', 'Hablarles hoy', cuentaHablarHoy, 'Nuevos sin contactar, los que volvieron a escribir, citas de hoy, atrasados y los que tocan hoy'],
          ['sin_hablar', 'Sin hablar', cuentaSinHablar, 'Nadie del equipo les habló todavía'],
          ['atrasados', 'Atrasados', cuentaAtrasados, 'Quedaste en escribirles y ya pasó la fecha'],
          ['hablados_hoy', 'Hablados hoy', cuentaHabladosHoy, 'Alguien del equipo les habló hoy'],
          ['hablados', 'Ya hablados', cuentaHablados, 'Ya les habló alguien (siguen abiertos)'],
        ].map(([v, t, n, ayuda]) => (
          <button key={v || 'todos'} type="button" title={ayuda} className={`contacto-chip ${v} ${filtroContacto === v ? 'activo' : ''}`} aria-pressed={filtroContacto === v} onClick={() => setFiltroContacto(v)}>
            {t}{n != null && <span className="contacto-chip-n">{n}</span>}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="filters-bar">
        <div className="search-input-wrap">
          <Search size={16} />
          <input ref={buscador} placeholder="Buscar nombre, teléfono o modelo…" value={search} onChange={e => setSearch(e.target.value)} />
          <kbd className="atajo-buscar" title="Apretá / para buscar">/</kbd>
        </div>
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
        <select className="filter-select" value={orden} onChange={e => setOrden(e.target.value)} title="Orden de la lista">
          <option value="nuevos">Más nuevos primero (por día)</option>
          <option value="urgente">Lo más urgente primero</option>
          <option value="actividad">Últimos que escribieron primero</option>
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
                  {isAdmin && <th style={{ width: 36 }}><input type="checkbox" checked={selected.length > 0 && selected.length === filtered.length} onChange={toggleSelectAll} /></th>}
                  <th data-m="nombre">Nombre</th><th data-m="contacto">Contacto</th><th data-m="paso">Próximo paso</th><th data-m="tel">Teléfono</th><th data-m="modelo">Modelo</th><th data-m="origen">Origen</th><th data-m="estado">Estado</th><th data-m="presu">Presupuesto</th>
                  {isAdmin && <th data-m="vend">Vendedor</th>}<th data-m="cita">Cita</th><th data-m="acc">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 13 : 11}><div className="empty-state"><p>No hay leads con estos filtros. Probá con otra búsqueda o sacá algún filtro.</p></div></td></tr>
                ) : visibles.map((l, i) => (
                  <Fragment key={l.id}>
                  {porDia && (i === 0 || claveDia(visibles[i - 1].created_at) !== claveDia(l.created_at)) && (
                    <tr className="fila-dia"><td colSpan={isAdmin ? 13 : 11}>
                      <span className="fila-dia-titulo">{etiquetaDia(l.created_at)}</span>
                      <span className="fila-dia-datos">
                        {resumenDias.get(claveDia(l.created_at))?.n} {resumenDias.get(claveDia(l.created_at))?.n === 1 ? 'lead' : 'leads'}
                        {resumenDias.get(claveDia(l.created_at))?.alta > 0 && <> · <b className="dia-alta">{resumenDias.get(claveDia(l.created_at)).alta} prioridad alta</b></>}
                        {resumenDias.get(claveDia(l.created_at))?.sinHablar > 0 && <> · {resumenDias.get(claveDia(l.created_at)).sinHablar} sin hablar</>}
                      </span>
                    </td></tr>
                  )}
                  <tr className={`clickable ${seleccionados.has(l.id) ? 'selected' : ''} ${anotando === l.id ? 'anotando' : ''}`}>
                    {isAdmin && <td data-m="check" onClick={e => e.stopPropagation()}><input type="checkbox" checked={seleccionados.has(l.id)} onChange={() => toggleSelect(l.id)} /></td>}
                    <td data-m="nombre" className="table-cell-primary" onClick={() => navigate(`/leads/${l.id}`)}>
                      <span className="lead-nombre">{nombreVisible(l)}</span>
                      <span className="lead-etiquetas"><EtiquetasLead l={l} /></span>
                    </td>
                    <td data-m="contacto" onClick={() => navigate(`/leads/${l.id}`)}><EstadoContacto l={l} /></td>
                    <td data-m="paso" onClick={() => navigate(`/leads/${l.id}`)}><ProximoPaso p={pasoDe(l)} /></td>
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
                        {linkCaliente(l, profile?.full_name) && <a href={linkCaliente(l, profile?.full_name)} target="_blank" rel="noopener noreferrer" className="btn-icon whatsapp" title="WhatsApp con el mensaje listo (queda marcado como hablado)" onClick={() => abrirWhatsApp(l)}><MessageCircle size={16} /></a>}
                        {l.telefono && <a href={`tel:${l.telefono}`} className="btn-icon phone" title="Llamar" onClick={() => setAnotando(l.id)}><Phone size={16} /></a>}
                        {['nuevo', 'contactado', 'en_negociacion'].includes(l.estado) && <button className={`btn-icon anotar ${anotando === l.id ? 'activo' : ''}`} title="Anotar cómo te fue" onClick={() => setAnotando(anotando === l.id ? null : l.id)}><ClipboardCheck size={16} /></button>}
                        <button className="btn-icon" title="Editar" onClick={() => openModal(l)}><Edit size={16} /></button>
                        {isAdmin && <button className="btn-icon danger" title="Eliminar" onClick={() => handleDelete(l.id)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                  {anotando === l.id && (
                    <tr className="fila-resultado"><td colSpan={isAdmin ? 13 : 11}>
                      <AnotarResultado lead={l} onGuardar={registrarResultado} onCerrar={() => setAnotando(null)} />
                    </td></tr>
                  )}
                  </Fragment>
                ))}
                {visibles.length < filtered.length && (
                  <tr className="fila-mas"><td colSpan={isAdmin ? 13 : 11}>
                    <button ref={sensorMas} type="button" className="btn btn-ghost btn-sm" onClick={() => setMostrar(m => m + TANDA)}>Mostrando {visibles.length} de {filtered.length} · ver más</button>
                  </td></tr>
                )}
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
                  {items.slice(0, 80).map(l => (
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
                  {items.length > 80 && <div className="kanban-mas">+{items.length - 80} más: usá los filtros o la búsqueda</div>}
                  {items.length === 0 && <div className="empty-state"><p>Vacío</p></div>}
                </div>
              </div>
            )
          })}
        </div>
      )}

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

// Valor por defecto de los selectores de fecha: mañana a las 10:00.
function mananaALas10() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// "¿Cómo te fue?": el resultado del contacto en un clic. El CRM decide cuándo vuelve a aparecer.
function AnotarResultado({ lead, onGuardar, onCerrar }) {
  const [modo, setModo] = useState(null)
  const [fecha, setFecha] = useState(mananaALas10)
  const [motivo, setMotivo] = useState(MOTIVOS_PERDIDO[0])
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { const h = (e) => { if (e.key === 'Escape') onCerrar() }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onCerrar])
  async function guardar(tipo, datos) { setGuardando(true); const ok = await onGuardar(lead, tipo, datos); if (!ok) setGuardando(false) }
  return (
    <div className="anotar">
      <div className="anotar-botones">
        <span className="anotar-titulo">¿Cómo te fue con {nombreVisible(lead)}?</span>
        <button className="btn btn-sm btn-secondary" disabled={guardando} onClick={() => guardar('escribi')}><Check size={14} /> Le escribí</button>
        <button className="btn btn-sm btn-secondary" disabled={guardando} onClick={() => guardar('no_contesta')}><PhoneOff size={14} /> No contesta</button>
        <button className={`btn btn-sm ${modo === 'visita' ? 'btn-primary' : 'btn-secondary'}`} disabled={guardando} onClick={() => setModo(modo === 'visita' ? null : 'visita')}><CalendarPlus size={14} /> Agendó visita</button>
        <button className={`btn btn-sm ${modo === 'posponer' ? 'btn-primary' : 'btn-secondary'}`} disabled={guardando} onClick={() => setModo(modo === 'posponer' ? null : 'posponer')}><Clock size={14} /> Más adelante</button>
        <button className="btn btn-sm btn-vendido" disabled={guardando} onClick={() => guardar('vendio')}><BadgeCheck size={14} /> Vendió</button>
        <button className={`btn btn-sm ${modo === 'perdido' ? 'btn-primary' : 'btn-secondary'}`} disabled={guardando} onClick={() => setModo(modo === 'perdido' ? null : 'perdido')}><XCircle size={14} /> Perdido</button>
        <button className="btn btn-sm btn-ghost anotar-cerrar" onClick={onCerrar} title="Cerrar (Esc)"><X size={14} /></button>
      </div>
      {(modo === 'visita' || modo === 'posponer') && (
        <div className="anotar-extra">
          <label className="form-label" htmlFor={`f-${lead.id}`}>{modo === 'visita' ? '¿Qué día y a qué hora viene?' : '¿Cuándo le volvés a escribir?'}</label>
          <input id={`f-${lead.id}`} className="form-input" type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          <button className="btn btn-sm btn-primary" disabled={guardando || !fecha} onClick={() => guardar(modo, { fecha: new Date(fecha).toISOString() })}>Guardar</button>
        </div>
      )}
      {modo === 'perdido' && (
        <div className="anotar-extra">
          <label className="form-label" htmlFor={`m-${lead.id}`}>¿Por qué se perdió?</label>
          <select id={`m-${lead.id}`} className="form-input" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
            {MOTIVOS_PERDIDO.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <button className="btn btn-sm btn-primary" disabled={guardando} onClick={() => guardar('perdido', { motivo })}>Marcar perdido</button>
        </div>
      )}
    </div>
  )
}

// Qué hay que hacer con el lead y cuándo.
function ProximoPaso({ p }) {
  if (!p.texto) return <span className="table-cell-secondary">-</span>
  return <span className={`paso-pill ${p.tono}`}>{p.texto}</span>
}

// Se ve de un vistazo si alguien ya le habló y cuándo, o hace cuánto espera.
function EstadoContacto({ l }) {
  if (yaContactado(l)) {
    const cuando = l.ultimo_contacto_at || l.caliente_atendido_at
    return <span className="contacto-estado hablado" title="Alguien del equipo ya le habló">✓ Hablado{cuando ? ` ${hace(cuando)}` : ''}</span>
  }
  return <span className="contacto-estado sin-hablar" title="Nadie le habló todavía">Sin hablar · espera {hace(l.created_at).replace('hace ', '')}</span>
}
