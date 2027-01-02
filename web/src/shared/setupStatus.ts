import { useQuery } from '@tanstack/react-query'
import { setupApi } from './api'

export function useSetupStatus() {
  return useQuery({
    queryKey: ['setup', 'status'], queryFn: setupApi.status,
    retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
  })
}
