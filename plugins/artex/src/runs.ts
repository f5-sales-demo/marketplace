// Every verification is a named run. The run id is the handle a later
// `artex_verify_results` re-reads, so a verdict can always be traced to the
// traffic and the window that produced it.

import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ensurePrivateDirectory, writePrivateJson } from './private-state';
import type { RunResult } from './run';
import type { SuiteVerdict } from './verify';

/** Crockford base32, the alphabet a ULID is written in. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const RUN_ID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** ULID: 48-bit millisecond timestamp then 80 random bits, base32 encoded. */
export function makeRunId(now: number = Date.now(), random: Uint8Array = randomBytes(10)): string {
  const time = Math.max(0, Math.min(now, 2 ** 48 - 1));
  let output = '';
  let seconds = time;
  for (let index = 0; index < 10; index += 1) {
    output = `${CROCKFORD[seconds % 32] ?? '0'}${output}`;
    seconds = Math.floor(seconds / 32);
  }
  for (let index = 0; index < 16; index += 1) {
    const byte = random[Math.floor((index * 5) / 8)] ?? 0;
    const shift = 8 - (((index * 5) % 8) + 1);
    const window = (byte >> Math.max(0, shift)) & 0x1f;
    output += CROCKFORD[window] ?? '0';
  }
  return output;
}

/** A stored run: what the tool returned, plus the context needed to re-read it. */
export interface StoredRun extends RunResult {
  savedAt: string;
  namespace?: string;
  vhName?: string;
  suiteVerdicts: SuiteVerdict[];
}

export function defaultRunRoot(): string {
  return join(homedir(), '.xcsh', 'state', 'artex', 'runs');
}

export class RunStore {
  constructor(private readonly root: string = defaultRunRoot()) {}

  get path(): string {
    return this.root;
  }

  file(runId: string): string {
    return join(this.root, `${runId}.json`);
  }

  save(run: StoredRun): string {
    if (!RUN_ID_PATTERN.test(run.runId)) throw new Error('invalid ARTEX run id');
    return writePrivateJson(this.root, `${run.runId}.json`, run);
  }

  /** Read a stored run. An unknown id names the id and the directory searched. */
  load(runId: string): StoredRun {
    const id = runId.trim();
    if (!RUN_ID_PATTERN.test(id)) {
      throw new Error(`"${runId}" is not a run id (26 Crockford base32 characters, as printed by artex_verify)`);
    }
    const file = this.file(id);
    if (!existsSync(file)) throw new Error(`no stored run ${id} under ${this.root}`);
    ensurePrivateDirectory(this.root);
    return JSON.parse(readFileSync(file, 'utf8')) as StoredRun;
  }

  list(): string[] {
    if (!existsSync(this.root)) return [];
    ensurePrivateDirectory(this.root);
    return readdirSync(this.root)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .filter((id) => RUN_ID_PATTERN.test(id))
      .sort();
  }
}
