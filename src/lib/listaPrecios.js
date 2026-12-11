// Lista de precios de la calculadora: importar el Excel que mandan proveedores y concesionarias,
// ver qué cambió y aplicarlo de una, y exportar la lista con todas las cuotas.
// Funciones puras (sin red ni DOM) para poder probarlas con Vitest.

// "1.972.500", "$ 1,972,500.00", "1972500,5", 1972500 → número. Vacío o texto → null.
export function numero(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v ?? '').replace(/[^\d.,-]/g, '')
  if (!/\d/.test(s)) return null
  const ultimoPunto = s.lastIndexOf('.')
  const ultimaComa = s.lastIndexOf(',')
  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    // El separador que aparece último es el decimal.
    s = ultimaComa > ultimoPunto ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (ultimaComa >= 0) {
    // "1,5" decimal; "1,972,500" miles.
    s = /,\d{3}(,|$)/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  } else if ((s.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(s)) {
    s = s.replace(/\./g, '')
  }
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : null
}

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
const plano = (s) => sinAcentos(s).toLowerCase().replace(/[^a-z0-9%$]+/g, ' ').trim()

// Cilindrada desde "110 CC", "150cc", "CRONO 110 FULL" → 110.
export function cilindrada(v, nombre = '') {
  const directo = numero(typeof v === 'number' ? v : String(v ?? '').match(/\d{2,4}/)?.[0])
  if (directo && directo >= 40 && directo <= 2000) return Math.round(directo)
  const m = String(nombre ?? '').match(/(?:^|\D)(\d{2,4})\s*(?:cc)?(?=\D|$)/gi) ?? []
  for (const x of m) {
    const n = Number(x.replace(/\D/g, ''))
    if (n >= 50 && n <= 1500) return n
  }
  return null
}

const SIGLAS = /^(xr|cb|glh|xtz|dlx|led|tvs|s2|nx|abs|fz|ii|iii|vs|gt|cbs|rt|ad|mt|nk|sr|rr|d\/t|t\/t|a|r|cc|ns|rx|crf|klx|kx|ybr|ttr|xt|cg|gn|ax|dt|trk|tnt|cf|sx|exc)$/i
// "KELLER CRONO FULL 110 A D/T" → "Keller Crono Full 110 A D/T".
export function nombreLindo(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ').split(' ').map((p) => {
    if (!p) return p
    if (SIGLAS.test(p) || /\d/.test(p) || (p.length <= 2 && /^[A-Z]+$/.test(p) && !/^(DE|LA|EL|CON|SIN)$/.test(p))) return p.toUpperCase()
    return p[0].toUpperCase() + p.slice(1).toLowerCase()
  }).join(' ')
}

const RELLENO = new Set(['moto', 'motocicleta', 'ciclomotor', '0km', 'okm', 'nueva', 'nuevo', 'de', 'la', 'el'])
// Clave para reconocer la misma moto aunque venga escrita distinto ("Keller Crono 110 Full" = "KELLER CRONO FULL 110").
export function claveMoto(marca, modelo) {
  const m = plano(marca)
  let t = plano(modelo)
  if (m && !t.startsWith(m)) t = `${m} ${t}`
  return t.split(' ').filter((p) => p && !RELLENO.has(p)).sort().join(' ')
}

// ---------- Detección de columnas ----------

const CAMPOS = {
  codigo: [/^(cod|codigo|cod art|cod\.? articulo|sku|id|item|articulo n|nro|numero)$/],
  modelo: [/(articulo|descripcion|producto|detalle|nombre)/, /modelo/],
  marca: [/^marca/],
  cc: [/(cilindrada|^cc$|^cc |subrubro)/],
  contado: [/(contado|efectivo|precio final|pvp|precio publico|p publico)/],
  tarjeta: [/(tarjeta|financiado|financiacion|precio lista|^lista)/],
  costo: [/(costo|neto|mayorista|precio compra)/],
  precio: [/(precio|importe|valor|^\$$|^\$ )/],
}
// Encabezados que parecen precio pero no lo son.
const NO_ES_PRECIO = /(fch|fecha|%|porcentaje|margen|coef|stock|cant)/

export const NOMBRES_CAMPO = {
  codigo: 'Código', marca: 'Marca', modelo: 'Modelo / artículo', cc: 'Cilindrada', contado: 'Precio contado', tarjeta: 'Precio tarjeta / financiado', costo: 'Costo',
}

// Busca la fila de encabezados (en las primeras 20) y qué columna es cada cosa.
export function detectarColumnas(filas) {
  let mejor = { fila: -1, puntos: 0 }
  for (let r = 0; r < Math.min(filas.length, 20); r++) {
    const celdas = (filas[r] ?? []).map(plano)
    const puntos = Object.values(CAMPOS).filter((rs) => celdas.some((c) => c && rs.some((re) => re.test(c)))).length
    if (puntos > mejor.puntos) mejor = { fila: r, puntos }
  }
  const columnas = { codigo: null, marca: null, modelo: null, cc: null, contado: null, tarjeta: null, costo: null }
  if (mejor.puntos < 2) return { fila_encabezado: -1, columnas, dudas: [] }
  const enc = (filas[mejor.fila] ?? []).map(plano)
  const usadas = new Set()
  const dudas = []
  const esPrecio = (campo) => ['contado', 'tarjeta', 'costo', 'precio'].includes(campo)
  const buscar = (campo) => {
    for (const re of CAMPOS[campo]) {
      const candidatas = enc.map((c, j) => j).filter((j) => enc[j] && !usadas.has(j) && re.test(enc[j]) && (!esPrecio(campo) || !NO_ES_PRECIO.test(enc[j])))
      if (!candidatas.length) continue
      // Si hay varias (por ejemplo "$ Contado" del sistema y "contado" de la planilla), gana la que se llama exactamente así
      // y se avisa para que la persona confirme cuál es.
      const exacta = candidatas.find((j) => enc[j] === campo)
      const i = exacta ?? candidatas[0]
      if (esPrecio(campo) && candidatas.length > 1) dudas.push(campo)
      usadas.add(i)
      return i
    }
    return null
  }
  for (const campo of ['codigo', 'marca', 'modelo', 'cc', 'contado', 'tarjeta', 'costo']) columnas[campo] = buscar(campo)
  // Si no hay una columna que diga "contado", la primera que diga "precio" se toma como contado.
  if (columnas.contado == null && columnas.tarjeta == null) columnas.contado = buscar('precio')
  return { fila_encabezado: mejor.fila, columnas, dudas }
}

// Lee las motos de la hoja con las columnas elegidas.
//   margen_pct: si el precio sale del costo, cuánto se le suma.
export function leerLista(filas, { fila_encabezado, columnas, margen_pct = 0 }) {
  const c = columnas ?? {}
  const celda = (fila, k) => (c[k] == null ? null : fila[c[k]])
  const vistas = new Map()
  for (let r = Math.max(0, fila_encabezado + 1); r < filas.length; r++) {
    const fila = filas[r] ?? []
    const marca = String(celda(fila, 'marca') ?? '').trim()
    const modeloCrudo = String(celda(fila, 'modelo') ?? '').trim()
    if (!/[a-z]/i.test(modeloCrudo)) continue // vacía, total o subtotal
    const costo = numero(celda(fila, 'costo'))
    let contado = numero(celda(fila, 'contado'))
    const tarjeta = numero(celda(fila, 'tarjeta'))
    if ((!contado || contado <= 0) && costo > 0 && c.contado == null) contado = Math.round(costo * (1 + (Number(margen_pct) || 0) / 100))
    // Menos de $1.000 no es el precio de una moto (cantidades, porcentajes, tasas).
    const precio = contado >= 1000 ? Math.round(contado) : null
    const precioTarjeta = tarjeta >= 1000 ? Math.round(tarjeta) : null
    if (!precio && !precioTarjeta) continue
    const marcaLinda = nombreLindo(marca)
    let modelo = nombreLindo(modeloCrudo)
    if (marcaLinda && !plano(modelo).startsWith(plano(marcaLinda))) modelo = `${marcaLinda} ${modelo}`
    const codigoCrudo = celda(fila, 'codigo')
    const codigo = codigoCrudo == null || codigoCrudo === '' ? null : String(codigoCrudo).trim().replace(/\.0$/, '')
    const item = {
      codigo, marca: marcaLinda || null, modelo, cc: cilindrada(celda(fila, 'cc'), modeloCrudo), precio, tarjeta: precioTarjeta,
    }
    // Si la misma moto aparece dos veces, vale la última fila.
    vistas.set(codigo ? `#${codigo}` : claveMoto(item.marca, item.modelo), item)
  }
  return [...vistas.values()]
}

// Compara la lista nueva con la que ya está cargada.
//   → [{ estado: 'nueva' | 'cambia' | 'igual', nuevo, actual, indice }]
export function compararListas(actuales, nuevos) {
  const porCodigo = new Map()
  const porClave = new Map()
  actuales.forEach((m, i) => {
    if (m.codigo) porCodigo.set(String(m.codigo), i)
    porClave.set(claveMoto(m.marca, m.modelo), i)
  })
  return nuevos.map((n) => {
    let i = n.codigo != null ? porCodigo.get(String(n.codigo)) : undefined
    if (i === undefined) i = porClave.get(claveMoto(n.marca, n.modelo))
    if (i === undefined) return { estado: 'nueva', nuevo: n, actual: null, indice: null }
    const a = actuales[i]
    const cambiaContado = n.precio != null && n.precio !== a.precio
    const cambiaTarjeta = n.tarjeta != null && n.tarjeta !== a.tarjeta
    return { estado: cambiaContado || cambiaTarjeta ? 'cambia' : 'igual', nuevo: n, actual: a, indice: i }
  })
}

// Diferencia en % entre el precio viejo y el nuevo (para mostrar "+8,5 %").
export function variacion(antes, despues) {
  if (!antes || !despues) return null
  return Math.round(((despues - antes) / antes) * 1000) / 10
}

// Aplica las filas elegidas a la lista actual y devuelve la lista nueva (no toca la original).
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export function aplicarCambios(actuales, filas, fecha = hoyLocal()) {
  const motos = actuales.map((m) => ({ ...m }))
  for (const f of filas) {
    const n = f.nuevo
    if (f.estado === 'nueva') {
      motos.push({ codigo: n.codigo, marca: n.marca, modelo: n.modelo, cc: n.cc, precio: n.precio, tarjeta: n.tarjeta, actualizado: fecha })
    } else if (f.estado === 'cambia' && f.indice != null) {
      const m = motos[f.indice]
      if (n.precio != null) m.precio = n.precio
      if (n.tarjeta != null) m.tarjeta = n.tarjeta
      if (!m.codigo && n.codigo) m.codigo = n.codigo
      if (!m.cc && n.cc) m.cc = n.cc
      if (!m.marca && n.marca) m.marca = n.marca
      m.actualizado = fecha
    }
  }
  return motos
}
