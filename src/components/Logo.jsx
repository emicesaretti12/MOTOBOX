// Marca Kyrios (de SEN): una K de cintas en ángulo con el degradé azul eléctrico → celeste de la identidad SEN.
export function LogoIcono({ tam = 34, fondo = true }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 40 40" aria-hidden="true" className="k-logo-icono">
      <defs>
        <linearGradient id="k-cinta-a" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#1A4DFF" />
          <stop offset="1" stopColor="#2EC4FF" />
        </linearGradient>
        <linearGradient id="k-cinta-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2E9BFF" />
          <stop offset="1" stopColor="#1A4DFF" />
        </linearGradient>
        <linearGradient id="k-fondo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0E1D3D" />
          <stop offset="1" stopColor="#060E22" />
        </linearGradient>
      </defs>
      {fondo && <rect width="40" height="40" rx="11" fill="url(#k-fondo)" />}
      {fondo && <rect x="0.5" y="0.5" width="39" height="39" rx="10.5" fill="none" stroke="#2E6BFF" strokeOpacity="0.45" />}
      {/* trazo vertical de la K */}
      <path d="M11 9h6v22h-6z" fill="url(#k-cinta-a)" />
      {/* cinta de arriba, en ángulo */}
      <path d="M17 20 26.5 9H33L23 20z" fill="url(#k-cinta-a)" />
      {/* cinta de abajo, plegada */}
      <path d="M17 20h6l10 11h-6.5z" fill="url(#k-cinta-b)" />
    </svg>
  )
}

export default function Logo({ tam = 34, claro = true, cuenta }) {
  return (
    <span className={`k-logo ${claro ? 'claro' : ''}`}>
      <LogoIcono tam={tam} />
      <span className="k-logo-textos">
        <span className="k-logo-nombre">kyrios</span>
        {cuenta && <span className="k-logo-cuenta">{cuenta}</span>}
      </span>
    </span>
  )
}
