import {
  FileCheck2,
  HardDrive,
  LockKeyhole,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react'
import { DropZone } from '../../components/DropZone'
import type { VisitorCounts } from '../../services/auditService'
import type { LogInputKind, ParsedLogFile } from '../logs/types'

interface HomePageProps {
  files: ParsedLogFile[]
  visitorCounts: VisitorCounts | null
  busy: boolean
  onFiles: (files: FileList, expected: LogInputKind) => void
  onDropFiles: (dataTransfer: DataTransfer, expected: LogInputKind) => void
  onPickFiles: (expected: LogInputKind) => Promise<boolean>
  onRemove: (id: string) => void
  onRemoveAll: () => void
  rememberFiles: boolean
  canRememberFiles: boolean
  pendingRestoreCount: number
  persistenceMessage: string
  onRememberFilesChange: (enabled: boolean) => void
  onRestoreFiles: () => void
  onResetFiles: () => void
}

export function HomePage({
  files,
  visitorCounts,
  busy,
  onFiles,
  onDropFiles,
  onPickFiles,
  onRemove,
  onRemoveAll,
  rememberFiles,
  canRememberFiles,
  pendingRestoreCount,
  persistenceMessage,
  onRememberFilesChange,
  onRestoreFiles,
  onResetFiles,
}: HomePageProps) {
  return (
    <div className="home-page">
      <section className="hero">
        <div>
          <span className="hero__pill">
            <LockKeyhole size={14} /> Browser-only log analysis
          </span>
          <h1>Find the request pattern</h1>
          <p>
            Explore IIS logs, Windows events, and server configuration with
            immediate filters, UTC timelines, schema comparisons, and source
            evidence. Raw files never leave this browser.
          </p>
        </div>
        <div className="hero__aside">
          <div className="visitor-counts" aria-live="polite">
            <div className="visitor-counts__title">
              <Users size={16} />
              Visitors
            </div>
            <div className="visitor-counts__metrics">
              <div>
                <span>Today</span>
                <strong>{visitorCounts?.today.toLocaleString() ?? '—'}</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{visitorCounts?.total.toLocaleString() ?? '—'}</strong>
              </div>
            </div>
          </div>
          <div className="hero__signal" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      </section>

      <section className="drop-grid">
        <DropZone
          kind="w3svc"
          title="Drop W3SVC logs"
          description="W3C (#Fields with cs-uri-stem and time-taken), IIS and NCSA log formats are detected automatically and shown in W3C layout."
          accent="blue"
          busy={busy}
          onFiles={onFiles}
          onDropFiles={onDropFiles}
          onPickFiles={onPickFiles}
        />
        <DropZone
          kind="httperr"
          title="Drop HTTPERR logs"
          description="Analyze HTTP.sys rejection logs by reason, status, queue, site, and UTC time."
          notice="HTTPERR logs in protected system folders such as C:\Windows\System32 cannot be opened directly. Copy them to Documents or another non-system folder first."
          accent="teal"
          busy={busy}
          onFiles={onFiles}
          onDropFiles={onDropFiles}
          onPickFiles={onPickFiles}
        />
        <DropZone
          kind="eventlog"
          title="Drop Application and System event logs"
          description="Open native .evtx files or Event Viewer XML exports. Only the latest month of events is retained, and Application and System channels are separated automatically."
          eyebrow="Windows Event Viewer"
          accept=".evtx,.xml"
          accent="orange"
          busy={busy}
          onFiles={onFiles}
          onDropFiles={onDropFiles}
          onPickFiles={onPickFiles}
        />
        <DropZone
          kind="config"
          title="Drop IIS configuration files"
          description="Open applicationHost.config and one or more web.config files for local schema-default comparison and risk review."
          eyebrow="IIS configuration"
          accept=".config,.xml"
          accent="purple"
          busy={busy}
          onFiles={onFiles}
          onDropFiles={onDropFiles}
          onPickFiles={onPickFiles}
        />
        <DropZone
          kind="freb"
          title="Drop FREB logs"
          description="Open one or many IIS Failed Request Tracing XML files to compare unique errors and locate the failing module in the request pipeline."
          eyebrow="IIS Failed Request Tracing"
          accept=".xml"
          accent="red"
          wide
          busy={busy}
          onFiles={onFiles}
          onDropFiles={onDropFiles}
          onPickFiles={onPickFiles}
        />
      </section>

      <section className="persistence-card">
        <div className="persistence-card__icon">
          <HardDrive size={20} />
        </div>
        <div>
          <strong>Remember files on this device</strong>
          <span>
            Store reusable file handles in this browser so permitted files can be
            reopened after refresh. Log contents are not copied to the server.
          </span>
          {persistenceMessage && (
            <small className="persistence-card__message">{persistenceMessage}</small>
          )}
          {!canRememberFiles && (
            <small className="persistence-card__message">
              File-handle persistence is not available in this browser.
            </small>
          )}
        </div>
        {pendingRestoreCount > 0 && (
          <div className="persistence-card__actions">
            <button
              type="button"
              className="button button--secondary"
              disabled={busy}
              onClick={onRestoreFiles}
            >
              <RefreshCw size={16} />
              Restore {pendingRestoreCount} file
              {pendingRestoreCount === 1 ? '' : 's'}
            </button>
            <button
              type="button"
              className="button button--danger-subtle"
              disabled={busy}
              onClick={onResetFiles}
            >
              <Trash2 size={16} />
              Reset files
            </button>
          </div>
        )}
        <label className="toggle-control">
          <input
            type="checkbox"
            checked={rememberFiles}
            disabled={!canRememberFiles || busy}
            onChange={(event) => onRememberFilesChange(event.target.checked)}
          />
          <span aria-hidden="true" />
          <b>{rememberFiles ? 'On' : 'Off'}</b>
        </label>
      </section>

      <section className="workspace-files">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Current browser workspace</span>
            <h2>Loaded files</h2>
          </div>
          <div className="section-heading__actions">
            <span>{files.length} file{files.length === 1 ? '' : 's'}</span>
            <button
              type="button"
              className="button button--danger-subtle"
              disabled={busy || files.length === 0}
              onClick={onRemoveAll}
            >
              <Trash2 size={16} />
              Delete all
            </button>
          </div>
        </div>
        {files.length ? (
          <div className="file-list">
            {files.map((file) => (
              <article className="file-row" key={file.id}>
                <div className={`file-icon file-icon--${file.kind}`}>
                  <FileCheck2 size={19} />
                </div>
                <div>
                  <strong>{file.name}</strong>
                  <span>
                    {file.kind === 'w3svc'
                      ? file.sourceFormat === 'iis' || file.sourceFormat === 'ncsa'
                        ? `W3SVC (${file.sourceFormat === 'iis' ? 'IIS' : 'NCSA'} → W3C)`
                        : 'W3SVC'
                      : file.kind === 'httperr'
                        ? 'HTTPERR'
                        : file.kind === 'freb'
                          ? `FREB ${file.freb?.statusCode || ''}`
                        : file.kind === 'event-application'
                          ? 'Application events'
                          : file.kind === 'event-system'
                            ? 'System events'
                            : file.kind === 'config-applicationhost'
                              ? 'applicationHost.config'
                              : 'web.config'}{' '}
                    ·{' '}
                    {file.config
                      ? `${file.config.settings.length.toLocaleString()} explicit settings`
                      : file.freb
                        ? `${file.freb.events.length.toLocaleString()} trace events · ${file.freb.timeTaken.toLocaleString()} ms`
                      : `${file.rows.length.toLocaleString()} rows · ${file.fields.length} fields`}
                  </span>
                </div>
                {file.warnings.length > 0 && (
                  <span className="warning-badge">{file.warnings.length} warnings</span>
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => onRemove(file.id)}
                >
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-files">
            Your workspace is empty. Choose files above or drop compatible logs anywhere.
          </div>
        )}
      </section>
    </div>
  )
}
