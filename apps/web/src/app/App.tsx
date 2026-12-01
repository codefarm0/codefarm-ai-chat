import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { ApiError } from '@/api/client'
import { ChatPage } from '@/features/chat/ChatPage'
import { AppLayout } from '@/features/layout/AppLayout'

const DevToolbar = lazy(() => import('@/mocks/DevToolbar').then((m) => ({ default: m.DevToolbar })))

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <ChatPage /> },
      { path: '/c/:conversationId', element: <ChatPage /> },
      { path: '*', element: <ChatPage /> },
    ],
  },
])

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Don't retry client errors such as 401 or 404.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  })
}

export function App({ mock }: { mock: boolean }) {
  const [queryClient] = useState(makeQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      {mock && (
        <Suspense fallback={null}>
          <DevToolbar />
        </Suspense>
      )}
    </QueryClientProvider>
  )
}
