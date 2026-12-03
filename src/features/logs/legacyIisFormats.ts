import type { LogRow, SourceFormat } from './types'

export type LegacyFormat = Exclude<SourceFormat, 'w3c'>

export const SOURCE_FORMAT_NOTES: Record<LegacyFormat, string> = {
  iis:
    'Source: IIS log format, reordered into W3C fields. IIS format records the server\'s local clock without an offset, so timestamps are shown exactly as recorded on the UTC axis; convert before comparing with UTC evidence.',
  ncsa:
    'Source: NCSA common log format, reordered into W3C fields. Each timestamp was converted from its recorded offset to UTC. NCSA does not record time-taken.',
}

const IIS_LINE =
  /^[^,]*,\s*[^,]*,\s*\d{1,2}\/\d{1,2}\/\d{4},\s*\d{1,2}:\d{2}:\d{2},/
const NCSA_LINE =
  /^(\S+)\s+(\S+)\s+(\S+)\s+\[(\d{1,2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s*([+-]\d{4})?\]\s+"(.*)"\s+(\d{3}|-)\s+(\d+|-)\s*$/

const MONTHS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
]

export function detectLegacyFormat(line: string): LegacyFormat | null {
  const first = line.trim()
  if (!first || first.startsWith('#')) return null
  if (NCSA_LINE.test(first)) return 'ncsa'
  if (IIS_LINE.test(first)) return 'iis'
  return null
}

const dash = (value: string | undefined) => {
  const trimmed = (value ?? '').trim()
  return trimmed || '-'
}

function parseIisLine(
  line: string,
): { timestamp: number; values: Record<string, string> } | string {
  const parts = line.split(',').map((part) => part.trim())
  if (parts[parts.length - 1] === '') parts.pop()
  if (parts.length < 15) {
    return `expected 15 IIS-format values but found ${parts.length}.`
  }
  const [
    clientIp, userName, date, time, service, computer, serverIp, timeTaken,
    clientBytes, serverBytes, status, win32, method, target,
  ] = parts
  const dateMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date)
  const timeMatch = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(time)
  if (!dateMatch || !timeMatch) return 'invalid IIS-format date/time.'
  const timestamp = Date.UTC(
    Number(dateMatch[3]),
    Number(dateMatch[1]) - 1,
    Number(dateMatch[2]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
    Number(timeMatch[3]),
  )
  if (!Number.isFinite(timestamp)) return 'invalid IIS-format date/time.'
  return {
    timestamp,
    values: {
      's-sitename': dash(service),
      's-computername': dash(computer),
      's-ip': dash(serverIp),
      'cs-method': dash(method),
      'cs-uri-stem': dash(target),
      // Commas inside the parameters column are part of the query string.
      'cs-uri-query': dash(parts.slice(14).join(',')),
      'cs-username': dash(userName),
      'c-ip': dash(clientIp),
      'sc-status': dash(status),
      'sc-win32-status': dash(win32),
      'sc-bytes': dash(serverBytes),
      'cs-bytes': dash(clientBytes),
      'time-taken': dash(timeTaken),
    },
  }
}

function parseNcsaLine(
  line: string,
): { timestamp: number; values: Record<string, string> } | string {
  const match = NCSA_LINE.exec(line)
  if (!match) return 'does not match the NCSA common log format.'
  const [, host, , user, day, monthName, year, hh, mm, ss, offset, request, status, bytes] =
    match
  const month = MONTHS.indexOf(monthName.toLowerCase())
  if (month < 0) return 'invalid NCSA month.'
  let timestamp = Date.UTC(
    Number(year), month, Number(day), Number(hh), Number(mm), Number(ss),
  )
  if (offset) {
    const sign = offset.startsWith('-') ? -1 : 1
    const minutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5))
    timestamp -= sign * minutes * 60_000
  }
  if (!Number.isFinite(timestamp)) return 'invalid NCSA date/time.'

  const requestMatch = /^(\S+)\s+(\S+)(?:\s+(HTTP\/\S+))?$/.exec(request)
  const target = requestMatch?.[2] ?? '-'
  const queryIndex = target.indexOf('?')
  return {
    timestamp,
    values: {
      'cs-method': requestMatch?.[1] ?? '-',
      'cs-uri-stem': queryIndex >= 0 ? target.slice(0, queryIndex) : target,
      'cs-uri-query': queryIndex >= 0 ? target.slice(queryIndex + 1) || '-' : '-',
      'cs-version': requestMatch?.[3] ?? '-',
      'cs-username': dash(user),
      'c-ip': dash(host),
      'sc-status': status,
      'sc-bytes': bytes,
    },
  }
}


const MS_PER_DAY = 86_400_000
let cachedDayStart = Number.NaN
let cachedDay = ''

export interface ScannedLegacyLine {
  timestamp: number
  values: Record<string, string>
}

/** Extracts the UTC timestamp and W3C-named values, or explains why the line is invalid. */
export function scanLegacyIisLine(
  line: string,
  format: LegacyFormat,
): ScannedLegacyLine | string {
  return (format === 'iis' ? parseIisLine : parseNcsaLine)(line.trim())
}

/** Returns a LogRow, or a message explaining why the line was skipped. */
export function parseLegacyIisLine(
  line: string,
  lineNumber: number,
  rowIndex: number,
  fileName: string,
  format: LegacyFormat,
): LogRow | string {
  const parsed = scanLegacyIisLine(line, format)
  if (typeof parsed === 'string') return parsed
  return buildLegacyRow(parsed, line, lineNumber, rowIndex, fileName)
}

export function buildLegacyRow(
  parsed: ScannedLegacyLine,
  line: string,
  lineNumber: number,
  rowIndex: number,
  fileName: string,
): LogRow {
  const { timestamp } = parsed
  const dayStart = Math.floor(timestamp / MS_PER_DAY) * MS_PER_DAY
  if (dayStart !== cachedDayStart) {
    cachedDayStart = dayStart
    cachedDay = new Date(timestamp).toISOString().slice(0, 10)
  }
  // The UTC day string is shared by every row of that day to keep large files compact.
  return {
    id: `${fileName}:${lineNumber}:${rowIndex}`,
    kind: 'w3svc',
    sourceName: fileName,
    sourceLine: lineNumber,
    timestamp,
    utcDay: cachedDay,
    values: {
      date: cachedDay,
      time: new Date(timestamp).toISOString().slice(11, 19),
      ...parsed.values,
    },
    raw: line,
  }
}