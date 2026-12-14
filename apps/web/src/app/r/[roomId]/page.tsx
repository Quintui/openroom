import { Suspense } from 'react'
import { RoomView } from '@/components/room/room-view'

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense>
      <Room params={params} />
    </Suspense>
  )
}

// the room id is only known per request: read it inside the Suspense boundary
async function Room({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  return <RoomView roomId={roomId} />
}
