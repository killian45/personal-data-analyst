import { aggregate } from '../../dashboard/periods'
import type { Aggregation } from '../../dashboard/periods'
import { bandLevel } from '../../goals/goalRange'
import type { GoalBand } from '../../goals/goalRange'
import { messages } from '../../i18n'
import type { DateRange } from '../../stats/delta'
import type { Observation } from '../../stats/subjects'

import { DataTable } from './DataTable'
import { GoalLegend } from './GoalLegend'
import { fullPeriodLabel } from './periodLabels'
import { TimeSeriesChart } from './TimeSeriesChart'

interface GoalChartProps {
  title: string
  daily: readonly Observation[]
  range: DateRange
  aggregation: Aggregation
  bands: readonly GoalBand[]
  formatValue: (value: number) => string
}

/** One measure with its goal lines, for panels whose own chart shows something else (spending by category). */
export function GoalChart({ title, daily, range, aggregation, bands, formatValue }: GoalChartProps) {
  const t = messages().dashboard
  const series = aggregate(daily, range, aggregation)
  const points = series
  return (
    <div className="space-y-2 border-t border-slate-200 pt-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      <TimeSeriesChart
        points={points}
        kind="bar"
        aggregation={aggregation}
        seriesName={title}
        formatValue={formatValue}
        formatTick={formatValue}
        goalLevels={[...new Set(bands.map((band) => bandLevel(band, aggregation, false)))]}
      />
      <GoalLegend bands={bands} daily={daily} range={range} formatLevel={formatValue} per="day" />
      <DataTable
        caption={t.valuesCaption(title)}
        detailHeader={t.daysHeader}
        rows={points.map((point) => ({
          label: fullPeriodLabel(point.period, aggregation),
          value: point.value === null ? t.noData : formatValue(point.value),
          detail: String(point.n),
        }))}
      />
    </div>
  )
}
