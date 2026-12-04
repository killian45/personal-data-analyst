import { db } from '../database/db'
import { createHabit } from '../database/habits'
import type { HabitDefinitionInput } from '../database/validation'
import { messages } from '../i18n'

/**
 * Optional starter habits offered on the welcome screen (Phase 4, spec
 * "Starter habits and demo data", 2026-12-04): none ticked by default;
 * only the ticked ones are created, named in the app's language. They are
 * ordinary habits (not demo data).
 */

export const STARTER_HABITS = ['mood', 'energy', 'water', 'exercise', 'meditated', 'feeling'] as const
export type StarterHabit = (typeof STARTER_HABITS)[number]

export function starterDefinition(key: StarterHabit): HabitDefinitionInput {
  const t = messages().welcome
  const name = t.starterHabits[key].name
  switch (key) {
    case 'mood':
    case 'energy':
      return { name, type: 'number', unit: null, dailyAggregation: 'mean' }
    case 'water':
      return { name, type: 'number', unit: 'ml', dailyAggregation: 'sum' }
    case 'exercise':
      return { name, type: 'stopwatch' }
    case 'meditated':
      return { name, type: 'checkbox' }
    case 'feeling':
      return { name, type: 'label', labelOptions: [...t.feelingLabels] }
  }
}

/** Creates the chosen starter habits in the order of the list, all or none. */
export async function createStarterHabits(chosen: readonly StarterHabit[]): Promise<void> {
  if (chosen.length === 0) return
  await db.transaction('rw', db.habits, async () => {
    for (const key of STARTER_HABITS) {
      if (chosen.includes(key)) await createHabit(starterDefinition(key))
    }
  })
}
