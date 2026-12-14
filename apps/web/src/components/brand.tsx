import { cn } from '@/lib/utils'

export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8 shrink-0 text-primary', className)} aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="currentColor" />
      <path d="M8 9.5h11.5a3 3 0 0 1 3 3V24H11a3 3 0 0 1-3-3Z" fill="#cfcac0" />
      <path d="M11 7h12a2 2 0 0 1 2 2v8l-5 5h-9Z" fill="white" />
      <path d="M20 22v-4a1 1 0 0 1 1-1h4Z" fill="#a39d91" />
    </svg>
  )
}

export function Wordmark(): React.JSX.Element {
  return (
    <span className="wordmark" translate="no">
      <Logo />
      openroom
    </span>
  )
}

/** A miniature paper board, shared by the entry screens. */
export function BoardArt({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 360 260" className={cn('pointer-events-none text-primary', className)} aria-hidden>
      <defs>
        <filter id="paper-shadow" x="-35%" y="-35%" width="180%" height="190%">
          <feDropShadow dx="0" dy="7" stdDeviation="6" floodColor="#2b2925" floodOpacity=".13" />
        </filter>
      </defs>
      <g transform="translate(48 63) rotate(-11)" filter="url(#paper-shadow)">
        <path d="M0 0H112V91L91 112H0Z" fill="#ffdf73" />
        <path d="M91 112V91H112Z" fill="#efb542" />
        <path d="M25 35H81M25 53H68M25 71H49" stroke="#99650d" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g transform="translate(184 94) rotate(9)" filter="url(#paper-shadow)">
        <path d="M0 0H119V97L97 119H0Z" fill="#bcebd7" />
        <path d="M97 119V97H119Z" fill="#86cfb0" />
        <path
          d="M30 58Q42 69 48 81Q66 48 91 31"
          fill="none"
          stroke="#14785c"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="7"
        />
      </g>
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeWidth="3.5">
        <path d="M183 48C209 17 239 34 219 49C195 66 206 4 269 71L251 68M269 71L266 54" />
        <path d="M39 184L27 194M57 190L52 208M27 169L13 170" />
      </g>
      <g transform="translate(274 174) rotate(-7)" filter="url(#paper-shadow)">
        <path d="M0 0L42 25L21 29L11 48Z" fill="currentColor" stroke="white" strokeWidth="3" strokeLinejoin="round" />
      </g>
    </svg>
  )
}
