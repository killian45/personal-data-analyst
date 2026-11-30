import type { Habit, HabitType } from '../database/types'

/** Tests only: a made-up habit (label habits get the options good / very good / bad). */
export function testHabit(id: string, name: string, type: HabitType, extra: Partial<Habit> = {}): Habit {
  const common = {
    id,
    name,
    color: '#000000',
    archived: false,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'pending' as const,
    revision: 1,
    syncedRevision: null,
  }
  switch (type) {
    case 'number':
      return { ...common, type, unit: null, labelOptions: null, dailyAggregation: 'sum', target: null, ...extra } as Habit
    case 'label':
      return { ...common, type, unit: null, labelOptions: ['good', 'very good', 'bad'], ...extra } as Habit
    default:
      return { ...common, type, unit: null, labelOptions: null, ...extra } as Habit
  }
}

/** Tests only: a made-up label habit with the given options. */
export function testHabitWithOptions(id: string, name: string, labelOptions: string[]): Habit {
  return testHabit(id, name, 'label', { labelOptions } as Partial<Habit>)
}
