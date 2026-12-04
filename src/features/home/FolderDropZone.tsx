import { FolderOpen, FolderPlus } from 'lucide-react'
import { useRef, useState } from 'react'

interface FolderDropZoneProps {
  busy: boolean
  onFiles: (files: FileList) => void
  onDropFiles: (dataTransfer: DataTransfer) => void
}

export function FolderDropZone({ busy, onFiles, onDropFiles }: FolderDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOver, setIsOver] = useState(false)

  return (
    <section
      className={`folder-drop${isOver ? ' is-over' : ''}`}
      aria-label="Import evidence folder"
      onDragEnter={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) setIsOver(true)
      }}
      onDragOver={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setIsOver(false)
        if (!busy) onDropFiles(event.dataTransfer)
      }}
    >
      <FolderOpen size={30} aria-hidden="true" />
      <h2>Drop a folder</h2>
      <p>Auto-detect all five evidence types, including subfolders and ZIP files.</p>
      <button
        type="button"
        className="button button--secondary"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <FolderPlus size={17} />
        Select folder
      </button>
      <small>3 GB max before extraction. Other files are skipped.</small>
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        aria-label="Select evidence folder"
        multiple
        disabled={busy}
        {...{ webkitdirectory: '' }}
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files)
          event.target.value = ''
        }}
      />
    </section>
  )
}
