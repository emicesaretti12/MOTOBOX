// Arma el texto de stock que lee Valen (agente de SendPulse). Sin dependencias: se prueba con vitest.

export type Moto = { marca?: string | null; modelo?: string | null; color?: string | null; categoria?: string | null; cilindrada?: string | null }

const SIGLAS = /^(xr|cb|glh|xtz|dlx|led|tvs|s2|nx|abs|fz|ii|iii)$/i
function titulo(s: string) {
  return s.trim().split(/\s+/).map((p) => (SIGLAS.test(p) || /\d/.test(p) ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1).toLowerCase())).join(' ')
}

function colorTexto(c: string | null | undefined) {
  const t = String(c ?? '').trim()
  if (!t || /^vari(os|ado|ados)$/i.test(t)) return 'varios colores'
  return t.toLowerCase().replace(/\s*\/\s*/g, ' y ')
}

// "Honda: Wave S (blanco), GLH 150 (negro y rojo) · Keller: …". Sin repetidos.
export function textoStock(motos: Moto[]) {
  const porMarca = new Map<string, Map<string, string>>()
  for (const m of motos) {
    const marca = titulo(String(m.marca ?? '').replace(/\s+S2$/i, ''))
    const modelo = titulo(String(m.modelo ?? ''))
    if (!marca || !modelo) continue
    if (!porMarca.has(marca)) porMarca.set(marca, new Map())
    const modelos = porMarca.get(marca)!
    if (!modelos.has(modelo.toLowerCase())) modelos.set(modelo.toLowerCase(), `${modelo} (${colorTexto(m.color)})`)
  }
  const partes = [...porMarca.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([marca, modelos]) => `${marca}: ${[...modelos.values()].join(', ')}`)
  return partes.length ? `Motos 0 km disponibles hoy, entrega inmediata. ${partes.join(' · ')}.` : 'Stock: consultar con el asesor.'
}
