import { expect, test } from 'bun:test';
import * as preapply from '../src/gcp-preapply-bootstrap';
import { resolveInstalledGcpVersionProfile } from '../src/installed-version-profile';

test('current151712 preapply has schema8 and preserves exact source profile identity', () => {
  const current = resolveInstalledGcpVersionProfile({
    terraformVersion: '1.17.3',
    providerLockSha256: 'e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff',
  });
  expect(preapply.originalPreapplyBootstrapVersion(current)).toEqual({
    schemaVersion: 8,
    xcshProviderVersion: '15.17.16',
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
