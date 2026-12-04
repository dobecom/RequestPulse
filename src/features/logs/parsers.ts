import { parseEventLogFile } from './eventLogParser'
import {
  buildLegacyRow,
  detectLegacyFormat,
  scanLegacyIisLine,
  type LegacyFormat,
} from './legacyIisFormats'
import { parseConfigText } from '../config/configParser'
import { parseFrebText } from '../freb/frebParser'
import type {
  LogInputKind,
  LogOverviewBucket,
  LogRow,
  ParsedLogFile,
} from './types'

type TextLogKind = 'w3svc' | 'httperr'

const REQUIRED_FIELDS: Record<TextLogKind, string[]> = {
  w3svc: ['cs-uri-stem', 'time-taken'],
  httperr: ['s-reason', 's-queuename'],
}

const splitFields = (line: string) =>
  line
    .slice(line.indexOf(':') + 1)
    .trim()
    .split(/\s+/)
    .filter(Boolean)

const parseUtcTimestamp = (date?: string, time?: string) => {
  if (!date || !time) return Number.NaN
  const value = Date.parse(`${date}T${time}Z`)
  return Number.isFinite(value) ? value : Number.NaN
}

export function detectLogKind(fields: string[]): TextLogKind | null {
  const fieldSet = new Set(fields.map((field) => field.toLowerCase()))
  if (REQUIRED_FIELDS.w3svc.every((field) => fieldSet.has(field))) return 'w3svc'
  if (REQUIRED_FIELDS.httperr.every((field) => fieldSet.has(field))) return 'httperr'
  return null
}

/** Rows kept in detail for one text log; larger files get an hourly overview and on-demand ranges. */
export const MAX_TEXT_LOG_ROWS = 2_000_000

const MS_PER_HOUR = 3_600_000
const MS_PER_DAY = 86_400_000
const MAX_WARNINGS = 1_000

interface ParserOptions {
  rowLimit?: number
  /** Keep only rows whose UTC timestamp falls inside [start, end). */
  window?: { start: number; end: number }
  /** Line number of the first fed line when parsing a slice of a file. */
  startLine?: number
  /** `#Fields` directive that was active at the start of the slice. */
  fieldsLine?: string
  legacy?: LegacyFormat
  /** Summarize every row per UTC hour, with byte offsets into the source. */
  overview?: boolean
}

export const rowLimitWarning = (loaded: number, total: number) =>
  `Only ${loaded.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} requests are loaded in detail; the hourly overview covers all of them. Load another UTC range to inspect the rest.`

class TextLogParser {
  private fields: string[] = []
  private activeKind: TextLogKind | null = null
  private kind: TextLogKind | null = null
  private legacy: LegacyFormat | null | undefined
  private lineNumber = 0
  private skipped = 0
  private suppressed = 0
  private totalRows = 0
  private minTimestamp = Infinity
  private maxTimestamp = -Infinity
  private columns = { date: -1, time: -1, status: -1 }
  private fieldsLine: string | undefined
  private dayText = ''
  private dayMs = Number.NaN
  private utcDayStart = Number.NaN
  private utcDay = ''
  private lastBucket: LogOverviewBucket | undefined
  private readonly buckets = new Map<number, LogOverviewBucket>()
  private readonly rows: LogRow[] = []
  private readonly warnings: string[] = []
  private readonly rowLimit: number

  constructor(
    private readonly fileName: string,
    private readonly size: number,
    private readonly expectedKind?: TextLogKind,
    private readonly options: ParserOptions = {},
  ) {
    this.rowLimit = options.rowLimit ?? MAX_TEXT_LOG_ROWS
    this.lineNumber = (options.startLine ?? 1) - 1
    this.legacy = options.legacy
    if (options.fieldsLine) this.applyFields(options.fieldsLine)
  }

  private applyFields(line: string) {
    this.fieldsLine = line
    this.fields = splitFields(line)
    this.activeKind = detectLogKind(this.fields)
    this.columns = {
      date: this.fields.indexOf('date'),
      time: this.fields.indexOf('time'),
      status: this.fields.indexOf('sc-status'),
    }
  }

  private warn(message: string) {
    if (this.warnings.length < MAX_WARNINGS) this.warnings.push(message)
    else this.suppressed += 1
  }

  /** UTC timestamp of a W3C date/time pair, with a cached day for speed. */
  private timestampOf(date?: string, time?: string) {
    if (!date || !time) return Number.NaN
    if (time.length === 8 && time.charCodeAt(2) === 58 && time.charCodeAt(5) === 58) {
      const h = (time.charCodeAt(0) - 48) * 10 + time.charCodeAt(1) - 48
      const m = (time.charCodeAt(3) - 48) * 10 + time.charCodeAt(4) - 48
      const s = (time.charCodeAt(6) - 48) * 10 + time.charCodeAt(7) - 48
      if (h >= 0 && h < 24 && m >= 0 && m < 60 && s >= 0 && s < 60) {
        if (date !== this.dayText) {
          this.dayText = date
          this.dayMs = Date.parse(`${date}T00:00:00Z`)
        }
        if (Number.isFinite(this.dayMs)) return this.dayMs + ((h * 60 + m) * 60 + s) * 1000
      }
    }
    return parseUtcTimestamp(date, time)
  }

  private dayOf(timestamp: number) {
    const dayStart = Math.floor(timestamp / MS_PER_DAY) * MS_PER_DAY
    if (dayStart !== this.utcDayStart) {
      this.utcDayStart = dayStart
      this.utcDay = new Date(dayStart).toISOString().slice(0, 10)
    }
    return this.utcDay
  }

  private record(timestamp: number, status: string | undefined, offset: number, byteLength: number) {
    const start = Math.floor(timestamp / MS_PER_HOUR) * MS_PER_HOUR
    let bucket = this.lastBucket
    if (bucket?.start !== start) {
      bucket = this.buckets.get(start)
      if (!bucket) {
        bucket = {
          start,
          count: 0,
          clientErrors: 0,
          serverErrors: 0,
          firstByte: Infinity,
          endByte: 0,
          firstLine: this.lineNumber,
          fieldsLine: this.fieldsLine,
        }
        this.buckets.set(start, bucket)
      }
      this.lastBucket = bucket
    }
    bucket.count += 1
    const lead = status?.charCodeAt(0)
    if (lead === 52) bucket.clientErrors += 1
    else if (lead === 53) bucket.serverErrors += 1
    if (offset < bucket.firstByte) {
      bucket.firstByte = offset
      bucket.firstLine = this.lineNumber
      bucket.fieldsLine = this.fieldsLine
    }
    if (offset + byteLength > bucket.endByte) bucket.endByte = offset + byteLength
    this.totalRows += 1
  }

  /** Summarizes the line and says whether its row is kept in detail. */
  private admit(timestamp: number, status: string | undefined, offset: number, byteLength: number) {
    if (this.options.overview) this.record(timestamp, status, offset, byteLength)
    const { window } = this.options
    if (window && (timestamp < window.start || timestamp >= window.end)) return false
    if (this.rows.length >= this.rowLimit) {
      this.skipped += 1
      return false
    }
    if (timestamp < this.minTimestamp) this.minTimestamp = timestamp
    if (timestamp > this.maxTimestamp) this.maxTimestamp = timestamp
    return true
  }

  feed(rawLine: string, offset = 0, byteLength = 0) {
    this.lineNumber += 1
    const index = this.lineNumber - 1
    let line = rawLine
    if (this.lineNumber === 1) line = line.replace(/^\uFEFF/, '')
    if (line.endsWith('\r')) line = line.slice(0, -1)
    const trimmed = line.trim()
    if (!trimmed) return

    if (this.legacy === undefined && !this.fields.length && !trimmed.startsWith('#')) {
      this.legacy = detectLegacyFormat(trimmed)
      if (this.legacy && this.expectedKind && this.expectedKind !== 'w3svc') {
        throw new Error(
          `${this.fileName} is a W3SVC log in ${this.legacy === 'iis' ? 'IIS' : 'NCSA'} format, not ${this.expectedKind.toUpperCase()}.`,
        )
      }
    }

    if (this.legacy) {
      if (trimmed.startsWith('#')) return
      const scanned = scanLegacyIisLine(line, this.legacy)
      if (typeof scanned === 'string') {
        this.warn(`Line ${this.lineNumber}: ${scanned}`)
        return
      }
      if (!this.admit(scanned.timestamp, scanned.values['sc-status'], offset, byteLength)) return
      this.rows.push(
        buildLegacyRow(scanned, line, this.lineNumber, this.rows.length, this.fileName),
      )
      return
    }

    if (trimmed.toLowerCase().startsWith('#fields:')) {
      this.applyFields(trimmed)
      const detected = this.activeKind
      if (detected) {
        if (this.kind && this.kind !== detected) {
          this.warn(`Line ${index + 1}: log format changed within the file.`)
        }
        this.kind = detected
      }
      return
    }

    if (trimmed.startsWith('#')) return
    if (!this.fields.length) {
      this.warn(`Line ${index + 1}: skipped because no #Fields header was active.`)
      return
    }

    const activeKind = this.activeKind
    if (!activeKind) {
      this.warn(
        `Line ${index + 1}: #Fields is missing the required W3SVC or HTTPERR columns.`,
      )
      return
    }
    if (this.expectedKind && activeKind !== this.expectedKind) {
      throw new Error(
        `${this.fileName} is ${activeKind === 'w3svc' ? 'a W3SVC' : 'an HTTPERR'} log, not ${this.expectedKind.toUpperCase()}.`,
      )
    }

    const parts = trimmed.split(/\s+/)
    if (parts.length < this.fields.length) {
      this.warn(
        `Line ${index + 1}: expected ${this.fields.length} values but found ${parts.length}.`,
      )
      return
    }

    const timestamp = this.timestampOf(parts[this.columns.date], parts[this.columns.time])
    if (!Number.isFinite(timestamp)) {
      this.warn(`Line ${index + 1}: invalid UTC date/time.`)
      return
    }
    if (!this.admit(timestamp, parts[this.columns.status], offset, byteLength)) return

    const values: Record<string, string> = {}
    for (let fieldIndex = 0; fieldIndex < this.fields.length; fieldIndex += 1) {
      values[this.fields[fieldIndex]] = parts[fieldIndex] ?? ''
    }

    this.rows.push({
      id: `${this.fileName}:${index + 1}:${this.rows.length}`,
      kind: activeKind,
      sourceName: this.fileName,
      sourceLine: index + 1,
      timestamp,
      utcDay: this.dayOf(timestamp),
      values,
      raw: line,
    })
  }

  /** UTC range [start, end) covered by the rows kept in detail. */
  get loadedRange() {
    return { start: this.minTimestamp, end: this.maxTimestamp + 1 }
  }

  get rowsNotKept() {
    return this.skipped
  }

  finish(): ParsedLogFile {
    const { fileName, expectedKind, rows, warnings } = this
    if (this.legacy) {
      if (!rows.length) throw new Error(`${fileName} contains no valid W3SVC data rows.`)
    }
    const parsedKind: TextLogKind | null = this.legacy
      ? 'w3svc'
      : (rows[0]?.kind as TextLogKind | undefined) ?? this.kind
    if (!parsedKind) {
      throw new Error(
        `${fileName} is not recognized. W3SVC requires W3C #Fields with cs-uri-stem and time-taken, or IIS/NCSA format lines; HTTPERR requires s-reason and s-queuename.`,
      )
    }
    if (expectedKind && parsedKind !== expectedKind) {
      throw new Error(`${fileName} does not match the ${expectedKind.toUpperCase()} drop zone.`)
    }
    if (!rows.length) {
      throw new Error(`${fileName} contains no valid ${parsedKind.toUpperCase()} data rows.`)
    }

    const partial = this.options.overview && this.skipped > 0
    const truncated = partial
      ? { loaded: rows.length, total: this.totalRows }
      : undefined
    if (truncated) warnings.push(rowLimitWarning(truncated.loaded, truncated.total))
    if (this.suppressed) {
      warnings.push(`${this.suppressed.toLocaleString('en-US')} more warnings were not listed.`)
    }

    // Row-level loops avoid spreading millions of keys into one call.
    const fieldSet = new Set<string>()
    for (const row of rows) for (const key in row.values) fieldSet.add(key)

    return {
      id: `${parsedKind}:${fileName}:${this.size}:${rows[0].timestamp}`,
      name: fileName,
      kind: parsedKind,
      fields: [...fieldSet],
      rows,
      warnings,
      size: this.size,
      sourceFormat: parsedKind === 'w3svc' ? (this.legacy ?? 'w3c') : undefined,
      truncated,
      overview: partial
        ? {
            totalRows: this.totalRows,
            buckets: [...this.buckets.values()].sort((a, b) => a.start - b.start),
            window: this.loadedRange,
            rowLimit: this.rowLimit,
          }
        : undefined,
    }
  }
}

export function parseLogText(
  text: string,
  fileName: string,
  size = text.length,
  expectedKind?: TextLogKind,
  rowLimit = MAX_TEXT_LOG_ROWS,
): ParsedLogFile {
  const parser = new TextLogParser(fileName, size, expectedKind, { rowLimit, overview: true })
  for (const line of text.split('\n')) parser.feed(line)
  return parser.finish()
}

const utf8Length = (text: string) => {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i += 1
    } else bytes += 3
  }
  return bytes
}

/**
 * Feeds a blob to the parser in chunks with exact byte offsets per line.
 * Blob.text() silently returns an empty string for files above roughly 512 MB,
 * so large evidence must never be read in one piece.
 */
async function feedBlob(blob: Blob, parser: TextLogParser) {
  const reader = blob.stream().getReader()
  const decoder = new TextDecoder('utf-8')
  let carry = ''
  let chunkStart = 0
  let lineStart = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      const bytes = done ? undefined : (value as Uint8Array)
      const chunk = bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode()
      const lines = (carry + chunk).split('\n')
      carry = lines.pop() ?? ''
      // A newline byte is never part of a multi-byte sequence, so the n-th
      // newline in the bytes ends the n-th decoded line even for invalid text.
      let newline = bytes ? bytes.indexOf(10) : -1
      for (const line of lines) {
        const end =
          newline >= 0 ? chunkStart + newline + 1 : lineStart + utf8Length(line) + 1
        parser.feed(line, lineStart, end - lineStart)
        lineStart = end
        if (bytes && newline >= 0) newline = bytes.indexOf(10, newline + 1)
      }
      if (bytes) chunkStart += bytes.length
      if (done) break
    }
    if (carry.trim()) parser.feed(carry, lineStart, chunkStart - lineStart)
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

export async function parseLogStream(
  file: File,
  expectedKind?: TextLogKind,
  rowLimit = MAX_TEXT_LOG_ROWS,
): Promise<ParsedLogFile> {
  const parser = new TextLogParser(file.name, file.size, expectedKind, {
    rowLimit,
    overview: true,
  })
  await feedBlob(file, parser)
  const parsed = parser.finish()
  if (parsed.overview) parsed.source = file
  return parsed
}

/** Loads the rows of a UTC time range [start, end) of a large file, replacing the current detail rows. */
export async function loadLogWindow(
  file: ParsedLogFile,
  start: number,
  end: number,
): Promise<ParsedLogFile> {
  const { overview, source } = file
  if (!overview || !source) throw new Error(`${file.name} has no range to load.`)
  const selected = overview.buckets.filter(
    (bucket) => bucket.start >= start && bucket.start < end,
  )
  if (!selected.length) throw new Error('No requests were found in the selected UTC range.')
  let first = selected[0]
  let endByte = 0
  for (const bucket of selected) {
    if (bucket.firstByte < first.firstByte) first = bucket
    if (bucket.endByte > endByte) endByte = bucket.endByte
  }
  const legacy =
    file.sourceFormat === 'iis' || file.sourceFormat === 'ncsa' ? file.sourceFormat : undefined
  const parser = new TextLogParser(file.name, file.size, file.kind as TextLogKind, {
    rowLimit: overview.rowLimit,
    window: { start, end },
    startLine: first.firstLine,
    fieldsLine: first.fieldsLine,
    legacy,
  })
  await feedBlob(source.slice(first.firstByte, endByte), parser)
  const parsed = parser.finish()
  const partial = parser.rowsNotKept > 0
  const warnings = [
    ...parsed.warnings,
    rowLimitWarning(parsed.rows.length, overview.totalRows),
  ]
  return {
    ...parsed,
    id: file.id,
    sourceFormat: file.sourceFormat,
    warnings,
    truncated: { loaded: parsed.rows.length, total: overview.totalRows },
    overview: { ...overview, window: partial ? parser.loadedRange : { start, end } },
    source,
  }
}

export async function parseBrowserFile(file: File, expectedKind?: LogInputKind) {
  const extension = file.name.toLowerCase().split('.').pop()
  const isFrebRequest = expectedKind === 'freb'
  if (isFrebRequest) {
    return parseFrebText(await file.text(), file.name, file.size)
  }
  const isConfigRequest =
    expectedKind === 'config' ||
    expectedKind === 'config-applicationhost' ||
    expectedKind === 'config-web'
  if (isConfigRequest || (extension === 'config' && !expectedKind)) {
    return parseConfigText(
      await file.text(),
      file.name,
      file.size,
      expectedKind ?? 'config',
    )
  }

  if (extension === 'xml') {
    const text = await file.text()
    if (/<failedRequest[\s/>]/i.test(text)) {
      return parseFrebText(text, file.name, file.size)
    }
    if (/<configuration[\s/>]/i.test(text)) {
      return parseConfigText(text, file.name, file.size, expectedKind ?? 'config')
    }
    return parseEventLogFile(file, expectedKind)
  }

  if (
    expectedKind === 'eventlog' ||
    expectedKind === 'event-application' ||
    expectedKind === 'event-system' ||
    extension === 'evtx'
  ) {
    return parseEventLogFile(file, expectedKind)
  }

  const expectedTextKind =
    expectedKind === 'w3svc' || expectedKind === 'httperr'
      ? expectedKind
      : undefined
  if (typeof file.stream === 'function') {
    return parseLogStream(file, expectedTextKind)
  }
  return parseLogText(await file.text(), file.name, file.size, expectedTextKind)
}
