import { cn } from '@/lib/utils'

function FieldGroup({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="field-group"
      className={cn(
        'group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4',
        className,
      )}
      {...props}
    />
  )
}

function Field({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation="vertical"
      className={cn('group/field flex w-full flex-col gap-2 data-[invalid=true]:text-destructive', className)}
      {...props}
    />
  )
}

export { Field, FieldGroup }
