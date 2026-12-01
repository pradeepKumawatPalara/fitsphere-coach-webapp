import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

/** Coloured stat tile from the boards: label and round icon on top, big value, then a note or control. */
export function StatTile({
  tone,
  dot,
  icon: Icon,
  label,
  value,
  className,
  children,
}: {
  tone: string
  dot: string
  icon: LucideIcon
  label: string
  value: string
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('flex min-h-32 flex-col gap-1.5 rounded-[1.375rem] px-[1.125rem] py-4', tone, className)}>
      <div className="flex items-center justify-between text-[0.8125rem] font-extrabold">
        {label}
        <span className={cn('flex size-[1.875rem] items-center justify-center rounded-full text-white', dot)}>
          <Icon aria-hidden="true" className="size-[0.9375rem]" strokeWidth={2.4} />
        </span>
      </div>
      <p className="mt-auto text-4xl leading-[38px] font-extrabold tracking-tight">{value}</p>
      {children}
    </div>
  )
}
