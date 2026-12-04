import { expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import * as typebox from '@sinclair/typebox';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { createInitialGcpQualificationWorkflow } from '../../src/ce/initial-qualification-workflow';
import { createGcpCeTools } from '../../src/tools/gcp-ce';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

for (const stage of ['platform-sources', 'terraform-runtime', 'apply-controller'] as const) {
  test(`initial apply retains original ${stage} failure privately without consuming authority`, async () => {
    const f = await initialQualificationPlanFixture();
    try {
      const planner = createInitialGcpQualificationPlanner({
        sources: async () => f.sources,
        runtime: async () => f.runtime as never,
      });
      const request = {
        project: f.i.project,
        region: f.i.region,
        deploymentName: f.i.deploymentName,
        platformContext: f.i.platformContext,
        engine: 'terraform' as const,
        intent: f.i,
      };
      const review = await planner(request);
      const original = new Error('private-apply-diagnostic-canary');
      if (stage === 'apply-controller')
        f.sources.contract = async () => {
          throw original;
        };
      const workflow = createInitialGcpQualificationWorkflow({
        platform: async () => ({ storage: async () => f.store }) as never,
        api: () => f.runtime.api,
        terraform: async () =>
          ({
            bindGcpCaptureAccess: async () => {},
            openGcpCleanupExecution: async () => {
              throw new Error('Unexpected cleanup');
            },
            resumeGcpCleanupExecution: async () => {
              throw new Error('Unexpected cleanup');
            },
          }) as never,
        sources: async () => {
          if (stage === 'platform-sources') throw original;
          return f.sources;
        },
        runtime: async () => {
          if (stage === 'terraform-runtime') throw original;
          return f.runtime as never;
        },
      });
      let failure: unknown;
      try {
        await workflow({ ...request, phase: 'apply', approvedPlanHash: review.review.planHash });
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(Error);
      const captured = failure as Error & {
        stage: string;
        failureEvidence: Parameters<typeof f.store.readImmutableBytes>[0];
      };
      expect(captured.stage).toBe(stage);
      const evidence = JSON.parse((await f.store.readImmutableBytes(captured.failureEvidence)).toString());
      expect(evidence.kind).toBe('original-initial-apply-failure');
      expect(evidence.phase).toBe('apply');
      expect(evidence.stage).toBe(stage);
      expect(evidence.cause.message).toContain('private-apply-diagnostic-canary');
      expect(evidence.executionAuthorized).toBe(false);
      expect(f.seen.apply).toBe(0);
      await expect(f.store.read('immutable-gcp-initial-authorization.json')).rejects.toThrow();
      const tools = Reflect.apply(createGcpCeTools, undefined, [
        { typebox },
        () => f.runtime.api,
        async () => f.boundary,
        async () => ({ storage: async () => f.store }),
        async () => f.preflight,
        async () => f.policy,
        undefined,
        async () => f.funding,
        async () => f.runtime,
        undefined,
        async () => {
          throw failure;
        },
      ]) as ReturnType<typeof createGcpCeTools>;
      const tool = tools.find((value) => value.name === 'gcp_ce_apply');
      if (!tool) throw new Error('Missing registered initial apply');
      const result = await tool.execute(
        'id',
        {
          ...request,
          operation: 'deploy',
          qualification: 'initial-terraform-ha',
          approvedPlanHash: review.review.planHash,
        },
        undefined,
        undefined,
        { cwd: f.root },
      );
      expect(result.isError).toBe(true);
      expect(result.details).toMatchObject({
        reason: 'initial_apply_execution_unavailable',
        phase: 'apply',
        stage,
        mutationAttempted: false,
        privateFailureSha256: captured.failureEvidence.binding.sha256,
      });
      expect(JSON.stringify(result)).not.toContain('private-apply-diagnostic-canary');
      expect(JSON.stringify(result.details.required)).not.toContain('cleanup');
      expect(f.seen.apply).toBe(0);
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
}

for (const failureMode of ['closure', 'persistence'] as const) {
  test(`initial apply preserves both original and ${failureMode} failures without success`, async () => {
    const f = await initialQualificationPlanFixture();
    try {
      const planner = createInitialGcpQualificationPlanner({
        sources: async () => f.sources,
        runtime: async () => f.runtime as never,
      });
      const request = {
        project: f.i.project,
        region: f.i.region,
        deploymentName: f.i.deploymentName,
        platformContext: f.i.platformContext,
        engine: 'terraform' as const,
        intent: f.i,
      };
      const review = await planner(request);
      const original = new Error('private-original-apply-canary');
      const secondary = new Error('private-secondary-apply-canary');
      f.sources.contract = async () => {
        throw original;
      };
      if (failureMode === 'closure')
        Object.assign(f.runtime.session, {
          closeGoogleAdc: async () => {
            throw secondary;
          },
        });
      else {
        const write = f.store.writeImmutableBytes.bind(f.store);
        f.store.writeImmutableBytes = async (name, bytes) => {
          if (name.startsWith('immutable-initial-apply-failure-')) throw secondary;
          return write(name, bytes);
        };
      }
      const workflow = createInitialGcpQualificationWorkflow({
        platform: async () => ({ storage: async () => f.store }) as never,
        api: () => f.runtime.api,
        terraform: async () =>
          ({
            bindGcpCaptureAccess: async () => {},
            openGcpCleanupExecution: async () => {
              throw new Error('Unexpected cleanup');
            },
            resumeGcpCleanupExecution: async () => {
              throw new Error('Unexpected cleanup');
            },
          }) as never,
        sources: async () => f.sources,
        runtime: async () => f.runtime as never,
      });
      let failure: unknown;
      try {
        await workflow({ ...request, phase: 'apply', approvedPlanHash: review.review.planHash });
      } catch (error) {
        failure = error;
      }
      if (failureMode === 'persistence') {
        expect(failure).toBeInstanceOf(AggregateError);
        expect((failure as AggregateError).errors).toEqual([original, secondary]);
      } else {
        const captured = failure as Error & { failureEvidence: Parameters<typeof f.store.readImmutableBytes>[0] };
        const evidence = JSON.parse((await f.store.readImmutableBytes(captured.failureEvidence)).toString());
        expect(evidence.cause.errors).toHaveLength(2);
        expect(evidence.cause.errors.map((value: { message: string }) => value.message)).toEqual([
          original.message,
          secondary.message,
        ]);
      }
      expect(f.seen.apply).toBe(0);
      await expect(f.store.read('immutable-gcp-initial-authorization.json')).rejects.toThrow();
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
}
