import { describe, expect, test } from 'bun:test';
import {
  isOriginalCreationScopeProfile,
  resolveInstalledGcpVersionProfile,
  resolveInstalledXcshCreationExecutableProfile,
} from '../src/installed-version-profile';

const lock = '62efb42f65eabaaa5c54e260146db3feb5e3fd726be43abfc5368f00b9608b70';
const terraform = '1adb12a74e822f9e41db5716c1b07e361bd488aaf984d5bb6b315ec07b2b7525';
const google = '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0';
const xcsh = 'af84ea1ec6f837e9b600c699180d32917d2f8b4365fdad29c25213c03821f373';

describe('current signed XC 15.17.23 artifact profile', () => {
  test('resolves the exact current lock and independently verified executables', () => {
    const profile = resolveInstalledGcpVersionProfile({ terraformVersion: '1.17.3', providerLockSha256: lock });
    expect(profile).toMatchObject({
      terraformVersion: '1.17.3',
      googleVersion: '8.12.0',
      xcshVersion: '15.17.23',
      terraformSha256: terraform,
      googleProviderSha256: google,
      xcProviderSha256: xcsh,
    });
    expect(isOriginalCreationScopeProfile(profile)).toBe(true);
  });
  test('binds original creation to the current exact executable pair', () => {
    const profile = resolveInstalledXcshCreationExecutableProfile(terraform, xcsh);
    expect(profile.xcshVersion).toBe('15.17.23');
    expect(profile.providerLockSha256).toBe(lock);
    expect(isOriginalCreationScopeProfile({ ...profile })).toBe(false);
    expect(() =>
      resolveInstalledXcshCreationExecutableProfile(
        terraform,
        '6b824230418d6acfda3b44c7e8def6dee3cfc03f25ca3f0766b6d5cf528c661d',
      ),
    ).toThrow();
    expect(() =>
      resolveInstalledXcshCreationExecutableProfile(
        terraform,
        'ee7ae9f6f24c648aca6ba333133e022479a86b2f40679c5551235963fef4b71e',
      ),
    ).toThrow();
    expect(() => resolveInstalledXcshCreationExecutableProfile('0'.repeat(64), xcsh)).toThrow();
  });
  test('refuses the previous Terraform executable even with current providers', () => {
    expect(() =>
      resolveInstalledXcshCreationExecutableProfile(
        'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
        xcsh,
      ),
    ).toThrow();
    expect(() =>
      resolveInstalledGcpVersionProfile({
        terraformVersion: '1.17.2',
        providerLockSha256: lock,
      }),
    ).toThrow();
  });
  test('rejects superseded and unknown locks', () => {
    for (const providerLockSha256 of [
      '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
      '18b715851e8ea176e7b0f11c270f2f0cd2c835a30d497e7676add5156eccfccc',
      '40fdb8634396951a615fe16eaeb575ce9ed0a6756bb15c4611c1c2e5fb5b8fee',
      '46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
      'e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff',
      '0'.repeat(64),
    ])
      expect(() => resolveInstalledGcpVersionProfile({ terraformVersion: '1.17.3', providerLockSha256 })).toThrow();
  });
});
