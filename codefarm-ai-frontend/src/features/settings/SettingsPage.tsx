import { NavLink, Navigate, useParams } from 'react-router'
import { cn } from '@/lib/utils'
import { PageHeader } from '../layout/PageHeader'
import { DataSection } from './DataSection'
import { ModelsSection } from './ModelsSection'
import { PersonalisationSection } from './PersonalisationSection'
import { ProfileSection } from './ProfileSection'
import { ToolsSection } from './ToolsSection'
import { UsageSection } from './UsageSection'

const SECTIONS = [
  { id: 'profile', label: 'Profile', Section: ProfileSection },
  { id: 'personalisation', label: 'Personalisation', Section: PersonalisationSection },
  { id: 'models', label: 'Models', Section: ModelsSection },
  { id: 'tools', label: 'Tools', Section: ToolsSection },
  { id: 'usage', label: 'Usage', Section: UsageSection },
  { id: 'data', label: 'Data and export', Section: DataSection },
]

export function SettingsPage() {
  const { section } = useParams()
  const current = SECTIONS.find((s) => s.id === section)
  if (!current) return <Navigate to="/settings/profile" replace />
  return (
    <>
      <PageHeader>
        <h1 className="flex-1 font-display text-base font-semibold md:text-lg">Settings</h1>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-5 px-4 pt-4 pb-20 sm:px-8 md:flex-row md:items-start md:gap-8 md:pt-8">
          <nav aria-label="Settings sections" className="-mx-4 flex shrink-0 gap-1 overflow-x-auto px-4 md:mx-0 md:w-[200px] md:flex-col md:px-0">
            {SECTIONS.map((s) => (
              <NavLink
                key={s.id}
                to={`/settings/${s.id}`}
                className={({ isActive }) =>
                  cn('flex h-11 shrink-0 items-center rounded-[10px] px-3 text-sm hover:bg-muted md:h-10', isActive && 'bg-accent font-semibold text-accent-foreground hover:bg-accent')
                }
              >
                {s.label}
              </NavLink>
            ))}
          </nav>
          <div key={current.id} className="flex min-w-0 flex-1 flex-col gap-6">
            <current.Section />
          </div>
        </div>
      </div>
    </>
  )
}
