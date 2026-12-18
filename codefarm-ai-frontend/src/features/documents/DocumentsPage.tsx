import { PageHeader } from '../layout/PageHeader'
import { FilesPanel } from './FilesPanel'
import { PassageSearch } from './PassageSearch'

export function DocumentsPage() {
  return (
    <>
      <PageHeader>
        <h1 className="flex-1 font-display text-base font-semibold md:text-lg">Documents</h1>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-6 pb-20 sm:px-6">
          <p className="text-sm text-muted-foreground">Your library: every chat can use the files you add here. Files you added to a project or a chat are listed too, but they stay private to it.</p>
          <FilesPanel />
          <PassageSearch />
        </div>
      </div>
    </>
  )
}
