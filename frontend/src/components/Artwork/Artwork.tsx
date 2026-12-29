import { useId } from 'react'
import type { ArtworkProps } from '../../design/types'

const series = (length: number) => Array.from({ length }, (_, i) => i)
const ink = '#191baa'
const paper = '#d9dcff'

// A continuous copperplate landscape. The central motif survives narrow crops.
export function Artwork({ variant, className = '' }: ArtworkProps) {
  const id = useId()
  const wide = variant === 'today'
  const radius = variant === 'assistant' ? 45 : 35
  return (
    <svg
      className={`rn-print rn-print--${variant} ${className}`}
      aria-hidden="true"
      viewBox={wide ? '0 0 1080 210' : '320 0 440 210'}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <pattern id={id} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">
          <rect width="3" height="3" fill={paper} />
          <path d="M0 1H3" stroke={ink} strokeWidth="1.55" />
        </pattern>
        <radialGradient id={id + 'sky'}>
          <stop stopColor="#464eff" />
          <stop offset="1" stopColor="#16189e" />
        </radialGradient>
        <pattern id={id + 'dots'} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".75" fill={paper} />
        </pattern>
      </defs>
      <rect width="1080" height="210" fill={`url(#${id}sky)`} />
      <g transform="translate(540 84)" stroke={paper} fill="none">
        {series(180).map((i) => (
          <path
            key={i}
            transform={`rotate(${i * 2})`}
            d={`M0 ${radius + 6}V${i % 5 ? 63 + ((i * 19) % 60) : 560}`}
            opacity={i % 5 ? 0.68 : 0.32}
            strokeWidth={i % 3 ? 0.55 : 1.15}
          />
        ))}
        {[52, 77, 128, 196, 298, 404].map((r) => (
          <circle
            key={r}
            r={r}
            opacity=".6"
            strokeWidth=".8"
            strokeDasharray={r === 77 ? '2 3' : undefined}
          />
        ))}
        <circle r={radius} fill={`url(#${id})`} strokeWidth="2" />
        <path d="M-15 -32Q35 -14 14 32A35 35 0 0 0 -15 -32" fill={ink} stroke="none" />
        <ellipse rx="236" ry="25" transform="rotate(-12)" />
        <ellipse rx="236" ry="27" transform="rotate(-12)" opacity=".55" />
        <circle cx="177" cy="-54" r="7" fill={paper} />
      </g>
      {series(80).map((i) => (
        <path
          key={i}
          transform={`translate(${(i * 379) % 1080} ${(i * i * 23 + 11) % 130}) scale(${i % 7 ? 0.3 : 1})`}
          fill={paper}
          d="M0-6L1-1L6 0L1 1L0 6L-1 1L-6 0L-1-1Z"
        />
      ))}
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(540 0) scale(${side} 1)`}>
          <path d="M0 171L160 135L218 143L293 100L311 109L384 61L421 77L490 39L560 56V220H0Z" fill={ink} />
          {series(48).map((i) => (
            <path
              key={i}
              d={`M0 ${171 + i} Q170 ${118 + i * 2} 218 ${143 + i * 2} L${293 + i} ${100 + i * 3}l18 9 73 -48 37 16 69 -38 70 17`}
              stroke={paper}
              fill="none"
              strokeWidth={i % 4 === 0 ? 1.5 : 0.6}
              opacity={0.88 - i / 70}
            />
          ))}
          <path d="M0 170Q110 122 225 163T555 88V220H0Z" fill={ink} />
          <path d="M0 170Q110 122 225 163T555 88V220H0Z" fill={`url(#${id}dots)`} />
          {series(20).map((i) => (
            <path
              key={i}
              d={`M0 ${196 + i} Q85 ${142 + i} 184 ${175 + i * 1.5} L${136 - i} ${136 + i * 1.7} Q70 ${116 + i} 0 ${161 + i}`}
              fill={ink}
              stroke={paper}
              strokeWidth="1"
            />
          ))}
          <path
            d="M0 161Q75 111 136 136L184 175Q90 140 0 196Z"
            fill={`url(#${id})`}
            stroke={paper}
            strokeWidth="2"
          />
          {series(9).map((i) => (
            <path
              key={i}
              d={`M4 ${160 + i * 3.6} Q76 ${115 + i * 3} ${131 + i * 5} ${137 + i * 4}`}
              stroke={ink}
              fill="none"
            />
          ))}
        </g>
      ))}
    </svg>
  )
}
