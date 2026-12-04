import { expect, test } from 'bun:test';
import { parseKvmImageResolution } from '../../src/ce/release-contract';
import { CE_API_RELEASE, loadPublishedCeApi } from '../../src/ce/verified-api-release';
import { VerifiedCeContract } from '../../src/ce/verified-contract';
import schema from '../fixtures/current-api-readonly-schema.json';

const current = {
  tag: 'v12.5.4',
  commit: '02cd65f02dccbc76f5f7a65097a0d6b84478f8c3',
  fingerprint: 'sha256:658c9001c1aa350c3aee11cc759b7048e554b1965e36fe399f02c9da419bd897',
} as const;
test('all published CE consumers bind the current immutable API publication', () => {
  expect(CE_API_RELEASE).toEqual(current);
});
test('current exact KVM schema retains the Site UID ownership join', () => {
  expect(parseKvmImageResolution(schema)).toMatchObject({
    endpoint: '/api/maurice/software_os_version',
    ownerJoin: { namespace: 'system', ownerKind: 'securemesh_site_v2', uidSource: 'site_object' },
    validation: [
      'exact_site_uid_mapping',
      'empty_error_description',
      'https_image_url',
      'md5_checksum',
      'ownership_recheck',
    ],
  });
});
test('default published API and executable contract reads authenticate only current metadata', async () => {
  const original = globalThis.fetch;
  const previous = process.env.GH_TOKEN;
  const credential = 'fixture_current_api_read_credential';
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  try {
    process.env.GH_TOKEN = credential;
    globalThis.fetch = Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return new Response('', { status: 401 });
      },
      { preconnect: original.preconnect },
    );
    await expect(loadPublishedCeApi()).rejects.toThrow();
    await expect(VerifiedCeContract.published()).rejects.toThrow();
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.url).toBe('https://api.github.com/repos/f5-sales-demo/api-specs-enriched/releases/tags/v12.5.4');
      expect(new Headers(call.init?.headers).get('Authorization')).toBe(`Bearer ${credential}`);
      expect(call.init?.redirect).toBe('error');
    }
  } finally {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = previous;
  }
});
