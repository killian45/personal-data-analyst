import type { CreateHabitInput } from '../../database/habits'
import { parseNumberInput } from '../../logging/buildEntryInput'
import { messages } from '../../i18n'

import { allowsEmptyDayRule } from '../../habits/emptyDays'
import type { EmptyDayRule } from '../../habits/emptyDays'
import { parseDateDMY } from '../../logging/dateTimeInput'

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

/**
 * The "A day with no entry counts as 0" rule to save from the edit form:
 * null when it is off or the habit cannot have it. `existing` keeps the
 * stored end date of an archived habit. Throws, with a message for the
 * user, when the start date is not a valid dd/mm/yyyy date.
 */
export function emptyDayRuleFromForm(form: HabitFormValues, existing: EmptyDayRule | null): EmptyDayRule | null {
  if (!form.emptyDayZero || !allowsEmptyDayRule({ type: form.type, dailyAggregation: form.dailyAggregation })) return null
  const from = parseDateDMY(form.emptyDayFrom)
  if (from === null) throw new Error(messages().habitForm.emptyDayFromInvalid)
  return { from, until: existing?.until ?? null }
}
