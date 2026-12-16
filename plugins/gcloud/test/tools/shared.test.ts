import { describe, expect, it } from 'bun:test';
import { mapCleanupObservations, readCleanupObservationConcurrency } from '../../src/ce/bounded-cleanup-observations';
import {
  GcloudAuthError,
  GcloudExecError,
  GcloudNotFoundError,
  GcloudPermissionError,
  GcloudSessionExpiredError,
} from '../../src/gcloud/exec';
import { detectErrorType, hasControlChars, makeExecApi } from '../../src/tools/shared';

// ---------------------------------------------------------------------------
// Argv hygiene
// ---------------------------------------------------------------------------

const NUL = String.fromCharCode(0);
const BEL = String.fromCharCode(7);
const VT = String.fromCharCode(11);
const FF = String.fromCharCode(12);
const US = String.fromCharCode(31);
const TAB = String.fromCharCode(9);
const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const DEL = String.fromCharCode(127);

describe('hasControlChars', () => {
  it('rejects control bytes and DEL', () => {
    expect(hasControlChars(`a${NUL}b`)).toBe(true);
    expect(hasControlChars(`a${BEL}b`)).toBe(true);
    expect(hasControlChars(`a${VT}b`)).toBe(true);
    expect(hasControlChars(`a${FF}b`)).toBe(true);
    expect(hasControlChars(`a${US}b`)).toBe(true);
    expect(hasControlChars(`a${DEL}b`)).toBe(true);
  });

  it('allows plain text, tab, LF, CR, and a JMESPath-ish string', () => {
    expect(hasControlChars('plain text')).toBe(false);
    expect(hasControlChars(`a${TAB}b`)).toBe(false);
    expect(hasControlChars(`a${LF}b`)).toBe(false);
    expect(hasControlChars(`a${CR}b`)).toBe(false);
    expect(hasControlChars("a[?x=='y'] || b")).toBe(false);
    expect(hasControlChars('')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// detectErrorType mapping (class -> enum)
// ---------------------------------------------------------------------------

describe('detectErrorType mapping', () => {
  it('maps each Gcloud error class to its enum', () => {
    expect(detectErrorType(new GcloudAuthError('x'))).toBe('auth_required');
    expect(detectErrorType(new GcloudSessionExpiredError('x'))).toBe('session_expired');
    expect(detectErrorType(new GcloudPermissionError('x'))).toBe('permission_denied');
    expect(detectErrorType(new GcloudNotFoundError('x'))).toBe('not_found');
    expect(detectErrorType(new GcloudExecError('x'))).toBe('exec_error');
  });

  it('maps unknown/non-gcloud errors to exec_error', () => {
    expect(detectErrorType(new Error('x'))).toBe('exec_error');
    expect(detectErrorType('not an error')).toBe('exec_error');
  });
});

it('compiled native cleanup reads overlap bounded children while preserving order and provenance', async () => {
  const api = makeExecApi(import.meta.dir);
  let active = 0,
    peak = 0;
  const result = await mapCleanupObservations(
    [0, 1, 2],
    async (value) => {
      active++;
      peak = Math.max(peak, active);
      try {
        const response = await api.exec(process.execPath, [
          '-e',
          'await Bun.sleep(75); console.log(process.argv[1]);',
          String(value),
        ]);
        expect(response.exitCode).toBe(0);
        return Number(response.stdout);
      } finally {
        active--;
      }
    },
    undefined,
    readCleanupObservationConcurrency(api),
  );
  expect(peak).toBe(3);
  expect(result).toEqual([0, 1, 2]);
  expect(active).toBe(0);
  expect(readCleanupObservationConcurrency({ ...api })).toBe(1);
});
