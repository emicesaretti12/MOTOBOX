// Cada archivo de las edge functions tiene que compilar: un error de sintaxis no lo ven los tests de lógica
// (importan solo logica.ts) y la función se cae recién al desplegarla.
import { describe, it, expect } from 'vitest'
import { transformSync } from 'esbuild'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const raiz = path.resolve(import.meta.dirname, '../../supabase/functions')
const archivos = readdirSync(raiz)
  .filter((d) => statSync(path.join(raiz, d)).isDirectory())
  .flatMap((d) => readdirSync(path.join(raiz, d)).filter((f) => f.endsWith('.ts')).map((f) => `${d}/${f}`))

describe('edge functions: sintaxis', () => {
  it.each(archivos)('%s compila', (archivo) => {
    expect(() => transformSync(readFileSync(path.join(raiz, archivo), 'utf8'), { loader: 'ts' })).not.toThrow()
  })
})
