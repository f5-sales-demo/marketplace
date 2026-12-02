import { expect, test } from 'bun:test';
import {
  isOriginalCreationScopeProfile,
  resolveInstalledGcpExecutableProfile,
  resolveInstalledGcpVersionProfile,
  resolveInstalledXcshCreationExecutableProfile,
} from '../src/installed-version-profile';

const current = {
  terraformVersion: '1.17.2',
  providerLockSha256: '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
};
test('first release admits the current authenticated tuple and its original identity', () => {
  const profile = resolveInstalledGcpVersionProfile(current);
  expect(profile).toMatchObject({ terraformVersion: '1.17.2', googleVersion: '8.12.0', xcshVersion: '15.17.14' });
  expect(isOriginalCreationScopeProfile(profile)).toBe(true);
  expect(isOriginalCreationScopeProfile({ ...profile })).toBe(false);
});
for (const input of [
  {
    terraformVersion: '1.17.2',
    providerLockSha256: '18b715851e8ea176e7b0f11c270f2f0cd2c835a30d497e7676add5156eccfccc',
  },
  {
    terraformVersion: '1.16.6',
    providerLockSha256: '6d7c7b6c9f2d2c0ca301e7c845b893b07722149b0bc6853f6058d5f27a28050a',
  },
  {
    terraformVersion: '1.17.1',
    providerLockSha256: 'fafc5491583b367f9f3a915093e1b311171960cf909143fadc49acb0a862aeb0',
  },
  {
    terraformVersion: '1.17.2',
    providerLockSha256: '05b1685de902eec100da53ec973895b04f5faa5b81b3f5257de09caeace531bc',
  },
  {
    terraformVersion: '1.17.2',
    providerLockSha256: 'ddd3bbbad292cc08b82014de3060fcf800c02fb2113311c06f50720c1075d615',
  },
  {
    terraformVersion: '1.17.2',
    providerLockSha256: 'f77a17ac8bfb5a808da63d887e8427c8663a460600174842e9b534dabf4419a5',
  },
  {
    terraformVersion: '1.17.2',
    providerLockSha256: '74834870028124a9006ab8d34d49517b71b7a7e3ea5a3c1004b3899dacca3b4b',
  },
  {
    terraformVersion: '1.17.2',
    providerLockSha256: '40fdb8634396951a615fe16eaeb575ce9ed0a6756bb15c4611c1c2e5fb5b8fee',
  },
])
  test(`first release rejects superseded tuple ${input.terraformVersion}/${input.providerLockSha256}`, () => {
    expect(() => resolveInstalledGcpVersionProfile(input)).toThrow();
  });
test('superseded executable identities cannot select a historical provider family', () => {
  expect(() =>
    resolveInstalledGcpExecutableProfile('00a240950f88f51a03ad90975f1647737e40ddcd5df30a703fd840aa07dccced'),
  ).toThrow();
  expect(() =>
    resolveInstalledGcpExecutableProfile(
      'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
      'f6c7080ca82f5ecc2f279f9b6edf152ec366890f76ab0a97a1667bdf17331ef5',
    ),
  ).toThrow();
  expect(() =>
    resolveInstalledXcshCreationExecutableProfile(
      'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
      '89a8011443732db8b64bb7fd44df21da15e4cf6183384e21e531d4533653edb0',
    ),
  ).toThrow();
});

test('current executable and lock inputs resolve one immutable profile', () => {
  const profile = resolveInstalledGcpVersionProfile(current);
  expect(Object.isFrozen(profile)).toBe(true);
  expect(resolveInstalledGcpExecutableProfile(profile.terraformSha256, profile.googleProviderSha256)).toBe(profile);
  expect(resolveInstalledXcshCreationExecutableProfile(profile.terraformSha256, profile.xcProviderSha256)).toBe(
    profile,
  );
  expect(() => resolveInstalledGcpVersionProfile({ ...current, terraformVersion: '1.17.1' })).toThrow();
  expect(() => resolveInstalledGcpExecutableProfile('a'.repeat(64), profile.googleProviderSha256)).toThrow();
});
