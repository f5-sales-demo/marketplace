/** Synthetic cloud effects and real independently bundled runner/session authority. */
import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openInitialGcpAppliedCleanupRuntime } from '../../src/ce/initial-qualification-applied-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../src/ce/initial-qualification-cleanup';
import { initialCleanupSourceFixture } from './initial-qualification-source-fixtures';

const root = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '');
test('GCloud initial cleanup uses a separately bundled Terraform owning session for saved-plan apply', async () => {
  const f = await initialCleanupSourceFixture(true);
  const scratch = await mkdtemp(join(process.env.TMPDIR ?? '/tmp', 'compiled-cleanup-owner-'));
  let opened: Awaited<ReturnType<typeof openInitialGcpAppliedCleanupRuntime>> | undefined;
  try {
    const entry = join(scratch, 'receiver.ts'),
      output = join(scratch, 'receiver.js');
    await writeFile(
      entry,
      [
        'import {createCeTerraformService} from ' +
          JSON.stringify(join(root, 'plugins/terraform/src/service.ts')) +
          ';',
        'import {readOriginalTerraformPlanSource} from ' +
          JSON.stringify(join(root, 'plugins/terraform/src/runner.ts')) +
          ';',
        'export function createExecution(platform,owner,deployment,execute) {',
        'let opens=0,accepted=0;',
        'const directory=platform.directory;',
        'const expectation={directory:directory+"/"+owner.deploymentId,engine:"terraform",deploymentId:owner.deploymentId,scope:deployment.scope,terraformVersion:deployment.terraformVersion,backendIdentity:deployment.backendIdentity};',
        'const guarded=async invocation=>{if(invocation.args[0]==="apply"){await readOriginalTerraformPlanSource(invocation.originalPlanSource,expectation);accepted++;}return execute(invocation);};',
        'return Object.freeze({executionAuthorized:false,execute:guarded,openSession:async recovery=>{opens++;const service=createCeTerraformService(async()=>platform,{execute:guarded,assertApplyReady:async()=>{await(await platform.storage(owner)).verify();},planSource:"gcp-resource-plan-v1",...(recovery?{captureCleanup:recovery}:{})});return service.open(owner,deployment,true);},counts:()=>({opens,accepted}),close:async()=>{}});',
        '}',
      ].join('\n'),
      { mode: 0o400 },
    );
    const built = await Bun.build({
      entrypoints: [entry],
      outdir: scratch,
      naming: '[name].js',
      target: 'bun',
      external: ['@f5-sales-demo/xcsh', '@f5-sales-demo/xcsh/*'],
    });
    if (!built.success) throw new AggregateError(built.logs, 'Private compiled receiver build failed');
    const { createExecution } = await import(pathToFileURL(output).href);
    const directory = f.args.inspection.directory;
    const manifest = JSON.parse(await readFile(join(directory, 'deployment.json'), 'utf8'));
    const { configurationSha256, providerLockSha256, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: await readFile(join(directory, 'main.tf.json'), 'utf8'),
      providerLock: await readFile(join(directory, '.terraform.lock.hcl'), 'utf8'),
    };
    const owner = f.store.owner,
      originalExecute = f.args.execute;
    const platform = { ...f.args.platform, directory: f.store.directory };
    const execution = createExecution(platform, owner, deployment, originalExecute);
    opened = await openInitialGcpAppliedCleanupRuntime({ ...f.args, platform, execution });
    const review = await planInitialGcpQualificationCleanup(opened.runtime, f.i, opened.origin, f.policy);
    const result = await applyInitialGcpQualificationCleanup(
      opened.runtime,
      f.i,
      opened.origin,
      f.policy,
      review.record,
      review.review.planHash,
    );
    expect(result.state).toBe('done');
    expect(result.absentObjects).toBe(21);
    expect(execution.counts().opens).toBeGreaterThan(0);
    expect(execution.counts().accepted).toBe(1);
  } finally {
    opened?.close();
    await rm(scratch, { recursive: true, force: true });
  }
}, 60000);
