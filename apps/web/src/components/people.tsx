import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { initials } from '@/lib/format'

export function Speaker({ name }: { name: string }): React.JSX.Element {
  const tone: number = ((name.codePointAt(0) ?? 0) + name.length) % 5
  return (
    <Avatar size="sm" className="speaker" data-tone={tone} aria-label={name}>
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}

export function People({ names }: { names: string[] }): React.JSX.Element | null {
  if (!names.length) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <AvatarGroup aria-label={names.join(', ')}>
          {names.slice(0, 4).map((name: string): React.JSX.Element => (
            <Speaker name={name} key={name} />
          ))}
          {names.length > 4 && <AvatarGroupCount>+{names.length - 4}</AvatarGroupCount>}
        </AvatarGroup>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{names.join(', ')}</TooltipContent>
    </Tooltip>
  )
}
