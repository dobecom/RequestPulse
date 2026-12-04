import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HomePage } from './HomePage'

describe('HomePage evidence entry', () => {
  it('shows a folder importer instead of hero visitor metrics', () => {
    const onFolderFiles = vi.fn()
    const onDropFolder = vi.fn()
    render(
      <HomePage
        files={[]}
        busy={false}
        onFolderFiles={onFolderFiles}
        onDropFolder={onDropFolder}
        onFiles={vi.fn()}
        onDropFiles={vi.fn()}
        onPickFiles={vi.fn().mockResolvedValue(true)}
        onRemove={vi.fn()}
        onRemoveAll={vi.fn()}
        rememberFiles={false}
        canRememberFiles={false}
        pendingRestoreCount={0}
        persistenceMessage=""
        onRememberFilesChange={vi.fn()}
        onRestoreFiles={vi.fn()}
        onResetFiles={vi.fn()}
      />,
    )

    expect(screen.queryByText('Visitors')).not.toBeInTheDocument()
    const folder = screen.getByRole('region', { name: 'Import evidence folder' })
    expect(screen.getByRole('button', { name: 'Select folder' })).toBeEnabled()
    const input = screen.getByLabelText('Select evidence folder')
    expect(input).toHaveAttribute('webkitdirectory')
    const files = [new File(['test'], 'u_ex.log')]
    fireEvent.change(input, { target: { files } })
    expect(onFolderFiles).toHaveBeenCalledWith(files)
    const dataTransfer = { files, items: [] }
    fireEvent.dragEnter(folder, { dataTransfer })
    expect(folder).toHaveClass('is-over')
    fireEvent.drop(folder, { dataTransfer })
    expect(folder).not.toHaveClass('is-over')
    expect(onDropFolder).toHaveBeenCalledWith(dataTransfer)
    expect(
      screen.queryByText(/winevt\\logs|copy or export application/i),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Drop IIS configuration files' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Drop FREB logs' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Configuration files can contain account names/i),
    ).not.toBeInTheDocument()
  })

  it('offers restore and reset actions for remembered files', () => {
    render(
      <HomePage
        files={[]}
        busy={false}
        onFolderFiles={vi.fn()}
        onDropFolder={vi.fn()}
        onFiles={vi.fn()}
        onDropFiles={vi.fn()}
        onPickFiles={vi.fn().mockResolvedValue(true)}
        onRemove={vi.fn()}
        onRemoveAll={vi.fn()}
        rememberFiles
        canRememberFiles
        pendingRestoreCount={2}
        persistenceMessage=""
        onRememberFilesChange={vi.fn()}
        onRestoreFiles={vi.fn()}
        onResetFiles={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('button', { name: 'Restore 2 files' }),
    ).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Reset files' })).toBeEnabled()
  })
})
