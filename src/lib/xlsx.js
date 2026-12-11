// Leer y crear planillas de Excel (.xlsx) y .csv sin librerías.
// Un .xlsx es un zip con XML adentro: acá se lee solo lo necesario (hojas, textos y números)
// y se escribe un archivo simple (encabezado en negrita, números con separador de miles).

// ---------- Lectura ----------

const decoder = new TextDecoder()

async function inflar(bytes) {
  const ds = new DecompressionStream('deflate-raw')
  const stream = new Blob([bytes]).stream().pipeThrough(ds)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

// Devuelve { 'xl/workbook.xml': Uint8Array, ... } con los archivos del zip que pide `quiero`.
async function leerZip(buffer, quiero) {
  const b = new Uint8Array(buffer)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let fin = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fin = i; break }
  }
  if (fin < 0) throw new Error('El archivo no es un Excel válido (.xlsx).')
  const total = v.getUint16(fin + 10, true)
  let p = v.getUint32(fin + 16, true)
  const archivos = {}
  for (let n = 0; n < total; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break
    const metodo = v.getUint16(p + 10, true)
    const comprimido = v.getUint32(p + 20, true)
    const largoNombre = v.getUint16(p + 28, true)
    const largoExtra = v.getUint16(p + 30, true)
    const largoComentario = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const nombre = decoder.decode(b.subarray(p + 46, p + 46 + largoNombre))
    p += 46 + largoNombre + largoExtra + largoComentario
    if (!quiero(nombre)) continue
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const datos = b.subarray(inicio, inicio + comprimido)
    if (metodo === 0) archivos[nombre] = datos
    else if (metodo === 8) archivos[nombre] = await inflar(datos)
  }
  return archivos
}

const entidades = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const desescapar = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  return entidades[e] ?? m
})
const atributo = (tag, nombre) => {
  const m = tag.match(new RegExp(`\\s${nombre}="([^"]*)"`))
  return m ? desescapar(m[1]) : null
}
// Texto de un <si> o <is>: junta todos los <t> (los textos con formato vienen partidos en varios).
// Excel guarda algunos caracteres como _x000D_ (salto de línea); se convierten y se recortan los espacios de los bordes.
const caracteresExcel = (t) => t.replace(/_x([0-9a-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/[\r\n]+/g, ' ').trim()
const textoDe = (xml) => caracteresExcel(desescapar([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')))

function columnaANumero(ref) {
  const letras = ref.match(/^[A-Z]+/)?.[0] ?? 'A'
  let n = 0
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

function leerHoja(xml, textos) {
  const filas = []
  for (const fm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(atributo(fm[1], 'r')) - 1
    const fila = []
    for (const cm of fm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = atributo(cm[1], 'r')
      const tipo = atributo(cm[1], 't')
      const cuerpo = cm[2] ?? ''
      const col = ref ? columnaANumero(ref) : fila.length
      const valor = cuerpo.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      let x = null
      if (tipo === 's') x = textos[Number(valor)] ?? null
      else if (tipo === 'inlineStr') x = textoDe(cuerpo)
      else if (tipo === 'str' || tipo === 'e') x = valor != null ? desescapar(valor) : null
      else if (tipo === 'b') x = valor === '1'
      else if (valor != null) { const n = Number(valor); x = Number.isFinite(n) ? n : desescapar(valor) }
      fila[col] = x
    }
    filas[Number.isFinite(r) && r >= 0 ? r : filas.length] = fila
  }
  return Array.from(filas, (f) => Array.from(f ?? [], (x) => (x === undefined ? null : x)))
}

// Lee un .xlsx y devuelve [{ nombre, filas: [[valor, ...], ...] }] (las celdas vacías quedan en null).
export async function leerXlsx(buffer) {
  const archivos = await leerZip(buffer, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels'
    || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(n))
  const libro = archivos['xl/workbook.xml'] ? decoder.decode(archivos['xl/workbook.xml']) : null
  if (!libro) throw new Error('El archivo no es un Excel válido (.xlsx).')
  const rels = archivos['xl/_rels/workbook.xml.rels'] ? decoder.decode(archivos['xl/_rels/workbook.xml.rels']) : ''
  const destinos = Object.fromEntries([...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)]
    .map((m) => [atributo(m[1], 'Id'), atributo(m[1], 'Target')]))
  const ss = archivos['xl/sharedStrings.xml'] ? decoder.decode(archivos['xl/sharedStrings.xml']) : ''
  const textos = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]))
  const hojas = []
  for (const m of libro.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const nombre = atributo(m[1], 'name') ?? `Hoja ${hojas.length + 1}`
    const id = atributo(m[1], 'r:id')
    let destino = destinos[id] ?? `worksheets/sheet${hojas.length + 1}.xml`
    destino = destino.replace(/^\/?xl\//, '').replace(/^\//, '')
    const xml = archivos[`xl/${destino}`]
    hojas.push({ nombre, filas: xml ? leerHoja(decoder.decode(xml), textos) : [] })
  }
  return hojas
}

// CSV con coma, punto y coma o tabulador (Excel en castellano exporta con punto y coma).
export function leerCsv(texto) {
  const limpio = texto.replace(/^﻿/, '')
  const primera = limpio.split(/\r?\n/, 1)[0] ?? ''
  const sep = [';', '\t', ','].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0]
  const filas = []
  let fila = []
  let celda = ''
  let comillas = false
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i]
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { celda += '"'; i++ }
      else if (c === '"') comillas = false
      else celda += c
    } else if (c === '"') comillas = true
    else if (c === sep) { fila.push(celda); celda = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++
      fila.push(celda); filas.push(fila); fila = []; celda = ''
    } else celda += c
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila) }
  return [{ nombre: 'CSV', filas: filas.map((f) => f.map((x) => (x.trim() === '' ? null : x.trim()))) }]
}

// Lee un archivo (File o Blob con nombre) .xlsx o .csv.
export async function leerPlanilla(archivo) {
  const nombre = String(archivo?.name ?? '').toLowerCase()
  if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) return leerCsv(await archivo.text())
  if (nombre.endsWith('.xls')) throw new Error('Ese es el formato viejo de Excel (.xls). Abrilo en Excel y guardalo como .xlsx.')
  return leerXlsx(await archivo.arrayBuffer())
}

// ---------- Escritura ----------

const encoder = new TextEncoder()
const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

const TABLA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// Zip sin comprimir (alcanza para una lista de precios y no necesita librerías).
function crearZip(archivos) {
  const partes = []
  const central = []
  let offset = 0
  for (const [nombre, contenido] of archivos) {
    const n = encoder.encode(nombre)
    const d = typeof contenido === 'string' ? encoder.encode(contenido) : contenido
    const crc = crc32(d)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true)
    local.setUint32(14, crc, true); local.setUint32(18, d.length, true); local.setUint32(22, d.length, true)
    local.setUint16(26, n.length, true)
    partes.push(new Uint8Array(local.buffer), n, d)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true)
    cd.setUint32(16, crc, true); cd.setUint32(20, d.length, true); cd.setUint32(24, d.length, true)
    cd.setUint16(28, n.length, true); cd.setUint32(42, offset, true)
    central.push(new Uint8Array(cd.buffer), n)
    offset += 30 + n.length + d.length
  }
  const tamCentral = central.reduce((s, x) => s + x.length, 0)
  const fin = new DataView(new ArrayBuffer(22))
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true)
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true)
  const todo = [...partes, ...central, new Uint8Array(fin.buffer)]
  const out = new Uint8Array(todo.reduce((s, x) => s + x.length, 0))
  let p = 0
  for (const x of todo) { out.set(x, p); p += x.length }
  return out
}

const letraColumna = (i) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }

function xmlHoja(filas, anchos) {
  const cols = anchos?.length ? `<cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  const cuerpo = filas.map((fila, r) => `<row r="${r + 1}">${fila.map((x, c) => {
    if (x == null || x === '') return ''
    const ref = `${letraColumna(c)}${r + 1}`
    const estilo = r === 0 ? 1 : typeof x === 'number' ? (Number.isInteger(x) ? 2 : 3) : 0
    if (typeof x === 'number' && Number.isFinite(x)) return `<c r="${ref}" s="${estilo}"><v>${x}</v></c>`
    return `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${escapar(x)}</t></is></c>`
  }).join('')}</row>`).join('')
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `${cols}<sheetData>${cuerpo}</sheetData></worksheet>`
}

// hojas: [{ nombre, filas: [[...encabezados], [...valores]], anchos?: [número por columna] }]
export function crearXlsx(hojas) {
  const nombres = hojas.map((h, i) => (String(h.nombre || `Hoja ${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)))
  const archivos = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
      + nombres.map((n, i) => `<sheet name="${escapar(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>'
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF9"/></patternFill></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
      + '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
      + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '</styleSheet>'],
    ...hojas.map((h, i) => [`xl/worksheets/sheet${i + 1}.xml`, xmlHoja(h.filas, h.anchos)]),
  ]
  return crearZip(archivos)
}

// Descarga un .xlsx en el navegador.
export function descargarXlsx(nombreArchivo, hojas) {
  const blob = new Blob([crearXlsx(hojas)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
