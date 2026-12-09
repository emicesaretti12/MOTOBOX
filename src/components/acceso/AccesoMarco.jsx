import { useState } from 'react'
import { LogoIcono } from '../Logo'
import '../../acceso.css'

// Marco común de las pantallas de acceso (iniciar sesión, crear cuenta, nueva contraseña):
// el formulario a la izquierda, arriba de todo para que el teclado del celular no lo tape,
// y a la derecha lo que hace Kyrios contado con un caso real (en el celular se oculta).
export default function AccesoMarco({ children }) {
  return (
    <div className="acc">
      <main className="acc-col">
        <div className="acc-marca">
          <LogoIcono tam={32} />
          <span>kyrios</span>
        </div>
        <div className="acc-cuerpo">{children}</div>
        <p className="acc-pie">Kyrios es un producto de SEN Software</p>
      </main>

      <aside className="acc-vitrina" aria-labelledby="acc-vitrina-titulo">
        <div className="acc-escena" aria-hidden="true">
          <div className="acc-chat">
            <div className="acc-chat-cabeza">
              <svg viewBox="0 0 24 24" width="16" height="16"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" /><path fill="#fff" d="M8.6 7.4c.2-.4.4-.4.6-.4h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l1.8.9c.3.1.5.2.5.3.1.2.1.9-.2 1.7-.3.8-1.6 1.5-2.2 1.6-.6.1-1.3.2-4.2-1.1-3.4-1.5-5.6-5-5.8-5.2-.2-.2-1.3-1.8-1.3-3.4s.8-2.4 1.1-2.7Z" /></svg>
              <span>WhatsApp</span>
              <time>10:42</time>
            </div>
            <p className="acc-burbuja">¡Hola! ¿La Wave 110 se puede sacar en cuotas con el DNI?</p>
          </div>

          <div className="acc-lead">
            <div className="acc-lead-cabeza">
              <span className="acc-avatar">LF</span>
              <div>
                <b>Lucía Fernández</b>
                <small>Entró por WhatsApp hace 1 min</small>
              </div>
              <span className="acc-etiqueta">Nuevo</span>
            </div>
            <dl className="acc-datos">
              <div><dt>Modelo</dt><dd>Honda Wave 110</dd></div>
              <div><dt>Pago</dt><dd>Cuotas con DNI</dd></div>
              <div><dt>Vendedor</dt><dd>Marcos Ríos</dd></div>
            </dl>
            <div className="acc-interes">
              <span>Ganas de comprar</span>
              <b>82</b>
              <i><span style={{ '--v': 0.82 }} /></i>
            </div>
          </div>
        </div>

        <div className="acc-vitrina-texto">
          <h2 id="acc-vitrina-titulo">Cada consulta de WhatsApp entra al CRM con el modelo, la forma de pago y un vendedor asignado.</h2>
          <ul className="acc-beneficios">
            <li>Bot de WhatsApp listo para usar</li>
            <li>Campañas de Facebook e Instagram armadas en minutos</li>
            <li>Los leads se reparten solos entre tus vendedores</li>
          </ul>
        </div>
      </aside>
    </div>
  )
}

// Contraseña con botón para mostrarla (recomendado por la guía de Chrome para formularios de acceso).
export function CampoClave({ id, nombre = 'password', autoComplete, value, onChange, error, pista, required = true, minLength, enterKeyHint = 'go', etiqueta = 'Contraseña', accion }) {
  const [ver, setVer] = useState(false)
  return (
    <div className="acc-campo">
      <div className="acc-etiqueta-fila">
        <label htmlFor={id}>{etiqueta}</label>
        {accion}
      </div>
      {pista && <p id={`${id}-pista`} className="acc-pista">{pista}</p>}
      <div className="acc-clave">
        <input
          id={id}
          name={nombre}
          type={ver ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          required={required}
          minLength={minLength}
          enterKeyHint={enterKeyHint}
          aria-describedby={pista ? `${id}-pista` : undefined}
          data-error={`${id}-error`}
          spellCheck={false}
        />
        <button type="button" className="acc-ver" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
          {ver ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l18 18" /><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c6 0 9.5 7 9.5 7a16.6 16.6 0 0 1-3 3.8M6.5 6.6A16.4 16.4 0 0 0 2.5 12S6 19 12 19a9.3 9.3 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
        </button>
      </div>
      {error}
    </div>
  )
}
