// Supabase Edge Function: stock-motos
// Devuelve el stock real del inventario del CRM (lo mismo que se ve en la web) para que Valen lo use.
// SendPulse la llama con un bloque "Solicitud a la API" y guarda `stock` en una variable del contacto.
// Solo lectura y datos públicos (los de la web): verify_jwt = false.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { textoStock } from './logica.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

// Kyrios multicuenta (migración 038): esta función trabaja solo con la cuenta de Motobox.
const MOTOBOX = '4d6f746f-626f-4000-8000-000000000001'
let cache: { texto: string; vence: number } | null = null

Deno.serve(async () => {
  if (!cache || cache.vence < Date.now()) {
    const { data, error } = await db.from('inventario_motos').select('marca, modelo, color, categoria, cilindrada').eq('cuenta_id', MOTOBOX)
      .eq('estado', 'disponible').eq('visible_web', true).order('marca').order('modelo')
    if (error) return new Response(JSON.stringify({ stock: 'Stock: consultar con el asesor.' }), { headers: { 'Content-Type': 'application/json' } })
    cache = { texto: textoStock(data ?? []), vence: Date.now() + 60_000 }
  }
  return new Response(JSON.stringify({ stock: cache.texto }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=60' } })
})
