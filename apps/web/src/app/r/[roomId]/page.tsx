import { Suspense } from 'react'
import { RoomView } from '@/components/room/room-view'

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense>
      {params.then(({ roomId }) => (
        <RoomView roomId={roomId} />
      ))}
    </Suspense>
  )
}
