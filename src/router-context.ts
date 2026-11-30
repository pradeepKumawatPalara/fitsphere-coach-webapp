import type { QueryClient } from '@tanstack/react-query'

import type { AuthService } from '@/features/auth/auth-service'

export type RouterContext = { queryClient: QueryClient; auth: AuthService }
