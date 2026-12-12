import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveKind, digestOf, discoverSources, isArtexDirectory, SetupError } from '../src/setup/source';

const created: string[] = [];

function scratch(): string {
  const path = mkdtempSync(join(tmpdir(), 'artex-source-'));
  created.push(path);
  return path;
}

function artexDirectory(root: string, name = 'ARTEX'): string {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'go.mod'), 'module artex\n');
  writeFileSync(join(path, 'docker-compose.yml'), 'services: {}\n');
  return path;
}

afterEach(() => {
  for (const path of created.splice(0)) rmSync(path, { recursive: true, force: true });
});

test('an archive suffix is recognised without touching the filesystem', () => {
  expect(archiveKind('/tmp/ARTEX.tar.gz')).toBe('archive');
  expect(archiveKind('/tmp/ARTEX.TGZ')).toBe('archive');
  expect(archiveKind('/tmp/ARTEX.zip')).toBe('archive');
  expect(archiveKind('/tmp/ARTEX')).toBeUndefined();
});

test('an archive digest is the SHA-256 of its bytes', async () => {
  const path = join(scratch(), 'artex.tar.gz');
  writeFileSync(path, 'archive bytes');
  const expected = new Bun.CryptoHasher('sha256');
  expected.update(await Bun.file(path).arrayBuffer());
  expect(await digestOf(path)).toBe(expected.digest('hex'));
  expect(await digestOf(join(scratch(), 'absent.tar.gz'))).toBeUndefined();
});

test('a directory needs both go.mod and docker-compose.yml', async () => {
  const root = scratch();
  const complete = artexDirectory(root);
  expect(await isArtexDirectory(complete)).toBe(true);
  const partial = join(root, 'partial');
  mkdirSync(partial);
  writeFileSync(join(partial, 'go.mod'), 'module artex\n');
  expect(await isArtexDirectory(partial)).toBe(false);
});

test('the working directory is searched before an inbox, and both are reported', async () => {
  const cwd = scratch();
  const inbox = scratch();
  const expected = artexDirectory(cwd);
  const result = await discoverSources({ cwd, inboxes: [inbox] });
  expect(result.candidates).toHaveLength(1);
  expect(result.candidate?.path).toBe(expected);
  expect(result.searched).toEqual([cwd, inbox]);
});

test('the inbox is used when the working directory holds no source', async () => {
  const cwd = scratch();
  const inbox = scratch();
  const expected = artexDirectory(inbox, 'ARTEX-1a2b3c4');
  const result = await discoverSources({ cwd, inboxes: [inbox] });
  expect(result.candidate).toEqual({ kind: 'directory', path: expected });
});

test('an explicit source overrides discovery, including an archive', async () => {
  const cwd = scratch();
  const inbox = scratch();
  artexDirectory(cwd);
  artexDirectory(inbox);
  const archive = join(scratch(), 'artex-src.tar.gz');
  writeFileSync(archive, 'not a real archive yet');
  const result = await discoverSources({ cwd, explicit: archive, inboxes: [inbox] });
  expect(result.candidates).toEqual([{ kind: 'archive', path: archive }]);
});

test('an explicit path that is neither a directory nor an archive is refused', async () => {
  const cwd = scratch();
  const file = join(cwd, 'notes.txt');
  writeFileSync(file, 'x');
  expect(discoverSources({ cwd, explicit: file, inboxes: [] })).rejects.toThrow(SetupError);
});

test('an explicit path that does not exist is named in the error', async () => {
  const cwd = scratch();
  const missing = join(cwd, 'absent.tar.gz');
  expect(discoverSources({ cwd, explicit: missing, inboxes: [] })).rejects.toThrow(missing);
});

test('two valid candidates are never resolved silently', async () => {
  const cwd = scratch();
  const inbox = scratch();
  const first = artexDirectory(cwd, 'ARTEX-a');
  const second = artexDirectory(inbox, 'ARTEX-b');
  const error = (await discoverSources({ cwd, inboxes: [inbox] }).catch((caught: unknown) => caught as Error)) as Error;
  expect(error).toBeInstanceOf(SetupError);
  expect(error.message).toContain(first);
  expect(error.message).toContain(second);
  expect(error.message).toContain('ARTEX_SOURCE');
});

test('the same source reachable twice is not ambiguous', async () => {
  const cwd = scratch();
  const result = await discoverSources({ cwd, inboxes: [cwd] });
  artexDirectory(cwd);
  const repeated = await discoverSources({ cwd: cwd, inboxes: [cwd] });
  expect(result.candidates).toHaveLength(0);
  expect(repeated.candidates).toHaveLength(1);
});

test('no candidate reports where it looked', async () => {
  const cwd = scratch();
  const inbox = join(scratch(), 'missing-inbox');
  const result = await discoverSources({ cwd, inboxes: [inbox] });
  expect(result.candidate).toBeUndefined();
  expect(result.searched).toEqual([cwd, inbox]);
});
