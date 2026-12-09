'use client'

/**
 * Meridian Desk — settings section card.
 * Same shell as the chart cards (monochrome zinc, uppercase micro header)
 * with an optional one-line muted description under the header bar.
 */

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function SettingsCard({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('rounded-lg border border-border bg-card', className)}>
      <header className="flex h-10 items-center justify-between gap-2 border-b border-border px-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
        {action}
      </header>
      {description && (
        <p className="px-4 pt-3 text-xs leading-relaxed text-muted-foreground">{description}</p>
      )}
      <div className={cn('p-3 sm:p-4', bodyClassName)}>{children}</div>
    </section>
  )
}
