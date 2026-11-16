export function formatEventMessage(template: string, insertions: string[]) {
  let complete = true
  const controls: Record<string, string> = { n: '\n', r: '\r', b: ' ', t: '\t' }
  const message = template.replace(
    /%%\d+|%%|%([1-9]\d*)(?:!([^!]*)!)?|%([nrbt])|%0[\s\S]*|%.|%$/g,
    (token, position: string | undefined, format: string | undefined, control: string | undefined) => {
      if (token === '%%') return '%'
      if (token.startsWith('%0')) return ''
      if (control) return controls[control]
      if (position) {
        const index = Number(position) - 1
        if (index < insertions.length && (!format || /^s$/i.test(format))) {
          return insertions[index]
        }
      }
      complete = false
      return token
    },
  )
  return complete ? message.replace(/\r\n/g, '\n').trim() : undefined
}
