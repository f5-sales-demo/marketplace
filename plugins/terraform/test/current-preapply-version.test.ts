import { expect, test } from 'bun:test';
import * as preapply from '../src/gcp-preapply-bootstrap';
import { resolveInstalledGcpVersionProfile } from '../src/installed-version-profile';

test('current151712 preapply has schema8 and preserves exact source profile identity', () => {
  const current = resolveInstalledGcpVersionProfile({
    terraformVersion: '1.17.2',
    providerLockSha256: '46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
  });
  expect(preapply.originalPreapplyBootstrapVersion(current)).toEqual({
    schemaVersion: 8,
    xcshProviderVersion: '15.17.13',
  });
  expect(() => preapply.originalPreapplyBootstrapVersion({ ...current })).toThrow();
});

test('superseded preapply artifacts cannot select a receipt contract', () => {
  expect(() =>
    resolveInstalledGcpVersionProfile({
      terraformVersion: '1.17.2',
      providerLockSha256: '40fdb8634396951a615fe16eaeb575ce9ed0a6756bb15c4611c1c2e5fb5b8fee',
    }),
  ).toThrow();
});
