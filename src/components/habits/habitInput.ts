import type { CreateHabitInput } from '../../database/habits'
import { parseNumberInput } from '../../logging/buildEntryInput'
import { messages } from '../../i18n'

import type { HabitFormValues } from './habitTypes'

/**
 * The habit to save from the habit form's typed values (Data Logging and
 * "Create a new habit" in the goal form). Throws, with a message for the
 * user, when the daily target is not a number.
 */
export function habitInputFromForm(form: HabitFormValues): CreateHabitInput {
  let target: number | null = null
  if (form.type === 'number' && form.target.trim() !== '') {
    try {
      target = parseNumberInput(form.target)
    } catch {
      throw new Error(messages().habitList.targetNotNumber)
    }
  }
  return {
    name: form.name,
    type: form.type,
    unit: form.unit || null,
    labelOptions: form.type === 'label' ? form.labelOptions.split(',').map((option) => option.trim()) : null,
    color: form.color,
    dailyAggregation: form.dailyAggregation,
    target,
  }
}
