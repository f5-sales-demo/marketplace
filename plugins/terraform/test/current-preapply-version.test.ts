import { expect, test } from 'bun:test';
import * as preapply from '../src/gcp-preapply-bootstrap';
import { resolveInstalledGcpVersionProfile } from '../src/installed-version-profile';

test('current151712 preapply has schema8 and preserves exact source profile identity', () => {
  const current = resolveInstalledGcpVersionProfile({
    terraformVersion: '1.17.3',
    providerLockSha256: '62efb42f65eabaaa5c54e260146db3feb5e3fd726be43abfc5368f00b9608b70',
  });
  expect(preapply.originalPreapplyBootstrapVersion(current)).toEqual({
    schemaVersion: 8,
    xcshProviderVersion: '15.17.23',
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
