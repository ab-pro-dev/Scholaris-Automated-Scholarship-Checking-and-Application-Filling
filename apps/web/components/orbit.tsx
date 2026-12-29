export function SkipToContent({ onClick }: { onClick?: () => void }) {
  return (
    <a
      href="#main-content"
      onClick={onClick}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-md focus:bg-[var(--primary)] focus:text-[var(--on-primary)] focus:text-sm focus:font-bold"
    >
      Skip to main content
    </a>
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 text-[var(--ink)]">
      <svg viewBox="0 0 40 40" className="size-8 sm:size-10" fill="currentColor" aria-hidden="true">
        <path d="M1 11 18 19V35L1 27ZM39 11 22 19V35L39 27Z" />
        <path d="M20 0Q21 9 29 10Q21 11 20 17Q19 11 11 10Q19 9 20 0" fill="var(--accent-ink)" />
      </svg>
      <span className="orbit-name">Scholaris</span>
    </span>
  );
}

function Star({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <path transform={`translate(${x} ${y}) scale(${scale})`}
      d="M0-25Q2-3 25 0Q3 2 0 25Q-2 3-25 0Q-3-2 0-25" fill="currentColor" />
  );
}

export function OrbitBook() {
  return (
    <svg viewBox="0 0 580 500" className="orbit-book" aria-hidden="true">
      {Array.from({ length: 48 }, (_, i) => (
        <circle key={i} cx={(i * 131) % 530 + 20} cy={(i * i * 19) % 471 + 10}
          r={0.65 + (i % 3) * 0.5} fill="var(--star)" />
      ))}
      <circle cx="288" cy="249" r="185" fill="#254676" />
      <g transform="translate(288 249) rotate(-31)" stroke="var(--ring)" fill="none">
        {Array.from({ length: 6 }, (_, i) => (
          <ellipse key={i} rx={202 + i * 19} ry={70 + i * 18} opacity={1 - i * 0.13} />
        ))}
        <circle cx="212" r="10" fill="#ffb47e" />
      </g>
      <path d="M137 208q94-12 151 56 62-68 151-56l12 114q-92-3-163 62-81-64-164-62Z" fill="#fa9d64" />
      <path d="M151 190q87-3 137 74 57-79 137-74l9 113q-86 6-146 70-68-64-146-70Z" fill="#e4eaf3" />
      <path d="M177 166q74 21 111 98v108q-48-67-119-87Z" fill="#fff7e7" />
      <path d="M399 166q-74 21-111 98v108q48-67 119-87Z" fill="#b3cdef" />
      <g color="#ffc28e"><Star x={287} y={148} scale={2.5} /></g>
      <Star x={467} y={85} />
      <Star x={130} y={357} scale={0.65} />
    </svg>
  );
}
