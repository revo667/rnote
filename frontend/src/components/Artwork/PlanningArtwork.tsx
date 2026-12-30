import type { PlanningTemplateId } from '../../features/planning/types'
import { RoadmapEngraving } from './RoadmapEngraving'

const motifs = {
  mindnotes: 'M-40 20L-18-20 27-9 40 22-4 13-18-20M-40 20L-4 13 27-9',
  sport: 'M-60 0H-28L-17-15-6 28 8-32 19 9 28 0H60',
  academic: 'M-48-7L0-28 48-7 0 13ZM-30 2V18Q0 36 30 18V2M44-6V23',
  habit: 'M-30-10A32 32 0 1 1-27 17M-40-18L-30-9-18-22M-14 0L-4 11 15-12',
  goals: 'M0 0L33-31M20-18V-32L34-42V-31H48L35-18ZM0-11A11 11 0 1 0 11 0',
  reading: 'M0-13Q-18-25-40-19V19Q-20 12 0 25Q20 12 40 19V-19Q18-25 0-13V25M-47-10V26L0 31 47 26V-10',
}

export function PlanningArtwork({ kind }: { kind: PlanningTemplateId }) {
  if (kind === 'roadmap') return <RoadmapEngraving />
  const n = Object.keys(motifs).indexOf(kind)
  return (
    <svg
      className="rn-plan-print"
      viewBox="-130 -50 260 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g stroke="currentColor" fill="none" transform={`rotate(${n * 17})`}>
        {Array.from({ length: 52 }, (_, i) => (
          <ellipse
            key={i}
            rx={45 + i * 2.7}
            ry={37 + i * 1.6}
            transform={`rotate(${i * (n + 1) * 0.52})`}
            strokeWidth=".58"
            opacity={i % 5 ? 0.4 : 0.9}
          />
        ))}
      </g>
      <path transform="scale(.55)" d={motifs[kind]} stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
  )
}
