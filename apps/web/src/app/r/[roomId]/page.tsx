import { Suspense } from 'react'
import { BoardRoom } from '@/components/board-room'

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense>
      {params.then(({ roomId }) => (
        <BoardRoom roomId={roomId} />
      ))}
    </Suspense>
  )
}
