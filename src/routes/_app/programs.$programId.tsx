import { createFileRoute } from '@tanstack/react-router'

import { ProgramPage } from '@/features/programs/program-page'

// /programs/<id>: one program (D08.3 header; the builder is slice P3).
export const Route = createFileRoute('/_app/programs/$programId')({
  component: function ProgramRoute() {
    const { programId } = Route.useParams()
    const navigate = Route.useNavigate()
    return (
      <ProgramPage
        key={programId}
        programId={programId}
        onBack={() => void navigate({ to: '/programs' })}
        onOpen={(id) => void navigate({ to: '/programs/$programId', params: { programId: id } })}
      />
    )
  },
})
