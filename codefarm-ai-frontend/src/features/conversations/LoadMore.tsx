import { Button } from '@/components/ui/button'

interface Props {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean; fetchNextPage: () => unknown }
}

/** Loads the next page of a chat list. Shows nothing when everything is there. */
export function LoadMore({ query }: Props) {
  if (!query.hasNextPage) return null
  return (
    <div className="flex flex-col gap-1">
      {query.isFetchNextPageError && (
        <p role="alert" className="px-2.5 text-sm text-danger-foreground">
          Couldn’t load more chats.
        </p>
      )}
      <Button variant="ghost" className="h-11 w-full" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
        {query.isFetchingNextPage ? 'Loading…' : 'Show older chats'}
      </Button>
    </div>
  )
}
