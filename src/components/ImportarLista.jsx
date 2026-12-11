import { useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, X, Check, ArrowRight } from 'lucide-react'
import { leerPlanilla } from '../lib/xlsx'
import { detectarColumnas, leerLista, compararListas, aplicarCambios, variacion, NOMBRES_CAMPO } from '../lib/listaPrecios'
import { pesos } from '../lib/calculadora'

const CAMPOS = ['modelo', 'marca', 'codigo', 'cc', 'contado', 'tarjeta', 'costo']
const FILTROS = [['cambia', 'Cambian'], ['nueva', 'Nuevas'], ['igual', 'Iguales']]

// Elige la hoja que más motos trae (las planillas de las concesionarias tienen muchas hojas).
function mejorHoja(hojas) {
  let mejor = { i: 0, n: -1 }
  hojas.forEach((h, i) => {
    const d = detectarColumnas(h.filas)
    const n = d.fila_encabezado < 0 ? 0 : leerLista(h.filas, d).length
    if (n > mejor.n) mejor = { i, n }
  })
  return mejor.i
}

// Importa una lista de precios (Excel o CSV de un proveedor, otra concesionaria o el sistema de gestión),
// muestra qué cambia contra la lista cargada y aplica lo elegido.
export default function ImportarLista({ motos, onAplicar, onCerrar }) {
  const entrada = useRef(null)
  const [archivo, setArchivo] = useState(null)
  const [hojas, setHojas] = useState(null)
  const [hoja, setHoja] = useState(0)
  const [lectura, setLectura] = useState(null)
  const [margen, setMargen] = useState('')
  const [error, setError] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [filtro, setFiltro] = useState('cambia')
  const [descartadas, setDescartadas] = useState(() => new Set())
  const [aplicando, setAplicando] = useState(false)

  async function abrir(f) {
    if (!f) return
    setError(null); setCargando(true)
    try {
      const hs = await leerPlanilla(f)
      if (!hs.length) throw new Error('El archivo no tiene hojas.')
      const i = mejorHoja(hs)
      setArchivo(f.name); setHojas(hs); setHoja(i); setLectura(detectarColumnas(hs[i].filas)); setDescartadas(new Set())
    } catch (e) {
      setError(e?.message || 'No se pudo leer el archivo.')
    } finally {
      setCargando(false)
    }
  }

  function cambiarHoja(i) {
    setHoja(i); setLectura(detectarColumnas(hojas[i].filas)); setDescartadas(new Set())
  }

  const filas = hojas?.[hoja]?.filas ?? []
  const encabezados = lectura?.fila_encabezado >= 0 ? (filas[lectura.fila_encabezado] ?? []) : []
  const anchoMax = Math.max(0, ...filas.slice(0, 30).map((f) => f?.length ?? 0))
  // Cada columna con un ejemplo del primer valor, para elegir bien cuál es el precio.
  const ejemplo = (i) => {
    for (let r = (lectura?.fila_encabezado ?? -1) + 1; r < Math.min(filas.length, (lectura?.fila_encabezado ?? 0) + 30); r++) {
      const v = filas[r]?.[i]
      if (v != null && v !== '' && v !== false) return typeof v === 'number' ? v.toLocaleString('es-AR') : String(v).slice(0, 24)
    }
    return ''
  }
  const opcionesColumna = Array.from({ length: anchoMax }, (_, i) => {
    const nombre = String(encabezados[i] ?? '').trim() || `Columna ${i + 1}`
    const ej = ejemplo(i)
    return { i, nombre: ej ? `${nombre} (ej: ${ej})` : nombre }
  })
  const hayDudas = (lectura?.dudas ?? []).length > 0
  const usaCosto = lectura?.columnas?.costo != null && lectura?.columnas?.contado == null

  const nuevos = useMemo(() => (lectura && lectura.columnas.modelo != null
    ? leerLista(filas, { ...lectura, margen_pct: Number(String(margen).replace(',', '.')) || 0 }) : []), [filas, lectura, margen])
  const comparacion = useMemo(() => compararListas(motos, nuevos).map((c, i) => ({ ...c, id: i })), [motos, nuevos])
  const cuenta = Object.fromEntries(FILTROS.map(([k]) => [k, comparacion.filter((c) => c.estado === k).length]))
  // Si en la pestaña elegida no hay nada (por ejemplo, la primera importación: todo es nuevo), se muestra la que tenga algo.
  const filtroActivo = cuenta[filtro] ? filtro : (FILTROS.find(([k]) => cuenta[k])?.[0] ?? filtro)
  const visibles = comparacion.filter((c) => c.estado === filtroActivo)
  const elegidas = comparacion.filter((c) => c.estado !== 'igual' && !descartadas.has(c.id))

  const alternar = (id) => setDescartadas((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const todasVisibles = visibles.length > 0 && visibles.every((c) => !descartadas.has(c.id))
  const alternarTodas = () => setDescartadas((prev) => {
    const n = new Set(prev)
    for (const c of visibles) { if (todasVisibles) n.add(c.id); else n.delete(c.id) }
    return n
  })

  async function aplicar() {
    setAplicando(true)
    const ok = await onAplicar(aplicarCambios(motos, elegidas), elegidas.length)
    setAplicando(false)
    if (ok) onCerrar()
  }

  const setColumna = (campo, valor) => setLectura((l) => ({
    ...l,
    fila_encabezado: l.fila_encabezado < 0 ? 0 : l.fila_encabezado,
    columnas: { ...l.columnas, [campo]: valor === '' ? null : Number(valor) },
  }))

  return (
    <div className="imp-fondo" role="dialog" aria-modal="true" aria-labelledby="imp-titulo">
      <div className="imp-caja">
        <div className="imp-cab">
          <h2 id="imp-titulo">Actualizar precios desde un Excel</h2>
          <button className="calc-icono gris" onClick={onCerrar} aria-label="Cerrar"><X size={18} /></button>
        </div>

        {!hojas ? (
          <div className="imp-cuerpo">
            <button className="imp-soltar" onClick={() => entrada.current?.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); abrir(e.dataTransfer.files?.[0]) }}>
              <FileSpreadsheet size={36} strokeWidth={1.5} />
              <strong>{cargando ? 'Leyendo…' : 'Elegí o arrastrá la lista de precios'}</strong>
              <span>Excel (.xlsx) o CSV: la que manda el proveedor, otra concesionaria o la que exporta el sistema. Se reconocen solas las columnas de modelo, marca, código, cilindrada y precios.</span>
            </button>
            <input ref={entrada} type="file" accept=".xlsx,.csv,.txt,.xls" hidden onChange={(e) => abrir(e.target.files?.[0])} />
            {error && <div className="calc-aviso rojo">{error}</div>}
          </div>
        ) : (
          <div className="imp-cuerpo">
            <div className="imp-archivo">
              <FileSpreadsheet size={18} /> <span>{archivo}</span>
              {hojas.length > 1 && (
                <select value={hoja} onChange={(e) => cambiarHoja(Number(e.target.value))} aria-label="Hoja">
                  {hojas.map((h, i) => <option key={i} value={i}>{h.nombre}</option>)}
                </select>
              )}
              <button className="calc-link" onClick={() => { setHojas(null); setArchivo(null) }}>Elegir otro</button>
            </div>

            {hayDudas && (
              <div className="calc-aviso">Esta planilla tiene más de una columna de precio de contado. Revisá abajo en "Columnas que se usan" que el <b>Precio contado</b> y el <b>Precio tarjeta</b> sean los del calculador y no los del sistema.</div>
            )}
            <details className="imp-columnas" open={!nuevos.length || hayDudas}>
              <summary>Columnas que se usan {nuevos.length ? `· ${nuevos.length} motos con precio` : '· revisalas'}</summary>
              <div className="imp-grilla">
                {CAMPOS.map((campo) => (
                  <label key={campo}>
                    <span>{NOMBRES_CAMPO[campo]}</span>
                    <select value={lectura?.columnas?.[campo] ?? ''} onChange={(e) => setColumna(campo, e.target.value)}>
                      <option value="">— No está —</option>
                      {opcionesColumna.map((o) => <option key={o.i} value={o.i}>{o.nombre}</option>)}
                    </select>
                  </label>
                ))}
                {usaCosto && (
                  <label>
                    <span>Margen sobre el costo (%)</span>
                    <input inputMode="decimal" placeholder="0" value={margen} onChange={(e) => setMargen(e.target.value)} />
                  </label>
                )}
              </div>
              <p className="imp-nota">Si no hay precio de tarjeta, se calcula con el recargo general de la calculadora.</p>
            </details>

            {lectura?.columnas?.modelo == null ? (
              <div className="calc-aviso">No encontré la columna con el nombre de la moto. Elegila arriba en "Modelo / artículo".</div>
            ) : !nuevos.length ? (
              <div className="calc-aviso">No hay filas con precio en esta hoja. Probá con otra hoja o revisá las columnas de precio.</div>
            ) : (
              <>
                <div className="imp-filtros" role="tablist">
                  {FILTROS.map(([k, t]) => (
                    <button key={k} role="tab" aria-selected={filtroActivo === k} className={filtroActivo === k ? 'activo' : ''} onClick={() => setFiltro(k)}>
                      {t} <b>{cuenta[k]}</b>
                    </button>
                  ))}
                </div>
                <div className="imp-tabla-caja">
                  {!visibles.length ? (
                    <p className="imp-vacio">{filtroActivo === 'cambia' ? 'Ningún precio cambió.' : filtroActivo === 'nueva' ? 'No hay motos nuevas: todas ya están en la lista.' : 'Nada igual.'}</p>
                  ) : (
                    <table className="imp-tabla">
                      <thead>
                        <tr>
                          {filtroActivo !== 'igual' && <th><input type="checkbox" checked={todasVisibles} onChange={alternarTodas} aria-label="Elegir todas" /></th>}
                          <th>Moto</th>
                          <th className="num">Contado</th>
                          <th className="num">Tarjeta</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibles.slice(0, 400).map((c) => (
                          <tr key={c.id} className={descartadas.has(c.id) ? 'apagada' : ''} onClick={() => filtroActivo !== 'igual' && alternar(c.id)}>
                            {filtroActivo !== 'igual' && <td><input type="checkbox" checked={!descartadas.has(c.id)} onChange={() => alternar(c.id)} onClick={(e) => e.stopPropagation()} aria-label={c.nuevo.modelo} /></td>}
                            <td>
                              <span className="imp-moto">{c.nuevo.modelo}</span>
                              {c.actual && c.actual.modelo !== c.nuevo.modelo && <small>en la lista: {c.actual.modelo}</small>}
                            </td>
                            <td className="num"><Precio antes={c.actual?.precio} despues={c.nuevo.precio} /></td>
                            <td className="num"><Precio antes={c.actual?.tarjeta} despues={c.nuevo.tarjeta} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            )}
            {error && <div className="calc-aviso rojo">{error}</div>}
          </div>
        )}

        <div className="imp-pie">
          <span>{hojas && nuevos.length ? (elegidas.length ? `${elegidas.length} ${elegidas.length === 1 ? 'cambio elegido' : 'cambios elegidos'}` : 'No hay nada para actualizar') : ''}</span>
          <div className="calc-acciones">
            <button className="calc-boton secundario" onClick={onCerrar}>Cancelar</button>
            {hojas && (
              <button className="calc-boton" disabled={!elegidas.length || aplicando} onClick={aplicar}>
                <Check size={16} /> {aplicando ? 'Guardando…' : `Actualizar ${elegidas.length || ''} precios`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Precio({ antes, despues }) {
  if (despues == null) return <span className="imp-sin">{antes ? pesos(antes) : '—'}</span>
  if (!antes || antes === despues) return <span>{pesos(despues)}</span>
  const v = variacion(antes, despues)
  return (
    <span className="imp-precio">
      <s>{pesos(antes)}</s> <ArrowRight size={12} /> <strong>{pesos(despues)}</strong>
      {v != null && <em className={v > 0 ? 'sube' : 'baja'}>{v > 0 ? '+' : ''}{v.toLocaleString('es-AR')} %</em>}
    </span>
  )
}
