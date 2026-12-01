/** Actual local publisher regression only; no cloud or bootstrap consumption acceptance. */
import { expect, test } from 'bun:test';
import { lstat, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ownOriginalBootstrapPublisherDirectory,
  publishSignedBootstrapGrant,
} from '../src/bootstrap-grant-publication';
import { readOriginalExecutionPrefix } from '../src/original-output-stream';
import { signalFreeTerraformExecutor } from '../src/signal-free-executor';
import { withApplyInventory } from './fixtures/original-apply-inventory.fixture';

for (const replaced of [false, true])
  test(`bootstrap publisher output checks preserve original identities without repeating signer guards: replaced=${replaced}`, async () => {
    await withApplyInventory(
      async ({ before }) => {
        const context = before.original;
        const plan = await context.readOriginalPlanSource?.();
        if (!plan) throw new Error('Original owning plan required');
        const directory = join(context.executionDirectory, '.xcsh-original-bootstrap', plan.receipt.planSha256);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const metadata = await lstat(directory, { bigint: true });
        const original = await ownOriginalBootstrapPublisherDirectory(context, {
          directory,
          identity: { dev: metadata.dev, ino: metadata.ino, uid: metadata.uid, mode: metadata.mode },
        });
        const nonce = 'd'.repeat(32);
        await writeFile(join(directory, `claim-${nonce}.json`), JSON.stringify({ nonce }), {
          mode: 0o400,
          flag: 'wx',
        });
        let fullGuardChecks = 0,
          prefixChecks = 0,
          requestRefused = false;
        const guard = async () => {
          fullGuardChecks++;
          await context.assertInputs();
          await context.assertWithinDeadline();
        };
        const request = join(directory, `publisher-${nonce}-request.json`);
        let callbackFailure: unknown;
        const publication = publishSignedBootstrapGrant(
          context,
          original,
          nonce,
          Buffer.from('source-only signed envelope'),
          guard,
          {
            executorFactory(policy) {
              expect(typeof policy.assertOutputIdentity).toBe('function');
              expect(policy.startupTimeoutMs).toBe(15000);
              expect(policy.timeoutMs).toBe(60000);
              expect(policy.originalStartMs).toBe(context.budget.start);
              expect(policy.originalDeadlineMs).toBe(context.budget.deadline);
              return signalFreeTerraformExecutor({
                ...policy,
                beforeRelease: async (admission) => {
                  try {
                    const prior = fullGuardChecks;
                    for (let index = 0; index < 3; index++) {
                      const prefix = await readOriginalExecutionPrefix(admission.output);
                      expect(prefix.identity).toEqual(admission.identity);
                      prefixChecks++;
                    }
                    expect(fullGuardChecks).toBe(prior);
                    if (replaced) {
                      const raw = await readFile(request);
                      await rename(request, `${request}.original`);
                      await writeFile(request, raw, { mode: 0o400, flag: 'wx' });
                      await expect(readOriginalExecutionPrefix(admission.output)).rejects.toThrow();
                      requestRefused = true;
                      throw new Error('Deliberately refuse replaced original request');
                    }
                    await policy.beforeRelease?.(admission);
                  } catch (error) {
                    callbackFailure = error;
                    throw error;
                  }
                },
              });
            },
          },
        );
        if (replaced) await expect(publication).rejects.toThrow();
        else {
          expect((await publication).name).toBe(`grant-${nonce}.json`);
          if (callbackFailure) throw callbackFailure;
        }
        expect(prefixChecks).toBe(3);
        expect(requestRefused).toBe(replaced);
        expect(fullGuardChecks).toBeGreaterThan(3);
        for (const name of await readdir(join(directory, 'executor-diagnostics'))) {
          const capture = JSON.parse(
            await readFile(join(directory, 'executor-diagnostics', name, 'completion.private.json'), 'utf8'),
          );
          expect(capture.originalGroupClosed).toBe(true);
          expect(capture.signalsSent).toBe(false);
          expect(capture.submitted).toBe(!replaced);
          expect(capture.actualExitCode).toBe(replaced ? 73 : 0);
        }
      },
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      true,
    );
  }, 120000);
