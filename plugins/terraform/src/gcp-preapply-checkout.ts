import { join } from 'node:path';
import { checkoutGcpBootstrap, storeGcpBootstrap } from '../../gcloud/src/ce/bootstrap-checkout';
import type { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { acquireProcessLock } from '../../platform/src/ce/process-lock';
import {
  assertOriginalGcpPreapplyBootstrapContext,
  type OriginalGcpPreapplyBootstrapEvidence,
  readOriginalGcpPreapplyBootstrapJwt,
} from './gcp-preapply-bootstrap';

import type { InstalledCaptureContext } from './installed-capture-context';
import { linuxMonotonicMs } from './linux-clock';

type Store = Pick<CeDeploymentStore, 'owner' | 'directory' | 'verify' | 'read' | 'write'>;

/** Trusted server-only checkout. Consume through shared private storage before
 * returning user-data; a claimed/uncertain attempt cannot replay after restart.
 * Original insertion and guest/network acceptance remain separate gates.
 */
export async function checkoutOriginalGcpPreapplyBootstrap(
  evidence: OriginalGcpPreapplyBootstrapEvidence,
  store: Store,
  context: InstalledCaptureContext,
): Promise<string> {
  await assertOriginalGcpPreapplyBootstrapContext(evidence, context);
  const budget = Object.freeze({ ...context.budget });
  const assertBudget = () => {
    const now = linuxMonotonicMs();
    if (
      context.budget.start !== budget.start ||
      context.budget.deadline !== budget.deadline ||
      budget.deadline - budget.start !== 7200000 ||
      now < budget.start ||
      now >= budget.deadline
    )
      throw new Error('Original preapply bootstrap operation budget exhausted');
  };
  assertBudget();
  const jwt = await readOriginalGcpPreapplyBootstrapJwt(evidence);
  const bootstrap = evidence.bootstrap;
  const expected = Object.freeze({ ...bootstrap.owner });
  const directory = store.directory;
  // The issuer expiry remains original evidence. Checkout eligibility uses
  // only the remaining original operation lease, never a fresh two-hour period.
  const checkoutObservedMonotonicMs = linuxMonotonicMs();
  const checkoutObservedEpochMs = Date.now();
  const checkoutExpiresAt = new Date(
    Math.min(Date.parse(bootstrap.expiresAt), checkoutObservedEpochMs + budget.deadline - checkoutObservedMonotonicMs),
  ).toISOString();
  const verify = async () => {
    assertBudget();
    await assertOriginalGcpPreapplyBootstrapContext(evidence, context);
    await context.assertWithinDeadline();
    await store.verify();
    if (
      store.directory !== directory ||
      (['provider', 'engine', 'account', 'region', 'deploymentId'] as const).some(
        (key) => store.owner[key] !== expected[key],
      )
    )
      throw new Error('Original bootstrap storage scope differs');
    assertBudget();
  };
  await verify();
  const release = await acquireProcessLock(join(directory, '.gcp-original-bootstrap-lock'));
  try {
    await verify();
    const name = `gcp-preapply-bootstrap-${bootstrap.nodeName}.json`;
    let prior: unknown;
    try {
      prior = await store.read(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (prior !== undefined) throw new Error('Original preapply bootstrap already claimed; reconcile without replay');
    const record = {
      schemaVersion: 4,
      kind: 'original-gcp-preapply-bootstrap-checkout',
      owner: expected,
      siteName: bootstrap.siteName,
      nodeName: bootstrap.nodeName,
      tokenName: bootstrap.tokenName,
      expiresAt: bootstrap.expiresAt,
      checkoutExpiresAt,
      checkoutObservedMonotonicMs,
      checkoutObservedEpochMs,
      originalStartMs: budget.start,
      originalDeadlineMs: budget.deadline,
      planSha256: evidence.planSha256,
      readerRequestSha256: evidence.readerRequestSha256,
      siteReaderEvidenceSha256: evidence.siteReaderEvidenceSha256,
      tokenReaderEvidenceSha256: evidence.tokenReaderEvidenceSha256,
      siteCreationSha256: evidence.siteCreationSha256,
      tokenCreationSha256: evidence.tokenCreationSha256,
      jwtSha256: bootstrap.jwtSha256,
    };
    // A partial issuance or uncertain flush remains claimed, never a fresh retry.
    await store.write(name, { ...record, state: 'claiming' });
    await verify();
    const scoped = {
      read: (name: string) => store.read(name),
      write: async (name: string, value: unknown) => {
        await verify();
        await store.write(name, value);
        await verify();
      },
      exclusive: async <T>(fn: () => Promise<T>) => {
        await verify();
        return fn();
      },
    };
    const owner = {
      project: expected.account,
      deploymentName: bootstrap.deploymentName,
      siteName: bootstrap.siteName,
      nodeName: bootstrap.nodeName,
      engine: expected.engine,
    };
    await storeGcpBootstrap(scoped, owner, { ...owner, jwt, expiresAt: checkoutExpiresAt });
    // Recheck original sources after persistence, before single-use consumption.
    if ((await readOriginalGcpPreapplyBootstrapJwt(evidence)) !== jwt)
      throw new Error('Original bootstrap material changed');
    const material = await checkoutGcpBootstrap(scoped, owner);
    await store.write(name, { ...record, state: 'consumed' });
    await verify();
    return material;
  } finally {
    await release();
  }
}
