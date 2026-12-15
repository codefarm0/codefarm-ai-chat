import { expect, it } from 'vitest'
import { relativeDay } from './relativeDay'

it('counts calendar days, not 24-hour periods', () => {
  const now = new Date(2026, 11, 15, 0, 30)
  const at = (day: number, hour = 23) => new Date(2026, 11, day, hour).toISOString()
  expect(relativeDay(at(15, 0), now)).toBe('Today')
  expect(relativeDay(at(14), now)).toBe('Yesterday')
  expect(relativeDay(at(12), now)).toBe('3 days ago')
  expect(relativeDay(at(6), now)).toBe('Last week')
  expect(relativeDay(at(1), now)).toMatch(/1/)
})
