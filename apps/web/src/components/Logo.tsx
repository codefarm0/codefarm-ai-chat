import { cn } from '@/lib/utils'

/** The Codefarm sprout mark from the mockups. */
export function Logo({ className, size = 18 }: { className?: string; size?: number }) {
  return (
    <span aria-hidden className={cn('flex items-center justify-center bg-primary text-primary-foreground', className)}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 21v-8" />
        <path d="M12 13c0-4 3-7 8-7 0 4-3 7-8 7z" />
        <path d="M12 15c0-3-2.5-5.5-7-5.5 0 3 2.5 5.5 7 5.5z" />
      </svg>
    </span>
  )
}
