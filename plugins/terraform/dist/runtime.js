// biome-ignore-all lint: Generated Bun bundle; lint the source modules instead.
// @bun
// plugins/platform/src/ce/process-lock.ts
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

var execute = promisify(execFile);
var tokenPattern = /^[a-f0-9-]{36}$/;
var bootPattern = /^[a-f0-9-]{36}$/;
async function bootId() {
  const value =
    process.platform === 'linux'
      ? (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim()
      : process.platform === 'darwin'
        ? (await execute('/usr/sbin/sysctl', ['-n', 'kern.bootsessionuuid'])).stdout.trim().toLowerCase()
        : '';
  if (!bootPattern.test(value)) throw new Error('Process boot identity is unavailable');
  return value;
}
async function processStartTicks(pid) {
  if (process.platform === 'darwin') {
    let value;
    try {
      value = (
        await execute('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
          env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
        })
      ).stdout.trim();
    } catch (error) {
      if (error.code !== 1) throw error;
      try {
        process.kill(pid, 0);
      } catch (probe) {
        if (probe.code === 'ESRCH') return;
        throw probe;
      }
      throw new Error('Process identity is unavailable');
    }
    const match = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) +([0-9]{1,2}) ([0-9]{2}):([0-9]{2}):([0-9]{2}) ([0-9]{4})$/.exec(
      value,
    );
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (!match || !months.includes(match[1])) throw new Error('Malformed process identity');
    const timestamp = Date.UTC(
      Number(match[6]),
      months.indexOf(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
    );
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw new Error('Malformed process identity');
    return String(timestamp / 1000);
  }
  if (process.platform !== 'linux') throw new Error('Process identity platform is unsupported');
  try {
    const value = await readFile(`/proc/${pid}/stat`, 'utf8');
    const end = value.lastIndexOf(') ');
    const fields =
      end < 0
        ? []
        : value
            .slice(end + 2)
            .trim()
            .split(/\s+/);
    const start = fields[19];
    if (!/^\d+$/.test(start ?? '')) throw new Error('Malformed process identity');
    return start;
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
}
function claim(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !== 'bootId,pid,processStartTicks,schemaVersion,token'
  )
    throw new Error('Operation lock evidence cannot be reconciled');
  const row = value;
  if (
    row.schemaVersion !== 1 ||
    typeof row.token !== 'string' ||
    !tokenPattern.test(row.token) ||
    !Number.isSafeInteger(row.pid) ||
    Number(row.pid) < 1 ||
    typeof row.bootId !== 'string' ||
    !bootPattern.test(row.bootId) ||
    typeof row.processStartTicks !== 'string' ||
    !/^\d+$/.test(row.processStartTicks)
  )
    throw new Error('Operation lock evidence cannot be reconciled');
  return row;
}
async function readClaim(path) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.())
    throw new Error('Operation lock evidence cannot be reconciled');
  try {
    const claimPath = join(path, 'claim.json');
    const claimStat = await lstat(claimPath);
    if (
      !claimStat.isFile() ||
      claimStat.isSymbolicLink() ||
      claimStat.nlink !== 1 ||
      claimStat.uid !== process.getuid?.() ||
      (claimStat.mode & 63) !== 0
    )
      throw new Error('Operation lock evidence cannot be reconciled');
    return claim(JSON.parse(await readFile(claimPath, 'utf8')));
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 'ENOENT')
      throw new Error('Operation lock evidence cannot be reconciled');
    throw error;
  }
}
async function acquireProcessLock(path) {
  if (!path.startsWith('/') || !/^\.[a-z][a-z0-9-]*-lock$/.test(basename(path)))
    throw new Error('Invalid operation lock path');
  const currentBootId = await bootId();
  const currentStart = await processStartTicks(process.pid);
  if (!currentStart) throw new Error('Current process identity is unavailable');
  const mine = {
    schemaVersion: 1,
    token: randomUUID(),
    pid: process.pid,
    bootId: currentBootId,
    processStartTicks: currentStart,
  };
  const parent = dirname(path);
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = join(parent, `${basename(path)}.claim-${mine.token}`);
    await mkdir(candidate, { mode: 448 });
    await writeFile(join(candidate, 'claim.json'), JSON.stringify(mine), { mode: 384, flag: 'wx' });
    try {
      await rename(candidate, path);
      return async () => {
        const owned = await readClaim(path);
        if (owned.token !== mine.token) throw new Error('Operation lock ownership changed');
        await rm(path, { recursive: true });
      };
    } catch (error) {
      await rm(candidate, { recursive: true });
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error;
    }
    let existing;
    try {
      existing = await readClaim(path);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const liveStart = existing.bootId === currentBootId ? await processStartTicks(existing.pid) : undefined;
    if (existing.bootId === currentBootId && liveStart === existing.processStartTicks)
      throw new Error('Operation lock is held by a live process');
    const stale = join(parent, `${basename(path)}.stale-${randomUUID()}`);
    try {
      await rename(path, stale);
      await rm(stale, { recursive: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error('Operation lock could not be acquired');
}

// plugins/platform/src/ce/initial-versions.ts
function defaultSoftwareSettings() {
  return { sw: { default_sw_version: {} }, os: { default_os_version: {} } };
}

// plugins/platform/src/ce/wire-schema.ts
var keywords = new Set([
  'type',
  'enum',
  'const',
  'required',
  'minLength',
  'maxLength',
  'pattern',
  'minimum',
  'maximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'format',
  'nullable',
]);

// plugins/platform/src/ce/site-labels.ts
var discoveryLabels = new Set(['domain', 'host-os-version', 'hw-model', 'hw-serial-number', 'hw-vendor', 'hw-version']);
function writableSiteLabels(labels) {
  return Object.fromEntries(
    Object.entries(labels).filter(
      ([key]) => !key.startsWith('ves.io/') && !key.startsWith('internal.ves.io/') && !discoveryLabels.has(key),
    ),
  );
}

// plugins/platform/src/ce/runtime.ts
var CE_API_ERROR_BRAND = Symbol.for('xcsh.ce.api-error.v1');

// plugins/platform/src/ce/verified-api-release.ts
var repository = 'f5-sales-demo/api-specs-enriched';
var tag = 'v12.3.0';
var commit = '7f61de00a1048a801c4be6bea9c462803fd1e3ae';
var digest = 'sha256:91411ef102ecdb5564f7d3b188407c7d1468d6f9949ca4e5634e420ed1dca8b5';
var assetUrl = `https://github.com/${repository}/releases/download/${tag}/openapi.json`;
var CE_API_RELEASE = Object.freeze({ tag, commit, fingerprint: digest });
var verifiedSchemas = new WeakMap();

// plugins/platform/src/ce/release-contract.ts
var RELEASE_TAG = CE_API_RELEASE.tag;
var RELEASE_COMMIT = CE_API_RELEASE.commit;
var OPENAPI_SHA256 = CE_API_RELEASE.fingerprint;
var RELEASE_URL = `https://api.github.com/repos/f5-sales-demo/api-specs-enriched/releases/tags/${RELEASE_TAG}`;
var TAG_URL = `https://api.github.com/repos/f5-sales-demo/api-specs-enriched/commits/${RELEASE_TAG}`;
var REQUIRED_ASSETS = new Set([
  'api-catalog.json',
  'enrichment-coverage.json',
  'upstream-contract-changes.json',
  'concurrency_contracts.json',
  'f5xc-api-specs-v12.3.0.zip',
  'index.json',
  'minimal-export-defaults.json',
  'openapi.json',
  'smsv2-contract-manifest.json',
  'smsv2-contract.json',
  'smsv2-evidence-receipt.json',
  'smsv2_parity_manifest.json',
  'upstream-contract-removals.json',
]);

// plugins/platform/src/ce/wire-site.ts
var defaults = {
  software_settings: defaultSoftwareSettings(),
  block_all_services: {},
  no_network_policy: {},
  no_forward_proxy: {},
  f5_proxy: {},
  no_proxy_bypass: {},
  logs_streaming_disabled: {},
  no_s2s_connectivity_sli: {},
  no_s2s_connectivity_slo: {},
  disable_url_categorization: {},
  local_vrf: { default_config: {}, default_sli_config: {} },
};

// plugins/platform/src/ce/verified-contract.ts
var publishedAssets = Object.freeze({
  'smsv2-contract.json': 'sha256:050f7dd1bb25d2ff0b915278b2ddc5ada1321ec6e4996f84f753691d09aa5d08',
  'smsv2-contract-manifest.json': 'sha256:ed63843635fa819d4c6d28578405fcfed9d4040d0feecd6bedbc2d630891b3af',
  'smsv2-evidence-receipt.json': 'sha256:887e4e77b61f604ce56ad3125244d5b9c252fb7a808628ea5fc6c92d21359932',
});

// plugins/platform/src/ce/service.ts
var CE_TERRAFORM_RESOURCE_CHANNEL = 'xcsh:ce-terraform:v1:resource-mutation';

// plugins/terraform/extensions/integration.ts
function terraformInstallArgv(platform = process.platform) {
  if (platform === 'darwin') return ['brew', 'install', 'terraform'];
  if (platform === 'win32') return ['winget', 'install', '--exact', '--id', 'Hashicorp.Terraform'];
  return ['sudo', 'apt-get', 'install', '--yes', 'terraform'];
}
function terraformIntegration(pi) {
  pi.integrations.register({
    id: 'terraform',
    name: 'Terraform',
    plugin: 'terraform',
    kind: 'local',
    setup: {
      pluginDependencies: [],
      requiredEnvironment: [],
      profileFields: [],
      steps: [
        {
          kind: 'install',
          argv: terraformInstallArgv(),
          timeoutMs: 300000,
        },
      ],
      verification: [{ argv: ['terraform', 'version'], timeoutMs: 30000 }],
    },
    async probe() {
      try {
        return Bun.spawnSync(['terraform', 'version']).exitCode === 0
          ? { state: 'ready' }
          : { state: 'setup_required', reason: 'cli_missing' };
      } catch (error) {
        if (error?.code === 'ENOENT') return { state: 'setup_required', reason: 'cli_missing' };
        throw error;
      }
    },
  });
}

// plugins/terraform/src/f5-resources.ts
// plugins/terraform/src/f5-cancellation.ts
// plugins/terraform/src/f5-retirement.ts
import { createHash as createHash2, createHash as createHash3, createHash as createHash4 } from 'node:crypto';
import { join as join2, join as join3, join as join4 } from 'node:path';

// plugins/terraform/src/ce-execution-contract.ts
var CE_TERRAFORM_VERSION = '1.17.2';

// plugins/terraform/src/provider-lock.ts
import { createHash } from 'node:crypto';
import { readFile as readFile2 } from 'node:fs/promises';

var XCSH_PROVIDER_VERSION = '15.12.1';
var XCSH_PROVIDER_LOCK_SHA256 = '6d9fd709ee430d66bfa6de99dbbbafca2801eb8471201e6c282102fb3bd1a782';
async function loadXcshProviderLock() {
  const value = await readFile2(new URL('./assets/plugins/terraform/locks/xcsh-provider.hcl', import.meta.url), 'utf8');
  if (createHash('sha256').update(value).digest('hex') !== XCSH_PROVIDER_LOCK_SHA256)
    throw new Error('Published XC provider lock changed');
  return value;
}

// plugins/terraform/src/f5-retirement.ts
var hash = (value) => createHash2('sha256').update(value).digest('hex');
var sha = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
var object = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Malformed F5 stage retirement evidence');
  return value;
};
var sameOwner = (value, owner) => {
  const candidate = object(value);
  return ['deploymentId', 'engine', 'provider', 'account', 'region'].every((key) => candidate[key] === owner[key]);
};
async function optional(store, name) {
  try {
    return await store.read(name);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
async function requireF5StageActive(store) {
  if ((await optional(store, 'terraform-f5-stage-retirement.json')) !== undefined)
    throw Error('F5 stage retirement has started; resource execution is prohibited');
}
async function f5StageDeployment(owner) {
  return {
    schemaVersion: 1,
    deploymentId: owner.deploymentId,
    stage: 'f5-resources',
    engine: 'terraform',
    scope: { cloud: owner.provider, account: owner.account, region: owner.region },
    terraformVersion: CE_TERRAFORM_VERSION,
    configuration: JSON.stringify({
      terraform: {
        required_version: `= ${CE_TERRAFORM_VERSION}`,
        required_providers: { xcsh: { source: 'f5-sales-demo/xcsh', version: `= ${XCSH_PROVIDER_VERSION}` } },
      },
      provider: { xcsh: {} },
    }),
    providerLock: await loadXcshProviderLock(),
    backendIdentity: `local:${owner.deploymentId}:stage:f5-resources`,
  };
}
async function retireF5TerraformStage(platform, terraform, owner, sourcePlanSha256, evidenceSha256, env, signal) {
  owner = structuredClone(owner);
  env = { ...env };
  signal?.throwIfAborted();
  if (owner.engine !== 'terraform' || !sha(sourcePlanSha256) || !sha(evidenceSha256))
    throw Error('F5 stage retirement binding is unresolved');
  const store = await platform.storage(owner);
  const release = await acquireProcessLock(join2(store.directory, '.f5-resource-lock'));
  try {
    const deployment = await f5StageDeployment(owner);
    const validate = async () => {
      signal?.throwIfAborted();
      await store.verify();
      const auth = object(await store.read('terraform-authorization.json'));
      if (
        auth.schemaVersion !== 1 ||
        auth.engine !== 'terraform' ||
        auth.mutations !== true ||
        auth.f5StateOwner !== 'terraform' ||
        auth.planSha256 !== sourcePlanSha256
      )
        throw Error('F5 stage retirement authorization differs');
      if ((await optional(store, 'terraform-f5-cancellation-pending.json')) !== undefined)
        throw Error('F5 cancellation must finish before retirement');
      const book = object(await store.read('terraform-f5-resources.json'));
      if (
        book.schemaVersion !== 1 ||
        !sameOwner(book.owner, owner) ||
        Object.keys(object(book.resources)).length ||
        book.pending !== undefined ||
        book.configurationSha256 !== hash(deployment.configuration)
      )
        throw Error('F5 stage retirement requires exact empty bookkeeping');
    };
    await validate();
    let checkpoint = await optional(store, 'terraform-f5-stage-retirement.json');
    const validateReceipt = (receipt) => {
      if (
        receipt.schemaVersion !== 1 ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== owner.deploymentId ||
        receipt.backendIdentity !== deployment.backendIdentity ||
        receipt.configurationSha256 !== hash(deployment.configuration) ||
        receipt.providerLockSha256 !== hash(deployment.providerLock) ||
        !receipt.noChanges ||
        !Array.isArray(receipt.changes) ||
        receipt.changes.length ||
        !sha(receipt.planSha256) ||
        receipt.operation ||
        receipt.actionInvocations ||
        receipt.imports ||
        receipt.relinquishments
      )
        throw Error('F5 stage final plan is not an exact ordinary no-change plan');
    };
    const validateCheckpoint = (value) => {
      const bound = object(value),
        receipt = object(bound.receipt);
      if (
        bound.schemaVersion !== 1 ||
        !['retiring', 'retired'].includes(String(bound.status)) ||
        !sameOwner(bound.owner, owner) ||
        bound.sourcePlanSha256 !== sourcePlanSha256 ||
        bound.evidenceSha256 !== evidenceSha256 ||
        bound.deploymentSha256 !== hash(JSON.stringify(deployment)) ||
        bound.receiptSha256 !== hash(JSON.stringify(receipt))
      )
        throw Error('F5 stage retirement checkpoint differs');
      validateReceipt(receipt);
      return { bound, receipt };
    };
    if (checkpoint !== undefined) validateCheckpoint(checkpoint);
    const session = await terraform.open(owner, deployment, 'current');
    if (!session.retireArtifacts || !session.readConfigurationSha256)
      throw Error('Owning F5 stage retirement capability unavailable');
    if (checkpoint === undefined) {
      if ((await session.readConfigurationSha256()) !== hash(deployment.configuration))
        throw Error('F5 stage configuration differs from empty bookkeeping');
      const receipt = await session.plan(env, signal);
      validateReceipt(receipt);
      await validate();
      checkpoint = {
        schemaVersion: 1,
        status: 'retiring',
        owner,
        sourcePlanSha256,
        evidenceSha256,
        deploymentSha256: hash(JSON.stringify(deployment)),
        receipt,
        receiptSha256: hash(JSON.stringify(receipt)),
      };
      await store.write('terraform-f5-stage-retirement.json', checkpoint);
    }
    const { bound, receipt } = validateCheckpoint(checkpoint);
    await validate();
    const result = await session.retireArtifacts(receipt, evidenceSha256, env, signal);
    if (
      result.status !== 'runner-artifacts-retired' ||
      result.evidenceSha256 !== evidenceSha256 ||
      result.finalPlanSha256 !== receipt.planSha256
    )
      throw Error('F5 stage retirement result differs');
    await store.write('terraform-f5-stage-retirement.json', { ...bound, status: 'retired', result });
    return result;
  } finally {
    await release();
  }
}

// plugins/terraform/src/literal.ts
var terraformLiteral = (value) => value.replaceAll('${', () => '$${').replaceAll('%{', () => '%%{');

// plugins/terraform/src/resource-renderer.ts
function object2(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Provider resource schema is malformed');
  return value;
}
function literal(value) {
  if (typeof value === 'string') return terraformLiteral(value);
  if (Array.isArray(value)) return value.map(literal);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, literal(item)]));
  return value;
}
function renderObservedProviderResource(observed, request, resourceSchema, resourceType) {
  if (resourceType !== 'xcsh_securemesh_site_v2') return renderProviderResource(observed, resourceSchema, resourceType);
  const spec = structuredClone(object2(observed.spec)),
    desired = object2(request.spec);
  for (const key of ['site_state', 'site_errors', 'operating_system_version', 'volterra_software_version'])
    delete spec[key];
  const omitDefault = (key, value) => {
    if (!Object.hasOwn(desired, key) && JSON.stringify(spec[key]) === JSON.stringify(value)) delete spec[key];
  };
  omitDefault('segment_vrf', []);
  omitDefault('tunnel_dead_timeout', 0);
  omitDefault('tunnel_type', 'SITE_TO_SITE_TUNNEL_IPSEC_OR_SSL');
  omitDefault('software_settings', {
    os: { default_os_version: {} },
    sw: { default_sw_version: {} },
    waf_signatures: null,
  });
  for (const provider of ['aws', 'azure']) {
    if (!spec[provider] || !desired[provider]) continue;
    const actualNodes = object2(object2(spec[provider]).not_managed),
      desiredNodes = object2(object2(desired[provider]).not_managed);
    if (
      !Object.hasOwn(desiredNodes, 'node_list') &&
      Array.isArray(actualNodes.node_list) &&
      !actualNodes.node_list.length
    )
      delete actualNodes.node_list;
  }
  const aws = spec.aws ? object2(object2(spec.aws).not_managed) : undefined;
  const wantedAws = desired.aws ? object2(object2(desired.aws).not_managed) : undefined;
  const omitUnrequested = (actual, configured, key, value) => {
    if (!Object.hasOwn(configured, key) && JSON.stringify(actual[key]) === JSON.stringify(value)) delete actual[key];
  };
  if (Array.isArray(aws?.node_list) && Array.isArray(wantedAws?.node_list)) {
    const wantedNodes = wantedAws.node_list.map(object2);
    for (const row of aws.node_list) {
      const node = object2(row);
      const matches = wantedNodes.filter((wanted) => wanted.hostname === node.hostname);
      if (matches.length !== 1) continue;
      const wanted = matches[0];
      omitUnrequested(node, wanted, 'public_ip', '');
      if (!Array.isArray(node.interface_list) || !Array.isArray(wanted.interface_list)) continue;
      const wantedInterfaces = wanted.interface_list.map(object2);
      for (const row of node.interface_list) {
        const iface = object2(row);
        if (!iface.ethernet_interface) continue;
        const ethernet = object2(iface.ethernet_interface);
        const matches = wantedInterfaces.filter((wanted) => {
          if (!wanted.ethernet_interface) return false;
          const configured = object2(wanted.ethernet_interface);
          return configured.mac === ethernet.mac && configured.device === ethernet.device;
        });
        if (matches.length !== 1) continue;
        omitUnrequested(iface, matches[0], 'labels', {});
        omitUnrequested(iface, matches[0], 'priority', 0);
      }
    }
  }
  const stripInterfaceFlags = (values, schema, path) => {
    const attributes = schema.attributes === undefined ? {} : object2(schema.attributes);
    const blocks = schema.block_types === undefined ? {} : object2(schema.block_types);
    for (const [key, value] of Object.entries(values)) {
      const attribute = attributes[key] === undefined ? undefined : object2(attributes[key]);
      if (
        path.length === 4 &&
        ['aws', 'azure'].includes(path[0]) &&
        path.slice(1).join('/') === 'not_managed/node_list/interface_list' &&
        ['is_primary', 'is_management'].includes(key) &&
        attribute?.computed === true &&
        attribute.optional !== true &&
        attribute.required !== true
      ) {
        delete values[key];
        continue;
      }
      if (value === null || value === undefined) continue;
      const child =
        attribute?.nested_type !== undefined
          ? object2(attribute.nested_type)
          : blocks[key] !== undefined
            ? object2(object2(blocks[key]).block)
            : undefined;
      if (!child) continue;
      const next = [...path, key];
      if (Array.isArray(value)) for (const row of value) stripInterfaceFlags(object2(row), child, next);
      else stripInterfaceFlags(object2(value), child, next);
    }
  };
  stripInterfaceFlags(spec, object2(object2(resourceSchema).block), []);
  return renderProviderResource({ metadata: observed.metadata, spec }, resourceSchema, resourceType);
}
function renderProviderResource(request, resourceSchema, resourceType) {
  const metadata = object2(request.metadata),
    spec = object2(request.spec);
  const convert = (values, schema, path = []) => {
    const attributes = schema.attributes === undefined ? {} : object2(schema.attributes);
    const blocks = schema.block_types === undefined ? {} : object2(schema.block_types);
    const result = {};
    for (const [wireKey, value] of Object.entries(values)) {
      const localServicesAlias =
        resourceType === 'xcsh_securemesh_site_v2' &&
        path.length === 1 &&
        path[0] === 'blocked_services' &&
        wireKey === 'blocked_sevice';
      if (localServicesAlias && Object.hasOwn(values, 'blocked_service'))
        throw new Error('Ambiguous provider local-service fields');
      const key =
        localServicesAlias && !attributes[wireKey] && !blocks[wireKey] && blocks.blocked_service
          ? 'blocked_service'
          : wireKey;
      if (value === undefined) throw new Error(`Unresolved provider input: ${key}`);
      if (value === null) {
        if (blocks[key]) {
          if (Number(object2(blocks[key]).min_items ?? 0) > 0)
            throw new Error(`Required provider input is null: ${key}`);
          continue;
        }
        if (!attributes[key] || object2(attributes[key]).required === true)
          throw new Error(`Required provider input is null: ${key}`);
        const attribute = object2(attributes[key]);
        if (attribute.computed === true && attribute.optional !== true)
          throw new Error(`Read-only provider input: ${key}`);
        result[key] = null;
        continue;
      }
      if (attributes[key]) {
        const attribute = object2(attributes[key]);
        if (attribute.computed === true && attribute.optional !== true && attribute.required !== true)
          throw new Error(`Read-only provider input: ${key}`);
        const nested = attribute.nested_type === undefined ? undefined : object2(attribute.nested_type);
        if (!nested) result[key] = literal(value);
        else if (nested.nesting_mode === 'single') result[key] = convert(object2(value), nested, [...path, key]);
        else if (nested.nesting_mode === 'list' || nested.nesting_mode === 'set') {
          if (!Array.isArray(value)) throw new Error(`Provider input must be a collection: ${key}`);
          result[key] = value.map((row) => convert(object2(row), nested, [...path, key]));
        } else if (nested.nesting_mode === 'map')
          result[key] = Object.fromEntries(
            Object.entries(object2(value)).map(([name, row]) => [name, convert(object2(row), nested, [...path, key])]),
          );
        else throw new Error(`Unsupported provider nesting: ${key}`);
      } else if (blocks[key]) {
        const block = object2(blocks[key]);
        const child = object2(block.block);
        if (block.nesting_mode === 'single') result[key] = [convert(object2(value), child, [...path, key])];
        else if (block.nesting_mode === 'list' || block.nesting_mode === 'set') {
          if (!Array.isArray(value)) throw new Error(`Provider block must be a collection: ${key}`);
          result[key] = value.map((row) => convert(object2(row), child, [...path, key]));
        } else throw new Error(`Unsupported provider block nesting: ${key}`);
      } else if (key === 'description' && value === '') {
      } else throw new Error(`Published provider does not expose request field: ${key}`);
    }
    return result;
  };
  const siteDiscovery = ['xcsh_securemesh_site_v2', 'xcsh_voltstack_site', 'xcsh_aws_tgw_site'].includes(
    resourceType ?? '',
  );
  const labels =
    metadata.labels === undefined
      ? undefined
      : siteDiscovery
        ? writableSiteLabels(object2(metadata.labels))
        : Object.fromEntries(
            Object.entries(object2(metadata.labels)).filter(
              ([key]) => !key.startsWith('ves.io/') && !key.startsWith('internal.ves.io/'),
            ),
          );
  return convert(
    {
      name: metadata.name,
      namespace: metadata.namespace,
      ...(labels ? { labels } : {}),
      ...spec,
    },
    object2(object2(resourceSchema).block),
  );
}

// plugins/terraform/src/f5-cancellation.ts
var object3 = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Malformed F5 cancellation evidence');
  return value;
};
var hash2 = (v) =>
  createHash3('sha256')
    .update(typeof v === 'string' ? v : JSON.stringify(v))
    .digest('hex');
var canonical = (v) =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
          .join(',')}}`
      : JSON.stringify(v);
var types = {
  securemesh_site_v2s: 'xcsh_securemesh_site_v2',
  bgps: 'xcsh_bgp',
  bgp_routing_policys: 'xcsh_bgp_routing_policy',
  external_connectors: 'xcsh_external_connector',
  http_loadbalancers: 'xcsh_http_loadbalancer',
  origin_pools: 'xcsh_origin_pool',
};
async function cancelUnsubmittedF5Resource(platform, terraform, owner, contextName, signal, tenantOrigin) {
  if (owner.engine !== 'terraform' || !platform.providerEnvironment)
    throw Error('F5 cancellation requires Terraform ownership and scoped credentials');
  const storage = await platform.storage(owner);
  const release = await acquireProcessLock(join3(storage.directory, '.f5-resource-lock'));
  try {
    await requireF5StageActive(storage);
    signal?.throwIfAborted();
    await storage.verify();
    let raw;
    try {
      raw = await storage.read('terraform-f5-resources.json');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    const book = object3(raw),
      resources = object3(book.resources);
    if (book.schemaVersion !== 1 || canonical(book.owner) !== canonical(owner))
      throw Error('F5 cancellation state owner differs');
    const optional = async (name) => {
      try {
        return await storage.read(name);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    };
    const markerName = 'terraform-f5-cancellation-pending.json',
      existingMarker = await optional(markerName);
    if (book.pending === undefined) {
      if (existingMarker !== undefined) {
        const marker = object3(existingMarker);
        if (
          marker.schemaVersion !== 1 ||
          canonical(marker.owner) !== canonical(owner) ||
          typeof marker.sourceBookSha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(marker.sourceBookSha256) ||
          marker.priorConfigurationSha256 !== book.configurationSha256 ||
          marker.priorResourcesSha256 !== hash2(canonical(resources))
        )
          throw Error('F5 cancellation completion bookkeeping differs');
        const completed = object3(await storage.read(`terraform-f5-cancellation-${marker.sourceBookSha256}.json`));
        if (
          canonical(completed.owner) !== canonical(owner) ||
          completed.sourceBookSha256 !== marker.sourceBookSha256 ||
          completed.requestSha256 !== marker.requestSha256 ||
          completed.evidenceSha256 !== marker.evidenceSha256 ||
          completed.priorConfigurationSha256 !== marker.priorConfigurationSha256
        )
          throw Error('F5 cancellation completion receipt differs');
        await storage.remove(markerName);
      }
      return {};
    }
    const pending = object3(book.pending),
      auth = object3(await storage.read('terraform-authorization.json'));
    if (
      auth.engine !== 'terraform' ||
      auth.mutations !== true ||
      typeof auth.planSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(auth.planSha256) ||
      pending.planSha256 !== auth.planSha256 ||
      pending.submitted !== false ||
      !['POST', 'PUT'].includes(String(pending.method))
    )
      throw Error('F5 cancellation requires the original unsubmitted create/update authorization');
    if (pending.receipt !== undefined) object3(pending.receipt);
    const path = String(pending.path),
      parts = /^\/api\/config\/namespaces\/([a-z][a-z0-9-]{0,62})\/([a-z_0-9]+)(?:\/([a-z][a-z0-9-]{0,62}))?$/.exec(
        path,
      ),
      request = object3(pending.request),
      metadata = object3(request.metadata);
    if (
      !parts ||
      !types[parts[2]] ||
      typeof metadata.name !== 'string' ||
      !/^[a-z][a-z0-9-]{0,62}$/.test(metadata.name) ||
      metadata.namespace !== parts[1] ||
      (pending.method === 'POST' ? parts[3] !== undefined : parts[3] !== metadata.name) ||
      pending.requestSha256 !== hash2({ owner, path, method: pending.method, request })
    )
      throw Error('F5 cancellation request binding differs');
    const labels = {
      'xcsh-ce-deployment': owner.deploymentId,
      'xcsh-ce-engine': 'terraform',
      'xcsh-ce-provider': owner.provider,
      'xcsh-ce-account': owner.account,
      'xcsh-ce-region': owner.region,
    };
    if (Object.entries(labels).some(([k, v]) => object3(metadata.labels)[k] !== v))
      throw Error('F5 cancellation request owner labels differ');
    const key = `view_${hash2([parts[2], parts[1], metadata.name]).slice(0, 24)}`,
      type = types[parts[2]],
      address = `${type}.${key}`;
    if (
      pending.address !== address ||
      (pending.method === 'PUT' && !resources[key]) ||
      (pending.method === 'POST' && resources[key])
    )
      throw Error('F5 cancellation target ownership differs');
    const deployment = await f5StageDeployment(owner);
    const empty = object3(JSON.parse(deployment.configuration));
    const desired = {};
    for (const [name, value] of Object.entries(resources)) {
      const row = object3(value);
      if (
        !/^view_[a-f0-9]{24}$/.test(name) ||
        typeof row.type !== 'string' ||
        typeof row.path !== 'string' ||
        typeof row.uid !== 'string' ||
        !row.uid.trim()
      )
        throw Error('F5 prior resource bookkeeping is incomplete');
      desired[row.type] ??= {};
      desired[row.type][name] = object3(row.values);
    }
    const prior = JSON.stringify({ ...empty, ...(Object.keys(desired).length ? { resource: desired } : {}) });
    if (hash2(prior) !== book.configurationSha256 || typeof pending.configuration !== 'string')
      throw Error('F5 prior desired configuration integrity differs');
    const session = await terraform.open(owner, deployment, 'current');
    if (
      !session.readProviderSchemas ||
      !session.readResourceIdentities ||
      !session.readConfigurationSha256 ||
      !session.cancelUnsubmittedPlan
    )
      throw Error('F5 owner runner lacks cancellation proof');
    const readResourceIdentities = session.readResourceIdentities.bind(session);
    const env = { ...process.env, ...(await platform.providerEnvironment(contextName)) };
    if (!env.XCSH_API_URL || !env.XCSH_API_TOKEN) throw Error('Scoped F5 cancellation credentials unavailable');
    const origin = new URL(env.XCSH_API_URL);
    if (origin.protocol !== 'https:' || (tenantOrigin !== undefined && origin.origin !== tenantOrigin))
      throw Error('F5 cancellation tenant differs');
    const provider = object3(
        (await session.readProviderSchemas(env, signal))['registry.terraform.io/f5-sales-demo/xcsh'],
      ),
      schemas = object3(provider.resource_schemas);
    const next = structuredClone(desired);
    next[type] ??= {};
    next[type][key] = renderProviderResource(request, schemas[type], type);
    if (canonical(JSON.parse(pending.configuration)) !== canonical({ ...empty, resource: next }))
      throw Error('F5 pending desired configuration differs from its request');
    const read = async (itemPath) => {
      const response = await fetch(new URL(itemPath, origin), {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
        redirect: 'error',
        headers: { Authorization: `APIToken ${env.XCSH_API_TOKEN}`, Accept: 'application/json' },
      });
      if (response.status === 404) return;
      if (!response.ok) throw Error('F5 cancellation API observation unavailable');
      return object3(await response.json());
    };
    const prove = async () => {
      const identities = await readResourceIdentities(env, signal);
      if (identities.length !== Object.keys(resources).length) throw Error('F5 prior state coverage differs');
      const evidence = [];
      const seen = new Set(),
        seenUids = new Set();
      for (const [name, value] of Object.entries(resources).sort(([a], [b]) => a.localeCompare(b))) {
        const row = object3(value),
          values = object3(row.values),
          coordinates =
            /^\/api\/config\/namespaces\/([a-z][a-z0-9-]{0,62})\/([a-z_0-9]+)\/([a-z][a-z0-9-]{0,62})$/.exec(
              String(row.path),
            );
        if (
          !coordinates ||
          types[coordinates[2]] !== row.type ||
          values.name !== coordinates[3] ||
          values.namespace !== coordinates[1] ||
          name !== `view_${hash2([coordinates[2], coordinates[1], coordinates[3]]).slice(0, 24)}`
        )
          throw Error('F5 prior state coordinates differ');
        if (seenUids.has(String(row.uid))) throw Error('Duplicate F5 prior API UID');
        seenUids.add(String(row.uid));
        const matches = identities.filter((i) => i.address === `${row.type}.${name}`);
        if (
          matches.length !== 1 ||
          matches[0].type !== row.type ||
          !matches[0].id ||
          seen.has(`${String(row.type)}:${matches[0].id}`) ||
          matches[0].name !== values.name ||
          matches[0].namespace !== values.namespace ||
          Object.entries(labels).some(([k, v]) => object3(matches[0].labels)[k] !== v)
        )
          throw Error('F5 prior state identity differs');
        seen.add(`${String(row.type)}:${matches[0].id}`);
        const api = await read(String(row.path));
        if (!api) throw Error('F5 prior API resource is missing');
        const meta = object3(api.metadata);
        if (
          meta.name !== values.name ||
          meta.namespace !== values.namespace ||
          object3(api.system_metadata).uid !== row.uid ||
          Object.entries(labels).some(([k, v]) => object3(meta.labels)[k] !== v) ||
          canonical(
            renderProviderResource(
              { metadata: meta, spec: object3(api.spec) },
              schemas[String(row.type)],
              String(row.type),
            ),
          ) !== canonical(values)
        )
          throw Error('F5 prior API identity or desired state differs');
        evidence.push({ address: matches[0].address, id: matches[0].id, uid: row.uid, values });
      }
      if (pending.method === 'POST' && (await read(`/api/config/namespaces/${parts[1]}/${parts[2]}/${metadata.name}`)))
        throw Error('Unsubmitted F5 create already has an API object');
      return hash2(
        canonical({
          owner,
          requestSha256: pending.requestSha256,
          priorConfigurationSha256: book.configurationSha256,
          evidence,
        }),
      );
    };
    const sourceBookSha256 = hash2(canonical(book)),
      proof = await prove();
    const marker = {
      schemaVersion: 1,
      owner,
      sourceBookSha256,
      requestSha256: pending.requestSha256,
      evidenceSha256: proof,
      priorConfigurationSha256: book.configurationSha256,
      priorResourcesSha256: hash2(canonical(resources)),
    };
    if (existingMarker !== undefined && canonical(existingMarker) !== canonical(marker))
      throw Error('F5 cancellation pending source changed');
    if (existingMarker === undefined) await storage.write(markerName, marker);
    await session.cancelUnsubmittedPlan(pending.receipt, hash2(pending.configuration), prior, proof);
    if ((await session.readConfigurationSha256()) !== book.configurationSha256)
      throw Error('F5 cancelled configuration did not return to prior state');
    const final = await session.plan(env, signal);
    if (
      final.engine !== 'terraform' ||
      final.deploymentId !== owner.deploymentId ||
      final.configurationSha256 !== book.configurationSha256 ||
      final.noChanges !== true ||
      final.changes.some((c) => c.actions.some((a) => !['no-op', 'read'].includes(a)))
    )
      throw Error('F5 cancelled state lacks a bound no-change refresh');
    if (
      proof !== (await prove()) ||
      sourceBookSha256 !== hash2(canonical(await storage.read('terraform-f5-resources.json')))
    )
      throw Error('F5 prior ownership changed during cancellation');
    await storage.write(`terraform-f5-cancellation-${sourceBookSha256}.json`, {
      schemaVersion: 1,
      owner,
      sourceBookSha256,
      requestSha256: pending.requestSha256,
      evidenceSha256: proof,
      priorConfigurationSha256: book.configurationSha256,
      finalPlanSha256: final.planSha256,
    });
    delete book.pending;
    await storage.write('terraform-f5-resources.json', book);
    await storage.remove(markerName);
    return {};
  } finally {
    await release();
  }
}

// plugins/terraform/src/replacement-renderer.ts
function object4(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Replacement interface evidence is malformed');
  return value;
}
function rows(value) {
  if (!Array.isArray(value) || !value.length) throw Error('Replacement interface inventory is incomplete');
  return value.map(object4);
}
function child(schema, key) {
  const attributes = schema.attributes === undefined ? {} : object4(schema.attributes);
  const blocks = schema.block_types === undefined ? {} : object4(schema.block_types);
  if (attributes[key]) return object4(object4(attributes[key]).nested_type);
  return object4(object4(blocks[key]).block);
}
function role(iface) {
  const network = object4(iface.network_option);
  const selected = Object.keys(network).filter((key) => network[key] !== null && network[key] !== undefined);
  if (selected.length !== 1 || !['site_local_network', 'site_local_inside_network'].includes(selected[0]))
    throw Error('Replacement interface role is ambiguous');
  return selected[0];
}
function verifiedReplacementProjection(request, observed, schema, type) {
  if (type !== 'xcsh_securemesh_site_v2') return request;
  const spec = object4(request.spec);
  const providers = ['aws', 'azure'].filter((provider) => spec[provider] !== undefined && spec[provider] !== null);
  if (providers.length !== 1) return request;
  const provider = providers[0];
  const wantedNodes = rows(object4(object4(spec[provider]).not_managed).node_list);
  const flags = ['is_primary', 'is_management'];
  if (
    !wantedNodes.some((node) =>
      rows(node.interface_list).some((iface) => flags.some((flag) => Object.hasOwn(iface, flag))),
    )
  )
    return request;
  const metadata = object4(request.metadata),
    beforeMeta = object4(observed.metadata);
  if (
    metadata.name !== beforeMeta.name ||
    metadata.namespace !== beforeMeta.namespace ||
    typeof object4(observed.system_metadata).uid !== 'string' ||
    !object4(observed.system_metadata).uid
  )
    throw Error('Replacement site identity differs');
  const actualNodes = rows(object4(object4(object4(observed.spec)[provider]).not_managed).node_list);
  if (actualNodes.length !== wantedNodes.length) throw Error('Replacement node inventory differs');
  const result = structuredClone(request);
  const copiedNodes = rows(object4(object4(object4(result.spec)[provider]).not_managed).node_list);
  const ifaceSchema = child(
    child(child(child(object4(object4(schema).block), provider), 'not_managed'), 'node_list'),
    'interface_list',
  );
  const attributes = object4(ifaceSchema.attributes);
  const nodeNames = new Set(),
    allMacs = new Set();
  for (const node of copiedNodes) {
    if (typeof node.hostname !== 'string' || !node.hostname || nodeNames.has(node.hostname))
      throw Error('Replacement node identity is ambiguous');
    nodeNames.add(node.hostname);
    const matches = actualNodes.filter((actual) => actual.hostname === node.hostname);
    if (matches.length !== 1) throw Error('Replacement node identity differs');
    const actualInterfaces = rows(matches[0].interface_list),
      wantedInterfaces = rows(node.interface_list);
    if (actualInterfaces.length !== wantedInterfaces.length) throw Error('Replacement interface inventory differs');
    const devices = new Set(),
      names = new Set();
    for (const iface of wantedInterfaces) {
      const ethernet = object4(iface.ethernet_interface);
      if (
        typeof ethernet.mac !== 'string' ||
        !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(ethernet.mac) ||
        allMacs.has(ethernet.mac) ||
        typeof ethernet.device !== 'string' ||
        !ethernet.device ||
        devices.has(ethernet.device) ||
        typeof iface.name !== 'string' ||
        !iface.name ||
        names.has(iface.name)
      )
        throw Error('Replacement interface identity is ambiguous');
      allMacs.add(ethernet.mac);
      devices.add(ethernet.device);
      names.add(iface.name);
      const matched = actualInterfaces.filter((actual) => {
        const physical = object4(actual.ethernet_interface);
        return physical.mac === ethernet.mac && physical.device === ethernet.device;
      });
      if (matched.length !== 1 || matched[0].name !== iface.name || role(matched[0]) !== role(iface))
        throw Error('Replacement interface identity or role differs');
      for (const flag of flags) {
        if (!Object.hasOwn(iface, flag)) continue;
        const attribute = attributes[flag] === undefined ? undefined : object4(attributes[flag]);
        if (attribute?.computed !== true || attribute.optional === true || attribute.required === true) continue;
        if (
          typeof iface[flag] !== 'boolean' ||
          typeof matched[0][flag] !== 'boolean' ||
          iface[flag] !== matched[0][flag]
        )
          throw Error('Replacement interface state differs');
        delete iface[flag];
      }
    }
  }
  return result;
}
function renderVerifiedReplacementResource(request, observed, schema, type) {
  return renderProviderResource(verifiedReplacementProjection(request, observed, schema, type), schema, type);
}

// plugins/terraform/src/f5-resources.ts
var object5 = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed F5 Terraform resource evidence');
  return value;
};
function canonical2(value) {
  if (Array.isArray(value)) return `[${value.map(canonical2).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical2(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
var hash3 = (value) => createHash4('sha256').update(JSON.stringify(value)).digest('hex');
var kinds = {
  securemesh_site_v2s: 'xcsh_securemesh_site_v2',
  bgps: 'xcsh_bgp',
  bgp_routing_policys: 'xcsh_bgp_routing_policy',
  external_connectors: 'xcsh_external_connector',
  http_loadbalancers: 'xcsh_http_loadbalancer',
  origin_pools: 'xcsh_origin_pool',
};
async function executeF5TerraformResource(
  platform,
  terraform,
  owner,
  path,
  init,
  contextName,
  signal,
  tenantOrigin,
  execution = 'mutate',
) {
  await requireF5StageActive(await platform.storage(owner));
  if (init.method === 'CANCEL_UNSUBMITTED')
    return cancelUnsubmittedF5Resource(platform, terraform, owner, contextName, signal, tenantOrigin);
  if (['RECONCILE', 'RECONCILE_OBSERVED'].includes(init.method ?? '')) {
    const storage = await platform.storage(owner);
    let book;
    try {
      book = await storage.read('terraform-f5-resources.json');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    if (
      book.schemaVersion !== 1 ||
      owner.engine !== 'terraform' ||
      ['deploymentId', 'engine', 'provider', 'account', 'region'].some((key) => book.owner?.[key] !== owner[key])
    )
      throw new Error('F5 reconciliation state owner differs');
    if (!book.pending) return {};
    const observationOnly = init.method === 'RECONCILE_OBSERVED';
    if (observationOnly && (book.pending.submitted !== true || !book.pending.receipt))
      throw new Error('Observed reconciliation requires a durably submitted saved apply');
    return executeF5TerraformResource(
      platform,
      terraform,
      owner,
      book.pending.path,
      { method: book.pending.method, ...(book.pending.request ? { body: JSON.stringify(book.pending.request) } : {}) },
      contextName,
      signal,
      tenantOrigin,
      observationOnly ? 'observe-only' : execution,
    );
  }
  if (owner.engine !== 'terraform' || !platform.providerEnvironment)
    throw new Error('F5 provider ownership or scoped credentials unavailable');
  const parts = /^\/api\/config\/namespaces\/([a-z][a-z0-9-]{0,62})\/([a-z_0-9]+)(?:\/([a-z][a-z0-9-]{0,62}))?$/.exec(
    path,
  );
  if (!parts || !kinds[parts[2]] || !['POST', 'PUT', 'DELETE'].includes(init.method ?? ''))
    throw new Error('Unsupported F5 Terraform resource operation');
  const method = init.method;
  const request = method === 'DELETE' ? undefined : object5(JSON.parse(String(init.body)));
  const metadata = request ? object5(request.metadata) : undefined;
  const name = parts[3] ?? metadata?.name;
  if (
    typeof name !== 'string' ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(name) ||
    (metadata && (metadata.name !== name || metadata.namespace !== parts[1]))
  )
    throw new Error('F5 resource coordinates differ');
  const labels = {
    'xcsh-ce-deployment': owner.deploymentId,
    'xcsh-ce-engine': 'terraform',
    'xcsh-ce-provider': owner.provider,
    'xcsh-ce-account': owner.account,
    'xcsh-ce-region': owner.region,
  };
  if (metadata && Object.entries(labels).some(([key, value]) => object5(metadata.labels)[key] !== value))
    throw new Error('F5 resource labels differ from the owning Terraform deployment');
  const storage = await platform.storage(owner);
  const release = await acquireProcessLock(join4(storage.directory, '.f5-resource-lock'));
  try {
    await requireF5StageActive(storage);
    let cancellation;
    try {
      cancellation = await storage.read('terraform-f5-cancellation-pending.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (cancellation !== undefined)
      throw new Error('F5 cancellation is pending; resume cancellation before resource execution');
    const auth = object5(await storage.read('terraform-authorization.json'));
    if (
      auth.engine !== 'terraform' ||
      auth.mutations !== true ||
      typeof auth.planSha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(auth.planSha256)
    )
      throw new Error('Original Terraform deployment authorization is unavailable');
    const deployment = await f5StageDeployment(owner);
    const empty = object5(JSON.parse(deployment.configuration));
    let book;
    let existed = true;
    try {
      book = await storage.read('terraform-f5-resources.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      existed = false;
      book = { schemaVersion: 1, owner: structuredClone(owner), resources: {}, configurationSha256: hash3(empty) };
    }
    if (
      book.schemaVersion !== 1 ||
      ['deploymentId', 'engine', 'provider', 'account', 'region'].some((key) => book.owner[key] !== owner[key])
    )
      throw new Error('F5 Terraform state owner differs');
    if (execution === 'observe-only' && (book.pending?.submitted !== true || !book.pending.receipt))
      throw new Error('Observed reconciliation lost its submitted saved apply binding');
    const addressName = `view_${hash3([parts[2], parts[1], name]).slice(0, 24)}`;
    const type = kinds[parts[2]],
      address = `${type}.${addressName}`,
      itemPath = `/api/config/namespaces/${parts[1]}/${parts[2]}/${name}`;
    if (method !== 'POST' && !book.resources[addressName])
      throw new Error('F5 view is not owned by Terraform state; adoption is prohibited');
    const env = { ...process.env, ...(await platform.providerEnvironment(contextName)) };
    if (!env.XCSH_API_URL || !env.XCSH_API_TOKEN) throw Error('F5 provider credentials unavailable');
    const base = new URL(env.XCSH_API_URL);
    if (base.protocol !== 'https:' || (tenantOrigin !== undefined && base.origin !== tenantOrigin))
      throw new Error('F5 provider tenant must use HTTPS');
    const read = async () => {
      const response = await fetch(new URL(itemPath, base), {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
        redirect: 'error',
        headers: { Authorization: `APIToken ${env.XCSH_API_TOKEN}`, Accept: 'application/json' },
      });
      if (response.status === 404) return;
      if (!response.ok) throw new Error('F5 state ownership observation unavailable');
      const value = object5(await response.json()),
        meta = object5(value.metadata);
      if (
        meta.name !== name ||
        meta.namespace !== parts[1] ||
        Object.entries(labels).some(([key, v]) => object5(meta.labels)[key] !== v)
      )
        throw new Error('F5 resource ownership changed');
      if (typeof object5(value.system_metadata).uid !== 'string') throw new Error('F5 resource UID unavailable');
      return value;
    };
    const before = await read();
    if (method === 'POST' && before && !book.resources[addressName] && !book.pending)
      throw new Error('Existing F5 view cannot be adopted');
    if (
      before &&
      book.resources[addressName]?.uid &&
      object5(before.system_metadata).uid !== book.resources[addressName].uid
    )
      throw new Error('F5 view was replaced outside its owning state');
    if (
      method === 'PUT' &&
      type === 'xcsh_securemesh_site_v2' &&
      !book.pending?.submitted &&
      (!before || typeof request?.resource_version !== 'string' || request.resource_version !== before.resource_version)
    )
      throw new Error('F5 replacement resource version changed; replan required');
    const session = await terraform.open(owner, deployment, existed ? 'current' : false, env, signal);
    if (!session.readProviderSchemas || !session.readConfigurationSha256 || !session.readResourceIdentities)
      throw new Error('Provider schema verification is unavailable');
    if (!existed) await storage.write('terraform-f5-resources.json', book);
    if (book.pending && !book.pending.submitted && !book.pending.receipt) {
      const priorResources = {};
      for (const [key, view] of Object.entries(book.resources)) {
        priorResources[view.type] ??= {};
        priorResources[view.type][key] = view.values;
      }
      const prior = JSON.stringify({
        ...empty,
        ...(Object.keys(priorResources).length ? { resource: priorResources } : {}),
      });
      const current = await session.readConfigurationSha256();
      if (current !== book.configurationSha256) {
        if (createHash4('sha256').update(prior).digest('hex') !== book.configurationSha256)
          throw new Error('Previous F5 configuration integrity failed');
        await session.reviseConfiguration(current, prior);
      }
    }
    const schemas = await session.readProviderSchemas(env, signal);
    const provider = object5(schemas['registry.terraform.io/f5-sales-demo/xcsh']);
    const resourceSchema = object5(provider.resource_schemas)[type];
    if (!resourceSchema) throw new Error('Published provider does not implement the requested F5 view');
    const next = structuredClone(book.resources);
    if (method === 'DELETE') delete next[addressName];
    else
      next[addressName] = {
        type,
        values:
          method === 'PUT'
            ? renderVerifiedReplacementResource(object5(request), object5(before), resourceSchema, type)
            : renderProviderResource(object5(request), resourceSchema, type),
        path: itemPath,
        uid: book.resources[addressName]?.uid,
      };
    const resource = {};
    for (const [key, view] of Object.entries(next)) {
      resource[view.type] ??= {};
      resource[view.type][key] = view.values;
    }
    const configuration = JSON.stringify({ ...empty, ...(Object.keys(resource).length ? { resource } : {}) });
    const specMatches = (value) => {
      if (method === 'PUT') verifiedReplacementProjection(object5(request), value, resourceSchema, type);
      return (
        canonical2(
          renderObservedProviderResource(
            { metadata: object5(request).metadata, spec: object5(value.spec) },
            object5(request),
            resourceSchema,
            type,
          ),
        ) === canonical2(next[addressName].values)
      );
    };
    const requestSha256 = hash3({ owner, path, method, request });
    if (book.pending && book.pending.planSha256 !== auth.planSha256)
      throw new Error('Pending F5 operation belongs to another authorization');
    if (book.pending && book.pending.requestSha256 !== requestSha256)
      throw new Error('Another F5 Terraform request needs reconciliation');
    if (book.pending && book.pending.configuration !== configuration) {
      if (book.pending.submitted || book.pending.receipt) throw new Error('Reviewed pending F5 configuration changed');
      await storage.write('terraform-f5-failed-configuration.json', book.pending);
      delete book.pending;
    }
    let reconciled = false;
    if (book.pending?.submitted) {
      const identities = await session.readResourceIdentities(env, signal);
      const identity = identities.filter((row) => row.address === address);
      const stateMatches =
        method === 'DELETE'
          ? identity.length === 0
          : identity.length === 1 &&
            identity[0].type === type &&
            identity[0].name === name &&
            identity[0].namespace === parts[1] &&
            Object.entries(labels).every(([key, v]) => object5(identity[0].labels)[key] === v);
      const apiMatches = method === 'DELETE' ? !before : before && specMatches(before);
      if (!stateMatches || !apiMatches || !book.pending.receipt)
        throw new Error('F5 saved apply outcome remains unknown; no mutation was replayed');
      const evidence = { requestSha256, identities, uid: before ? object5(before.system_metadata).uid : null };
      await storage.write('terraform-f5-reconciliation.json', evidence);
      await session.reconcileApplyFromEvidence(book.pending.receipt, hash3(evidence));
      reconciled = true;
    }
    if (!book.pending) {
      await session.reviseConfiguration(await session.readConfigurationSha256(), configuration);
      book.pending = {
        requestSha256,
        configuration,
        address,
        method,
        submitted: false,
        path,
        request,
        planSha256: String(auth.planSha256),
      };
      await storage.write('terraform-f5-resources.json', book);
    }
    const receipt = book.pending.receipt ?? (await session.plan(env, signal));
    if (
      receipt.changes.some(
        (change) =>
          change.actions.some((action) => action !== 'no-op' && action !== 'read') &&
          (change.address !== address ||
            change.actions.some(
              (action) =>
                ![method === 'DELETE' ? 'delete' : method === 'POST' ? 'create' : 'update', 'no-op', 'read'].includes(
                  action,
                ),
            )),
      )
    )
      throw new Error('F5 Terraform plan changes an unexpected resource or requires replacement');
    await storage.write('terraform-f5-saved-plan.json', receipt);
    book.pending.receipt = receipt;
    await storage.write('terraform-f5-resources.json', book);
    const latest = await read();
    if (
      (before && (!latest || object5(latest.system_metadata).uid !== object5(before.system_metadata).uid)) ||
      (!before && latest)
    )
      throw new Error('F5 resource changed after saved-plan review');
    if (method === 'PUT' && latest) verifiedReplacementProjection(object5(request), latest, resourceSchema, type);
    if (
      method === 'PUT' &&
      type === 'xcsh_securemesh_site_v2' &&
      !reconciled &&
      before?.resource_version !== latest?.resource_version
    )
      throw new Error('F5 resource version changed after saved-plan review');
    if (!reconciled) {
      if (execution === 'observe-only') throw new Error('Observed reconciliation cannot replay provider apply');
      book.pending.submitted = true;
      await storage.write('terraform-f5-resources.json', book);
      await session.apply(receipt, env, signal);
    }
    const after = await read();
    if ((method === 'DELETE' && after) || (method !== 'DELETE' && !after))
      throw new Error('F5 provider readback did not converge');
    if (after && before && object5(after.system_metadata).uid !== object5(before.system_metadata).uid)
      throw new Error('F5 provider readback identity changed during apply');
    if (after && !specMatches(after)) throw new Error('F5 provider requested spec readback did not converge');
    if (after) next[addressName].uid = String(object5(after.system_metadata).uid);
    book.resources = next;
    book.configurationSha256 = await session.readConfigurationSha256();
    delete book.pending;
    await storage.write('terraform-f5-resources.json', book);
    const followup = await session.plan(env, signal);
    if (!followup.noChanges) throw new Error('F5 Terraform state did not converge to a zero-action plan');
    return after ?? {};
  } finally {
    await release();
  }
}

// plugins/terraform/src/runner.ts
// plugins/terraform/src/artifact-retirement.ts
// plugins/terraform/src/cleanup-verifier-worker.ts
import {
  createHash as createHash5,
  createHash as createHash6,
  createHash as createHash8,
  randomUUID as randomUUID2,
  randomUUID as randomUUID3,
} from 'node:crypto';
import {
  chmod,
  lstat as lstat2,
  lstat as lstat3,
  lstat as lstat5,
  mkdir as mkdir3,
  readdir,
  readdir as readdir3,
  readFile as readFile3,
  readFile as readFile4,
  readFile as readFile5,
  readlink,
  realpath,
  realpath as realpath3,
  rename as rename2,
  rename as rename3,
  rm as rm2,
  rmdir,
  unlink,
  writeFile as writeFile3,
  writeFile as writeFile5,
} from 'node:fs/promises';
// plugins/terraform/src/service.ts
import {
  isAbsolute,
  isAbsolute as isAbsolute3,
  join as join5,
  join as join7,
  join as join9,
  join as join10,
  resolve,
  resolve as resolve3,
} from 'node:path';

var hash4 = (value) => createHash5('sha256').update(value).digest('hex');
var encode = (value) => {
  if (Array.isArray(value)) return `[${value.map(encode).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${encode(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
};
async function privateBytes(path) {
  const before = await lstat2(path);
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    before.uid !== process.getuid?.() ||
    before.mode & 63
  )
    throw Error('Independent cleanup file ownership differs');
  const bytes = await readFile3(path),
    after = await lstat2(path);
  if (
    before.ino !== after.ino ||
    before.dev !== after.dev ||
    before.size !== after.size ||
    before.mtimeMs !== after.mtimeMs
  )
    throw Error('Independent cleanup file changed');
  return bytes;
}
async function inputDigests(directory) {
  const inputs = {};
  for (const name of [
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    'deployment.json',
    'plan-receipt.json',
    'saved.tfplan',
    'terraform.tfstate',
  ]) {
    try {
      inputs[name] = hash4(await privateBytes(join5(directory, name)));
    } catch (error) {
      if (name !== 'terraform.tfstate' || error.code !== 'ENOENT') throw error;
      inputs[name] = null;
    }
  }
  return inputs;
}
async function executableIdentity(path) {
  if (!isAbsolute(path)) throw Error('Independent cleanup executable is unresolved');
  const resolved = await realpath(path),
    stat = await lstat2(resolved);
  if (!stat.isFile() || !(stat.mode & 73) || stat.mode & 18) throw Error('Independent cleanup executable is unsafe');
  return { path: resolved, sha256: hash4(await readFile3(resolved)) };
}
async function workerDigest() {
  return hash4(
    Buffer.concat([
      await readFile3(new URL('./assets/plugins/terraform/src/cleanup-verifier-worker.ts', import.meta.url)),
      await readFile3(new URL('./assets/plugins/terraform/src/cleanup-verifier-entry.ts', import.meta.url)),
    ]),
  );
}

// plugins/terraform/src/independent-cleanup.ts
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFile as writeFile2 } from 'node:fs/promises';
import { join as join6 } from 'node:path';
import { fileURLToPath } from 'node:url';

var sha2 = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
var evidenceKeys =
  'commands,completedAt,evidenceSha256,executorPid,finalPlanSha256,inputInventorySha256,interpreterSha256,manifestSha256,nonce,originalPlanJsonSha256,parentPid,planReceiptSha256,refreshedPlanJsonSha256,refreshedPlanSha256,requestSha256,schemaVersion,startedAt,stateJsonSha256,status,terraformExecutablePathSha256,terraformExecutableSha256,terraformVersion,workerSha256';
function validateIndependentCleanup(value, request) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Independent cleanup evidence is missing or malformed');
  const evidence = value,
    began = Date.parse(evidence.startedAt),
    completed = Date.parse(evidence.completedAt);
  if (
    Object.keys(evidence).sort().join(',') !== evidenceKeys ||
    evidence.schemaVersion !== 1 ||
    evidence.status !== 'independently-verified' ||
    evidence.nonce !== request.nonce ||
    evidence.requestSha256 !== hash4(encode(request)) ||
    !Number.isFinite(began) ||
    !Number.isFinite(completed) ||
    began < Date.parse(request.startedAt) ||
    completed < began ||
    completed > Date.now() ||
    completed > Date.parse(request.deadline) ||
    Date.now() - completed > 60000 ||
    !Number.isSafeInteger(evidence.executorPid) ||
    evidence.executorPid <= 0 ||
    evidence.executorPid === request.parentPid ||
    evidence.parentPid !== request.parentPid
  )
    throw Error('Independent cleanup evidence is stale, replayed or foreign');
  const bindings = {
    manifestSha256: request.manifestSha256,
    evidenceSha256: request.evidenceSha256,
    finalPlanSha256: request.finalPlanSha256,
    planReceiptSha256: request.planReceiptSha256,
    inputInventorySha256: hash4(encode(request.inputs)),
    terraformExecutableSha256: request.terraform.sha256,
    terraformExecutablePathSha256: hash4(request.terraform.path),
    interpreterSha256: request.interpreter.sha256,
    workerSha256: request.workerSha256,
  };
  if (
    Object.entries(bindings).some(([key, expected]) => evidence[key] !== expected) ||
    ![
      evidence.stateJsonSha256,
      evidence.originalPlanJsonSha256,
      evidence.refreshedPlanSha256,
      evidence.refreshedPlanJsonSha256,
    ].every(sha2) ||
    !/^\d+\.\d+\.\d+$/.test(evidence.terraformVersion) ||
    encode(evidence.commands) !==
      encode([
        ['version', '-json'],
        ['show', '-json', 'saved.tfplan'],
        ['show', '-json'],
        [
          'plan',
          '-input=false',
          '-lock=true',
          '-lock-timeout=60s',
          '-refresh=true',
          `-out=independent-cleanup-${request.nonce}.tfplan`,
        ],
        ['show', '-json', `independent-cleanup-${request.nonce}.tfplan`],
      ])
  )
    throw Error('Independent cleanup evidence identities or execution differ');
  return evidence;
}
function verifyRetainedCleanup(value, bindings, expectedSha256) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Independent cleanup retirement evidence is missing');
  const evidence = value;
  if (
    Object.keys(evidence).sort().join(',') !== evidenceKeys ||
    evidence.schemaVersion !== 1 ||
    evidence.status !== 'independently-verified' ||
    !sha2(expectedSha256) ||
    hash4(encode(evidence)) !== expectedSha256 ||
    Object.entries(bindings).some(([key, expected]) => evidence[key] !== expected) ||
    ![
      evidence.nonce,
      evidence.requestSha256,
      evidence.inputInventorySha256,
      evidence.terraformExecutableSha256,
      evidence.terraformExecutablePathSha256,
      evidence.interpreterSha256,
      evidence.workerSha256,
      evidence.stateJsonSha256,
      evidence.originalPlanJsonSha256,
      evidence.refreshedPlanSha256,
      evidence.refreshedPlanJsonSha256,
    ].every(sha2) ||
    !Number.isFinite(Date.parse(evidence.startedAt)) ||
    !Number.isFinite(Date.parse(evidence.completedAt)) ||
    Date.parse(evidence.completedAt) < Date.parse(evidence.startedAt) ||
    !Number.isSafeInteger(evidence.parentPid) ||
    evidence.parentPid <= 0 ||
    !Number.isSafeInteger(evidence.executorPid) ||
    evidence.executorPid <= 0 ||
    evidence.executorPid === evidence.parentPid ||
    !/^\d+\.\d+\.\d+$/.test(evidence.terraformVersion) ||
    encode(evidence.commands) !==
      encode([
        ['version', '-json'],
        ['show', '-json', 'saved.tfplan'],
        ['show', '-json'],
        [
          'plan',
          '-input=false',
          '-lock=true',
          '-lock-timeout=60s',
          '-refresh=true',
          `-out=independent-cleanup-${evidence.nonce}.tfplan`,
        ],
        ['show', '-json', `independent-cleanup-${evidence.nonce}.tfplan`],
      ])
  )
    throw Error('Independent cleanup retirement provenance differs');
  return evidence;
}
async function cleanupRequest(directory, bindings) {
  const origin = Date.now();
  return {
    schemaVersion: 1,
    nonce: randomBytes(32).toString('hex'),
    startedAt: new Date(origin).toISOString(),
    deadline: new Date(origin + 300000).toISOString(),
    parentPid: process.pid,
    directory,
    ...bindings,
    inputs: await inputDigests(directory),
    interpreter: await executableIdentity(process.execPath),
    workerSha256: await workerDigest(),
  };
}
async function liveGroup(pgid) {
  const probe = Bun.spawn(['/bin/ps', '-eo', 'uid=,pgid=,stat='], { stdout: 'pipe', stderr: 'pipe' });
  const output = await new Response(probe.stdout).text();
  await new Response(probe.stderr).text();
  if ((await probe.exited) !== 0) throw Error('Independent cleanup process group inspection failed');
  return output
    .trim()
    .split(`
`)
    .map((line) => line.trim().split(/\s+/))
    .filter((row) => Number(row[1]) === pgid && !row[2]?.startsWith('Z'));
}
var executeIndependentCleanup = async (request, ambient, signal) => {
  signal?.throwIfAborted();
  const worker = fileURLToPath(new URL('./assets/plugins/terraform/src/cleanup-verifier-entry.ts', import.meta.url));
  if (
    (await workerDigest()) !== request.workerSha256 ||
    encode(await executableIdentity(request.interpreter.path)) !== encode(request.interpreter)
  )
    throw Error('Independent cleanup worker identity changed');
  signal?.throwIfAborted();
  return await new Promise((accept, reject) => {
    const env = Object.fromEntries(
      Object.entries(ambient).filter(([key, value]) => !key.startsWith('TF_') && value !== undefined),
    );
    const child = spawn(request.interpreter.path, [worker], {
      cwd: request.directory,
      env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const chunks = [],
      diagnostics = [];
    let size = 0,
      failed = false,
      escalation;
    const kill = (signal) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, signal);
      } catch (error) {
        if (error.code !== 'ESRCH') failed = true;
      }
    };
    const stop = () => {
      if (failed) return;
      failed = true;
      kill('SIGTERM');
      escalation = setTimeout(() => kill('SIGKILL'), 2000);
    };
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    const timer = setTimeout(stop, Math.max(1, Date.parse(request.deadline) - Date.now()));
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > 65536) stop();
      if (!failed) chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      size += chunk.length;
      if (size > 65536) stop();
      if (!failed) diagnostics.push(chunk);
    });
    child.stdin.on('error', stop);
    child.on('error', stop);
    child.on('close', async (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      try {
        if (!child.pid) throw Error('Independent cleanup process identity unavailable');
        const live = await liveGroup(child.pid);
        if (live.length) {
          failed = true;
          if (live.some((row) => Number(row[0]) !== process.getuid?.()))
            throw Error('Independent cleanup process group ownership differs');
          kill('SIGKILL');
          const deadline = Date.now() + 2000;
          while ((await liveGroup(child.pid)).length) {
            if (Date.now() >= deadline) throw Error('Independent cleanup process group remains active');
            await Bun.sleep(20);
          }
        }
        if (failed || code !== 0) throw Error('Independent original Terraform cleanup verification failed');
        const evidence = validateIndependentCleanup(JSON.parse(Buffer.concat(chunks).toString('utf8')), request);
        if (evidence.executorPid !== child.pid) throw Error('Independent cleanup process identity differs');
        accept(evidence);
      } catch {
        try {
          await writeFile2(
            join6(request.directory, `cleanup-verifier-failure-${request.nonce}.json`),
            JSON.stringify({ schemaVersion: 1, exitCode: code, stderr: Buffer.concat(diagnostics).toString('utf8') }),
            { mode: 384, flag: 'wx' },
          );
        } catch {
          reject(Error('Independent cleanup failed and private diagnostics could not be retained'));
          return;
        }
        reject(Error('Independent original Terraform cleanup verification failed'));
      } finally {
        if (escalation) clearTimeout(escalation);
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
};

// plugins/terraform/src/artifact-retirement.ts
var markerName = 'artifact-retirement.json';
var hash5 = (value) => createHash6('sha256').update(value).digest('hex');
var sha3 = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
var exactKeys = (value, keys) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
function validateMarker(marker, binding) {
  if (
    !exactKeys(marker, [
      'schemaVersion',
      'status',
      'manifestSha256',
      'evidenceSha256',
      'finalPlanSha256',
      'planReceiptSha256',
      'artifacts',
      'inventorySha256',
      'independentCleanup',
      'independentCleanupSha256',
    ]) ||
    marker.schemaVersion !== 1 ||
    (marker.status !== 'retiring' && marker.status !== 'runner-artifacts-retired') ||
    marker.manifestSha256 !== binding.manifestSha256 ||
    marker.evidenceSha256 !== binding.evidenceSha256 ||
    marker.finalPlanSha256 !== binding.finalPlanSha256 ||
    marker.planReceiptSha256 !== binding.planReceiptSha256 ||
    !Array.isArray(marker.artifacts) ||
    marker.inventorySha256 !== hash5(JSON.stringify(marker.artifacts))
  )
    throw Error('Terraform artifact retirement belongs to different evidence');
  const seen = new Map();
  for (const artifact of marker.artifacts) {
    if (
      !artifact ||
      !exactKeys(artifact, artifact.kind === 'directory' ? ['path', 'kind'] : ['path', 'kind', 'sha256']) ||
      typeof artifact.path !== 'string' ||
      artifact.path.includes('\\') ||
      artifact.path.split('/').some((part) => !part || part === '.' || part === '..') ||
      ['deployment.json', markerName, '.runner-lock'].includes(artifact.path.split('/')[0]) ||
      (artifact.kind !== 'file' && artifact.kind !== 'directory' && artifact.kind !== 'symlink') ||
      (artifact.kind !== 'directory' && !sha3(artifact.sha256)) ||
      seen.has(artifact.path)
    )
      throw Error('Terraform artifact retirement inventory is malformed');
    const parent = artifact.path.slice(0, artifact.path.lastIndexOf('/'));
    if (artifact.path.includes('/') && seen.get(parent)?.kind !== 'directory')
      throw Error('Terraform artifact retirement inventory parent is malformed');
    seen.set(artifact.path, artifact);
  }
  verifyRetainedCleanup(marker.independentCleanup, { ...binding }, marker.independentCleanupSha256);
}
function receiptFor(marker) {
  return {
    status: 'runner-artifacts-retired',
    manifestSha256: marker.manifestSha256,
    evidenceSha256: marker.evidenceSha256,
    finalPlanSha256: marker.finalPlanSha256,
    inventorySha256: marker.inventorySha256,
    retiredArtifacts: marker.artifacts.length,
    independentCleanupSha256: marker.independentCleanupSha256,
  };
}
async function readMarker(directory, binding) {
  let stat;
  try {
    stat = await lstat3(join7(directory, markerName));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 63)
    throw Error('Terraform artifact retirement marker ownership differs');
  const bytes = await readFile4(join7(directory, markerName));
  const marker = JSON.parse(bytes.toString());
  validateMarker(marker, binding);
  const after = await lstat3(join7(directory, markerName));
  if (
    after.dev !== stat.dev ||
    after.ino !== stat.ino ||
    after.size !== stat.size ||
    after.mtimeMs !== stat.mtimeMs ||
    after.ctimeMs !== stat.ctimeMs ||
    after.mode !== stat.mode ||
    after.uid !== stat.uid ||
    after.nlink !== stat.nlink
  )
    throw Error('Terraform artifact retirement marker changed during observation');
  return { marker, bytes };
}
function validateRemaining(marker, remaining) {
  const expected = new Map(marker.artifacts.map((row) => [row.path, row]));
  if (
    (marker.status === 'runner-artifacts-retired' && remaining.length) ||
    remaining.some((row) => JSON.stringify(row) !== JSON.stringify(expected.get(row.path)))
  )
    throw Error('Terraform artifact retirement inventory changed');
}
async function readPrivateArtifactRetirement(
  directory,
  manifestSha256,
  evidenceSha256,
  finalPlanSha256,
  planReceiptSha256,
  signal,
) {
  signal?.throwIfAborted();
  const binding = { manifestSha256, evidenceSha256, finalPlanSha256, planReceiptSha256 };
  if (!Object.values(binding).every(sha3)) throw Error('Terraform artifact retirement evidence is unresolved');
  const first = await readMarker(directory, binding);
  if (!first) {
    signal?.throwIfAborted();
    if (await hasArtifactRetirement(directory))
      throw Error('Terraform artifact retirement appeared during observation');
    return { status: 'absent' };
  }
  const remaining = await inventory(directory);
  validateRemaining(first.marker, remaining);
  const second = await readMarker(directory, binding);
  if (!second?.bytes.equals(first.bytes) || JSON.stringify(await inventory(directory)) !== JSON.stringify(remaining))
    throw Error('Terraform artifact retirement changed during observation');
  signal?.throwIfAborted();
  const markerSha256 = hash5(first.bytes);
  return first.marker.status === 'runner-artifacts-retired'
    ? { status: 'runner-artifacts-retired', markerSha256, receipt: receiptFor(first.marker) }
    : {
        status: 'retiring',
        markerSha256,
        remainingArtifacts: remaining.length,
        independentCleanupSha256: first.marker.independentCleanupSha256,
      };
}
async function item(directory, path) {
  const full = join7(directory, path),
    stat = await lstat3(full);
  if (stat.uid !== process.getuid?.()) throw Error('Terraform retirement artifact ownership differs');
  if (stat.isSymbolicLink()) return { path, kind: 'symlink', sha256: hash5(await readlink(full)) };
  if (stat.isDirectory()) return { path, kind: 'directory' };
  if (!stat.isFile() || stat.nlink !== 1) throw Error('Terraform retirement artifact type or ownership differs');
  return { path, kind: 'file', sha256: hash5(await readFile4(full)) };
}
async function inventory(directory) {
  const result = [];
  const walk = async (prefix) => {
    for (const name of (await readdir(join7(directory, prefix))).sort()) {
      if (!prefix && ['deployment.json', markerName, '.runner-lock'].includes(name)) continue;
      const path = prefix ? `${prefix}/${name}` : name;
      const artifact = await item(directory, path);
      result.push(artifact);
      if (artifact.kind === 'directory') await walk(path);
    }
  };
  await walk('');
  return result;
}
async function writeMarker(directory, marker) {
  const temporary = join7(directory, `retirement-${randomUUID2()}.new`);
  try {
    await writeFile3(temporary, JSON.stringify(marker), { flag: 'wx', mode: 384 });
    await rename2(temporary, join7(directory, markerName));
  } finally {
    await unlink(temporary).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
async function hasArtifactRetirement(directory) {
  try {
    await lstat3(join7(directory, markerName));
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}
async function retirePrivateArtifacts(
  directory,
  manifestSha256,
  evidenceSha256,
  finalPlanSha256,
  planReceiptSha256,
  signal,
  independentCleanup,
) {
  signal?.throwIfAborted();
  if (![manifestSha256, evidenceSha256, finalPlanSha256, planReceiptSha256].every(sha3))
    throw Error('Terraform artifact retirement evidence is unresolved');
  let marker;
  if (await hasArtifactRetirement(directory)) {
    const observed = await readMarker(directory, {
      manifestSha256,
      evidenceSha256,
      finalPlanSha256,
      planReceiptSha256,
    });
    if (!observed) throw Error('Terraform artifact retirement marker disappeared');
    marker = observed.marker;
  } else {
    if (!independentCleanup) throw Error('Independent original Terraform cleanup evidence is required');
    const artifacts = await inventory(directory);
    marker = {
      schemaVersion: 1,
      status: 'retiring',
      manifestSha256,
      evidenceSha256,
      finalPlanSha256,
      planReceiptSha256,
      artifacts,
      inventorySha256: hash5(JSON.stringify(artifacts)),
      independentCleanup,
      independentCleanupSha256: hash5(encode(independentCleanup)),
    };
    validateMarker(marker, { manifestSha256, evidenceSha256, finalPlanSha256, planReceiptSha256 });
    signal?.throwIfAborted();
    await writeMarker(directory, marker);
  }
  verifyRetainedCleanup(
    marker.independentCleanup,
    { manifestSha256, evidenceSha256, finalPlanSha256, planReceiptSha256 },
    marker.independentCleanupSha256,
  );
  const remaining = await inventory(directory);
  validateRemaining(marker, remaining);
  for (const artifact of [...remaining].reverse()) {
    signal?.throwIfAborted();
    if (JSON.stringify(await item(directory, artifact.path)) !== JSON.stringify(artifact))
      throw Error('Terraform artifact retirement inventory changed during removal');
    if (artifact.kind === 'directory') await rmdir(join7(directory, artifact.path));
    else await unlink(join7(directory, artifact.path));
  }
  if ((await inventory(directory)).length) throw Error('Terraform artifact retirement is incomplete');
  if (marker.status !== 'runner-artifacts-retired') {
    marker.status = 'runner-artifacts-retired';
    await writeMarker(directory, marker);
  }
  return receiptFor(marker);
}

// plugins/terraform/src/failure.ts
var patterns = [
  ['capacity', /\bInsufficientInstanceCapacity\b/],
  ['quota', /\bVpcLimitExceeded\b/],
  ['authorization', /\b(?:AccessDenied|AccessDeniedException|UnauthorizedOperation|AuthorizationFailed)\b/],
  [
    'authentication',
    /\b(?:No\s+valid\s+credential\s+sources\s+found|(?:refresh\s+cached|unable\s+to\s+refresh)\s+SSO\s+token)\b/,
  ],
  ['expired', /\b(?:ExpiredToken|ExpiredTokenException|AuthenticationTokenExpired)\b/],
  ['throttled', /\b(?:Throttling|ThrottlingException|RequestLimitExceeded|TooManyRequests)\b/],
  [
    'configuration',
    /(?:Error: (?:Missing block label|Unsupported argument|Invalid expression|Invalid reference)|"summary"\s*:\s*"(?:Missing block label|Unsupported argument|Invalid expression|Invalid reference)")/,
  ],
  ['state-lock', /Error (?:acquiring|releasing) the state lock/],
];
function terraformFailureCategories(text) {
  const plain = Bun.stripANSI(text);
  return patterns.filter(([, pattern]) => pattern.test(plain)).map(([category]) => category);
}

class TerraformCommandError extends Error {
  operation;
  exitCode;
  category;
  constructor(operation, exitCode, category = 'unknown') {
    const safe = category === 'unknown' || patterns.some(([value]) => value === category) ? category : 'unknown';
    super(`Terraform ${operation} failed (${safe}); exit code ${exitCode}`);
    this.operation = operation;
    this.exitCode = exitCode;
    this.name = 'TerraformCommandError';
    this.category = safe;
  }
}

// plugins/terraform/src/field-paths.ts
function parseTerraformFieldPath(path) {
  if (typeof path !== 'string' || !/^[a-z][a-z0-9_]*(?:\.(?:[a-z][a-z0-9_]*|0|[1-9][0-9]*))*$/.test(path))
    throw Error('Explicit Terraform field path required');
  const parts = path.split('.');
  if (parts.length > 32 || parts.some((part) => /^[0-9]+$/.test(part) && !Number.isSafeInteger(Number(part))))
    throw Error('Explicit Terraform field path required');
  return parts;
}
var unavailable = () => Error('Terraform resource path is unavailable, sensitive or unresolved');
function clearMask(mask, depth = 0) {
  if (mask === undefined || mask === false) return true;
  if (depth >= 32 || !mask || typeof mask !== 'object') return false;
  return Object.values(mask).every((value) => clearMask(value, depth + 1));
}
function childMask(mask, field) {
  if (mask === undefined || mask === false) return;
  if (!mask || typeof mask !== 'object') throw unavailable();
  return Object.hasOwn(mask, field) ? mask[field] : undefined;
}
function visibleListShape(mask) {
  return (
    mask === undefined ||
    mask === false ||
    Array.isArray(mask) ||
    (mask !== null && typeof mask === 'object' && Object.keys(mask).length === 0)
  );
}
function projectTerraformFieldPath(values, sensitive, unknown, path) {
  const parts = parseTerraformFieldPath(path);
  let selected = values;
  let sensitivity = sensitive;
  let unresolved = unknown;
  for (const field of parts) {
    if (!selected || typeof selected !== 'object' || !Object.hasOwn(selected, field)) throw unavailable();
    if (Array.isArray(selected) && field === 'length') {
      if (!visibleListShape(sensitivity) || !visibleListShape(unresolved)) throw unavailable();
      selected = selected.length;
      sensitivity = undefined;
      unresolved = undefined;
      continue;
    }
    sensitivity = childMask(sensitivity, field);
    unresolved = childMask(unresolved, field);
    selected = selected[field];
  }
  if (selected === undefined || !clearMask(sensitivity) || !clearMask(unresolved)) throw unavailable();
  return selected;
}

// plugins/terraform/src/initialization.ts
import { createHash as createHash7 } from 'node:crypto';
import { constants } from 'node:fs';
import {
  lstat as lstat4,
  mkdir as mkdir2,
  open,
  readdir as readdir2,
  realpath as realpath2,
  unlink as unlink2,
  writeFile as writeFile4,
} from 'node:fs/promises';
import { isAbsolute as isAbsolute2, join as join8, resolve as resolve2 } from 'node:path';

var hash6 = (bytes) => createHash7('sha256').update(bytes).digest('hex');
async function directory(path) {
  const stat = await lstat4(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    stat.mode & 63 ||
    (await realpath2(path)) !== path
  )
    throw Error('Initialization directory custody differs');
  return { dev: stat.dev, ino: stat.ino, uid: stat.uid };
}
async function exists(path) {
  try {
    await lstat4(path);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}
async function bytes(path) {
  const before = await lstat4(path);
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    before.uid !== process.getuid?.() ||
    before.mode & 63
  )
    throw Error('Initialization input custody differs');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (
      opened.dev !== before.dev ||
      opened.ino !== before.ino ||
      opened.size !== before.size ||
      opened.uid !== before.uid ||
      opened.mode !== before.mode ||
      opened.nlink !== 1
    )
      throw Error('Initialization input changed before observation');
    const value = await handle.readFile();
    const after = await handle.stat();
    const pathAfter = await lstat4(path);
    if (
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs ||
      after.nlink !== 1 ||
      after.mode !== before.mode ||
      after.uid !== before.uid ||
      pathAfter.dev !== after.dev ||
      pathAfter.ino !== after.ino ||
      pathAfter.isSymbolicLink()
    )
      throw Error('Initialization input changed during observation');
    return { value, stat: after };
  } finally {
    await handle.close();
  }
}
async function initializeWorkspace(input, options = {}) {
  if (
    !isAbsolute2(input.root) ||
    resolve2(input.root) !== input.root ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(input.deploymentId) ||
    input.manifest.schemaVersion !== 1 ||
    input.manifest.engine !== 'terraform' ||
    input.manifest.deploymentId !== input.deploymentId ||
    typeof input.configuration !== 'string' ||
    typeof input.providerLock !== 'string' ||
    !input.providerLock.trim() ||
    typeof input.cliConfig !== 'string'
  )
    throw Error('Initialization ownership or inputs differ');
  const scope = input.manifest.scope;
  if (
    !scope ||
    !['aws', 'azure'].includes(String(scope.cloud)) ||
    typeof scope.account !== 'string' ||
    !scope.account ||
    typeof scope.region !== 'string' ||
    !scope.region
  )
    throw Error('Initialization cloud scope differs');
  const custody = await directory(input.root);
  const target = join8(input.root, input.deploymentId);
  const intent = join8(input.root, `.initialization-${input.deploymentId}.json`);
  const inputs = new Map([
    ['main.tf.json', Buffer.from(input.configuration)],
    ['.terraform.lock.hcl', Buffer.from(input.providerLock)],
    ['deployment.tfrc', Buffer.from(input.cliConfig)],
    ['deployment.json', Buffer.from(JSON.stringify(input.manifest))],
  ]);
  const record = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      root: input.root,
      custody,
      deploymentId: input.deploymentId,
      manifest: input.manifest,
      inputs: Object.fromEntries([...inputs].map(([name, data]) => [name, hash6(data)])),
    }),
  );
  const write = options.write ?? ((path, data) => writeFile4(path, data, { mode: 384, flag: 'wx' }));
  const release = await acquireProcessLock(join8(input.root, `.initialization-${input.deploymentId}-lock`));
  try {
    if (await exists(intent)) {
      const original = await bytes(intent);
      if (!original.value.equals(record)) throw Error('Original initialization intent differs');
    } else {
      if (options.recoverOnly) throw Error('Original initialization intent is unavailable');
      if (await exists(target))
        throw Object.assign(Error('Existing workspace requires qualified resume'), { code: 'EEXIST' });
      await write(intent, record);
    }
    if (JSON.stringify(await directory(input.root)) !== JSON.stringify(custody))
      throw Error('Initialization parent changed');
    if (!(await exists(target))) await mkdir2(target, { mode: 448 });
    const targetCustody = await directory(target);
    const names = await readdir2(target);
    if (names.some((name) => !inputs.has(name))) throw Error('Unqualified initialization artifact blocks recovery');
    for (const [name, data] of inputs) {
      const path = join8(target, name);
      if (await exists(path)) {
        const observed = await bytes(path);
        if (observed.value.length > data.length || !data.subarray(0, observed.value.length).equals(observed.value))
          throw Error('Original initialization bytes conflict');
      }
    }
    for (const [name, data] of inputs) {
      const path = join8(target, name);
      if (!(await exists(path))) await write(path, data);
      else {
        const observed = await bytes(path);
        if (observed.value.length > data.length || !data.subarray(0, observed.value.length).equals(observed.value))
          throw Error('Original initialization bytes conflict');
        if (observed.value.length !== data.length) {
          const handle = await open(path, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
          try {
            const stat = await handle.stat();
            if (
              stat.dev !== observed.stat.dev ||
              stat.ino !== observed.stat.ino ||
              stat.uid !== process.getuid?.() ||
              stat.nlink !== 1 ||
              stat.size !== observed.value.length ||
              stat.mode & 63
            )
              throw Error('Original initialization append custody differs');
            await handle.writeFile(data.subarray(observed.value.length));
          } finally {
            await handle.close();
          }
        }
      }
      if (!(await bytes(path)).value.equals(data)) throw Error('Original initialization input is incomplete');
      if (JSON.stringify(await directory(target)) !== JSON.stringify(targetCustody))
        throw Error('Initialization workspace changed');
    }
    if (!(await bytes(intent)).value.equals(record)) throw Error('Initialization intent changed before completion');
    await unlink2(intent);
  } finally {
    await release();
  }
}

// plugins/terraform/src/runner.ts
var planApplicationFlag = ['apply', 'able'].join('');
var cliConfig = `provider_installation {
  direct {}
}
disable_checkpoint = true
`;
var digest2 = (value) => createHash8('sha256').update(value).digest('hex');
function object6(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Terraform JSON object is malformed');
  return value;
}
function decode(value) {
  try {
    return object6(JSON.parse(value));
  } catch {
    throw new Error('Terraform returned malformed JSON');
  }
}
var safeId = /^[a-z][a-z0-9-]{0,62}$/;
function canonical3(value) {
  if (Array.isArray(value)) return `[${value.map(canonical3).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical3(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function changeActions(value, output = false, relinquishment = false) {
  const allowed = output
    ? ['no-op', 'create', 'update', 'delete']
    : [
        'no-op',
        'read',
        'create',
        'update',
        'delete',
        'delete,create',
        'create,delete',
        ...(relinquishment ? ['forget'] : []),
      ];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.includes(',')) ||
    !allowed.includes(value.join(','))
  )
    throw new Error('Terraform change actions are malformed or unsupported');
  return value;
}
function decodeSavedPlanJournal(journalBytes) {
  const journal = decode(journalBytes.toString());
  const journalKeys = [
    'receipt',
    'state',
    ...(Object.hasOwn(journal, 'reconciledEvidenceSha256') ? ['reconciledEvidenceSha256'] : []),
    ...(Object.hasOwn(journal, 'execution') ? ['execution'] : []),
  ];
  if (
    canonical3(Object.keys(journal).sort()) !== canonical3(journalKeys.sort()) ||
    !['planned', 'applying', 'applied'].includes(String(journal.state)) ||
    (Object.hasOwn(journal, 'reconciledEvidenceSha256') &&
      (journal.state !== 'applied' ||
        typeof journal.reconciledEvidenceSha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(journal.reconciledEvidenceSha256)))
  )
    throw Error('Current saved-plan journal schema differs');
  const value = object6(journal.receipt),
    required = [
      'schemaVersion',
      'deploymentId',
      'engine',
      'backendIdentity',
      'configurationSha256',
      'providerLockSha256',
      'planSha256',
      'changes',
      'noChanges',
    ],
    optional = ['actionInvocations', 'imports', 'relinquishments', 'operation', 'refreshOriginSha256'].filter((key) =>
      Object.hasOwn(value, key),
    );
  if (
    canonical3(Object.keys(value).sort()) !== canonical3([...required, ...optional].sort()) ||
    value.schemaVersion !== 1 ||
    typeof value.noChanges !== 'boolean' ||
    !Array.isArray(value.changes)
  )
    throw Error('Current saved-plan receipt schema differs');
  for (const change of value.changes) {
    const row = object6(change);
    if (
      canonical3(Object.keys(row).sort()) !== canonical3(['actions', 'address', 'type']) ||
      typeof row.address !== 'string' ||
      !row.address ||
      /[\r\n]/.test(row.address) ||
      typeof row.type !== 'string' ||
      !/^[a-z][a-z0-9_]*$/.test(row.type)
    )
      throw Error('Current saved-plan changes are malformed');
    changeActions(row.actions, false, Object.hasOwn(value, 'relinquishments'));
  }
  if (new Set(value.changes.map((row) => object6(row).address)).size !== value.changes.length)
    throw Error('Current saved-plan changes contain duplicate addresses');
  if (
    Object.hasOwn(value, 'refreshOriginSha256') &&
    (typeof value.refreshOriginSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.refreshOriginSha256) ||
      value.noChanges !== true ||
      value.changes.some((change) => object6(change).actions.join(',') !== 'no-op') ||
      ['operation', 'actionInvocations', 'imports', 'relinquishments'].some((key) => Object.hasOwn(value, key)))
  )
    throw Error('Current saved-plan refresh origin is malformed');
  if (Object.hasOwn(value, 'operation') && value.operation !== 'destroy')
    throw Error('Current saved-plan operation differs');
  if (Object.hasOwn(value, 'actionInvocations')) {
    if (!Array.isArray(value.actionInvocations) || !value.actionInvocations.length)
      throw Error('Current action intents are malformed');
    for (const intent of value.actionInvocations) validateActionIntent(intent);
    if (
      new Set(value.actionInvocations.map((intent) => object6(intent).address)).size !== value.actionInvocations.length
    )
      throw Error('Current action intents contain duplicate addresses');
  }
  if (Object.hasOwn(value, 'imports')) validateImportIntents(value.imports);
  if (Object.hasOwn(value, 'relinquishments')) validateImportIntents(value.relinquishments);
  if (Object.hasOwn(journal, 'execution')) {
    const execution = object6(journal.execution),
      executable = object6(execution.terraform);
    const intents = value.actionInvocations ?? [];
    if (
      canonical3(Object.keys(execution).sort()) !== canonical3(['planArgs', 'terraform']) ||
      canonical3(Object.keys(executable).sort()) !== canonical3(['path', 'sha256']) ||
      typeof executable.path !== 'string' ||
      !isAbsolute3(executable.path) ||
      /[\r\n\0]/.test(executable.path) ||
      typeof executable.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(executable.sha256) ||
      intents.length > 1 ||
      canonical3(execution.planArgs) !==
        canonical3([
          'plan',
          '-input=false',
          '-lock=true',
          '-lock-timeout=60s',
          '-refresh=true',
          '-out=saved.tfplan',
          ...(intents.length ? [`-invoke=${intents[0].address}`] : []),
          ...(value.operation === 'destroy' ? ['-destroy'] : []),
        ])
    )
      throw Error('Current saved-plan execution provenance is malformed');
  }
  return {
    receipt: structuredClone(value),
    state: journal.state,
    ...(Object.hasOwn(journal, 'execution')
      ? {
          executionSha256: digest2(canonical3(journal.execution)),
          ordinaryRefreshEnabled:
            !Object.hasOwn(value, 'operation') &&
            !Object.hasOwn(value, 'actionInvocations') &&
            !Object.hasOwn(value, 'imports') &&
            !Object.hasOwn(value, 'relinquishments'),
        }
      : {}),
  };
}
function transitionSavedPlanJournal(journal, state, receipt, reconciledEvidenceSha256) {
  const original = decodeSavedPlanJournal(Buffer.from(JSON.stringify(journal)));
  if (canonical3(original.receipt) !== canonical3(receipt))
    throw Error('Saved-plan journal transition receipt differs');
  const next = {
    state,
    receipt: structuredClone(receipt),
    ...(Object.hasOwn(journal, 'execution') ? { execution: structuredClone(journal.execution) } : {}),
    ...(reconciledEvidenceSha256 === undefined ? {} : { reconciledEvidenceSha256 }),
  };
  decodeSavedPlanJournal(Buffer.from(JSON.stringify(next)));
  return next;
}
function validateActionIntent(intent) {
  if (
    !intent ||
    Object.keys(intent).sort().join(',') !== 'address,configValuesSha256,providerName,type' ||
    Object.values(intent).some((value) => typeof value !== 'string') ||
    !/^[a-z][a-z0-9_]*$/.test(intent.type) ||
    !new RegExp(`^action\\.${intent.type}\\.[a-z][a-z0-9_]*(?:\\["[a-z][a-z0-9_-]*"\\])?$`).test(intent.address) ||
    !/^[a-z0-9.-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(intent.providerName) ||
    !/^[a-f0-9]{64}$/.test(intent.configValuesSha256)
  )
    throw new Error('Explicit action address, provider and configuration digest required');
}
function validateImportIntents(intents) {
  if (
    !Array.isArray(intents) ||
    !intents.length ||
    new Set(intents.map((i) => i?.address)).size !== intents.length ||
    intents.some(
      (i) =>
        !i ||
        Object.keys(i).sort().join(',') !== 'address,idSha256,providerName,type' ||
        typeof i.type !== 'string' ||
        !/^[a-z][a-z0-9_]*$/.test(i.type) ||
        typeof i.address !== 'string' ||
        !new RegExp(`^${i.type}\\.[a-z][a-z0-9_]*$`).test(i.address) ||
        typeof i.providerName !== 'string' ||
        !/^registry\.terraform\.io\/[a-z0-9_-]+\/[a-z0-9_-]+$/.test(i.providerName) ||
        typeof i.idSha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(i.idSha256),
    )
  )
    throw new Error('Explicit unique import address, provider and ID digest required');
}
function inspectImports(plan, expected) {
  if (expected) validateImportIntents(expected);
  const rows = plan.resource_changes ?? [];
  if (!Array.isArray(rows)) throw new Error('Terraform import resource inventory is malformed');
  const found = [];
  for (const value of rows) {
    const row = object6(value);
    const change = object6(row.change);
    if (change.importing === undefined || change.importing === null) continue;
    if (!expected) throw new Error('Terraform state import requires a separately qualified ownership contract');
    const intent = expected.find((i) => i.address === row.address);
    const importing = object6(change.importing);
    if (
      !intent ||
      found.some((i) => i.address === row.address) ||
      row.mode !== 'managed' ||
      row.type !== intent.type ||
      row.provider_name !== intent.providerName ||
      row.previous_address !== undefined ||
      row.deposed !== undefined ||
      Object.keys(importing).some((k) => !['id', 'unknown'].includes(k)) ||
      (importing.unknown !== undefined && importing.unknown !== false) ||
      typeof importing.id !== 'string' ||
      !importing.id.length ||
      digest2(importing.id) !== intent.idSha256 ||
      changeActions(change.actions).join(',') !== 'no-op'
    )
      throw new Error('Terraform import identity is unresolved, duplicated, foreign or mutating');
    found.push({ ...intent });
  }
  if (
    expected &&
    (found.length !== expected.length ||
      rows.some((v) => changeActions(object6(object6(v).change).actions).join(',') !== 'no-op') ||
      Object.values(object6(plan.output_changes ?? {})).some(
        (v) => changeActions(object6(v).actions, true).join(',') !== 'no-op',
      ))
  )
    throw new Error('Terraform import-only plan contains missing imports or unrelated changes');
  return found.sort((a, b) => a.address.localeCompare(b.address));
}
function validateRelinquishmentIntents(intents) {
  try {
    validateImportIntents(intents);
  } catch {
    throw Error('Explicit unique relinquishment address, provider and ID digest required');
  }
}
function inspectRelinquishments(plan, expected) {
  if (expected) validateRelinquishmentIntents(expected);
  const rows = plan.resource_changes ?? [];
  if (!Array.isArray(rows)) throw Error('Terraform relinquishment inventory is malformed');
  const found = [];
  for (const value of rows) {
    const row = object6(value),
      change = object6(row.change);
    if (Array.isArray(change.actions) && change.actions.join(',') === 'forget') {
      if (!expected) throw Error('Terraform state relinquishment requires a separately qualified ownership contract');
      const intent = expected.find((i) => i.address === row.address);
      const before = object6(change.before);
      const sensitivity = change.before_sensitive;
      if (
        !intent ||
        found.some((i) => i.address === row.address) ||
        row.mode !== 'managed' ||
        row.type !== intent.type ||
        row.provider_name !== intent.providerName ||
        row.previous_address !== undefined ||
        row.deposed !== undefined ||
        (change.importing !== undefined && change.importing !== null) ||
        typeof before.id !== 'string' ||
        !before.id.length ||
        digest2(before.id) !== intent.idSha256 ||
        sensitivity === true ||
        (sensitivity !== undefined &&
          sensitivity !== false &&
          object6(sensitivity).id !== undefined &&
          object6(sensitivity).id !== false) ||
        change.after !== null ||
        !allFalse(change.after_unknown)
      )
        throw Error('Terraform relinquishment identity is unresolved, sensitive, duplicated, foreign or mutating');
      found.push({ ...intent });
    } else if (expected && changeActions(change.actions).join(',') !== 'no-op') {
      throw Error('Terraform relinquishment-only plan contains unrelated resource changes');
    }
  }
  if (
    expected &&
    (found.length !== expected.length ||
      Object.values(object6(plan.output_changes ?? {})).some(
        (v) => changeActions(object6(v).actions, true).join(',') !== 'no-op',
      ) ||
      !Array.isArray(plan.deferred_changes ?? []) ||
      plan.deferred_changes?.length)
  )
    throw Error('Terraform relinquishment-only plan contains missing withdrawals, output changes or deferred evidence');
  return found.sort((a, b) => a.address.localeCompare(b.address));
}
function allFalse(value) {
  return value === false || (value !== null && typeof value === 'object' && Object.values(value).every(allFalse));
}
function inspectActionInvocations(plan, expected) {
  const invocations = plan.action_invocations === undefined ? [] : plan.action_invocations;
  const deferred = plan.deferred_action_invocations === undefined ? [] : plan.deferred_action_invocations;
  if (
    !Array.isArray(invocations) ||
    !Array.isArray(deferred) ||
    deferred.length ||
    invocations.length !== (expected ? 1 : 0)
  )
    throw new Error('Terraform actions are unrequested, missing, duplicated or deferred');
  if (!expected) return [];
  const action = object6(invocations[0]);
  if (
    action.address !== expected.address ||
    action.type !== expected.type ||
    action.provider_name !== expected.providerName ||
    action.lifecycle_action_trigger !== undefined ||
    Object.keys(object6(action.invoke_action_trigger)).length ||
    !allFalse(action.config_unknown) ||
    !allFalse(action.config_sensitive) ||
    digest2(canonical3(object6(action.config_values))) !== expected.configValuesSha256
  )
    throw new Error('Terraform action identity, trigger or configuration differs');
  return [{ ...expected }];
}
async function privateDirectory(path, create = true) {
  if (create) await mkdir3(path, { recursive: true, mode: 448 });
  const stat = await lstat5(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (await realpath3(path)) !== path ||
    (!create && (stat.mode & 63) !== 0)
  )
    throw new Error('Terraform storage ownership is invalid');
  if (create) await chmod(path, 448);
}
async function privateRead(path) {
  const stat = await lstat5(path);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 63) !== 0
  )
    throw new Error('Terraform artifact ownership is invalid');
  return readFile5(path);
}
async function persist(path, value) {
  const temporary = `${path}.new`;
  await writeFile5(temporary, JSON.stringify(value), { mode: 384, flag: 'wx' });
  await rename3(temporary, path);
}
function terraformExecutor(
  limits = {
    timeoutMs: 900000,
    applyTimeoutMs: 3600000,
    maxOutputBytes: 64 * 1024 * 1024,
    killAfterMs: 5000,
  },
  retainFailure = false,
) {
  return async ({ cwd, args, env, signal, expectedExecutable }) => {
    signal?.throwIfAborted();
    const selected = Bun.which('terraform', { PATH: env.PATH ?? process.env.PATH ?? '/usr/bin:/bin' });
    if (!selected) throw Error('Terraform executable is unavailable');
    const executable = await executableIdentity(selected);
    if (expectedExecutable && encode(executable) !== encode(expectedExecutable))
      throw Error('Terraform executable differs before execution');
    const child = Bun.spawn(['/bin/sh', '-c', 'umask 077; exec "$@"', 'ce-terraform', executable.path, ...args], {
      cwd,
      env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    let failure;
    let escalation;
    const stop = (reason) => {
      if (failure) return;
      failure = reason;
      child.kill('SIGTERM');
      escalation = setTimeout(() => child.kill('SIGKILL'), limits.killAfterMs);
    };
    const abort = () => stop('Terraform operation cancelled');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timeoutMs = args[0] === 'apply' ? limits.applyTimeoutMs : limits.timeoutMs;
    const timer = setTimeout(() => stop('Terraform operation deadline exceeded'), timeoutMs);
    const categories = new Set();
    const collect = async (stream, retain, classify = false) => {
      const reader = stream.getReader();
      const chunks = [];
      let size = 0;
      let tail = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limits.maxOutputBytes) stop('Terraform response exceeded size limit');
          if (retain && !failure) chunks.push(value);
          if (classify && !failure) {
            const text = tail + Buffer.from(value).toString('utf8');
            for (const category of terraformFailureCategories(text)) categories.add(category);
            tail = text.slice(-512);
          }
        }
      } finally {
        reader.releaseLock();
      }
      return retain && !failure ? Buffer.concat(chunks).toString('utf8') : '';
    };
    try {
      const [stdout, stderr, code] = await Promise.all([
        collect(child.stdout, true),
        collect(child.stderr, retainFailure, true),
        child.exited,
      ]);
      if (failure) throw new Error(failure);
      if (code !== 0 && args[0] === 'validate') {
        try {
          const diagnostics = JSON.parse(stdout).diagnostics;
          if (Array.isArray(diagnostics)) {
            for (const item of diagnostics)
              if (item?.severity === 'error' && typeof item.summary === 'string')
                for (const category of terraformFailureCategories(`Error: ${item.summary}`)) categories.add(category);
          }
        } catch {}
      }
      const failureCategory = categories.size === 1 ? [...categories][0] : 'unknown';
      if (code !== 0 && retainFailure) {
        await privateDirectory(cwd);
        const directory = join9(cwd, 'failure-diagnostics');
        await privateDirectory(directory);
        await persist(join9(directory, `${randomUUID3()}.json`), {
          schemaVersion: 1,
          observedAt: new Date().toISOString(),
          operation: args[0],
          exitCode: code,
          category: failureCategory,
          stdout,
          stderr,
        });
      }
      if (encode(await executableIdentity(executable.path)) !== encode(executable))
        throw Error('Terraform executable changed during execution');
      return code === 0 ? { code, stdout, executable } : { code, stdout: '', failureCategory };
    } catch {
      stop('Terraform process failed');
      await child.exited;
      throw new Error(failure ?? 'Terraform process failed');
    } finally {
      clearTimeout(timer);
      if (escalation) clearTimeout(escalation);
      signal?.removeEventListener('abort', abort);
    }
  };
}
var executeTerraform = terraformExecutor(undefined, true);

class TerraformRunner {
  root;
  execute;
  independentVerifier;
  #directory;
  #manifest;
  #busy = false;
  #executorIdentity;
  constructor(root, execute = executeTerraform, independentVerifier = executeIndependentCleanup) {
    this.root = root;
    this.execute = execute;
    this.independentVerifier = independentVerifier;
    if (!isAbsolute3(root) || resolve3(root) !== root) throw new Error('Terraform storage must be an absolute path');
  }
  async prepare(deployment, env = process.env, signal) {
    return this.#prepare(deployment, false, env, signal);
  }
  async recoverPreparation(deployment, env = process.env, signal) {
    return this.#prepare(deployment, true, env, signal);
  }
  async #prepare(deployment, recoverOnly, env, signal) {
    deployment = structuredClone(deployment);
    env = { ...env };
    signal?.throwIfAborted();
    if (deployment.schemaVersion !== 1 || deployment.engine !== 'terraform' || !safeId.test(deployment.deploymentId))
      throw new Error('Terraform deployment identity or owning engine is unsupported');
    if (deployment.stage !== undefined && !safeId.test(deployment.stage))
      throw new Error('Invalid Terraform stage identity');
    if (!/^\d+\.\d+\.\d+$/.test(deployment.terraformVersion) || !deployment.providerLock.trim())
      throw new Error('Exact Terraform version and provider lock are required');
    const configuration = decode(deployment.configuration);
    if (
      object6(configuration.terraform ?? {}).backend ||
      object6(configuration.terraform ?? {}).cloud ||
      deployment.backendIdentity !==
        `local:${deployment.deploymentId}${deployment.stage ? `:stage:${deployment.stage}` : ''}`
    )
      throw new Error('This runner currently admits isolated local backends only');
    if (!deployment.scope.account || !deployment.scope.region || !['aws', 'azure'].includes(deployment.scope.cloud))
      throw new Error('Explicit deployment scope is required');
    await privateDirectory(this.root, !recoverOnly);
    const runtime = await this.execute({
      cwd: this.root,
      args: ['version', '-json'],
      env: { ...this.#environment(env, this.root), TF_CLI_CONFIG_FILE: '/dev/null', CHECKPOINT_DISABLE: '1' },
      signal,
      expectedExecutable: this.#executorIdentity,
    });
    if (runtime.code !== 0) throw new TerraformCommandError('version', runtime.code, runtime.failureCategory);
    if (decode(runtime.stdout).terraform_version !== deployment.terraformVersion)
      throw Error('Terraform version changed before workspace creation');
    if (runtime.executable && this.#executorIdentity && encode(runtime.executable) !== encode(this.#executorIdentity))
      throw Error('Terraform executable changed before workspace creation');
    signal?.throwIfAborted();
    const directory = join9(this.root, deployment.deploymentId);
    const { configuration: source, providerLock, ...identity } = deployment;
    const manifest = { ...identity, configurationSha256: digest2(source), providerLockSha256: digest2(providerLock) };
    await initializeWorkspace(
      {
        root: this.root,
        deploymentId: deployment.deploymentId,
        manifest,
        configuration: source,
        providerLock,
        cliConfig,
      },
      { recoverOnly },
    );
    this.#directory = directory;
    this.#manifest = manifest;
    this.#executorIdentity = runtime.executable ?? this.#executorIdentity;
  }
  async readConfigurationSha256() {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      return this.#state().manifest.configurationSha256;
    });
  }
  async readConfiguration(expectedSha256) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      if (manifest.configurationSha256 !== expectedSha256) throw new Error('Terraform configuration snapshot is stale');
      const configuration = await privateRead(join9(directory, 'main.tf.json'));
      if (digest2(configuration) !== expectedSha256) throw new Error('Terraform configuration snapshot changed');
      return configuration.toString();
    });
  }
  async reconcileApplyFromEvidence(receipt, evidenceSha256) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
      if (
        !['applying', 'applied'].includes(String(journal.state)) ||
        canonical3(receipt) !== canonical3(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== manifest.deploymentId ||
        receipt.backendIdentity !== manifest.backendIdentity ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan'))) ||
        !/^[a-f0-9]{64}$/.test(evidenceSha256)
      )
        throw new Error('Terraform interrupted apply evidence differs from the exact saved plan');
      await this.#transitionSavedPlanJournal(journal, 'applied', receipt, evidenceSha256);
    });
  }
  async #transitionSavedPlanJournal(journal, state, receipt, evidenceSha256) {
    const next = transitionSavedPlanJournal(journal, state, receipt, evidenceSha256);
    const path = join9(this.#state().directory, 'plan-receipt.json');
    const current = decode((await privateRead(path)).toString());
    if (canonical3(current) !== canonical3(journal))
      throw Error('Saved-plan journal changed before lifecycle publication');
    await this.#replacePrivate(path, JSON.stringify(next));
    return next;
  }
  async reviseConfiguration(expectedSha256, configuration) {
    return this.#exclusive(() => this.#reviseConfiguration(expectedSha256, configuration));
  }
  async #reviseConfiguration(expectedSha256, configuration) {
    await this.#verifyInputs();
    const { directory, manifest } = this.#state();
    if (manifest.configurationSha256 !== expectedSha256) throw new Error('Terraform configuration revision is stale');
    this.#validateRevision(configuration, (await privateRead(join9(directory, 'main.tf.json'))).toString());
    const nextSha256 = digest2(configuration);
    if (nextSha256 === expectedSha256) return nextSha256;
    let receipt;
    try {
      receipt = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (receipt?.state === 'applying')
      throw new Error('Reconcile interrupted Terraform apply before revising configuration');
    const transition = {
      previous: manifest,
      next: { ...manifest, configurationSha256: nextSha256 },
      configuration,
      archiveId: randomUUID3(),
    };
    await this.#replacePrivate(join9(directory, 'configuration-transition.json'), JSON.stringify(transition));
    await this.#recoverRevision();
    return nextSha256;
  }
  async readUnsubmittedPlanCancellation(receipt, expectedSha256, nextSha256, evidenceSha256, signal) {
    return this.#readCancellationProvenance(receipt, expectedSha256, nextSha256, evidenceSha256, signal);
  }
  async readCancelledPlanContinuation(
    receipt,
    expectedSha256,
    nextSha256,
    evidenceSha256,
    continuationReceipt,
    signal,
  ) {
    signal?.throwIfAborted();
    continuationReceipt = decodeSavedPlanJournal(
      Buffer.from(JSON.stringify({ state: 'planned', receipt: continuationReceipt })),
    ).receipt;
    const observed = await this.#readCancellationProvenance(
      receipt,
      expectedSha256,
      nextSha256,
      evidenceSha256,
      signal,
      continuationReceipt,
    );
    if (
      !observed.continuation ||
      observed.status !== 'cancelled' ||
      typeof observed.cancellationRecordSha256 !== 'string' ||
      typeof observed.originalReceiptSha256 !== 'string'
    )
      throw Error('Cancelled continuation lacks exact completed original cancellation');
    return {
      schemaVersion: 1,
      scope: 'exact-cancelled-plan-current-continuation-provenance',
      manifestSha256: observed.manifestSha256,
      currentConfigurationSha256: observed.currentConfigurationSha256,
      cancellationRecordSha256: observed.cancellationRecordSha256,
      originalReceiptSha256: observed.originalReceiptSha256,
      originalArchiveSha256s: observed.originalArchiveSha256s,
      continuation: observed.continuation,
      cancellationQualified: true,
      planSemanticsQualified: false,
      applicationOutcomeQualified: false,
      runnerRetirementQualified: false,
      retirementQualified: false,
    };
  }
  async #readCancellationProvenance(receipt, expectedSha256, nextSha256, evidenceSha256, signal, continuationReceipt) {
    signal?.throwIfAborted();
    receipt =
      receipt === undefined
        ? undefined
        : decodeSavedPlanJournal(Buffer.from(JSON.stringify({ state: 'planned', receipt }))).receipt;
    if (![expectedSha256, nextSha256, evidenceSha256].every((value) => /^[a-f0-9]{64}$/.test(value)))
      throw Error('Cancellation provenance digests are malformed');
    return this.#exclusive(async () => {
      signal?.throwIfAborted();
      await this.#verifyInputs();
      const { directory, manifest } = this.#state(),
        manifestSha256 = digest2(canonical3(manifest));
      if (
        receipt &&
        (receipt.configurationSha256 !== expectedSha256 ||
          receipt.deploymentId !== manifest.deploymentId ||
          receipt.backendIdentity !== manifest.backendIdentity ||
          receipt.providerLockSha256 !== manifest.providerLockSha256)
      )
        throw Error('Cancellation provenance original receipt ownership differs');
      const bound = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        backendIdentity: manifest.backendIdentity,
        providerLockSha256: manifest.providerLockSha256,
        expectedSha256,
        nextSha256,
        receipt: receipt ?? null,
        evidenceSha256,
      };
      const path = join9(
        directory,
        `configuration-cancellation-${digest2(canonical3({ receipt: receipt ?? null, expectedSha256, nextSha256 }))}.json`,
      );
      const reads = new Map();
      const read = async (selected) => {
        signal?.throwIfAborted();
        let bytes;
        try {
          bytes = await privateRead(selected);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        const sha256 = bytes ? digest2(bytes) : null;
        if (reads.has(selected) && reads.get(selected) !== sha256)
          throw Error('Cancellation provenance bytes changed during collection');
        reads.set(selected, sha256);
        return bytes;
      };
      let continuation;
      let originalHistorySha256;
      const record = await read(path);
      let status = 'absent';
      let originalArchiveSha256s = [];
      if (record) {
        if (canonical3(decode(record.toString())) !== canonical3(bound))
          throw Error('Cancellation provenance source evidence differs');
        if (![expectedSha256, nextSha256].includes(manifest.configurationSha256))
          throw Error('Cancellation provenance current configuration differs');
        const journalBytes = await read(join9(directory, 'plan-receipt.json')),
          savedBytes = await read(join9(directory, 'saved.tfplan'));
        const journal = journalBytes ? decodeSavedPlanJournal(journalBytes) : undefined;
        const originalJournal = journal && receipt && canonical3(journal.receipt) === canonical3(receipt);
        if (originalJournal && journal.state !== 'planned')
          throw Error('Cancellation provenance original plan was submitted');
        if (originalJournal && savedBytes && digest2(savedBytes) !== receipt?.planSha256)
          throw Error('Cancellation provenance original saved bytes differ');
        if (!journal && savedBytes && (!receipt || digest2(savedBytes) !== receipt.planSha256))
          throw Error('Cancellation provenance has foreign orphan plan bytes');
        if (
          journal &&
          !originalJournal &&
          !continuationReceipt &&
          (!savedBytes ||
            journal.state !== 'planned' ||
            journal.receipt.noChanges !== true ||
            journal.receipt.configurationSha256 !== manifest.configurationSha256 ||
            journal.receipt.deploymentId !== manifest.deploymentId ||
            journal.receipt.backendIdentity !== manifest.backendIdentity ||
            journal.receipt.providerLockSha256 !== manifest.providerLockSha256 ||
            journal.receipt.planSha256 !== digest2(savedBytes))
        )
          throw Error('Cancellation provenance has another submitted or changing plan');
        if (continuationReceipt) {
          if (
            !receipt ||
            !journalBytes ||
            !savedBytes ||
            !journal ||
            originalJournal ||
            manifest.configurationSha256 !== nextSha256 ||
            canonical3(journal.receipt) !== canonical3(continuationReceipt) ||
            journal.receipt.configurationSha256 !== nextSha256 ||
            journal.receipt.deploymentId !== manifest.deploymentId ||
            journal.receipt.backendIdentity !== manifest.backendIdentity ||
            journal.receipt.providerLockSha256 !== manifest.providerLockSha256 ||
            journal.receipt.planSha256 !== digest2(savedBytes) ||
            journal.ordinaryRefreshEnabled !== true ||
            !journal.executionSha256
          )
            throw Error('Cancelled continuation lacks exact current ordinary-refresh journal/receipt/bytes');
          continuation = {
            receiptSha256: digest2(canonical3(continuationReceipt)),
            state: journal.state,
            journalSha256: digest2(journalBytes),
            savedPlanSha256: digest2(savedBytes),
            executionSha256: journal.executionSha256,
            ordinaryRefreshEnabled: true,
          };
        }
        const history = receipt ? await this.#readPlanApplicationHistory(receipt, signal, false) : undefined;
        if (history?.incompleteArchives || history?.matches.some((entry) => entry.state !== 'planned'))
          throw Error('Cancellation provenance original archive is unresolved');
        originalHistorySha256 = history ? digest2(canonical3(history)) : undefined;
        originalArchiveSha256s = history?.matches.map((entry) => entry.archiveSha256).toSorted() ?? [];
        const activeOriginal = originalJournal && savedBytes && manifest.configurationSha256 === expectedSha256;
        if (receipt && !originalArchiveSha256s.length && !activeOriginal)
          throw Error('Cancellation provenance lacks exact unsubmitted original archive');
        const originalRemnants = originalJournal || (!journal && Boolean(savedBytes));
        status = manifest.configurationSha256 === nextSha256 && !originalRemnants ? 'cancelled' : 'pending';
      }
      await this.#verifyInputs();
      if (digest2(canonical3(this.#state().manifest)) !== manifestSha256)
        throw Error('Cancellation provenance manifest changed during collection');
      for (const selected of reads.keys()) await read(selected);
      if (continuationReceipt) {
        if (!receipt || status !== 'cancelled' || !continuation || !originalHistorySha256)
          throw Error('Cancelled continuation lacks exact completed original cancellation');
        const rechecked = await this.#readPlanApplicationHistory(receipt, signal, false);
        if (digest2(canonical3(rechecked)) !== originalHistorySha256)
          throw Error('Cancelled continuation original archive changed during collection');
        for (const selected of reads.keys()) await read(selected);
      }
      signal?.throwIfAborted();
      return {
        schemaVersion: 1,
        scope: 'exact-unsubmitted-plan-cancellation-provenance',
        ...(continuation ? { continuation } : {}),
        status,
        manifestSha256,
        cancellationRecordSha256: record ? digest2(record) : null,
        originalReceiptSha256: receipt ? digest2(canonical3(receipt)) : null,
        originalArchiveSha256s,
        currentConfigurationSha256: manifest.configurationSha256,
        cancellationQualified: status === 'cancelled',
        applicationOutcomeQualified: false,
        runnerRetirementQualified: false,
        retirementQualified: false,
      };
    });
  }
  async cancelUnsubmittedPlan(receipt, expectedSha256, configuration, evidenceSha256) {
    receipt = receipt === undefined ? undefined : structuredClone(object6(receipt));
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const nextSha256 = digest2(configuration);
      if (!/^[a-f0-9]{64}$/.test(expectedSha256) || !/^[a-f0-9]{64}$/.test(evidenceSha256))
        throw new Error('Unsubmitted cancellation evidence is malformed');
      const cancellation = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        backendIdentity: manifest.backendIdentity,
        providerLockSha256: manifest.providerLockSha256,
        expectedSha256,
        nextSha256,
        receipt: receipt ?? null,
        evidenceSha256,
      };
      const recordPath = join9(
        directory,
        `configuration-cancellation-${digest2(canonical3({ receipt: receipt ?? null, expectedSha256, nextSha256 }))}.json`,
      );
      const readOptional = async (path) => {
        try {
          return await privateRead(path);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      };
      const recorded = await readOptional(recordPath);
      if (recorded && canonical3(decode(recorded.toString())) !== canonical3(cancellation))
        throw new Error('Unsubmitted cancellation source evidence changed');
      const retireOriginalPlan = async () => {
        const currentJournal = await readOptional(join9(directory, 'plan-receipt.json'));
        const savedPlan = await readOptional(join9(directory, 'saved.tfplan'));
        if (currentJournal) {
          const journal = decodeSavedPlanJournal(currentJournal);
          const currentReceipt = journal.receipt;
          if (receipt && journal.state === 'planned' && canonical3(currentReceipt) === canonical3(receipt)) {
            if (savedPlan && digest2(savedPlan) !== receipt.planSha256)
              throw new Error('Cancelled saved plan bytes changed');
            await rm2(join9(directory, 'saved.tfplan'), { force: true });
            await rm2(join9(directory, 'plan-receipt.json'));
          } else if (
            journal.state !== 'planned' ||
            currentReceipt.noChanges !== true ||
            (await this.#applicationState(currentReceipt)) !== 'planned'
          )
            throw new Error('Unsubmitted cancellation recovery found another submitted or changing plan');
        } else if (savedPlan) {
          if (!receipt || digest2(savedPlan) !== receipt.planSha256)
            throw new Error('Unsubmitted cancellation recovery has an unbound saved plan');
          await rm2(join9(directory, 'saved.tfplan'));
        }
      };
      if (recorded && manifest.configurationSha256 === nextSha256) {
        if (receipt) {
          const activeJournal = await readOptional(join9(directory, 'plan-receipt.json'));
          const activePlan = await readOptional(join9(directory, 'saved.tfplan'));
          if (expectedSha256 === nextSha256 && activeJournal && activePlan) {
            const active = decodeSavedPlanJournal(activeJournal);
            if (canonical3(active.receipt) === canonical3(receipt)) {
              if ((await this.#applicationState(receipt)) !== 'planned')
                throw Error('Unsubmitted cancellation cannot recover a submitted plan');
              await this.#archivePlanAttempt();
            }
          }
          const original = await this.#readPlanApplicationHistory(receipt, undefined, false);
          if (
            !original.matches.length ||
            original.incompleteArchives ||
            original.matches.some((entry) => entry.state !== 'planned')
          )
            throw Error('Unsubmitted cancellation recovery lacks exact unsubmitted archived plan');
        }
        await retireOriginalPlan();
        return nextSha256;
      }
      if (manifest.configurationSha256 !== expectedSha256)
        throw new Error('Unsubmitted cancellation configuration is stale');
      if (receipt) {
        if ((await this.#applicationState(receipt)) !== 'planned')
          throw new Error('Unsubmitted cancellation cannot revise an applying or applied plan');
      } else if (
        (await readOptional(join9(directory, 'plan-receipt.json'))) ||
        (await readOptional(join9(directory, 'saved.tfplan')))
      )
        throw new Error('Unsubmitted cancellation requires the original saved-plan receipt');
      this.#validateRevision(configuration, (await privateRead(join9(directory, 'main.tf.json'))).toString());
      if (!recorded) await this.#replacePrivate(recordPath, JSON.stringify(cancellation));
      await this.#archivePlanAttempt();
      const result = await this.#reviseConfiguration(expectedSha256, configuration);
      await retireOriginalPlan();
      return result;
    });
  }
  #validateRevision(configuration, previousConfiguration) {
    const next = decode(configuration);
    const terraform = object6(next.terraform ?? {});
    if (terraform.backend || terraform.cloud) throw new Error('Terraform configuration revision cannot change backend');
    if (previousConfiguration !== undefined) {
      const previous = decode(previousConfiguration);
      for (const key of ['terraform', 'provider'])
        if (canonical3(previous[key] ?? {}) !== canonical3(next[key] ?? {}))
          throw new Error('Terraform configuration revision cannot change provider or execution identity');
    }
  }
  async #replacePrivate(path, content) {
    const temporary = `${path}.${randomUUID3()}.new`;
    await writeFile5(temporary, content, { mode: 384, flag: 'wx' });
    await rename3(temporary, path);
  }
  async #recoverRevision() {
    const { directory } = this.#state();
    let transition;
    try {
      transition = decode((await privateRead(join9(directory, 'configuration-transition.json'))).toString());
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    const previous = object6(transition.previous);
    const next = object6(transition.next);
    if (
      typeof transition.configuration !== 'string' ||
      typeof transition.archiveId !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(transition.archiveId) ||
      !/^[0-9a-f]{64}$/.test(previous.configurationSha256) ||
      canonical3({ ...previous, configurationSha256: next.configurationSha256 }) !== canonical3(next) ||
      next.configurationSha256 !== digest2(transition.configuration)
    )
      throw new Error('Terraform configuration transition is malformed');
    this.#validateRevision(transition.configuration);
    const owner = decode((await privateRead(join9(directory, 'deployment.json'))).toString());
    const current = await privateRead(join9(directory, 'main.tf.json'));
    if (
      ![canonical3(previous), canonical3(next)].includes(canonical3(owner)) ||
      ![previous.configurationSha256, next.configurationSha256].includes(digest2(current)) ||
      digest2(await privateRead(join9(directory, '.terraform.lock.hcl'))) !== previous.providerLockSha256 ||
      digest2(await privateRead(join9(directory, 'deployment.tfrc'))) !== digest2(cliConfig)
    )
      throw new Error('Terraform configuration transition ownership or inputs changed');
    const archive = join9(directory, 'revisions', transition.archiveId);
    await privateDirectory(archive);
    const archiveFile = async (name, content) => {
      try {
        await writeFile5(join9(archive, name), content, { mode: 384, flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST' || digest2(await privateRead(join9(archive, name))) !== digest2(content))
          throw error;
      }
    };
    if (digest2(current) === previous.configurationSha256) await archiveFile('main.tf.json', current);
    if (digest2(await privateRead(join9(archive, 'main.tf.json'))) !== previous.configurationSha256)
      throw new Error('Previous Terraform configuration archive is missing');
    this.#validateRevision(transition.configuration, (await privateRead(join9(archive, 'main.tf.json'))).toString());
    await archiveFile('deployment.json', Buffer.from(JSON.stringify(previous)));
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        await archiveFile(name, await privateRead(join9(directory, name)));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    await this.#replacePrivate(join9(directory, 'main.tf.json'), transition.configuration);
    await this.#replacePrivate(join9(directory, 'deployment.json'), JSON.stringify(next));
    this.#manifest = next;
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      let bytes;
      try {
        bytes = await privateRead(join9(directory, name));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        continue;
      }
      if (digest2(bytes) !== digest2(await privateRead(join9(archive, name))))
        throw Error('Previous Terraform saved journal changed before archival handoff');
      await rm2(join9(directory, name));
    }
    await rm2(join9(directory, 'configuration-transition.json'));
  }
  async resume(deploymentId, expected, configurationMode = 'exact') {
    if (configurationMode === 'current' && !expected) throw new Error('Current configuration resume requires identity');
    if (!safeId.test(deploymentId)) throw new Error('Invalid Terraform deployment identity');
    const directory = join9(this.root, deploymentId);
    await privateDirectory(directory, false);
    const manifest = decode((await privateRead(join9(directory, 'deployment.json'))).toString());
    if (manifest.schemaVersion !== 1 || manifest.engine !== 'terraform' || manifest.deploymentId !== deploymentId)
      throw new Error('Terraform deployment ownership is invalid');
    this.#directory = directory;
    this.#manifest = manifest;
    if (await hasArtifactRetirement(directory)) {
      if (!expected) throw Error('Retired Terraform resume requires exact ownership identity');
      const { configuration, providerLock, ...identity } = expected;
      if (
        canonical3(manifest) !==
        canonical3({
          ...identity,
          configurationSha256: configurationMode === 'current' ? manifest.configurationSha256 : digest2(configuration),
          providerLockSha256: digest2(providerLock),
        })
      )
        throw Error('Retired Terraform deployment identity differs');
      return;
    }
    await this.#exclusive(() => this.#recoverRevision());
    const recoveredManifest = this.#state().manifest;
    if (expected) {
      const { configuration, providerLock, ...identity } = expected;
      const expectedManifest = {
        ...identity,
        configurationSha256:
          configurationMode === 'current' ? recoveredManifest.configurationSha256 : digest2(configuration),
        providerLockSha256: digest2(providerLock),
      };
      if (canonical3(recoveredManifest) !== canonical3(expectedManifest))
        throw new Error('Terraform deployment differs from the requested identity or configuration');
      if (configurationMode === 'current')
        this.#validateRevision((await privateRead(join9(directory, 'main.tf.json'))).toString(), configuration);
    }
    this.#directory = directory;
    this.#manifest = recoveredManifest;
    await this.#verifyInputs();
    try {
      const journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
      if (journal.execution !== undefined) {
        const executable = object6(object6(journal.execution).terraform);
        if (
          typeof executable.path !== 'string' ||
          !isAbsolute3(executable.path) ||
          typeof executable.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(executable.sha256)
        )
          throw Error('Terraform saved executor identity is malformed');
        this.#executorIdentity = { path: executable.path, sha256: executable.sha256 };
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  #state() {
    if (!this.#directory || !this.#manifest) throw new Error('Prepare or resume the deployment first');
    return { directory: this.#directory, manifest: this.#manifest };
  }
  async #verifyInputs() {
    if (!this.#manifest || !this.#directory) throw new Error('Prepare or resume the deployment first');
    try {
      await lstat5(join9(this.#directory, 'configuration-transition.json'));
      throw new Error('Resume the interrupted Terraform configuration transition before execution');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const owner = decode((await privateRead(join9(this.#directory, 'deployment.json'))).toString());
    if (canonical3(owner) !== canonical3(this.#manifest) || owner.engine !== 'terraform')
      throw new Error('Terraform deployment ownership changed');
    for (const [file, expected] of [
      ['main.tf.json', this.#manifest.configurationSha256],
      ['.terraform.lock.hcl', this.#manifest.providerLockSha256],
      ['deployment.tfrc', digest2(cliConfig)],
    ]) {
      if (digest2(await privateRead(join9(this.#directory, file))) !== expected)
        throw new Error('Terraform configuration or provider lock changed');
    }
  }
  #environment(ambient, directory = this.#state().directory) {
    const env = Object.fromEntries(Object.entries(ambient).filter(([key]) => !key.startsWith('TF_')));
    return {
      ...env,
      TF_CLI_CONFIG_FILE: join9(directory, 'deployment.tfrc'),
      TF_DATA_DIR: join9(directory, '.terraform'),
      TF_IN_AUTOMATION: '1',
      TF_INPUT: '0',
      TF_WORKSPACE: 'default',
    };
  }
  async #run(args, env, signal) {
    signal?.throwIfAborted();
    const result = await this.execute({
      cwd: this.#state().directory,
      args,
      env: this.#environment(env),
      signal,
      expectedExecutable: this.#executorIdentity,
    });
    if (result.code !== 0) throw new TerraformCommandError(args[0], result.code, result.failureCategory);
    if (result.executable) {
      if (this.#executorIdentity && encode(this.#executorIdentity) !== encode(result.executable))
        throw Error('Terraform executable changed during the owning session');
      this.#executorIdentity = result.executable;
    }
    return result.stdout;
  }
  async #exclusive(operation, retirement = false) {
    if (this.#busy) throw new Error('Terraform deployment operation is already running');
    if (!this.#directory) throw new Error('Prepare or resume the deployment first');
    this.#busy = true;
    const lock = join9(this.#directory, '.runner-lock');
    let release;
    try {
      release = await acquireProcessLock(lock);
      if (!retirement && (await hasArtifactRetirement(this.#directory)))
        throw Error('Terraform artifacts are retired; execution is permanently disabled');
      return await operation();
    } finally {
      if (release) await release();
      this.#busy = false;
    }
  }
  async readArtifactRetirement(receipt, evidenceSha256, signal) {
    receipt = structuredClone(receipt);
    await privateDirectory(this.#state().directory);
    return this.#exclusive(async () => {
      signal?.throwIfAborted();
      const { directory, manifest } = this.#state();
      await privateDirectory(directory);
      const persisted = decode((await privateRead(join9(directory, 'deployment.json'))).toString());
      if (canonical3(persisted) !== canonical3(manifest) || !/^[a-f0-9]{64}$/.test(evidenceSha256))
        throw Error('Terraform artifact retirement owner or external evidence differs');
      const observed = await readPrivateArtifactRetirement(
        directory,
        digest2(canonical3(manifest)),
        evidenceSha256,
        receipt.planSha256,
        digest2(canonical3(receipt)),
        signal,
      );
      if (
        canonical3(decode((await privateRead(join9(directory, 'deployment.json'))).toString())) !==
        canonical3(persisted)
      )
        throw Error('Terraform artifact retirement owner changed during observation');
      await privateDirectory(directory);
      signal?.throwIfAborted();
      return observed;
    }, true);
  }
  async retireArtifacts(receipt, evidenceSha256, env, signal) {
    receipt = structuredClone(receipt);
    env = { ...env };
    await privateDirectory(this.#state().directory);
    return this.#exclusive(async () => {
      signal?.throwIfAborted();
      const { directory, manifest } = this.#state();
      await privateDirectory(directory);
      const persisted = decode((await privateRead(join9(directory, 'deployment.json'))).toString());
      if (canonical3(persisted) !== canonical3(manifest) || !/^[a-f0-9]{64}$/.test(evidenceSha256))
        throw Error('Terraform artifact retirement owner or external evidence differs');
      let independentCleanup;
      if (!(await hasArtifactRetirement(directory))) {
        await this.#verifyInputs();
        const journalBytes = await privateRead(join9(directory, 'plan-receipt.json')),
          verifiedJournal = decodeSavedPlanJournal(journalBytes),
          journal = decode(journalBytes.toString());
        if (verifiedJournal.ordinaryRefreshEnabled !== true)
          throw Error('Terraform artifact retirement requires original ordinary refresh-enabled execution provenance');
        if (
          journal.state !== 'planned' ||
          canonical3(journal.receipt) !== canonical3(receipt) ||
          receipt.schemaVersion !== 1 ||
          receipt.engine !== 'terraform' ||
          !receipt.noChanges ||
          receipt.deploymentId !== manifest.deploymentId ||
          receipt.backendIdentity !== manifest.backendIdentity ||
          receipt.configurationSha256 !== manifest.configurationSha256 ||
          receipt.providerLockSha256 !== manifest.providerLockSha256 ||
          receipt.changes.length ||
          receipt.operation ||
          receipt.actionInvocations ||
          receipt.imports ||
          receipt.relinquishments ||
          receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan')))
        )
          throw Error('Terraform artifact retirement requires the exact final empty no-change plan');
        const emptyValues = (values) => {
          if (Object.keys(object6(values.outputs ?? {})).length) throw Error('Terraform retirement outputs remain');
          const walk = (module) => {
            if (
              !Array.isArray(module.resources ?? []) ||
              !Array.isArray(module.child_modules ?? []) ||
              module.resources?.length
            )
              throw Error('Terraform retirement state is incomplete or resources remain');
            for (const child of module.child_modules ?? []) walk(object6(child));
          };
          walk(object6(values.root_module ?? {}));
        };
        const version = decode(await this.#run(['version', '-json'], env, signal));
        if (version.terraform_version !== manifest.terraformVersion) throw Error('Terraform version changed');
        const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
        if (
          typeof plan.format_version !== 'string' ||
          !/^1\.\d+$/.test(plan.format_version) ||
          plan.terraform_version !== manifest.terraformVersion ||
          plan.errored !== false ||
          plan.complete !== true ||
          typeof plan[planApplicationFlag] !== 'boolean' ||
          !Array.isArray(plan.resource_changes ?? []) ||
          plan.resource_changes?.length ||
          Object.keys(object6(plan.output_changes ?? {})).length ||
          inspectActionInvocations(plan).length ||
          inspectImports(plan).length ||
          inspectRelinquishments(plan).length
        )
          throw Error('Terraform final retirement plan is incomplete or contains changes');
        emptyValues(object6(plan.planned_values));
        const state = decode(await this.#run(['show', '-json'], env, signal));
        if (
          typeof state.format_version !== 'string' ||
          !/^1\.\d+$/.test(state.format_version) ||
          (state.terraform_version !== undefined && state.terraform_version !== manifest.terraformVersion)
        )
          throw Error('Terraform retirement state is malformed');
        emptyValues(object6(state.values ?? {}));
        await this.#verifyInputs();
        if (
          receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan'))) ||
          canonical3(journal) !==
            canonical3(decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString()))
        )
          throw Error('Terraform retirement saved evidence changed');
        const execution = object6(journal.execution);
        if (
          !execution.terraform ||
          !this.#executorIdentity ||
          encode(execution.terraform) !== encode(this.#executorIdentity)
        )
          throw Error('Independent cleanup owning executor provenance unavailable');
        const request = await cleanupRequest(directory, {
          manifestSha256: digest2(canonical3(manifest)),
          evidenceSha256,
          finalPlanSha256: receipt.planSha256,
          planReceiptSha256: digest2(canonical3(receipt)),
          terraform: this.#executorIdentity,
        });
        independentCleanup = validateIndependentCleanup(
          await this.independentVerifier(request, this.#environment(env), signal),
          request,
        );
        if (independentCleanup.terraformVersion !== manifest.terraformVersion)
          throw Error('Independent cleanup version differs');
        await this.#verifyInputs();
        if (encode(await inputDigests(directory)) !== encode(request.inputs))
          throw Error('Independent cleanup original inputs changed before retirement');
        signal?.throwIfAborted();
      }
      return retirePrivateArtifacts(
        directory,
        digest2(canonical3(manifest)),
        evidenceSha256,
        receipt.planSha256,
        digest2(canonical3(receipt)),
        signal,
        independentCleanup,
      );
    }, true);
  }
  async #archivePlanAttempt() {
    const { directory } = this.#state();
    const files = new Map();
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        files.set(name, await privateRead(join9(directory, name)));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (!files.size) return;
    for (const name of ['main.tf.json', 'deployment.json', '.terraform.lock.hcl', 'deployment.tfrc'])
      files.set(name, await privateRead(join9(directory, name)));
    const inventory = JSON.stringify(Object.fromEntries([...files].map(([name, bytes]) => [name, digest2(bytes)])));
    const archive = join9(directory, 'plan-history', digest2(inventory));
    await privateDirectory(archive);
    files.set('inventory.json', Buffer.from(inventory));
    for (const [name, bytes] of files) {
      try {
        await writeFile5(join9(archive, name), bytes, { mode: 384, flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (digest2(await privateRead(join9(archive, name))) !== digest2(bytes))
          throw new Error('Terraform plan history differs');
      }
    }
  }
  async readProviderSchemas(env, signal) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      await this.#run(['init', '-input=false', '-lockfile=readonly'], env, signal);
      const schema = decode(await this.#run(['providers', 'schema', '-json'], env, signal));
      return object6(schema.provider_schemas);
    });
  }
  async readResourceIdentities(env, signal) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      const state = decode(await this.#run(['show', '-json'], env, signal));
      const rows = [];
      const walk = (module) => {
        for (const value of module.resources ?? []) {
          const resource = object6(value);
          if (resource.mode !== 'managed') continue;
          const values = object6(resource.values);
          if (
            typeof resource.address !== 'string' ||
            typeof resource.type !== 'string' ||
            typeof values.id !== 'string'
          )
            throw new Error('Terraform resource identity is incomplete');
          rows.push({
            address: resource.address,
            type: resource.type,
            id: values.id,
            ...(typeof values.name === 'string' ? { name: values.name } : {}),
            ...(typeof values.namespace === 'string' ? { namespace: values.namespace } : {}),
            labels: values.labels,
          });
        }
        for (const child of module.child_modules ?? []) walk(object6(child));
      };
      if (state.values) walk(object6(object6(state.values).root_module));
      return rows;
    });
  }
  async plan(env, signal, refreshOriginSha256) {
    if (refreshOriginSha256 !== undefined && !/^[a-f0-9]{64}$/.test(refreshOriginSha256))
      throw Error('Exact owning refresh origin digest required');
    return this.#plan(env, signal, undefined, false, undefined, undefined, refreshOriginSha256);
  }
  async planDestroy(env, signal) {
    return this.#plan(env, signal, undefined, true);
  }
  async planAction(intent, env, signal) {
    intent = structuredClone(intent);
    validateActionIntent(intent);
    return this.#plan(env, signal, intent);
  }
  async planImports(intents, env, signal) {
    intents = structuredClone(intents);
    validateImportIntents(intents);
    return this.#plan(env, signal, undefined, false, intents);
  }
  async planRelinquishments(intents, env, signal) {
    intents = structuredClone(intents);
    validateRelinquishmentIntents(intents);
    return this.#plan(env, signal, undefined, false, undefined, intents);
  }
  async #plan(env, signal, action, destroy = false, imports, relinquishments, refreshOriginSha256) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      await this.#preserveActionSubmission();
      if (action) await this.#assertActionUnsubmitted();
      await this.#archivePlanAttempt();
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      await this.#run(['init', '-input=false', '-lockfile=readonly'], env, signal);
      await this.#verifyInputs();
      await this.#run(['validate', '-json'], env, signal);
      await this.#run(
        [
          'plan',
          '-input=false',
          '-lock=true',
          '-lock-timeout=60s',
          '-refresh=true',
          '-out=saved.tfplan',
          ...(action ? [`-invoke=${action.address}`] : []),
          ...(destroy ? ['-destroy'] : []),
        ],
        env,
        signal,
      );
      const raw = await this.#run(['show', '-json', 'saved.tfplan'], env, signal);
      const plan = decode(raw);
      if (
        !plan ||
        typeof plan.format_version !== 'string' ||
        !/^1\.\d+$/.test(plan.format_version) ||
        plan.terraform_version !== this.#state().manifest.terraformVersion ||
        plan.errored !== false ||
        plan.complete !== true ||
        typeof plan[planApplicationFlag] !== 'boolean' ||
        !Array.isArray(plan.resource_changes ?? [])
      )
        throw new Error('Terraform plan JSON is malformed or unsupported');
      const actionInvocations = inspectActionInvocations(plan, action);
      const imported = inspectImports(plan, imports);
      const relinquished = inspectRelinquishments(plan, relinquishments);
      const changes = [];
      for (const value of plan.resource_changes ?? []) {
        const resource = object6(value);
        const change = object6(resource.change);
        const actions = changeActions(change.actions, false, !!relinquishments);
        if (
          typeof resource.address !== 'string' ||
          typeof resource.type !== 'string' ||
          changes.some((change) => change.address === resource.address)
        )
          throw new Error('Terraform resource change is malformed');
        changes.push({ address: resource.address, type: resource.type, actions });
      }
      const outputs = Object.values(object6(plan.output_changes ?? {})).map((output) =>
        changeActions(object6(output).actions, true),
      );
      const resourcesUnchanged =
        changes.every((change) => change.actions[0] === 'no-op') && outputs.every((actions) => actions[0] === 'no-op');
      if (action && !resourcesUnchanged)
        throw new Error('Terraform action plan contains unrelated resource or output changes');
      if (
        destroy &&
        (changes.some((change) => !['delete', 'no-op'].includes(change.actions.join(','))) ||
          outputs.some((actions) => !['delete', 'no-op'].includes(actions.join(','))))
      )
        throw new Error('Terraform destroy plan contains non-delete changes');
      const noChanges =
        resourcesUnchanged && actionInvocations.length === 0 && imported.length === 0 && relinquished.length === 0;
      if (!noChanges && !plan[planApplicationFlag]) throw new Error('Terraform plan has changes but cannot be applied');
      if (refreshOriginSha256 !== undefined && !noChanges) throw Error('Owning final refresh contains changes');
      const manifest = this.#state().manifest;
      const receipt = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        engine: 'terraform',
        backendIdentity: manifest.backendIdentity,
        configurationSha256: manifest.configurationSha256,
        providerLockSha256: manifest.providerLockSha256,
        planSha256: digest2(await privateRead(join9(this.#state().directory, 'saved.tfplan'))),
        changes,
        noChanges,
        ...(actionInvocations.length ? { actionInvocations } : {}),
        ...(imported.length ? { imports: imported } : {}),
        ...(relinquished.length ? { relinquishments: relinquished } : {}),
        ...(destroy ? { operation: 'destroy' } : {}),
        ...(refreshOriginSha256 === undefined ? {} : { refreshOriginSha256 }),
      };
      await persist(join9(this.#state().directory, 'plan-receipt.json'), {
        state: 'planned',
        receipt,
        ...(this.#executorIdentity
          ? {
              execution: {
                terraform: this.#executorIdentity,
                planArgs: [
                  'plan',
                  '-input=false',
                  '-lock=true',
                  '-lock-timeout=60s',
                  '-refresh=true',
                  '-out=saved.tfplan',
                  ...(action ? [`-invoke=${action.address}`] : []),
                  ...(destroy ? ['-destroy'] : []),
                ],
              },
            }
          : {}),
      });
      return receipt;
    });
  }
  async #assertActionUnsubmitted() {
    try {
      await privateRead(join9(this.#state().directory, 'action-attempt.json'));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    throw new Error('This stage already recorded an action submission; observe its outcome instead of replaying it');
  }
  async #preserveActionSubmission() {
    const directory = this.#state().directory;
    let journal;
    try {
      journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (!['applying', 'applied'].includes(String(journal.state))) return;
    const actions = object6(journal.receipt).actionInvocations;
    if (!Array.isArray(actions) || actions.length === 0) return;
    try {
      await privateRead(join9(directory, 'action-attempt.json'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await persist(join9(directory, 'action-attempt.json'), {
        schemaVersion: 1,
        legacyJournalState: journal.state,
        receipt: journal.receipt,
      });
    }
  }
  async readOutputs(names, env, signal, allowMissing = false) {
    names = [...names];
    if (
      !names.length ||
      new Set(names).size !== names.length ||
      names.some((name) => !/^[a-z][a-z0-9_]{0,63}$/.test(name))
    )
      throw new Error('Explicit unique Terraform output names are required');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      let journal;
      try {
        journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw Error('Terraform outputs require an applied or converged current configuration');
      }
      const receipt = object6(journal.receipt);
      if (
        !(journal.state === 'applied' || (journal.state === 'planned' && receipt.noChanges === true)) ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256
      )
        throw new Error('Terraform outputs require an applied or converged current configuration');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const outputs = decode(await this.#run(['output', '-json'], env, signal));
      const selected = {};
      for (const name of names) {
        if (allowMissing && !Object.hasOwn(outputs, name)) continue;
        const output = object6(outputs[name]);
        if (output.sensitive !== false || !Object.hasOwn(output, 'value') || !Object.hasOwn(output, 'type'))
          throw new Error('Requested Terraform output is unavailable, malformed or sensitive');
        selected[name] = output.value;
      }
      return selected;
    });
  }
  async readPlannedResourceIds(receipt, addresses, env, signal) {
    if (
      !addresses.length ||
      new Set(addresses).size !== addresses.length ||
      addresses.some((address) => !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address))
    )
      throw new Error('Explicit unique root resource addresses are required');
    const projected = await this.readPlannedResourceFields(
      receipt,
      Object.fromEntries(addresses.map((address) => [address, ['id']])),
      env,
      signal,
    );
    return Object.fromEntries(
      Object.entries(projected).map(([address, values]) => {
        if (values === null) return [address, null];
        if (typeof values.id !== 'string' || !values.id)
          throw new Error('Terraform resource ID is unavailable or sensitive');
        return [address, values.id];
      }),
    );
  }
  async readPlannedResourceFields(receipt, selections, env, signal) {
    return this.#projectResourceFields(receipt, selections, 'before', env, signal);
  }
  async readProposedResourceFields(receipt, selections, env, signal) {
    return this.#projectResourceFields(receipt, selections, 'after', env, signal);
  }
  async readPlannedResourcePaths(receipt, selections, env, signal) {
    return this.#projectResourceFields(receipt, selections, 'before', env, signal, true);
  }
  async readProposedResourcePaths(receipt, selections, env, signal) {
    return this.#projectResourceFields(receipt, selections, 'after', env, signal, true);
  }
  async #projectResourceFields(receipt, selections, side, env, signal, paths = false) {
    const validPath = (field) => {
      try {
        parseTerraformFieldPath(field);
        return true;
      } catch {
        return false;
      }
    };
    if (
      !selections ||
      typeof selections !== 'object' ||
      Array.isArray(selections) ||
      !Object.keys(selections).length ||
      Object.entries(selections).some(
        ([address, fields]) =>
          !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address) ||
          !Array.isArray(fields) ||
          !fields.length ||
          new Set(fields).size !== fields.length ||
          fields.some(
            (field) => typeof field !== 'string' || !(paths ? validPath(field) : /^[a-z][a-z0-9_]*$/.test(field)),
          ),
      )
    )
      throw new Error(
        paths
          ? 'Explicit root resource addresses and unique valid field paths are required'
          : 'Explicit root resource addresses and unique top-level fields are required',
      );
    selections = structuredClone(selections);
    receipt = structuredClone(receipt);
    const nonsensitive = (value) =>
      value === undefined ||
      value === false ||
      (value !== null && typeof value === 'object' && Object.values(value).every(nonsensitive));
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
      if (
        journal.state !== 'planned' ||
        canonical3(journal.receipt) !== canonical3(receipt) ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan')))
      )
        throw new Error('Terraform identity inspection saved plan differs');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
      const changes = plan.resource_changes === undefined ? [] : plan.resource_changes;
      if (!Array.isArray(changes)) throw new Error('Terraform plan resource identities unavailable');
      const result = {};
      for (const [address, fields] of Object.entries(selections)) {
        const matches = changes.map(object6).filter((resource) => resource.address === address);
        if (matches.length > 1) throw new Error('Terraform resource identity is ambiguous');
        if (!matches.length) {
          result[address] = null;
          continue;
        }
        const change = object6(matches[0].change);
        if (
          paths &&
          (!Object.hasOwn(change, side) ||
            change[side] === undefined ||
            (change[side] === null &&
              (!nonsensitive(change[`${side}_sensitive`]) ||
                (side === 'after' && !nonsensitive(change.after_unknown)))))
        )
          throw new Error('Terraform resource path is unavailable, sensitive or unresolved');
        if (change[side] === null || change[side] === undefined) {
          result[address] = null;
          continue;
        }
        const values = object6(change[side]);
        const sensitive = change[`${side}_sensitive`];
        const sensitivity =
          sensitive === undefined || sensitive === false ? {} : sensitive === true ? true : object6(sensitive);
        const unknown = side === 'after' ? change.after_unknown : undefined;
        const unknownFields =
          unknown === undefined || unknown === false ? {} : unknown === true ? true : object6(unknown);
        const selected = {};
        for (const field of fields) {
          if (paths) {
            selected[field] = projectTerraformFieldPath(values, sensitive, unknown, field);
            continue;
          }
          if (
            !Object.hasOwn(values, field) ||
            sensitivity === true ||
            !nonsensitive(sensitivity[field]) ||
            unknownFields === true ||
            !nonsensitive(unknownFields[field])
          )
            throw new Error('Terraform resource field is unavailable or sensitive; proposed fields must be resolved');
          selected[field] = values[field];
        }
        result[address] = selected;
      }
      if (receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan'))))
        throw new Error('Terraform identity inspection saved plan changed');
      return result;
    });
  }
  async #applicationState(receipt) {
    await this.#verifyInputs();
    const { directory, manifest } = this.#state();
    const journal = decode((await privateRead(join9(directory, 'plan-receipt.json'))).toString());
    if (
      !['planned', 'applying', 'applied'].includes(String(journal.state)) ||
      canonical3(journal.receipt) !== canonical3(receipt) ||
      receipt.engine !== 'terraform' ||
      receipt.deploymentId !== manifest.deploymentId ||
      receipt.backendIdentity !== manifest.backendIdentity ||
      receipt.configurationSha256 !== manifest.configurationSha256 ||
      receipt.providerLockSha256 !== manifest.providerLockSha256 ||
      receipt.planSha256 !== digest2(await privateRead(join9(directory, 'saved.tfplan')))
    )
      throw Error('Terraform application journal differs from exact saved plan');
    return journal.state;
  }
  async readPlanApplicationState(receipt) {
    receipt = structuredClone(receipt);
    return this.#exclusive(() => this.#applicationState(receipt));
  }
  async readCurrentPlanJournal(expectedConfigurationSha256, signal) {
    signal?.throwIfAborted();
    if (!/^[a-f0-9]{64}$/.test(expectedConfigurationSha256)) throw Error('Exact current configuration digest required');
    return this.#exclusive(async () => {
      signal?.throwIfAborted();
      await this.#verifyInputs();
      const { directory, manifest } = this.#state(),
        manifestSha256 = digest2(canonical3(manifest));
      if (manifest.configurationSha256 !== expectedConfigurationSha256)
        throw Error('Current journal configuration is stale');
      const readOptional = async (name) => {
        signal?.throwIfAborted();
        try {
          return await privateRead(join9(directory, name));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      };
      const journalBytes = await readOptional('plan-receipt.json'),
        savedPlan = await readOptional('saved.tfplan');
      if (!!journalBytes !== !!savedPlan) throw Error('Current saved plan and journal are incomplete');
      let receipt,
        state = 'absent';
      let executionBinding;
      if (journalBytes && savedPlan) {
        const parsed = decodeSavedPlanJournal(journalBytes);
        receipt = parsed.receipt;
        if (parsed.executionSha256)
          executionBinding = {
            executionSha256: parsed.executionSha256,
            ordinaryRefreshEnabled: parsed.ordinaryRefreshEnabled === true,
          };
        state = await this.#applicationState(receipt);
      }
      await this.#verifyInputs();
      if (digest2(canonical3(this.#state().manifest)) !== manifestSha256)
        throw Error('Current journal manifest changed');
      const finalJournal = await readOptional('plan-receipt.json'),
        finalPlan = await readOptional('saved.tfplan');
      if (
        (journalBytes === undefined) !== (finalJournal === undefined) ||
        (savedPlan === undefined) !== (finalPlan === undefined) ||
        (journalBytes && finalJournal && digest2(journalBytes) !== digest2(finalJournal)) ||
        (savedPlan && finalPlan && digest2(savedPlan) !== digest2(finalPlan))
      )
        throw Error('Current saved-plan bytes or journal changed');
      signal?.throwIfAborted();
      return {
        schemaVersion: 1,
        scope: 'current-saved-plan-byte-and-journal-binding',
        state,
        receipt,
        manifestSha256,
        journalSha256: journalBytes ? digest2(journalBytes) : null,
        savedPlanSha256: savedPlan ? digest2(savedPlan) : null,
        planSemanticsQualified: false,
        ...executionBinding,
      };
    });
  }
  async readPlanApplicationHistory(receipt, signal) {
    return this.#exclusive(() => this.#readPlanApplicationHistory(receipt, signal));
  }
  async #readPlanApplicationHistory(receipt, signal, includeCurrent = true) {
    signal?.throwIfAborted();
    receipt = decodeSavedPlanJournal(Buffer.from(JSON.stringify({ state: 'planned', receipt }))).receipt;
    await this.#verifyInputs();
    const { manifest } = this.#state();
    if (
      receipt.schemaVersion !== 1 ||
      receipt.engine !== 'terraform' ||
      receipt.deploymentId !== manifest.deploymentId ||
      receipt.backendIdentity !== manifest.backendIdentity ||
      receipt.providerLockSha256 !== manifest.providerLockSha256 ||
      !/^[a-f0-9]{64}$/.test(receipt.configurationSha256) ||
      !/^[a-f0-9]{64}$/.test(receipt.planSha256)
    )
      throw Error('Historical saved-plan receipt ownership or digest differs');
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    const inventory = await this.#readPlanJournalInventory(signal, deadline, includeCurrent);
    if (inventory.manifestSha256 !== digest2(canonical3(manifest)))
      throw Error('Historical journal current manifest changed');
    const receiptSha256 = digest2(canonical3(receipt));
    const matches = inventory.entries.flatMap((entry) => {
      if (entry.state === 'absent' || entry.state === 'unknown' || entry.receiptSha256 !== receiptSha256) return [];
      if (!entry.journalSha256 || !entry.savedPlanSha256) throw Error('Historical complete journal lacks saved bytes');
      return [
        {
          location: entry.location,
          archiveSha256: entry.archiveSha256,
          state: entry.state,
          journalSha256: entry.journalSha256,
          savedPlanSha256: entry.savedPlanSha256,
          configurationSha256: entry.configurationSha256,
          manifestSha256: entry.manifestSha256,
        },
      ];
    });
    return {
      schemaVersion: 1,
      scope: 'exact-saved-plan-journal-history',
      receiptSha256,
      manifestSha256: inventory.manifestSha256,
      matches,
      incompleteArchives: inventory.incompleteArchives,
      applicationOutcomeQualified: false,
      retirementQualified: false,
    };
  }
  async readPlanJournalInventory(signal) {
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    deadline.throwIfAborted();
    const task = this.#exclusive(() => this.#readPlanJournalInventory(signal, deadline));
    let interrupted = () => {};
    const cancelled = new Promise((_, reject) => {
      interrupted = () => reject(deadline.reason);
      deadline.addEventListener('abort', interrupted, { once: true });
    });
    return Promise.race([task, cancelled]).finally(() => deadline.removeEventListener('abort', interrupted));
  }
  async #readPlanJournalInventory(signal, deadline, includeCurrent = true) {
    const check = () => {
      deadline.throwIfAborted();
      signal?.throwIfAborted();
    };
    check();
    check();
    await this.#verifyInputs();
    const { directory, manifest } = this.#state(),
      manifestSha256 = digest2(canonical3(manifest));
    const bytesByPath = new Map(),
      dirs = new Map();
    const read = async (path) => {
      check();
      let bytes;
      try {
        bytes = await privateRead(path);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const sha256 = bytes ? digest2(bytes) : null;
      if (bytesByPath.has(path) && bytesByPath.get(path) !== sha256)
        throw Error('Historical journal bytes changed during collection');
      bytesByPath.set(path, sha256);
      return bytes;
    };
    const list = async (path) => {
      check();
      let names = null;
      try {
        const stat = await lstat5(path);
        if (
          !stat.isDirectory() ||
          stat.isSymbolicLink() ||
          stat.uid !== process.getuid?.() ||
          (stat.mode & 63) !== 0 ||
          (await realpath3(path)) !== path
        )
          throw Error('Historical journal directory ownership differs');
        names = (await readdir3(path)).sort();
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (dirs.has(path) && canonical3(dirs.get(path)) !== canonical3(names))
        throw Error('Historical journal directory changed');
      dirs.set(path, names);
      return names;
    };
    const entries = [];
    let incompleteArchives = 0;
    const inspect = async (path, location, ref) => {
      const names = location === 'current' ? null : await list(path);
      if (location !== 'current' && !names) throw Error('Historical journal archive disappeared');
      const allowed = [
        'main.tf.json',
        'deployment.json',
        'saved.tfplan',
        'plan-receipt.json',
        ...(location === 'plan-history' ? ['.terraform.lock.hcl', 'deployment.tfrc', 'inventory.json'] : []),
      ];
      if (names?.some((name) => !allowed.includes(name))) throw Error('Historical journal archive has unknown files');
      const files = new Map();
      for (const name of allowed) {
        const bytes = await read(join9(path, name));
        if (bytes) files.set(name, bytes);
      }
      const source = files.get('main.tf.json'),
        owner = files.get('deployment.json');
      if (!source || !owner) throw Error('Historical journal archive lacks original configuration/manifest');
      const archiveManifest = decode(owner.toString());
      if (canonical3(archiveManifest) !== canonical3({ ...manifest, configurationSha256: digest2(source) }))
        throw Error('Historical journal archive manifest ownership differs');
      if (location === 'plan-history') {
        const inventoryBytes = files.get('inventory.json'),
          lock = files.get('.terraform.lock.hcl'),
          config = files.get('deployment.tfrc');
        if (
          !inventoryBytes ||
          !lock ||
          !config ||
          digest2(lock) !== manifest.providerLockSha256 ||
          digest2(config) !== digest2(cliConfig) ||
          digest2(inventoryBytes) !== ref
        )
          throw Error('Historical plan archive inventory/provider identity differs');
        const expected = Object.fromEntries(
          [...files].filter(([name]) => name !== 'inventory.json').map(([name, value]) => [name, digest2(value)]),
        );
        if (canonical3(decode(inventoryBytes.toString())) !== canonical3(expected))
          throw Error('Historical plan archive inventory bytes differ');
      }
      const journal = files.get('plan-receipt.json'),
        plan = files.get('saved.tfplan');
      const identity = {
        location,
        archiveRef: ref ?? null,
        archiveSha256: digest2(
          canonical3(Object.fromEntries([...files].map(([name, value]) => [name, digest2(value)]))),
        ),
        journalSha256: journal ? digest2(journal) : null,
        savedPlanSha256: plan ? digest2(plan) : null,
        configurationSha256: digest2(source),
        manifestSha256: digest2(canonical3(archiveManifest)),
      };
      if (!journal || !plan) {
        if (journal || plan) incompleteArchives++;
        entries.push({ ...identity, state: journal || plan ? 'unknown' : 'absent', receiptSha256: null });
        return;
      }
      const parsed = decodeSavedPlanJournal(journal);
      if (
        parsed.receipt.schemaVersion !== 1 ||
        parsed.receipt.engine !== 'terraform' ||
        parsed.receipt.deploymentId !== manifest.deploymentId ||
        parsed.receipt.backendIdentity !== manifest.backendIdentity ||
        parsed.receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        parsed.receipt.configurationSha256 !== archiveManifest.configurationSha256 ||
        parsed.receipt.planSha256 !== digest2(plan)
      )
        throw Error('Historical saved journal differs from archived manifest/plan bytes');
      entries.push({
        ...identity,
        state: parsed.state,
        receiptSha256: digest2(canonical3(parsed.receipt)),
        ...(parsed.executionSha256
          ? {
              executionSha256: parsed.executionSha256,
              ordinaryRefreshEnabled: parsed.ordinaryRefreshEnabled === true,
            }
          : {}),
      });
    };
    const rootNames = await list(directory);
    const known = new Set([
      'main.tf.json',
      'deployment.json',
      '.terraform.lock.hcl',
      'deployment.tfrc',
      'saved.tfplan',
      'plan-receipt.json',
      '.runner-lock',
      '.terraform',
      'terraform.tfstate',
      'terraform.tfstate.backup',
      'terraform.tfstate.lock.info',
      'revisions',
      'plan-history',
    ]);
    const unrecognizedRootEntrySha256s = (rootNames ?? [])
      .filter((name) => !known.has(name))
      .map((name) => digest2(name));
    if (includeCurrent) await inspect(directory, 'current');
    for (const root of ['revisions', 'plan-history']) {
      const path = join9(directory, root),
        names = await list(path);
      for (const name of names ?? []) {
        if (!(root === 'revisions' ? /^[a-f0-9-]{36}$/ : /^[a-f0-9]{64}$/).test(name))
          throw Error('Historical journal archive reference is malformed');
        await inspect(join9(path, name), root === 'revisions' ? 'revision' : 'plan-history', name);
      }
    }
    await this.#verifyInputs();
    if (digest2(canonical3(this.#state().manifest)) !== manifestSha256)
      throw Error('Historical journal current manifest changed');
    for (const path of dirs.keys()) await list(path);
    for (const path of bytesByPath.keys()) await read(path);
    check();
    return {
      schemaVersion: 1,
      scope: 'all-native-saved-plan-journal-inventory',
      status: incompleteArchives || unrecognizedRootEntrySha256s.length ? 'partial' : 'complete',
      manifestSha256,
      entries,
      entriesSha256: digest2(canonical3(entries)),
      namespaceSha256: digest2(
        canonical3(
          Object.fromEntries(
            [...dirs].map(([path, names]) => [
              path === directory ? 'current' : path.slice(directory.length + 1),
              names,
            ]),
          ),
        ),
      ),
      unrecognizedRootEntrySha256s,
      incompleteArchives,
      applicationOutcomeQualified: false,
      retirementQualified: false,
    };
  }
  async readAppliedResourceFields(receipt, selections, env, signal) {
    receipt = structuredClone(receipt);
    selections = structuredClone(selections);
    if (
      !selections ||
      !Object.keys(selections).length ||
      Object.entries(selections).some(
        ([address, fields]) =>
          !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address) ||
          !Array.isArray(fields) ||
          !fields.length ||
          new Set(fields).size !== fields.length ||
          fields.some((f) => !/^[a-z][a-z0-9_]*$/.test(f)),
      )
    )
      throw Error('Explicit applied-state root addresses and unique fields required');
    const resolved = (v) =>
      v !== null && v !== undefined && (typeof v !== 'object' || Object.values(v).every(resolved));
    const nonsensitive = (v) =>
      v === undefined || v === false || (v !== null && typeof v === 'object' && Object.values(v).every(nonsensitive));
    return this.#exclusive(async () => {
      if ((await this.#applicationState(receipt)) === 'planned' && !receipt.noChanges)
        throw Error('Terraform applied-state observation requires submitted plan');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw Error('Terraform version changed');
      const state = decode(await this.#run(['show', '-json'], env, signal));
      const resources = [];
      if (state.format_version !== '1.0' || state.terraform_version !== this.#state().manifest.terraformVersion)
        throw Error('Applied-state format or Terraform version differs');
      const walk = (module) => {
        if (!Array.isArray(module.resources ?? []) || !Array.isArray(module.child_modules ?? []))
          throw Error('Malformed applied-state inventory');
        for (const value of module.resources ?? []) resources.push(object6(value));
        for (const child of module.child_modules ?? []) walk(object6(child));
      };
      walk(object6(object6(state.values).root_module));
      if (new Set(resources.map((r) => r.address)).size !== resources.length)
        throw Error('Duplicate applied-state resources');
      const result = {};
      for (const [address, fields] of Object.entries(selections)) {
        const matches = resources.filter((r) => r.address === address);
        if (!matches.length) {
          result[address] = null;
          continue;
        }
        const row = matches[0];
        const [type, name] = address.split('.');
        if (
          row.mode !== 'managed' ||
          row.type !== type ||
          row.name !== name ||
          typeof row.provider_name !== 'string' ||
          !/^registry\.terraform\.io\/[a-z0-9_-]+\/[a-z0-9_-]+$/.test(row.provider_name)
        )
          throw Error('Applied resource identity differs');
        const values = object6(row.values);
        const sensitive =
          row.sensitive_values === true
            ? true
            : row.sensitive_values === undefined || row.sensitive_values === false
              ? {}
              : object6(row.sensitive_values);
        const selected = {};
        for (const field of fields) {
          if (
            !Object.hasOwn(values, field) ||
            !resolved(values[field]) ||
            sensitive === true ||
            !nonsensitive(sensitive[field])
          )
            throw Error('Applied resource field unavailable or sensitive');
          selected[field] = values[field];
        }
        result[address] = selected;
      }
      await this.#applicationState(receipt);
      return result;
    });
  }
  async apply(receipt, env, signal) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      let journal;
      try {
        journal = decode((await privateRead(join9(this.#state().directory, 'plan-receipt.json'))).toString());
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw Error('Terraform saved-plan receipt does not match current configuration');
      }
      decodeSavedPlanJournal(Buffer.from(JSON.stringify(journal)));
      if (journal.state !== 'planned') throw new Error('Saved plan is consumed or requires reconciliation');
      if (
        canonical3(receipt) !== canonical3(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== this.#state().manifest.deploymentId ||
        receipt.configurationSha256 !== this.#state().manifest.configurationSha256 ||
        receipt.providerLockSha256 !== this.#state().manifest.providerLockSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join9(this.#state().directory, 'saved.tfplan')))
      )
        throw new Error('Terraform saved-plan receipt does not match');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      const expectedActions = receipt.actionInvocations ?? [];
      if (!Array.isArray(expectedActions) || expectedActions.length > 1)
        throw new Error('Saved action receipt is malformed');
      if (expectedActions.length) validateActionIntent(expectedActions[0]);
      const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
      inspectActionInvocations(plan, expectedActions[0]);
      if (receipt.imports && (expectedActions.length || receipt.operation || receipt.relinquishments))
        throw new Error('Saved import stage cannot contain actions or destruction');
      if (canonical3(inspectImports(plan, receipt.imports)) !== canonical3(receipt.imports ?? []))
        throw new Error('Saved import receipt differs from exact plan');
      if (receipt.relinquishments && (expectedActions.length || receipt.operation || receipt.imports))
        throw Error('Saved relinquishment stage cannot contain imports, actions or destruction');
      if (
        canonical3(inspectRelinquishments(plan, receipt.relinquishments)) !== canonical3(receipt.relinquishments ?? [])
      )
        throw Error('Saved relinquishment receipt differs from exact plan');
      if (receipt.planSha256 !== digest2(await privateRead(join9(this.#state().directory, 'saved.tfplan'))))
        throw new Error('Terraform saved plan changed during action inspection');
      if (expectedActions.length) {
        await this.#assertActionUnsubmitted();
        await persist(join9(this.#state().directory, 'action-attempt.json'), {
          schemaVersion: 1,
          submittedAt: new Date().toISOString(),
          receipt,
        });
      }
      const applyingJournal = await this.#transitionSavedPlanJournal(journal, 'applying', receipt);
      await this.#run(['apply', '-input=false', '-lock=true', '-lock-timeout=60s', 'saved.tfplan'], env, signal);
      await this.#transitionSavedPlanJournal(applyingJournal, 'applied', receipt);
    });
  }
}

// plugins/terraform/src/service.ts
var TERRAFORM_SERVICE_CHANNEL = 'xcsh:ce-terraform:v1:service';
function createCeTerraformService(platform) {
  const service = {
    async retireF5Stage(owner, sourcePlanSha256, evidenceSha256, env, signal) {
      return retireF5TerraformStage(await platform(), service, owner, sourcePlanSha256, evidenceSha256, env, signal);
    },
    async open(owner, deployment, resume, env = process.env, signal) {
      owner = structuredClone(owner);
      deployment = structuredClone(deployment);
      env = { ...env };
      signal?.throwIfAborted();
      if (
        owner.engine !== 'terraform' ||
        deployment.engine !== 'terraform' ||
        owner.deploymentId !== deployment.deploymentId ||
        owner.provider !== deployment.scope.cloud ||
        owner.account !== deployment.scope.account ||
        owner.region !== deployment.scope.region
      )
        throw new Error('Terraform deployment and cloud ownership differ');
      const shared = await platform();
      const store = await shared.storage(owner, { readOnly: Boolean(resume) });
      if (deployment.stage !== undefined && !/^[a-z][a-z0-9-]{0,62}$/.test(deployment.stage))
        throw new Error('Invalid Terraform stage identity');
      const runner = new TerraformRunner(
        deployment.stage ? join10(store.directory, 'terraform-stages', deployment.stage) : store.directory,
      );
      if (resume === 'recover-initialization') {
        try {
          await runner.resume(deployment.deploymentId, deployment, 'current');
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          await runner.recoverPreparation(deployment, env, signal);
        }
      } else if (resume)
        await runner.resume(deployment.deploymentId, deployment, resume === 'current' ? 'current' : 'exact');
      else await runner.prepare(deployment, env, signal);
      const checkOwner = async () => {
        await shared.storage(owner, { readOnly: true });
      };
      return {
        async readArtifactRetirement(receipt, evidenceSha256, signal) {
          await checkOwner();
          const observed = await runner.readArtifactRetirement(receipt, evidenceSha256, signal);
          await checkOwner();
          return observed;
        },
        async retireArtifacts(receipt, evidenceSha256, env, signal) {
          await checkOwner();
          return runner.retireArtifacts(receipt, evidenceSha256, env, signal);
        },
        async readProviderSchemas(env, signal) {
          await checkOwner();
          return runner.readProviderSchemas(env, signal);
        },
        async readResourceIdentities(env, signal) {
          await checkOwner();
          return runner.readResourceIdentities(env, signal);
        },
        async readConfigurationSha256() {
          await checkOwner();
          return runner.readConfigurationSha256();
        },
        async readCurrentPlanJournal(expectedConfigurationSha256, signal) {
          await checkOwner();
          return runner.readCurrentPlanJournal(expectedConfigurationSha256, signal);
        },
        async readPlanJournalInventory(signal) {
          await checkOwner();
          return runner.readPlanJournalInventory(signal);
        },
        async readPlanApplicationHistory(receipt, signal) {
          await checkOwner();
          return runner.readPlanApplicationHistory(receipt, signal);
        },
        async readPlannedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceFields(receipt, selections, env, signal);
        },
        async readProposedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readProposedResourceFields(receipt, selections, env, signal);
        },
        async readPlannedResourcePaths(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedResourcePaths(receipt, selections, env, signal);
        },
        async readProposedResourcePaths(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readProposedResourcePaths(receipt, selections, env, signal);
        },
        async readPlannedResourceIds(receipt, addresses, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceIds(receipt, addresses, env, signal);
        },
        async readConfiguration(expectedSha256) {
          await checkOwner();
          return runner.readConfiguration(expectedSha256);
        },
        async readOutputs(names, env, signal, allowMissing) {
          await checkOwner();
          return runner.readOutputs(names, env, signal, allowMissing);
        },
        async reviseConfiguration(expectedSha256, configuration) {
          await checkOwner();
          return runner.reviseConfiguration(expectedSha256, configuration);
        },
        async readUnsubmittedPlanCancellation(receipt, expectedSha256, nextSha256, evidenceSha256, signal) {
          await checkOwner();
          return runner.readUnsubmittedPlanCancellation(receipt, expectedSha256, nextSha256, evidenceSha256, signal);
        },
        async readCancelledPlanContinuation(
          receipt,
          expectedSha256,
          nextSha256,
          evidenceSha256,
          continuationReceipt,
          signal,
        ) {
          await checkOwner();
          return runner.readCancelledPlanContinuation(
            receipt,
            expectedSha256,
            nextSha256,
            evidenceSha256,
            continuationReceipt,
            signal,
          );
        },
        async cancelUnsubmittedPlan(receipt, expectedSha256, configuration, evidenceSha256) {
          await checkOwner();
          return runner.cancelUnsubmittedPlan(receipt, expectedSha256, configuration, evidenceSha256);
        },
        async reconcileApplyFromEvidence(receipt, evidenceSha256) {
          await checkOwner();
          return runner.reconcileApplyFromEvidence(receipt, evidenceSha256);
        },
        async planDestroy(env, signal) {
          await checkOwner();
          return runner.planDestroy(env, signal);
        },
        async planAction(intent, env, signal) {
          await checkOwner();
          return runner.planAction(intent, env, signal);
        },
        async planImports(intents, env, signal) {
          await checkOwner();
          return runner.planImports(intents, env, signal);
        },
        async planRelinquishments(intents, env, signal) {
          await checkOwner();
          return runner.planRelinquishments(intents, env, signal);
        },
        async plan(env, signal, refreshOriginSha256) {
          await checkOwner();
          return runner.plan(env, signal, refreshOriginSha256);
        },
        async readPlanApplicationState(receipt) {
          await checkOwner();
          return runner.readPlanApplicationState(receipt);
        },
        async readAppliedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readAppliedResourceFields(receipt, selections, env, signal);
        },
        async apply(receipt, env, signal) {
          await checkOwner();
          await runner.apply(receipt, env, signal);
        },
      };
    },
  };
  return service;
}
function registerCeTerraformService(bus, service) {
  return bus.on(TERRAFORM_SERVICE_CHANNEL, (data) => {
    if (!data || typeof data !== 'object') return;
    const request = data;
    if (request.version === 1 && typeof request.resolve === 'function') request.resolve(service);
  });
}
function requestPlatform(bus) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Platform CE service is required for Terraform ownership')), 5000);
    try {
      bus.emit('xcsh:ce-platform:v2:service', {
        version: 2,
        resolve: (service) => {
          clearTimeout(timer);
          resolve(service);
        },
      });
    } catch {
      clearTimeout(timer);
      reject(new Error('Platform CE service is unavailable'));
    }
  });
}

// plugins/terraform/src/index.ts
function factory(pi) {
  terraformIntegration(pi);
  pi.setLabel('Terraform CE lifecycle execution');
  const service = createCeTerraformService(() => requestPlatform(pi.events));
  registerCeTerraformService(pi.events, service);
  pi.events.on(CE_TERRAFORM_RESOURCE_CHANNEL, (value) => {
    if (!value || typeof value !== 'object') return;
    const request = value;
    if (typeof request.resolve !== 'function' || typeof request.reject !== 'function') return;
    requestPlatform(pi.events)
      .then((platform) =>
        executeF5TerraformResource(
          platform,
          service,
          request.owner,
          request.path,
          request.init,
          request.contextName,
          request.signal,
          request.tenantOrigin,
        ),
      )
      .then(request.resolve, (error) =>
        request.reject(error instanceof Error ? error : new Error('F5 Terraform operation failed')),
      );
  });
}

export { factory as default };
