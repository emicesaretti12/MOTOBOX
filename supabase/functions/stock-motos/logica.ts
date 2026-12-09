// Arma el texto de stock que lee Valen (agente de SendPulse). Sin dependencias: se prueba con vitest.
// Copia idéntica en supabase/functions/sendpulse-eventos/stock.ts (cada función se despliega sola).

export type Moto = { marca?: string | null; modelo?: string | null; color?: string | null; categoria?: string | null; cilindrada?: string | null }

// SendPulse corta las variables de texto a 1024 caracteres: el texto entra entero o se corta en un modelo, nunca a la mitad.
export const LIMITE_STOCK = 1000

const SIGLAS = /^(xr|cb|glh|xtz|dlx|led|tvs|s2|nx|abs|fz|ii|iii|vs|gt|cbs|rt|ad|mt|nk|sr|rr)$/i
function titulo(s: string) {
  return s.trim().split(/\s+/).map((p) => (SIGLAS.test(p) || /\d/.test(p) ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1).toLowerCase())).join(' ')
}

// Solo se nombra el color cuando es uno concreto: "varios" o vacío no le dice nada al cliente y ocupa lugar.
function colorTexto(c: string | null | undefined) {
  const t = String(c ?? '').trim()
  if (!t || /^vari(os|ado|ados)$/i.test(t)) return ''
  return t.toLowerCase().replace(/\s*\/\s*/g, ' y ')
}

function cilindrada(m: Moto) {
  const n = parseInt(String(m.cilindrada ?? '').replace(/\D/g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : 9999
}

// Primero las unidades que cargó el local (tienen color), después las económicas y las de menor cilindrada,
// que son las que más se venden. Así, si no entra todo, lo que queda afuera son las motos grandes de catálogo.
function prioridad(m: Moto) {
  return [String(m.color ?? '').trim() ? 0 : 1, m.categoria === 'economica' ? 0 : 1, cilindrada(m)]
}

function armar(grupos: Map<string, string[]>, faltan: number) {
  const partes = [...grupos.entries()].map(([marca, modelos]) => `${marca}: ${modelos.join(', ')}`)
  const cola = faltan > 0 ? ` Hay ${faltan} modelos más: si preguntan por uno que no está acá, consultalo con el asesor.` : ''
  return `Motos 0 km disponibles hoy, entrega inmediata. ${partes.join(' · ')}.${cola}`
}

// "Honda: Wave S (blanco), XR 190 · Keller: …". Sin repetidos y sin pasarse de `limite` caracteres.
export function textoStock(motos: Moto[], limite = LIMITE_STOCK) {
  const porClave = new Map<string, number>()
  const candidatos: { marca: string; texto: string; orden: number[]; conColor: boolean }[] = []
  for (const m of motos) {
    const marca = titulo(String(m.marca ?? '').replace(/\s+S2$/i, ''))
    const modelo = titulo(String(m.modelo ?? ''))
    if (!marca || !modelo) continue
    const clave = `${marca}|${modelo}`.toLowerCase()
    const color = colorTexto(m.color)
    const nuevo = { marca, texto: color ? `${modelo} (${color})` : modelo, orden: prioridad(m), conColor: !!color }
    const previo = porClave.get(clave)
    if (previo === undefined) {
      porClave.set(clave, candidatos.length)
      candidatos.push(nuevo)
    } else if (nuevo.conColor && !candidatos[previo].conColor) {
      // El mismo modelo con y sin color: queda el que dice el color.
      candidatos[previo] = nuevo
    }
  }
  if (!candidatos.length) return 'Stock: consultar con el asesor.'

  const ordenados = candidatos.map((c, i) => ({ ...c, i })).sort((a, b) => {
    for (let k = 0; k < a.orden.length; k++) if (a.orden[k] !== b.orden[k]) return a.orden[k] - b.orden[k]
    return a.i - b.i
  })

  const grupos = new Map<string, string[]>()
  let entran = 0
  for (const c of ordenados) {
    const prueba = new Map([...grupos.entries()].map(([k, v]) => [k, [...v]]))
    if (!prueba.has(c.marca)) prueba.set(c.marca, [])
    prueba.get(c.marca)!.push(c.texto)
    // Se mide con la cola más larga posible, así el texto final nunca se pasa aunque después falten más modelos.
    if (armar(prueba, ordenados.length).length > limite) continue
    grupos.set(c.marca, prueba.get(c.marca)!)
    entran++
  }
  return armar(grupos, ordenados.length - entran)
}
