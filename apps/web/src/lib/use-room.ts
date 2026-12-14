'use client'

import { useEffect, useReducer, useState } from 'react'
import type { Room, RoomEvent } from '@openroom/shared'

// same origin: next.config.ts forwards /api/rooms to the agent server
export const AGENT_URL = '/api'

function reduce(room: Room | null, event: RoomEvent): Room | null {
  if (event.type === 'snapshot') return event.room
  if (!room) return room
  switch (event.type) {
    case 'segment': {
      const segments = room.segments.filter(s => s.id !== event.segment.id)
      if (!event.segment.final && !event.segment.text) return { ...room, segments } // an emptied live draft
      const at = segments.findIndex(s => s.startMs > event.segment.startMs)
      if (at === -1) segments.push(event.segment)
      else segments.splice(at, 0, event.segment)
      return { ...room, segments }
    }
    case 'note': {
      const i = room.notes.findIndex(n => n.id === event.note.id)
      const notes = i === -1 ? [...room.notes, event.note] : room.notes.map(n => (n.id === event.note.id ? event.note : n))
      return { ...room, notes }
    }
    case 'board':
      return { ...room, board: event.board }
    case 'activity':
      return { ...room, activity: [...room.activity, event.activity] }
    case 'suggestion':
      return { ...room, suggestions: [...(room.suggestions ?? []), event.suggestion] }
    case 'helper':
      return { ...room, helper: event.helper }
    case 'status':
      return { ...room, status: event.status }
    case 'notice':
      return { ...room, notice: event.notice }
    case 'participants':
      return { ...room, participants: event.participants }
  }
}

/** Live room state from the agent server (Server-Sent Events; the browser reconnects on its own). */
export function useRoom(roomId: string) {
  const [room, dispatch] = useReducer(reduce, null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let seen = false
    const source = new EventSource(`${AGENT_URL}/rooms/${roomId}/events`)
    source.onmessage = e => {
      seen = true
      dispatch(JSON.parse(e.data) as RoomEvent)
    }
    // a 404 closes the stream for good: the room doesn't exist (or the server restarted)
    source.onerror = () => {
      if (!seen && source.readyState === EventSource.CLOSED) setMissing(true)
    }
    return () => source.close()
  }, [roomId])

  return { room, missing }
}

/** Ask from the board. `selection` describes what the person selected on the whiteboard ("about this"). */
export async function askClaude(roomId: string, text: string, selection?: string[]) {
  const res = await fetch(`${AGENT_URL}/rooms/${roomId}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, from: 'Board', selection }),
  })
  if (!res.ok) throw new Error(`Ask failed (${res.status})`)
}

export async function createRoom(body: Record<string, unknown>): Promise<{ id: string; url: string }> {
  const res = await fetch(`${AGENT_URL}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : `Could not start (${res.status})`)
  return json
}
