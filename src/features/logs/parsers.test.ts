import { describe, expect, it } from 'vitest'
import {
  detectLogKind,
  loadLogWindow,
  parseBrowserFile,
  parseLogStream,
  parseLogText,
} from './parsers'

/** Fake File whose stream splits the bytes into odd-sized chunks; slice() keeps that behavior. */
function fakeFile(name: string, text: string, chunkSize = 37): File {
  const make = (data: Uint8Array) => ({
    size: data.length,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < data.length; i += chunkSize) {
            controller.enqueue(data.slice(i, i + chunkSize))
          }
          controller.close()
        },
      }),
    slice: (start?: number, end?: number) => make(data.slice(start, end)),
  })
  return { name, ...make(new TextEncoder().encode(text)) } as unknown as File
}

const w3Text = `#Software: Microsoft Internet Information Services 10.0
#Version: 1.0
#Date: 2026-09-03 00:00:00
#Fields: date time s-ip cs-method cs-uri-stem sc-status time-taken
2026-09-03 00:00:01 10.0.0.1 GET / 200 12
2026-09-03 00:01:00 10.0.0.1 POST /api/orders 500 130
#Fields: date time cs-method cs-uri-stem time-taken sc-status cs(User-Agent)
2026-09-03 00:02:00 GET /health 3 200 Agent
`

const httpErrText = `#Software: Microsoft HTTP Server API 2.0
#Fields: date time c-ip c-port s-ip s-port cs-version cs-method cs-uri sc-status s-siteid s-reason s-queuename
2026-09-03 01:15:00 192.0.2.4 50000 10.0.0.1 443 HTTP/1.1 GET /slow 503 1 QueueFull AppPool
`

describe('log parser', () => {
  it('detects formats from required dynamic fields', () => {
    expect(detectLogKind(['date', 'time', 'cs-uri-stem', 'time-taken'])).toBe(
      'w3svc',
    )
    expect(detectLogKind(['date', 'time', 's-reason', 's-queuename'])).toBe(
      'httperr',
    )
    expect(detectLogKind(['date', 'time'])).toBeNull()
  })

  it('parses W3SVC rows with changing #Fields headers and UTC timestamps', () => {
    const parsed = parseLogText(w3Text, 'u_ex260903.log')
    expect(parsed.kind).toBe('w3svc')
    expect(parsed.rows).toHaveLength(3)
    expect(parsed.rows[0].timestamp).toBe(Date.parse('2026-09-03T00:00:01Z'))
    expect(parsed.rows[2].values['cs(User-Agent)']).toBe('Agent')
    expect(parsed.fields).toContain('s-ip')
    expect(parsed.fields).toContain('cs(User-Agent)')
  })

  it('parses HTTPERR and preserves its source row', () => {
    const parsed = parseLogText(httpErrText, 'httperr1.log')
    expect(parsed.kind).toBe('httperr')
    expect(parsed.rows[0]).toMatchObject({
      sourceName: 'httperr1.log',
      sourceLine: 3,
      utcDay: '2026-09-03',
    })
    expect(parsed.rows[0].values['s-reason']).toBe('QueueFull')
  })

  it('normalizes IIS log format into W3C fields without changing the clock', () => {
    const text = [
      '::1, -, 12/3/2026, 14:19:45, W3SVC4, surfacehr, ::1, 1432, 736, 1770, 200, 0, GET, /Home/Contact, -,',
      '10.0.29.16, -, 12/3/2026, 14:20:49, W3SVC4, surfacehr, 10.0.29.16, 9, 397, 5815, 200, 0, GET, /bundles/x, v=a,b,',
      'broken line',
    ].join('\r\n')
    const parsed = parseLogText(text, 'u_in261203.log', text.length, 'w3svc')
    expect(parsed.kind).toBe('w3svc')
    expect(parsed.sourceFormat).toBe('iis')
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.warnings).toHaveLength(1)
    expect(parsed.rows[0].timestamp).toBe(Date.parse('2026-12-03T14:19:45Z'))
    expect(parsed.rows[0].values).toMatchObject({
      date: '2026-12-03',
      time: '14:19:45',
      'c-ip': '::1',
      's-sitename': 'W3SVC4',
      'time-taken': '1432',
      'cs-bytes': '736',
      'sc-bytes': '1770',
      'sc-status': '200',
      'cs-uri-stem': '/Home/Contact',
    })
    expect(parsed.rows[1].values['cs-uri-query']).toBe('v=a,b')
    expect(parsed.rows[0].raw).toContain('W3SVC4')
  })

  it('normalizes NCSA log format and converts its offset to UTC', () => {
    const text = [
      '109.1.1.1 - NACF\\PC$ [28/Nov/2026:00:00:00 +0900] "POST /svc/Core.svc?wsdl HTTP/1.1" 200 709',
      '10.0.0.2 - - [03/Dec/2026:14:24:49 -0500] "-" 408 -',
    ].join('\n')
    const parsed = parseLogText(text, 'u_nc261128.log')
    expect(parsed.sourceFormat).toBe('ncsa')
    expect(parsed.rows[0].timestamp).toBe(Date.parse('2026-11-27T15:00:00Z'))
    expect(parsed.rows[0].utcDay).toBe('2026-11-27')
    expect(parsed.rows[0].values).toMatchObject({
      'cs-method': 'POST',
      'cs-uri-stem': '/svc/Core.svc',
      'cs-uri-query': 'wsdl',
      'cs-version': 'HTTP/1.1',
      'cs-username': 'NACF\\PC$',
      'sc-bytes': '709',
    })
    expect(parsed.fields).not.toContain('time-taken')
    expect(parsed.rows[1].timestamp).toBe(Date.parse('2026-12-03T19:24:49Z'))
    expect(parsed.rows[1].values['cs-method']).toBe('-')
  })

  it('rejects IIS and NCSA files in the HTTPERR drop zone', () => {
    const text = '10.0.29.16 - - [03/Dec/2026:14:24:45 +0900] "GET / HTTP/1.1" 200 605'
    expect(() => parseLogText(text, 'u_nc.log', 1, 'httperr')).toThrow(/NCSA format/)
  })

  it('streams large logs in chunks and keeps only the first rows past the limit', async () => {
    const lines = Array.from(
      { length: 10 },
      (_, i) => `10.0.0.${i} - - [01/Dec/2026:00:00:0${i} +0900] "GET /p${i} HTTP/1.1" 200 5`,
    )
    const file = fakeFile('big.log', lines.join('\r\n'))

    const parsed = await parseLogStream(file, 'w3svc', 4)

    expect(parsed.rows).toHaveLength(4)
    expect(parsed.rows[3].values['cs-uri-stem']).toBe('/p3')
    expect(parsed.rows[3].raw).toBe(lines[3])
    expect(parsed.truncated).toEqual({ loaded: 4, total: 10 })
    expect(parsed.overview?.totalRows).toBe(10)
    expect(parsed.warnings.join(' ')).toMatch(/4 of 10 requests/)
  })

  it('summarizes the whole file per UTC hour and loads another range on demand', async () => {
    const lines = [
      '10.0.0.1 - - [01/Dec/2026:10:00:00 +0000] "GET /a HTTP/1.1" 200 5',
      '10.0.0.2 - - [01/Dec/2026:10:30:00 +0000] "GET /b HTTP/1.1" 404 5',
      '10.0.0.3 - - [01/Dec/2026:11:00:00 +0000] "GET /c HTTP/1.1" 200 5',
      '10.0.0.4 - 홍길동 [01/Dec/2026:11:30:00 +0000] "GET /d HTTP/1.1" 500 5',
      '10.0.0.5 - - [01/Dec/2026:12:00:00 +0000] "GET /e HTTP/1.1" 200 5',
      '10.0.0.6 - - [01/Dec/2026:12:30:00 +0000] "GET /f HTTP/1.1" 200 5',
    ]
    const hour = 3_600_000
    const ten = Date.parse('2026-12-01T10:00:00Z')

    const parsed = await parseLogStream(fakeFile('u_nc.log', lines.join('\n')), 'w3svc', 2)

    expect(parsed.rows.map((row) => row.raw)).toEqual(lines.slice(0, 2))
    expect(parsed.overview?.buckets.map((bucket) => bucket.count)).toEqual([2, 2, 2])
    expect(parsed.overview?.buckets[0]).toMatchObject({ clientErrors: 1, serverErrors: 0 })
    expect(parsed.overview?.buckets[1]).toMatchObject({ clientErrors: 0, serverErrors: 1 })
    expect(parsed.overview?.window).toEqual({ start: ten, end: ten + 30 * 60_000 + 1 })

    // Byte offsets stay exact across multi-byte characters and odd chunk sizes.
    const loaded = await loadLogWindow(parsed, ten + hour, ten + 2 * hour)
    expect(loaded.id).toBe(parsed.id)
    expect(loaded.rows.map((row) => row.raw)).toEqual(lines.slice(2, 4))
    expect(loaded.rows.map((row) => row.sourceLine)).toEqual([3, 4])
    expect(loaded.rows[1].values['cs-username']).toBe('홍길동')
    expect(loaded.truncated).toEqual({ loaded: 2, total: 6 })
    expect(loaded.overview?.window).toEqual({ start: ten + hour, end: ten + 2 * hour })
    expect(loaded.source).toBe(parsed.source)

    const capped = await loadLogWindow(loaded, ten + hour, ten + 3 * hour)
    expect(capped.rows.map((row) => row.raw)).toEqual(lines.slice(2, 4))
    expect(capped.overview?.window.end).toBe(Date.parse('2026-12-01T11:30:00Z') + 1)
  })

  it('reloads a W3C range using the #Fields header that was active there', async () => {
    const text = [
      '#Fields: date time cs-uri-stem sc-status time-taken',
      '2026-12-01 10:00:01 /a 200 5',
      '2026-12-01 10:10:00 /b 200 6',
      '2026-12-01 11:00:00 /c 503 7',
      '#Fields: date time cs-uri-stem time-taken sc-status',
      '2026-12-01 12:00:00 /d 8 200',
      '2026-12-01 12:05:00 /e 9 500',
    ].join('\n')
    const parsed = await parseLogStream(fakeFile('u_ex.log', text), 'w3svc', 2)
    expect(parsed.overview?.buckets.map((bucket) => bucket.serverErrors)).toEqual([0, 1, 1])

    const loaded = await loadLogWindow(
      parsed,
      Date.parse('2026-12-01T12:00:00Z'),
      Date.parse('2026-12-01T13:00:00Z'),
    )
    expect(loaded.rows.map((row) => row.values['cs-uri-stem'])).toEqual(['/d', '/e'])
    expect(loaded.rows[1].values).toMatchObject({ 'time-taken': '9', 'sc-status': '500' })
    expect(loaded.rows[1].sourceLine).toBe(7)
    expect(loaded.sourceFormat).toBe('w3c')
  })

  it('rejects a log in the wrong dedicated drop zone', () => {
    expect(() => parseLogText(httpErrText, 'httperr.log', 1, 'w3svc')).toThrow(
      /not W3SVC/i,
    )
  })

  it('rejects files without required fields', () => {
    expect(() =>
      parseLogText(
        '#Fields: date time cs-method\n2026-09-03 00:00:00 GET',
        'unknown.log',
      ),
    ).toThrow(/not recognized/i)
  })

  it('routes IIS configuration XML to the local configuration parser', async () => {
    const xml =
      '<configuration><system.web><compilation debug="true" /></system.web></configuration>'
    const file = new File([xml], 'web.config', { type: 'application/xml' })
    Object.defineProperty(file, 'text', {
      value: async () => xml,
    })

    const parsed = await parseBrowserFile(file, 'config')

    expect(parsed.kind).toBe('config-web')
    expect(parsed.config?.settings).toHaveLength(1)
  })

  it('routes FREB XML to the local failed-request parser', async () => {
    const xml = `<?xml version="1.0"?>
      <failedRequest url="https://example.test/admin" siteId="1" appPoolId="Sample" processId="100" verb="GET" failureReason="STATUS_CODE" statusCode="401.503" triggerStatusCode="401.503" timeTaken="3">
        <Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">
          <System><Provider Name="WWW Server"/><Level>3</Level><TimeCreated SystemTime="2026-10-06T01:00:00.000Z"/><Computer>IIS01</Computer></System>
          <EventData><Data Name="ModuleName">IpRestrictionModule</Data><Data Name="HttpStatus">401</Data><Data Name="HttpSubStatus">503</Data><Data Name="ErrorCode">2147942405</Data></EventData>
          <RenderingInfo xmlns:freb="http://schemas.microsoft.com/win/2006/06/iis/freb"><Opcode>MODULE_SET_RESPONSE_ERROR_STATUS</Opcode><freb:Description Data="Notification">BEGIN_REQUEST</freb:Description><freb:Description Data="ErrorCode">Access is denied. (0x80070005)</freb:Description></RenderingInfo>
        </Event>
      </failedRequest>`
    const file = new File([xml], 'fr000001.xml', { type: 'application/xml' })
    Object.defineProperty(file, 'text', { value: async () => xml })

    const parsed = await parseBrowserFile(file, 'freb')

    expect(parsed.kind).toBe('freb')
    expect(parsed.freb?.statusCode).toBe('401.503')
    expect(parsed.freb?.error).toMatchObject({
      moduleName: 'IpRestrictionModule',
      stageId: 'begin-request',
      errorCode: '0x80070005',
    })
  })
})
