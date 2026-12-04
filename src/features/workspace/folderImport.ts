import type { ParseFailure } from '../logs/types'

export interface FileCandidate {
  file: File
  handle?: FileSystemFileHandle
  rememberedId?: string
}

export type FolderCandidate = FileCandidate | ParseFailure

export const MAX_FOLDER_BYTES = 3 * 1024 ** 3
const MAX_ZIP_DEPTH = 5
const supportedEvidence = /\.(?:log|txt|evtx|xml|config)$/i
const isZip = (name: string) => /\.zip$/i.test(name)

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'The file could not be opened.'

function withPath(file: File, path: string) {
  return new File([file], path, {
    type: file.type,
    lastModified: file.lastModified,
  })
}

function checkSize(files: File[]) {
  let total = 0
  for (const file of files) {
    total += file.size
    if (total > MAX_FOLDER_BYTES) {
      throw new Error('This folder exceeds 3 GB. Please add files individually instead.')
    }
  }
}

export function captureFolderDrop(dataTransfer: DataTransfer): () => Promise<File[]> {
  // Capture entries during the drop event, before the browser protects the drag data store.
  const entries = Array.from(dataTransfer.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }))
  const fallback = Array.from(dataTransfer.files)

  return async () => {
    const files: File[] = []
    let total = 0
    const add = (file: File, path: string) => {
      total += file.size
      if (total > MAX_FOLDER_BYTES) {
        throw new Error('This folder exceeds 3 GB. Please add files individually instead.')
      }
      files.push(withPath(file, path))
    }
    const visit = async (entry: FileSystemEntry, parent = ''): Promise<void> => {
      const path = `${parent}${entry.name}`
      if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        )
        add(file, path)
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader()
        while (true) {
          const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
            reader.readEntries(resolve, reject),
          )
          if (!batch.length) break
          for (const child of batch) await visit(child, `${path}/`)
        }
      }
    }

    if (entries.length) {
      for (const { entry, file } of entries) {
        if (entry) await visit(entry)
        else if (file) add(file, file.webkitRelativePath || file.name)
        else throw new Error('This folder could not be read. Please use Select folder instead.')
      }
    } else {
      for (const file of fallback) add(file, file.webkitRelativePath || file.name)
    }
    return files
  }
}

async function* expand(file: File, depth = 0): AsyncGenerator<FolderCandidate> {
  if (!isZip(file.name)) {
    if (supportedEvidence.test(file.name)) yield { file }
    return
  }
  if (depth >= MAX_ZIP_DEPTH) {
    yield { fileName: file.name, message: 'Too many nested ZIP files. Extract this archive and add its files individually.' }
    return
  }

  try {
    const { BlobReader, BlobWriter, ZipReader } = await import('@zip.js/zip.js/index-native.js')
    const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false })
    try {
      for await (const entry of reader.getEntriesGenerator()) {
        if (entry.directory || (!supportedEvidence.test(entry.filename) && !isZip(entry.filename))) continue
        const path = `${file.name}!/${entry.filename}`
        try {
          if (entry.encrypted) throw new Error('Password-protected ZIP entries are not supported. Extract them and add the files individually.')
          const blob = await entry.getData(new BlobWriter(), { checkSignature: true })
          yield* expand(new File([blob], path, { lastModified: entry.lastModDate?.getTime() }), depth + 1)
        } catch (error) {
          yield { fileName: path, message: errorMessage(error) }
        }
      }
    } finally {
      await reader.close()
    }
  } catch (error) {
    yield { fileName: file.name, message: `ZIP could not be opened: ${errorMessage(error)}` }
  }
}

export async function* folderCandidates(
  loadFiles: () => Promise<File[]>,
): AsyncGenerator<FolderCandidate> {
  const files = await loadFiles()
  checkSize(files)
  let found = false
  for (const original of files) {
    const file = original.webkitRelativePath
      ? withPath(original, original.webkitRelativePath)
      : original
    for await (const candidate of expand(file)) {
      found = true
      yield candidate
    }
  }
  if (!found) {
    yield {
      fileName: 'Folder',
      message: 'No supported evidence files found. Add W3SVC, HTTPERR, Event Viewer, IIS configuration or FREB files, optionally inside ZIP files.',
    }
  }
}
