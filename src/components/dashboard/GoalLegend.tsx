import { bandDays } from '../../goals/goalRange'
import type { GoalBand } from '../../goals/goalRange'
import type { DateRange } from '../../stats/delta'
import type { Observation } from '../../stats/subjects'
import { messages } from '../../i18n'

interface GoalLegendProps {
  /** Goals covering some of the shown dates. */
  bands: readonly GoalBand[]
  daily: readonly Observation[]
  range: DateRange
  /** Null for yes/no habits ("done"). */
  formatLevel: ((value: number) => string) | null
  per: 'day' | 'night'
}

/** How each goal is going in the shown dates (one sentence per goal target). */
export function GoalLegend({ bands, daily, range, formatLevel, per }: GoalLegendProps) {
  if (bands.length === 0) return null
  const t = messages().dashboard.goal
  const levelText = (band: GoalBand) => {
    if (formatLevel === null) return messages().goalText.done
    const level = t.level(band.atMost, formatLevel(band.level))
    return band.pace ? t.pace(level) : level
  }
  return (
    <div className="space-y-1 text-xs text-slate-600">
      {bands.map((band) => {
        const { inRange, total } = bandDays(band, daily, range)
        return <p key={band.id}>{t.summary(band.title, levelText(band), inRange, total, per)}</p>
      })}
    </div>
  )
}
