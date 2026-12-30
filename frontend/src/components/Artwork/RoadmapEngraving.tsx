import { useId } from 'react'

export function RoadmapEngraving() {
  const hatch = useId()
  const silver = '#e0e5ff'
  return (
    <svg
      className="rn-plan-print"
      viewBox="0 0 760 150"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id={hatch} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(18)">
          <path stroke={silver} d="M0 1H3" />
        </pattern>
      </defs>
      <rect width="760" height="150" fill="#2226b8" />
      <g fill="none" stroke={silver} strokeWidth=".7" transform="translate(446 51)">
        {[29, 48, 75, 105, 155, 214, 317].map((r) => (
          <circle key={r} r={r} opacity=".53" />
        ))}
        {[0, 1, 2].map((n) => (
          <ellipse key={n} rx={235 + n * 8} ry={41 + n * 3} transform="rotate(-13)" opacity=".8" />
        ))}
        {Array.from({ length: 96 }, (_, i) => (
          <path
            key={i}
            d={`M0 10V${i % 6 ? 16 + ((i * 23) % 37) : 490}`}
            transform={`rotate(${i * 3.75})`}
            opacity={i % 6 ? 0.82 : 0.37}
          />
        ))}
        <path d="M0-24L4-4L25 0L4 4L0 24L-4 4L-25 0L-4-4Z" fill={silver} />
      </g>
      {Array.from({ length: 92 }, (_, i) => (
        <circle key={i} cx={(i * 137) % 760} cy={(i * i * 13) % 149} r={i % 7 ? 0.67 : 1.55} fill={silver} />
      ))}
      <circle cx="238" cy="50" r="32" fill="#14168a" stroke={silver} />
      <circle cx="238" cy="50" r="31" fill={`url(#${hatch})`} />
      <path d="M228 20Q260 52 228 80A32 32 0 0 0 228 20" fill="#14168a" />
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${84 + i * 3}Q128 ${141 + i * 3} 257 ${104 + i * 3}T537 ${98 + i * 3}T760 ${75 + i * 4}`}
          stroke={silver}
          strokeWidth=".65"
          fill="none"
          opacity=".66"
        />
      ))}
      {Array.from({ length: 13 }, (_, i) => {
        const x = 434 - i * 6 - i * i * 0.58,
          y = 73 + i * 3 + i * i * 0.28,
          w = 24 + i * 7
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <path d={`M0 0h${w}v15h-${w}z`} fill="#12147c" stroke={silver} />
            <path d={`M0 0h${w}l-9 3h-${w}z`} fill={silver} />
            <path d={`M-9 3h${w}v11h-${w}z`} fill={`url(#${hatch})`} />
          </g>
        )
      })}
    </svg>
  )
}
