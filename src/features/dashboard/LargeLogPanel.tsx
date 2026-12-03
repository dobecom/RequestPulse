import { BarChart3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ParsedLogFile } from '../logs/types'

const HOUR = 3_600_000
const MAX_FILLED_HOURS = 2_000

interface ChartClickState {
  activeTooltipIndex?: number | string
  activeIndex?: number | string
}

interface LargeLogPanelProps {
  file: ParsedLogFile
  onLoadRange?: (fileId: string, start: number, end: number) => void
}

const hourLabel = (timestamp: number) =>
  new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ')

const formatCount = (value: number) => value.toLocaleString('en-US')

/**
 * Whole-file hourly overview of a log that is too large to hold in detail, with
 * a UTC range picker that loads the matching rows on demand.
 */
export function LargeLogPanel({ file, onLoadRange }: LargeLogPanelProps) {
  const overview = file.overview!
  const hours = useMemo(() => {
    const { buckets } = overview
    const toPoint = (start: number, bucket?: (typeof buckets)[number]) => {
      const count = bucket?.count ?? 0
      const client = bucket?.clientErrors ?? 0
      const server = bucket?.serverErrors ?? 0
      return {
        start,
        label: hourLabel(start),
        count,
        success: count - client - server,
        client,
        server,
      }
    }
    if (!buckets.length) return []
    const first = buckets[0].start
    const last = buckets[buckets.length - 1].start
    if ((last - first) / HOUR > MAX_FILLED_HOURS) {
      return buckets.map((bucket) => toPoint(bucket.start, bucket))
    }
    // Empty hours stay visible so gaps in the evidence are not hidden.
    const byStart = new Map(buckets.map((bucket) => [bucket.start, bucket]))
    const points = []
    for (let start = first; start <= last; start += HOUR) {
      points.push(toPoint(start, byStart.get(start)))
    }
    return points
  }, [overview])

  const loaded = useMemo(() => {
    const { start, end } = overview.window
    let from = hours.findIndex((hour) => hour.start + HOUR > start)
    if (from < 0) from = 0
    let to = from
    for (let i = from; i < hours.length && hours[i].start < end; i += 1) to = i
    return { from, to }
  }, [hours, overview.window])

  const [from, setFrom] = useState(loaded.from)
  const [to, setTo] = useState(loaded.to)

  const valid = from <= to && from >= 0 && to < hours.length
  let selectedCount = 0
  if (valid) for (let i = from; i <= to; i += 1) selectedCount += hours[i].count
  const canLoad = Boolean(onLoadRange && file.source)

  return (
    <section className="chart-card large-log-panel" aria-label="Large file overview">
      <div className="chart-card__header">
        <div>
          <span className="eyebrow">Large file overview</span>
          <h3>
            <BarChart3 size={18} /> All {formatCount(overview.totalRows)} requests by UTC hour
          </h3>
        </div>
        {canLoad && (
          <span className="chart-hint">Select an hour bar, or pick a range, to load its rows</span>
        )}
      </div>
      <p className="source-format-note" role="alert">
        {file.name}: {formatCount(file.rows.length)} of {formatCount(overview.totalRows)} requests
        are loaded in detail ({hourLabel(overview.window.start)} to{' '}
        {hourLabel(overview.window.end - 1)} UTC). This overview covers every request; the
        filters, timeline and raw rows below cover the loaded range only.
      </p>
      <div className="chart-container chart-container--short">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={hours}
            margin={{ top: 10, right: 18, left: -4, bottom: 2 }}
            onClick={(state) => {
              if (!canLoad) return
              const chartState = state as ChartClickState
              const index = Number(chartState.activeTooltipIndex ?? chartState.activeIndex)
              if (Number.isInteger(index) && hours[index]) {
                setFrom(index)
                setTo(index)
              }
            }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e6e8eb" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: '#616161' }}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fontSize: 11, fill: '#616161' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              labelFormatter={(value) => `${String(value)} UTC`}
              contentStyle={{
                borderRadius: 10,
                border: '1px solid #d6d6d6',
                boxShadow: '0 8px 24px rgba(0,0,0,.12)',
              }}
            />
            <Legend iconType="circle" iconSize={8} />
            {hours[loaded.from] && hours[loaded.to] && (
              <ReferenceArea
                x1={hours[loaded.from].label}
                x2={hours[loaded.to].label}
                fill="#0f6cbd"
                fillOpacity={0.1}
                stroke="#0f6cbd"
                strokeOpacity={0.4}
              />
            )}
            <Bar dataKey="success" name="Other" stackId="requests" fill="#0f6cbd" cursor="pointer" />
            <Bar dataKey="client" name="4xx" stackId="requests" fill="#d98b00" cursor="pointer" />
            <Bar dataKey="server" name="5xx" stackId="requests" fill="#c4314b" cursor="pointer" />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {canLoad && hours.length > 0 && (
        <div className="large-log-controls">
          <label className="scope-select">
            <span>From (UTC hour)</span>
            <select value={from} onChange={(event) => setFrom(Number(event.target.value))}>
              {hours.map((hour, index) => (
                <option key={hour.start} value={index}>
                  {hour.label}
                </option>
              ))}
            </select>
          </label>
          <label className="scope-select">
            <span>To (UTC hour, inclusive)</span>
            <select value={to} onChange={(event) => setTo(Number(event.target.value))}>
              {hours.map((hour, index) => (
                <option key={hour.start} value={index}>
                  {hour.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button"
            disabled={!valid || selectedCount === 0}
            onClick={() =>
              onLoadRange?.(file.id, hours[from].start, hours[to].start + HOUR)
            }
          >
            Load selected range
          </button>
          <span className="large-log-controls__count">
            {valid
              ? `${formatCount(selectedCount)} requests selected`
              : 'Choose a start hour before the end hour'}
            {valid && selectedCount > overview.rowLimit
              ? ` · only the first ${formatCount(overview.rowLimit)} will load; narrow the range for the rest`
              : ''}
          </span>
        </div>
      )}
    </section>
  )
}
