import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'

// React Query's default of 3 retries, except for a rejected session: apiFetch has already signed
// the user out, and asking again only gets another 401.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => !(error instanceof ApiError && error.status === 401) && failureCount < 3,
    },
  },
})
