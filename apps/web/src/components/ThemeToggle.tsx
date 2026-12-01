import { Moon, Sun, SunMoon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useThemeStore, type ThemePreference } from '@/stores/theme'

const THEMES: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'system', label: 'System theme', icon: SunMoon },
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'dark', label: 'Dark theme', icon: Moon },
]

export function ThemeToggle() {
  const { preference, setPreference } = useThemeStore()
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-[var(--radius-control)] border border-border bg-surface p-0.5">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={preference === value}
          aria-label={label}
          title={label}
          onClick={() => setPreference(value)}
          className={cn(
            'flex size-10 items-center justify-center rounded-[8px] text-muted-foreground hover:text-foreground',
            preference === value && 'bg-accent text-accent-foreground',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  )
}
