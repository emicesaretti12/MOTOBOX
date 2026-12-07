// Kyrios multicuenta (migración 038) sobre el esquema completo de producción.
// Lo importante: lo que ya existe queda en Motobox, cada cuenta ve solo lo suyo
// y lo que corre sin usuario (webhooks, cron) sigue funcionando igual para Motobox.
import { describe, it, expect, beforeAll } from 'vitest'
import { crearBaseKyrios, crearUsuarioAuth, como, comoServicio, comoAnonimo, rpc, filas, MOTOBOX } from './helpers.js'

const A = {
  admin: '00000000-0000-0000-0000-0000000000a1',
  vendedor: '00000000-0000-0000-0000-0000000000a2',
}
const B = {
  dueno: '00000000-0000-0000-0000-0000000000b1',
  vendedor: '00000000-0000-0000-0000-0000000000b2',
  intruso: '00000000-0000-0000-0000-0000000000c9',
}

async function motoboxPrevio(db) {
  // Datos cargados ANTES de la migración: así está hoy producción.
  for (const [id, dni, nombre, rol] of [[A.admin, '20000001', 'Admin Motobox', 'admin'], [A.vendedor, '30000001', 'Vendedor Motobox', 'empleado']]) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [id, `${dni}@motobox-internal.local`])
    // El trigger viejo ya creó un perfil (como create-user hoy); se completa igual que lo hace la edge function.
    await db.query(`INSERT INTO public.profiles (id, dni, full_name, role, verifica_dni, recibe_leads) VALUES ($1, $2, $3, $4, true, true)
                    ON CONFLICT (id) DO UPDATE SET dni = EXCLUDED.dni, full_name = EXCLUDED.full_name, role = EXCLUDED.role,
                    verifica_dni = true, recibe_leads = true`, [id, dni, nombre, rol])
  }
  await db.query(`INSERT INTO public.leads (nombre, telefono, origen, estado_dni, dni, dni_intentos) VALUES ('Lead Motobox', '5493511111111', 'whatsapp', 'pendiente', '30111222', 1)`)
  await db.query(`INSERT INTO public.inventario_motos (marca, modelo, precio) VALUES ('Honda', 'Wave 110', 2500000)`)
  await db.query(`INSERT INTO public.configuracion_web (id) VALUES (1)`)
  await db.query(`INSERT INTO public.crm_config (clave, valor) VALUES ('push_vapid_publica', '"clave-publica"'), ('aviso_dni_url', '"https://x/aviso"')`)
  await db.query(`INSERT INTO public.secretos_internos (clave, valor) VALUES ('push_token', 'tok')`)
}

describe('Kyrios multicuenta', () => {
  let db
  let cuentaB

  beforeAll(async () => {
    db = await crearBaseKyrios({ antes: motoboxPrevio })
    // Un dueño nuevo se registra solo (sin perfil) y crea su concesionaria.
    await crearUsuarioAuth(db, B.dueno, 'dueno@autosdelsur.com', { meta: { full_name: 'Quiere Ser Admin', role: 'admin' } })
    cuentaB = await como(db, B.dueno, () => rpc(db, 'crear_cuenta', ['Autos del Sur', 'autos', 'Río Cuarto', '3584000000', 'Laura Gómez']))
    // Su vendedor lo da de alta el servidor (create-user) con la cuenta en app_metadata.
    await crearUsuarioAuth(db, B.vendedor, '40000001@motobox-internal.local',
      { meta: { dni: '40000001', full_name: 'Vendedor Sur' }, app: { cuenta_id: cuentaB, role: 'empleado' } })
    await db.query('UPDATE public.profiles SET recibe_leads = true WHERE id = $1', [B.vendedor])
  })

  describe('lo que ya existía', () => {
    it('queda todo en Motobox', async () => {
      const [l] = await filas(db, `SELECT cuenta_id FROM public.leads WHERE nombre = 'Lead Motobox'`)
      expect(l.cuenta_id).toBe(MOTOBOX)
      const perfiles = await filas(db, 'SELECT cuenta_id FROM public.profiles WHERE id IN ($1, $2)', [A.admin, A.vendedor])
      expect(perfiles.every((p) => p.cuenta_id === MOTOBOX)).toBe(true)
      const [h] = await filas(db, `SELECT count(*)::int AS n FROM public.historial_cambios WHERE cuenta_id <> $1`, [MOTOBOX])
      expect(h.n).toBe(0)
    })

    it('la cuenta de Motobox está activa y con todos sus módulos', async () => {
      const [c] = await filas(db, 'SELECT nombre, plan, estado, modulos FROM public.cuentas WHERE id = $1', [MOTOBOX])
      expect(c).toMatchObject({ nombre: 'Motobox', plan: 'legado', estado: 'activa' })
      expect(c.modulos).toEqual(expect.arrayContaining(['dni', 'sorteo', 'web', 'calculadora']))
    })
  })

  describe('registro y alta de cuenta', () => {
    it('crear_cuenta deja al dueño como admin de su cuenta, no de Motobox', async () => {
      const [p] = await filas(db, 'SELECT role, cuenta_id, full_name, dni FROM public.profiles WHERE id = $1', [B.dueno])
      expect(p).toMatchObject({ role: 'admin', cuenta_id: cuentaB, full_name: 'Laura Gómez', dni: null })
      const [c] = await filas(db, 'SELECT slug, rubro, estado, plan FROM public.cuentas WHERE id = $1', [cuentaB])
      expect(c).toMatchObject({ slug: 'autos-del-sur', rubro: 'autos', estado: 'configurando', plan: 'prueba' })
    })

    it('copia lo del sistema y arranca con la cola de DNI apagada', async () => {
      const config = await filas(db, 'SELECT clave, valor FROM public.crm_config WHERE cuenta_id = $1 ORDER BY clave', [cuentaB])
      const mapa = Object.fromEntries(config.map((r) => [r.clave, r.valor]))
      expect(mapa.push_vapid_publica).toBe('clave-publica')
      expect(mapa.cola_dni_activa).toBe(false)
      expect(mapa.asignacion_automatica_activa).toBe(true)
    })

    it('no se puede crear una segunda cuenta ni crearla sin sesión', async () => {
      await expect(como(db, B.dueno, () => rpc(db, 'crear_cuenta', ['Otra']))).rejects.toThrow(/YA_TIENE_CUENTA/)
      await expect(comoAnonimo(db, () => rpc(db, 'crear_cuenta', ['Pirata']))).rejects.toThrow(/permission denied/)
    })

    it('el rol que manda el usuario al registrarse se ignora', async () => {
      await crearUsuarioAuth(db, B.intruso, 'malo@x.com', { meta: { role: 'admin', dni: '99999999', full_name: 'Malo' } })
      const perfil = await filas(db, 'SELECT 1 FROM public.profiles WHERE id = $1', [B.intruso])
      expect(perfil).toHaveLength(0)
      // Y logueado sin perfil no ve nada de nadie.
      const leads = await como(db, B.intruso, () => filas(db, 'SELECT id FROM public.leads'))
      expect(leads).toHaveLength(0)
      await expect(como(db, B.intruso, () => db.query(`INSERT INTO public.leads (nombre, vendedor_asignado) VALUES ('x', $1)`, [B.intruso])))
        .rejects.toThrow()
    })

    it('al terminar el asistente la cuenta queda activa (solo el admin)', async () => {
      await expect(como(db, B.vendedor, () => rpc(db, 'kyrios_terminar_alta'))).rejects.toThrow(/SIN_PERMISO/)
      const otra = '00000000-0000-0000-0000-0000000000f1'
      await crearUsuarioAuth(db, otra, 'fin@x.com')
      const id = await como(db, otra, () => rpc(db, 'crear_cuenta', ['Motos Fin']))
      await como(db, otra, () => rpc(db, 'kyrios_terminar_alta'))
      const [c] = await filas(db, 'SELECT estado, pasos FROM public.cuentas WHERE id = $1', [id])
      expect(c.estado).toBe('activa')
      expect(c.pasos.fin).toBeTruthy()
    })

    it('el slug no se repite', async () => {
      const otro = '00000000-0000-0000-0000-0000000000d1'
      await crearUsuarioAuth(db, otro, 'otro@x.com')
      const id = await como(db, otro, () => rpc(db, 'crear_cuenta', ['Autos del Sur', 'motos']))
      const [c] = await filas(db, 'SELECT slug FROM public.cuentas WHERE id = $1', [id])
      expect(c.slug).toBe('autos-del-sur-2')
    })
  })

  describe('aislamiento entre cuentas', () => {
    it('cada uno ve solo los leads, perfiles, stock y configuración de su cuenta', async () => {
      await como(db, B.dueno, () => db.query(`INSERT INTO public.leads (nombre, telefono, origen) VALUES ('Lead Sur', '5493582222222', 'facebook')`))
      const deB = await como(db, B.dueno, () => filas(db, 'SELECT nombre, cuenta_id FROM public.leads'))
      expect(deB.map((l) => l.nombre)).toEqual(['Lead Sur'])
      expect(deB[0].cuenta_id).toBe(cuentaB)
      const deA = await como(db, A.admin, () => filas(db, 'SELECT nombre FROM public.leads'))
      expect(deA.map((l) => l.nombre)).not.toContain('Lead Sur')

      const perfilesB = await como(db, B.dueno, () => filas(db, 'SELECT id FROM public.profiles'))
      expect(perfilesB.map((p) => p.id).sort()).toEqual([B.dueno, B.vendedor].sort())
      const stockB = await como(db, B.dueno, () => filas(db, 'SELECT id FROM public.inventario_motos'))
      expect(stockB).toHaveLength(0)
      const configB = await como(db, B.dueno, () => filas(db, 'SELECT DISTINCT cuenta_id FROM public.crm_config'))
      expect(configB).toEqual([{ cuenta_id: cuentaB }])
    })

    it('no puede escribir en otra cuenta ni mover filas de cuenta', async () => {
      await expect(como(db, B.dueno, () => db.query(`INSERT INTO public.leads (nombre, cuenta_id) VALUES ('x', $1)`, [MOTOBOX])))
        .rejects.toThrow(/row-level security/)
      const r = await como(db, B.dueno, () => db.query(`UPDATE public.leads SET notas = 'hackeado' WHERE nombre = 'Lead Motobox'`))
      expect(r.affectedRows).toBe(0)
      await expect(como(db, B.dueno, () => db.query(`UPDATE public.leads SET cuenta_id = $1 WHERE nombre = 'Lead Sur'`, [MOTOBOX])))
        .rejects.toThrow(/row-level security/)
    })

    it('no puede asignar un lead a un vendedor de otra cuenta', async () => {
      await expect(como(db, B.dueno, () => db.query(`UPDATE public.leads SET vendedor_asignado = $1 WHERE nombre = 'Lead Sur'`, [A.vendedor])))
        .rejects.toThrow(/VENDEDOR_DE_OTRA_CUENTA/)
    })

    it('las interacciones e historial heredan la cuenta del lead', async () => {
      const [l] = await filas(db, `SELECT id FROM public.leads WHERE nombre = 'Lead Sur'`)
      await como(db, B.dueno, () => db.query(`INSERT INTO public.interacciones (lead_id, usuario_id, tipo, detalle) VALUES ($1, $2, 'llamada', 'hola')`, [l.id, B.dueno]))
      const [i] = await filas(db, 'SELECT cuenta_id FROM public.interacciones WHERE lead_id = $1', [l.id])
      expect(i.cuenta_id).toBe(cuentaB)
      const hist = await filas(db, 'SELECT DISTINCT cuenta_id FROM public.historial_cambios WHERE lead_id = $1', [l.id])
      expect(hist).toEqual([{ cuenta_id: cuentaB }])
      // Sobre un lead de Motobox no puede.
      const [m] = await filas(db, `SELECT id FROM public.leads WHERE nombre = 'Lead Motobox'`)
      await expect(como(db, B.dueno, () => db.query(`INSERT INTO public.interacciones (lead_id, usuario_id, tipo) VALUES ($1, $2, 'llamada')`, [m.id, B.dueno])))
        .rejects.toThrow(/row-level security/)
    })

    it('la cuenta propia se ve y se edita; el plan no', async () => {
      const cuentas = await como(db, B.dueno, () => filas(db, 'SELECT id FROM public.cuentas'))
      expect(cuentas).toEqual([{ id: cuentaB }])
      await como(db, B.dueno, () => db.query(`UPDATE public.cuentas SET ciudad = 'Villa María', pasos = pasos || '{"meta": "2026-12-07"}'`))
      const [c] = await filas(db, 'SELECT ciudad, pasos FROM public.cuentas WHERE id = $1', [cuentaB])
      expect(c.ciudad).toBe('Villa María')
      expect(c.pasos.meta).toBe('2026-12-07')
      await expect(como(db, B.dueno, () => db.query(`UPDATE public.cuentas SET plan = 'pro'`))).rejects.toThrow(/permission denied/)
      // Un vendedor no edita la cuenta.
      const r = await como(db, B.vendedor, () => db.query(`UPDATE public.cuentas SET ciudad = 'X'`))
      expect(r.affectedRows).toBe(0)
    })

    it('los secretos no se leen desde el navegador; la clave de entrada solo la ve el admin', async () => {
      await expect(como(db, B.dueno, () => db.query('SELECT * FROM public.cuenta_secretos'))).rejects.toThrow(/permission denied/)
      const clave = await como(db, B.dueno, () => rpc(db, 'kyrios_clave_entrada'))
      expect(clave).toMatch(/^[0-9a-f]{64}$/)
      await expect(como(db, B.vendedor, () => rpc(db, 'kyrios_clave_entrada'))).rejects.toThrow(/SIN_PERMISO/)
      const cuenta = await comoServicio(db, () => rpc(db, 'kyrios_cuenta_por_clave', [clave]))
      expect(cuenta).toBe(cuentaB)
      expect(await comoServicio(db, () => rpc(db, 'kyrios_cuenta_por_clave', ['corta']))).toBeNull()
    })
  })

  describe('lo que corre sin usuario', () => {
    it('un lead que entra por la clave de servicio sin cuenta va a Motobox; con cuenta, a esa cuenta', async () => {
      await comoServicio(db, () => db.query(`INSERT INTO public.leads (nombre, telefono) VALUES ('Webhook viejo', '5493513333333')`))
      await comoServicio(db, () => db.query(`INSERT INTO public.leads (nombre, telefono, cuenta_id) VALUES ('Webhook Sur', '5493584444444', $1)`, [cuentaB]))
      const r = await filas(db, `SELECT nombre, cuenta_id FROM public.leads WHERE nombre LIKE 'Webhook%' ORDER BY nombre`)
      expect(r).toEqual([{ nombre: 'Webhook Sur', cuenta_id: cuentaB }, { nombre: 'Webhook viejo', cuenta_id: MOTOBOX }])
      const hist = await filas(db, `SELECT h.cuenta_id FROM public.historial_cambios h JOIN public.leads l ON l.id = h.lead_id WHERE l.nombre = 'Webhook Sur'`)
      expect(hist.every((h) => h.cuenta_id === cuentaB)).toBe(true)
    })

    it('un lead caliente se reparte entre los vendedores de SU cuenta', async () => {
      await comoServicio(db, () => db.query(`INSERT INTO public.leads (nombre, telefono, forma_pago, cuenta_id) VALUES ('Caliente Sur', '5493585555555', 'contado', $1)`, [cuentaB]))
      await comoServicio(db, () => db.query(`INSERT INTO public.leads (nombre, telefono, forma_pago) VALUES ('Caliente Motobox', '5493516666666', 'contado')`))
      const r = await filas(db, `SELECT nombre, vendedor_asignado FROM public.leads WHERE nombre LIKE 'Caliente%' ORDER BY nombre`)
      const mapa = Object.fromEntries(r.map((x) => [x.nombre, x.vendedor_asignado]))
      expect([B.dueno, B.vendedor]).toContain(mapa['Caliente Sur'])
      expect([A.admin, A.vendedor]).toContain(mapa['Caliente Motobox'])
    })

    it('el aviso push va con la cuenta del lead', async () => {
      await db.query(`INSERT INTO public.crm_config (cuenta_id, clave, valor) VALUES ($1, 'push_url', '"https://x/push"')
                      ON CONFLICT (cuenta_id, clave) DO NOTHING`, [cuentaB])
      await db.query('DELETE FROM net._llamadas')
      await comoServicio(db, () => db.query(`INSERT INTO public.leads (nombre, telefono, notas, cuenta_id) VALUES ('Pide asesor', '5493587777777', 'Pidió hablar con un asesor', $1)`, [cuentaB]))
      const llamadas = await filas(db, 'SELECT body FROM net._llamadas')
      expect(llamadas.some((c) => c.body.cuenta_id === cuentaB)).toBe(true)
    })

    it('la búsqueda de leads del webhook no cruza cuentas', async () => {
      const enB = await comoServicio(db, () => filas(db, `SELECT * FROM public.kyrios_buscar_lead($1, NULL, '+54 9 358 444-4444', NULL)`, [cuentaB]))
      expect(enB).toHaveLength(1)
      const mismoTelEnMotobox = await comoServicio(db, () => filas(db, `SELECT * FROM public.kyrios_buscar_lead($1, NULL, '+54 9 358 444-4444', NULL)`, [MOTOBOX]))
      expect(mismoTelEnMotobox).toHaveLength(0)
      // dni_buscar_lead (webhooks de Motobox) sigue buscando solo en Motobox.
      const id = await comoServicio(db, () => rpc(db, 'dni_buscar_lead', [null, '5493584444444']))
      expect(id).toBeNull()
    })

    it('la web pública sigue viendo solo el stock de Motobox', async () => {
      await como(db, B.dueno, () => db.query(`INSERT INTO public.inventario_motos (marca, modelo) VALUES ('Fiat', 'Cronos')`))
      const web = await comoAnonimo(db, () => filas(db, 'SELECT marca FROM public.inventario_motos'))
      expect(web.map((m) => m.marca)).toEqual(['Honda'])
    })
  })

  describe('funciones del CRM', () => {
    it('los números del tablero son de la cuenta', async () => {
      const deB = await como(db, B.dueno, () => rpc(db, 'get_global_stats'))
      const deA = await como(db, A.admin, () => rpc(db, 'get_global_stats'))
      const [n] = await filas(db, 'SELECT count(*) FILTER (WHERE cuenta_id = $1)::int AS b, count(*) FILTER (WHERE cuenta_id = $2)::int AS a FROM public.leads', [cuentaB, MOTOBOX])
      expect(deB.total_leads).toBe(n.b)
      expect(deA.total_leads).toBe(n.a)
      const embudo = await como(db, B.dueno, () => filas(db, `SELECT * FROM public.crm_embudo(now() - interval '1 day', now() + interval '1 day') WHERE dimension = 'total'`))
      expect(embudo[0].leads).toBe(n.b)
    })

    it('la verificación de DNI es solo de las cuentas con el módulo, y no cruza cuentas', async () => {
      await expect(como(db, B.dueno, () => filas(db, 'SELECT * FROM public.dni_cola_listar()'))).rejects.toThrow(/SIN_PERMISO/)
      const cola = await como(db, A.admin, () => filas(db, 'SELECT nombre FROM public.dni_cola_listar()'))
      expect(cola.map((c) => c.nombre)).toEqual(['Lead Motobox'])
    })

    it('registrar una venta crea el cliente en la cuenta y no toca leads ajenos', async () => {
      const [l] = await filas(db, `SELECT id FROM public.leads WHERE nombre = 'Lead Sur'`)
      const venta = await como(db, B.dueno, () => rpc(db, 'registrar_venta', [l.id, 18000000, 'contado', null, 'Fiat Cronos']))
      const [v] = await filas(db, 'SELECT v.cuenta_id, c.cuenta_id AS cuenta_cliente FROM public.ventas v JOIN public.clientes c ON c.id = v.cliente_id WHERE v.id = $1', [venta])
      expect(v).toEqual({ cuenta_id: cuentaB, cuenta_cliente: cuentaB })
      const [m] = await filas(db, `SELECT id FROM public.leads WHERE nombre = 'Lead Motobox'`)
      await expect(como(db, B.dueno, () => rpc(db, 'registrar_venta', [m.id, 100, null]))).rejects.toThrow(/Lead no encontrado/)
    })

    it('el mismo DNI de cliente puede estar en dos concesionarias', async () => {
      await como(db, A.admin, () => db.query(`INSERT INTO public.clientes (full_name, dni) VALUES ('Juan', '25000000')`))
      await como(db, B.dueno, () => db.query(`INSERT INTO public.clientes (full_name, dni) VALUES ('Juan', '25000000')`))
      const [r] = await filas(db, `SELECT count(*)::int AS n FROM public.clientes WHERE dni = '25000000'`)
      expect(r.n).toBe(2)
    })

    it('la configuración se guarda por cuenta (upsert como lo hace la calculadora)', async () => {
      await como(db, B.dueno, () => db.query(`INSERT INTO public.crm_config (clave, valor) VALUES ('calculadora', '{"x": 1}')
                                             ON CONFLICT (cuenta_id, clave) DO UPDATE SET valor = EXCLUDED.valor`))
      await como(db, A.admin, () => db.query(`INSERT INTO public.crm_config (clave, valor) VALUES ('calculadora', '{"x": 2}')
                                            ON CONFLICT (cuenta_id, clave) DO UPDATE SET valor = EXCLUDED.valor`))
      const r = await filas(db, `SELECT cuenta_id, valor FROM public.crm_config WHERE clave = 'calculadora' ORDER BY valor->>'x'`)
      expect(r).toEqual([{ cuenta_id: cuentaB, valor: { x: 1 } }, { cuenta_id: MOTOBOX, valor: { x: 2 } }])
    })

    it('las plantillas se ven y las conexiones solo las escribe el servidor', async () => {
      const p = await como(db, B.dueno, () => filas(db, 'SELECT id FROM public.plantillas ORDER BY orden'))
      expect(p.length).toBeGreaterThanOrEqual(3)
      await expect(como(db, B.dueno, () => db.query(`INSERT INTO public.cuenta_conexiones (proveedor) VALUES ('meta')`))).rejects.toThrow(/permission denied/)
      await comoServicio(db, () => db.query(`INSERT INTO public.cuenta_conexiones (cuenta_id, proveedor, datos) VALUES ($1, 'sendpulse', '{"bots_elegidos": ["bot123"]}')`, [cuentaB]))
      expect(await comoServicio(db, () => rpc(db, 'kyrios_cuenta_por_bot', ['bot123']))).toBe(cuentaB)
      const vistas = await como(db, A.admin, () => filas(db, 'SELECT * FROM public.cuenta_conexiones'))
      expect(vistas).toHaveLength(0)
      await como(db, B.dueno, () => db.query(`INSERT INTO public.cuenta_plantillas (plantilla_id, estado) VALUES ('flujo-whatsapp-concesionaria', 'lista')`))
      const [cp] = await filas(db, 'SELECT cuenta_id FROM public.cuenta_plantillas')
      expect(cp.cuenta_id).toBe(cuentaB)
    })
  })
})
