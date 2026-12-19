// Calculadora de precios: lista de motos, planes de pago y presupuesto listo para mandar por WhatsApp.
// Hace lo mismo que la planilla de las concesionarias: moto + patentamiento según cilindrada + casco + sellado,
// precio de contado y precio de tarjeta, y cada plan con su coeficiente.
// La configuración vive en crm_config (clave 'calculadora') y solo la cambia un admin.

export const CLAVE_CONFIG = 'calculadora'

// Estructura inicial: los planes existen pero sin recargo cargado, así no se cotiza con números inventados.
export const CONFIG_INICIAL = {
  motos: [],
  contado: { descuento_pct: 0, recargo_tarjeta_pct: 0 },
  tarjetas: [
    { id: 'naranja', nombre: 'Naranja', opciones: [3, 6, 12].map((cuotas) => ({ cuotas, recargo_pct: null })) },
    { id: 'bancarias', nombre: 'Visa / Mastercard bancarias', opciones: [3, 6, 12, 18].map((cuotas) => ({ cuotas, recargo_pct: null })) },
  ],
  credito: {
    nombre: 'Crédito con DNI',
    anticipo_min_pct: 0,
    gastos_pct: 0,
    opciones: [6, 12, 18, 24].map((cuotas) => ({ cuotas, recargo_pct: null })),
  },
  // Patentamiento por cilindrada (hasta_cc vacío = de ahí para arriba). Si la moto vale más de `pct_desde`, se cobra `pct` % del precio.
  patentes: [],
  cascos: [],
  sellado_pct: 0,
  extras: { formulario: 0, flete: 0 },
  validez_dias: 1,
}

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const pct = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const texto = (v) => { const s = String(v ?? '').trim(); return s || null }

// Une lo guardado con la estructura inicial (por si falta algo o viene de una versión vieja).
export function normalizarConfig(guardada) {
  const g = guardada && typeof guardada === 'object' ? guardada : {}
  const opciones = (lista) => (Array.isArray(lista) ? lista : [])
    .map((o) => ({ cuotas: Math.round(num(o?.cuotas) ?? 0), recargo_pct: pct(o?.recargo_pct), etiqueta: texto(o?.etiqueta) }))
    .filter((o) => o.cuotas >= 1)
    .sort((a, b) => a.cuotas - b.cuotas || String(a.etiqueta ?? '').localeCompare(String(b.etiqueta ?? '')))
  // Versiones viejas guardaban un patentamiento fijo en extras.
  const patenteVieja = num(g.extras?.patentamiento)
  const patentes = Array.isArray(g.patentes)
    ? g.patentes.map((p) => ({ nombre: texto(p?.nombre) ?? '', hasta_cc: num(p?.hasta_cc), monto: num(p?.monto) ?? 0, pct: pct(p?.pct), pct_desde: num(p?.pct_desde) }))
      .sort((a, b) => (a.hasta_cc ?? Infinity) - (b.hasta_cc ?? Infinity))
    : patenteVieja ? [{ nombre: 'Patentamiento', hasta_cc: null, monto: patenteVieja, pct: null, pct_desde: null }] : []
  return {
    motos: (Array.isArray(g.motos) ? g.motos : [])
      .map((m) => ({
        codigo: texto(m?.codigo),
        marca: texto(m?.marca),
        modelo: String(m?.modelo ?? '').trim(),
        cc: num(m?.cc),
        precio: num(m?.precio),
        tarjeta: num(m?.tarjeta),
        actualizado: texto(m?.actualizado),
      }))
      .filter((m) => m.modelo),
    contado: { descuento_pct: pct(g.contado?.descuento_pct) ?? 0, recargo_tarjeta_pct: pct(g.contado?.recargo_tarjeta_pct) ?? 0 },
    tarjetas: (Array.isArray(g.tarjetas) ? g.tarjetas : CONFIG_INICIAL.tarjetas).map((t, i) => ({
      id: String(t?.id || `tarjeta-${i}`),
      nombre: String(t?.nombre || 'Tarjeta').trim(),
      opciones: opciones(t?.opciones),
    })),
    credito: {
      nombre: String(g.credito?.nombre || CONFIG_INICIAL.credito.nombre),
      anticipo_min_pct: pct(g.credito?.anticipo_min_pct) ?? 0,
      gastos_pct: pct(g.credito?.gastos_pct) ?? 0,
      opciones: g.credito ? opciones(g.credito.opciones) : CONFIG_INICIAL.credito.opciones,
    },
    patentes,
    cascos: (Array.isArray(g.cascos) ? g.cascos : []).map((c) => ({ nombre: String(c?.nombre ?? '').trim(), monto: num(c?.monto) ?? 0 })).filter((c) => c.nombre),
    sellado_pct: pct(g.sellado_pct) ?? 0,
    extras: { formulario: num(g.extras?.formulario) ?? 0, flete: num(g.extras?.flete) ?? 0 },
    validez_dias: Math.max(1, Math.round(num(g.validez_dias) ?? 1)),
    actualizado_at: g.actualizado_at ?? null,
    actualizado_por: g.actualizado_por ?? null,
  }
}

export const redondear = (n) => Math.ceil(n / 100) * 100

// Tramo de patentamiento que le corresponde a una cilindrada (null si no hay tramos o no se sabe la cilindrada).
export function tramoPatente(config, cc) {
  const ts = config?.patentes ?? []
  if (!ts.length) return null
  if (!cc) return ts.length === 1 ? 0 : null
  const i = ts.findIndex((t) => t.hasta_cc == null || cc <= t.hasta_cc)
  return i >= 0 ? i : ts.length - 1
}

export function montoPatente(config, indice, precioMoto) {
  const t = config?.patentes?.[indice]
  if (!t) return 0
  if (t.pct && t.pct_desde && precioMoto > t.pct_desde) return Math.round((precioMoto * t.pct) / 100)
  return t.monto ?? 0
}

export function totalOtros(config) {
  const e = config?.extras ?? {}
  return (num(e.formulario) ?? 0) + (num(e.flete) ?? 0)
}

// Precio de tarjeta de una moto: el cargado o, si no hay, el contado más el recargo general.
export function precioTarjeta(config, precio, tarjeta) {
  if (tarjeta > 0) return tarjeta
  if (!(precio > 0)) return null
  return Math.round(precio * (1 + (config?.contado?.recargo_tarjeta_pct ?? 0) / 100))
}

const claveOpcion = (id, o) => `${id}-${o.etiqueta ?? o.cuotas}`
// "Plan Z · 3 cuotas"; si la etiqueta ya dice lo mismo ("3 cuotas", "una cuota") se muestra una sola vez.
const etiquetaUtil = (o) => {
  const e = String(o?.etiqueta || '').trim()
  return /^(\d+|una?)\s+cuotas?$/i.test(e) ? '' : e
}
export const nombreOpcion = (o) => {
  const base = o.cuotas === 1 ? '1 pago' : `${o.cuotas} cuotas`
  return etiquetaUtil(o) ? `${etiquetaUtil(o)} · ${base}` : base
}

// Cotiza una moto con todos los planes que tienen recargo cargado.
//   precio: precio de contado de la moto · tarjeta: precio de tarjeta/financiado (si no, se calcula)
//   anticipo: lo que entrega el cliente (se descuenta antes de financiar)
//   patente: índice del tramo de patentamiento (null = sin patente) · casco: índice del casco (null = ninguno)
//   sellado: suma el sellado · otros: suma formulario y flete
export function cotizar(config, { precio, tarjeta = null, anticipo = 0, patente = null, casco = null, sellado = false, otros = false }) {
  const P = num(precio)
  if (!P || P <= 0) return null
  const desc = config.contado?.descuento_pct ?? 0
  const motoContado = Math.round(P * (1 - desc / 100))
  const motoTarjeta = precioTarjeta(config, P, num(tarjeta))
  const pat = patente == null ? 0 : montoPatente(config, patente, motoTarjeta)
  const cas = casco == null ? 0 : (config.cascos?.[casco]?.monto ?? 0)
  const otr = otros ? totalOtros(config) : 0
  const sp = sellado ? (config.sellado_pct ?? 0) / 100 : 0
  const selladoContado = Math.round(motoContado * sp)
  const selladoTarjeta = Math.round(motoTarjeta * sp)
  const gastos = pat + cas + otr
  const totalContado = motoContado + gastos + selladoContado
  const totalTarjeta = motoTarjeta + gastos + selladoTarjeta
  const A = Math.min(Math.max(num(anticipo) ?? 0, 0), totalTarjeta)
  const aFinanciar = totalTarjeta - A

  const plan = (id, opciones, monto) => opciones
    .filter((o) => o.recargo_pct != null)
    .map((o) => {
      // Como la planilla: el cupón es el monto por el coeficiente (redondeado hacia arriba) y la cuota, el cupón dividido.
      const total = Math.ceil(Math.round(monto * (1 + o.recargo_pct / 100) * 100) / 100)
      const cuota = Math.ceil(total / o.cuotas)
      return { clave: claveOpcion(id, o), cuotas: o.cuotas, etiqueta: o.etiqueta, recargo_pct: o.recargo_pct, cuota, total }
    })

  const tarjetas = config.tarjetas
    .map((t) => ({ id: t.id, nombre: t.nombre, opciones: aFinanciar > 0 ? plan(t.id, t.opciones, aFinanciar) : [] }))
    .filter((t) => t.opciones.length)

  const c = config.credito
  const anticipoMin = Math.ceil((totalTarjeta * (c.anticipo_min_pct ?? 0)) / 100)
  const creditoMonto = aFinanciar * (1 + (c.gastos_pct ?? 0) / 100)
  const credito = {
    nombre: c.nombre,
    anticipo_min: anticipoMin,
    falta_anticipo: A < anticipoMin ? anticipoMin - A : 0,
    gastos_pct: c.gastos_pct ?? 0,
    opciones: aFinanciar > 0 && A >= anticipoMin ? plan('credito', c.opciones, creditoMonto) : [],
  }

  return {
    precio: P,
    gastos: { patente: pat, casco: cas, otros: otr, selladoContado, selladoTarjeta },
    anticipo: A,
    aFinanciar,
    contado: { moto: motoContado, precio: totalContado, descuento_pct: desc },
    tarjeta: { moto: motoTarjeta, total: totalTarjeta },
    tarjetas,
    credito,
  }
}

export const pesos = (n) => `$${Math.round(n).toLocaleString('es-AR')}`

// ¿Hay algo para cotizar además del contado?
export function planesCargados(config) {
  return config.tarjetas.some((t) => t.opciones.some((o) => o.recargo_pct != null))
    || config.credito.opciones.some((o) => o.recargo_pct != null)
}

// Texto del presupuesto para WhatsApp. `elegidas` es un Set de claves ("contado", "naranja-6", "credito-12"); vacío = todo.
export function textoPresupuesto({ cot, modelo, cliente, vendedor, validezDias = 1, elegidas, hoy = new Date() }) {
  if (!cot) return ''
  const incluye = (k) => !elegidas || elegidas.size === 0 || elegidas.has(k)
  const primero = (x) => {
    const p = String(x ?? '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/)[0] || ''
    return p.length < 2 || /^sin$/i.test(p) ? '' : p[0].toUpperCase() + p.slice(1).toLowerCase()
  }
  const nombre = primero(cliente)
  const yo = primero(vendedor)
  const l = []
  l.push(`¡Hola${nombre ? ' ' + nombre : ''}! Te paso el presupuesto${yo ? `, soy ${yo} de MotoBox Córdoba` : ' de MotoBox Córdoba'} 🏍️`)
  l.push('')
  l.push(`*${modelo || 'Moto 0 km'}*`)
  const incluidos = [
    cot.gastos.patente > 0 && 'patentamiento',
    cot.gastos.casco > 0 && 'casco',
    (cot.gastos.selladoContado > 0 || cot.gastos.selladoTarjeta > 0) && 'sellado',
    cot.gastos.otros > 0 && 'formulario y flete',
  ].filter(Boolean)
  if (incluidos.length) l.push(`(precio final con ${incluidos.length > 1 ? `${incluidos.slice(0, -1).join(', ')} y ${incluidos.at(-1)}` : incluidos[0]})`)
  l.push('')
  if (incluye('contado')) l.push(`💵 *Contado:* ${pesos(cot.contado.precio)}`)
  if (cot.anticipo > 0) l.push(`📥 *Entregando:* ${pesos(cot.anticipo)}`)
  for (const t of cot.tarjetas) {
    const ops = t.opciones.filter((o) => incluye(o.clave))
    if (!ops.length) continue
    l.push('')
    l.push(`💳 *${t.nombre}*`)
    for (const o of ops) l.push(`• ${etiquetaUtil(o) ? `${etiquetaUtil(o)}: ` : ''}${o.cuotas === 1 ? `1 pago de ${pesos(o.cuota)}` : `${o.cuotas} cuotas de ${pesos(o.cuota)}`}`)
  }
  const cr = cot.credito.opciones.filter((o) => incluye(o.clave))
  if (cr.length) {
    l.push('')
    l.push(`🪪 *${cot.credito.nombre}* (solo con tu DNI)`)
    for (const o of cr) l.push(`• ${o.cuotas} cuotas de ${pesos(o.cuota)}`)
  }
  const hasta = new Date(hoy)
  hasta.setDate(hasta.getDate() + Math.max(1, validezDias) - 1)
  l.push('')
  l.push(validezDias <= 1
    ? `Precios válidos por hoy, ${hasta.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}.`
    : `Precios válidos hasta el ${hasta.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}.`)
  l.push('📍 Santa Rosa 4227 – Complejo BoxPoint. ¿Te la reservo?')
  return l.join('\n')
}

// Elige la moto de la lista que mejor coincide con lo que pidió el lead.
export function motoParaLead(config, modeloInteres) {
  const q = String(modeloInteres ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2)
  if (!q.length) return null
  let mejor = null
  let puntos = 0
  for (const m of config.motos) {
    const nombre = m.modelo.toLowerCase()
    const p = q.filter((w) => nombre.includes(w)).length
    if (p > puntos) { mejor = m; puntos = p }
  }
  return mejor
}

// Hojas para exportar la lista de precios a Excel: la lista (con la cuota de cada plan, solo la moto)
// y los planes con su coeficiente. La hoja "Lista de precios" se puede volver a importar tal cual.
export function hojasParaExportar(config) {
  const planes = []
  for (const t of config.tarjetas) for (const o of t.opciones) if (o.recargo_pct != null) planes.push({ grupo: t.nombre, id: t.id, o })
  for (const o of config.credito.opciones) if (o.recargo_pct != null) planes.push({ grupo: config.credito.nombre, id: 'credito', o, credito: true })
  const encabezado = ['Código', 'Marca', 'Modelo', 'Cilindrada', 'Precio contado', 'Precio tarjeta', 'Patentamiento', 'Actualizado',
    ...planes.map((p) => `${p.grupo} ${nombreOpcion(p.o)} (cuota)`)]
  const motos = [...config.motos].sort((a, b) => String(a.marca ?? a.modelo).localeCompare(String(b.marca ?? b.modelo)) || a.modelo.localeCompare(b.modelo))
  const filas = motos.map((m) => {
    const tarjeta = precioTarjeta(config, m.precio, m.tarjeta)
    const t = tramoPatente(config, m.cc)
    return [
      m.codigo ?? '', m.marca ?? '', m.modelo, m.cc ?? '', m.precio ?? '', tarjeta ?? '',
      t == null ? '' : montoPatente(config, t, tarjeta ?? 0), m.actualizado ?? '',
      ...planes.map((p) => {
        if (!tarjeta) return ''
        const monto = p.credito ? tarjeta * (1 + (config.credito.gastos_pct ?? 0) / 100) : tarjeta
        return Math.ceil(Math.ceil(Math.round(monto * (1 + p.o.recargo_pct / 100) * 100) / 100) / p.o.cuotas)
      }),
    ]
  })
  const coeficientes = [['Plan', 'Opción', 'Cuotas', 'Coeficiente', 'Recargo %'],
    ...planes.map((p) => [p.grupo, p.o.etiqueta ?? '', p.o.cuotas, Math.round((1 + p.o.recargo_pct / 100) * 10000) / 10000, p.o.recargo_pct])]
  return [
    { nombre: 'Lista de precios', filas: [encabezado, ...filas], anchos: [10, 14, 38, 10, 15, 15, 14, 12, ...planes.map(() => 16)] },
    { nombre: 'Planes', filas: coeficientes, anchos: [24, 12, 8, 12, 10] },
  ]
}
