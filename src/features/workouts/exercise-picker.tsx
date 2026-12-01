import { useId, useRef, useState } from 'react'
import { LoaderCircle, Search, X } from 'lucide-react'

import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import type { ExerciseHit } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useExerciseSearch } from './exercise-queries'

// The exercise picker of board "02b · F · Picking an exercise": type in the exercise row; Patterns and Equipment
// narrow the list; Exercises show name, muscle · equipment and where they come from (FitSphere or the gym). Only an
// exercise from the list can be chosen: there is no free text (CW-ADR-037). Keyboard: arrows move, Enter picks,
// Escape closes. The search itself is done by the API.

export type PickedExercise = Pick<
  ExerciseHit,
  'code' | 'customId' | 'name' | 'logType' | 'equipment' | 'pattern'
>

type Props = {
  /** Names the box for screen readers, e.g. "Exercise for row B". */
  label: string
  gymName: string
  onPick: (exercise: PickedExercise) => void
  autoFocus?: boolean
}

export function ExercisePicker({ label, gymName, onPick, autoFocus }: Props) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [equipment, setEquipment] = useState<string | null>(null)
  const [pattern, setPattern] = useState<string | null>(null)
  const debounced = useDebouncedValue(text, 200)
  const query = useExerciseSearch({ q: debounced, equipment, pattern })
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)

  const hits = query.data?.exercises ?? []
  const searching = debounced.trim() !== '' || equipment !== null || pattern !== null
  const showPanel = open && searching
  const current = hits[Math.min(active, Math.max(0, hits.length - 1))]

  function pick(hit: ExerciseHit) {
    onPick({
      code: hit.code,
      customId: hit.customId,
      name: hit.name,
      logType: hit.logType,
      equipment: hit.equipment,
      pattern: hit.pattern,
    })
    setText('')
    setOpen(false)
    setEquipment(null)
    setPattern(null)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => Math.min(i + 1, Math.max(0, hits.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      // Enter never submits the form from here: it picks, or does nothing
      e.preventDefault()
      if (showPanel && current) pick(current)
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }

  const optionId = (i: number) => `${listId}-o${i}`
  const facet = 'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold'

  return (
    <div className="relative min-w-0 flex-1">
      <div className="flex h-10 items-center gap-2 rounded-xl border-2 border-primary bg-card px-3">
        <Search aria-hidden="true" className="size-4 text-muted-foreground" />
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            showPanel && current ? optionId(Math.min(active, hits.length - 1)) : undefined
          }
          placeholder="Search exercises, e.g. squat"
          autoComplete="off"
          // a row the coach just added: typing starts there
          autoFocus={autoFocus}
          value={text}
          maxLength={80}
          onChange={(e) => {
            setText(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none placeholder:font-medium placeholder:text-muted-foreground"
        />
        {query.isFetching ? (
          <LoaderCircle
            aria-hidden="true"
            className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        ) : null}
      </div>

      {showPanel ? (
        <div className="absolute top-11 right-0 left-0 z-20 flex max-h-[26rem] flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-popover p-2 shadow-lg">
          {(query.data?.patterns.length ?? 0) > 0 ||
          (query.data?.equipment.length ?? 0) > 0 ||
          equipment ||
          pattern ? (
            <div role="group" aria-label="Narrow the list" className="flex flex-col gap-1.5 px-1.5 pt-1">
              {pattern || equipment ? (
                <div className="flex flex-wrap gap-1.5">
                  {[
                    pattern ? { k: 'p', v: pattern, clear: () => setPattern(null) } : null,
                    equipment ? { k: 'e', v: equipment, clear: () => setEquipment(null) } : null,
                  ]
                    .filter((x): x is { k: string; v: string; clear: () => void } => x !== null)
                    .map((x) => (
                      <button
                        key={x.k}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={x.clear}
                        className={cn(facet, 'border-foreground bg-foreground text-background')}
                        aria-label={`Remove filter ${x.v}`}
                      >
                        {x.v}
                        <X aria-hidden="true" className="size-3" />
                      </button>
                    ))}
                </div>
              ) : null}
              {!pattern && (query.data?.patterns.length ?? 0) > 0 ? (
                <FacetRow title="Patterns" items={query.data?.patterns ?? []} onChoose={setPattern} />
              ) : null}
              {!equipment && (query.data?.equipment.length ?? 0) > 0 ? (
                <FacetRow title="Equipment" items={query.data?.equipment ?? []} onChoose={setEquipment} />
              ) : null}
            </div>
          ) : null}

          <p
            className="px-2.5 pt-1 text-[0.6875rem] font-extrabold tracking-wider text-muted-foreground uppercase"
            id={`${listId}-h`}
          >
            Exercises
          </p>
          <ul id={listId} role="listbox" aria-labelledby={`${listId}-h`} className="flex flex-col">
            {hits.map((hit, i) => (
              <li
                key={hit.code ?? hit.customId ?? hit.name}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(hit)}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2',
                  i === active && 'bg-field',
                )}
              >
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{hit.name}</b>
                  <span className="block truncate text-xs font-semibold text-muted-foreground">
                    {[hit.pattern, hit.primaryMuscle, hit.equipment].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <small
                  className={cn(
                    'rounded-md px-2 py-0.5 text-xs font-bold',
                    hit.source === 'gym'
                      ? 'bg-tile-purple text-foreground'
                      : 'bg-av-orange text-av-orange-ink',
                  )}
                >
                  {hit.source === 'gym' ? gymName : 'FitSphere'}
                </small>
              </li>
            ))}
          </ul>
          {query.isError ? (
            <p role="alert" className="px-2.5 pb-2 text-sm font-semibold text-destructive">
              We could not search the exercises. Try again.
            </p>
          ) : hits.length === 0 && !query.isFetching && query.data ? (
            <p role="status" className="px-2.5 pb-2 text-sm text-muted-foreground">
              No exercises match “{debounced.trim() || pattern || equipment}”. Only exercises from the list
              can be added.
            </p>
          ) : null}
          {current?.videoUrl ? (
            <p className="border-t border-border px-2.5 pt-2 text-xs text-muted-foreground">
              {current.name}:{' '}
              <a
                href={current.videoUrl}
                target="_blank"
                rel="noreferrer"
                onMouseDown={(e) => e.preventDefault()}
                className="font-extrabold text-accent-text hover:underline"
              >
                Watch the demo video
              </a>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function FacetRow({
  title,
  items,
  onChoose,
}: {
  title: string
  items: Array<{ name: string; count: number }>
  onChoose: (v: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[0.6875rem] font-extrabold tracking-wider text-muted-foreground uppercase">
        {title}
      </span>
      {items.map((f) => (
        <button
          key={f.name}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChoose(f.name)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-bold hover:bg-field"
        >
          {f.name}
          <span className="text-muted-foreground">{f.count}</span>
        </button>
      ))}
    </div>
  )
}
