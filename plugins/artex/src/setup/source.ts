export const ARCHIVE_SUFFIXES = ['.tar.gz', '.tgz', '.tar', '.zip'] as const;

export type SourceKind = 'directory' | 'archive';

export interface SourceCandidate {
  kind: SourceKind;
  path: string;
}

export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupError';
  }
}

export function archiveKind(path: string): SourceKind | undefined {
  const lower = path.toLowerCase();
  return ARCHIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix)) ? 'archive' : undefined;
}
