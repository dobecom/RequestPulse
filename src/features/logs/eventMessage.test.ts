import { describe, expect, it } from 'vitest'
import { formatEventMessage } from './eventMessage'

describe('provider event message formatting', () => {
  it('substitutes positional values once, preserves empty positions, and supports string/control escapes', () => {
    expect(formatEventMessage(
      'Worker %1!s!%nPool: %3%tState: %2%%.%0ignored',
      ['%3 literal', '', 'Orders'],
    )).toBe('Worker %3 literal\nPool: Orders\tState: %.')
    expect(formatEventMessage('%10 / %1', [
      'first', '', '', '', '', '', '', '', '', 'tenth',
    ])).toBe('tenth / first')
  })

  it.each([
    ['Pool %2', ['1234']],
    ['Code %1!08x!', ['255']],
    ['Status %%1234', []],
    ['Unsupported %q', []],
  ] as const)('does not present an incompletely resolved template as a formatted message: %s', (template, values) => {
    expect(formatEventMessage(template, [...values])).toBeUndefined()
  })
})
