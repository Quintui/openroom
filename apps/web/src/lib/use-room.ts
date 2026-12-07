'use client'

import { useEffect, useReducer } from 'react'
import type { Room, RoomEvent } from '@openroom/shared'

export const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? 'http://localhost:4111'

function reduce(room: Room | null, event: RoomEvent): Room | null {
  if (event.type === 'snapshot') return event.room
  if (!room) return room
  switch (event.type) {
    case 'segment': {
      const i = room.segments.findIndex(s => s.id === event.segment.id)
      const segments = [...room.segments]
      if (i === -1) {
        const at = segments.findIndex(s => s.startMs > event.segment.startMs)
        if (at === -1) segments.push(event.segment)
        else segments.splice(at, 0, event.segment)
      } else segments[i] = event.segment
      return { ...room, segments }
    }
    case 'rail':
      return { ...room, rail: [...room.rail, event.item] }
    case 'board':
      return { ...room, board: event.board }
    case 'status':
      return { ...room, status: event.status }
    case 'participants':
      return { ...room, participants: event.participants }
  }
}

/** Live room state from the agent server (Server-Sent Events, reconnects on its own). */
export function useRoom(roomId: string) {
  const [room, dispatch] = useReducer(reduce, null)

  useEffect(() => {
    const source = new EventSource(`${AGENT_URL}/rooms/${roomId}/events`)
    source.onmessage = e => dispatch(JSON.parse(e.data) as RoomEvent)
    return () => source.close()
  }, [roomId])

  return room
}

export async function askClaude(roomId: string, text: string) {
  await fetch(`${AGENT_URL}/rooms/${roomId}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, from: 'Board' }),
  })
}
