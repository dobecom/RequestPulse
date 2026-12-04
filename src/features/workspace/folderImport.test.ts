/// <reference types="node" />
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/index-native.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBrowserFile } from '../logs/parsers'
import { captureFolderDrop, folderCandidates, MAX_FOLDER_BYTES, type FolderCandidate } from './folderImport'

const w3 = '#Fields: date time cs-uri-stem time-taken\n2026-12-04 00:00:00 / 12'
const http = '#Fields: date time s-reason s-queuename\n2026-12-04 00:00:00 QueueFull Pool'
const events = (channel: string) => `<Events><Event><System><Provider Name="Synthetic"/><EventID>1</EventID><Level>4</Level><TimeCreated SystemTime="2026-12-04T00:00:00Z"/><Channel>${channel}</Channel></System></Event></Events>`
const freb = '<failedRequest statusCode="200"><Event><System><TimeCreated SystemTime="2026-12-04T00:00:00Z"/><Level>4</Level></System></Event></failedRequest>'

async function collect(files: File[]): Promise<FolderCandidate[]> {
  const result: FolderCandidate[] = []
  for await (const candidate of folderCandidates(async () => files)) result.push(candidate)
  return result
}

function evidence(candidates: FolderCandidate[]) {
  return candidates.flatMap((candidate) => 'file' in candidate ? [candidate.file] : [])
}

async function zip(entries: Record<string, string>, password?: string) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const [name, text] of Object.entries(entries)) {
    await writer.add(name, new TextReader(text), password ? { password, zipCrypto: true } : {})
  }
  return new File([await writer.close()], 'evidence.zip')
}

function entry(name: string, file: File): FileSystemEntry {
  return { name, isFile: true, isDirectory: false, file: (resolve: (file: File) => void) => resolve(file) } as unknown as FileSystemEntry
}

describe('browser-local folder import', () => {
  beforeEach(() => {
    vi.stubGlobal('File', NodeFile)
    vi.stubGlobal('Blob', NodeBlob)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('uses content to route all five evidence types and distinguishes equal basenames by path', async () => {
    const files = [
      new File([w3], 'case/access.log'),
      new File([http], 'case/sub/access.log'),
      new File([events('Application')], 'case/one.xml'),
      new File([events('System')], 'case/two.xml'),
      new File(['<configuration/>'], 'case/applicationHost.config'),
      new File(['<configuration/>'], 'case/site/web.config'),
      new File(['<configuration/>'], 'case/site/export.xml'),
      new File([freb], 'case/trace.xml'),
      new File(['unrelated'], 'case/readme.md'),
      new File(['binary'], 'case/native.evtx'),
    ]
    const candidates = await collect(files)
    const selected = evidence(candidates)
    expect(selected).toHaveLength(9)
    expect(selected[8].name).toBe('case/native.evtx')
    const parsed = await Promise.all(selected.slice(0, 8).map((file) => parseBrowserFile(file)))
    expect(parsed.map((file) => file.kind)).toEqual([
      'w3svc', 'httperr', 'event-application', 'event-system',
      'config-applicationhost', 'config-web', 'config-web', 'freb',
    ])
    expect(parsed[0].rows[0].raw).toBe('2026-12-04 00:00:00 / 12')
    const duplicate = await parseBrowserFile(new File([w3], 'case/sub/access.log'))
    expect(duplicate.id).not.toBe(parsed[0].id)
    expect(duplicate.rows[0].sourceName).toBe('case/sub/access.log')
  })

  it('preserves directory-picker relative paths', async () => {
    const file = new File([w3], 'access.log')
    Object.defineProperty(file, 'webkitRelativePath', { value: 'case/site/access.log' })
    const [selected] = evidence(await collect([file]))
    expect(selected.name).toBe('case/site/access.log')
    expect((await parseBrowserFile(selected)).rows[0].sourceName).toBe(selected.name)
  })

  it('extracts compressed ZIP entries locally, including nested ZIPs, and skips unrelated entries', async () => {
    const inner = await zip({ 'site/web.config': '<configuration/>' })
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
    await writer.add('one/access.log', new TextReader(w3))
    await writer.add('two/access.log', new TextReader(w3))
    await writer.add('ignore.bin', new TextReader('unrelated'))
    const { BlobReader } = await import('@zip.js/zip.js/index-native.js')
    await writer.add('inner.zip', new BlobReader(inner))
    const candidates = await collect([new File([await writer.close()], 'case/evidence.ZIP')])
    const selected = evidence(candidates)
    expect(candidates).toHaveLength(3)
    expect(selected.map((file) => file.name)).toEqual([
      'case/evidence.ZIP!/one/access.log',
      'case/evidence.ZIP!/two/access.log',
      'case/evidence.ZIP!/inner.zip!/site/web.config',
    ])
    const parsed = await Promise.all(selected.map((file) => parseBrowserFile(file)))
    expect(parsed.map((file) => file.kind)).toEqual(['w3svc', 'w3svc', 'config-web'])
    expect(new Set(parsed.map((file) => file.id)).size).toBe(3)
  })

  it('reports corrupt and encrypted archives while retaining valid evidence', async () => {
    const candidates = await collect([
      new File(['not a ZIP'], 'bad.zip'),
      await zip({ 'private.log': w3, 'readme.md': 'ignored' }, 'synthetic-password'),
      new File([w3], 'valid.log'),
    ])
    expect(evidence(candidates).map((file) => file.name)).toEqual(['valid.log'])
    expect(candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ fileName: 'bad.zip', message: expect.stringContaining('ZIP could not be opened') }),
      expect.objectContaining({ fileName: 'evidence.zip!/private.log', message: expect.stringContaining('Password-protected') }),
    ]))
  })

  it('counts every original file before parsing or extraction, accepts exactly 3 GiB and rejects one byte more', async () => {
    const archive = await zip({ 'access.log': w3 })
    const unrelated = new File([], 'unrelated.bin')
    Object.defineProperty(unrelated, 'size', { value: MAX_FOLDER_BYTES - archive.size })
    expect(evidence(await collect([archive, unrelated]))).toHaveLength(1)
    await expect(collect([archive, unrelated, new File(['x'], 'extra.bin')])).rejects.toThrow(/exceeds 3 GB.*individually/)
  })

  it('captures dropped directories synchronously and drains every paginated child batch', async () => {
    const children = Array.from({ length: 101 }, (_, index) => entry(`${index}.log`, new File([w3], `${index}.log`)))
    const nested = {
      name: 'nested', isDirectory: true, isFile: false,
      createReader: () => ({ readEntries: vi.fn().mockImplementationOnce((resolve) => resolve([children[100]])).mockImplementation((resolve) => resolve([])) }),
    } as unknown as FileSystemEntry
    const readEntries = vi.fn()
      .mockImplementationOnce((resolve) => resolve(children.slice(0, 100)))
      .mockImplementationOnce((resolve) => resolve([nested]))
      .mockImplementation((resolve) => resolve([]))
    const directory = { name: 'case', isDirectory: true, isFile: false, createReader: () => ({ readEntries }) }
    const getEntry = vi.fn().mockReturnValue(directory)
    const loadFiles = captureFolderDrop({ items: [{ kind: 'file', webkitGetAsEntry: getEntry, getAsFile: () => null }], files: [] } as unknown as DataTransfer)
    expect(getEntry).toHaveBeenCalledOnce()
    getEntry.mockReturnValue(null)
    const result = []
    for await (const candidate of folderCandidates(loadFiles)) result.push(candidate)
    expect(evidence(result)).toHaveLength(101)
    expect(evidence(result)[100].name).toBe('case/nested/100.log')
    expect(readEntries).toHaveBeenCalledTimes(3)
  })

  it('reports an empty or unsupported folder instead of silently succeeding', async () => {
    expect(await collect([new File(['ignored'], 'readme.md')])).toEqual([
      expect.objectContaining({ fileName: 'Folder', message: expect.stringContaining('No supported evidence files') }),
    ])
  })
})
