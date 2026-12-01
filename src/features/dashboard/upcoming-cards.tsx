// The right column of the design: Today's to-do and the Live feed. Their data comes with D09.3 (tasks, and the
// feed of what clients log); until then each card keeps its place in the layout and says what will appear.

export function TodoCard() {
  return (
    <section aria-labelledby="todo-heading" className="rounded-[1.375rem] border border-border bg-card p-5">
      <h2 id="todo-heading" className="text-lg font-extrabold">
        Today&apos;s to-do
      </h2>
      <div className="mt-3 rounded-2xl bg-field p-4">
        <p className="text-sm font-bold">No tasks yet</p>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">Your tasks for today will be listed here.</p>
      </div>
    </section>
  )
}

export function LiveFeedCard() {
  return (
    <section aria-labelledby="live-feed-heading" className="rounded-[1.375rem] border border-border bg-card p-5">
      <h2 id="live-feed-heading" className="text-lg font-extrabold">
        Live feed
      </h2>
      <div className="mt-3.5 rounded-2xl bg-field p-4">
        <p className="text-sm font-bold">No activity yet</p>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">Workouts, meals and check-ins your clients log will show here.</p>
      </div>
    </section>
  )
}
