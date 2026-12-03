import { useId } from 'react'

import { Switch } from '@/components/ui/switch'
import type { ClientServices } from '@/lib/api'
import { SERVICES } from './add-client-schema'

/** The five coaching-service switches with the board's wording. Used by Add client and Coaching services. */
export function ServiceSwitches({
  value,
  onChange,
  disabled = false,
  layout = 'list',
  hideLegend = false,
}: {
  value: ClientServices
  onChange: (next: ClientServices) => void
  disabled?: boolean
  /** Keep the "Coaching services" label for screen readers only (the Profile card already has it as its title). */
  hideLegend?: boolean
  /** "list": one switch per line (narrow dialog). "row": tiles side by side, wrapping (wide dialog). */
  layout?: 'list' | 'row'
}) {
  const prefix = useId()
  const row = layout === 'row'
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className={hideLegend ? 'sr-only' : 'mb-1 p-0 text-sm font-medium'}>Coaching services</legend>
      <div className={row ? 'grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2' : undefined}>
        {SERVICES.map((s) => {
          const label = `${prefix}-${s.key}`
          return (
            <div
              key={s.key}
              className={row ? 'flex items-center gap-3 rounded-xl border border-border px-3 py-2' : 'flex items-center gap-3 border-t border-border py-2.5 first:border-t-0'}
            >
              <div className="flex-1">
                <b id={label} className="block text-sm">
                  {s.title}
                </b>
                <span className="text-xs text-muted-foreground">{s.text}</span>
              </div>
              <Switch aria-labelledby={label} disabled={disabled} checked={value[s.key]} onCheckedChange={(checked) => onChange({ ...value, [s.key]: checked })} />
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}
