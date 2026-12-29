import { expect, mock, test } from 'bun:test';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const runtime = await import('../../src/installed-runtime');
const originalRead = runtime.readOwnedInstalledInput;
let intercept: ((path: string) => Promise<void>) | undefined;
mock.module('../../src/installed-runtime', () => ({
  ...runtime,
  readOwnedInstalledInput: async (path: string, maximum?: number) => {
    const result = await originalRead(path, maximum);
    await intercept?.(path);
    return result;
  },
}));
const inventories = await import('../../src/installed-initial-inventory');
const fixturePath = new URL(
  '../test/fixtures/original-apply-inventory.fixture.ts',
  import.meta.resolve('../../src/installed-initial-inventory'),
).href;
const { withApplyInventory }: typeof import('./original-apply-inventory.fixture') = await import(fixturePath);

for (const kind of ['complete', 'apply-bound', 'platform'] as const) {
  test(`late ${kind} baseline mutation refuses and cannot be restored`, async () => {
    await withApplyInventory(
      async ({
        packet,
        before,
      }: {
        packet: unknown;
        before: import('../../src/installed-apply-controller').OriginalApplyCallbackContext;
      }) => {
        // Explicit offline CI latency probe; production clocks are never changed.
        if (process.env.CE_TEST_BASELINE_LATENCY === '1') await Bun.sleep(5500);
        const view = await inventories.readOriginalApplyGcpInventory(packet);
        const directory = dirname(before.original.inputs['workspace:gcp-terraform-input-identity.json'].path);
        const names = await readdir(directory);
        const complete = names.find((name) => /^gcp-initial-inventory-.*-complete.private.json$/.test(name));
        const bound = names.find((name) => /^gcp-initial-inventory-.*-apply-bound.private.json$/.test(name));
        if (!complete || !bound) throw new Error('Original fixture receipts missing');
        const receipt = JSON.parse(await readFile(join(directory, complete), 'utf8'));
        const platform = receipt.resources.find((row: { type: string }) => row.type.startsWith('xcsh_'));
        if (!platform) throw new Error('Original fixture Platform baseline missing');
        const target =
          kind === 'platform' ? platform.bodyPath : join(directory, kind === 'complete' ? complete : bound);
        const bytes = await readFile(target);
        const replacement = `${target}.late-replacement`;
        const trigger = view.cloud.at(-1)?.evidence.path;
        if (!trigger) throw new Error('Original cloud baseline missing');
        let reads = 0;
        intercept = async (path) => {
          if (path !== trigger || ++reads !== 2) return;
          await writeFile(replacement, Buffer.concat([bytes, Buffer.from('\n')]), { flag: 'wx', mode: 0o400 });
          await rename(replacement, target);
        };
        try {
          await expect(inventories.readOriginalApplyGcpInventory(packet)).rejects.toThrow();
          expect(reads).toBeGreaterThanOrEqual(2);
        } finally {
          intercept = undefined;
          await writeFile(replacement, bytes, { flag: 'wx', mode: 0o400 });
          await rename(replacement, target);
        }
        await expect(inventories.readOriginalApplyGcpInventory(packet)).rejects.toThrow('retired');
      },
    );
  }, 60000);
}

test('inventory binding overlaps independent retained cloud evidence reads', async () => {
  let overlapped = false;
  let firstInProgress = false;
  let firstSeen = false;
  let active = 0;
  let peak = 0;
  let observedBindReads = false;
  const release = Promise.withResolvers<void>();
  try {
    await withApplyInventory(
      async ({ packet }) => {
        expect(observedBindReads).toBe(true);
        expect(overlapped).toBe(true);
        expect(peak).toBeLessThanOrEqual(4);
        const baseline = await inventories.readOriginalApplyGcpInventory(packet);
        expect(baseline.resources).toHaveLength(21);
      },
      true,
      undefined,
      async (_context, store) => {
        const names = await readdir(store.directory);
        const name = names.find((entry) => /^gcp-initial-inventory-.*-complete.private.json$/.test(entry));
        if (!name) throw new Error('Original fixture baseline receipt missing');
        const receipt = JSON.parse(await readFile(join(store.directory, name), 'utf8')) as {
          resources: Array<{ type: string; bodyPath: string }>;
        };
        const cloud = receipt.resources.filter((row) => row.type.startsWith('google_compute_'));
        const [first, second] = cloud;
        if (!first || !second) throw new Error('Original fixture cloud baseline missing');
        const paths = new Set(cloud.map((row) => row.bodyPath));
        intercept = async (path) => {
          if (!paths.has(path)) return;
          observedBindReads = true;
          peak = Math.max(peak, ++active);
          try {
            if (!firstSeen && path === first.bodyPath) {
              firstSeen = true;
              firstInProgress = true;
              const timeout = setTimeout(release.resolve, 1500);
              try {
                await release.promise;
              } finally {
                clearTimeout(timeout);
                firstInProgress = false;
              }
            }
            if (path === second.bodyPath && firstInProgress) {
              overlapped = true;
              release.resolve();
            }
          } finally {
            active--;
          }
        };
        return { prefix: '', tail: '' };
      },
    );
  } finally {
    release.resolve();
    intercept = undefined;
  }
}, 60000);

test('a final retained inventory pass admits eight readers and waits for every pass', async () => {
  await withApplyInventory(
    async () => {},
    true,
    async ({ packet, final }) => {
      const original = await inventories.readOriginalApplyGcpInventory(packet, final);
      const paths = new Set(original.cloud.map((row) => row.evidence.path));
      const release = Promise.withResolvers<void>();
      let active = 0;
      let peak = 0;
      let reads = 0;
      const timeout = setTimeout(release.resolve, 5000);
      intercept = async (path) => {
        if (!paths.has(path)) return;
        reads++;
        peak = Math.max(peak, ++active);
        if (active === 8) release.resolve();
        try {
          await release.promise;
        } finally {
          active--;
        }
      };
      try {
        const inventory = await inventories.readOriginalApplyGcpInventory(packet, final);
        expect(peak).toBe(8);
        expect(active).toBe(0);
        expect(reads).toBe(paths.size * 3);
        expect(inventory.cloud.map((row) => row.evidence.path)).toEqual([...paths]);
      } finally {
        release.resolve();
        clearTimeout(timeout);
        intercept = undefined;
      }
    },
  );
}, 60000);
