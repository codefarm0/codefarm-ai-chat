import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { updateSettings } from '@/api/mutations'
import { queryKeys } from '@/api/queries'
import type { UpdateSettingsRequest, UserSettings } from '@/api/types'

/** Optimistic, so a switch moves at once. Goes back, and throws, if the server refuses. */
export function useUpdateSettings() {
  const queryClient = useQueryClient()
  return useCallback(
    async (patch: UpdateSettingsRequest) => {
      const before = queryClient.getQueryData<UserSettings>(queryKeys.settings)
      queryClient.setQueryData<UserSettings>(queryKeys.settings, (s) => s && { ...s, ...patch })
      try {
        const updated = await updateSettings(patch)
        queryClient.setQueryData(queryKeys.settings, updated)
        return updated
      } catch (e) {
        queryClient.setQueryData(queryKeys.settings, before)
        throw e
      }
    },
    [queryClient],
  )
}
