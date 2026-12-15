import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queries'
import { Toaster } from '@/components/Toaster'
import { AssistantEditorPage } from '@/features/assistants/AssistantEditorPage'
import { AssistantsPage } from '@/features/assistants/AssistantsPage'
import { ArchivedPage } from '@/features/conversations/ArchivedPage'
import { LoginPage, RegisterPage } from '@/features/auth/AuthPages'
import { ChatPage } from '@/features/chat/ChatPage'
import { DocumentsPage } from '@/features/documents/DocumentsPage'
import { AppLayout } from '@/features/layout/AppLayout'
import { ProjectPage } from '@/features/projects/ProjectPage'
import { SettingsPage } from '@/features/settings/SettingsPage'

const DevToolbar = lazy(() => import('@/mocks/DevToolbar').then((m) => ({ default: m.DevToolbar })))

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <ChatPage /> },
      { path: '/c/:conversationId', element: <ChatPage /> },
      { path: '/archived', element: <ArchivedPage /> },
      { path: '/documents', element: <DocumentsPage /> },
      { path: '/assistants', element: <AssistantsPage /> },
      { path: '/assistants/new', element: <AssistantEditorPage /> },
      { path: '/assistants/:assistantId', element: <AssistantEditorPage /> },
      { path: '/settings/:section?', element: <SettingsPage /> },
      { path: '/projects/:projectId', element: <ProjectPage /> },
      { path: '*', element: <ChatPage /> },
    ],
  },
])

function makeQueryClient() {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // A session that expires mid-use: re-check who is signed in, and the layout sends
      // the user to the sign-in screen.
      onError(error, query) {
        if (error instanceof ApiError && error.status === 401 && query.queryKey !== queryKeys.me) {
          void client.invalidateQueries({ queryKey: queryKeys.me, exact: true })
        }
      },
    }),
    defaultOptions: {
      queries: {
        // Don't retry client errors such as 401 or 404.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  })
  return client
}

export function App({ mock }: { mock: boolean }) {
  const [queryClient] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
      {mock && (
        <Suspense fallback={null}>
          <DevToolbar />
        </Suspense>
      )}
    </QueryClientProvider>
  )
}
