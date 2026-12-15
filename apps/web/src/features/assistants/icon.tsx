import { Bot, GraduationCap, MessageCircle, Target, type LucideIcon } from 'lucide-react'
import type { Assistant } from '@/api/types'

/** Null is the general assistant. Built-in ones have their own icon. */
export function assistantIcon(assistant: Assistant | null | undefined): LucideIcon {
  if (!assistant) return MessageCircle
  if (assistant.builtIn && assistant.name === 'Tutor') return GraduationCap
  if (assistant.builtIn && assistant.name === 'Interview Coach') return Target
  return Bot
}
