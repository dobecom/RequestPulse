import type { ApplicationVersion } from '../../services/versionService'

// Display-only consolidation; original DB/API releases remain immutable.
const consolidatedReleases: Record<string, string[]> = {
  'v1.6.1': ['v1.6.0'],
}

export function visibleVersionHistory(history: ApplicationVersion[]) {
  const hidden = new Set(history.flatMap((release) =>
    consolidatedReleases[release.version] ?? [],
  ))
  return history.filter((release) => !hidden.has(release.version))
}
