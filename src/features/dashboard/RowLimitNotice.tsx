import type { ParsedLogFile } from '../logs/types'

/** Tells the user that very large files were only partly loaded. */
export function RowLimitNotice({ files }: { files: ParsedLogFile[] }) {
  const limited = files.filter((file) => file.truncated)
  if (!limited.length) return null
  return (
    <div className="source-format-note" role="alert">
      {limited.map((file) => (
        <p key={file.id}>
          {file.name}: only the first {file.truncated!.loaded.toLocaleString('en-US')} of{' '}
          {file.truncated!.total.toLocaleString('en-US')} requests were loaded to protect
          browser memory. Charts and rows cover the loaded part only; split the file
          by time range to analyze the rest.
        </p>
      ))}
    </div>
  )
}
