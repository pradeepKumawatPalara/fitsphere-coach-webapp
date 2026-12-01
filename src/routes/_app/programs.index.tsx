import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { DEFAULT_PROGRAM_FILTERS, type ProgramFilters } from '@/features/programs/program-queries'
import { ProgramsPage } from '@/features/programs/programs-page'

// /programs: the Programs page (D08.3). Search, type, level and the templates switch live in the URL, so a
// refresh or a shared link keeps them. Anything not valid falls back to the default.
const searchSchema = z.object({
  q: z.string().max(80).optional().catch(undefined),
  type: z.enum(['standard', 'live']).optional().catch(undefined),
  level: z.enum(['beginner', 'intermediate', 'advanced']).optional().catch(undefined),
  templates: z.boolean().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/programs/')({
  validateSearch: searchSchema,
  component: function Programs() {
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const filters: ProgramFilters = {
      search: search.q ?? DEFAULT_PROGRAM_FILTERS.search,
      type: search.type ?? DEFAULT_PROGRAM_FILTERS.type,
      level: search.level ?? DEFAULT_PROGRAM_FILTERS.level,
      templates: search.templates ?? DEFAULT_PROGRAM_FILTERS.templates,
    }
    return (
      <ProgramsPage
        filters={filters}
        onFilters={(next) =>
          void navigate({
            replace: true,
            search: {
              q: next.search === '' ? undefined : next.search,
              type: next.type === 'all' ? undefined : next.type,
              level: next.level === 'any' ? undefined : next.level,
              templates: next.templates ? true : undefined,
            },
          })
        }
        onOpen={(programId) => void navigate({ to: '/programs/$programId', params: { programId } })}
      />
    )
  },
})
