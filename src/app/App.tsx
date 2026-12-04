import {
  Activity,
  AlertCircle,
  BarChart3,
  FileCog,
  FileSearch,
  Home,
  LoaderCircle,
  LockKeyhole,
  MonitorCog,
  ServerCrash,
  Users,
  X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { ScrollToTopButton } from '../components/ScrollToTopButton'
import { SampleDataNotice } from '../features/dashboard/SampleDataNotice'
import { HomePage } from '../features/home/HomePage'
import { sampleLogFiles } from '../features/logs/sampleLogs'
import { sampleFrebFiles } from '../features/freb/sampleFreb'
import type { LogInputKind } from '../features/logs/types'
import { useLogWorkspace } from '../features/workspace/useLogWorkspace'
import { UPLOAD_TARGETS, type UploadTab } from '../features/workspace/uploadTargets'
import {
  loadVisitorCounts,
  type VisitorCounts,
} from '../services/auditService'

type Tab = 'home' | 'w3svc' | 'httperr' | 'events' | 'freb' | 'config'

const W3Dashboard = lazy(() =>
  import('../features/dashboard/W3Dashboard').then((module) => ({
    default: module.W3Dashboard,
  })),
)
const HttpErrDashboard = lazy(() =>
  import('../features/dashboard/HttpErrDashboard').then((module) => ({
    default: module.HttpErrDashboard,
  })),
)
const EventLogDashboard = lazy(() =>
  import('../features/dashboard/EventLogDashboard').then((module) => ({
    default: module.EventLogDashboard,
  })),
)
const ConfigDashboard = lazy(() =>
  import('../features/config/ConfigDashboard').then((module) => ({
    default: module.ConfigDashboard,
  })),
)
const FrebDashboard = lazy(() =>
  import('../features/freb/FrebDashboard').then((module) => ({
    default: module.FrebDashboard,
  })),
)

const tabs: Array<{
  id: Tab
  label: string
  icon: typeof Home
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'config', label: 'Configs', icon: FileCog },
  { id: 'w3svc', label: 'W3SVC', icon: BarChart3 },
  { id: 'httperr', label: 'HTTPERR', icon: ServerCrash },
  { id: 'events', label: 'Events', icon: MonitorCog },
  { id: 'freb', label: 'FREB', icon: FileSearch },
]

export function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [visitorCounts, setVisitorCounts] = useState<VisitorCounts | null>(null)
  const workspace = useLogWorkspace()
  const w3Count = workspace.w3Files.length
  const httpErrCount = workspace.httpErrFiles.length
  const eventCount = workspace.eventFiles.length
  const configCount = workspace.configFiles.length
  const frebCount = workspace.frebFiles.length
  const displayedW3Files = w3Count ? workspace.w3Files : sampleLogFiles.w3svc
  const displayedHttpErrFiles = httpErrCount
    ? workspace.httpErrFiles
    : sampleLogFiles.httperr
  const displayedEventFiles = eventCount
    ? workspace.eventFiles
    : sampleLogFiles.events
  const displayedFrebFiles = frebCount ? workspace.frebFiles : sampleFrebFiles

  useEffect(() => {
    void loadVisitorCounts(window.location.pathname || '/')
      .then(setVisitorCounts)
      .catch(() => setVisitorCounts(null))
  }, [])

  const acceptExpected = (files: FileList, expected: LogInputKind) => {
    void workspace.addFiles(files, expected)
  }

  const acceptDropped = (
    dataTransfer: DataTransfer,
    expected: LogInputKind,
  ) => {
    void workspace.addDroppedFiles(dataTransfer, expected)
  }

  const renderSampleNotice = (target: UploadTab) => {
    const { expected, accept, notice, scope } = UPLOAD_TARGETS[target]
    return (
      <SampleDataNotice
        uploadGuidance={notice}
        accept={accept}
        busy={workspace.isParsing}
        onFiles={(files) => {
          void workspace.addFiles(files, expected, scope)
        }}
        onDropFiles={(dataTransfer) => {
          void workspace.addDroppedFiles(dataTransfer, expected, scope)
        }}
        onPickFiles={() => workspace.pickFiles(expected, scope)}
      />
    )
  }

  const failureGuidance = workspace.failures.find(
    (failure) => failure.guidance,
  )?.guidance

  return (
    <div className="app-shell">
      <header className="app-header">
        <button
          type="button"
          className="brand"
          disabled={workspace.isParsing}
          onClick={() => setTab('home')}
        >
          <span className="brand__mark">
            <Activity size={20} />
          </span>
          <span>
            Request<strong>Pulse</strong>
          </span>
        </button>
        <nav className="main-tabs" aria-label="Primary navigation">
          {tabs.map(({ id, label, icon: Icon }) => {
            const count =
              id === 'w3svc'
                ? w3Count
                : id === 'httperr'
                  ? httpErrCount
                  : id === 'events'
                    ? eventCount
                    : id === 'freb'
                      ? frebCount
                    : id === 'config'
                      ? configCount
                  : 0
            const disabled = workspace.isParsing
            return (
              <button
                type="button"
                key={id}
                className={tab === id ? 'is-active' : undefined}
                disabled={disabled}
                title={
                  workspace.isParsing
                    ? 'Wait for log processing to finish.'
                    : undefined
                }
                onClick={() => setTab(id)}
              >
                <Icon size={17} />
                {label}
                {count > 0 && <span className="nav-count">{count}</span>}
              </button>
            )
          })}
        </nav>
        <div className="privacy-status" title="Raw log files are processed locally">
          <LockKeyhole size={15} />
          Local only
        </div>
      </header>

      <main>
        {tab === 'home' && (
          <HomePage
            files={workspace.files}
            busy={workspace.isParsing}
            onFolderFiles={(files) => { void workspace.addFolderFiles(files) }}
            onDropFolder={(dataTransfer) => { void workspace.addDroppedFolder(dataTransfer) }}
            onFiles={acceptExpected}
            onDropFiles={acceptDropped}
            onPickFiles={workspace.pickFiles}
            onRemove={workspace.removeFile}
            onRemoveAll={() => {
              void workspace.removeAllFiles()
            }}
            rememberFiles={workspace.rememberFiles}
            canRememberFiles={workspace.canRememberFiles}
            pendingRestoreCount={workspace.pendingRestoreCount}
            persistenceMessage={workspace.persistenceMessage}
            onRememberFilesChange={(enabled) => {
              void workspace.changeRememberFiles(enabled)
            }}
            onRestoreFiles={() => {
              void workspace.restoreRememberedFiles()
            }}
            onResetFiles={() => {
              void workspace.resetRememberedFiles()
            }}
          />
        )}
        {tab === 'w3svc' && !w3Count && renderSampleNotice('w3svc')}
        {tab === 'httperr' && !httpErrCount && renderSampleNotice('httperr')}
        {tab === 'events' && !eventCount && renderSampleNotice('events')}
        {tab === 'config' && !configCount && renderSampleNotice('config')}
        {tab === 'freb' && !frebCount && renderSampleNotice('freb')}
        <Suspense fallback={<div className="dashboard-loading">Loading dashboard…</div>}>
          {tab === 'w3svc' && (
            <W3Dashboard files={displayedW3Files} onLoadRange={workspace.loadLogRange} />
          )}
          {tab === 'httperr' && (
            <HttpErrDashboard files={displayedHttpErrFiles} />
          )}
          {tab === 'events' && (
            <EventLogDashboard files={displayedEventFiles} />
          )}
          {tab === 'config' && (
            <ConfigDashboard
              key={configCount ? 'uploaded' : 'sample'}
              files={workspace.configFiles}
              useSample={!configCount}
            />
          )}
          {tab === 'freb' && (
            <FrebDashboard files={displayedFrebFiles} />
          )}
        </Suspense>
      </main>

      <footer className="app-footer">
        <span>© {new Date().getFullYear()} RequestPulse</span>
        <div className="visitor-counts" aria-live="polite" aria-label="Visitors">
          <span><Users size={14} aria-hidden="true" /> Visitors</span>
          <span>Today (UTC) <strong>{visitorCounts?.today.toLocaleString() ?? '—'}</strong></span>
          <span>Total <strong>{visitorCounts?.total.toLocaleString() ?? '—'}</strong></span>
        </div>
        <span>
          Improvements or bug reports:{' '}
          <a href="mailto:steve@dobecom.me">steve@dobecom.me</a>
        </span>
      </footer>

      {workspace.isParsing && (
        <div
          className="workspace-overlay workspace-overlay--processing"
          role="status"
          aria-live="assertive"
          aria-busy="true"
        >
          <div>
            <LoaderCircle className="spin" size={38} />
            <strong>Loading and parsing logs</strong>
            <span>Large files can take a moment. Processing stays in this browser.</span>
          </div>
        </div>
      )}

      <div className="floating-corner">
        {workspace.failures.length > 0 && (
          <aside className="error-toast" role="alert">
            <AlertCircle size={20} />
            <div>
              <strong>Some files were not added</strong>
              {workspace.failures.map((failure) => (
                <p key={`${failure.fileName}:${failure.message}`}>
                  <b>{failure.fileName}:</b> {failure.message}
                </p>
              ))}
              {failureGuidance && (
                <p className="error-toast__guidance">{failureGuidance}</p>
              )}
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Dismiss errors"
              onClick={workspace.clearFailures}
            >
              <X size={16} />
            </button>
          </aside>
        )}
        <ScrollToTopButton />
      </div>
    </div>
  )
}
