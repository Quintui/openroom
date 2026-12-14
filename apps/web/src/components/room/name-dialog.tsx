'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { saveName } from '@/lib/name'

/** Asked once per device: the name on your cursor and on what you ask Claude. */
export function NameDialog({ open, current, onDone }: { open: boolean; current: string; onDone: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) return
        // closing without saving: keep the old name, or stay anonymous
        saveName(current)
        onDone()
      }}
    >
      <DialogContent className="sm:max-w-sm">
        {open && <NameForm current={current} onDone={onDone} />}
      </DialogContent>
    </Dialog>
  )
}

function NameForm({ current, onDone }: { current: string; onDone: () => void }) {
  const [name, setName] = useState(current)
  return (
    <form
      className="grid gap-4"
      onSubmit={e => {
        e.preventDefault()
        saveName(name)
        onDone()
      }}
    >
      <DialogHeader>
        <DialogTitle>What’s your name?</DialogTitle>
        <DialogDescription>Others see it on your cursor and on what you ask Claude.</DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        aria-label="Your name"
        placeholder="Your name"
        autoComplete="given-name"
        maxLength={80}
        value={name}
        onChange={e => setName(e.target.value)}
      />
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            saveName(current)
            onDone()
          }}
        >
          {current ? 'Cancel' : 'Skip'}
        </Button>
        <Button type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
