import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { createProject, deleteProject, updateProject } from '@/api/mutations'
import { queryKeys } from '@/api/queries'
import type { CreateProjectRequest, UpdateProjectRequest } from '@/api/types'

export function useProjectActions() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const create = useCallback(
    async (body: CreateProjectRequest) => {
      const project = await createProject(body)
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      await navigate(`/projects/${project.id}`)
    },
    [navigate, queryClient],
  )

  const update = useCallback(
    async (id: string, patch: UpdateProjectRequest) => {
      await updateProject(id, patch)
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    },
    [queryClient],
  )

  /** The chats and files stay, so every list that shows a project has to reload. */
  const remove = useCallback(
    async (id: string) => {
      await deleteProject(id)
      await navigate('/')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allConversations }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allDocuments }),
        queryClient.invalidateQueries({ queryKey: ['conversation'] }),
        queryClient.invalidateQueries({ queryKey: ['document'] }),
      ])
    },
    [navigate, queryClient],
  )

  return { create, update, remove }
}
