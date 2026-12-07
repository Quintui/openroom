'use client'

import { useEffect, useRef, useState } from 'react'
import { Database, GitFork, Globe, ListChecks, Server, TriangleAlert, User } from 'lucide-react'
import { DIAGRAM_NODE, type Diagram as DiagramModel, type DiagramNode, type Point } from '@openroom/shared'
import { cn } from '@/lib/utils'
import { useSourceLink } from './focus'

const KIND = {
  step: { icon: ListChecks, className: '' },
  service: { icon: Server, className: '' },
  store: { icon: Database, className: 'bg-surface-2' },
  person: { icon: User, className: '' },
  external: { icon: Globe, className: 'border-dashed' },
  decision: { icon: GitFork, className: 'border-brand/40 bg-brand-soft' },
  risk: { icon: TriangleAlert, className: 'border-bad/35 bg-bad-soft [&_svg]:text-bad' },
} as const

const MOVE = 'transform 520ms var(--b-ease), opacity 260ms var(--b-ease)'

/**
 * The diagram the slow loop keeps. The server already placed every node and
 * routed every arrow (apps/agent/src/room/layout.ts), so this only draws:
 * HTML nodes over an SVG of arrows, scaled down to fit the card if needed.
 * Ids are stable, so nodes glide to new spots and new arrows draw themselves.
 */
export function Diagram({ diagram }: { diagram: DiagramModel }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = width && diagram.width ? Math.min(1, width / diagram.width) : 1
  const offset = width ? Math.max(0, (width - diagram.width * scale) / 2) : 0

  return (
    <div
      ref={box}
      className="relative w-full"
      style={{ height: diagram.height * scale, transition: 'height 520ms var(--b-ease)' }}
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: diagram.width,
          height: diagram.height,
          transform: `translate(${offset}px, 0) scale(${scale})`,
          transition: MOVE,
        }}
      >
        <svg className="absolute inset-0 overflow-visible" width={diagram.width} height={diagram.height}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="var(--b-ink-3)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          {diagram.edges.map(e =>
            e.points && e.points.length > 1 ? (
              <path
                key={e.id}
                d={roundedPath(e.points)}
                style={{ d: `path("${roundedPath(e.points)}")`, transition: 'd 520ms var(--b-ease)' } as React.CSSProperties}
                pathLength={1}
                strokeDasharray="1"
                className="animate-draw"
                fill="none"
                stroke="var(--b-ink-3)"
                strokeWidth={1.5}
                markerEnd="url(#arrow)"
              />
            ) : null,
          )}
        </svg>

        {diagram.edges.map(e =>
          e.label && e.labelAt ? (
            <div
              key={`${e.id}:label`}
              className="absolute top-0 left-0"
              style={{ transform: `translate(${e.labelAt.x}px, ${e.labelAt.y}px) translate(-50%, -50%)`, transition: MOVE }}
            >
              <span className="animate-rise block rounded-md bg-surface px-1.5 text-[13px] leading-5 whitespace-nowrap text-ink-2">
                {e.label}
              </span>
            </div>
          ) : null,
        )}

        {diagram.nodes.map(n => (
          <Node key={n.id} node={n} />
        ))}
      </div>
    </div>
  )
}

function Node({ node }: { node: DiagramNode }) {
  const { icon: Icon, className } = KIND[node.kind]
  const { active, props } = useSourceLink(node.segmentIds)
  return (
    <div
      className="absolute top-0 left-0"
      style={{ width: DIAGRAM_NODE.w, height: DIAGRAM_NODE.h, transform: `translate(${node.x ?? 0}px, ${node.y ?? 0}px)`, transition: MOVE }}
    >
      <button
        {...props}
        className={cn(
          'animate-rise flex size-full min-w-0 cursor-pointer flex-col justify-center overflow-hidden rounded-[10px] border border-line-2 bg-surface px-3 text-left transition-colors duration-200',
          className,
          active && 'border-ring ring-3 ring-brand-soft',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-ink-2" />
          <span className="truncate text-[15px] leading-tight font-semibold">{node.label}</span>
        </span>
        {node.detail && <span className="mt-0.5 block w-full truncate pl-6 text-[13px] leading-tight text-ink-2">{node.detail}</span>}
      </button>
    </div>
  )
}

/** A polyline with soft corners (r = 10), like a pen on a whiteboard. */
function roundedPath(points: Point[], r = 10) {
  const [first, ...rest] = points
  let d = `M ${first.x} ${first.y}`
  for (let i = 0; i < rest.length; i++) {
    const p = rest[i]
    const next = rest[i + 1]
    if (!next) {
      d += ` L ${p.x} ${p.y}`
      break
    }
    const prev = i === 0 ? first : rest[i - 1]
    const inLen = Math.hypot(p.x - prev.x, p.y - prev.y)
    const outLen = Math.hypot(next.x - p.x, next.y - p.y)
    const k = Math.min(r, inLen / 2, outLen / 2)
    const a = { x: p.x - ((p.x - prev.x) / inLen) * k, y: p.y - ((p.y - prev.y) / inLen) * k }
    const b = { x: p.x + ((next.x - p.x) / outLen) * k, y: p.y + ((next.y - p.y) / outLen) * k }
    d += ` L ${a.x} ${a.y} Q ${p.x} ${p.y} ${b.x} ${b.y}`
  }
  return d
}
