import { createFileRoute, notFound } from '@tanstack/react-router'

import { UiGallery } from '@/features/dev/ui-gallery'

// A developer page: it exists only when running locally.
export const Route = createFileRoute('/dev/ui')({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: UiGallery,
})
