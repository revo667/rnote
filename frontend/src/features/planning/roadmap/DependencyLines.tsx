import { useId } from 'react'

export interface DependencyEdgeGeometry {
  id: string
  fromStageId: string
  toStageId: string
  fromX: number
  fromY: number
  toX: number
  toY: number
  active?: boolean
  overdue?: boolean
  label?: string
}

export interface DependencyLinesProps {
  width: number
  height: number
  edges: DependencyEdgeGeometry[]
}

function buildConnectorPath(edge: DependencyEdgeGeometry): string {
  const { fromX, fromY, toX, toY } = edge
  const dx = toX - fromX

  if (dx >= 18) {
    const curvature = Math.min(48, Math.max(18, dx * 0.45))
    return `M ${fromX} ${fromY} C ${fromX + curvature} ${fromY}, ${
      toX - curvature
    } ${toY}, ${toX} ${toY}`
  }

  // Orthogonal detour when dependent stage begins before predecessor ends
  const midY = fromY + (toY - fromY) * 0.5
  const rightHook = fromX + 14
  const leftHook = toX - 14
  return `M ${fromX} ${fromY} L ${rightHook} ${fromY} L ${rightHook} ${midY} L ${leftHook} ${midY} L ${leftHook} ${toY} L ${toX} ${toY}`
}

export function DependencyLines({
  width,
  height,
  edges,
}: DependencyLinesProps) {
  const markerSeed = useId()
  if (edges.length === 0 || width <= 0 || height <= 0) return null

  const normalMarker = `${markerSeed}-arrow`
  const activeMarker = `${markerSeed}-arrow-active`
  const overdueMarker = `${markerSeed}-arrow-overdue`

  return (
    <svg
      className="rn-rm-deps-svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <defs>
        <marker
          id={normalMarker}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 1 1.5 L 7 4 L 1 6.5 z" className="rn-rm-dep-arrow" />
        </marker>
        <marker
          id={activeMarker}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M 1 1.5 L 7 4 L 1 6.5 z"
            className="rn-rm-dep-arrow is-active"
          />
        </marker>
        <marker
          id={overdueMarker}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M 1 1.5 L 7 4 L 1 6.5 z"
            className="rn-rm-dep-arrow is-overdue"
          />
        </marker>
      </defs>

      {edges.map((edge) => {
        const marker = edge.overdue
          ? `url(#${overdueMarker})`
          : edge.active
            ? `url(#${activeMarker})`
            : `url(#${normalMarker})`

        return (
          <g key={edge.id}>
            <path
              d={buildConnectorPath(edge)}
              fill="none"
              markerEnd={marker}
              className={`rn-rm-dep-path ${edge.active ? 'is-active' : ''} ${
                edge.overdue ? 'is-overdue' : ''
              }`.trim()}
            >
              {edge.label && <title>{edge.label}</title>}
            </path>
            <circle
              cx={edge.fromX}
              cy={edge.fromY}
              r="2.4"
              className={`rn-rm-dep-origin ${edge.active ? 'is-active' : ''}`.trim()}
            />
          </g>
        )
      })}
    </svg>
  )
}
