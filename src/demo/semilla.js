// Datos de prueba inventados (ninguno es real).
export const USUARIOS = [
  { id: '00000000-0000-0000-0000-0000000000a1', email: 'dueno@prueba.com', password: 'prueba123', nombre: 'Dueño Prueba', dni: '20000001', role: 'admin' },
  { id: '00000000-0000-0000-0000-0000000000b1', email: '30000001@motobox-internal.local', password: 'prueba123', nombre: 'Vendedor Prueba', dni: '30000001', role: 'empleado', verifica: true, recibe: true },
  { id: '00000000-0000-0000-0000-0000000000b2', email: '30000002@motobox-internal.local', password: 'prueba123', nombre: 'Vendedora Dos', dni: '30000002', role: 'empleado', recibe: true },
]
const NOMBRES = ['Lucía Fernández', 'Martín Gómez', 'Sofía Herrera', 'Diego Paz', 'Camila Ruiz', 'Juan Pérez', 'Valentina Sosa', 'Tomás Díaz', 'Agustina López', 'Facundo Ríos', 'Micaela Torres', 'Nicolás Vera', 'Julieta Molina', 'Franco Castro', 'Rocío Medina', 'Lautaro Suárez', 'Florencia Romero', 'Matías Acosta', 'Carla Benítez', 'Ezequiel Rojas', 'Brenda Ortiz', 'Gonzalo Núñez', 'Paula Silva', 'Ramiro Ibarra']
const MODELOS = ['Honda Wave 110 S', 'Gilera Smash 110', 'Motomel Skua 150', 'Keller Miracle 150', 'Honda XR 150 L', 'Bajaj Rouser NS 200', 'Honda CB 190 R', 'Corven Energy 110']
const ESTADOS = ['nuevo', 'nuevo', 'nuevo', 'contactado', 'contactado', 'en_negociacion', 'en_negociacion', 'venta_cerrada', 'perdido']
const ORIGENES = ['whatsapp', 'facebook', 'instagram', 'presencial', 'referido']
const PAGOS = ['cuotas', 'tarjeta', 'contado', 'anticipo_cuotas', null]

export async function sembrar(db) {
  for (const u of USUARIOS) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [u.id, u.email])
    await db.query('INSERT INTO public.profiles (id, dni, full_name, role, verifica_dni, recibe_leads) VALUES ($1,$2,$3,$4,$5,$6)', [u.id, u.dni, u.nombre, u.role, !!u.verifica, !!u.recibe])
  }
  const motos = []
  for (const [i, m] of MODELOS.entries()) {
    const [marca, ...resto] = m.split(' ')
    const { rows } = await db.query(`INSERT INTO public.inventario_motos (marca, modelo, anio, precio, estado, cilindrada, color, categoria, visible_web, destacada)
      VALUES ($1,$2,2026,$3,$4,$5,$6,$7,true,$8) RETURNING id`, [marca, resto.join(' '), 1800000 + i * 650000, i === 6 ? 'reservado' : 'disponible', (resto.join(' ').match(/\d{3}/) || ['110'])[0] + ' cc', ['Rojo', 'Negro', 'Azul', 'Blanco'][i % 4], i > 4 ? 'urbana' : 'economica', i < 2])
    motos.push(rows[0].id)
  }
  const ahora = Date.now(), dia = 86400000
  const leads = []
  for (const [i, n] of NOMBRES.entries()) {
    const estado = ESTADOS[i % ESTADOS.length]
    const creado = new Date(ahora - (i * 0.9 + 0.1) * dia)
    const vend = i % 5 === 0 ? null : USUARIOS[1 + (i % 2)].id
    const agenda = i % 3 === 0 ? new Date(ahora + ((i % 4) - 1) * dia + 3600000 * (i % 6)).toISOString() : null
    const { rows } = await db.query(`INSERT INTO public.leads (nombre, telefono, modelo_interes, origen, estado, vendedor_asignado, presupuesto_estimado, created_at, updated_at, fecha_agenda, forma_pago, dni, estado_dni, notas, prioridad, caliente_at, caliente_motivo, proximo_contacto_at, puntaje_compra)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`, [
      n, `54935155${String(10000 + i * 37).slice(-5)}`, MODELOS[i % MODELOS.length], ORIGENES[i % ORIGENES.length], estado, vend,
      2000000 + (i % 6) * 400000, creado.toISOString(), agenda, PAGOS[i % PAGOS.length],
      PAGOS[i % PAGOS.length] === 'cuotas' ? String(35000000 + i * 1111) : null,
      PAGOS[i % PAGOS.length] === 'cuotas' ? ['pendiente', 'aprobado', 'rechazado'][i % 3] : null,
      i % 4 === 0 ? 'Pregunta por cuotas. Vuelve el sábado.' : null, i % 7 === 0 ? 'alta' : null,
      i % 6 === 1 ? new Date(ahora - 3600000).toISOString() : null, i % 6 === 1 ? 'Preguntó por el anticipo' : null,
      i % 4 === 1 ? new Date(ahora + (i % 3 - 1) * dia).toISOString() : null, 40 + (i * 7) % 60])
    leads.push({ id: rows[0].id, estado, vend, n })
  }
  for (const [i, l] of leads.entries()) {
    if (l.estado === 'nuevo') continue
    await db.query(`INSERT INTO public.interacciones (lead_id, usuario_id, tipo, detalle, fecha) VALUES ($1,$2,$3,$4,$5)`, [l.id, l.vend || USUARIOS[0].id, ['llamada', 'whatsapp', 'visita'][i % 3], 'Le pasé precio y cuotas.', new Date(ahora - i * 3600000).toISOString()])
    if (l.estado === 'venta_cerrada') {
      const { rows } = await db.query(`INSERT INTO public.clientes (full_name, telefono) VALUES ($1, '5493510000000') RETURNING id`, [l.n])
      await db.query(`INSERT INTO public.ventas (lead_id, cliente_id, moto_id, vendedor_id, precio_venta, metodo_pago, modelo, fecha_venta) VALUES ($1,$2,$3,$4,$5,'tarjeta',$6,$7)`, [l.id, rows[0].id, motos[i % motos.length], l.vend || USUARIOS[1].id, 2500000, MODELOS[i % MODELOS.length], new Date(ahora - i * dia / 2).toISOString()])
    }
  }
  for (let i = 0; i < 12; i++) {
    await db.query(`INSERT INTO public.agente_eventos (canal, tipo, autor, telefono, nombre, lead_id, texto, created_at) VALUES ('whatsapp',$1,$2,$3,$4,$5,$6,$7)`, [i % 2 ? 'mensaje_saliente' : 'mensaje_entrante', i % 2 ? 'bot' : 'cliente', '5493515510000', leads[i % 4].n, leads[i % 4].id, i % 2 ? '¡Hola! Te paso los planes de cuotas.' : '¿La Wave se puede sacar con DNI?', new Date(ahora - (12 - i) * 600000).toISOString()])
  }
  await db.query(`INSERT INTO public.usados_exclusivos (marca, modelo, anio, km, precio, estado) VALUES ('Honda','Titan 150',2019,23000,1900000,'disponible')`)
  await db.query(`INSERT INTO public.configuracion_web (id, poster_titulo) VALUES (1, 'Promo de prueba') ON CONFLICT DO NOTHING`)
}
