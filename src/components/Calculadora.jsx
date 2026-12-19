import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Calculator, Copy, MessageCircle, Settings2, Plus, Trash2, Download, Check, FileSpreadsheet, Search, RotateCcw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { leerPrecio } from '../lib/venta'
import {
  CLAVE_CONFIG, CONFIG_INICIAL, normalizarConfig, cotizar, textoPresupuesto, planesCargados, motoParaLead, pesos, totalOtros,
  tramoPatente, montoPatente, precioTarjeta, nombreOpcion, hojasParaExportar,
} from '../lib/calculadora'
import { descargarXlsx } from '../lib/xlsx'
import ImportarLista from './ImportarLista'
import './Calculadora.css'

const telefonoWa = (t) => {
  const d = String(t ?? '').replace(/\D/g, '')
  if (d.length < 8) return ''
  return d.startsWith('54') ? d : `54${d}`
}
const miles = (n) => (n ? Number(n).toLocaleString('es-AR') : '')
// Las fechas se guardan como "2026-12-11" (día local): se arman a mano para que no se corran por la zona horaria.
const fechaCorta = (iso) => { const [a, m, d] = String(iso ?? '').slice(0, 10).split('-'); return a && m && d ? `${Number(d)}/${Number(m)}/${a.slice(2)}` : '' }
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export function useConfigCalculadora() {
  const [config, setConfig] = useState(null)
  const [error, setError] = useState(null)
  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase.from('crm_config').select('valor').eq('clave', CLAVE_CONFIG).maybeSingle()
    if (e) { setError('No se pudo cargar la configuración.'); setConfig(normalizarConfig(CONFIG_INICIAL)); return }
    setError(null)
    setConfig(normalizarConfig(data?.valor ?? CONFIG_INICIAL))
  }, [])
  useEffect(() => { cargar() }, [cargar])
  return { config, error, cargar, setConfig }
}

// Guarda la configuración (solo admin). Devuelve la config guardada o null si falló.
async function guardarConfig(c, { profile, cuenta }) {
  const valor = normalizarConfig({ ...c, actualizado_at: new Date().toISOString(), actualizado_por: profile?.full_name ?? null })
  const { error } = await supabase.from('crm_config')
    .upsert({ clave: CLAVE_CONFIG, valor, descripcion: 'Calculadora: lista de precios de las motos, gastos y planes de pago' }, { onConflict: cuenta ? 'cuenta_id,clave' : 'clave' })
  return error ? null : valor
}

function exportar(config) {
  const hoy = hoyLocal()
  descargarXlsx(`Lista de precios ${hoy}.xlsx`, hojasParaExportar(config))
}

// Calculadora de precios y cuotas, como la planilla de las concesionarias. Se usa en la compu y en el celular.
export default function Calculadora({ movil = false }) {
  const { profile, isAdmin, cuenta } = useAuth()
  const { addToast } = useToast()
  const [params] = useSearchParams()
  const leadId = params.get('lead')
  const { config, error, setConfig } = useConfigCalculadora()
  const [lead, setLead] = useState(null)
  const [moto, setMoto] = useState('')
  const [precio, setPrecio] = useState('')
  const [tarjeta, setTarjeta] = useState('')
  const [cc, setCc] = useState(null)
  const [anticipo, setAnticipo] = useState('')
  const [patente, setPatente] = useState('')
  const [casco, setCasco] = useState('')
  const [sellado, setSellado] = useState(true)
  const [otros, setOtros] = useState(false)
  const [elegidas, setElegidas] = useState(() => new Set())
  const [editando, setEditando] = useState(false)
  const [importando, setImportando] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [presupuesto, setPresupuesto] = useState('')
  const [marca, setMarca] = useState('')
  const [aMano, setAMano] = useState(false)
  const [editarPrecio, setEditarPrecio] = useState(false)
  const [forma, setForma] = useState('')
  const [plan, setPlan] = useState('')
  const [ocultos, setOcultos] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('calc-ocultos') ?? '[]')) } catch { return new Set() } })
  const cascoPorDefecto = useRef(false)

  // Como la planilla: arranca con "1 casco de operación" elegido.
  useEffect(() => {
    if (config && !cascoPorDefecto.current && config.cascos.length) { cascoPorDefecto.current = true; setCasco('0') }
  }, [config])
  useEffect(() => { try { localStorage.setItem('calc-ocultos', JSON.stringify([...ocultos])) } catch { /* sin almacenamiento */ } }, [ocultos])

  // Si viene desde un lead, trae su nombre, teléfono y la moto que pidió.
  useEffect(() => {
    if (!leadId) return
    supabase.from('leads').select('id, nombre, telefono, modelo_interes').eq('id', leadId).maybeSingle()
      .then(({ data }) => { if (data) setLead(data) })
  }, [leadId])
  useEffect(() => {
    if (!config || !lead || moto) return
    const m = motoParaLead(config, lead.modelo_interes)
    if (m) elegirMoto(m.modelo)
  }, [config, lead]) // eslint-disable-line react-hooks/exhaustive-deps

  function nueva() {
    setMarca(''); setMoto(''); setPrecio(''); setTarjeta(''); setCc(null); setAnticipo(''); setPatente(''); setPresupuesto('')
    setForma(''); setPlan(''); setAMano(false); setElegidas(new Set())
  }

  function elegirMoto(nombre) {
    setMoto(nombre)
    const m = config?.motos.find((x) => x.modelo === nombre)
    if (!m) return
    setAMano(false); setEditarPrecio(false)
    setMarca(m.marca || m.modelo.split(' ')[0])
    setPrecio(miles(m.precio))
    setTarjeta(miles(m.tarjeta))
    setCc(m.cc)
    const t = tramoPatente(config, m.cc)
    setPatente(t == null ? '' : String(t))
    setElegidas(new Set())
  }

  const cot = useMemo(() => (config ? cotizar(config, {
    precio: leerPrecio(precio),
    tarjeta: leerPrecio(tarjeta),
    anticipo: leerPrecio(anticipo) ?? 0,
    patente: patente === '' ? null : Number(patente),
    casco: casco === '' ? null : Number(casco),
    sellado,
    otros,
  }) : null), [config, precio, tarjeta, anticipo, patente, casco, sellado, otros])

  const tope = leerPrecio(presupuesto)
  const visibles = useMemo(() => (cot ? cot.tarjetas.filter((t) => !ocultos.has(t.id)) : []), [cot, ocultos])
  const nombreMoto = moto || 'Moto 0 km'
  // Sin nada tocado va lo que se ve (y, si puso cuánto puede pagar, solo las cuotas que le alcanzan).
  const cotTexto = useMemo(() => {
    if (!cot) return null
    const sirve = (o) => !tope || o.cuota <= tope
    return {
      ...cot,
      tarjetas: visibles.map((t) => ({ ...t, opciones: elegidas.size ? t.opciones : t.opciones.filter(sirve) })),
      credito: { ...cot.credito, opciones: elegidas.size ? cot.credito.opciones : cot.credito.opciones.filter(sirve) },
    }
  }, [cot, visibles, elegidas, tope])
  // Si eligió una forma de pago (como en la planilla), el presupuesto va con esa; si además tocó opciones, con las tocadas.
  const elegidasTexto = useMemo(() => {
    if (elegidas.size) return elegidas
    if (forma === 'contado') return new Set(['contado'])
    if (plan) return new Set(['contado', plan])
    return elegidas
  }, [elegidas, forma, plan])
  const texto = useMemo(() => textoPresupuesto({
    cot: cotTexto, modelo: nombreMoto, cliente: lead?.nombre, vendedor: profile?.full_name, validezDias: config?.validez_dias, elegidas: elegidasTexto,
  }), [cotTexto, nombreMoto, lead, profile, config, elegidasTexto])

  const alternar = (k) => setElegidas((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })

  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 1800) } catch { addToast('No se pudo copiar', 'error') }
  }
  const linkWa = `https://wa.me/${telefonoWa(lead?.telefono)}?text=${encodeURIComponent(texto)}`

  async function aplicarImportacion(motos, cantidad) {
    const guardada = await guardarConfig({ ...config, motos }, { profile, cuenta })
    if (!guardada) { addToast('No se pudo guardar. ¿Sos administrador?', 'error'); return false }
    setConfig(guardada)
    addToast(`${cantidad} ${cantidad === 1 ? 'precio actualizado' : 'precios actualizados'}`, 'success')
    if (moto) {
      const m = guardada.motos.find((x) => x.modelo === moto)
      if (m) { setPrecio(miles(m.precio)); setTarjeta(miles(m.tarjeta)) }
    }
    return true
  }

  if (!config) return <div className="calc-cargando">Cargando calculadora…</div>
  if (editando) {
    return (
      <EditorConfig
        inicial={config}
        movil={movil}
        onCancelar={() => setEditando(false)}
        onGuardada={(c) => { setConfig(c); setEditando(false); addToast('Precios y planes guardados', 'success') }}
      />
    )
  }

  const hayPlanes = planesCargados(config)
  const marcas = [...new Set(config.motos.map((m) => m.marca || m.modelo.split(' ')[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const modelosMarca = config.motos.filter((m) => (m.marca || m.modelo.split(' ')[0]) === marca).sort((a, b) => a.modelo.localeCompare(b.modelo))
  const motoLista = !aMano ? config.motos.find((m) => m.modelo === moto) : null
  // Si la moto de la lista no tiene precio cargado, se escribe a mano (como "Otro modelo").
  const motoElegida = !!motoLista?.precio
  const opcionesForma = !cot ? [] : forma === 'credito' ? cot.credito.opciones : (cot.tarjetas.find((t) => t.id === forma)?.opciones ?? [])
  const opcionElegida = opcionesForma.find((o) => o.clave === plan) ?? null
  const otrosMonto = totalOtros(config)
  // El paso 2 (gastos) solo aparece si hay algo cargado; la numeración se corre para no saltar del 1 al 3.
  const hayGastos = config.patentes.length > 0 || config.cascos.length > 0 || config.sellado_pct > 0 || otrosMonto > 0
  const tarjetaSugerida = precioTarjeta(config, leerPrecio(precio), null)
  const ultima = config.motos.reduce((max, m) => (m.actualizado && m.actualizado > max ? m.actualizado : max), '')

  return (
    <div className={`calc ${movil ? 'calc-movil' : ''}`}>
      {error && <div className="calc-aviso rojo">{error}</div>}
      {!hayPlanes && (
        <div className="calc-aviso">
          {isAdmin
            ? <>Todavía no cargaste los coeficientes de las tarjetas ni del crédito. Por ahora solo calcula el contado. <button className="calc-link" onClick={() => setEditando(true)}>Cargar planes</button></>
            : 'Todavía no están cargados los coeficientes de las tarjetas ni del crédito. Por ahora solo calcula el contado: pedile al administrador que los cargue.'}
        </div>
      )}

      {(isAdmin || config.motos.length > 0) && (
        <div className="calc-barra">
          <span>
            {config.motos.length
              ? <>Lista de precios: <strong>{config.motos.length} motos</strong>{ultima ? ` · actualizada el ${fechaCorta(ultima)}` : ''}</>
              : 'Todavía no hay lista de precios cargada.'}
          </span>
          <div className="calc-acciones">
            {isAdmin && <button className="calc-boton chico" onClick={() => setImportando(true)}><FileSpreadsheet size={15} /> Actualizar precios desde Excel</button>}
            {config.motos.length > 0 && <button className="calc-boton secundario chico" onClick={() => exportar(config)}><Download size={15} /> Descargar lista</button>}
          </div>
        </div>
      )}

      <div className="calc-grid">
        <section className="calc-panel calc-datos">
          {lead && (
            <div className="calc-lead">Cotizando para <strong>{lead.nombre || 'el cliente'}</strong>{lead.modelo_interes ? ` · pidió ${lead.modelo_interes}` : ''}</div>
          )}

          <div className="calc-paso">
            <div className="calc-paso-cab"><b>1</b> Moto {(moto || precio) && <button type="button" className="calc-link chico" onClick={nueva}><RotateCcw size={13} /> Nueva cotización</button>}</div>
            {marcas.length > 0 && (
              <div className="calc-pila">
                <label className="calc-campo">
                  <span>Marca</span>
                  <select value={marca} onChange={(e) => { setMarca(e.target.value); setMoto(''); setPrecio(''); setTarjeta(''); setCc(null); setPatente(''); setAMano(false) }}>
                    <option value="">Elegí la marca</option>
                    {marcas.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                <label className="calc-campo">
                  <span>Modelo</span>
                  <select value={aMano ? '__mano' : (modelosMarca.some((m) => m.modelo === moto) ? moto : '')} disabled={!marca}
                    onChange={(e) => {
                      if (e.target.value === '__mano') { setAMano(true); setMoto(''); setPrecio(''); setTarjeta(''); setCc(null); return }
                      elegirMoto(e.target.value)
                    }}>
                    <option value="">{marca ? 'Elegí el modelo' : 'Primero la marca'}</option>
                    {modelosMarca.map((m) => <option key={`${m.codigo ?? ''}-${m.modelo}`} value={m.modelo}>{sinMarca(m.modelo, marca)}{m.cc ? ` (${m.cc} cc)` : ''}{m.precio ? '' : ' — sin precio'}</option>)}
                    <option value="__mano">Otro modelo (precio a mano)</option>
                  </select>
                </label>
              </div>
            )}
            {motoLista && !motoLista.precio && (
              <div className="calc-aviso">Esta moto no tiene precio cargado. Escribilo abajo o actualizá la lista desde el Excel.</div>
            )}
            {(aMano || !marcas.length) && (
              <label className="calc-campo">
                <span>Nombre de la moto</span>
                <input placeholder="Ej: Honda Wave 110" value={moto} onChange={(e) => setMoto(e.target.value)} />
              </label>
            )}
            {motoElegida && !editarPrecio ? (
              <div className="calc-precio">
                <div><span>Precio contado</span><strong>{pesos(leerPrecio(precio) ?? 0)}</strong></div>
                <div><span>Precio tarjeta / financiado</span><strong>{cot ? pesos(cot.tarjeta.moto) : '—'}</strong></div>
                {isAdmin && <button type="button" className="calc-link chico" onClick={() => setEditarPrecio(true)}>Cambiar precio</button>}
              </div>
            ) : (aMano || editarPrecio || !marcas.length || motoLista) && (
              <div className="calc-dos">
                <label className="calc-campo">
                  <span>Precio contado</span>
                  <input inputMode="numeric" placeholder="Ej: 1.650.000" value={precio} onChange={(e) => setPrecio(e.target.value)} />
                </label>
                <label className="calc-campo">
                  <span>Precio tarjeta</span>
                  <input inputMode="numeric" placeholder={tarjetaSugerida ? miles(tarjetaSugerida) : 'Igual al contado'} value={tarjeta} onChange={(e) => setTarjeta(e.target.value)} />
                </label>
              </div>
            )}
          </div>

          {hayGastos && (
            <div className="calc-paso">
              <div className="calc-paso-cab"><b>2</b> Patente, casco y sellado</div>
              {config.patentes.length > 0 && (
                <label className="calc-campo">
                  <span>Patentamiento{cc ? ` · ${cc} cc` : ''}</span>
                  <select value={patente} onChange={(e) => setPatente(e.target.value)}>
                    <option value="">Sin patente</option>
                    {config.patentes.map((p, i) => (
                      <option key={i} value={i}>{p.nombre || (p.hasta_cc ? `Hasta ${p.hasta_cc} cc` : 'Más cilindrada')} — {pesos(montoPatente(config, i, cot?.tarjeta.moto ?? 0))}</option>
                    ))}
                  </select>
                </label>
              )}
              {config.cascos.length > 0 && (
                <label className="calc-campo">
                  <span>Casco</span>
                  <select value={casco} onChange={(e) => setCasco(e.target.value)}>
                    <option value="">No sumar</option>
                    {config.cascos.map((c, i) => <option key={i} value={i}>{c.nombre} — {pesos(c.monto)}</option>)}
                  </select>
                </label>
              )}
              {config.sellado_pct > 0 && (
                <label className="calc-check">
                  <input type="checkbox" checked={sellado} onChange={(e) => setSellado(e.target.checked)} />
                  Sellado {config.sellado_pct.toLocaleString('es-AR')} %{cot ? ` — ${pesos(cot.gastos.selladoContado)}` : ''}
                </label>
              )}
              {otrosMonto > 0 && (
                <label className="calc-check">
                  <input type="checkbox" checked={otros} onChange={(e) => setOtros(e.target.checked)} />
                  Formulario y flete — {pesos(otrosMonto)}
                </label>
              )}
              {cot && (
                <div className="calc-resumen">
                  <div><span>Moto</span><strong>{pesos(cot.contado.moto)}</strong></div>
                  {cot.gastos.patente > 0 && <div><span>Patentamiento</span><strong>{pesos(cot.gastos.patente)}</strong></div>}
                  {cot.gastos.casco > 0 && <div><span>Casco</span><strong>{pesos(cot.gastos.casco)}</strong></div>}
                  {cot.gastos.selladoContado > 0 && <div><span>Sellado</span><strong>{pesos(cot.gastos.selladoContado)}</strong></div>}
                  {cot.gastos.otros > 0 && <div><span>Formulario y flete</span><strong>{pesos(cot.gastos.otros)}</strong></div>}
                  <div className="total"><span>Total operación contado</span><strong>{pesos(cot.contado.precio)}</strong></div>
                  {hayPlanes && cot.tarjeta.total !== cot.contado.precio && <div><span>Total operación con tarjeta</span><strong>{pesos(cot.tarjeta.total)}</strong></div>}
                </div>
              )}
            </div>
          )}

          <div className="calc-paso">
            <div className="calc-paso-cab"><b>{hayGastos ? 3 : 2}</b> Forma de pago</div>
            <div className="calc-pila">
              <label className="calc-campo">
                <span>Paga con</span>
                <select value={forma} onChange={(e) => { setForma(e.target.value); setPlan(''); setElegidas(new Set()) }}>
                  <option value="">Elegí</option>
                  <option value="contado">Contado / transferencia</option>
                  {config.tarjetas.filter((t) => t.opciones.some((o) => o.recargo_pct != null)).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  {config.credito.opciones.some((o) => o.recargo_pct != null) && <option value="credito">{config.credito.nombre}</option>}
                </select>
              </label>
              {forma && forma !== 'contado' && (
                <label className="calc-campo">
                  <span>Cuotas</span>
                  <select value={plan} onChange={(e) => { setPlan(e.target.value); setElegidas(new Set()) }}>
                    <option value="">Elegí</option>
                    {opcionesForma.map((o) => <option key={o.clave} value={o.clave}>{nombreOpcion(o)} de {pesos(o.cuota)}</option>)}
                  </select>
                </label>
              )}
            </div>
            <label className="calc-campo">
              <span>Entrega / anticipo</span>
              <input inputMode="numeric" placeholder="0" value={anticipo} onChange={(e) => setAnticipo(e.target.value)} />
            </label>
            {cot && forma === 'contado' && (
              <div className="calc-final"><span>Total contado</span><strong>{pesos(cot.contado.precio)}</strong>
                {cot.anticipo > 0 && <small>Entrega {pesos(cot.anticipo)} · resta {pesos(Math.max(0, cot.contado.precio - cot.anticipo))}</small>}</div>
            )}
            {cot && opcionElegida && (
              <div className="calc-final"><span>{nombreOpcion(opcionElegida)}</span><strong>{pesos(opcionElegida.cuota)}</strong>
                <small>Cupón {pesos(opcionElegida.total)} · coef. {(1 + opcionElegida.recargo_pct / 100).toLocaleString('es-AR', { maximumFractionDigits: 4 })}{cot.anticipo > 0 ? ` · financia ${pesos(cot.aFinanciar)} (entrega ${pesos(cot.anticipo)})` : ''}</small></div>
            )}
            {cot && forma === 'credito' && cot.credito.falta_anticipo > 0 && (
              <p className="calc-nota">Necesita entregar al menos {pesos(cot.credito.anticipo_min)} (le faltan {pesos(cot.credito.falta_anticipo)}).</p>
            )}
          </div>

          {isAdmin && (
            <button className="calc-boton secundario" onClick={() => setEditando(true)}><Settings2 size={16} /> Precios, gastos y planes</button>
          )}
        </section>

        <section className="calc-panel calc-resultados">
          {!cot ? (
            <div className="calc-vacio"><Calculator size={40} strokeWidth={1.5} /><p>Elegí una moto o poné un precio para ver todas las formas de pago.</p></div>
          ) : (
            <>
              <div className="calc-panel-cab">
                <h3>Todas las formas de pago</h3>
                {hayPlanes && (
                  <label className="calc-tope">
                    <span>Puede pagar por mes</span>
                    <input inputMode="numeric" placeholder="Opcional" value={presupuesto} onChange={(e) => setPresupuesto(e.target.value)} />
                  </label>
                )}
              </div>
              {cot.tarjetas.length > 1 && (
                <div className="calc-chips" role="group" aria-label="Formas de pago que se muestran">
                  {cot.tarjetas.map((t) => (
                    <button key={t.id} type="button" aria-pressed={!ocultos.has(t.id)} className={ocultos.has(t.id) ? '' : 'activo'}
                      onClick={() => setOcultos((prev) => { const n = new Set(prev); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n })}>
                      {t.nombre}
                    </button>
                  ))}
                </div>
              )}
              <p className="calc-ayuda">
                {tope ? `Resaltadas las cuotas de hasta ${pesos(tope)}. ` : ''}Tocá las opciones que querés mandarle. Si no tocás ninguna, va lo que se ve.
              </p>
              <div className="calc-bloque">
                <h3>💵 Contado{cot.contado.descuento_pct ? ` (${cot.contado.descuento_pct}% off)` : ''}</h3>
                <Opcion k="contado" elegidas={elegidas} onToggle={alternar} izq="Un pago" der={pesos(cot.contado.precio)} />
              </div>
              {visibles.map((t) => (
                <div className="calc-bloque" key={t.id}>
                  <h3>💳 {t.nombre}</h3>
                  {t.opciones.map((o) => (
                    <Opcion key={o.clave} k={o.clave} elegidas={elegidas} onToggle={alternar} alcanza={tope ? o.cuota <= tope : null}
                      izq={nombreOpcion(o)} der={pesos(o.cuota)}
                      sub={`Cupón ${pesos(o.total)} · coef. ${(1 + o.recargo_pct / 100).toLocaleString('es-AR', { maximumFractionDigits: 4 })}`} />
                  ))}
                </div>
              ))}
              {(cot.credito.opciones.length > 0 || cot.credito.falta_anticipo > 0) && (
                <div className="calc-bloque">
                  <h3>🪪 {cot.credito.nombre}</h3>
                  {cot.credito.falta_anticipo > 0 ? (
                    <p className="calc-nota">Necesita entregar al menos {pesos(cot.credito.anticipo_min)} (le faltan {pesos(cot.credito.falta_anticipo)}).</p>
                  ) : cot.credito.opciones.map((o) => (
                    <Opcion key={o.clave} k={o.clave} elegidas={elegidas} onToggle={alternar} alcanza={tope ? o.cuota <= tope : null}
                      izq={`${o.cuotas} cuotas`} der={pesos(o.cuota)} sub={`Total ${pesos(o.total)}`} />
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {cot && (
        <section className="calc-panel calc-presupuesto">
          <h3>Presupuesto para mandar</h3>
          <pre>{texto}</pre>
          <div className="calc-acciones">
            <button className="calc-boton secundario" onClick={copiar}>{copiado ? <Check size={16} /> : <Copy size={16} />} {copiado ? 'Copiado' : 'Copiar'}</button>
            <a className="calc-boton wa" href={linkWa} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> {movil ? 'WhatsApp' : telefonoWa(lead?.telefono) ? `Mandar a ${String(lead.nombre || '').split(' ')[0] || 'el cliente'}` : 'Mandar por WhatsApp'}</a>
          </div>
        </section>
      )}

      {importando && <ImportarLista motos={config.motos} onAplicar={aplicarImportacion} onCerrar={() => setImportando(false)} />}
    </div>
  )
}

function Opcion({ k, elegidas, onToggle, izq, der, sub, alcanza = null }) {
  const activa = elegidas.has(k)
  return (
    <button type="button" className={`calc-opcion ${activa ? 'activa' : ''} ${alcanza === true ? 'alcanza' : alcanza === false ? 'no-alcanza' : ''}`} onClick={() => onToggle(k)} aria-pressed={activa}>
      <span className="calc-opcion-izq">
        <span className="calc-tilde">{activa && <Check size={13} strokeWidth={3} />}</span>
        <span>{izq}{sub && <small>{sub}</small>}</span>
      </span>
      <strong>{der}</strong>
    </button>
  )
}

const sinMarca = (modelo, marca) => (marca && modelo.toLowerCase().startsWith(`${marca.toLowerCase()} `) ? modelo.slice(marca.length + 1) : modelo)

// ---------- Configuración (solo admin) ----------
const aTexto = (n) => (n == null ? '' : String(n).replace('.', ','))
const aNumero = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null }
// En las concesionarias se habla de coeficiente (1,38); se guarda como recargo (38 %).
const aCoef = (pctRecargo) => (pctRecargo == null ? '' : String(Math.round((1 + pctRecargo / 100) * 10000) / 10000).replace('.', ','))
const dePct = (t) => { const c = aNumero(t); return c == null ? null : Math.round((c - 1) * 100 * 10000) / 10000 }
const POR_PAGINA = 60

function EditorConfig({ inicial, onCancelar, onGuardada, movil }) {
  const { profile, cuenta } = useAuth()
  const { addToast } = useToast()
  const [c, setC] = useState(() => structuredClone(inicial))
  const [guardando, setGuardando] = useState(false)
  const [importando, setImportando] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [mostrar, setMostrar] = useState(POR_PAGINA)
  const cambiar = (fn) => setC((prev) => { const n = structuredClone(prev); fn(n); return n })

  async function importarInventario() {
    const { data, error } = await supabase.from('inventario_motos').select('marca, modelo, precio, cilindrada').order('marca')
    if (error) { addToast('No se pudo leer el inventario', 'error'); return }
    cambiar((n) => {
      for (const r of data ?? []) {
        const modelo = `${r.marca ?? ''} ${r.modelo ?? ''}`.replace(/\s+/g, ' ').trim()
        if (!modelo || n.motos.some((m) => m.modelo.toLowerCase() === modelo.toLowerCase())) continue
        const cc = parseInt(String(r.cilindrada ?? '').replace(/\D/g, ''), 10)
        n.motos.push({ marca: r.marca ?? null, modelo, precio: Number(r.precio) || null, tarjeta: null, cc: Number.isFinite(cc) ? cc : null, codigo: null, actualizado: null })
      }
    })
  }

  async function guardar() {
    setGuardando(true)
    const valor = await guardarConfig(c, { profile, cuenta })
    setGuardando(false)
    if (!valor) { addToast('No se pudo guardar. ¿Sos administrador?', 'error'); return }
    onGuardada(valor)
  }

  const q = busqueda.trim().toLowerCase()
  const indices = c.motos.map((m, i) => i).filter((i) => !q || `${c.motos[i].modelo} ${c.motos[i].codigo ?? ''}`.toLowerCase().includes(q))

  const filaOpcion = (lista, i, o) => (
    <div className="calc-fila" key={i}>
      <input className="corto" inputMode="numeric" aria-label="Cuotas" value={aTexto(o.cuotas)} onChange={(e) => cambiar((n) => { lista(n)[i].cuotas = Math.round(aNumero(e.target.value) ?? 0) })} />
      <span>cuotas · coef.</span>
      <CampoCoef valor={o.recargo_pct} onCambio={(v) => cambiar((n) => { lista(n)[i].recargo_pct = v })} />
      <input className="medio" placeholder="Nombre (opcional)" aria-label="Nombre del plan" value={o.etiqueta ?? ''} onChange={(e) => cambiar((n) => { lista(n)[i].etiqueta = e.target.value || null })} />
      <button className="calc-icono" aria-label="Quitar" onClick={() => cambiar((n) => { lista(n).splice(i, 1) })}><Trash2 size={15} /></button>
    </div>
  )

  return (
    <div className={`calc calc-editor ${movil ? 'calc-movil' : ''}`}>
      <div className="calc-aviso">El coeficiente es por cuánto se multiplica el monto (1,38 = 38 % de recargo; 1 = sin interés). Si lo dejás vacío, esa opción no aparece.</div>

      <section className="calc-panel">
        <div className="calc-panel-cab">
          <h3>Lista de precios ({c.motos.length})</h3>
          <div className="calc-acciones">
            <button className="calc-boton chico" onClick={() => setImportando(true)}><FileSpreadsheet size={14} /> Importar Excel</button>
            {c.motos.length > 0 && <button className="calc-boton secundario chico" onClick={() => exportar(c)}><Download size={14} /> Exportar</button>}
            <button className="calc-boton secundario chico" onClick={importarInventario}>Traer del inventario</button>
          </div>
        </div>
        {c.motos.length > 8 && (
          <label className="calc-buscar">
            <Search size={15} />
            <input placeholder="Buscar moto o código" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setMostrar(POR_PAGINA) }} />
          </label>
        )}
        {c.motos.length > 0 && (
          <div className="calc-fila calc-fila-cab" aria-hidden="true">
            <span className="ancho">Moto</span><span className="cc">cc</span><span className="medio">Contado</span><span className="medio">Tarjeta</span><span className="hueco" />
          </div>
        )}
        {indices.slice(0, mostrar).map((i) => {
          const m = c.motos[i]
          return (
            <div className="calc-fila" key={i}>
              <input value={m.modelo} placeholder="Modelo" aria-label="Modelo" onChange={(e) => cambiar((n) => { n.motos[i].modelo = e.target.value })} />
              <input className="cc" inputMode="numeric" placeholder="cc" aria-label="Cilindrada" value={m.cc ?? ''} onChange={(e) => cambiar((n) => { n.motos[i].cc = aNumero(e.target.value) })} />
              <input className="medio" inputMode="numeric" placeholder="Contado" aria-label="Precio contado" value={miles(m.precio)}
                onChange={(e) => cambiar((n) => { n.motos[i].precio = leerPrecio(e.target.value); n.motos[i].actualizado = hoyLocal() })} />
              <input className="medio" inputMode="numeric" placeholder={miles(precioTarjeta(c, m.precio, null)) || 'Tarjeta'} aria-label="Precio tarjeta" value={miles(m.tarjeta)}
                onChange={(e) => cambiar((n) => { n.motos[i].tarjeta = leerPrecio(e.target.value); n.motos[i].actualizado = hoyLocal() })} />
              <button className="calc-icono" aria-label="Quitar" onClick={() => cambiar((n) => { n.motos.splice(i, 1) })}><Trash2 size={15} /></button>
            </div>
          )
        })}
        {indices.length > mostrar && <button className="calc-link" onClick={() => setMostrar((x) => x + POR_PAGINA)}>Ver más ({indices.length - mostrar})</button>}
        <button className="calc-link" onClick={() => { cambiar((n) => { n.motos.unshift({ modelo: '', precio: null, tarjeta: null, cc: null, codigo: null, marca: null, actualizado: null }) }); setBusqueda('') }}><Plus size={14} /> Agregar moto</button>
      </section>

      <section className="calc-panel">
        <h3>Contado y tarjeta</h3>
        <div className="calc-fila">
          <span className="ancho">Descuento de contado</span>
          <input className="corto" inputMode="decimal" value={aTexto(c.contado.descuento_pct)} onChange={(e) => cambiar((n) => { n.contado.descuento_pct = aNumero(e.target.value) ?? 0 })} />
          <span>%</span>
        </div>
        <div className="calc-fila">
          <span className="ancho">Si una moto no tiene precio de tarjeta, sumarle al contado</span>
          <input className="corto" inputMode="decimal" value={aTexto(c.contado.recargo_tarjeta_pct)} onChange={(e) => cambiar((n) => { n.contado.recargo_tarjeta_pct = aNumero(e.target.value) ?? 0 })} />
          <span>%</span>
        </div>
      </section>

      <section className="calc-panel">
        <h3>Patentamiento según cilindrada</h3>
        {c.patentes.map((p, i) => (
          <div className="calc-fila" key={i}>
            <input placeholder="Nombre (ej: Hasta 130cc)" aria-label="Nombre del tramo" value={p.nombre} onChange={(e) => cambiar((n) => { n.patentes[i].nombre = e.target.value })} />
            <span>hasta</span>
            <input className="corto" inputMode="numeric" placeholder="∞" aria-label="Hasta cilindrada" value={p.hasta_cc ?? ''} onChange={(e) => cambiar((n) => { n.patentes[i].hasta_cc = aNumero(e.target.value) })} />
            <span>cc</span>
            <input className="medio" inputMode="numeric" placeholder="Monto" aria-label="Monto" value={miles(p.monto)} onChange={(e) => cambiar((n) => { n.patentes[i].monto = leerPrecio(e.target.value) ?? 0 })} />
            <span>o</span>
            <input className="corto" inputMode="decimal" placeholder="%" aria-label="Porcentaje del precio" value={aTexto(p.pct)} onChange={(e) => cambiar((n) => { n.patentes[i].pct = aNumero(e.target.value) })} />
            <span>% si vale más de</span>
            <input className="medio" inputMode="numeric" placeholder="—" aria-label="Desde precio" value={miles(p.pct_desde)} onChange={(e) => cambiar((n) => { n.patentes[i].pct_desde = leerPrecio(e.target.value) })} />
            <button className="calc-icono" aria-label="Quitar" onClick={() => cambiar((n) => { n.patentes.splice(i, 1) })}><Trash2 size={15} /></button>
          </div>
        ))}
        <button className="calc-link" onClick={() => cambiar((n) => { n.patentes.push({ nombre: '', hasta_cc: null, monto: 0, pct: null, pct_desde: null }) })}><Plus size={14} /> Agregar tramo</button>
      </section>

      <section className="calc-panel">
        <h3>Casco y sellado</h3>
        {c.cascos.map((k, i) => (
          <div className="calc-fila" key={i}>
            <input placeholder="Ej: 1 casco de operación" aria-label="Casco" value={k.nombre} onChange={(e) => cambiar((n) => { n.cascos[i].nombre = e.target.value })} />
            <input className="medio" inputMode="numeric" placeholder="Monto" aria-label="Monto" value={miles(k.monto)} onChange={(e) => cambiar((n) => { n.cascos[i].monto = leerPrecio(e.target.value) ?? 0 })} />
            <button className="calc-icono" aria-label="Quitar" onClick={() => cambiar((n) => { n.cascos.splice(i, 1) })}><Trash2 size={15} /></button>
          </div>
        ))}
        <button className="calc-link" onClick={() => cambiar((n) => { n.cascos.push({ nombre: '', monto: 0 }) })}><Plus size={14} /> Agregar opción de casco</button>
        <div className="calc-fila">
          <span className="ancho">Sellado (sobre el precio de la moto)</span>
          <input className="corto" inputMode="decimal" value={aTexto(c.sellado_pct)} onChange={(e) => cambiar((n) => { n.sellado_pct = aNumero(e.target.value) ?? 0 })} />
          <span>%</span>
        </div>
      </section>

      {c.tarjetas.map((t, ti) => (
        <section className="calc-panel" key={t.id}>
          <div className="calc-panel-cab">
            <input className="calc-titulo-input" value={t.nombre} onChange={(e) => cambiar((n) => { n.tarjetas[ti].nombre = e.target.value })} />
            <button className="calc-icono" aria-label="Quitar tarjeta" onClick={() => cambiar((n) => { n.tarjetas.splice(ti, 1) })}><Trash2 size={15} /></button>
          </div>
          {t.opciones.map((o, i) => filaOpcion((n) => n.tarjetas[ti].opciones, i, o))}
          <button className="calc-link" onClick={() => cambiar((n) => { n.tarjetas[ti].opciones.push({ cuotas: 1, recargo_pct: null, etiqueta: null }) })}><Plus size={14} /> Agregar cuotas</button>
        </section>
      ))}
      <button className="calc-link" onClick={() => cambiar((n) => { n.tarjetas.push({ id: `tarjeta-${Date.now()}`, nombre: 'Otra tarjeta', opciones: [{ cuotas: 3, recargo_pct: null, etiqueta: null }] }) })}><Plus size={14} /> Agregar tarjeta</button>

      <section className="calc-panel">
        <div className="calc-panel-cab">
          <input className="calc-titulo-input" value={c.credito.nombre} onChange={(e) => cambiar((n) => { n.credito.nombre = e.target.value })} />
        </div>
        <div className="calc-fila">
          <span>Anticipo mínimo</span>
          <input className="corto" inputMode="decimal" value={aTexto(c.credito.anticipo_min_pct)} onChange={(e) => cambiar((n) => { n.credito.anticipo_min_pct = aNumero(e.target.value) ?? 0 })} />
          <span>% · gastos de otorgamiento</span>
          <input className="corto" inputMode="decimal" value={aTexto(c.credito.gastos_pct)} onChange={(e) => cambiar((n) => { n.credito.gastos_pct = aNumero(e.target.value) ?? 0 })} />
          <span>%</span>
        </div>
        {c.credito.opciones.map((o, i) => filaOpcion((n) => n.credito.opciones, i, o))}
        <button className="calc-link" onClick={() => cambiar((n) => { n.credito.opciones.push({ cuotas: 12, recargo_pct: null, etiqueta: null }) })}><Plus size={14} /> Agregar cuotas</button>
      </section>

      <section className="calc-panel">
        <h3>Otros gastos que se pueden sumar</h3>
        {[['formulario', 'Formulario'], ['flete', 'Flete / alistamiento']].map(([k, t]) => (
          <div className="calc-fila" key={k}>
            <span className="ancho">{t}</span>
            <input className="medio" inputMode="numeric" placeholder="0" value={miles(c.extras[k])}
              onChange={(e) => cambiar((n) => { n.extras[k] = leerPrecio(e.target.value) ?? 0 })} />
          </div>
        ))}
        <div className="calc-fila">
          <span className="ancho">Validez del presupuesto</span>
          <input className="corto" inputMode="numeric" value={aTexto(c.validez_dias)} onChange={(e) => cambiar((n) => { n.validez_dias = Math.max(1, Math.round(aNumero(e.target.value) ?? 1)) })} />
          <span>días</span>
        </div>
      </section>

      <div className="calc-acciones fijas">
        <button className="calc-boton secundario" onClick={onCancelar} disabled={guardando}>Cancelar</button>
        <button className="calc-boton" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>

      {importando && (
        <ImportarLista motos={c.motos} onCerrar={() => setImportando(false)}
          onAplicar={async (motos, cantidad) => { cambiar((n) => { n.motos = motos }); addToast(`${cantidad} cambios listos: tocá Guardar para que queden`, 'success'); return true }} />
      )}
    </div>
  )
}

// Campo de coeficiente: se escribe libre ("1,38") y se guarda como recargo al salir.
function CampoCoef({ valor, onCambio }) {
  const [t, setT] = useState(aCoef(valor))
  useEffect(() => { setT(aCoef(valor)) }, [valor])
  return (
    <input className="corto" inputMode="decimal" placeholder="—" aria-label="Coeficiente" value={t}
      onChange={(e) => setT(e.target.value)} onBlur={() => onCambio(t.trim() === '' ? null : dePct(t))} />
  )
}
