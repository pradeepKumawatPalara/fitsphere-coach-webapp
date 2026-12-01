import { EmptyState } from '@/components/page-states'
import { tabBySlug } from './client-page-tabs'

// A section of the client page whose task is not built yet: it says so instead of pretending to work.
export function ClientSoonTab({ slug }: { slug: string }) {
  const tab = tabBySlug(slug)
  if (!tab) return <EmptyState title="We could not find that section">Choose one of the sections above.</EmptyState>
  return <EmptyState title={`${tab.label} is coming soon`}>This section arrives with its own task. Nothing is lost: it will fill in from what you and your client already log.</EmptyState>
}
