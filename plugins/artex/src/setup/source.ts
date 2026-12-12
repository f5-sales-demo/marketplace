import { readdir, realpath, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const ARCHIVE_SUFFIXES = ['.tar.gz', '.tgz', '.tar', '.zip'] as const;

export type SourceKind = 'directory' | 'archive';

export interface SourceCandidate {
  kind: SourceKind;
  /** Absolute path to the directory or archive. */
  path: string;
}

export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupError';
  }
}

/** SHA-256 of a staged archive, so the reviewed plan can name the exact bytes. */
export async function digestOf(path: string): Promise<string | undefined> {
  try {
    const hasher = new Bun.CryptoHasher('sha256');
    hasher.update(await Bun.file(path).arrayBuffer());
    return hasher.digest('hex');
  } catch {
    return undefined;
  }
}

export function archiveKind(path: string): SourceKind | undefined {
  const lower = path.toLowerCase();
  return ARCHIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix)) ? 'archive' : undefined;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** A directory is an ARTEX source when the build and the service definition are both there. */
export async function isArtexDirectory(path: string): Promise<boolean> {
  const [module, compose] = await Promise.all([exists(join(path, 'go.mod')), exists(join(path, 'docker-compose.yml'))]);
  return module && compose;
}

export interface DiscoveryOptions {
  cwd: string;
  /** An explicit directory or archive; it overrides discovery entirely. */
  explicit?: string;
  /** Directories searched, in order, when no explicit path is given. */
  inboxes: readonly string[];
  isDirectory?: (path: string) => Promise<boolean>;
}

export interface DiscoveryResult {
  candidate?: SourceCandidate;
  candidates: SourceCandidate[];
  searched: string[];
}

async function candidateFor(path: string, isDirectory: boolean): Promise<SourceCandidate | undefined> {
  const kind = archiveKind(path);
  if (kind) return { kind, path };
  if (isDirectory) return { kind: 'directory', path };
  return undefined;
}

/**
 * Resolve the ARTEX source: an explicit path wins; otherwise the working directory and
 * then each designated inbox are searched one level deep. Several valid candidates are
 * never resolved silently.
 */
export async function discoverSources(options: DiscoveryOptions): Promise<DiscoveryResult> {
  const isDirectory = options.isDirectory ?? isArtexDirectory;
  const explicit = options.explicit?.trim();
  if (explicit) {
    const path = resolve(options.cwd, explicit);
    if (!(await exists(path))) {
      throw new SetupError(`ARTEX_SOURCE points at ${path}, which does not exist.`);
    }
    const candidate = await candidateFor(path, await isDirectory(path));
    if (!candidate) {
      throw new SetupError(
        `ARTEX_SOURCE points at ${path}, which is neither an ARTEX directory (go.mod and docker-compose.yml) nor a supported archive (${ARCHIVE_SUFFIXES.join(', ')}).`,
      );
    }
    return { candidate, candidates: [candidate], searched: [options.cwd] };
  }

  const searches = [options.cwd, ...options.inboxes];
  const found: SourceCandidate[] = [];
  const seen = new Set<string>();
  for (const directory of searches) {
    let entries: string[];
    try {
      entries = await readdir(directory);
    } catch {
      continue;
    }
    for (const entry of entries.sort()) {
      const path = join(directory, entry);
      const kind = archiveKind(path);
      const valid = kind === 'archive' ? true : await isDirectory(path);
      if (!valid) continue;
      const identity = await realpath(path).catch(() => path);
      if (seen.has(identity)) continue;
      seen.add(identity);
      found.push({ kind: kind ?? 'directory', path });
    }
  }

  if (found.length === 0) {
    return { candidates: [], searched: searches };
  }
  if (found.length > 1) {
    const names = found.map((candidate) => `  ${candidate.path}`).join('\n');
    throw new SetupError(
      `Several ARTEX sources were found:\n${names}\nSelect one with ARTEX_SOURCE=<path> in the active xcsh context's bash.environment (or the process environment), then run /plugin setup artex again.`,
    );
  }
  return { candidate: found[0], candidates: found, searched: searches };
}
