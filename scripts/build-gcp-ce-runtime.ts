import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join } from 'node:path';
import { gcpOperationalSourceIdentity } from './gcp-operational-source-identity';

const root = join(import.meta.dir, '..');
const terraformScriptSha256 = async (name: string) =>
  createHash('sha256')
    .update(await readFile(join(root, 'plugins/terraform/scripts', name)))
    .digest('hex');
const captureScripts = [
  '__init__.py',
  'guest_pty.py',
  'gcp_guest_session.py',
  'gcp_host_trust.py',
  'guest_control.py',
  'guest_worker.py',
  'guest_final_budget.py',
  'guest_entrypoint.py',
  'gcp_provider_process.py',
  'gcp_provider_reader.py',
  'xcsh_creation_observer.py',
  'xcsh_creation_reader.py',
  'publish_bootstrap_grant.py',
];
await writeFile(
  join(root, 'plugins/terraform/src/gcp-capture-source-pins.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'gcp-original-capture-sources',
      files: Object.fromEntries(
        await Promise.all(captureScripts.map(async (name) => [name, await terraformScriptSha256(name)])),
      ),
    },
    null,
    2,
  )}\n`,
);
await writeFile(
  join(root, 'plugins/terraform/src/gcp-observer-client-delivery-pins.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'original-gcp-observer-client-delivery-sources',
      guestHelperSha256: await terraformScriptSha256('gcp_observer_client_install.py'),
      installerSha256: await terraformScriptSha256('install_ssh_clients.py'),
    },
    null,
    2,
  )}\n`,
);
await writeFile(
  join(root, 'plugins/gcloud/src/ce/operational-source-hashes.json'),
  `${JSON.stringify(await gcpOperationalSourceIdentity(root), null, 2)}\n`,
);
// Package the pinned third-party SDK separately from first-party executable code.
// Its generated dependency lives under runtime/vendor, the normal dependency boundary.
const sdkEntry = join(root, 'plugins/terraform/src/google-auth-sdk-entry.ts');
const sdkPackage = JSON.parse(
  await readFile(join(root, 'plugins/terraform/node_modules/google-auth-library/package.json'), 'utf8'),
);
if (sdkPackage.version !== '11.3.4') throw new Error('Pinned Google auth SDK differs');
const sdk = await Bun.build({
  entrypoints: [sdkEntry],
  naming: 'index.js',
  target: 'bun',
  format: 'esm',
  minify: true,
  sourcemap: 'none',
});
if (!sdk.success || sdk.outputs.length !== 1) throw new AggregateError(sdk.logs, 'Google auth SDK packaging failed');
const sdkBytes = await sdk.outputs[0].text();
const sdkLicense = await readFile(join(root, 'plugins/terraform/node_modules/google-auth-library/LICENSE'), 'utf8');
const noticeQueue = [join(root, 'plugins/terraform/node_modules/google-auth-library')];
const noticeSeen = new Set<string>();
const notices: string[] = [];
while (noticeQueue.length) {
  const directory = noticeQueue.shift();
  if (!directory) throw new Error('Google SDK notice queue changed');
  const metadata = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
  const identity = `${metadata.name}@${metadata.version}`;
  if (noticeSeen.has(identity)) continue;
  noticeSeen.add(identity);
  const files = (await readdir(directory)).filter((name) => /^(?:licen[cs]e|notice)(?:\.|$)/i.test(name));
  for (const name of files) notices.push(`${identity} — ${name}\n${await readFile(join(directory, name), 'utf8')}`);
  const resolve = createRequire(join(directory, 'package.json'));
  for (const name of Object.keys(metadata.dependencies ?? {})) {
    const resolved = resolve.resolve(name);
    if (!isAbsolute(resolved)) {
      notices.push(`${identity} uses ${name}, provided by the Bun runtime; no dependency source is bundled.`);
      continue;
    }
    let dependency = dirname(resolved);
    for (;;) {
      let found: { name?: string } | undefined;
      try {
        found = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8'));
      } catch {}
      if (found?.name) break;
      const parent = dirname(dependency);
      if (parent === dependency)
        throw new Error(`Google SDK dependency license root unavailable: ${name} (${resolve.resolve(name)})`);
      dependency = parent;
    }
    noticeQueue.push(dependency);
  }
}
const sdkNotices = notices
  .join('\n\n')
  .replace(/\r\n/g, '\n')
  .split('\n')
  .map((line) => line.trimEnd())
  .join('\n');
const sdkRelative = './google-auth-sdk-loader.js';
const sdkHash = createHash('sha256').update(sdkBytes).digest('hex');
for (const plugin of ['gcloud', 'platform', 'terraform']) {
  const output = join(root, 'plugins', plugin, 'runtime');
  // This directory contains generated artifacts only. Remove prior hashed chunks
  // so a later source build cannot publish a mixture of executable generations.
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const result = await Bun.build({
    entrypoints: [
      join(root, 'plugins', plugin, 'src', 'index.ts'),
      ...(plugin === 'terraform' ? [join(root, 'plugins', plugin, 'src', 'installed-capture-factory.ts')] : []),
    ],
    outdir: output,
    naming: '[name].[ext]',
    splitting: plugin === 'terraform',
    target: 'bun',
    external: ['@f5-sales-demo/xcsh', '@f5-sales-demo/xcsh/*'],
    plugins: [
      {
        name: 'packaged-google-auth-sdk',
        setup(build) {
          build.onResolve({ filter: /^google-auth-library$/ }, () => ({ path: sdkRelative, external: true }));
        },
      },
    ],
    minify: false,
    sourcemap: 'none',
  });
  if (!result.success) throw new AggregateError(result.logs, `${plugin} CE runtime build failed`);
  for (const artifact of result.outputs) {
    // Bun's emitted lazy-module helper contains an assignment expression.
    // Spell the same state transition as statements for the repository lint contract.
    const raw = await readFile(artifact.path, 'utf8');
    const compatible = raw.replace(
      'res = fn(fn = 0);',
      'const initialize = fn;\n      fn = 0;\n      res = initialize();',
    );
    await writeFile(artifact.path, compatible);
  }
  if (
    (await Promise.all(result.outputs.map((artifact) => readFile(artifact.path, 'utf8')))).some((text) =>
      text.includes(sdkRelative),
    )
  ) {
    const sdkOutput = join(output, 'vendor/google-auth-sdk');
    await mkdir(sdkOutput, { recursive: true });
    await writeFile(
      join(sdkOutput, 'bundle.json'),
      `${JSON.stringify({ version: sdkPackage.version, source: sdkBytes }, null, 2)}\n`,
    );
    await writeFile(
      join(output, 'google-auth-sdk-loader.js'),
      `import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const packed = JSON.parse(await readFile(new URL('./vendor/google-auth-sdk/bundle.json', import.meta.url), 'utf8'));
if (packed.version !== '11.3.4' || typeof packed.source !== 'string' ||
    createHash('sha256').update(packed.source).digest('hex') !== '${sdkHash}')
  throw new Error('Original packaged Google auth SDK differs');
const sdk = await import('data:text/javascript;base64,' + Buffer.from(packed.source).toString('base64'));
export const UserRefreshClient = sdk.UserRefreshClient;
`,
    );
    await writeFile(join(sdkOutput, 'LICENSE'), sdkLicense);
    await writeFile(join(sdkOutput, 'THIRD-PARTY-NOTICES.txt'), sdkNotices);
    await writeFile(
      join(sdkOutput, 'package.json'),
      `${JSON.stringify(
        {
          name: '@xcsh/google-auth-sdk',
          version: sdkPackage.version,
          description: 'Generated Google auth-library UserRefreshClient bundle',
          type: 'module',
          exports: './bundle.json',
          license: sdkPackage.license,
        },
        null,
        2,
      )}\n`,
    );
  }
  const formatter = Bun.spawn(['biome', 'check', '--write', '--unsafe', output], { stdout: 'pipe', stderr: 'pipe' });
  const formatted = await new Response(formatter.stdout).text();
  const errors = await new Response(formatter.stderr).text();
  if ((await formatter.exited) !== 0) throw new Error(`Runtime lint failed: ${formatted}${errors}`);
  console.log(`${plugin}: bundled ${result.outputs.length} runtime artifact`);
}
