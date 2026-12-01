import { EmptyState } from '@/components/page-states'

// Placeholder until the client calendar is built (board "02a · Client calendar"). The address
// /clients/<id>/calendar follows CW-D-21 (calendar lives inside each client), which is still Proposed.
// The client's name, back link and tabs come from the client page around it (D05.2).
export function ClientCalendarPlaceholder() {
  return <EmptyState title="Calendar is coming soon">The week and month view arrives with the calendar tasks.</EmptyState>
}
