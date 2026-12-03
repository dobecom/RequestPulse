import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LogRow, ParsedLogFile } from '../logs/types'
import { W3Dashboard } from './W3Dashboard'

vi.mock('./TimelineChart', () => ({ TimelineChart: () => null }))

function row(day: string, value: string, index = 0): LogRow {
  return {
    id: `${day}:${index}`,
    kind: 'w3svc',
    sourceName: 'synthetic.log',
    sourceLine: index + 1,
    timestamp: Date.parse(`${day}T00:00:00Z`),
    utcDay: day,
    values: { 'time-taken': value, 'sc-status': '200' },
    raw: '',
  }
}

function file(rows: LogRow[]): ParsedLogFile {
  return {
    id: 'synthetic', name: 'synthetic.log', kind: 'w3svc',
    fields: ['time-taken', 'sc-status'], rows, warnings: [], size: 0,
  }
}

function stat(label: string) {
  return within(screen.getByText(label).closest('article')!)
}

describe('W3Dashboard timing statistics', () => {
  it('switches to a large UTC day and recalculates statistics after filtering', () => {
    const largeDay = Array.from({ length: 400_000 }, (_, index) =>
      row('2026-11-27', index % 2 ? '3' : '1', index),
    )
    largeDay[largeDay.length - 1].values['time-taken'] = '9'
    render(<W3Dashboard files={[file([row('2026-11-26', '7'), ...largeDay])]} />)

    expect(stat('Maximum time-taken').getByText('7 ms')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '2026-11-27' }))
    expect(stat('Matching requests').getByText((400_000).toLocaleString())).toBeInTheDocument()
    expect(stat('Average time-taken').getByText('2 ms')).toBeInTheDocument()
    expect(stat('Maximum time-taken').getByText('9 ms')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum time taken' }), {
      target: { value: '5' },
    })
    expect(stat('Matching requests').getByText('1')).toBeInTheDocument()
    expect(stat('Average time-taken').getByText('9 ms')).toBeInTheDocument()
    expect(stat('Maximum time-taken').getByText('9 ms')).toBeInTheDocument()
  })

  it('explains NCSA normalization and shows no timing statistics', () => {
    const ncsa = row('2026-11-27', '')
    delete ncsa.values['time-taken']
    render(<W3Dashboard files={[{ ...file([ncsa]), sourceFormat: 'ncsa', truncated: { loaded: 1, total: 5 } }]} />)

    expect(screen.getByRole('note')).toHaveTextContent(/NCSA common log format.*UTC/)
    expect(screen.getByRole('alert')).toHaveTextContent(/only the first 1 of 5 requests/)
    expect(stat('Average time-taken').getByText('—')).toBeInTheDocument()
  })

  it('shows the whole-file overview and loads a selected UTC range', () => {
    const start = Date.parse('2026-11-27T00:00:00Z')
    const bucket = (hours: number, count: number) => ({
      start: start + hours * 3_600_000,
      count,
      clientErrors: 0,
      serverErrors: 0,
      firstByte: 0,
      endByte: 0,
      firstLine: 1,
    })
    const onLoadRange = vi.fn()
    render(
      <W3Dashboard
        onLoadRange={onLoadRange}
        files={[
          {
            ...file([row('2026-11-27', '1')]),
            truncated: { loaded: 1, total: 9 },
            source: new File([''], 'synthetic.log'),
            overview: {
              totalRows: 9,
              rowLimit: 5,
              window: { start, end: start + 1 },
              buckets: [bucket(0, 1), bucket(1, 3), bucket(2, 5)],
            },
          },
        ]}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/1 of 9 requests are loaded in detail/)
    fireEvent.change(screen.getByLabelText('To (UTC hour, inclusive)'), { target: { value: '2' } })
    expect(screen.getByText(/9 requests selected · only the first 5 will load/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('From (UTC hour)'), { target: { value: '1' } })
    expect(screen.getByText(/8 requests selected/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load selected range' }))
    expect(onLoadRange).toHaveBeenCalledWith(
      'synthetic',
      start + 3_600_000,
      start + 3 * 3_600_000,
    )
  })

  it('ignores non-finite timing values and shows no statistics for empty matches', () => {
    const values = ['0', '10', '21', '-', 'Infinity']
    render(<W3Dashboard files={[file(values.map((value, index) =>
      row('2026-11-27', value, index),
    ))]} />)

    expect(stat('Average time-taken').getByText('10 ms')).toBeInTheDocument()
    expect(stat('Maximum time-taken').getByText('21 ms')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('/api/orders'), {
      target: { value: '/not-present' },
    })
    expect(stat('Average time-taken').getByText('\u2014')).toBeInTheDocument()
    expect(stat('Maximum time-taken').getByText('\u2014')).toBeInTheDocument()
  })

  it('shows no statistics when every timing value is invalid', () => {
    render(<W3Dashboard files={[file([row('2026-11-27', '-')])]} />)
    expect(stat('Average time-taken').getByText('\u2014')).toBeInTheDocument()
    expect(stat('Maximum time-taken').getByText('\u2014')).toBeInTheDocument()
  })
})
