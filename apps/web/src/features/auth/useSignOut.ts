import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { logout } from '@/api/mutations'
import { useComposerStore } from '@/stores/composer'
import { useInspector } from '../inspector/store'
import { resetStreams } from '@/stores/streams'
import { toastError } from '@/stores/toast'

/** Ends the session and forgets everything cached for this user, drafts included. */
export function useSignOut() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useCallback(async () => {
    try {
      await logout()
    } catch {
      toastError('Couldn’t sign out. Check your connection and try again.')
      return
    }
    resetStreams()
    useInspector.getState().close()
    useComposerStore.setState({ drafts: {}, errors: {}, attachments: {}, pending: {}, newChat: { temporary: false } })
    // Clear first: the sign-in page would otherwise still see the cached user and bounce back.
    queryClient.clear()
    await navigate('/login', { replace: true })
  }, [navigate, queryClient])
}
