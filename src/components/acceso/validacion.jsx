import { useEffect } from 'react'

// Validación de formularios según Modern Web Guidance (Chrome):
// - el error se muestra recién cuando el usuario terminó el campo (:user-invalid) o intentó enviar;
// - aria-invalid y aria-describedby acompañan al estado visual (el error se enlaza solo mientras se ve);
// - al enviar con errores no aparece el globito del navegador: se enfoca el primer campo con error y su texto se lee.
// Cada campo indica el id de su mensaje de error en data-error.
const soportaUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)')

function enlazarError(el, visible) {
  const id = el.dataset.error
  if (!id) return
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id)
  if (visible) ids.push(id)
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '))
  else el.removeAttribute('aria-describedby')
}

// `clave`: cambiala cuando el formulario se vuelve a montar (por ejemplo, dentro de un diálogo que alterna pantallas).
export function useValidacion(formRef, clave) {
  useEffect(() => {
    const form = formRef.current
    if (!form) return undefined
    const tocados = new WeakSet()
    const esCampo = (el) => el?.matches?.('input:not([type="hidden"]), select, textarea')

    const sincronizar = (el) => {
      if (!esCampo(el)) return
      const invalido = soportaUserInvalid ? el.matches(':user-invalid') : tocados.has(el) && !el.validity.valid
      if (!soportaUserInvalid) el.classList.toggle('acc-invalido', invalido)
      el.setAttribute('aria-invalid', invalido ? 'true' : 'false')
      enlazarError(el, invalido)
    }

    form.querySelectorAll('input, select, textarea').forEach((el) => {
      el.setAttribute('aria-invalid', 'false')
      enlazarError(el, false)
    })

    let primero = null
    const alSalir = (e) => { if (esCampo(e.target) && e.target.value) tocados.add(e.target); sincronizar(e.target) }
    const alEscribir = (e) => { if (e.target.getAttribute?.('aria-invalid') === 'true') sincronizar(e.target) }
    const alInvalido = (e) => {
      e.preventDefault() // sin el globito del navegador: el error se ve en el formulario
      tocados.add(e.target)
      sincronizar(e.target)
      // 'invalid' llega una vez por campo: se enfoca el primero cuando terminaron todos.
      if (!primero) {
        primero = e.target
        setTimeout(() => { primero?.focus(); primero = null }, 0)
      }
    }

    form.addEventListener('blur', alSalir, true)
    form.addEventListener('input', alEscribir)
    form.addEventListener('change', alSalir, true)
    form.addEventListener('invalid', alInvalido, true)
    return () => {
      form.removeEventListener('blur', alSalir, true)
      form.removeEventListener('input', alEscribir)
      form.removeEventListener('change', alSalir, true)
      form.removeEventListener('invalid', alInvalido, true)
    }
  }, [formRef, clave])
}

// Mensaje de error de un campo: oculto hasta que el campo queda inválido (ver acceso.css).
export function ErrorCampo({ id, children }) {
  return (
    <p id={id} className="acc-error-campo">
      <svg role="img" aria-label="Error" viewBox="0 0 20 20" width="16" height="16">
        <circle cx="10" cy="10" r="9" fill="currentColor" />
        <path d="M10 5.5v5.5M10 13.8v.2" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span>{children}</span>
    </p>
  )
}
