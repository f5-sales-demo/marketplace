import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import * as typebox from '@sinclair/typebox';
import { gcpByolAuthorizationStage } from '../../src/ce/byol-diagnostics';
import { GcloudAuthError } from '../../src/gcloud/exec';
import { createGcpCeTools } from '../../src/tools/gcp-ce';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

for (const stage of ['funding', 'terms-authorization'] as const) {
  test(`BYOL authorization retains original ${stage} failure privately with no grant`, async () => {
    const f = await initialQualificationPlanFixture();
    try {
      const original = new Error('private-byol-authorization-canary');
      if (stage === 'terms-authorization') {
        const read = f.store.read.bind(f.store);
        f.store.read = async (name) => {
          if (name.startsWith('gcp-byol-reviewed-')) throw original;
          return read(name);
        };
      }
      const tools = Reflect.apply(createGcpCeTools, undefined, [
        { typebox },
        () => f.runtime.api,
        async () => f.boundary,
        async () => ({ storage: async () => f.store }),
        async () => f.preflight,
        async () => f.policy,
        undefined,
        async () => {
          if (stage === 'funding') throw original;
          return f.funding;
        },
      ]) as ReturnType<typeof createGcpCeTools>;
      const tool = tools.find((value) => value.name === 'gcp_marketplace_agreement');
      if (!tool) throw new Error('Missing registered terms tool');
      const result = await tool.execute(
        'id',
        {
          project: f.i.project,
          region: f.i.region,
          deploymentName: f.i.deploymentName,
          platformContext: f.i.platformContext,
          engine: 'terraform',
          intent: f.i,
          approvedPlanHash: `sha256:${'0'.repeat(64)}`,
        },
        undefined,
        undefined,
        { cwd: f.root },
      );
      expect(result.isError).toBe(true);
      expect(result.details).toMatchObject({
        reason: 'gcp_byol_authorization_unavailable',
        phase: 'byol-authorization',
        stage,
        mutationAttempted: false,
      });
      expect(JSON.stringify(result)).not.toContain('private-byol-authorization-canary');
      expect(result.details.privateFailureSha256).toBeString();
      const name = (await readdir(f.store.directory)).find((value) =>
        value.startsWith('immutable-initial-byol-authorization-failure-'),
      );
      if (!name) throw new Error('Missing private original failure');
      const raw = await Bun.file(`${f.store.directory}/${name}`).text();
      const privateSha256 = result.details.privateFailureSha256;
      if (typeof privateSha256 !== 'string') throw new Error('Missing private failure digest');
      expect(createHash('sha256').update(raw).digest('hex')).toBe(privateSha256);
      const evidence = JSON.parse(raw);
      expect(evidence.kind).toBe('original-byol-authorization-failure');
      expect(evidence.stage).toBe(stage);
      expect(evidence.cause.message).toBe(original.message);
      expect(evidence.executionAuthorized).toBe(false);
      expect(f.seen.apply).toBe(0);
      await expect(f.store.read('gcp-byol-authorization.json')).rejects.toThrow();
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
}

test('BYOL diagnosis preserves native authentication guidance without a grant', async () => {
  const f = await initialQualificationPlanFixture();
  try {
    const original = new GcloudAuthError('private-authentication-canary');
    await expect(
      gcpByolAuthorizationStage(f.store, f.i, 'funding', async () => {
        throw original;
      }),
    ).rejects.toBe(original);
    expect(
      (await readdir(f.store.directory)).filter((name) =>
        name.startsWith('immutable-initial-byol-authorization-failure-'),
      ),
    ).toHaveLength(0);
    expect(f.seen.apply).toBe(0);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('BYOL private persistence failure preserves both causes without reporting success', async () => {
  const f = await initialQualificationPlanFixture();
  try {
    const original = new Error('private-original-byol-canary');
    const persistence = new Error('private-persistence-byol-canary');
    f.store.writeImmutableBytes = async () => {
      throw persistence;
    };
    let failure: unknown;
    try {
      await gcpByolAuthorizationStage(f.store, f.i, 'funding', async () => {
        throw original;
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([original, persistence]);
    expect(f.seen.apply).toBe(0);
    await expect(f.store.read('gcp-byol-authorization.json')).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
