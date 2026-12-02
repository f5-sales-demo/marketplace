import { expect, test } from 'bun:test';
import * as preapply from '../src/gcp-preapply-bootstrap';
import { resolveInstalledGcpVersionProfile } from '../src/installed-version-profile';

test('current151712 preapply has schema8 and preserves exact source profile identity', () => {
  const current = resolveInstalledGcpVersionProfile({
    terraformVersion: '1.17.3',
    providerLockSha256: '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
  });
  expect(preapply.originalPreapplyBootstrapVersion(current)).toEqual({
    schemaVersion: 8,
    xcshProviderVersion: '15.17.14',
  });
  expect(() => preapply.originalPreapplyBootstrapVersion({ ...current })).toThrow();
});

test('superseded preapply artifacts cannot select a receipt contract', () => {
  expect(() =>
    resolveInstalledGcpVersionProfile({
      terraformVersion: '1.17.3',
      providerLockSha256: '40fdb8634396951a615fe16eaeb575ce9ed0a6756bb15c4611c1c2e5fb5b8fee',
    }),
  ).toThrow();
});
