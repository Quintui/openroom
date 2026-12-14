'use client'

import { useSyncExternalStore } from 'react'

/**
 * Your name on this device: shown on your cursor on the board and sent with
 * what you ask Claude. Asked once, kept in localStorage. An empty string means
 * "asked, prefers to stay anonymous"; null means never asked.
 */
const KEY = 'openroom:name'
const EVENT = 'openroom:name'

export function saveName(name: string) {
  localStorage.setItem(KEY, name.trim().slice(0, 80))
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useName() {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY),
    () => '',
  )
}
