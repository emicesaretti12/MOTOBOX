import { describe, it, expect } from 'vitest'
import {
  nombreCuenta, tieneModulo, pasoActual, necesitaAlta, destinoSesion, quedarseEnAlta, emailDeUsuario, validarRegistro, validarDatosCuenta,
  urlLoginMeta, nuevoEstadoOAuth, leerVueltaMeta, urlEntrada, leerPresupuesto,
} from '../../src/lib/cuenta.js'

describe('cuenta y alta', () => {
  it('nombre y módulos, compatibles con el esquema viejo', () => {
    expect(nombreCuenta(null)).toBe('Motobox')
    expect(nombreCuenta({ nombre: 'Autos del Sur' })).toBe('Autos del Sur')
    expect(tieneModulo(null, 'dni')).toBe(true)
    expect(tieneModulo({ modulos: ['leads'] }, 'dni')).toBe(false)
    expect(tieneModulo({ modulos: ['leads', 'dni'] }, 'dni')).toBe(true)
  })

  it('sabe en qué paso del asistente está y cuándo mostrarlo', () => {
    expect(pasoActual({ pasos: {} })).toBe(0)
    expect(pasoActual({ pasos: { datos: 'x' } })).toBe(1)
    expect(pasoActual({ pasos: { datos: 'x', meta: 'x', sendpulse: 'x', plantilla: 'x' } })).toBe(3)
    expect(necesitaAlta({ user: null })).toBe(false)
    expect(necesitaAlta({ user: { id: 1 }, profile: null })).toBe(true)
    expect(necesitaAlta({ user: { id: 1 }, profile: {}, cuenta: { estado: 'configurando' } })).toBe(true)
    expect(necesitaAlta({ user: { id: 1 }, profile: {}, cuenta: { estado: 'activa' } })).toBe(false)
    expect(necesitaAlta({ user: { id: 1 }, profile: {}, cuenta: null })).toBe(false)
  })

  it('un usuario activo nunca cae en el alta mientras se lee su perfil o si la lectura falla', () => {
    const u = { id: 'u1' }
    expect(destinoSesion({ loading: true, user: u, profile: null })).toBe('cargando')
    expect(destinoSesion({ loading: false, user: null })).toBe('login')
    expect(destinoSesion({ loading: false, user: u, profile: null, perfilError: true })).toBe('error')
    expect(destinoSesion({ loading: false, user: u, profile: null, perfilError: false })).toBe('alta')
    expect(destinoSesion({ loading: false, user: u, profile: { role: 'admin' }, cuenta: { estado: 'activa' } })).toBe('app')
    expect(destinoSesion({ loading: false, user: u, profile: { role: 'admin' }, cuenta: null })).toBe('app')
    expect(destinoSesion({ loading: false, user: u, profile: { role: 'empleado' }, cuenta: { estado: 'configurando' } })).toBe('app')
    expect(destinoSesion({ loading: false, user: u, profile: { role: 'admin' }, cuenta: { estado: 'configurando' } })).toBe('alta')
  })

  it('el asistente solo queda abierto para quien lo necesita o para Conexiones', () => {
    const activa = { estado: 'activa' }
    expect(quedarseEnAlta({ profile: null })).toBe(true)
    expect(quedarseEnAlta({ profile: { role: 'empleado' }, cuenta: activa, pasoPedido: 'meta' })).toBe(false)
    expect(quedarseEnAlta({ profile: { role: 'admin' }, cuenta: activa, pasoPedido: null })).toBe(false)
    expect(quedarseEnAlta({ profile: { role: 'admin' }, cuenta: activa, pasoPedido: 'meta' })).toBe(true)
    expect(quedarseEnAlta({ profile: { role: 'admin' }, cuenta: null, pasoPedido: 'meta' })).toBe(false)
    expect(quedarseEnAlta({ profile: { role: 'admin' }, cuenta: { estado: 'configurando' }, pasoPedido: null })).toBe(true)
  })

  it('entra con email o con DNI', () => {
    expect(emailDeUsuario(' Laura@AutosDelSur.com ')).toBe('laura@autosdelsur.com')
    expect(emailDeUsuario('30.111.222')).toBe('30111222@motobox-internal.local')
    expect(emailDeUsuario('')).toBe('')
  })

  it('valida registro y datos de la cuenta', () => {
    expect(validarRegistro({ nombre: 'Laura', email: 'l@x.com', password: '12345678' })).toBeNull()
    expect(validarRegistro({ nombre: 'L', email: 'l@x.com', password: '12345678' })).toMatch(/nombre/)
    expect(validarRegistro({ nombre: 'Laura', email: 'l@x', password: '12345678' })).toMatch(/email/)
    expect(validarRegistro({ nombre: 'Laura', email: 'l@x.com', password: '1234' })).toMatch(/8/)
    expect(validarDatosCuenta({ nombre: 'Autos del Sur', rubro: 'autos' })).toBeNull()
    expect(validarDatosCuenta({ nombre: 'Autos del Sur', rubro: 'barcos' })).toMatch(/vendés/)
  })

  it('arma el login de Meta y valida la vuelta', () => {
    const u = new URL(urlLoginMeta({ appId: '1', configId: '2', redirectUri: 'https://app.kyrios/conectar/meta', state: 'abc' }))
    expect(u.origin + u.pathname).toBe('https://www.facebook.com/v23.0/dialog/oauth')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: '1', config_id: '2', redirect_uri: 'https://app.kyrios/conectar/meta', response_type: 'code', override_default_response_type: 'true', state: 'abc',
    })
    expect(nuevoEstadoOAuth(() => new Uint8Array([0, 15, 255]))).toBe('000fff')
    expect(leerVueltaMeta('?code=XYZ&state=abc', 'abc')).toEqual({ ok: true, codigo: 'XYZ' })
    expect(leerVueltaMeta('?code=XYZ&state=otro', 'abc').ok).toBe(false)
    expect(leerVueltaMeta('?error=access_denied&error_reason=user_denied', 'abc')).toEqual({ ok: false, error: 'Cancelaste la conexión con Facebook' })
  })

  it('URL de entrada y presupuesto', () => {
    expect(urlEntrada('https://abc.supabase.co/', 'ff')).toBe('https://abc.supabase.co/functions/v1/kyrios-entrada?k=ff')
    expect(urlEntrada('', 'ff')).toBe('')
    expect(leerPresupuesto('$ 10.000')).toBe(10000)
    expect(leerPresupuesto('nada')).toBeNull()
  })
})
