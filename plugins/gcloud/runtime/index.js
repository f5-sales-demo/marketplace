// @bun
var __esm = (fn, res, err) => () => {
  if (fn)
    try {
      const initialize = fn;
      fn = 0;
      res = initialize();
    } catch (e) {
      err = [e];
    }
  if (err) throw err[0];
  return res;
};

// plugins/gcloud/src/gcloud/arguments.ts
function jsonArgs(args) {
  const formats = args.flatMap((arg, i) =>
    arg === '--format' ? [args[i + 1] ?? ''] : arg.startsWith('--format=') ? [arg.slice(9)] : [],
  );
  if (formats.some((format) => !/^json(?:\([^\r\n]*\))?$/.test(format)))
    throw new Error('Typed gcloud tools require a JSON format');
  return formats.length ? [...args] : [...args, '--format=json'];
}
function listArgs(kind, params) {
  const args =
    kind === 'projects'
      ? ['projects', 'list']
      : kind === 'instances'
        ? ['compute', 'instances', 'list']
        : ['storage', 'buckets', 'list'];
  if (kind === 'instances' && params.zone) args.push(`--zones=${params.zone}`);
  if (params.filter) args.push(`--filter=${params.filter}`);
  if (params.limit !== undefined) args.push(`--limit=${String(params.limit)}`);
  return args;
}
function helpArgs(path) {
  return [...(path?.trim().split(' ').filter(Boolean) ?? []), '--help'];
}
function inventoryArgs(project, deploymentName) {
  return [
    'compute',
    'instances',
    'list',
    `--project=${project}`,
    `--filter=labels.xcsh-deployment=${deploymentName}`,
    '--format=json(id,name,zone,status,labels)',
  ];
}

// plugins/gcloud/src/tools/gcloud-exec-guard.ts
function getPositionals(args) {
  return args.filter((arg) => !arg.startsWith('-'));
}
function isKnownVerb(tok) {
  return (
    READ_EXACT.has(tok) ||
    READ_PREFIXES.some((p) => tok.startsWith(p)) ||
    DANGEROUS_VERBS.has(tok) ||
    MUTATING_VERBS.has(tok)
  );
}
function findVerb(positionals) {
  return positionals.find((tok) => isKnownVerb(tok)) ?? null;
}
function findDangerous(positionals) {
  return positionals.find((tok) => DANGEROUS_VERBS.has(tok)) ?? null;
}
function findMutating(positionals) {
  return positionals.find((tok) => MUTATING_VERBS.has(tok)) ?? null;
}
function isRead(verb) {
  return READ_EXACT.has(verb) || READ_PREFIXES.some((p) => verb.startsWith(p));
}
function checkGcloud(args) {
  const positionals = getPositionals(args);
  if (positionals.length === 0) {
    return { blocked: true, reason: 'no gcloud command provided' };
  }
  const d = findDangerous(positionals);
  if (d) {
    return {
      blocked: true,
      reason: `"${d}" is an execution/credential vector (opens a session, runs code, or mints/consumes credentials) and cannot run through gcloud_exec. Run it through the gcloud:cli-operator agent.`,
    };
  }
  const m = findMutating(positionals);
  if (m) {
    return { blocked: true, reason: `"${m}" is a mutating operation. ${WRITE_DELEGATION}` };
  }
  if (READ_TOP.has(positionals[0])) {
    return { blocked: false };
  }
  const v = findVerb(positionals);
  if (v && isRead(v)) {
    return { blocked: false };
  }
  return {
    blocked: true,
    reason: `unrecognized gcloud command; provide a read-only verb (list/describe/get-iam-policy/\u2026). ${WRITE_DELEGATION}`,
  };
}
function buildGcloudArgs(args) {
  const hasFormat = args.some((a) => a === '--format' || a.startsWith('--format='));
  return hasFormat ? [...args] : [...args, '--format=json'];
}
var READ_EXACT, READ_PREFIXES, READ_TOP, DANGEROUS_VERBS, MUTATING_VERBS, WRITE_DELEGATION;
var init_gcloud_exec_guard = __esm(() => {
  READ_EXACT = new Set([
    'list',
    'describe',
    'get-iam-policy',
    'get-value',
    'get-server-config',
    'get-ancestors',
    'list-grantable-roles',
    'print-settings',
    'version',
    'info',
  ]);
  READ_PREFIXES = ['list-', 'describe-'];
  READ_TOP = new Set(['version', 'info', 'help', 'topic', 'cheat-sheet']);
  DANGEROUS_VERBS = new Set([
    'ssh',
    'scp',
    'connect',
    'call',
    'execute',
    'interactive',
    'login',
    'revoke',
    'get-credentials',
    'print-access-token',
    'print-identity-token',
    'reset-windows-password',
    'simulate-maintenance-event',
    'enable-service',
    'configure-docker',
  ]);
  MUTATING_VERBS = new Set([
    'install',
    'uninstall',
    'create',
    'delete',
    'update',
    'patch',
    'remove',
    'add',
    'set',
    'set-iam-policy',
    'add-iam-policy-binding',
    'remove-iam-policy-binding',
    'deploy',
    'import',
    'export',
    'apply',
    'enable',
    'disable',
    'start',
    'stop',
    'restart',
    'resize',
    'suspend',
    'resume',
    'reset',
    'rollback',
    'promote',
    'migrate',
    'undelete',
    'restore',
    'activate',
    'deactivate',
    'attach',
    'detach',
    'bind',
    'unbind',
    'clear',
    'move',
    'clone',
    'copy',
    'wait',
    'abandon',
    'recreate',
    'rotate',
    'acknowledge',
    'publish',
    'seek',
    'purge',
    'cancel',
    'override',
    'unset',
    'snapshot',
    'upgrade',
    'downgrade',
    'repair',
    'drain',
    'uncordon',
    'cordon',
    'add-tags',
    'remove-tags',
  ]);
  WRITE_DELEGATION =
    'gcloud_exec is read-only by default. Run write/destructive operations through an ' +
    'explicitly confirmed path (delegate to the gcloud:cli-operator agent), not gcloud_exec.';
});

// plugins/platform/src/ce/bounded-process-group-scan.ts
async function assertAbsentProcessGroup(group, listNames, readGroup) {
  if (!Number.isSafeInteger(group) || group < 1) throw new Error('Original process group required');
  const pids = (await listNames())
    .filter((name) => /^\d+$/.test(name))
    .map((name) => {
      const pid = Number(name);
      if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Original process identifier required');
      return pid;
    });
  for (let start = 0; start < pids.length; start += 32) {
    const results = await Promise.allSettled(
      pids.slice(start, start + 32).map(async (pid) => {
        try {
          if ((await readGroup(pid)) === group) throw new Error('Original executor process group remains live');
        } catch (error) {
          const code = error?.code;
          if (code !== 'ENOENT' && code !== 'ESRCH') throw error;
        }
      }),
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
}

// plugins/platform/src/ce/linux-process-group.ts
import { createHash } from 'node:crypto';

function splitProcessRecord(text) {
  const end = text.lastIndexOf(') ');
  const header = text.match(/^([1-9][0-9]*) \(/);
  const fields =
    end < 0
      ? []
      : text
          .slice(end + 2)
          .trim()
          .split(/\s+/);
  return { end, header, fields };
}
async function readLinuxProcessGroupRecord(pid, readRecord) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Original executor PID is unavailable');
  let text = await readRecord();
  const initialEmptyRead = text.length === 0;
  let parsed = splitProcessRecord(text);
  const deadTask =
    parsed.header?.[1] === String(pid) &&
    parsed.end >= (parsed.header?.[0].length ?? 0) &&
    parsed.fields[0] === 'X' &&
    parsed.fields[1] === '0' &&
    parsed.fields[2] === '-1' &&
    parsed.fields[3] === '-1' &&
    /^[0-9]+$/.test(parsed.fields[19] ?? '');
  if (initialEmptyRead || deadTask) {
    text = await readRecord();
    parsed = splitProcessRecord(text);
  }
  const { end, header, fields } = parsed;
  const group = Number(fields[2]);
  const validation = Object.freeze({
    headerMatches: header?.[1] === String(pid),
    delimiterValid: end >= (header?.[0].length ?? 0),
    stateValid: /^[RSDZTtXxKWPI]$/.test(fields[0] ?? ''),
    startValid: /^[0-9]+$/.test(fields[19] ?? ''),
    groupNumeric: /^[0-9]+$/.test(fields[2] ?? ''),
    groupSafe: Number.isSafeInteger(group) && group >= 0,
  });
  if (Object.values(validation).some((valid) => !valid)) {
    const bytes = Buffer.from(text, 'utf8');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const error = new Error(
      `Original executor group is unavailable (pid=${pid}, bytes=${bytes.length}, sha256=${sha256})`,
    );
    rejectedRecords.set(
      error,
      Object.freeze({
        schemaVersion: 1,
        kind: 'rejected-decoded-linux-process-record',
        pid,
        bytes: bytes.length,
        sha256,
        recordUtf8Base64: bytes.subarray(0, 16384).toString('base64'),
        truncated: bytes.length > 16384,
        initialEmptyRead,
        validation,
      }),
    );
    throw error;
  }
  return group;
}
var rejectedRecords;
var init_linux_process_group = __esm(() => {
  rejectedRecords = new WeakMap();
});

// plugins/platform/src/ce/process-lock.ts
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

function vanishedProcess(error) {
  const code = error.code;
  return code === 'ENOENT' || code === 'ESRCH';
}
async function processGroup(pid) {
  if (process.platform !== 'linux') throw new Error('Original executor group tracking requires Linux');
  return readLinuxProcessGroupRecord(pid, () => readFile(`/proc/${pid}/stat`, 'utf8'));
}
async function readGroupLifetime(path, owner) {
  const file = join(path, 'lifetime.json');
  let metadata;
  try {
    metadata = await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT' && owner.schemaVersion === 1) return;
    throw error;
  }
  if (
    !metadata.isFile() ||
    metadata.isSymbolicLink() ||
    metadata.nlink !== 1 ||
    metadata.uid !== process.getuid?.() ||
    (metadata.mode & 511) !== 256
  )
    throw new Error('Original executor lifetime evidence is invalid');
  const raw = await readFile(file, 'utf8');
  const row = JSON.parse(raw);
  if (
    !row ||
    Object.keys(row).sort().join(',') !== 'bootId,group,pid,processStartTicks,schemaVersion,token' ||
    row.schemaVersion !== owner.schemaVersion ||
    row.token !== owner.token ||
    row.pid !== owner.pid ||
    row.bootId !== owner.bootId ||
    row.processStartTicks !== owner.processStartTicks ||
    row.group !== owner.pid
  )
    throw new Error('Original executor lifetime does not join its owner');
  return { row, raw, metadata };
}
async function requireGroupClosed(path, owner) {
  try {
    await lstat(join(path, 'capture-unresolved.json'));
    throw new Error('Original executor capture closure remains unresolved');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await requirePhysicalGroupClosed(path, owner);
}
async function requirePhysicalGroupClosed(path, owner) {
  const original = await readGroupLifetime(path, owner);
  if (!original) return;
  await assertRecordedProcessGroupAbsent({
    pid: original.row.pid,
    group: original.row.group,
    start: original.row.processStartTicks,
    boot: original.row.bootId,
  });
  const current = await readGroupLifetime(path, owner);
  if (
    !current ||
    current.raw !== original.raw ||
    current.metadata.dev !== original.metadata.dev ||
    current.metadata.ino !== original.metadata.ino ||
    current.metadata.ctimeMs !== original.metadata.ctimeMs ||
    current.metadata.mtimeMs !== original.metadata.mtimeMs
  )
    throw new Error('Original executor lifetime changed during closure inspection');
}
async function assertRecordedProcessGroupAbsent(identity) {
  if (
    !identity ||
    Object.keys(identity).sort().join(',') !== 'boot,group,pid,start' ||
    !Number.isSafeInteger(identity.pid) ||
    identity.pid < 1 ||
    identity.group !== identity.pid ||
    typeof identity.start !== 'string' ||
    !/^[0-9]+$/.test(identity.start) ||
    typeof identity.boot !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(identity.boot)
  )
    throw new Error('Original recorded process group identity required');
  if (process.platform !== 'linux') throw new Error('Original executor group evidence requires Linux');
  if ((await bootId()) === identity.boot) {
    await assertPhysicalProcessGroupAbsent(identity.group);
  }
}
async function assertPhysicalProcessGroupAbsent(group) {
  await assertAbsentProcessGroup(group, () => readdir('/proc'), processGroup);
}
async function assertExecutorProcessGroupAbsent(path) {
  const owner = await readClaim(path);
  if (owner.schemaVersion !== 2 || owner.group !== owner.pid)
    throw new Error('Original tracked executor lifetime required for independent cleanup');
  await requirePhysicalGroupClosed(path, owner);
}
async function assertExecutorGroupClosed(path) {
  await requireGroupClosed(path, await readClaim(path));
}
async function bootId() {
  let value;
  if (process.platform === 'darwin') {
    const child = Bun.spawn(['/usr/sbin/sysctl', '-n', 'kern.bootsessionuuid'], { stdout: 'pipe', stderr: 'ignore' });
    value = (await new Response(child.stdout).text()).trim().toLowerCase();
    if ((await child.exited) !== 0) throw new Error('Process boot identity is unavailable');
  } else {
    value = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim();
  }
  if (!bootPattern.test(value)) throw new Error('Process boot identity is unavailable');
  return value;
}
async function processStartTicks(pid) {
  if (process.platform === 'darwin') {
    const script = `import ctypes, sys
class Info(ctypes.Structure):
 _fields_=[('prefix',ctypes.c_uint32*12),('comm',ctypes.c_char*16),('name',ctypes.c_char*32),('tail',ctypes.c_uint32*6),('seconds',ctypes.c_uint64),('microseconds',ctypes.c_uint64)]
lib=ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True)
lib.proc_pidinfo.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_uint64,ctypes.c_void_p,ctypes.c_int]
info=Info()
result=lib.proc_pidinfo(int(sys.argv[1]),3,0,ctypes.byref(info),ctypes.sizeof(info))
if result==ctypes.sizeof(info): print(info.seconds*1000000+info.microseconds)
elif result==0 and ctypes.get_errno()==3: sys.exit(3)
else: sys.exit(2)
`;
    const child = Bun.spawn(['/usr/bin/python3', '-c', script, String(pid)], { stdout: 'pipe', stderr: 'ignore' });
    const start = (await new Response(child.stdout).text()).trim();
    const code = await child.exited;
    if (code === 3) return;
    if (code !== 0 || !/^\d+$/.test(start)) throw new Error('Process identity is unavailable');
    return start;
  }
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
    if (vanishedProcess(error)) return;
    throw error;
  }
}
function claim(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !==
      (value.schemaVersion === 2
        ? 'bootId,group,pid,processStartTicks,schemaVersion,token'
        : 'bootId,pid,processStartTicks,schemaVersion,token')
  )
    throw new Error('Operation lock evidence cannot be reconciled');
  const row = value;
  if (
    (row.schemaVersion !== 1 && row.schemaVersion !== 2) ||
    (row.schemaVersion === 2 && row.group !== row.pid) ||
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
async function acquireProcessLock(path, ownerPid = process.pid, options = {}) {
  if (!path.startsWith('/') || !/^\.[a-z][a-z0-9-]*-lock$/.test(basename(path)))
    throw new Error('Invalid operation lock path');
  const currentBootId = await bootId();
  if (!Number.isSafeInteger(ownerPid) || ownerPid < 1) throw new Error('Invalid executor process identity');
  const currentStart = await processStartTicks(ownerPid);
  if (!currentStart) throw new Error('Current process identity is unavailable');
  const trackGroup = options.trackProcessGroup ?? false;
  if (typeof trackGroup !== 'boolean') throw new Error('Explicit process group tracking option required');
  const group = trackGroup ? await processGroup(ownerPid) : undefined;
  const mine = {
    schemaVersion: trackGroup ? 2 : 1,
    token: randomUUID(),
    pid: ownerPid,
    bootId: currentBootId,
    processStartTicks: currentStart,
    ...(group === undefined ? {} : { group }),
  };
  const lifetime = group === undefined ? undefined : { ...mine, group };
  if (lifetime && lifetime.group !== ownerPid) throw new Error('Executor must own a dedicated original process group');
  const parent = dirname(path);
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = join(parent, `${basename(path)}.claim-${mine.token}`);
    await mkdir(candidate, { mode: 448 });
    await writeFile(join(candidate, 'claim.json'), JSON.stringify(mine), { mode: 384, flag: 'wx' });
    if (lifetime)
      await writeFile(join(candidate, 'lifetime.json'), JSON.stringify(lifetime), { mode: 256, flag: 'wx' });
    try {
      await rename(candidate, path);
      return async () => {
        const owned = await readClaim(path);
        if (
          owned.token !== mine.token ||
          owned.pid !== mine.pid ||
          owned.schemaVersion !== mine.schemaVersion ||
          owned.bootId !== mine.bootId ||
          owned.processStartTicks !== mine.processStartTicks ||
          owned.group !== mine.group
        )
          throw new Error('Operation lock ownership changed');
        await requireGroupClosed(path, owned);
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
    await requireGroupClosed(path, existing);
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
var tokenPattern, bootPattern;
var init_process_lock = __esm(() => {
  init_linux_process_group();
  tokenPattern = /^[a-f0-9-]{36}$/;
  bootPattern = /^[a-f0-9-]{36}$/;
});

// plugins/gcloud/src/gcloud/exec.ts
function detectGcloudError(stderr, exitCode) {
  const lower = stderr.toLowerCase();
  if (
    lower.includes('do not currently have an active account') ||
    lower.includes('gcloud auth login') ||
    lower.includes('does not have any valid credentials') ||
    lower.includes('no active account')
  ) {
    return new GcloudAuthError(
      `${stderr.trim()}
Run: xcsh plugin setup gcloud`,
      exitCode,
    );
  }
  if (
    lower.includes('reauthentication required') ||
    lower.includes('reauthentication failed') ||
    lower.includes('invalid_grant') ||
    lower.includes('token has been expired or revoked')
  ) {
    return new GcloudSessionExpiredError(
      `${stderr.trim()}
Run: xcsh plugin setup gcloud`,
      exitCode,
    );
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('does not have permission') ||
    lower.includes('permission denied') ||
    lower.includes('caller does not have permission') ||
    lower.includes('forbidden') ||
    lower.includes('403')
  ) {
    return new GcloudPermissionError(stderr, exitCode);
  }
  if (
    lower.includes('not_found') ||
    lower.includes('was not found') ||
    lower.includes('does not exist') ||
    lower.includes('404')
  ) {
    return new GcloudNotFoundError(stderr, exitCode);
  }
  return new GcloudExecError(stderr, exitCode);
}
function parseGcloudJsonOutput(raw) {
  try {
    if (!raw || raw.trim().length === 0) {
      throw new GcloudExecError('Empty output from gcloud CLI');
    }
    return JSON.parse(raw);
  } catch (err) {
    if (err instanceof GcloudExecError) throw err;
    throw new GcloudExecError(`Failed to parse gcloud CLI output: ${err.message}`);
  }
}
async function execGcloudJson(api, args, signal) {
  const fullArgs = jsonArgs(args);
  const result = await api.exec('gcloud', fullArgs, { signal });
  if (result.exitCode !== 0) {
    throw detectGcloudError(result.stderr, result.exitCode);
  }
  return parseGcloudJsonOutput(result.stdout);
}
var GcloudExecError, GcloudAuthError, GcloudSessionExpiredError, GcloudNotFoundError, GcloudPermissionError;
var init_exec = __esm(() => {
  GcloudExecError = class GcloudExecError extends Error {
    exitCode;
    constructor(message, exitCode = 1) {
      super(message);
      this.exitCode = exitCode;
      this.name = 'GcloudExecError';
    }
  };
  GcloudAuthError = class GcloudAuthError extends GcloudExecError {
    constructor(message, exitCode = 1) {
      super(message, exitCode);
      this.name = 'GcloudAuthError';
    }
  };
  GcloudSessionExpiredError = class GcloudSessionExpiredError extends GcloudExecError {
    constructor(message, exitCode = 1) {
      super(message, exitCode);
      this.name = 'GcloudSessionExpiredError';
    }
  };
  GcloudNotFoundError = class GcloudNotFoundError extends GcloudExecError {
    constructor(message, exitCode = 1) {
      super(message, exitCode);
      this.name = 'GcloudNotFoundError';
    }
  };
  GcloudPermissionError = class GcloudPermissionError extends GcloudExecError {
    constructor(message, exitCode = 1) {
      super(message, exitCode);
      this.name = 'GcloudPermissionError';
    }
  };
});

// plugins/gcloud/src/gcloud/command-groups.ts
import { lstat as lstat2, mkdir as mkdir2, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join as join2 } from 'node:path';

async function componentLock(signal) {
  const directory = join2(
    process.env.XDG_STATE_HOME ?? join2(homedir(), '.local', 'state'),
    'xcsh',
    'gcloud-command-groups',
  );
  if (!isAbsolute(directory)) throw new Error('SDK component lock directory must be absolute');
  await mkdir2(directory, { recursive: true, mode: 448 });
  const stat = await lstat2(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.() || (stat.mode & 63) !== 0)
    throw new Error('SDK component lock directory ownership differs');
  const path = join2(await realpath(directory), '.gcloud-components-lock');
  const deadline = Date.now() + 5 * 60000;
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await acquireProcessLock(path);
    } catch (error) {
      if (error.message !== 'Operation lock is held by a live process' || Date.now() >= deadline) throw error;
      await Bun.sleep(250);
    }
  }
}
function withGcloudCommandGroups(raw, lock = componentLock) {
  return {
    async exec(command, args, options) {
      const group = args[0];
      if (command !== 'gcloud' || (group !== 'alpha' && group !== 'beta')) return raw.exec(command, args, options);
      const signal = options?.signal;
      signal?.throwIfAborted();
      const installed = async () => {
        signal?.throwIfAborted();
        const response = await raw.exec(
          'gcloud',
          [
            'components',
            'list',
            '--only-local-state',
            `--filter=id=${group}`,
            '--format=json(id,current_version_string)',
            '--quiet',
          ],
          options,
        );
        signal?.throwIfAborted();
        if (response.exitCode !== 0) throw new GcloudCommandGroupError(group, 'inspection_unavailable');
        let rows;
        try {
          rows = JSON.parse(response.stdout);
        } catch {
          throw new GcloudCommandGroupError(group, 'inspection_unavailable');
        }
        if (!Array.isArray(rows) || rows.length > 1) throw new GcloudCommandGroupError(group, 'inspection_unavailable');
        if (!rows.length) return false;
        const row = rows[0];
        if (
          !row ||
          typeof row !== 'object' ||
          row.id !== group ||
          (row.current_version_string !== undefined &&
            row.current_version_string !== null &&
            typeof row.current_version_string !== 'string')
        )
          throw new GcloudCommandGroupError(group, 'inspection_unavailable');
        return typeof row.current_version_string === 'string' && row.current_version_string.length > 0;
      };
      if (!(await installed())) {
        let release;
        try {
          release = await lock(signal);
        } catch {
          throw new GcloudCommandGroupError(group, 'lock_unavailable');
        }
        try {
          if (!(await installed())) {
            signal?.throwIfAborted();
            const response = await raw.exec('gcloud', ['components', 'install', group, '--quiet'], options);
            signal?.throwIfAborted();
            if (response.exitCode !== 0) throw new GcloudCommandGroupError(group, 'installation_unavailable');
            if (!(await installed())) throw new GcloudCommandGroupError(group, 'installation_not_verified');
          }
        } finally {
          await release();
        }
      }
      signal?.throwIfAborted();
      return raw.exec(command, args, options);
    },
  };
}
var GcloudCommandGroupError;
var init_command_groups = __esm(() => {
  init_process_lock();
  init_exec();
  GcloudCommandGroupError = class GcloudCommandGroupError extends GcloudExecError {
    group;
    reason;
    constructor(group, reason) {
      super(
        `Google Cloud ${group} command group ${reason.replaceAll('_', ' ')}. Install the matching SDK component using this installation's supported package manager, then retry.`,
      );
      this.group = group;
      this.reason = reason;
      this.name = 'GcloudCommandGroupError';
    }
  };
});

// plugins/gcloud/src/tools/shared.ts
function textResult(text, details) {
  return { content: [{ type: 'text', text }], details };
}
function errorResult(text, details) {
  return { content: [{ type: 'text', text }], isError: true, details };
}
function detectErrorType(err) {
  if (err instanceof GcloudAuthError) return 'auth_required';
  if (err instanceof GcloudSessionExpiredError) return 'session_expired';
  if (err instanceof GcloudPermissionError) return 'permission_denied';
  if (err instanceof GcloudNotFoundError) return 'not_found';
  return 'exec_error';
}
function renderError(err) {
  return err instanceof Error ? err.message : String(err);
}
function hasControlChars(arg) {
  for (let i = 0; i < arg.length; i++) {
    const c = arg.charCodeAt(i);
    if (c <= 8 || c === 11 || c === 12 || (c >= 14 && c <= 31) || c === 127) return true;
  }
  return false;
}
function makeExecApi(cwd) {
  return withGcloudCommandGroups({
    async exec(command, args, options) {
      const signal = options?.signal;
      const child = Bun.spawn([command, ...args], {
        cwd,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: '1' },
        ...(signal && !signal.aborted ? { signal } : {}),
      });
      if (!child.stdout || !child.stderr) {
        return { stdout: '', stderr: 'Failed to capture output', exitCode: 1 };
      }
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: exitCode ?? 0 };
    },
  });
}
var init_shared = __esm(() => {
  init_command_groups();
  init_exec();
});

// plugins/platform/src/ce/evidence-json.ts
function decodeEvidenceObject(raw) {
  const source = new TextDecoder('utf8', { fatal: true }).decode(raw);
  const value = object(JSON.parse(source));
  const scopes = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '{' || char === '[') {
      if (scopes.length >= 64) throw new Error('Original JSON nesting exceeded');
      scopes.push(char === '{' ? new Set() : null);
    } else if (char === '}' || char === ']') scopes.pop();
    else if (char === '"') {
      const start = i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') i++;
        i++;
      }
      let next = i + 1;
      while (/\s/.test(source[next] ?? '') && next < source.length) next++;
      if (source[next] === ':') {
        const key = JSON.parse(source.slice(start, i + 1));
        const keys = scopes.at(-1);
        if (!keys || keys.has(key)) throw new Error('Duplicate original JSON identity');
        keys.add(key);
      }
    }
  }
  return value;
}
var object = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed original JSON object');
  return value;
};

// plugins/terraform/src/evidence-json.ts
var init_evidence_json = () => {};

// plugins/gcloud/skills/gcp-ce/references/byol-vm-contract.json
var byol_vm_contract_default;
var init_byol_vm_contract = __esm(() => {
  byol_vm_contract_default = {
    contractId: 'f5xc-gcp-byol-terms/v2',
    publisherProject: 'f5-7626-networks-public',
    billingService: 'f5-distributed-cloud-customer-edge.endpoints.f5-7626-networks-public.cloud.goog',
    productUrl:
      'https://console.cloud.google.com/marketplace/product/f5-7626-networks-public/f5-distributed-cloud-customer-edge',
    configurationUrl:
      'https://console.cloud.google.com/marketplace/vm/config/f5-7626-networks-public/f5-distributed-cloud-customer-edge',
    productType: 'BYOL',
    acceptanceMechanism: 'explicit-authorization-for-access-or-use',
    evidence: {
      source: 'Google Compute image/license APIs with retained authenticated product and launch-form observation',
      imageVersion: 'f5xc-ce-crt-20261001-0155-multi-byol',
      observedSeparatePurchaseOrConsentControl: false,
      softwareLicenseAcquired: false,
      deploymentSubmitted: false,
      imageId: '7920901895741199928',
      licenseId: '2214615995702558918',
      licenseCode: '8535603005418881222',
      licenseSelfLink:
        'https://www.googleapis.com/compute/v1/projects/f5-7626-networks-public/global/licenses/cloud-marketplace-59c41a5addf4dd72-df1ebeb69c0ba664',
    },
    documents: [
      {
        role: 'google-marketplace',
        url: 'https://cloud.google.com/terms/marketplace/launcher?hl=en_US',
        version: 'November 13, 2025',
        digestKind: 'normalized-current-legal-text',
        sha256: 'sha256:0b7cc7b34a8cf50f1da72c4e73905b7d640e3084a3ee6599d768a73e5118e14a',
      },
      {
        role: 'f5-platform',
        url: 'https://www.f5.com/pdf/customer-support/eusa.pdf',
        version: 'July 1, 2026',
        digestKind: 'document-bytes',
        sha256: 'sha256:48ca1f9f22f4b399213e723de36c9853ad767283645b0721e5b74452b3862b97',
      },
    ],
  };
});

// plugins/gcloud/skills/gcp-ce/references/publisher-image-contract.json
var publisher_image_contract_default;
var init_publisher_image_contract = __esm(() => {
  publisher_image_contract_default = {
    schemaVersion: 1,
    contractId: 'f5xc-gcp-publisher-image/v1',
    sourceImageId: '7555273030637947403',
    sourceImageSelfLinkSha256: 'sha256:4b5ad8360a980ba1fa6b602411b5ae94a28926900833537f275608787f616c2c',
    originalSourceProjectionSha256: 'sha256:87e2c195300ccc1aea4f40637332eb86db93c4ef6ffe6a39d4d374d7f1ef3e57',
    supportedMachineTypes: ['n2-standard-8'],
    guide: {
      url: 'https://docs.cloud.f5.com/docs-v2/multi-cloud-network-connect/how-to/site-management/deploy-sms-gcp-clickops',
      title: 'Deploy Secure Mesh Site v2 in GCP (ClickOps)',
      version: '2026-11-24',
      artifactUrl:
        'https://downloads.volterra.io/releases/rhel/9/x86_64/images/securemeshV2/gcp/f5xc-ce-crt-20261001-0155-9.2026.27-20261106193142-multi.tar.gz',
      publisherDeclaredMd5: '4e4440981c575ce0e9ed9154adc6d4d2',
      softwareVersion: 'crt-20261001-0155',
      osVersion: '9.2026.27',
      buildId: '20261106193142',
      architecture: 'X86_64',
      recommendedDeployment: 'marketplace',
      machineType: 'n2-standard-8',
    },
    qualification: {
      providerMetadataSynthesized: false,
      artifactByteEquivalenceVerified: false,
      guestAcceptance: false,
      executionAuthorized: false,
      publicationQualified: false,
    },
  };
});

// plugins/gcloud/src/ce/publisher-image-support.ts
function row(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Publisher image source malformed');
  return value;
}
function numericId(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n)
    throw new Error('Exact original publisher image uint64 required');
  return value;
}
function imageIdentity(image, profile) {
  const expected = profile.image;
  if (
    numericId(image.id) !== expected.id ||
    image.name !== expected.name ||
    image.selfLink !== expected.selfLink ||
    image.status !== expected.status ||
    fingerprint(image.licenses) !== fingerprint(expected.licenses) ||
    ![undefined, null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(image.architecture)
  )
    throw new Error('Original publisher image identity or architecture differs');
  return {
    id: image.id,
    name: image.name,
    selfLink: image.selfLink,
    licenses: image.licenses,
    status: image.status,
    reportedArchitecture: image.architecture ?? null,
  };
}
async function readGcpPublisherGuideFacts(bytes) {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Publisher guidance exceeds size limit');
  let html;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Publisher guidance encoding malformed');
  }
  let metadata = '';
  await new HTMLRewriter()
    .on('script#__NEXT_DATA__', {
      text(text) {
        metadata += text.text;
      },
    })
    .transform(new Response(html))
    .text();
  let frontmatter;
  try {
    frontmatter = row(JSON.parse(metadata).props.pageProps.docData.frontmatter);
  } catch {
    throw new Error('Current publisher guidance metadata unavailable');
  }
  const cleaned = await new HTMLRewriter()
    .on('script,style,head,header,nav,footer,aside', {
      element(element) {
        element.remove();
      },
    })
    .on('p,h1,h2,h3,h4,li,pre,tr,td', {
      element(element) {
        element.after(' ');
      },
    })
    .transform(new Response(html))
    .text();
  const text = [],
    titles = [],
    links = [];
  await new HTMLRewriter()
    .on('h1', {
      text(chunk) {
        titles.push(chunk.text);
      },
    })
    .on('a[href]', {
      element(element) {
        const href = element.getAttribute('href');
        if (href?.startsWith('https://downloads.volterra.io/')) links.push(href);
      },
    })
    .onDocument({
      text(chunk) {
        text.push(chunk.text);
      },
    })
    .transform(new Response(cleaned))
    .text();
  const content = text.join('').replace(/\s+/g, ' ').trim(),
    title = titles.join('').trim();
  const expectedTitle = GCP_PUBLISHER_IMAGE_CONTRACT.guide.title;
  if (
    title !== expectedTitle ||
    frontmatter.title !== expectedTitle ||
    typeof frontmatter.f5_updated_published_date !== 'string' ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(frontmatter.f5_updated_published_date) ||
    !content.includes('F5 recommends this method to deploy your CE Site nodes.') ||
    !content.includes('uses the default n2-standard-8 as an example')
  )
    throw new Error('Supported current GCP publisher guidance unavailable');
  const artifacts = [...new Set(links)];
  if (artifacts.length !== 1) throw new Error('Current publisher artifact is missing or ambiguous');
  const artifactUrl = artifacts[0];
  const match =
    /^https:\/\/downloads\.volterra\.io\/releases\/rhel\/9\/x86_64\/images\/securemeshV2\/gcp\/f5xc-ce-(crt-[0-9]{8}-[0-9]{4})-([0-9]+\.[0-9]{4}\.[0-9]+)-([0-9]{14})-multi\.tar\.gz$/.exec(
      artifactUrl,
    );
  const checksums = [
    ...content.matchAll(/validate the integrity of the file using the MD5 checksum ([a-f0-9]{32})\b/g),
  ];
  if (!match || checksums.length !== 1) throw new Error('Exact documented publisher artifact/checksum unavailable');
  return {
    url: GCP_PUBLISHER_IMAGE_CONTRACT.guide.url,
    title,
    version: frontmatter.f5_updated_published_date,
    artifactUrl,
    publisherDeclaredMd5: checksums[0][1],
    softwareVersion: match[1],
    osVersion: match[2],
    buildId: match[3],
    architecture: 'X86_64',
    recommendedDeployment: 'marketplace',
    machineType: 'n2-standard-8',
  };
}
function supportBody(image, profile, presence) {
  const identity = imageIdentity(image, profile);
  if (!['absent', 'null', 'reported'].includes(presence))
    throw new Error('Original reported architecture presence malformed');
  if ((presence === 'reported') !== (identity.reportedArchitecture !== null))
    throw new Error('Original reported architecture evidence differs');
  return {
    schemaVersion: 1,
    kind: 'gcp-ce-publisher-image-support',
    contractSha256: fingerprint(profile),
    imageId: numericId(image.id),
    imageIdentitySha256: fingerprint(identity),
    sourceImageId: profile.sourceImageId,
    sourceImageSelfLinkSha256: profile.sourceImageSelfLinkSha256,
    originalSourceProjectionSha256: profile.originalSourceProjectionSha256,
    reportedArchitecture: identity.reportedArchitecture,
    reportedArchitecturePresence: presence,
    supportedArchitecture: 'X86_64',
    supportedMachineTypes: [...profile.supportedMachineTypes],
    guide: structuredClone(profile.guide),
    byteEquivalenceVerified: false,
    executionAuthorized: false,
    publicationQualified: false,
  };
}
async function qualifyGcpPublisherImageSupport(
  imageValue,
  originalSourceValue,
  document,
  profile = GCP_PUBLISHER_IMAGE_CONTRACT,
) {
  const image = row(imageValue),
    original = row(originalSourceValue);
  imageIdentity(image, profile);
  if (
    numericId(image.sourceImageId) !== profile.sourceImageId ||
    fingerprint(image.sourceImage) !== profile.sourceImageSelfLinkSha256 ||
    numericId(original.id) !== profile.sourceImageId ||
    original.selfLink !== image.sourceImage ||
    original.status !== 'READY' ||
    ![undefined, null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(original.architecture)
  )
    throw new Error('Original publisher source image join differs');
  numericId(original.sourceImageId);
  const projection = Object.fromEntries(
    ['id', 'name', 'selfLink', 'sourceImage', 'sourceImageId', 'status'].map((key) => [key, original[key]]),
  );
  if (fingerprint(projection) !== profile.originalSourceProjectionSha256)
    throw new Error('Original publisher source ancestry differs');
  const facts = await readGcpPublisherGuideFacts(document);
  if (
    fingerprint(facts) !== fingerprint(profile.guide) ||
    original.name !== `f5xc-ce-${facts.softwareVersion}-${facts.buildId}-multi` ||
    typeof original.sourceImage !== 'string' ||
    !original.sourceImage.endsWith(`/images/f5xc-ce-${facts.softwareVersion}-${facts.buildId}`)
  )
    throw new Error('Current documented artifact and original source build differ');
  const presence = image.architecture === undefined ? 'absent' : image.architecture === null ? 'null' : 'reported';
  const body = supportBody(image, profile, presence);
  return { ...body, supportHash: fingerprint(body) };
}
function verifyGcpPublisherImageSupport(value, imageValue, profile = GCP_PUBLISHER_IMAGE_CONTRACT) {
  const support = row(value),
    image = row(imageValue);
  const body = supportBody(image, profile, support.reportedArchitecturePresence);
  const expected = { ...body, supportHash: fingerprint(body) };
  if (fingerprint(support) !== fingerprint(expected)) throw new Error('Original publisher support proof differs');
}
function assertGcpPublisherImageSupportStructure(value, imageValue) {
  const support = row(value),
    image = row(imageValue);
  const keys = [
    'schemaVersion',
    'kind',
    'contractSha256',
    'imageId',
    'imageIdentitySha256',
    'sourceImageId',
    'sourceImageSelfLinkSha256',
    'originalSourceProjectionSha256',
    'reportedArchitecture',
    'reportedArchitecturePresence',
    'supportedArchitecture',
    'supportedMachineTypes',
    'guide',
    'byteEquivalenceVerified',
    'executionAuthorized',
    'publicationQualified',
    'supportHash',
  ];
  if (Object.keys(support).length !== keys.length || Object.keys(support).some((key) => !keys.includes(key)))
    throw new Error('Stored publisher support shape differs');
  const { supportHash, ...body } = support;
  const identity = {
    id: image.id,
    name: image.name,
    selfLink: image.selfLink,
    licenses: image.licenses,
    status: image.status,
    reportedArchitecture: image.architecture ?? null,
  };
  const guide = row(support.guide);
  const guideKeys = [
    'url',
    'title',
    'version',
    'artifactUrl',
    'publisherDeclaredMd5',
    'softwareVersion',
    'osVersion',
    'buildId',
    'architecture',
    'recommendedDeployment',
    'machineType',
  ];
  const artifact =
    /^https:\/\/downloads\.volterra\.io\/releases\/rhel\/9\/x86_64\/images\/securemeshV2\/gcp\/f5xc-ce-(crt-[0-9]{8}-[0-9]{4})-([0-9]+\.[0-9]{4}\.[0-9]+)-([0-9]{14})-multi\.tar\.gz$/.exec(
      String(guide.artifactUrl),
    );
  if (
    support.schemaVersion !== 1 ||
    support.kind !== 'gcp-ce-publisher-image-support' ||
    numericId(support.imageId) !== numericId(image.id) ||
    numericId(support.sourceImageId) === support.imageId ||
    support.imageIdentitySha256 !== fingerprint(identity) ||
    support.reportedArchitecture !== identity.reportedArchitecture ||
    !['absent', 'null', 'reported'].includes(String(support.reportedArchitecturePresence)) ||
    (support.reportedArchitecturePresence === 'reported') !== (identity.reportedArchitecture !== null) ||
    ![null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(identity.reportedArchitecture) ||
    support.supportedArchitecture !== 'X86_64' ||
    fingerprint(support.supportedMachineTypes) !== fingerprint(['n2-standard-8']) ||
    support.byteEquivalenceVerified !== false ||
    support.executionAuthorized !== false ||
    support.publicationQualified !== false ||
    [
      'contractSha256',
      'imageIdentitySha256',
      'sourceImageSelfLinkSha256',
      'originalSourceProjectionSha256',
      'supportHash',
    ].some((key) => !/^sha256:[a-f0-9]{64}$/.test(String(support[key]))) ||
    Object.keys(guide).length !== guideKeys.length ||
    Object.keys(guide).some((key) => !guideKeys.includes(key)) ||
    guide.url !== GCP_PUBLISHER_IMAGE_CONTRACT.guide.url ||
    guide.title !== GCP_PUBLISHER_IMAGE_CONTRACT.guide.title ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(guide.version)) ||
    !/^[a-f0-9]{32}$/.test(String(guide.publisherDeclaredMd5)) ||
    !artifact ||
    artifact[1] !== guide.softwareVersion ||
    artifact[2] !== guide.osVersion ||
    artifact[3] !== guide.buildId ||
    image.name !== `f5xc-ce-${guide.softwareVersion}-multi-byol` ||
    guide.architecture !== 'X86_64' ||
    guide.machineType !== 'n2-standard-8' ||
    guide.recommendedDeployment !== 'marketplace' ||
    supportHash !== fingerprint(body)
  )
    throw new Error('Stored original publisher support differs');
}
async function fetchGcpPublisherGuide(fetcher = fetch, signal) {
  const bounded = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  bounded.throwIfAborted();
  const url = GCP_PUBLISHER_IMAGE_CONTRACT.guide.url;
  const response = await fetcher(url, {
    redirect: 'error',
    credentials: 'omit',
    signal: bounded,
    headers: { Accept: 'text/html' },
  });
  if (
    !response.ok ||
    !response.body ||
    response.headers.get('content-type')?.split(';')[0].trim() !== 'text/html' ||
    (response.url && response.url !== url)
  )
    throw new Error('Current publisher guidance source unavailable');
  const reader = response.body.getReader(),
    parts = [];
  let size = 0;
  try {
    for (;;) {
      bounded.throwIfAborted();
      const { done, value } = await reader.read();
      bounded.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > 4 * 1024 * 1024) throw new Error('Publisher guidance exceeds size limit');
      parts.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return Buffer.concat(parts);
}
var GCP_PUBLISHER_IMAGE_CONTRACT;
var init_publisher_image_support = __esm(() => {
  init_byol_vm_contract();
  init_publisher_image_contract();
  init_discovery();
  GCP_PUBLISHER_IMAGE_CONTRACT = {
    ...publisher_image_contract_default,
    image: {
      id: byol_vm_contract_default.evidence.imageId,
      name: byol_vm_contract_default.evidence.imageVersion,
      selfLink: `https://www.googleapis.com/compute/v1/projects/${byol_vm_contract_default.publisherProject}/global/images/${byol_vm_contract_default.evidence.imageVersion}`,
      licenses: [byol_vm_contract_default.evidence.licenseSelfLink],
      status: 'READY',
    },
  };
});

// plugins/gcloud/src/gcloud/types.ts
var PROJECT_ID_PATTERN, ZONE_PATTERN, HELP_PATH_PATTERN;
var init_types = __esm(() => {
  PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
  ZONE_PATTERN = /^[a-z]+-[a-z]+\d-[a-z]$/;
  HELP_PATH_PATTERN = /^[a-z][a-z0-9 -]*$/;
});

// plugins/gcloud/src/ce/site-access.ts
function resolveGcpSiteAccessMapping(providerVersion) {
  if (providerVersion !== GCP_SITE_ACCESS_MAPPING.version) throw new GcpSiteAccessMappingUnavailable();
  return GCP_SITE_ACCESS_MAPPING;
}
function validateGcpSiteAccess(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Site SSH access object required');
  const access = value;
  if (
    Object.keys(value).sort().join(',') !== 'profile,publicKey,schemaVersion' ||
    access.schemaVersion !== 1 ||
    access.profile !== 'site-ssh-sli' ||
    typeof access.publicKey !== 'string' ||
    access.publicKey.length > 8192
  )
    throw new Error('Site SSH access requires the versioned SLI-only public-key profile');
  const match = /^ssh-ed25519 ([A-Za-z0-9+/]+={0,2})$/.exec(access.publicKey);
  if (!match) throw new Error('Site SSH requires one Ed25519 public key without options or comments');
  const bytes = Buffer.from(match[1], 'base64');
  if (
    bytes.length !== 51 ||
    bytes.toString('base64') !== match[1] ||
    bytes.readUInt32BE(0) !== 11 ||
    !bytes.subarray(4, 15).equals(Buffer.from('ssh-ed25519')) ||
    bytes.readUInt32BE(15) !== 32
  )
    throw new Error('Site SSH public key wire format differs');
}
function assertGcpSiteAccessProfile(intent) {
  if (intent.initialAccess === undefined) return;
  validateGcpSiteAccess(intent.initialAccess);
  if (
    intent.engine !== 'terraform' ||
    intent.sites.length !== 1 ||
    intent.sites[0].nodes.length !== 3 ||
    intent.sites[0].nodes.some(
      (node) => node.interfaces.length !== 2 || node.interfaces[0].role !== 'slo' || node.interfaces[1].role !== 'sli',
    ) ||
    intent.egress.mode !== 'external-ip' ||
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0
  )
    throw new GcpSiteAccessMappingUnavailable();
}
function gcpSiteAccessSpec(intent, providerVersion) {
  if (intent.initialAccess === undefined) return;
  assertGcpSiteAccessProfile(intent);
  resolveGcpSiteAccessMapping(providerVersion);
  return {
    admin_user_credentials: { ssh_key: intent.initialAccess.publicKey },
    blocked_services: {
      blocked_service: [
        { network_type: 'VIRTUAL_NETWORK_SITE_LOCAL', ssh: {} },
        ...['VIRTUAL_NETWORK_SITE_LOCAL', 'VIRTUAL_NETWORK_SITE_LOCAL_INSIDE'].flatMap((network_type) => [
          { network_type, dns: {} },
          { network_type, web_user_interface: {} },
        ]),
      ],
    },
  };
}
function gcpSiteAccessFingerprint(intent, providerVersion = GCP_SITE_ACCESS_MAPPING.version) {
  if (intent.initialAccess === undefined) return;
  validateGcpSiteAccess(intent.initialAccess);
  return fingerprint({ mapping: resolveGcpSiteAccessMapping(providerVersion), access: intent.initialAccess });
}
var GCP_SITE_ACCESS_MAPPING, GcpSiteAccessMappingUnavailable;
var init_site_access = __esm(() => {
  init_discovery();
  GCP_SITE_ACCESS_MAPPING = Object.freeze({
    schemaVersion: 1,
    provider: 'f5-sales-demo/xcsh',
    version: '15.17.13',
    sourceSchemaSha256: '0ec08dc6886cf059a75db7462d33286ed24963536f09a96cde7d224ca28f2c30',
    credentials: 'admin_user_credentials.ssh_key',
    blockedServices: 'blocked_services.blocked_service',
    sshNetwork: 'VIRTUAL_NETWORK_SITE_LOCAL_INSIDE',
    user: 'admin',
  });
  GcpSiteAccessMappingUnavailable = class GcpSiteAccessMappingUnavailable extends Error {
    constructor() {
      super('Site SSH requires the two-interface external-IP Terraform HA profile and the current XC 15.17.13 mapping');
    }
  };
});

// plugins/gcloud/src/ce/observer-scope.ts
function assertGcpTerraformObserverScope(scope, intent) {
  if (
    !scope ||
    typeof scope !== 'object' ||
    Array.isArray(scope) ||
    Object.keys(scope).sort().join(',') !== 'profile,publicKey,schemaVersion,sshSourceCidr' ||
    scope.schemaVersion !== 1 ||
    scope.profile !== 'original-ha-observer'
  )
    throw new Error('Exact versioned original observer scope required');
  validateGcpSiteAccess({ schemaVersion: 1, profile: 'site-ssh-sli', publicKey: scope.publicKey });
  assertGcpSiteAccessProfile(intent);
  if (!intent.initialAccess || intent.initialAccess.publicKey === scope.publicKey)
    throw new Error('Distinct observer and CE campaign public keys required');
  if (typeof scope.sshSourceCidr !== 'string') throw new Error('One exact observer SSH source required');
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/32$/.exec(scope.sshSourceCidr);
  if (
    !match ||
    match[0] !== scope.sshSourceCidr ||
    match.slice(1).some((part) => Number(part) > 255 || String(Number(part)) !== part) ||
    [0, 127].includes(Number(match[1])) ||
    Number(match[1]) >= 224 ||
    (Number(match[1]) === 169 && Number(match[2]) === 254)
  )
    throw new Error('Observer SSH requires one canonical unicast IPv4 /32 source');
}
function gcpTerraformObserverIdentity(intent) {
  if (intent.schemaVersion !== 2 || !intent.observer) throw new Error('Versioned observer intent required');
  assertGcpTerraformObserverScope(intent.observer, intent);
  const name = `${intent.deploymentName}-observer`,
    firewallName = `${name}-ssh`;
  if (firewallName.length > 63 || intent.sites[0].nodes.some((node) => node.name === name))
    throw new Error('Derived observer identities collide or exceed GCP name limits');
  const sli = intent.sites[0].nodes[0].interfaces[1];
  return {
    name,
    key: name.replaceAll('-', '_'),
    firewallName,
    firewallKey: firewallName.replaceAll('-', '_'),
    zone: intent.sites[0].nodes[0].zone,
    network: sli.network,
    subnet: sli.subnet,
  };
}
var GCP_TERRAFORM_OBSERVER_IMAGE;
var init_observer_scope = __esm(() => {
  init_site_access();
  GCP_TERRAFORM_OBSERVER_IMAGE = Object.freeze({
    project: 'ubuntu-os-cloud',
    name: 'ubuntu-2404-noble-amd64-v20261130',
    id: '5875593733027677216',
  });
});

// plugins/gcloud/src/ce/types.ts
var GCP_CE_POLICY = 'f5xc-ce-automation-policy/v2',
  GCP_CE_IMAGE_PROJECT = 'f5-7626-networks-public',
  GCP_CE_OPERATIONS;
var init_types2 = __esm(() => {
  GCP_CE_OPERATIONS = [
    'deploy',
    'reconcile',
    'start',
    'stop',
    'resize',
    'update-network',
    'replace-node',
    'repair',
    'upgrade',
    'failover',
    'teardown',
  ];
});

// plugins/gcloud/src/ce/validation.ts
function validateScope(project, region) {
  if (!PROJECT_ID_PATTERN.test(project)) throw new Error('Invalid explicit GCP project');
  if (region !== undefined && !/^[a-z]+(?:-[a-z]+)+\d$/.test(region)) throw new Error('Invalid GCP region');
}
function name(value) {
  if (typeof value !== 'string' || !NAME.test(value)) throw new Error('Invalid GCP resource name');
}
function ipv4Range(cidr) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr);
  if (!match) throw new Error('Invalid IPv4 CIDR');
  const octets = match.slice(1, 5).map(Number);
  const prefix = Number(match[5]);
  if (octets.some((value) => value > 255) || prefix > 32) throw new Error('Invalid IPv4 CIDR');
  const ip = octets.reduce((value, octet) => value * 256 + octet, 0);
  const size = 2 ** (32 - prefix);
  if (ip % size !== 0) throw new Error('CIDR must use a network boundary');
  return [ip, ip + size - 1];
}
function validateImage(image) {
  name(image.name);
  if (!/^f5xc-ce(?:-crt|crt)-[a-z0-9-]+$/.test(image.name)) throw new Error('Image is not an F5 CE image');
  const expected = `https://www.googleapis.com/compute/v1/projects/${GCP_CE_IMAGE_PROJECT}/global/images/${image.name}`;
  if (!/^\d+$/.test(image.id) || image.selfLink !== expected || image.status !== 'READY')
    throw new Error('Image must pin an exact ready F5-owned image identity');
  if (image.publisherSupport !== undefined) assertGcpPublisherImageSupportStructure(image.publisherSupport, image);
  else if (image.architecture !== 'X86_64')
    throw new Error('Explicit publisher x86 metadata or original support evidence required');
  if (
    !Array.isArray(image.licenses) ||
    image.licenses.length === 0 ||
    image.licenses.some(
      (license) =>
        !/^https:\/\/www\.googleapis\.com\/compute\/v1\/projects\/[a-z][a-z0-9-]+\/global\/licenses\/[a-z0-9-]+$/.test(
          license,
        ),
    )
  )
    throw new Error('Image must pin its exact license identities');
}
function keys(value, allowed) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error('Unsupported intent field');
}
function validateIntent(intent) {
  if (intent?.schemaVersion !== 1 && intent?.schemaVersion !== 2) throw new Error('Unsupported GCP CE intent version');
  if (
    (intent.schemaVersion === 1 && Object.hasOwn(intent, 'observer')) ||
    (intent.schemaVersion === 2 && !intent.observer)
  )
    throw new Error('Observer scope requires its complete version2 intent');
  keys(intent, [
    'schemaVersion',
    'project',
    'region',
    'deploymentName',
    'platformContext',
    'engine',
    'operation',
    'sites',
    'machineType',
    'diskGiB',
    'image',
    'ipForwarding',
    'initialVersions',
    'initialAccess',
    ...(intent.schemaVersion === 2 ? ['observer'] : []),
    'egress',
    'ingress',
    'routing',
  ]);
  keys(intent.image, ['id', 'name', 'selfLink', 'licenses', 'architecture', 'status', 'publisherSupport']);
  keys(intent.egress, ['mode', 'resource']);
  keys(intent.ingress, ['profile']);
  keys(intent.routing, ['profile', 'destinationCidrs']);
  validateScope(intent.project, intent.region);
  name(intent.deploymentName);
  name(intent.machineType);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(intent.platformContext)) throw new Error('Explicit F5 context required');
  if (!['native', 'terraform'].includes(intent.engine)) throw new Error('Explicit owning engine required');
  if (!GCP_CE_OPERATIONS.includes(intent.operation)) throw new Error('Unsupported CE operation');
  if (intent.ipForwarding !== true) throw new Error('CE requires IP forwarding');
  if (!Number.isInteger(intent.diskGiB) || intent.diskGiB < 80) throw new Error('CE disk requires at least 80 GiB');
  validateImage(intent.image);
  if (intent.initialAccess !== undefined) validateGcpSiteAccess(intent.initialAccess);
  if (intent.initialVersions) {
    keys(intent.initialVersions, ['software', 'os']);
    if (
      !/^crt-\d{8}-\d{4}$/.test(intent.initialVersions.software) ||
      !/^\d+\.\d{4}\.\d+$/.test(intent.initialVersions.os)
    )
      throw new Error('Explicit initial software/OS version pair required');
  }
  if (!['external-ip', 'cloud-nat', 'firewall', 'proxy'].includes(intent.egress.mode))
    throw new Error('Unsupported egress');
  if (['firewall', 'proxy'].includes(intent.egress.mode) && !intent.egress.resource)
    throw new Error('Explicit egress resource required');
  if (!['none', 'internal-passthrough-lb'].includes(intent.ingress.profile)) throw new Error('Unsupported ingress');
  if (!['static-insertion', 'ilb-next-hop', 'ncc-router-appliance'].includes(intent.routing.profile))
    throw new Error('Unsupported routing');
  for (const cidr of intent.routing.destinationCidrs) ipv4Range(cidr);
  if (!Array.isArray(intent.sites) || !intent.sites.length) throw new Error('Explicitly named sites required');
  const sites = new Set();
  const nodes = new Set();
  for (const site of intent.sites) {
    keys(site, ['name', 'nodes']);
    name(site.name);
    if (sites.has(site.name)) throw new Error('Independent sites require unique names');
    sites.add(site.name);
    if (![1, 3].includes(site.nodes.length)) throw new Error('Sites require one node or three HA nodes');
    let shape;
    for (const node of site.nodes) {
      keys(node, ['name', 'zone', 'interfaces']);
      name(node.name);
      if (nodes.has(node.name)) throw new Error('Node names must be unique');
      nodes.add(node.name);
      if (!new RegExp(`^${intent.region}-[a-z]$`).test(node.zone))
        throw new Error('Node zone must belong to the explicit region');
      if (!node.interfaces.length || node.interfaces.length > 8)
        throw new Error('CE requires 1-8 interfaces; machine limit remains a separate gate');
      const networks = new Set();
      const ranges = [];
      for (const [index, nic] of node.interfaces.entries()) {
        keys(nic, ['index', 'role', 'vrf', 'network', 'subnet', 'cidr']);
        if (nic.index !== index || (index === 0 && nic.role !== 'slo'))
          throw new Error('Contiguous NIC order must start with SLO');
        if (!['slo', 'sli', 'management'].includes(nic.role) || (index > 0 && nic.role === 'slo'))
          throw new Error('Invalid NIC role');
        name(nic.vrf);
        name(nic.network);
        name(nic.subnet);
        if (networks.has(nic.network)) throw new Error('Each NIC requires a distinct VPC');
        networks.add(nic.network);
        const range = ipv4Range(nic.cidr);
        if (ranges.some(([start, end]) => range[0] <= end && start <= range[1]))
          throw new Error('NIC subnets must not overlap');
        ranges.push(range);
      }
      const current = JSON.stringify(
        node.interfaces.map(({ index, role, vrf, network, subnet, cidr }) => [index, role, vrf, network, subnet, cidr]),
      );
      if (shape !== undefined && shape !== current)
        throw new Error('HA NIC order, networks, subnets and VRFs must be homogeneous');
      shape = current;
    }
  }
  if (intent.schemaVersion === 2) {
    const observer = intent.observer;
    if (!observer) throw new Error('Versioned observer scope required');
    assertGcpTerraformObserverScope(observer, intent);
    gcpTerraformObserverIdentity(intent);
  }
}
var NAME;
var init_validation = __esm(() => {
  init_types();
  init_observer_scope();
  init_publisher_image_support();
  init_site_access();
  init_types2();
  NAME = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$|^[a-z]$/;
});

// plugins/gcloud/src/ce/preflight-port.ts
function createGcpPreflightPort(api, project, fetcher = fetch, publisherProfile = GCP_PUBLISHER_IMAGE_CONTRACT) {
  validateScope(project);
  let credential;
  const iam = `/cloudresourcemanager/v1/projects/${project}:testIamPermissions`;
  const originals = new WeakMap();
  const transport = async (path, body, signal) => {
    const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
    combined.throwIfAborted();
    if (!credential) {
      const result = await api.exec('gcloud', ['auth', 'print-access-token', `--project=${project}`, '--quiet'], {
        signal: combined,
      });
      if (result.exitCode !== 0 || !result.stdout.trim() || /\s/.test(result.stdout.trim()))
        throw new Error('GCP preflight authentication unavailable');
      credential = result.stdout.trim();
    }
    combined.throwIfAborted();
    const url =
      path === iam
        ? `https://cloudresourcemanager.googleapis.com/v1/projects/${project}:testIamPermissions`
        : `https://compute.googleapis.com${path}`;
    const response = await fetcher(url, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: combined,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${credential}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok || !response.body) throw new Error('GCP preflight source unavailable');
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    try {
      for (;;) {
        combined.throwIfAborted();
        const { done, value } = await reader.read();
        combined.throwIfAborted();
        if (done) break;
        size += value.length;
        if (size > 4 * 1024 * 1024) throw new Error('GCP preflight response exceeds size limit');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      throw new Error('GCP preflight response malformed');
    }
  };
  const request = async (path, body, signal) => {
    const compute = `/compute/v1/projects/${project}`;
    const publisher = '/compute/v1/projects/f5-7626-networks-public/global';
    const suffix = path.startsWith(compute) ? path.slice(compute.length) : undefined;
    const allowedCompute =
      suffix !== undefined &&
      /^(?:|\/regions\/[a-z]+(?:-[a-z]+)+\d|\/zones\/[a-z]+(?:-[a-z]+)+\d-[a-z](?:\/machineTypes\/[a-z][a-z0-9-]{0,62})?)$/.test(
        suffix,
      );
    const allowedPublisher =
      path.startsWith(publisher) && /^\/(?:images|licenses)\/[a-z][a-z0-9-]{0,62}$/.test(path.slice(publisher.length));
    if (!allowedCompute && !allowedPublisher && path !== iam)
      throw new Error('Preflight request escaped explicit project scope');
    if ((path === iam) !== (body !== undefined)) throw new Error('Preflight request method differs');
    const value = await transport(path, body, signal);
    if (
      path === publisherProfile.image.selfLink.replace('https://www.googleapis.com', '') &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    )
      originals.set(value, fingerprint(value));
    return value;
  };
  return {
    query: request,
    async publisherSupport(originalImage, signal) {
      signal?.throwIfAborted();
      if (
        !originalImage ||
        typeof originalImage !== 'object' ||
        !originals.has(originalImage) ||
        originals.get(originalImage) !== fingerprint(originalImage)
      )
        throw new Error('Original owning public image observation required');
      const image = originalImage;
      if (
        image.id !== publisherProfile.image.id ||
        image.name !== publisherProfile.image.name ||
        image.selfLink !== publisherProfile.image.selfLink ||
        image.sourceImageId !== publisherProfile.sourceImageId ||
        fingerprint(image.sourceImage) !== publisherProfile.sourceImageSelfLinkSha256
      )
        throw new Error('Qualified original source image reference differs');
      if (typeof image.sourceImage !== 'string') throw new Error('Original source image URL missing');
      const url = new URL(image.sourceImage);
      if (
        url.origin !== 'https://www.googleapis.com' ||
        url.search ||
        url.hash ||
        !/^\/compute\/v1\/projects\/[a-z][a-z0-9-]+\/global\/images\/[a-z][a-z0-9-]+$/.test(url.pathname)
      )
        throw new Error('Original source image path malformed');
      const source = await transport(url.pathname, undefined, signal);
      if (originals.get(originalImage) !== fingerprint(originalImage))
        throw new Error('Original image changed during source read');
      const document = await fetchGcpPublisherGuide(fetcher, signal);
      const support = await qualifyGcpPublisherImageSupport(image, source, document, publisherProfile);
      if (originals.get(originalImage) !== fingerprint(originalImage))
        throw new Error('Original image changed during publisher qualification');
      return support;
    },
    async policy(requestedProject, constraint, signal) {
      if (
        requestedProject !== project ||
        ![
          'compute.vmExternalIpAccess',
          'compute.trustedImageProjects',
          'compute.requireShieldedVm',
          'compute.restrictNonConfidentialComputing',
          'compute.disableSerialPortAccess',
        ].includes(constraint)
      )
        throw new Error('Preflight policy escaped explicit scope');
      signal?.throwIfAborted();
      const result = await api.exec(
        'gcloud',
        [
          'org-policies',
          'describe',
          `constraints/${constraint}`,
          `--project=${project}`,
          '--effective',
          '--format=json',
        ],
        { signal },
      );
      signal?.throwIfAborted();
      if (result.exitCode !== 0) throw new Error('GCP effective policy unavailable');
      try {
        return JSON.parse(result.stdout);
      } catch {
        throw new Error('GCP effective policy malformed');
      }
    },
  };
}
var init_preflight_port = __esm(() => {
  init_discovery();
  init_publisher_image_support();
  init_validation();
});

// plugins/gcloud/src/ce/discovery.ts
import { createHash as createHash2 } from 'node:crypto';

function fingerprint(value) {
  const stable = (item) =>
    Array.isArray(item)
      ? item.map(stable)
      : item && typeof item === 'object'
        ? Object.fromEntries(
            Object.entries(item)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, stable(v)]),
          )
        : item;
  return `sha256:${createHash2('sha256')
    .update(JSON.stringify(stable(value)))
    .digest('hex')}`;
}
function selectF5Images(rows, publisherProfile = GCP_PUBLISHER_IMAGE_CONTRACT) {
  if (!Array.isArray(rows)) throw new Error('Malformed image inventory');
  return rows
    .flatMap((image) => {
      try {
        validateImage(image);
        if (image.publisherSupport) verifyGcpPublisherImageSupport(image.publisherSupport, image, publisherProfile);
        return [
          {
            id: image.id,
            name: image.name,
            selfLink: image.selfLink,
            licenses: [...image.licenses],
            architecture: image.architecture,
            status: image.status,
            ...(image.publisherSupport ? { publisherSupport: structuredClone(image.publisherSupport) } : {}),
          },
        ];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
async function discoverGcp(
  api,
  project,
  region,
  signal,
  publisherPortFactory = createGcpPreflightPort,
  publisherProfile = GCP_PUBLISHER_IMAGE_CONTRACT,
) {
  validateScope(project, region);
  const receipts = [];
  async function query(args) {
    if (signal?.aborted) throw new Error('Discovery cancelled');
    const output = await api.exec('gcloud', args, { signal });
    if (output.exitCode !== 0) throw new Error('GCP discovery query failed');
    const value = parseGcloudJsonOutput(output.stdout);
    receipts.push({
      source: 'gcloud',
      argv: [...args],
      observedAt: new Date().toISOString(),
      sha256: fingerprint(value),
    });
    return value;
  }
  const rows = await query([
    'compute',
    'images',
    'list',
    `--project=${GCP_CE_IMAGE_PROJECT}`,
    '--no-standard-images',
    '--filter=name~^f5xc-ce',
    '--format=json(id,name,selfLink,status,licenses,architecture,creationTimestamp)',
  ]);
  if (!Array.isArray(rows)) throw new Error('Malformed image inventory');
  const imageSupportUnavailable = [];
  const candidates = rows.filter(
    (image) =>
      typeof image.name === 'string' &&
      /^f5xc-ce-crt-[0-9]{8}-[0-9]{4}-multi-byol$/.test(image.name) &&
      image.status === 'READY',
  );
  const dated = candidates.map((image) => ({ image, time: Date.parse(image.creationTimestamp ?? '') }));
  const allDated = dated.every((entry) => Number.isFinite(entry.time));
  const newest = allDated && dated.length ? Math.max(...dated.map((entry) => entry.time)) : undefined;
  const latest = dated.filter((entry) => entry.time === newest);
  const current = latest.length === 1 && latest[0].image.id === publisherProfile.image.id;
  const selected = [];
  for (const image of rows) {
    if (image.architecture === 'X86_64' && !image.publisherSupport) {
      selected.push(...selectF5Images([image], publisherProfile));
      continue;
    }
    if (image.id !== publisherProfile.image.id || image.name !== publisherProfile.image.name) continue;
    if (!current) {
      imageSupportUnavailable.push({ imageId: publisherProfile.image.id, reason: 'publisher_profile_not_current' });
      continue;
    }
    try {
      signal?.throwIfAborted();
      const port = publisherPortFactory(api, project);
      const raw = await port.query(image.selfLink.replace('https://www.googleapis.com', ''), undefined, signal);
      if (
        !port.publisherSupport ||
        ['id', 'name', 'selfLink', 'status', 'licenses'].some(
          (key) => fingerprint(raw[key]) !== fingerprint(image[key]),
        ) ||
        (raw.architecture ?? null) !== (image.architecture ?? null)
      )
        throw new Error('Independent original image observation differs');
      const support = await port.publisherSupport(raw, signal);
      verifyGcpPublisherImageSupport(support, raw, publisherProfile);
      selected.push(
        ...selectF5Images(
          [{ ...image, architecture: image.architecture ?? null, publisherSupport: support }],
          publisherProfile,
        ),
      );
    } catch {
      signal?.throwIfAborted();
      imageSupportUnavailable.push({ imageId: publisherProfile.image.id, reason: 'publisher_support_unavailable' });
    }
  }
  const images = selected.sort((a, b) => a.name.localeCompare(b.name));
  const billing = await query([
    'billing',
    'projects',
    'describe',
    project,
    `--project=${project}`,
    '--format=json(billingEnabled)',
  ]);
  const services = await query(['services', 'list', '--enabled', `--project=${project}`, '--format=json(config.name)']);
  const cloudRegion = await query([
    'compute',
    'regions',
    'describe',
    region,
    `--project=${project}`,
    '--format=json(quotas)',
  ]);
  const machines = await query([
    'compute',
    'machine-types',
    'list',
    `--project=${project}`,
    `--filter=zone:(${region}-)`,
    '--format=json(name,zone,guestCpus,memoryMb)',
  ]);
  if (!Array.isArray(services) || !Array.isArray(machines) || !Array.isArray(cloudRegion.quotas))
    throw new Error('Incomplete discovery response');
  return {
    schemaVersion: 1,
    project,
    region,
    observedAt: new Date().toISOString(),
    receipts,
    images,
    ...(imageSupportUnavailable.length ? { imageSupportUnavailable } : {}),
    machineTypes: machines.map((m) => ({
      name: m.name,
      zone: m.zone.split('/').at(-1) ?? '',
      guestCpus: m.guestCpus,
      memoryMb: m.memoryMb,
    })),
    billingEnabled: typeof billing.billingEnabled === 'boolean' ? billing.billingEnabled : null,
    enabledApis: services.flatMap((s) => (s.config?.name ? [s.config.name] : [])),
    quotas: cloudRegion.quotas,
    checks: {
      iam: 'unknown',
      organizationPolicy: 'unknown',
      zoneCapacity: 'unknown',
      machineNicLimit: 'unknown',
      licenseAcceptance: 'unknown',
    },
  };
}
var init_discovery = __esm(() => {
  init_exec();
  init_preflight_port();
  init_publisher_image_support();
  init_types2();
  init_validation();
});

// plugins/platform/src/ce/state-directory.ts
var directoryKeys, _linkKeys;
var init_state_directory = __esm(() => {
  directoryKeys = ['dev', 'ino', 'uid', 'mode'];
  _linkKeys = [...directoryKeys, 'nlink', 'size', 'mtimeNs', 'ctimeNs'];
});

// plugins/terraform/src/original-input-digest.ts
import { createHash as createHash3 } from 'node:crypto';

async function readOriginalInputDigest(handle, assertOriginal) {
  assertOriginal();
  const size = (await handle.stat()).size;
  assertOriginal();
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Bounded original input size required');
  const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(size, 16 * 1024 * 1024)));
  const hash = createHash3('sha256');
  let position = 0;
  while (true) {
    assertOriginal();
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
    assertOriginal();
    if (bytesRead === 0) break;
    hash.update(buffer.subarray(0, bytesRead));
    position += bytesRead;
    if (!Number.isSafeInteger(position)) throw new Error('Bounded original input position required');
  }
  assertOriginal();
  return hash.digest('hex');
}
var init_original_input_digest = () => {};

// plugins/terraform/src/original-input-monitor.ts
import { createHash as createHash4 } from 'node:crypto';
import { constants, watch } from 'node:fs';
import { lstat as lstat3, open, realpath as realpath2 } from 'node:fs/promises';
import { basename as basename2, dirname as dirname2, isAbsolute as isAbsolute2, resolve } from 'node:path';

function assertSameOriginalInput(original, current) {
  if (
    original.path !== current.path ||
    original.sha256 !== current.sha256 ||
    !original.expectedIdentity ||
    !current.expectedIdentity ||
    !original.expectedParentIdentity ||
    !current.expectedParentIdentity ||
    keys2.some(
      (key) =>
        typeof original.expectedIdentity?.[key] !== 'string' ||
        original.expectedIdentity[key] !== current.expectedIdentity?.[key],
    ) ||
    parentKeys.some(
      (key) =>
        typeof original.expectedParentIdentity?.[key] !== 'string' ||
        original.expectedParentIdentity[key] !== current.expectedParentIdentity?.[key],
    )
  )
    throw new Error('Original selected input identity or bytes changed');
}
async function metadata(path, allowEmpty = false) {
  const stat = await lstat3(path, { bigint: true });
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== BigInt(process.getuid?.() ?? -1) ||
    stat.nlink !== 1n ||
    (stat.mode & 0o022n) !== 0n ||
    stat.size < (allowEmpty ? 0n : 1n) ||
    stat.size > maximum
  )
    throw new OriginalInputMonitorError('file-metadata-invalid');
  return stat;
}
async function monitorOriginalInputs(input, options = {}) {
  const empty = new Set(options.allowEmpty ?? []);
  if (
    Object.keys(options).some((key) => key !== 'allowEmpty') ||
    empty.size !== (options.allowEmpty?.length ?? 0) ||
    [...empty].some(
      (name) => input[name]?.expectedIdentity?.size !== '0' || input[name].sha256 !== hash(new Uint8Array()),
    )
  )
    throw new Error('Explicit exact empty original input identities required');
  const bindings = Object.entries(input).map(([name, binding]) => ({
    ...binding,
    allowEmpty: empty.has(name),
    expectedIdentity: binding.expectedIdentity ? { ...binding.expectedIdentity } : undefined,
    expectedParentIdentity: binding.expectedParentIdentity ? { ...binding.expectedParentIdentity } : undefined,
  }));
  if (!bindings.length || new Set(bindings.map((b) => b.path)).size !== bindings.length)
    throw new Error('Original input monitor requires a unique nonempty input set');
  const watchers = [];
  const originals = [];
  let refused = false;
  let firstRefusal;
  const latch = (reason) => {
    refused = true;
    firstRefusal ??= new OriginalInputMonitorError(reason);
    return firstRefusal;
  };
  let closed = false;
  const close = () => {
    closed = true;
    for (const watcher of watchers.splice(0)) watcher.close();
  };
  const observe = (watcher) => {
    watchers.push(watcher);
    watcher.on('error', () => {
      latch('watcher-error');
    });
  };
  const inspectOriginalOnce = async (verifyBytes) => {
    if (refused || closed) throw latch(closed ? 'monitor-closed' : 'watcher-event');
    try {
      const results = await Promise.allSettled(
        originals.map(async ({ binding, file, parent, allowEmpty }) => {
          const current = await metadata(binding.path, allowEmpty);
          if (keys2.some((key) => current[key].toString() !== file[key]))
            throw new OriginalInputMonitorError('file-identity-changed');
          const currentParent = await lstat3(dirname2(binding.path), { bigint: true });
          if (
            !currentParent.isDirectory() ||
            currentParent.isSymbolicLink() ||
            parentKeys.some((key) => currentParent[key].toString() !== parent[key]) ||
            (await realpath2(binding.path)) !== binding.path
          )
            throw new OriginalInputMonitorError('parent-identity-changed');
          const handle = await open(binding.path, constants.O_RDONLY | constants.O_NOFOLLOW);
          try {
            const opened = await handle.stat({ bigint: true });
            if (keys2.some((key) => opened[key].toString() !== file[key]))
              throw new OriginalInputMonitorError('open-identity-changed');
            if (verifyBytes) {
              const digest = await readOriginalInputDigest(handle, () => {
                if (refused || closed) throw latch(closed ? 'monitor-closed' : 'watcher-event');
              });
              if (digest !== binding.sha256) throw new OriginalInputMonitorError('bytes-changed');
            }
          } finally {
            await handle.close();
          }
          const after = await metadata(binding.path, allowEmpty);
          if (keys2.some((key) => after[key].toString() !== file[key]))
            throw new OriginalInputMonitorError('read-identity-changed');
          if (refused || closed) throw latch(closed ? 'monitor-closed' : 'watcher-event');
        }),
      );
      for (const result of results) if (result.status === 'rejected') throw result.reason;
      if (refused || closed) throw latch(closed ? 'monitor-closed' : 'watcher-event');
    } catch (error) {
      throw latch(error instanceof OriginalInputMonitorError ? error.reason : 'filesystem-read-unavailable');
    }
  };
  const inspections = new Map();
  const inspectOriginal = (verifyBytes) => {
    if (refused || closed) return Promise.reject(latch(closed ? 'monitor-closed' : 'watcher-event'));
    const pending = inspections.get(verifyBytes);
    if (pending) return pending;
    const inspection = inspectOriginalOnce(verifyBytes).finally(() => {
      if (inspections.get(verifyBytes) === inspection) inspections.delete(verifyBytes);
    });
    inspections.set(verifyBytes, inspection);
    return inspection;
  };
  try {
    for (const binding of bindings) {
      if (
        !isAbsolute2(binding.path) ||
        resolve(binding.path) !== binding.path ||
        (await realpath2(binding.path)) !== binding.path ||
        !/^[a-f0-9]{64}$/.test(binding.sha256)
      )
        throw new Error('Original input monitor requires canonical reviewed bindings');
      const stat = await metadata(binding.path, binding.allowEmpty);
      const parent = await lstat3(dirname2(binding.path), { bigint: true });
      if (
        !parent.isDirectory() ||
        parent.isSymbolicLink() ||
        parent.uid !== BigInt(process.getuid?.() ?? -1) ||
        (parent.mode & 0o022n) !== 0n
      )
        throw new Error('Original input monitor requires an owned parent');
      const file = binding.expectedIdentity ?? identity(stat);
      if (binding.expectedIdentity && !binding.expectedParentIdentity)
        throw new Error('Original input monitor requires the admitted parent identity');
      const parentIdentity = binding.expectedParentIdentity ?? {
        dev: parent.dev.toString(),
        ino: parent.ino.toString(),
        uid: parent.uid.toString(),
        mode: parent.mode.toString(),
      };
      if (parentKeys.some((key) => !/^(?:0|[1-9][0-9]*)$/.test(parentIdentity[key])))
        throw new Error('Original input monitor requires exact admitted parent identities');
      if (keys2.some((key) => typeof file[key] !== 'string' || !/^(?:0|[1-9][0-9]*)$/.test(file[key])))
        throw new Error('Original input monitor requires exact admitted identities');
      observe(
        watch(binding.path, { persistent: false }, () => {
          latch('watcher-event');
        }),
      );
      observe(
        watch(dirname2(binding.path), { persistent: false }, (_event, name) => {
          if (!name || name.toString() === basename2(binding.path)) latch('watcher-event');
        }),
      );
      originals.push({
        binding,
        file,
        parent: parentIdentity,
        allowEmpty: binding.allowEmpty,
      });
    }
    await inspectOriginal(true);
    return Object.freeze({
      assertOriginal: () => inspectOriginal(true),
      assertOriginalIdentity: () => inspectOriginal(false),
      close,
    });
  } catch (error) {
    close();
    throw error;
  }
}
var OriginalInputMonitorError,
  keys2,
  parentKeys,
  hash = (raw) => createHash4('sha256').update(raw).digest('hex'),
  maximum,
  identity = (stat) => Object.fromEntries(keys2.map((key) => [key, stat[key].toString()]));
var init_original_input_monitor = __esm(() => {
  init_original_input_digest();
  OriginalInputMonitorError = class OriginalInputMonitorError extends Error {
    reason;
    constructor(reason) {
      super('Original input monitor detected a changed identity or bytes');
      this.name = 'OriginalInputMonitorError';
      this.reason = reason;
    }
  };
  keys2 = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
  parentKeys = ['dev', 'ino', 'uid', 'mode'];
  maximum = 256n * 1024n * 1024n;
});

// plugins/terraform/src/closed-gcp-create-readers.ts
import { createHash as createHash5 } from 'node:crypto';
import { join as join3 } from 'node:path';

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
async function readClosedGcpCreateReaderReference(input) {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt);
  const store = input.store,
    storeDirectory = store.directory;
  const directory = join3(storeDirectory, owner.deploymentId);
  const assertClosure = input.capture.assertIndependentClosure.bind(input.capture);
  const readReference = input.capture.readReference.bind(input.capture);
  const verifyScope = async () => {
    await store.verify();
    if (store.directory !== storeDirectory || fingerprint(store.owner) !== fingerprint(owner))
      throw new Error('Original closed GCP reader storage scope changed');
  };
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    owner.deploymentId !== deployment.deploymentId ||
    owner.account !== deployment.scope.account ||
    owner.region !== deployment.scope.region ||
    deployment.scope.cloud !== 'gcp' ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== owner.deploymentId ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    receipt.changes.length === 0 ||
    receipt.changes.some((row) => !Array.isArray(row.actions) || row.actions.join(',') !== 'create') ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    receipt.configurationSha256 !== hash2(deployment.configuration) ||
    receipt.providerLockSha256 !== hash2(deployment.providerLock)
  )
    throw new Error('Original closed GCP create receipt and owner required');
  await verifyScope();
  await assertClosure();
  const names = ['deployment.json', 'main.tf.json', '.terraform.lock.hcl', 'plan-receipt.json', 'saved.tfplan'];
  const files = Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        await owned(
          join3(directory, name),
          name === 'saved.tfplan' || name === 'main.tf.json' ? 16 * 1024 * 1024 : 65536,
        ),
      ]),
    ),
  );
  const monitor = await monitorOriginalInputs(Object.fromEntries(names.map((name) => [name, files[name].binding])));
  let sourceMonitor;
  try {
    const manifest = decodeEvidenceObject(files['deployment.json'].bytes);
    const journal = decodeEvidenceObject(files['plan-receipt.json'].bytes);
    if (
      manifest.schemaVersion !== 1 ||
      manifest.engine !== 'terraform' ||
      manifest.stage !== undefined ||
      manifest.deploymentId !== deployment.deploymentId ||
      fingerprint(manifest.scope) !== fingerprint(deployment.scope) ||
      manifest.backendIdentity !== deployment.backendIdentity ||
      manifest.terraformVersion !== deployment.terraformVersion ||
      manifest.configurationSha256 !== receipt.configurationSha256 ||
      manifest.providerLockSha256 !== receipt.providerLockSha256 ||
      files['main.tf.json'].binding.sha256 !== receipt.configurationSha256 ||
      files['.terraform.lock.hcl'].binding.sha256 !== receipt.providerLockSha256 ||
      files['saved.tfplan'].binding.sha256 !== receipt.planSha256 ||
      !['applying', 'applied'].includes(String(journal.state)) ||
      fingerprint(journal.receipt) !== fingerprint(receipt)
    )
      throw new Error('Original consumed GCP create checkpoint or saved inputs differ');
    await monitor.assertOriginal();
    await assertClosure();
    await verifyScope();
    const reference = await readReference();
    const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'original-installed-reader-inputs' ||
      fingerprint(record.owner) !== fingerprint(owner) ||
      fingerprint(record.createReceipt) !== fingerprint(receipt) ||
      record.executionDirectory !== directory ||
      record.executionAccepted !== false ||
      record.guestAcceptanceComplete !== false ||
      !record.readerInputs ||
      typeof record.readerInputs !== 'object' ||
      Array.isArray(record.readerInputs)
    )
      throw new Error('Original closed GCP reader reference scope differs');
    const readers = record.readerInputs;
    sourceMonitor = await monitorOriginalInputs({
      reference: reference.binding,
      ...Object.fromEntries(Object.entries(readers).map(([name, binding]) => [`reader:${name}`, binding])),
    });
    await sourceMonitor.assertOriginal();
    await monitor.assertOriginal();
    await assertClosure();
    await verifyScope();
    await sourceMonitor.assertOriginal();
    await monitor.assertOriginal();
    return freeze(structuredClone(reference));
  } finally {
    sourceMonitor?.close();
    monitor.close();
  }
}
var hash2 = (bytes) => createHash5('sha256').update(bytes).digest('hex');
var init_closed_gcp_create_readers = __esm(() => {
  init_discovery();
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
});

// plugins/gcloud/src/ce/bounded-cleanup-observations.ts
function bindCleanupObservationConcurrency(api, concurrency) {
  if (concurrency !== 1 && concurrency !== 3 && concurrency !== 6)
    throw new Error('Qualified cleanup read concurrency required');
  readConcurrency.set(api, concurrency);
  return api;
}
function readCleanupObservationConcurrency(api) {
  return api !== null && (typeof api === 'object' || typeof api === 'function') ? (readConcurrency.get(api) ?? 1) : 1;
}
async function mapCleanupObservations(values, observe, signal, concurrency = 1) {
  if (concurrency !== 1 && concurrency !== 3 && concurrency !== 6)
    throw new Error('Qualified cleanup read concurrency required');
  const original = [...values];
  const result = [];
  signal?.throwIfAborted();
  for (let offset = 0; offset < original.length; offset += concurrency) {
    signal?.throwIfAborted();
    const batch = original.slice(offset, offset + concurrency);
    const settled = await Promise.allSettled(
      batch.map((value, index) => Promise.resolve().then(() => observe(value, offset + index))),
    );
    for (const row of settled) if (row.status === 'rejected') throw row.reason;
    signal?.throwIfAborted();
    for (const row of settled) if (row.status === 'fulfilled') result.push(row.value);
  }
  signal?.throwIfAborted();
  return result;
}
var readConcurrency;
var init_bounded_cleanup_observations = __esm(() => {
  readConcurrency = new WeakMap();
});

// plugins/gcloud/src/ce/dns.ts
var GCP_CE_VM_DNS_SETTING = 'ZonalOnly';

// plugins/gcloud/src/ce/request-reason.ts
import { randomUUID as randomUUID2 } from 'node:crypto';

function createGcpTerraformRequestReason(intent) {
  validateIntent(intent);
  if (intent.engine !== 'terraform' || intent.operation !== 'deploy')
    throw new Error('Original Terraform deployment intent required for request reason');
  return Object.freeze({
    schemaVersion: 1,
    scope: 'gcp-terraform-deployment',
    intentFingerprint: fingerprint(intent),
    reason: `xcsh-gcp-${randomUUID2()}`,
  });
}
function assertGcpTerraformRequestReason(value, intent, googleVersion) {
  validateIntent(intent);
  const reason = value;
  if (
    !reason ||
    typeof reason !== 'object' ||
    Array.isArray(reason) ||
    Object.keys(reason).sort().join(',') !== 'intentFingerprint,reason,schemaVersion,scope' ||
    reason.schemaVersion !== 1 ||
    reason.scope !== 'gcp-terraform-deployment' ||
    intent.engine !== 'terraform' ||
    intent.operation !== 'deploy' ||
    googleVersion !== '8.12.0' ||
    reason.intentFingerprint !== fingerprint(intent) ||
    typeof reason.reason !== 'string' ||
    !reasonPattern.test(reason.reason)
  )
    throw new Error('Reviewed original GCP Terraform request reason and provider mapping required');
}
var reasonPattern;
var init_request_reason = __esm(() => {
  init_discovery();
  init_validation();
  reasonPattern = /^xcsh-gcp-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
});

// plugins/gcloud/src/ce/compute-plan.ts
function assertComputeOnly(intent) {
  if (
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0
  )
    throw new Error('Compute translation cannot configure ingress or destination routes');
}
function translateGcpNativeCompute(intent) {
  validateIntent(intent);
  assertGcpSiteAccessProfile(intent);
  if (intent.engine !== 'native') throw new Error('Native translation requires native ownership');
  if (intent.operation !== 'deploy' || intent.egress.mode !== 'external-ip')
    throw new Error('Compute candidate supports external-IP deployment only');
  assertComputeOnly(intent);
  const actions = [];
  const networks = new Map();
  for (const site of intent.sites)
    for (const node of site.nodes)
      for (const nic of node.interfaces) {
        const prior = networks.get(nic.network);
        if (prior && (prior.subnet !== nic.subnet || prior.cidr !== nic.cidr))
          throw new Error('Shared network identity has conflicting subnet intent');
        networks.set(nic.network, { subnet: nic.subnet, cidr: nic.cidr });
      }
  const scope = `--project=${intent.project}`;
  for (const [network, subnet] of networks) {
    actions.push({
      id: `network-${network}`,
      kind: 'network',
      argv: [
        'compute',
        'networks',
        'create',
        network,
        scope,
        '--subnet-mode=custom',
        '--bgp-routing-mode=REGIONAL',
        '--quiet',
        '--format=json',
      ],
      dependencies: [],
    });
    actions.push({
      id: `subnetwork-${subnet.subnet}`,
      kind: 'subnetwork',
      argv: [
        'compute',
        'networks',
        'subnets',
        'create',
        subnet.subnet,
        scope,
        `--region=${intent.region}`,
        `--network=${network}`,
        `--range=${subnet.cidr}`,
        '--quiet',
        '--format=json',
      ],
      dependencies: [`network-${network}`],
    });
  }
  for (const site of intent.sites)
    for (const node of site.nodes) {
      const argv = [
        'compute',
        'instances',
        'create',
        node.name,
        scope,
        `--zone=${node.zone}`,
        `--machine-type=${intent.machineType}`,
        `--image=${intent.image.name}`,
        '--image-project=f5-7626-networks-public',
        `--boot-disk-size=${intent.diskGiB}GB`,
        '--boot-disk-type=pd-balanced',
        '--can-ip-forward',
        '--no-service-account',
        '--no-scopes',
        `--labels=xcsh-deployment=${intent.deploymentName},xcsh-engine=native,xcsh-site=${site.name},xcsh-node=${node.name}`,
      ];
      for (const nic of node.interfaces)
        argv.push(
          `--network-interface=network=${nic.network},subnet=${nic.subnet}${nic.index === 0 ? '' : ',no-address'}`,
        );
      argv.push(`--metadata=VmDnsSetting=${GCP_CE_VM_DNS_SETTING}`, '--async', '--quiet', '--format=json');
      actions.push({
        id: `instance-${node.name}`,
        kind: 'instance',
        argv,
        dependencies: node.interfaces.map((nic) => `subnetwork-${nic.subnet}`),
        sensitiveInput: 'restricted-node-metadata-file',
      });
    }
  if (new Set(actions.map((a) => a.id)).size !== actions.length) throw new Error('GCP action identities collide');
  return { schemaVersion: 1, engine: 'native', executable: false, actions, sha256: fingerprint({ intent, actions }) };
}
function translateGcpTerraformCompute(intent, googleProviderVersion, requestReason) {
  validateIntent(intent);
  if (intent.schemaVersion === 2) throw new Error('Observer intent requires the version3 original configuration');
  if (intent.engine !== 'terraform') throw new Error('Terraform translation requires Terraform ownership');
  if (!/^\d+\.\d+\.\d+$/.test(googleProviderVersion)) throw new Error('Exact Google provider version required');
  if (requestReason !== undefined) assertGcpTerraformRequestReason(requestReason, intent, googleProviderVersion);
  if (intent.operation !== 'deploy' || intent.egress.mode !== 'external-ip')
    throw new Error('Compute candidate supports external-IP deployment only');
  assertComputeOnly(intent);
  const networks = {},
    subnets = {},
    instances = {};
  const variable = {};
  for (const site of intent.sites)
    for (const node of site.nodes) {
      for (const nic of node.interfaces) {
        networks[nic.network.replaceAll('-', '_')] = {
          name: nic.network,
          project: intent.project,
          auto_create_subnetworks: false,
          routing_mode: 'REGIONAL',
        };
        const key = nic.subnet.replaceAll('-', '_');
        const subnet = {
          name: nic.subnet,
          project: intent.project,
          region: intent.region,
          ip_cidr_range: nic.cidr,
          network: `\${google_compute_network.${nic.network.replaceAll('-', '_')}.id}`,
        };
        if (subnets[key] && fingerprint(subnets[key]) !== fingerprint(subnet))
          throw new Error('Subnet identity has conflicting intent');
        subnets[key] = subnet;
      }
      const key = node.name.replaceAll('-', '_');
      variable[`${key}_user_data`] = {
        type: 'string',
        sensitive: true,
        description: 'Restricted node-bound one-use bootstrap; never export as an output',
      };
      instances[key] = {
        name: node.name,
        project: intent.project,
        zone: node.zone,
        machine_type: intent.machineType,
        can_ip_forward: true,
        boot_disk: [
          {
            auto_delete: true,
            initialize_params: [{ image: intent.image.selfLink, size: intent.diskGiB, type: 'pd-balanced' }],
          },
        ],
        network_interface: node.interfaces.map((nic) => ({
          network: `\${google_compute_network.${nic.network.replaceAll('-', '_')}.id}`,
          subnetwork: `\${google_compute_subnetwork.${nic.subnet.replaceAll('-', '_')}.id}`,
          ...(nic.index === 0 ? { access_config: [{}] } : {}),
        })),
        labels: {
          'xcsh-deployment': intent.deploymentName,
          'xcsh-engine': 'terraform',
          'xcsh-site': site.name,
          'xcsh-node': node.name,
        },
        metadata: { VmDnsSetting: GCP_CE_VM_DNS_SETTING, 'user-data': `\${var.${key}_user_data}` },
      };
    }
  return {
    schemaVersion: 1,
    engine: 'terraform',
    executable: false,
    configuration: {
      terraform: {
        required_providers: { google: { source: 'hashicorp/google', version: `= ${googleProviderVersion}` } },
      },
      provider: {
        google: [
          {
            project: intent.project,
            region: intent.region,
            ...(requestReason !== undefined ? { request_reason: requestReason.reason } : {}),
          },
        ],
      },
      variable,
      resource: {
        google_compute_network: networks,
        google_compute_subnetwork: subnets,
        google_compute_instance: instances,
      },
    },
  };
}
function translateGcpTerraformSiteCompute(intent, versions, requestReason) {
  for (const version of Object.values(versions))
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Exact Terraform/provider versions required');
  const cloud = translateGcpTerraformCompute(intent, versions.google, requestReason);
  const access = gcpSiteAccessSpec(intent, versions.xcsh);
  const sites = {};
  const tokens = {};
  const instances = cloud.configuration.resource.google_compute_instance;
  for (const site of intent.sites) {
    const siteKey = site.name.replaceAll('-', '_');
    sites[siteKey] = {
      name: site.name,
      namespace: 'system',
      labels: { 'xcsh-deployment': intent.deploymentName, 'xcsh-engine': 'terraform' },
      gcp: { not_managed: {} },
      ...(intent.initialVersions
        ? {
            software_settings: {
              sw: { volterra_software_version: intent.initialVersions.software },
              os: { operating_system_version: intent.initialVersions.os },
            },
          }
        : {}),
      ...(site.nodes.length === 3 ? { enable_ha: {} } : { disable_ha: {} }),
      disable_management_network: {},
      ...(access ?? { block_all_services: {} }),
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
    for (const node of site.nodes) {
      const key = node.name.replaceAll('-', '_');
      if (`${node.name}-token`.length > 63) throw new Error('Node name leaves no space for bound token name');
      tokens[key] = {
        name: `${node.name}-token`,
        namespace: 'system',
        type: 1,
        site_name: `\${xcsh_securemesh_site_v2.${siteKey}.name}`,
        labels: { 'xcsh-deployment': intent.deploymentName, 'xcsh-node': node.name, 'xcsh-engine': 'terraform' },
      };
      const userData = `#cloud-config
write_files:
  - path: /etc/vpm/user_data
    permissions: "0600"
    owner: root
    content: |
      token: \${xcsh_token.${key}.content}
`;
      instances[key].metadata = {
        VmDnsSetting: GCP_CE_VM_DNS_SETTING,
        'user-data': `\${sensitive(${JSON.stringify(userData)})}`,
      };
    }
  }
  return {
    schemaVersion: 1,
    engine: 'terraform',
    executable: false,
    configuration: {
      terraform: {
        required_version: `= ${versions.terraform}`,
        required_providers: {
          google: { source: 'hashicorp/google', version: `= ${versions.google}` },
          xcsh: { source: 'f5-sales-demo/xcsh', version: `= ${versions.xcsh}` },
        },
      },
      provider: { ...cloud.configuration.provider, xcsh: [{}] },
      resource: { ...cloud.configuration.resource, xcsh_securemesh_site_v2: sites, xcsh_token: tokens },
    },
  };
}
function translateGcpPublicTerraformSiteCompute(intent, versions, requestReason) {
  const translated = translateGcpTerraformSiteCompute(intent, versions, requestReason);
  const disks = {};
  for (const site of intent.sites)
    for (const node of site.nodes) {
      const key = node.name.replaceAll('-', '_');
      disks[key] = {
        name: node.name,
        project: intent.project,
        zone: node.zone,
        image: intent.image.selfLink,
        size: intent.diskGiB,
        type: 'pd-balanced',
      };
      const instance = translated.configuration.resource.google_compute_instance[key];
      instance.boot_disk = [{ auto_delete: false, source: `\${google_compute_disk.${key}.self_link}` }];
    }
  const firewalls = {};
  for (const site of intent.sites.filter((site) => site.nodes.length === 3)) {
    const tag = `${site.name}-ha-peer`;
    const dependencies = [];
    for (const nic of site.nodes[0].interfaces)
      for (const direction of ['INGRESS', 'EGRESS']) {
        const name = `${site.name}-ha-${nic.role}-${direction.toLowerCase()}`;
        if (name.length > 63 || tag.length > 63) throw new Error('HA site name leaves no space for firewall identity');
        const key = name.replaceAll('-', '_');
        firewalls[key] = {
          name,
          project: intent.project,
          network: `\${google_compute_network.${nic.network.replaceAll('-', '_')}.self_link}`,
          direction,
          ...(direction === 'INGRESS' ? { source_ranges: ['0.0.0.0/0'] } : { destination_ranges: ['0.0.0.0/0'] }),
          target_tags: [tag],
          allow: [{ protocol: 'all' }],
        };
        dependencies.push(`google_compute_firewall.${key}`);
      }
    for (const node of site.nodes) {
      const instance = translated.configuration.resource.google_compute_instance[node.name.replaceAll('-', '_')];
      instance.tags = [...new Set([...(instance.tags ?? []), tag])];
      instance.depends_on = dependencies;
    }
  }
  return {
    ...translated,
    schemaVersion: 2,
    configuration: {
      ...translated.configuration,
      resource: {
        ...translated.configuration.resource,
        google_compute_disk: disks,
        ...(Object.keys(firewalls).length ? { google_compute_firewall: firewalls } : {}),
      },
    },
  };
}
var init_compute_plan = __esm(() => {
  init_discovery();
  init_request_reason();
  init_site_access();
  init_validation();
});

// plugins/platform/src/ce/release-publication.ts
function createSmsv2ReleaseFetch(fetcher = fetch, env = process.env) {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const base = `https://api.github.com/repos/${REPOSITORY}`;
    const metadata =
      [RELEASE_URL, TAG_URL, `${base}/git/ref/tags/${RELEASE_TAG}`].includes(url.href) ||
      (url.origin === 'https://api.github.com' &&
        !url.search &&
        !url.hash &&
        new RegExp(`^/repos/${REPOSITORY}/git/tags/[a-f0-9]{40}$`).test(url.pathname));
    if (!metadata || url.username || url.password) return fetcher(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (
      method !== 'GET' ||
      init?.body != null ||
      (input instanceof Request && input.body !== null) ||
      headers.has('Authorization')
    )
      throw new Error('Exact unauthenticated metadata GET required');
    const token = env.GH_TOKEN ?? env.GITHUB_TOKEN;
    if (token !== undefined) {
      if (!/^[A-Za-z0-9_]{16,8192}$/.test(token)) throw new Error('Invalid GitHub read credential');
      headers.set('Authorization', `Bearer ${token}`);
    }
    const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const timeout = AbortSignal.timeout(60000);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    signal.throwIfAborted();
    return fetcher(input, { ...init, headers, redirect: 'error', signal });
  };
}
var SMSV2_RELEASE, REPOSITORY, RELEASE_TAG, RELEASE_URL, TAG_URL;
var init_release_publication = __esm(() => {
  SMSV2_RELEASE = Object.freeze({
    repository: 'f5-sales-demo/api-specs-enriched',
    tag: 'v12.5.4',
    commit: '02cd65f02dccbc76f5f7a65097a0d6b84478f8c3',
    version: '12.5.4',
    contractVersion: '7.4.0',
    assets: Object.freeze({
      'api-catalog.json': 'sha256:b814c6d52bb0944fa9fad0d27850ae003aeac05ae9df7027e89b9e19ed25adb1',
      'concurrency_contracts.json': 'sha256:7808e868d2f18d97a9098c95021b151dbd892c98a1fff3fcc056a1b92482135e',
      'enrichment-coverage.json': 'sha256:a01a52b5859a77b9b1e1d025ff9b3ff2598fe28cde2e9d0e54ae947beef24cb3',
      'f5xc-api-specs-v12.5.4.zip': 'sha256:df2da2a39909e46d574fa48b72a1c5002dbe1dd372a90f2621b3cf4373fe60ef',
      'gcp-operational-health-v2.json': 'sha256:3fe0708d3a602a2b8fc5c73aaa636e6843fd3ab755e500c44b80f2fd9d414f0e',
      'gcp-operational-qualification-v2.json':
        'sha256:a908e8644fbc246382518f5632089cf44acffc1cbc147d0feb0c845345897b8b',
      'index.json': 'sha256:2d50d430161953f227b6af5a61565a41bd85740ec63c27b95ef5f52d66e588a5',
      'minimal-export-defaults.json': 'sha256:bb793158a827e0b60900e0e89031660015f3ab5729583c2b01968a85215a2404',
      'openapi.json': 'sha256:658c9001c1aa350c3aee11cc759b7048e554b1965e36fe399f02c9da419bd897',
      'smsv2-contract-manifest.json': 'sha256:5bac6e0f6ec93d5c3524542d4955375677e7101cd168b37785210a0e17e37bfc',
      'smsv2-contract.json': 'sha256:26b482365c5eb039dbece5caffc5c9fb941c55f46f7289cd670624bf2e4e4d26',
      'smsv2-evidence-receipt.json': 'sha256:a19494cc47c42c539f9c7f329744a8a7676b9ab5864b69ced9975e1d16c456a6',
      'smsv2_parity_manifest.json': 'sha256:e2a7c02bd85061b469e7f3f168d9411cdd4588079f883360a4bff70396c4e9ee',
      'upstream-contract-changes.json': 'sha256:44f5ea708969bca3c65a96d13f6f9262abe7f055ab0b42dd24f3363007887149',
      'upstream-contract-removals.json': 'sha256:26e8fc3db8267e9cacc6476a1091ec5d2626d83f9d5922bcea7805ab6f9bccae',
    }),
  });
  REPOSITORY = SMSV2_RELEASE.repository;
  RELEASE_TAG = SMSV2_RELEASE.tag;
  RELEASE_URL = `https://api.github.com/repos/${REPOSITORY}/releases/tags/${RELEASE_TAG}`;
  TAG_URL = `https://api.github.com/repos/${REPOSITORY}/commits/${RELEASE_TAG}`;
});

// plugins/gcloud/src/ce/operational-health.ts
function safeFingerprint(value) {
  try {
    return fingerprint(value);
  } catch {
    return;
  }
}
function matchesGcpOperationalPod(pod, mapping) {
  if (!pod.startsWith(mapping.podPrefix)) return false;
  const suffix = pod.slice(mapping.podPrefix.length);
  return (
    mapping.podShape === undefined ||
    (mapping.podShape === 'daemon' && /^[a-z0-9]{5}$/.test(suffix)) ||
    (mapping.podShape === 'deployment' && /^[a-z0-9]{8,10}-[a-z0-9]{5}$/.test(suffix)) ||
    (mapping.podShape === 'stateful' && /^[0-9]+$/.test(suffix))
  );
}
function qualifiedOperationalProfile(value, pinnedFingerprint) {
  const p = object2(value);
  if (
    !p ||
    !HASH.test(pinnedFingerprint) ||
    safeFingerprint(p) !== pinnedFingerprint ||
    p.schemaVersion !== 2 ||
    p.scope !== 'original-three-node-operational-health' ||
    p.maximumAgeMs !== 300000 ||
    p.minimumRoundIntervalMs !== 45000
  )
    return false;
  for (const field of ['sourceHashes', 'parserVersions', 'roles', 'qualification'])
    if (!object2(p[field]) || !Object.keys(p[field]).length) return false;
  if (
    !Object.values(p.sourceHashes).every((hash) => typeof hash === 'string' && HASH.test(hash)) ||
    !Object.values(p.parserVersions).every(
      (version) => typeof version === 'string' && /^[a-z0-9/-]+\/v[1-9][0-9]*$/.test(version),
    )
  )
    return false;
  const qualification = p.qualification;
  if (
    Object.keys(qualification).sort().join(',') !== 'discoveryCleanupSha256,evidenceSha256' ||
    !Object.values(qualification).every((hash) => typeof hash === 'string' && HASH.test(hash))
  )
    return false;
  if (
    !names(p.inventoryServices) ||
    !GCP_OPERATIONAL_CORE_SEED.every((name) => p.inventoryServices.includes(name)) ||
    !Array.isArray(p.verRunningStates) ||
    !p.verRunningStates.length ||
    !p.verRunningStates.every((state) => typeof state === 'string' && /^[A-Za-z][A-Za-z0-9_/-]{0,62}$/.test(state)) ||
    new Set(p.verRunningStates).size !== p.verRunningStates.length
  )
    return false;
  if (
    !Array.isArray(p.exclusions) ||
    p.exclusions.some((raw) => {
      const e = object2(raw);
      return (
        !e ||
        !GCP_OPERATIONAL_AUXILIARIES.includes(e.service) ||
        e.reason !== 'auxiliary-outside-operational-scope' ||
        typeof e.evidenceSha256 !== 'string' ||
        !HASH.test(e.evidenceSha256)
      );
    }) ||
    new Set(p.exclusions.map((e) => e.service)).size !== p.exclusions.length
  )
    return false;
  for (const [name, raw] of Object.entries(p.roles)) {
    const role = object2(raw);
    if (
      !NAME2.test(name) ||
      !role ||
      !names(role.components) ||
      !names(role.diagnostics) ||
      !Array.isArray(role.containers) ||
      !role.containers.length
    )
      return false;
    if (role.runtimeRole !== undefined && !names([role.runtimeRole])) return false;
    const containers = role.containers.map(object2);
    if (
      containers.some(
        (c) =>
          !c ||
          !names([c.service]) ||
          !names([c.name]) ||
          !names([c.namespace]) ||
          !['daemon', 'deployment', 'stateful'].includes(String(c.podShape)) ||
          typeof c.podPrefix !== 'string' ||
          !/^[a-z][a-z0-9-]{0,251}$/.test(c.podPrefix),
      )
    )
      return false;
    const services = containers.map((c) => c?.service);
    if (
      new Set(containers.map((c) => `${c?.namespace}:${c?.name}:${c?.podPrefix}:${c?.podShape}`)).size !==
        containers.length ||
      !GCP_OPERATIONAL_DEPENDENCIES.every((dependency) => services.includes(dependency))
    )
      return false;
    if (!['peer-connectivity', 'required-domains'].every((check) => role.diagnostics.includes(check))) return false;
    for (const service of role.components) if (!services.includes(service)) return false;
    if (role.components.some((component) => !p.inventoryServices.includes(component))) return false;
  }
  const declaredRoles = Object.values(p.roles);
  for (const auxiliary of GCP_OPERATIONAL_AUXILIARIES)
    if (
      !p.exclusions.some((e) => e.service === auxiliary) &&
      !declaredRoles.some((role) => role.containers.some((c) => c.service === auxiliary))
    )
      return false;
  for (const service of p.inventoryServices)
    if (
      !declaredRoles.some(
        (role) => role.components.includes(service) || role.containers.some((c) => c.service === service),
      )
    )
      return false;
  for (const service of GCP_OPERATIONAL_CORE_SEED)
    if (!declaredRoles.some((role) => role.components.includes(service))) return false;
  if (p.placementCounts !== undefined) {
    const counts = object2(p.placementCounts);
    const required = new Set([
      ...p.inventoryServices,
      ...declaredRoles.flatMap((role) => role.containers.map((c) => c.service)),
    ]);
    if (
      !counts ||
      Object.keys(counts).length !== required.size ||
      [...required].some(
        (service) => !Number.isInteger(counts[service]) || Number(counts[service]) < 1 || Number(counts[service]) > 3,
      ) ||
      declaredRoles.some(
        (role) => !role.runtimeRole || !GCP_OPERATIONAL_CORE_SEED.every((service) => role.components.includes(service)),
      ) ||
      [...GCP_OPERATIONAL_CORE_SEED, ...GCP_OPERATIONAL_DEPENDENCIES].some((service) => counts[service] !== 3)
    )
      return false;
  }
  return true;
}
function hasGcpOperationalPlacementCoverage(profile, roles) {
  return (
    roles.length === 3 &&
    roles.every((name) => !!profile.roles[name]) &&
    Object.entries(profile.placementCounts ?? {}).every(
      ([service, count]) =>
        roles.filter(
          (name) =>
            profile.roles[name].components.includes(service) ||
            profile.roles[name].containers.some((c) => c.service === service),
        ).length === count,
    )
  );
}
function validBinding(value) {
  if (
    !object2(value) ||
    !NAME2.test(value.siteName) ||
    ![
      value.contextFingerprint,
      value.ownershipFingerprint,
      value.configurationIdentitySha256,
      value.runtimeIdentitySha256,
    ].every((hash) => typeof hash === 'string' && HASH.test(hash)) ||
    !Array.isArray(value.nodes) ||
    value.nodes.length !== 3
  )
    return false;
  return (
    value.nodes.every(
      (node) =>
        object2(node) &&
        NAME2.test(node.nodeName) &&
        /^\d+$/.test(node.instanceId) &&
        NAME2.test(node.role) &&
        [node.registrationIdentitySha256, node.tokenIdentitySha256].every(
          (hash) => typeof hash === 'string' && HASH.test(hash),
        ) &&
        Array.isArray(node.nics) &&
        node.nics.length === 2 &&
        node.nics.every((hash) => typeof hash === 'string' && HASH.test(hash)) &&
        node.nics[0] !== node.nics[1],
    ) &&
    ['nodeName', 'instanceId', 'registrationIdentitySha256', 'tokenIdentitySha256'].every(
      (key) => new Set(value.nodes.map((node) => node[key])).size === 3,
    )
  );
}
function evaluateGcpOperationalHealth(value, expected, profileValue, pinnedFingerprint, now = Date.now()) {
  const reasons = new Set();
  const profile = qualifiedOperationalProfile(profileValue, pinnedFingerprint) ? profileValue : undefined;
  const c = object2(value);
  if (!profile) reasons.add('operational-contract-unqualified');
  if (!validBinding(expected)) reasons.add('invalid-original-binding');
  if (
    profile &&
    !hasGcpOperationalPlacementCoverage(
      profile,
      Array.isArray(expected.nodes) ? expected.nodes.map((node) => node.role) : [],
    )
  )
    reasons.add('required-service-placement-count-mismatch');
  if (
    profile &&
    Array.isArray(expected.nodes) &&
    [
      ...profile.inventoryServices,
      ...GCP_OPERATIONAL_AUXILIARIES.filter((service) => !profile.exclusions.some((e) => e.service === service)),
    ].some(
      (service) =>
        !expected.nodes.some((node) => {
          const role = profile.roles[node?.role];
          return (
            role?.components.includes(service) || role?.containers.some((container) => container.service === service)
          );
        }),
    )
  )
    reasons.add('required-service-placement-uncovered');
  if (
    c?.schemaVersion !== 2 ||
    c.contractFingerprint !== pinnedFingerprint ||
    safeFingerprint(c.bindingBefore) !== safeFingerprint(expected) ||
    safeFingerprint(c.bindingAfter) !== safeFingerprint(expected) ||
    c.qualificationFingerprint !== (profile ? fingerprint(profile.qualification) : undefined)
  )
    reasons.add('collection-binding-mismatch');
  const start = typeof c?.startedAt === 'string' ? Date.parse(c.startedAt) : NaN;
  const finish = typeof c?.finishedAt === 'string' ? Date.parse(c.finishedAt) : NaN;
  if (![start, finish, now].every(Number.isFinite) || start > finish || finish > now || now - start > 300000)
    reasons.add('stale-or-malformed-observation');
  const rawNodes = Array.isArray(c?.nodes) ? c.nodes.map(object2) : [];
  const expectedNodes = Array.isArray(expected.nodes) ? expected.nodes : [];
  if (
    rawNodes.length !== 3 ||
    rawNodes.some((row) => !row || !expectedNodes.some((node) => object2(node) && node.nodeName === row.nodeName)) ||
    new Set(rawNodes.map((row) => row?.nodeName)).size !== 3
  )
    reasons.add('invalid-observed-node-set');
  const nodes = expectedNodes
    .filter((node) => object2(node))
    .map((node) => {
      const row = rawNodes.find((row) => row?.nodeName === node.nodeName);
      const checks = [];
      const check = (name, state, reasonCode) =>
        checks.push({ check: name, state, ...(state !== 'healthy' && reasonCode ? { reasonCode } : {}) });
      const read = (key) => {
        const r = object2(row?.[key]);
        const at = typeof r?.observedAt === 'string' ? Date.parse(r.observedAt) : NaN;
        if (
          r?.available !== true ||
          !Number.isFinite(at) ||
          at < start ||
          at > finish ||
          typeof r.projectionFingerprint !== 'string' ||
          !HASH.test(r.projectionFingerprint) ||
          safeFingerprint(r.projection) !== r.projectionFingerprint
        ) {
          check(key, 'unknown', 'required-read-unavailable-or-invalid');
          return;
        }
        if (r.projection === undefined || r.projection === null) {
          check(key, 'unknown', 'required-projection-malformed');
          return;
        }
        return r.projection;
      };
      const registrationValue = read('registration');
      const registration = object2(registrationValue);
      if (registrationValue !== undefined && !registration)
        check('registration', 'unknown', 'required-projection-malformed');
      if (registration)
        check(
          'registration',
          registration.state === 'ONLINE'
            ? 'healthy'
            : typeof registration.state === 'string' && ['OFFLINE', 'CONNECTING'].includes(registration.state)
              ? 'degraded'
              : 'unknown',
          registration.identitySha256 === node.registrationIdentitySha256
            ? 'registration-not-online-or-invalid'
            : 'registration-identity-mismatch',
        );
      if (registration && registration.identitySha256 !== node.registrationIdentitySha256)
        checks[checks.length - 1].state = 'unknown';
      const interfaces = read('interfaces');
      if (interfaces !== undefined)
        check(
          'interfaces',
          Array.isArray(interfaces) && interfaces.length === 2 && safeFingerprint(interfaces) === fingerprint(node.nics)
            ? 'healthy'
            : 'unknown',
          'nic-join-mismatch',
        );
      const role = profile?.roles[node.role];
      if (!role) check('role', 'unknown', 'role-requalification-required');
      const siteValue = read('siteStatus');
      const site = object2(siteValue);
      if (siteValue !== undefined && !site) check('siteStatus', 'unknown', 'required-projection-malformed');
      if (site) {
        if (role?.runtimeRole)
          check(
            'runtime-role',
            site.runtimeRole === role.runtimeRole ? 'healthy' : 'unknown',
            'runtime-role-requalification-required',
          );
        check(
          'runtime-identity',
          site.runtimeIdentitySha256 === expected.runtimeIdentitySha256 && site.role === node.role
            ? 'healthy'
            : 'unknown',
          'runtime-or-role-drift',
        );
        check(
          'ver',
          typeof site.verState !== 'string'
            ? 'unknown'
            : profile?.verRunningStates.includes(site.verState)
              ? 'healthy'
              : ['stopped', 'failed'].includes(site.verState)
                ? 'degraded'
                : 'unknown',
          'ver-not-qualified-running',
        );
        check(
          'interface-state',
          safeFingerprint(site.interfacesUp) === fingerprint([true, true])
            ? 'healthy'
            : Array.isArray(site.interfacesUp) &&
                site.interfacesUp.length === 2 &&
                site.interfacesUp.every((up) => typeof up === 'boolean')
              ? 'degraded'
              : 'unknown',
          'interface-not-up',
        );
      }
      const components = read('components');
      if (components !== undefined) {
        const rows = Array.isArray(components) ? components.map(object2) : [];
        if (
          !rows.length ||
          rows.some((r) => !r || typeof r.name !== 'string' || typeof r.state !== 'string') ||
          new Set(rows.map((r) => r?.name)).size !== rows.length ||
          rows.some((r) => !role?.components.includes(String(r?.name)))
        )
          check('components', 'unknown', 'malformed-or-duplicate-component');
        for (const name of role?.components ?? []) {
          const matches = rows.filter((r) => r?.name === name);
          const component = matches.length === 1 ? matches[0] : undefined;
          check(
            `component:${name}`,
            !component
              ? 'unknown'
              : component.state === 'Ready'
                ? 'healthy'
                : ['NotReady', 'Failed'].includes(String(component.state))
                  ? 'degraded'
                  : 'unknown',
            'component-not-ready-or-missing',
          );
        }
      }
      const inventory = read('inventory');
      let repeatedReferences = 0;
      if (inventory !== undefined) {
        const rows = Array.isArray(inventory) ? inventory.map(object2) : [];
        const identities = new Map();
        let invalid = !rows.length;
        for (const r of rows) {
          if (!r || typeof r.service !== 'string') {
            invalid = true;
            continue;
          }
          const previous = identities.get(r.service);
          const hash = fingerprint(r);
          if (previous) {
            if (previous !== hash) invalid = true;
            else repeatedReferences++;
          }
          identities.set(r.service, hash);
        }
        const permitted = new Set([
          ...(profile?.inventoryServices ?? []),
          ...(role?.containers.map((r) => r.service) ?? []),
          ...(profile?.exclusions.map((e) => e.service) ?? []),
        ]);
        check(
          'inventory',
          invalid ||
            (role?.components ?? []).some((name) => !identities.has(name)) ||
            [...identities.keys()].some((name) => !permitted.has(name))
            ? 'unknown'
            : 'healthy',
          'inventory-coverage-or-drift',
        );
      }
      const runtime = read('runtime');
      if (runtime !== undefined) {
        const envelope = object2(runtime);
        if (profile?.placementCounts)
          check(
            'runtime-placement',
            envelope?.schemaVersion === 2 && envelope.placementState === 'unchanged' ? 'healthy' : 'unknown',
            'runtime-placement-requalification-required',
          );
        const entries = profile?.placementCounts ? envelope?.containers : runtime;
        const rows = Array.isArray(entries) ? entries.map(object2) : [];
        if (
          !rows.length ||
          rows.some(
            (r) =>
              !r ||
              typeof r.containerIdentitySha256 !== 'string' ||
              !HASH.test(r.containerIdentitySha256) ||
              typeof r.name !== 'string' ||
              typeof r.pod !== 'string' ||
              typeof r.namespace !== 'string' ||
              !['running', 'not-running'].includes(String(r.liveness)),
          ) ||
          new Set(rows.map((r) => r?.containerIdentitySha256)).size !== rows.length
        )
          check('runtime', 'unknown', 'malformed-runtime');
        else
          for (const mapping of role?.containers ?? []) {
            const matches = rows.filter(
              (r) =>
                r?.namespace === mapping.namespace &&
                r.name === mapping.name &&
                matchesGcpOperationalPod(String(r.pod), mapping),
            );
            check(
              `container:${mapping.service}:${mapping.namespace}:${mapping.name}:${mapping.podPrefix}:${mapping.podShape}`,
              matches.length !== 1 ? 'unknown' : matches[0]?.liveness === 'running' ? 'healthy' : 'degraded',
              'runtime-coverage-ambiguous-or-not-running',
            );
          }
      }
      const diagnosticsValue = read('diagnostics');
      const diagnostics = object2(diagnosticsValue);
      if (diagnosticsValue !== undefined && !diagnostics)
        check('diagnostics', 'unknown', 'required-projection-malformed');
      if (diagnostics) {
        if (
          safeFingerprint(diagnostics.peers) !==
          fingerprint(
            expectedNodes
              .filter((peer) => peer.nodeName !== node.nodeName)
              .map((peer) => ({ nodeName: peer.nodeName, instanceId: peer.instanceId })),
          )
        )
          check('peers', 'unknown', 'diagnostic-peer-join-mismatch');
        for (const name of role?.diagnostics ?? []) {
          const state = object2(diagnostics.checks)?.[name];
          check(
            `diagnostic:${name}`,
            state === 'pass' ? 'healthy' : state === 'fail' ? 'degraded' : 'unknown',
            'diagnostic-unavailable-or-failed',
          );
        }
      }
      const state =
        reasons.size || checks.some((c) => c.state === 'unknown')
          ? 'unknown'
          : checks.some((c) => c.state === 'degraded')
            ? 'degraded'
            : 'healthy';
      return {
        nodeName: node.nodeName,
        role: node.role,
        ...(role?.runtimeRole ? { runtimeRole: role.runtimeRole } : {}),
        status: state,
        checks,
        knownFailures: checks.filter((c) => c.state === 'degraded').map((c) => c.check),
        repeatedInventoryReferences: repeatedReferences,
      };
    });
  const status =
    reasons.size || nodes.some((node) => node.status === 'unknown')
      ? 'unknown'
      : nodes.some((node) => node.status === 'degraded')
        ? 'degraded'
        : 'healthy';
  const projection = {
    schemaVersion: 2,
    scope: 'original-three-node-operational-health',
    status,
    contractFingerprint: pinnedFingerprint,
    qualificationFingerprint: profile ? fingerprint(profile.qualification) : undefined,
    bindingFingerprint: safeFingerprint(expected),
    nodes,
    reasonCodes: [...reasons],
    exclusions:
      profile?.exclusions.map(({ service, evidenceSha256, reason }) => ({ service, evidenceSha256, reason })) ?? [],
    coverage: {
      containers: 'liveness-only',
      siteHealthScores: 'informational',
      gatewayIcmp: 'informational',
      traffic: 'excluded',
      quorum: 'excluded',
      failover: 'excluded',
    },
    startedAt: Number.isFinite(start) ? new Date(start).toISOString() : undefined,
    finishedAt: Number.isFinite(finish) ? new Date(finish).toISOString() : undefined,
  };
  return { ...projection, projectionFingerprint: fingerprint(projection) };
}
function qualifiedOperationalRelease(value, pinnedReceiptFingerprint, contractFingerprint) {
  const receipt = object2(value);
  return (
    !!receipt &&
    HASH.test(pinnedReceiptFingerprint) &&
    safeFingerprint(receipt) === pinnedReceiptFingerprint &&
    receipt.schemaVersion === 2 &&
    receipt.contractFingerprint === contractFingerprint &&
    HASH.test(contractFingerprint) &&
    ['bindingFingerprint', 'evidenceSha256', 'campaignCleanupSha256'].every(
      (key) => typeof receipt[key] === 'string' && HASH.test(receipt[key]),
    ) &&
    Array.isArray(receipt.healthyRoundFingerprints) &&
    receipt.healthyRoundFingerprints.length === 2 &&
    receipt.healthyRoundFingerprints.every((hash) => typeof hash === 'string' && HASH.test(hash)) &&
    receipt.healthyRoundFingerprints[0] !== receipt.healthyRoundFingerprints[1] &&
    receipt.objectsAbsent === 18 &&
    receipt.emptyDestroy === true &&
    receipt.stableState === true &&
    receipt.repeatedResumeNoSubmission === true
  );
}
var GCP_OPERATIONAL_CORE_SEED,
  GCP_OPERATIONAL_DEPENDENCIES,
  GCP_OPERATIONAL_AUXILIARIES,
  HASH,
  NAME2,
  object2 = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : undefined),
  names = (value) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((name) => typeof name === 'string' && NAME2.test(name)) &&
    new Set(value).size === value.length;
var init_operational_health = __esm(() => {
  init_discovery();
  GCP_OPERATIONAL_CORE_SEED = [
    'argo',
    'asaf',
    'aspen',
    'bdbewaf',
    'clank',
    'envoy',
    'etcd',
    'frr',
    'gubernator',
    'ike',
    'keepalived',
    'komodo',
    'obelix',
    'openvpn',
    'opera',
    'pmtud',
    'ver',
  ];
  GCP_OPERATIONAL_DEPENDENCIES = ['coredns', 'kube-proxy', 'kube-multus-ds'];
  GCP_OPERATIONAL_AUXILIARIES = ['vector-agent', 'voucher', 'kube-state-metrics'];
  HASH = /^sha256:[a-f0-9]{64}$/;
  NAME2 = /^[a-z][a-z0-9-]{0,62}$/;
});

// plugins/gcloud/src/ce/operational-source-hashes.json
var operational_source_hashes_default;
var init_operational_source_hashes = __esm(() => {
  operational_source_hashes_default = {
    'gcp-operational-source': 'sha256:1405b6d0bcdf5d92c9aa4b9e14ca96660b9fdf5872f0d126dc6f5dc903739ad9',
    'gcp-operational-command': 'sha256:e73c188a7b416750834edf33b95ddba931c35cecdee1b885e8c2e88ff53c0846',
    'gcp-runtime-diagnostics': 'sha256:ec63c271c73991b8373d81397fe0077ee5569934afa0d288b17ddb1c49a7a2f8',
    'gcp-operational-diagnosis': 'sha256:30645976567fdae118487ad3d2ee67283a240717bcdbfef5c0e70e629a9ca0e1',
    'gcp-operational-site-status': 'sha256:b753c42c382440aaab47084ef4dab39b2466c5fc0a0a6431f3c2c932483de87d',
    'gcp-operational-observation': 'sha256:af188452e9691f4a937de9f4a0431dffc0a953c02328d318c03dbe9cc41f44ec',
    'gcp-operational-runtime': 'sha256:4dabd5a9ccbd264e2e578c0c64a0473d07ecc3821072eca74a43f3dd09a01825',
    'gcp-operational-binding': 'sha256:5241e6662bcad89e4ef3048b60005dbcfb333c692877b73348e3f3dcdf086a16',
    'gcp-operational-placement': 'sha256:6bdda37171ee119261cbe88a6959ebdd84bb21c5fd2aceb110de895016347e5f',
    evaluator: 'sha256:4f1d71527a8a2b9d91806744c4db47879827fc52ffdb803201a070403fe39b39',
  };
});

// plugins/gcloud/src/ce/release-fetch.ts
var fetchGcpRelease = async (input, init) => createSmsv2ReleaseFetch()(input, init);
var init_release_fetch = __esm(() => {
  init_release_publication();
});

// plugins/platform/src/ce/deployment-store.ts
import { createHash as createHash6, randomUUID as randomUUID3 } from 'node:crypto';
import { constants as constants2 } from 'node:fs';
import {
  chmod,
  lstat as lstat4,
  mkdir as mkdir3,
  open as open2,
  readFile as readFile2,
  realpath as realpath3,
  rename as rename2,
  rm as rm2,
  writeFile as writeFile2,
} from 'node:fs/promises';
import { dirname as dirname3, isAbsolute as isAbsolute3, join as join4 } from 'node:path';

async function immutableMetadata(path) {
  return lstat4(path, { bigint: true });
}
function key(owner) {
  return createHash6('sha256')
    .update(JSON.stringify([owner.provider, owner.account, owner.region, owner.deploymentId]))
    .digest('hex');
}
function sameOwner(a, b) {
  return ['deploymentId', 'engine', 'provider', 'account', 'region'].every((field) => a[field] === b[field]);
}
async function directory(path) {
  await mkdir3(path, { recursive: true, mode: 448 });
  const stat = await lstat4(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (await realpath3(path)) !== path
  )
    throw new Error('CE deployment storage ownership is invalid');
  await chmod(path, 448);
}
async function syncDirectory(path) {
  const handle = await open2(path, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

class CeDeploymentStore {
  directory;
  owner;
  constructor(directory, owner) {
    this.directory = directory;
    this.owner = owner;
  }
  static async open(root, owner) {
    if (
      !isAbsolute3(root) ||
      !['native', 'terraform'].includes(owner.engine) ||
      !['aws', 'azure', 'gcp'].includes(owner.provider) ||
      [owner.account, owner.region, owner.deploymentId].some((value) => !value || /[\r\n]/.test(value))
    )
      throw new Error('Invalid CE storage binding');
    await directory(root);
    const path = join4(root, key(owner));
    await directory(path);
    const store = new CeDeploymentStore(path, structuredClone(owner));
    try {
      await writeFile2(join4(path, 'owner.json'), JSON.stringify({ schemaVersion: 2, owner }), {
        flag: 'wx',
        mode: 384,
      });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const manifest = await open2(join4(path, 'owner.json'), 'r');
    try {
      await manifest.sync();
    } finally {
      await manifest.close();
    }
    await syncDirectory(path);
    await syncDirectory(root);
    await syncDirectory(dirname3(root));
    await store.verify();
    return store;
  }
  #path(name) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(name)) throw new Error('Invalid CE storage item');
    return join4(this.directory, name);
  }
  async #read(name) {
    const path = this.#path(name);
    const stat = await lstat4(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 63) !== 0
    )
      throw new Error('CE storage item ownership is invalid');
    return readFile2(path);
  }
  async verify() {
    let manifest;
    try {
      manifest = JSON.parse((await this.#read('owner.json')).toString());
    } catch {
      throw new Error('CE owner manifest is unavailable');
    }
    if (manifest.schemaVersion !== 2 || !sameOwner(manifest.owner, this.owner))
      throw new Error('CE deployment belongs to another execution engine or scope');
  }
  async write(name, value) {
    if (name === 'owner.json' || name.startsWith('immutable-'))
      throw new Error('CE deployment storage item is immutable');
    await this.verify();
    const temporary = this.#path(`tmp-${randomUUID3()}`);
    try {
      const handle = await open2(temporary, 'wx', 384);
      try {
        await handle.writeFile(JSON.stringify(value));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename2(temporary, this.#path(name));
      await syncDirectory(this.directory);
    } finally {
      await rm2(temporary, { force: true });
    }
  }
  async read(name) {
    await this.verify();
    return JSON.parse((await this.#read(name)).toString());
  }
  async writeImmutableBytes(name, input) {
    if (!name.startsWith('immutable-')) throw new Error('Reserved immutable CE record name required');
    const path = this.#path(name);
    const bytes = Buffer.from(input);
    if (bytes.byteLength > 256 * 1024 * 1024) throw new Error('Immutable CE record exceeds byte limit');
    await this.verify();
    const parent = await immutableMetadata(this.directory);
    const handle = await open2(
      path,
      constants2.O_WRONLY | constants2.O_CREAT | constants2.O_EXCL | constants2.O_NOFOLLOW,
      256,
    );
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await syncDirectory(this.directory);
    const file = await immutableMetadata(path);
    const currentParent = await immutableMetadata(this.directory);
    if (
      file.uid !== BigInt(process.getuid?.() ?? -1) ||
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.nlink !== 1n ||
      (file.mode & 0o777n) !== 0o400n ||
      !parent.isDirectory() ||
      currentParent.isSymbolicLink() ||
      ['dev', 'ino', 'uid', 'mode'].some((key) => String(parent[key]) !== String(currentParent[key])) ||
      (await realpath3(path)) !== path ||
      immutableHash(await readFile2(path)) !== immutableHash(bytes)
    )
      throw new Error('Original immutable CE publication identity changed');
    return Object.freeze({
      schemaVersion: 1,
      kind: 'ce-immutable-file',
      name,
      binding: Object.freeze({
        path,
        sha256: immutableHash(bytes),
        expectedIdentity: Object.freeze(immutableIdentity(file)),
        expectedParentIdentity: Object.freeze({
          dev: String(parent.dev),
          ino: String(parent.ino),
          uid: String(parent.uid),
          mode: String(parent.mode),
        }),
      }),
    });
  }
  async readImmutableBytes(input) {
    const record = structuredClone(input);
    await this.verify();
    const binding = record.binding;
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'ce-immutable-file' ||
      !record.name.startsWith('immutable-') ||
      binding.path !== this.#path(record.name) ||
      !/^[a-f0-9]{64}$/.test(binding.sha256) ||
      !binding.expectedIdentity ||
      !binding.expectedParentIdentity
    )
      throw new Error('Original immutable CE record binding required');
    const inspect = async () => {
      const file = await immutableMetadata(binding.path),
        parent = await immutableMetadata(this.directory);
      if (
        !file.isFile() ||
        file.isSymbolicLink() ||
        file.nlink !== 1n ||
        file.uid !== BigInt(process.getuid?.() ?? -1) ||
        (file.mode & 0o777n) !== 0o400n ||
        !parent.isDirectory() ||
        parent.isSymbolicLink() ||
        immutableIdentityKeys.some((key) => String(file[key]) !== binding.expectedIdentity[key]) ||
        ['dev', 'ino', 'uid', 'mode'].some((key) => String(parent[key]) !== binding.expectedParentIdentity[key]) ||
        (await realpath3(binding.path)) !== binding.path
      )
        throw new Error('Original immutable CE record identity changed');
      return file;
    };
    await inspect();
    const handle = await open2(binding.path, constants2.O_RDONLY | constants2.O_NOFOLLOW);
    try {
      const opened = await handle.stat({ bigint: true });
      if (immutableIdentityKeys.some((key) => String(opened[key]) !== binding.expectedIdentity[key]))
        throw new Error('Original immutable CE open identity changed');
      const bytes = await handle.readFile();
      if (immutableHash(bytes) !== binding.sha256) throw new Error('Original immutable CE bytes changed');
      await inspect();
      return bytes;
    } finally {
      await handle.close();
    }
  }
  async remove(name) {
    if (name === 'owner.json' || name.startsWith('immutable-'))
      throw new Error('CE deployment storage item is immutable');
    await this.verify();
    await rm2(this.#path(name), { force: true });
  }
}
var immutableIdentityKeys,
  immutableHash = (bytes) => createHash6('sha256').update(bytes).digest('hex'),
  immutableIdentity = (metadata) =>
    Object.fromEntries(immutableIdentityKeys.map((key) => [key, String(metadata[key])]));
var init_deployment_store = __esm(() => {
  immutableIdentityKeys = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
});

// plugins/terraform/src/linux-clock.ts
import { dlopen, FFIType, ptr } from 'bun:ffi';

function linuxMonotonicMs() {
  if (process.platform !== 'linux') throw new Error('Original Linux monotonic clock is unavailable');
  if (!sample) {
    const libc = dlopen('libc.so.6', {
      clock_gettime: { args: [FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
    });
    const value = new BigInt64Array(2);
    sample = () => {
      if (libc.symbols.clock_gettime(1, ptr(value)) !== 0 || value[0] < 0n || value[1] < 0n || value[1] >= 1000000000n)
        throw new Error('Original Linux monotonic clock capture failed');
      const result = value[0] * 1000n + value[1] / 1000000n;
      if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Original monotonic clock exceeds safe bound');
      return Number(result);
    };
  }
  return sample();
}
var sample;
var init_linux_clock = () => {};

// plugins/terraform/src/failure.ts
function terraformFailureCategories(text) {
  const plain = Bun.stripANSI(text);
  return patterns.filter(([, pattern]) => pattern.test(plain)).map(([category]) => category);
}
var patterns, TerraformCommandError;
var init_failure = __esm(() => {
  patterns = [
    ['capacity', /\bInsufficientInstanceCapacity\b/],
    ['quota', /\bVpcLimitExceeded\b/],
    ['authorization', /\b(?:AccessDenied|AccessDeniedException|UnauthorizedOperation|AuthorizationFailed)\b/],
    ['expired', /\b(?:ExpiredToken|ExpiredTokenException|AuthenticationTokenExpired)\b/],
    ['throttled', /\b(?:Throttling|ThrottlingException|RequestLimitExceeded|TooManyRequests)\b/],
    [
      'configuration',
      /(?:Error: (?:Missing block label|Unsupported argument|Invalid expression|Invalid reference)|"summary"\s*:\s*"(?:Missing block label|Unsupported argument|Invalid expression|Invalid reference)")/,
    ],
    ['state-lock', /Error (?:acquiring|releasing) the state lock/],
  ];
  TerraformCommandError = class TerraformCommandError extends Error {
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
  };
});

// plugins/terraform/src/installed-capture-context.ts
import { isAbsolute as isAbsolute4, resolve as resolve2 } from 'node:path';

function canonical(path) {
  return typeof path === 'string' && isAbsolute4(path) && resolve2(path) === path && !controls(path);
}
function freezeAdmittedCaptureInputs(input) {
  if (!input || typeof input !== 'object' || !Object.keys(input).length)
    throw new Error('Original admitted capture inputs required');
  const paths = new Set();
  const output = {};
  for (const name of Object.keys(input).sort()) {
    const binding = input[name];
    if (
      !binding ||
      !canonical(binding.path) ||
      !/^[a-f0-9]{64}$/.test(binding.sha256) ||
      paths.has(binding.path) ||
      !binding.expectedIdentity ||
      !binding.expectedParentIdentity ||
      fileKeys.some(
        (key) =>
          typeof binding.expectedIdentity?.[key] !== 'string' ||
          !/^(?:0|[1-9][0-9]*)$/.test(binding.expectedIdentity[key]),
      ) ||
      parentKeys2.some(
        (key) =>
          typeof binding.expectedParentIdentity?.[key] !== 'string' ||
          !/^(?:0|[1-9][0-9]*)$/.test(binding.expectedParentIdentity[key]),
      )
    )
      throw new Error('Exact admitted capture file and parent identities required');
    paths.add(binding.path);
    output[name] = Object.freeze({
      path: binding.path,
      sha256: binding.sha256,
      expectedIdentity: Object.freeze({ ...binding.expectedIdentity }),
      expectedParentIdentity: Object.freeze({ ...binding.expectedParentIdentity }),
    });
  }
  return Object.freeze(output);
}
var fileKeys,
  parentKeys2,
  controls = (value) =>
    Array.from(value).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
var init_installed_capture_context = __esm(() => {
  init_runner();
  fileKeys = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
  parentKeys2 = ['dev', 'ino', 'uid', 'mode'];
});

// plugins/terraform/src/reviewed-data-sources.ts
function object3(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Reviewed Terraform data object required');
  return value;
}
function canonical2(value) {
  if (Array.isArray(value)) return `[${value.map(canonical2).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical2(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function nonsensitive(value) {
  if (value === false) return true;
  return value !== null && typeof value === 'object' && Object.values(value).every(nonsensitive);
}
function moduleResources(values) {
  const module = object3(object3(values).root_module ?? {});
  if (module.child_modules !== undefined && (!Array.isArray(module.child_modules) || module.child_modules.length))
    throw new Error('Nested Terraform data requires a verified mapping');
  const rows = module.resources ?? [];
  if (!Array.isArray(rows)) throw new Error('Reviewed Terraform data inventory required');
  return rows.map(object3);
}
function hasReviewedDataSources(identity, state, selectedAddresses = []) {
  const selected = new Set(selectedAddresses);
  const raw = object3(identity).resources;
  const rows = [
    ...(Array.isArray(raw) ? raw.map(object3).map((row) => ({ ...row, address: `data.${row.type}.${row.name}` })) : []),
    ...moduleResources(object3(state).values ?? {}),
  ].filter((row) => row.mode === 'data' && !selected.has(String(row.address)));
  if (rows.some((row) => row.type !== 'google_compute_image'))
    throw new Error('Foreign state data requires a verified read-only mapping');
  return rows.length > 0;
}
function priorReviewedImage(config, saved, declarations, selected, address) {
  if (
    !Array.isArray(saved.resource_changes) ||
    saved.resource_changes.map(object3).some((row) => row.address === address)
  )
    throw new Error('Exact absent data change required for prior-only lookup');
  const configuration = object3(saved.configuration),
    root = object3(configuration.root_module);
  if (root.module_calls !== undefined) throw new Error('Nested saved data configuration requires a verified mapping');
  const declared = moduleResources({ root_module: root }).filter(
    (row) => row.mode === 'data' && !selected.has(String(row.address)),
  );
  if (
    declared.length !== declarations.size ||
    declared.some((row) => !declarations.has(String(row.address))) ||
    new Set(declared.map((row) => row.address)).size !== declared.length
  )
    throw new Error('Saved data configuration inventory differs');
  const matches = declared.filter((row) => row.address === address);
  if (matches.length !== 1) throw new Error('Saved data declaration is missing or ambiguous');
  const row = matches[0],
    declaration = declarations.get(address);
  if (
    !declaration ||
    canonical2(Object.keys(row).sort()) !==
      canonical2(['address', 'expressions', 'mode', 'name', 'provider_config_key', 'schema_version', 'type']) ||
    row.type !== 'google_compute_image' ||
    row.name !== address.split('.')[2] ||
    row.schema_version !== 0 ||
    row.provider_config_key !== 'google'
  )
    throw new Error('Exact static saved image declaration required');
  const expressions = object3(row.expressions);
  if (
    canonical2(Object.keys(expressions).sort()) !== canonical2(['name', 'project']) ||
    ['name', 'project'].some(
      (key) => canonical2(object3(expressions[key])) !== canonical2({ constant_value: declaration[key] }),
    )
  )
    throw new Error('Saved image expression differs or is unresolved');
  const required = object3(object3(object3(config.terraform).required_providers).google);
  const provider = object3(object3(configuration.provider_config).google);
  if (
    required.source !== 'hashicorp/google' ||
    typeof required.version !== 'string' ||
    !/^=\s*\d+\.\d+\.\d+$/.test(required.version) ||
    provider.name !== 'google' ||
    provider.full_name !== 'registry.terraform.io/hashicorp/google' ||
    provider.alias !== undefined ||
    provider.module_address !== undefined ||
    provider.version_constraint !== required.version.replace(/^=\s*/, '')
  )
    throw new Error('Saved image provider differs from the original exact pin');
  const prior = moduleResources(object3(saved.prior_state).values).filter(
    (row) => row.mode === 'data' && !selected.has(String(row.address)),
  );
  if (prior.length !== declarations.size || prior.some((row) => !declarations.has(String(row.address))))
    throw new Error('Original prior-only data inventory differs');
  const sources = prior.filter((row) => row.address === address);
  if (sources.length !== 1) throw new Error('Original prior-only image is missing or ambiguous');
  return sources[0];
}
function projectReviewedDataSources(
  configuration,
  plan,
  identity,
  state,
  terraformVersion,
  operation,
  selectedAddresses = [],
) {
  const config = object3(configuration),
    saved = object3(plan),
    raw = object3(identity),
    rendered = object3(state);
  if (
    saved.terraform_version !== terraformVersion ||
    typeof saved.format_version !== 'string' ||
    !/^1\.\d+$/.test(saved.format_version) ||
    rendered.terraform_version !== terraformVersion ||
    rendered.format_version !== '1.0' ||
    (raw.terraform_version !== undefined && raw.terraform_version !== terraformVersion)
  )
    throw new Error('Reviewed Terraform data format or version changed');
  const selected = new Set(selectedAddresses);
  const declarations = new Map();
  for (const [type, names] of Object.entries(object3(config.data ?? {}))) {
    for (const [name, value] of Object.entries(object3(names))) {
      if (selected.has(`data.${type}.${name}`)) continue;
      if (type !== 'google_compute_image')
        throw new Error('Foreign Terraform data type lacks a verified read-only mapping');
      const declaration = object3(value);
      if (
        !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) ||
        canonical2(Object.keys(declaration).sort()) !== canonical2(['name', 'project']) ||
        typeof declaration.project !== 'string' ||
        !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(declaration.project) ||
        typeof declaration.name !== 'string' ||
        !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(declaration.name)
      )
        throw new Error('Exact static Google image declaration required');
      declarations.set(`data.${type}.${name}`, declaration);
    }
  }
  const planned = moduleResources(
    operation === 'destroy' ? object3(saved.prior_state).values : saved.planned_values,
  ).filter((row) => row.mode === 'data' && !selected.has(String(row.address)));
  const observed = moduleResources(rendered.values).filter(
    (row) => row.mode === 'data' && !selected.has(String(row.address)),
  );
  if (!Array.isArray(raw.resources)) throw new Error('Raw Terraform data inventory unavailable');
  const rawData = raw.resources
    .map(object3)
    .filter((row) => row.mode === 'data' && !selected.has(`data.${row.type}.${row.name}`));
  if (
    !declarations.size ||
    planned.length > declarations.size ||
    planned.some((row) => !declarations.has(String(row.address))) ||
    observed.length !== declarations.size ||
    rawData.length !== declarations.size
  )
    throw new Error('Reviewed Terraform data inventories differ');
  for (const [address, declaration] of declarations) {
    const matches = (rows) => rows.filter((row) => row.address === address);
    const planRows = matches(planned),
      stateRows = matches(observed);
    if (!planRows.length && operation !== 'destroy')
      planRows.push(priorReviewedImage(config, saved, declarations, selected, address));
    const rawRows = rawData.filter((row) => `data.${row.type}.${row.name}` === address);
    if (planRows.length !== 1 || stateRows.length !== 1 || rawRows.length !== 1)
      throw new Error('Reviewed Terraform data identity is missing or ambiguous');
    const source = rawRows[0];
    if (
      source.module !== undefined ||
      source.provider !== 'provider["registry.terraform.io/hashicorp/google"]' ||
      !Array.isArray(source.instances) ||
      source.instances.length !== 1
    )
      throw new Error('Reviewed Terraform data provider or instance differs');
    const instance = object3(source.instances[0]);
    if (
      instance.schema_version !== 0 ||
      instance.index_key !== undefined ||
      instance.deposed !== undefined ||
      (instance.sensitive_attributes !== undefined &&
        (!Array.isArray(instance.sensitive_attributes) || instance.sensitive_attributes.length))
    )
      throw new Error('Reviewed raw Terraform data is ambiguous or sensitive');
    const attributes = object3(instance.attributes);
    for (const row of [planRows[0], stateRows[0]]) {
      const values = object3(row.values);
      if (
        row.type !== 'google_compute_image' ||
        row.name !== source.name ||
        row.schema_version !== 0 ||
        row.provider_name !== 'registry.terraform.io/hashicorp/google' ||
        !nonsensitive(row.sensitive_values) ||
        values.project !== declaration.project ||
        values.name !== declaration.name ||
        typeof values.image_id !== 'string' ||
        !/^[1-9][0-9]*$/.test(values.image_id) ||
        values.id !== `projects/${declaration.project}/global/images/${declaration.name}` ||
        canonical2(values) !== canonical2(attributes)
      )
        throw new Error('Reviewed Terraform image identity, sensitivity or values changed');
    }
  }
  const values = object3(rendered.values),
    module = object3(values.root_module);
  return {
    ...rendered,
    values: {
      ...values,
      root_module: {
        ...module,
        resources: moduleResources(values).filter((row) => row.mode !== 'data' || selected.has(String(row.address))),
      },
    },
  };
}

// plugins/terraform/src/installed-reader-input-retention.ts
import { join as join5 } from 'node:path';

function freeze2(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze2);
    Object.freeze(value);
  }
  return value;
}
function installedCreateReaderRecordName(receipt) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    !receipt.changes.length ||
    receipt.changes.some((row) => row.actions.join(',') !== 'create') ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256)
  )
    throw new Error('Original consumed create receipt required for reader identity');
  return `immutable-installed-create-readers-${receipt.planSha256}.json`;
}
function installedCreateReaderReferenceName(receipt) {
  installedCreateReaderRecordName(receipt);
  return `immutable-installed-create-reader-reference-${receipt.planSha256}.json`;
}
async function recoverInstalledCreateReaderReference(input) {
  const owner = structuredClone(input.owner),
    receipt = structuredClone(input.receipt),
    store = input.store;
  const name = installedCreateReaderRecordName(receipt),
    directory = join5(store.directory, owner.deploymentId);
  await store.verify();
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    fingerprint(store.owner) !== fingerprint(owner) ||
    input.executionDirectory !== directory ||
    receipt.deploymentId !== owner.deploymentId
  )
    throw new Error('Original consumed create reader scope differs');
  const issued = await owned(join5(store.directory, installedCreateReaderReferenceName(receipt)), 65536);
  if ((Number(issued.binding.expectedIdentity.mode) & 511) !== 256)
    throw new Error('Original immutable create reader issuance required');
  const publication = decodeEvidenceObject(issued.bytes);
  if (
    publication.schemaVersion !== 1 ||
    publication.kind !== 'original-installed-create-reader-reference' ||
    fingerprint(publication.owner) !== fingerprint(owner) ||
    fingerprint(publication.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original create reader issuance scope differs');
  const reference = publication.reference;
  if (reference?.name !== name) throw new Error('Original issued create reader name differs');
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-reader-inputs' ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    record.executionDirectory !== directory ||
    fingerprint(record.createReceipt) !== fingerprint(receipt) ||
    record.executionAccepted !== false ||
    record.guestAcceptanceComplete !== false ||
    !record.readerInputs
  )
    throw new Error('Original consumed create reader record differs');
  const monitor = await monitorOriginalInputs({
    issuance: issued.binding,
    reference: reference.binding,
    ...Object.fromEntries(Object.entries(record.readerInputs).map(([key, binding]) => [`reader:${key}`, binding])),
  });
  try {
    await monitor.assertOriginal();
    await store.readImmutableBytes(reference);
    await store.verify();
    if (fingerprint(store.owner) !== fingerprint(owner))
      throw new Error('Original reader owner changed during recovery');
    await monitor.assertOriginal();
    return freeze2(reference);
  } finally {
    monitor.close();
  }
}
var init_installed_reader_input_retention = __esm(() => {
  init_discovery();
  init_evidence_json();
  init_installed_capture_context();
  init_installed_runtime();
  init_original_input_monitor();
});

// plugins/gcloud/src/ce/terraform-public-artifacts.ts
function resolveGcpTerraformArtifacts(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Original packaged GCP artifacts required');
  const value = input;
  for (const profile of packagedProfiles) {
    if (
      value.configurationVersion === profile.configurationVersion &&
      value.versions?.terraform === profile.versions.terraform &&
      value.versions.google === profile.versions.google &&
      value.versions.xcsh === profile.versions.xcsh &&
      value.providerLock === profile.providerLock &&
      value.expectedLockSha256 === profile.expectedLockSha256
    )
      return profile;
  }
  throw new Error('Original packaged GCP artifact version or lock differs');
}
var GCP_PUBLIC_TERRAFORM_ARTIFACTS, GCP_OBSERVER_TERRAFORM_ARTIFACTS, packagedProfiles;
var init_terraform_public_artifacts = __esm(() => {
  GCP_PUBLIC_TERRAFORM_ARTIFACTS = {
    configurationVersion: 2,
    versions: { terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.13' },
    providerLock: `# This file is maintained automatically by "terraform init".
# Manual edits may be lost in future updates.

provider "registry.terraform.io/f5-sales-demo/xcsh" {
  version     = "15.17.13"
  constraints = "15.17.13"
  hashes = [
    "h1:UaGdu54xbVgOmyDeLQOsdy1mM15v+eqngs5iWB+OgFk=",
    "zh:45f7fbbbcfe9c79421c2666cae9ca6cbe58d58154864e60ffd08b65a15378ff3",
    "zh:64fe170403e434614f7b45def1ebcc6aebc69bdb930bb53711fbaacbeec19e64",
    "zh:6d927d9dd4c29d70564ce7315611ee501de0b12c5fd509e11a1cfab2fa544fc4",
    "zh:9360de7c4b03594e65feaa9e1ebfad5579eead97e6f91f2c521ffa04909a1268",
    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",
    "zh:9fa74482fe1693daf0019a865c7fe16fc1f4cc4ea5f33f5fe05961d90c14747f",
    "zh:bc183c62749b67c51c58590112fcd34c7efae5fd226858818faefeba4305c5a0",
    "zh:d4eedccdbd8d667d01e030d1524ac9170b5d2eebc85ca7d8714a542a658f4a86",
    "zh:e23035e5d416227061cbf9dd03a48e25f1e7685e1941b8603c03af5687c55fb5",
    "zh:fa8f043c208dc5fbc3e7f83e914caa3c76a96d808b3482b981565aca4d7d5a41",
    "zh:fd71268d89b86e4854ab62f6638452f625013cf333292d9f31b0539a278d49a9",
  ]
}

provider "registry.terraform.io/hashicorp/google" {
  version     = "8.12.0"
  constraints = "8.12.0"
  hashes = [
    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",
    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",
    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",
    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",
    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",
    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",
    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",
    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",
    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",
    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",
    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",
    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",
    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",
  ]
}
`,
    expectedLockSha256: 'sha256:46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
  };
  GCP_OBSERVER_TERRAFORM_ARTIFACTS = {
    ...GCP_PUBLIC_TERRAFORM_ARTIFACTS,
    configurationVersion: 3,
  };
  packagedProfiles = [GCP_PUBLIC_TERRAFORM_ARTIFACTS, GCP_OBSERVER_TERRAFORM_ARTIFACTS];
  for (const profile of packagedProfiles) {
    Object.freeze(profile.versions);
    Object.freeze(profile);
  }
  Object.freeze(packagedProfiles);
});

// plugins/gcloud/src/ce/observer-plan.ts
function translateGcpTerraformObserverSiteCompute(intent, versions, observer, requestReason) {
  assertGcpSiteAccessProfile(intent);
  assertGcpTerraformObserverScope(observer, intent);
  validateIntent(intent);
  if (intent.schemaVersion === 2 && fingerprint(observer) !== fingerprint(intent.observer))
    throw new Error('Original observer scope differs from its versioned intent');
  if (fingerprint(versions) !== fingerprint(GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions))
    throw new Error('Current exact observer Terraform/provider tuple required');
  const ceIntent = structuredClone(intent);
  ceIntent.schemaVersion = 1;
  delete ceIntent.observer;
  if (requestReason) assertGcpTerraformRequestReason(requestReason, intent, versions.google);
  const ceReason = requestReason
    ? Object.freeze({ ...requestReason, intentFingerprint: fingerprint(ceIntent) })
    : undefined;
  const base = translateGcpPublicTerraformSiteCompute(ceIntent, versions, ceReason);
  const site = intent.sites[0];
  const sli = site.nodes[0].interfaces[1];
  if (site.nodes.some((node) => fingerprint(node.interfaces[1]) !== fingerprint(sli)))
    throw new Error('Original HA observer requires one shared SLI network and subnet');
  const name = `${intent.deploymentName}-observer`;
  const firewallName = `${name}-ssh`;
  if (firewallName.length > 63 || site.nodes.some((node) => node.name === name))
    throw new Error('Derived observer identities collide or exceed GCP name limits');
  const key = name.replaceAll('-', '_');
  const firewallKey = firewallName.replaceAll('-', '_');
  const resources = {};
  for (const [type, entries] of Object.entries(base.configuration.resource)) {
    resources[type] = {};
    for (const [id, value] of Object.entries(entries)) {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('Original CE resource object required');
      resources[type][id] = Object.fromEntries(Object.entries(value));
    }
  }
  const ce = Object.entries(resources)
    .flatMap(([type, entries]) => Object.keys(entries).map((id) => `${type}.${id}`))
    .sort();
  const addresses = [
    `google_compute_disk.${key}`,
    `google_compute_firewall.${firewallKey}`,
    `google_compute_instance.${key}`,
  ];
  if (ce.length !== 18 || addresses.some((address) => ce.includes(address)))
    throw new Error('Exact original 18-resource CE inventory required before adding observer');
  const labels = { 'xcsh-deployment': intent.deploymentName, 'xcsh-engine': 'terraform', 'xcsh-role': 'observer' };
  const resource = {
    ...resources,
    google_compute_disk: {
      ...resources.google_compute_disk,
      [key]: {
        name,
        project: intent.project,
        zone: site.nodes[0].zone,
        size: 20,
        type: 'pd-balanced',
        labels,
        image: `\${data.google_compute_image.${key}.self_link}`,
        lifecycle: {
          precondition: [
            {
              condition: `\${data.google_compute_image.${key}.image_id == "${GCP_TERRAFORM_OBSERVER_IMAGE.id}" && data.google_compute_image.${key}.status == "READY"}`,
              error_message: 'Original pinned Ubuntu observer image identity required',
            },
          ],
        },
      },
    },
    google_compute_firewall: {
      ...resources.google_compute_firewall,
      [firewallKey]: {
        name: firewallName,
        project: intent.project,
        network: `\${google_compute_network.${sli.network.replaceAll('-', '_')}.self_link}`,
        direction: 'INGRESS',
        source_ranges: [observer.sshSourceCidr],
        target_tags: [name],
        allow: [{ protocol: 'tcp', ports: ['22'] }],
      },
    },
    google_compute_instance: {
      ...resources.google_compute_instance,
      [key]: {
        name,
        project: intent.project,
        zone: site.nodes[0].zone,
        machine_type: 'e2-micro',
        can_ip_forward: false,
        deletion_protection: false,
        boot_disk: [{ auto_delete: false, source: `\${google_compute_disk.${key}.self_link}` }],
        network_interface: [
          {
            network: `\${google_compute_network.${sli.network.replaceAll('-', '_')}.self_link}`,
            subnetwork: `\${google_compute_subnetwork.${sli.subnet.replaceAll('-', '_')}.self_link}`,
            access_config: [{}],
          },
        ],
        metadata: {
          'ssh-keys': `ubuntu:${observer.publicKey}`,
          'block-project-ssh-keys': 'TRUE',
          'enable-oslogin': 'FALSE',
        },
        labels,
        tags: [name],
        depends_on: [`google_compute_firewall.${firewallKey}`],
      },
    },
  };
  return {
    ...base,
    schemaVersion: 3,
    inventory: { ce, observer: addresses, all: [...ce, ...addresses].sort() },
    observerScopeFingerprint: fingerprint({ observer, image: GCP_TERRAFORM_OBSERVER_IMAGE }),
    configuration: {
      ...base.configuration,
      data: {
        google_compute_image: {
          [key]: {
            project: GCP_TERRAFORM_OBSERVER_IMAGE.project,
            name: GCP_TERRAFORM_OBSERVER_IMAGE.name,
          },
        },
      },
      resource,
    },
  };
}
var init_observer_plan = __esm(() => {
  init_compute_plan();
  init_discovery();
  init_observer_scope();
  init_request_reason();
  init_site_access();
  init_terraform_public_artifacts();
  init_validation();
  init_observer_scope();
});
// plugins/terraform/src/gcp-insert-audit-query.ts
var init_gcp_insert_audit_query = () => {};
// plugins/terraform/src/gcp-observer-image-pin.ts
var _GCP_OBSERVER_IMAGE_PIN;
var init_gcp_observer_image_pin = __esm(() => {
  _GCP_OBSERVER_IMAGE_PIN = Object.freeze({
    project: 'ubuntu-os-cloud',
    name: 'ubuntu-2404-noble-amd64-v20261130',
    id: '5875593733027677216',
    architecture: 'X86_64',
    status: 'READY',
    selfLink:
      'https://www.googleapis.com/compute/v1/projects/ubuntu-os-cloud/global/images/ubuntu-2404-noble-amd64-v20261130',
  });
});

// plugins/terraform/src/google-adc-authentication.ts
var _computeMaximum;
var init_google_adc_authentication = __esm(() => {
  init_evidence_json();
  init_gcp_insert_audit_query();
  init_gcp_observer_image_pin();
  _computeMaximum = 4 * 1024 * 1024;
});

// plugins/terraform/src/original-output-stream.ts
import { createHash as createHash7 } from 'node:crypto';
import { constants as constants3 } from 'node:fs';
import { lstat as lstat5, open as open3, readFile as readFile3, realpath as realpath4, stat } from 'node:fs/promises';
import { dirname as dirname4, isAbsolute as isAbsolute6, join as join6, resolve as resolve4 } from 'node:path';

function originalLinuxLeaderIsExiting(state, flags) {
  if (!/^[0-9]{1,20}$/.test(flags) || BigInt(flags) > 0xffffffffffffffffn)
    throw new Error('Original Linux producer flags are malformed');
  if (['Z', 'X', 'x'].includes(state)) return true;
  if (!['R', 'S', 'D', 'I', 'W', 'P'].includes(state)) return false;
  return (BigInt(flags) & 4n) !== 0n;
}
function readOriginalExecutionCompletion(output, completion) {
  const origin = completionOrigins.get(completion);
  if (!origin || origin.output !== output) throw new Error('An original executor-issued completion is required');
  origin.assertValid();
  return Object.freeze({ identity: origin.identity, directory: origin.directory, completion });
}
async function bindOriginalExecutionOutput(input) {
  const directory = input.directory;
  if (!isAbsolute6(directory) || resolve4(directory) !== directory || (await realpath4(directory)) !== directory)
    throw new Error('Original executor workspace directory required');
  const workspace = await lstat5(directory, { bigint: true });
  if (!workspace.isDirectory() || workspace.isSymbolicLink() || workspace.uid !== BigInt(process.getuid?.() ?? -1))
    throw new Error('Original owned executor workspace required');
  const identity = Object.freeze({ ...input.identity });
  const maximum = Math.min(input.maximum, maximumRetention);
  const streams = {};
  let refused = false;
  let closed = false;
  let consumptionPending = false;
  let operationTail = Promise.resolve();
  let phase = 'admission';
  let failureRecord;
  let closingLeader;
  const close = async () => {
    closed = true;
    await Promise.all(Object.values(streams).map((s) => s.reader.close()));
  };
  const retainFailure = (error) => {
    if (!failureRecord)
      failureRecord = (async () => {
        const stream = streams.stdout;
        if (!stream) throw new Error('Original private failure directory unavailable');
        const parent = await lstat5(dirname4(stream.path), { bigint: true });
        if (
          !parent.isDirectory() ||
          parent.isSymbolicLink() ||
          parentKeys3.some((key) => parent[key] !== stream.parent[key])
        )
          throw new Error('Original private failure directory changed');
        const message = error instanceof Error ? error.message : 'Unknown original capture failure';
        const cause = error instanceof Error ? error.cause : undefined;
        const payload = JSON.stringify({
          schemaVersion: 2,
          kind: 'original-output-capture-failure',
          identity,
          phase,
          errorName: error instanceof Error ? error.name.slice(0, 64) : 'unknown',
          code: error instanceof Error && typeof error.code === 'string' ? error.code?.slice(0, 64) : null,
          message: message.slice(0, 4096),
          messageTruncated: message.length > 4096,
          messageSha256: digest(Buffer.from(message)),
          cause:
            cause instanceof Error
              ? {
                  errorName: cause.name.slice(0, 64),
                  code: typeof cause.code === 'string' ? cause.code?.slice(0, 64) : null,
                  message: cause.message.slice(0, 4096),
                  messageTruncated: cause.message.length > 4096,
                  messageSha256: digest(Buffer.from(cause.message)),
                }
              : null,
          offsets: { stdout: streams.stdout?.offset ?? 0, stderr: streams.stderr?.offset ?? 0 },
          ...(closingLeader ? { closingLeader } : {}),
          applyRpcQualified: false,
          originalInsertQualified: false,
        });
        const file = await open3(
          join6(dirname4(stream.path), 'output-capture-failure.private.json'),
          constants3.O_WRONLY | constants3.O_CREAT | constants3.O_EXCL | constants3.O_NOFOLLOW,
          256,
        );
        try {
          await file.writeFile(payload);
          await file.sync();
        } finally {
          await file.close();
        }
      })();
    return failureRecord;
  };
  const assertOpen = () => {
    if (closed) throw new OutputRefusal('Original output capture closed');
    if (refused) throw new OutputRefusal('Original output capture refused');
  };
  const groupClosed = async () => {
    try {
      return await input.originalGroupClosed();
    } catch (error) {
      refused = true;
      throw new OutputRefusal('Original output group closure unavailable', { cause: error });
    }
  };
  const waitForOriginalClosingGroup = async () => {
    if (await groupClosed()) return true;
    phase = 'original-closing';
    if ((await readFile3('/proc/sys/kernel/random/boot_id', 'utf8')).trim() !== identity.boot)
      throw new OutputRefusal('Original output producer boot changed');
    try {
      const raw = await readFile3(`/proc/${identity.pid}/stat`, 'utf8');
      const fields = raw
        .slice(raw.lastIndexOf(') ') + 2)
        .trim()
        .split(/\s+/);
      if (
        fields[19] !== identity.start ||
        Number(fields[1]) !== process.pid ||
        Number(fields[2]) !== identity.group ||
        Number(fields[3]) !== identity.group
      )
        throw new OutputRefusal('Original output closing producer identity changed');
      const exiting = originalLinuxLeaderIsExiting(fields[0], fields[6]);
      closingLeader = Object.freeze({ state: fields[0], flags: fields[6], exiting });
      if (!exiting) return false;
    } catch (error) {
      if (!(error instanceof Error) || !['ENOENT', 'ESRCH'].includes(error.code ?? '')) throw error;
    }
    const deadline = linuxMonotonicMs() + 1000;
    while (linuxMonotonicMs() < deadline) {
      await input.assertInputs();
      if (await groupClosed()) return true;
      await Bun.sleep(25);
    }
    return false;
  };
  const guard = async (stream, afterOriginalExit = false) => {
    assertOpen();
    phase = 'input-lifetime';
    await input.assertInputs();
    const currentWorkspace = await lstat5(directory, { bigint: true });
    if (
      !currentWorkspace.isDirectory() ||
      currentWorkspace.isSymbolicLink() ||
      parentKeys3.some((key) => currentWorkspace[key] !== workspace[key]) ||
      (await realpath4(directory)) !== directory
    )
      throw new OutputRefusal('Original executor workspace directory changed');
    phase = 'file-metadata';
    const [current, writer, opened, parent] = await Promise.all([
      lstat5(stream.path, { bigint: true }),
      stream.writer.stat({ bigint: true }),
      stream.reader.stat({ bigint: true }),
      lstat5(dirname4(stream.path), { bigint: true }),
    ]);
    if (
      !current.isFile() ||
      !parent.isDirectory() ||
      parent.isSymbolicLink() ||
      stableKeys.some((key) => [current, writer, opened].some((value) => value[key] !== stream.original[key])) ||
      parentKeys3.some((key) => parent[key] !== stream.parent[key]) ||
      (await realpath4(stream.path)) !== stream.path
    )
      throw new OutputRefusal('Original output file or parent identity changed');
    if (current.size < BigInt(stream.offset)) throw new OutputRefusal('Original output retained prefix truncated');
    if (current.size > BigInt(maximum)) throw new OutputRefusal('Original output capture limit exceeded');
    phase = 'original-group';
    if (!(await groupClosed())) {
      if (afterOriginalExit) throw new OutputRefusal('Original output producer closure changed');
      try {
        phase = 'producer-metadata';
        const raw = await readFile3(`/proc/${identity.pid}/stat`, 'utf8');
        const fields = raw
          .slice(raw.lastIndexOf(') ') + 2)
          .trim()
          .split(/\s+/);
        const [boot, producer] = await Promise.all([
          readFile3('/proc/sys/kernel/random/boot_id', 'utf8'),
          stat(`/proc/${identity.pid}/fd/${stream.descriptor}`, { bigint: true }),
        ]);
        if (
          boot.trim() !== identity.boot ||
          fields[19] !== identity.start ||
          Number(fields[1]) !== process.pid ||
          Number(fields[2]) !== identity.group ||
          Number(fields[3]) !== identity.group ||
          stableKeys.some((key) => producer[key] !== stream.original[key])
        )
          throw new OutputRefusal('Original output producer or descriptor identity changed');
      } catch (error) {
        const missing = error instanceof Error && ['ENOENT', 'ESRCH', 'EACCES'].includes(error.code ?? '');
        if (!missing || !(await waitForOriginalClosingGroup())) throw error;
        return guard(stream, true);
      }
    }
    return current;
  };
  const readAt = async (stream, offset, length) => {
    phase = 'retained-read';
    const bytes = Buffer.allocUnsafe(length);
    let read = 0;
    while (read < length) {
      const result = await stream.reader.read(bytes, read, length - read, offset + read);
      if (!result.bytesRead) throw new OutputRefusal('Original output retained bytes truncated');
      read += result.bytesRead;
    }
    return bytes;
  };
  const verifyPrefix = async (stream) => {
    phase = 'retained-prefix';
    const prefix = createHash7('sha256');
    for (let offset = 0; offset < stream.offset; offset += maximumChunk)
      prefix.update(await readAt(stream, offset, Math.min(maximumChunk, stream.offset - offset)));
    if (prefix.digest('hex') !== stream.hash.copy().digest('hex')) {
      phase = 'retained-prefix';
      throw new OutputRefusal('Original output retained prefix changed');
    }
  };
  const exclusive = async (action, inspection = false) => {
    assertOpen();
    if (!inspection && consumptionPending) {
      refused = true;
      throw new OutputRefusal('Concurrent original output capture refused');
    }
    if (!inspection) consumptionPending = true;
    const predecessor = operationTail;
    let release = () => {};
    operationTail = new Promise((resolve) => {
      release = resolve;
    });
    await predecessor;
    try {
      assertOpen();
      try {
        return await action();
      } catch (error) {
        if (error instanceof OutputNotReady) throw error;
        refused = true;
        try {
          await retainFailure(error);
        } catch (persistence) {
          throw new AggregateError([error, persistence], 'Original private capture failure unresolved');
        }
        if (error instanceof OutputRefusal) throw error;
        throw new OutputRefusal('Original output capture identity or lifetime unavailable');
      }
    } finally {
      if (!inspection) consumptionPending = false;
      release();
    }
  };
  try {
    if (!Number.isSafeInteger(maximum) || maximum < 1) throw new OutputRefusal('Original output bound required');
    for (const channel of ['stdout', 'stderr']) {
      const selected = input[channel];
      const original = await selected.writer.stat({ bigint: true });
      const parent = await lstat5(dirname4(selected.path), { bigint: true });
      if (
        !original.isFile() ||
        original.uid !== BigInt(process.getuid?.() ?? -1) ||
        original.nlink !== 1n ||
        (original.mode & 0o077n) !== 0n ||
        original.size !== 0n ||
        !parent.isDirectory() ||
        parent.uid !== BigInt(process.getuid?.() ?? -1) ||
        (parent.mode & 0o077n) !== 0n
      )
        throw new OutputRefusal('Original private empty output descriptor required');
      const reader = await open3(selected.path, constants3.O_RDONLY | constants3.O_NOFOLLOW);
      const stream = {
        path: selected.path,
        writer: selected.writer,
        reader,
        original,
        parent,
        descriptor: channel === 'stdout' ? 1 : 2,
        offset: 0,
        hash: createHash7('sha256'),
      };
      streams[channel] = stream;
      await guard(stream);
    }
    const output = Object.freeze({
      read: (channel) =>
        exclusive(async () => {
          if (channel !== 'stdout' && channel !== 'stderr') throw new OutputRefusal('Original output channel required');
          const stream = streams[channel];
          const before = await guard(stream);
          await verifyPrefix(stream);
          const length = Math.min(maximumChunk, Number(before.size) - stream.offset);
          const bytes = await readAt(stream, stream.offset, length);
          await guard(stream);
          const check = await readAt(stream, stream.offset, length);
          if (!bytes.equals(check)) throw new OutputRefusal('Original output bytes changed during read');
          await verifyPrefix(stream);
          assertOpen();
          if (!length) return null;
          const offset = stream.offset;
          stream.offset += length;
          stream.hash.update(bytes);
          const chunk = Object.freeze({ offset, endOffset: stream.offset, bytes, sha256: digest(bytes) });
          chunkOrigins.set(chunk, {
            output,
            identity,
            directory,
            channel,
            bytes: Buffer.from(bytes),
            assertValid: () => {
              if (refused) throw new Error('Original output record source is refused');
            },
          });
          return chunk;
        }),
      finish: async () => {
        assertOpen();
        if (!(await groupClosed())) throw new OutputRefusal('Original output producer group remains live');
        return exclusive(async () => {
          const result = {};
          for (const channel of ['stdout', 'stderr']) {
            const stream = streams[channel];
            const before = await guard(stream);
            if (before.size !== BigInt(stream.offset)) throw new OutputNotReady('Original output unconsumed');
            await verifyPrefix(stream);
            const after = await guard(stream);
            if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
              throw new OutputRefusal('Original output changed after producer closure');
            result[channel] = Object.freeze({ bytes: stream.offset, sha256: stream.hash.copy().digest('hex') });
          }
          const completion = Object.freeze({
            ...result,
            originalGroupClosed: true,
            applyRpcQualified: false,
            originalInsertQualified: false,
          });
          completionOrigins.set(completion, {
            output,
            identity,
            directory,
            assertValid: () => {
              if (refused) throw new Error('Original completion source is refused');
            },
          });
          closedOutputInputs.set(completion, () =>
            exclusive(async () => {
              const inputs = {};
              for (const channel of ['stdout', 'stderr']) {
                const stream = streams[channel];
                await guard(stream);
                await verifyPrefix(stream);
                const metadata = await stream.reader.stat({ bigint: true });
                if (
                  metadata.size !== BigInt(completion[channel].bytes) ||
                  stream.hash.copy().digest('hex') !== completion[channel].sha256
                )
                  throw new OutputRefusal('Original closed output extent changed');
                inputs[channel] = Object.freeze({
                  path: stream.path,
                  sha256: completion[channel].sha256,
                  expectedIdentity: Object.freeze(
                    Object.fromEntries(
                      ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].map((key) => [
                        key,
                        String(metadata[key]),
                      ]),
                    ),
                  ),
                  expectedParentIdentity: Object.freeze(
                    Object.fromEntries(['dev', 'ino', 'uid', 'mode'].map((key) => [key, String(stream.parent[key])])),
                  ),
                });
                await guard(stream);
              }
              readOriginalExecutionCompletion(output, completion);
              return Object.freeze(inputs);
            }, true),
          );
          return completion;
        });
      },
    });
    prefixReaders.set(output, (expected) =>
      exclusive(async () => {
        const result = {};
        for (const channel of ['stdout', 'stderr']) {
          const stream = streams[channel];
          await guard(stream);
          await verifyPrefix(stream);
          const bound = expected?.[channel];
          if (bound) {
            if (bound.bytes > stream.offset) throw new OutputRefusal('Original prefix is ahead of its consumed output');
            const hash = createHash7('sha256');
            for (let offset = 0; offset < bound.bytes; offset += maximumChunk)
              hash.update(await readAt(stream, offset, Math.min(maximumChunk, bound.bytes - offset)));
            if (hash.digest('hex') !== bound.sha256) throw new OutputRefusal('Original issued output prefix changed');
          }
          await guard(stream);
          await verifyPrefix(stream);
          result[channel] = Object.freeze({ bytes: stream.offset, sha256: stream.hash.copy().digest('hex') });
        }
        if (expected) return expected;
        const prefix = Object.freeze({
          schemaVersion: 1,
          kind: 'original-execution-output-prefix',
          identity,
          directory,
          stdout: result.stdout,
          stderr: result.stderr,
          applyRpcQualified: false,
          originalInsertQualified: false,
        });
        prefixOrigins.set(prefix, output);
        return prefix;
      }, true),
    );
    return { output, close };
  } catch (error) {
    await close();
    if (error instanceof OutputRefusal) throw error;
    throw new OutputRefusal('Original output descriptor admission unavailable');
  }
}
var stableKeys,
  parentKeys3,
  maximumChunk = 65536,
  maximumRetention,
  digest = (value) => createHash7('sha256').update(value).digest('hex'),
  prefixOrigins,
  prefixReaders,
  closedOutputInputs,
  chunkOrigins,
  completionOrigins,
  OutputNotReady,
  OutputRefusal;
var init_original_output_stream = __esm(() => {
  init_linux_clock();
  stableKeys = ['dev', 'ino', 'uid', 'nlink', 'mode'];
  parentKeys3 = ['dev', 'ino', 'uid', 'mode'];
  maximumRetention = 64 * 1024 * 1024;
  prefixOrigins = new WeakMap();
  prefixReaders = new WeakMap();
  closedOutputInputs = new WeakMap();
  chunkOrigins = new WeakMap();
  completionOrigins = new WeakMap();
  OutputNotReady = class OutputNotReady extends Error {};
  OutputRefusal = class OutputRefusal extends Error {};
});

// plugins/terraform/src/reader-final-reserve.ts
function withinWindow(snapshot, clock) {
  const current = clock();
  if (current < snapshot.finalStartedMs || current >= snapshot.finalDeadlineMs)
    throw new Error('Original final reader reserve is exhausted or has not started');
}
function inspectFinalReaderReserve(reserve) {
  const admission = admissions.get(reserve);
  if (!admission) throw new Error('An admitted original final reader reserve is required');
  return admission.snapshot;
}
async function assertFinalReaderReserve(reserve) {
  const snapshot = inspectFinalReaderReserve(reserve);
  const admission = admissions.get(reserve);
  if (!admission) throw new Error('An admitted original final reader reserve is required');
  withinWindow(snapshot, admission.clock);
  await admission.assertOriginal();
  withinWindow(snapshot, admission.clock);
}
var admissions, _originalWindows;
var init_reader_final_reserve = __esm(() => {
  init_linux_clock();
  admissions = new WeakMap();
  _originalWindows = new Map();
});

// plugins/terraform/src/installed-apply-controller.ts
var _callbacks, _lifetimes, _operationExpiries, _operationRetirements, _groupClosures, _groupClosureChecks;
var init_installed_apply_controller = __esm(() => {
  init_linux_clock();
  init_original_input_monitor();
  init_original_output_stream();
  init_reader_final_reserve();
  _callbacks = new WeakMap();
  _lifetimes = new WeakMap();
  _operationExpiries = new WeakMap();
  _operationRetirements = new WeakMap();
  _groupClosures = new WeakMap();
  _groupClosureChecks = new WeakMap();
});

// plugins/terraform/src/gcp-cloud-serial-reader.ts
var _cloudReaderOrigins, _installedReaderContexts, _installedReaderFinals;
var init_gcp_cloud_serial_reader = __esm(() => {
  init_discovery();
  init_evidence_json();
  init_gcp_insert_audit_query();
  init_google_adc_authentication();
  init_installed_apply_controller();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_reader_final_reserve();
  _cloudReaderOrigins = new WeakMap();
  _installedReaderContexts = new WeakMap();
  _installedReaderFinals = new WeakMap();
});

// plugins/terraform/src/installed-version-profile.ts
var _CURRENT_INSTALLED_GCP_VERSION_PROFILE;
var init_installed_version_profile = __esm(() => {
  _CURRENT_INSTALLED_GCP_VERSION_PROFILE = Object.freeze({
    terraformVersion: '1.17.2',
    googleVersion: '8.12.0',
    xcshVersion: '15.17.13',
    providerLockSha256: '46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
    terraformSha256: 'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
    googleProviderSha256: '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0',
    xcProviderSha256: 'ee7ae9f6f24c648aca6ba333133e022479a86b2f40679c5551235963fef4b71e',
  });
});

// plugins/terraform/src/gcp-http-rpc-trace.ts
var _responseOrigins, _bodyOrigins, _issuedBodies, _maximumLine, _maximumStream, _maximumDump;
var init_gcp_http_rpc_trace = __esm(() => {
  init_evidence_json();
  init_installed_version_profile();
  init_original_output_stream();
  _responseOrigins = new WeakMap();
  _bodyOrigins = new WeakMap();
  _issuedBodies = new WeakSet();
  _maximumLine = 1024 * 1024;
  _maximumStream = 64 * 1024 * 1024;
  _maximumDump = 4 * 1024 * 1024;
});

// plugins/terraform/src/gcp-observer-image.ts
var _originalReaders, _installedImageScopes;
var init_gcp_observer_image = __esm(() => {
  init_evidence_json();
  init_gcp_observer_image_pin();
  init_google_adc_authentication();
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_input_monitor();
  _originalReaders = new WeakMap();
  _installedImageScopes = new WeakMap();
});

// plugins/terraform/src/original-gcp-inventory-scope.ts
var _issued, _pending;
var init_original_gcp_inventory_scope = __esm(() => {
  init_discovery();
  init_observer_scope();
  init_terraform_public_ownership();
  init_validation();
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_runner();
  _issued = new WeakMap();
  _pending = new WeakMap();
});

// plugins/terraform/src/installed-initial-inventory.ts
var _applyInventories, _applyInventoryCallbacks, _preparations;
var init_installed_initial_inventory = __esm(() => {
  init_evidence_json();
  init_gcp_cloud_serial_reader();
  init_installed_apply_controller();
  init_installed_runtime();
  init_linux_clock();
  init_original_gcp_inventory_scope();
  init_original_input_monitor();
  init_original_output_stream();
  _applyInventories = new WeakMap();
  _applyInventoryCallbacks = new WeakMap();
  _preparations = new WeakMap();
});

// plugins/terraform/src/gcp-observer-insert-evidence.ts
var _origins, _vmOrigins;
var init_gcp_observer_insert_evidence = __esm(() => {
  init_discovery();
  init_observer_plan();
  init_observer_scope();
  init_validation();
  init_evidence_json();
  init_gcp_cloud_serial_reader();
  init_gcp_http_rpc_trace();
  init_gcp_observer_image();
  init_gcp_observer_image_pin();
  init_installed_apply_controller();
  init_installed_initial_inventory();
  init_installed_runtime();
  init_installed_version_profile();
  init_original_input_monitor();
  init_runner();
  _origins = new WeakMap();
  _vmOrigins = new WeakMap();
});

// plugins/terraform/src/gcp-ssh-client-pins.json
var gcp_ssh_client_pins_default;
var init_gcp_ssh_client_pins = __esm(() => {
  gcp_ssh_client_pins_default = {
    schemaVersion: 1,
    kind: 'gcp-qualified-ssh-client-artifact',
    version: '10.6p2',
    platform: 'linux-amd64',
    asset: 'openssh-10.6p2-linux-amd64.zip',
    archiveSha256: '243b9555199a427ca90e939310d03917f380b470aaed14200c28101e797ec318',
    files: {
      ssh: {
        sha256: 'f425fe4b88def329d36f44e37ab9418f944fbc5ed51e02c6518c844bd580f4c6',
      },
      'ssh-keyscan': {
        sha256: '85c27d97c78b55dc763d673a68e3187c33fa6c072e0c6c682fe5fe4621b25546',
      },
      'ssh-keygen': {
        sha256: 'f3647cdae087762de51a6dec3446f11348c5168dafbe666a70e7b1d9821cbb0a',
      },
    },
    licenseSha256: '5bb5b160726ef5756e4f32fe95b35249c294962419650f48d05134b486d27ccb',
    buildSha256: 'c6e9bb0f5623eb0e3d34a60732fd1d96b896115252099729e29fb2de51863e6a',
    installerSha256: '21f5cae7e24ee27935c1d004f6fbeec495786ae2af66f633ec1e390d2e2a8de9',
  };
});

// plugins/terraform/src/gcp-ssh-client-profile.ts
var _defaultPins, _origins2;
var init_gcp_ssh_client_profile = __esm(() => {
  init_gcp_ssh_client_pins();
  init_installed_runtime();
  init_original_input_monitor();
  _defaultPins = Object.freeze({
    version: gcp_ssh_client_pins_default.version,
    files: Object.freeze(
      Object.fromEntries(
        Object.entries(gcp_ssh_client_pins_default.files).map(([name, declaration]) => [name, declaration.sha256]),
      ),
    ),
  });
  _origins2 = new WeakMap();
});

// plugins/terraform/src/gcp-keyscan-command.ts
var _origins3;
var init_gcp_keyscan_command = __esm(() => {
  init_gcp_observer_insert_evidence();
  init_gcp_ssh_client_profile();
  init_installed_apply_controller();
  init_original_input_monitor();
  _origins3 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-client-delivery-pins.json
var init_gcp_observer_client_delivery_pins = () => {};

// plugins/terraform/src/gcp-observer-client-payload.ts
var _origins4;
var init_gcp_observer_client_payload = __esm(() => {
  init_gcp_ssh_client_pins();
  init_gcp_ssh_client_profile();
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_input_monitor();
  _origins4 = new WeakMap();
});

// plugins/terraform/src/gcp-campaign-access.ts
var _magic;
var init_gcp_campaign_access = __esm(() => {
  init_original_input_monitor();
  _magic = Buffer.from('openssh-key-v1\x00');
});

// plugins/terraform/src/gcp-observer-campaign-key.ts
var _origins5;
var init_gcp_observer_campaign_key = __esm(() => {
  init_discovery();
  init_evidence_json();
  init_gcp_campaign_access();
  init_gcp_observer_insert_evidence();
  init_installed_runtime();
  init_original_input_monitor();
  _origins5 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-clock.ts
var init_gcp_observer_clock = __esm(() => {
  init_evidence_json();
});

// plugins/terraform/src/gcp-capture-source-pins.json
var init_gcp_capture_source_pins = () => {};

// plugins/terraform/src/gcp-observer-client-abi-pins.json
var init_gcp_observer_client_abi_pins = () => {};

// plugins/terraform/src/original-access-reader-source.ts
var _issued2, _ports, _collections, _collectionOpenings;
var init_original_access_reader_source = __esm(() => {
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_input_monitor();
  init_original_reader_group_closure();
  init_reader_final_reserve();
  init_signal_free_executor();
  _issued2 = new WeakMap();
  _ports = new WeakMap();
  _collections = new WeakMap();
  _collectionOpenings = new WeakSet();
});

// plugins/terraform/src/gcp-observer-ssh-peer.ts
var _origins6;
var init_gcp_observer_ssh_peer = __esm(() => {
  init_gcp_observer_clock();
  init_gcp_observer_ssh_command();
  init_installed_runtime();
  init_linux_clock();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _origins6 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-client-delivery.ts
var _installations, _origins7;
var init_gcp_observer_client_delivery = __esm(() => {
  init_evidence_json();
  init_gcp_observer_client_delivery_command();
  init_gcp_observer_ssh_peer();
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _installations = new WeakMap();
  _origins7 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-ssh-local-inputs.ts
var init_gcp_observer_ssh_local_inputs = __esm(() => {
  init_gcp_observer_ssh_command();
  init_installed_capture_context();
  init_installed_runtime();
  init_original_input_monitor();
});

// plugins/terraform/src/gcp-observer-client-abi-command.ts
var _origins8;
var init_gcp_observer_client_abi_command = __esm(() => {
  init_gcp_observer_client_abi_pins();
  init_gcp_observer_client_delivery();
  init_gcp_observer_client_delivery_command();
  init_gcp_observer_ssh_command();
  init_gcp_observer_ssh_local_inputs();
  init_gcp_observer_ssh_peer();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_reader_final_reserve();
  _origins8 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-guest-process.ts
var init_gcp_observer_guest_process = __esm(() => {
  init_gcp_ssh_client_pins();
});

// plugins/terraform/src/gcp-observer-client-abi.ts
var _origins9;
var init_gcp_observer_client_abi = __esm(() => {
  init_evidence_json();
  init_gcp_observer_client_abi_command();
  init_gcp_observer_client_delivery();
  init_gcp_observer_guest_process();
  init_gcp_observer_ssh_peer();
  init_gcp_ssh_client_pins();
  init_installed_runtime();
  init_linux_clock();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _origins9 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-client-abi-renewal-pins.json
var init_gcp_observer_client_abi_renewal_pins = () => {};

// plugins/terraform/src/gcp-observer-client-abi-renewal-command.ts
var _origins10;
var init_gcp_observer_client_abi_renewal_command = __esm(() => {
  init_gcp_observer_client_abi_renewal_pins();
  init_gcp_observer_client_delivery();
  init_gcp_observer_client_delivery_command();
  init_gcp_observer_ssh_command();
  init_gcp_observer_ssh_local_inputs();
  init_gcp_observer_ssh_peer();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_reader_final_reserve();
  _origins10 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-client-abi-renewal.ts
var _origins11;
var init_gcp_observer_client_abi_renewal = __esm(() => {
  init_evidence_json();
  init_gcp_observer_client_abi_renewal_command();
  init_gcp_observer_client_delivery();
  init_gcp_observer_guest_process();
  init_gcp_observer_ssh_peer();
  init_gcp_ssh_client_pins();
  init_installed_runtime();
  init_linux_clock();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _origins11 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-qualified-clients.ts
var init_gcp_observer_qualified_clients = __esm(() => {
  init_gcp_observer_client_abi();
  init_gcp_observer_client_abi_renewal();
});

// plugins/terraform/src/google-provider-lifecycle.ts
var _rpcOrigins, _maximumLine2, _maximumStream2;
var init_google_provider_lifecycle = __esm(() => {
  init_evidence_json();
  init_installed_version_profile();
  init_original_output_stream();
  _rpcOrigins = new WeakMap();
  _maximumLine2 = 1024 * 1024;
  _maximumStream2 = 64 * 1024 * 1024;
});

// plugins/terraform/src/installed-runtime-pins.json
var init_installed_runtime_pins = () => {};

// plugins/terraform/src/session-lifetime.ts
async function withFinalCheck(operation, finalCheck, combinedFailureMessage) {
  const outcome = await (async () => {
    try {
      return { succeeded: true, value: await operation() };
    } catch (error) {
      return { succeeded: false, error };
    }
  })();
  try {
    await finalCheck();
  } catch (failure) {
    if (!outcome.succeeded) throw new AggregateError([outcome.error, failure], combinedFailureMessage);
    throw failure;
  }
  if (!outcome.succeeded) throw outcome.error;
  return outcome.value;
}
function withTerraformSession(session, operation) {
  return withFinalCheck(
    operation,
    async () => {
      await session.closeGoogleAdc?.();
    },
    'Original Terraform operation and ADC closure failed',
  );
}

// plugins/terraform/src/installed-provider-reader.ts
var _windowOrigins, _windowClockOrigins;
var init_installed_provider_reader = __esm(() => {
  init_evidence_json();
  init_gcp_capture_source_pins();
  init_installed_capture_context();
  init_installed_runtime();
  init_installed_runtime_pins();
  init_installed_version_profile();
  init_linux_clock();
  init_original_input_monitor();
  init_original_reader_group_closure();
  init_reader_final_reserve();
  init_signal_free_executor();
  _windowOrigins = new WeakMap();
  _windowClockOrigins = new WeakMap();
});

// plugins/terraform/src/original-google-provider-source.ts
var init_original_google_provider_source = __esm(() => {
  init_google_provider_lifecycle();
  init_installed_provider_reader();
  init_installed_version_profile();
});

// plugins/terraform/src/terraform-apply-hooks.ts
var _hookOrigins, _maxLineBytes, _maxStreamBytes, _ordinaryMessages;
var init_terraform_apply_hooks = __esm(() => {
  init_evidence_json();
  init_installed_version_profile();
  init_original_output_stream();
  _hookOrigins = new WeakMap();
  _maxLineBytes = 1024 * 1024;
  _maxStreamBytes = 64 * 1024 * 1024;
  _ordinaryMessages = new Set([
    'log',
    'diagnostic',
    'planned_change',
    'change_summary',
    'outputs',
    'refresh_start',
    'refresh_complete',
  ]);
});

// plugins/terraform/src/gcp-insert-evidence.ts
var _sourceBodies, _insertOrigins, _earlyBodyOrigins, _earlyIdentityOrigins, _originalWitnesses;
var init_gcp_insert_evidence = __esm(() => {
  init_evidence_json();
  init_gcp_http_rpc_trace();
  init_google_provider_lifecycle();
  init_installed_version_profile();
  init_original_google_provider_source();
  init_runner();
  init_terraform_apply_hooks();
  _sourceBodies = new WeakMap();
  _insertOrigins = new WeakMap();
  _earlyBodyOrigins = new WeakMap();
  _earlyIdentityOrigins = new WeakMap();
  _originalWitnesses = new WeakMap();
});

// plugins/terraform/src/gcp-vm-evidence.ts
var _earlyVmOrigins, _finalVmOrigins;
var init_gcp_vm_evidence = __esm(() => {
  init_evidence_json();
  init_gcp_cloud_serial_reader();
  init_gcp_insert_evidence();
  init_installed_initial_inventory();
  init_installed_runtime();
  init_original_input_monitor();
  init_reader_final_reserve();
  _earlyVmOrigins = new WeakMap();
  _finalVmOrigins = new WeakMap();
});

// plugins/terraform/src/gcp-ce-sli-target.ts
var _origins12, _qualifiedScans, _scans;
var init_gcp_ce_sli_target = __esm(() => {
  init_discovery();
  init_observer_scope();
  init_evidence_json();
  init_gcp_observer_qualified_clients();
  init_gcp_observer_ssh_peer();
  init_gcp_vm_evidence();
  init_installed_runtime();
  init_original_input_monitor();
  _origins12 = new WeakMap();
  _qualifiedScans = new WeakMap();
  _scans = new WeakMap();
});

// plugins/terraform/src/gcp-ce-keyscan-pins.json
var init_gcp_ce_keyscan_pins = () => {};

// plugins/terraform/src/gcp-ce-keyscan-command.ts
var _origins13;
var init_gcp_ce_keyscan_command = __esm(() => {
  init_gcp_ce_keyscan_pins();
  init_gcp_ce_sli_target();
  init_gcp_observer_client_delivery_command();
  init_gcp_observer_ssh_command();
  init_gcp_observer_ssh_local_inputs();
  init_gcp_observer_ssh_peer();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_reader_final_reserve();
  _origins13 = new WeakMap();
});

// plugins/terraform/src/gcp-wire-key.ts
var init_gcp_wire_key = () => {};

// plugins/terraform/src/gcp-ce-wire-key-reader.ts
var _origins14;
var init_gcp_ce_wire_key_reader = __esm(() => {
  init_evidence_json();
  init_gcp_ce_keyscan_command();
  init_gcp_ce_sli_target();
  init_gcp_observer_guest_process();
  init_gcp_ssh_client_pins();
  init_gcp_wire_key();
  init_installed_runtime();
  init_linux_clock();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _origins14 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-wire-key-reader.ts
var _origins15;
var init_gcp_observer_wire_key_reader = __esm(() => {
  init_gcp_keyscan_command();
  init_gcp_wire_key();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_signal_free_executor();
  _origins15 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-trust-material.ts
var _origins16;
var init_gcp_observer_trust_material = __esm(() => {
  init_gcp_ce_sli_target();
  init_gcp_ce_wire_key_reader();
  init_gcp_observer_insert_evidence();
  init_gcp_observer_wire_key_reader();
  _origins16 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-host-trust-reader.ts
var _origins17;
var init_gcp_observer_host_trust_reader = __esm(() => {
  init_evidence_json();
  init_gcp_capture_source_pins();
  init_gcp_observer_trust_material();
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_access_reader_source();
  init_original_input_monitor();
  init_original_output_stream();
  init_reader_final_reserve();
  init_signal_free_executor();
  _origins17 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-ssh-command.ts
var _origins18;
var init_gcp_observer_ssh_command = __esm(() => {
  init_gcp_observer_campaign_key();
  init_gcp_observer_clock();
  init_gcp_observer_host_trust_reader();
  init_gcp_ssh_client_profile();
  init_installed_apply_controller();
  init_installed_runtime();
  init_original_input_monitor();
  _origins18 = new WeakMap();
});

// plugins/terraform/src/gcp-observer-client-delivery-command.ts
var _origins19;
var init_gcp_observer_client_delivery_command = __esm(() => {
  init_gcp_observer_client_delivery_pins();
  init_gcp_observer_client_payload();
  init_gcp_observer_ssh_command();
  init_gcp_observer_ssh_local_inputs();
  init_gcp_observer_ssh_peer();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_reader_final_reserve();
  _origins19 = new WeakMap();
});

// plugins/terraform/src/google-adc-session.ts
import { createHash as createHash8 } from 'node:crypto';
import { constants as constants4, watch as watch2 } from 'node:fs';
import { lstat as lstat6, open as open4, realpath as realpath5 } from 'node:fs/promises';
import { dirname as dirname5, isAbsolute as isAbsolute7, resolve as resolve5 } from 'node:path';

async function fileMetadata(path) {
  const stat = await lstat6(path, { bigint: true });
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== BigInt(process.getuid?.() ?? -1) ||
    stat.nlink !== 1n ||
    (stat.mode & 0o777n) !== 0o400n ||
    stat.size < 1n ||
    stat.size > 65536n
  )
    throw new Error('Immutable private Google ADC snapshot required');
  return {
    dev: stat.dev,
    ino: stat.ino,
    uid: stat.uid,
    mode: stat.mode,
    size: stat.size,
    ctimeNs: stat.ctimeNs,
    mtimeNs: stat.mtimeNs,
  };
}
async function openGoogleAdcSession(input, expectedInput) {
  const expected = { ...expectedInput, owner: structuredClone(expectedInput.owner) };
  const lease = { ...input, owner: structuredClone(input.owner) };
  const now = Date.now();
  if (
    lease.schemaVersion !== 1 ||
    lease.kind !== 'google-adc-snapshot' ||
    !sameOwner2(lease.owner, expected.owner) ||
    typeof lease.assertOriginal !== 'function' ||
    typeof lease.closeAfterExecutorExit !== 'function' ||
    !isAbsolute7(expected.directory) ||
    resolve5(expected.directory) !== expected.directory ||
    !isAbsolute7(lease.snapshotPath) ||
    resolve5(lease.snapshotPath) !== lease.snapshotPath ||
    dirname5(lease.snapshotPath) !== expected.directory ||
    !Number.isSafeInteger(lease.verifiedAt) ||
    !Number.isSafeInteger(lease.expiresNoEarlierThan) ||
    lease.verifiedAt > now ||
    now - lease.verifiedAt >= 300000 ||
    lease.expiresNoEarlierThan - now <= 360000 ||
    lease.expiresNoEarlierThan - lease.verifiedAt > 3600000
  )
    throw new Error('Fresh reviewed Google ADC lease and owning workspace required');
  for (const key of [
    'snapshotSha256',
    'accountSha256',
    'audienceSha256',
    'authenticationReceiptSha256',
    'qualificationSha256',
  ])
    if (!validHash(lease[key])) throw new Error('Exact Google ADC review hashes required');
  for (const key of ['accountSha256', 'audienceSha256', 'qualificationSha256'])
    if (!validHash(expected[key]) || expected[key] !== lease[key])
      throw new Error('Google ADC principal, audience or qualification changed');
  const originalDirectory = await lstat6(expected.directory, { bigint: true });
  const directory = async () => {
    const current = await lstat6(expected.directory, { bigint: true });
    if (
      !current.isDirectory() ||
      current.isSymbolicLink() ||
      current.uid !== BigInt(process.getuid?.() ?? -1) ||
      (current.mode & 0o777n) !== 0o700n ||
      current.dev !== originalDirectory.dev ||
      current.ino !== originalDirectory.ino ||
      (await realpath5(expected.directory)) !== expected.directory
    )
      throw new Error('Original private Google ADC workspace changed');
  };
  await directory();
  const original = await fileMetadata(lease.snapshotPath);
  let refused = false;
  let retiring = false;
  let closed = false;
  let closure;
  const watcher = watch2(lease.snapshotPath, { persistent: false }, () => {
    refused = true;
    watcher.close();
  });
  watcher.on('error', () => {
    refused = true;
    watcher.close();
  });
  const watcherClosed = new Promise((resolve) => watcher.once('close', resolve));
  const close = () => {
    retiring = true;
    if (closed) return Promise.resolve();
    if (!closure)
      closure = (async () => {
        await lease.closeAfterExecutorExit();
        watcher.close();
        let timer;
        try {
          await Promise.race([
            watcherClosed,
            new Promise((_resolve, reject) => {
              timer = setTimeout(() => reject(new Error('Original ADC observer closure unresolved')), 1000);
            }),
          ]);
          closed = true;
        } finally {
          if (timer) clearTimeout(timer);
        }
      })().catch((error) => {
        closure = undefined;
        throw error;
      });
    return closure;
  };
  const verify = async (env) => {
    if (refused || retiring) throw new Error('Original Google ADC session remains refused');
    try {
      if (
        env.GOOGLE_APPLICATION_CREDENTIALS !== lease.snapshotPath ||
        googleCredentialAlternatives.some((key) => env[key] !== undefined)
      )
        throw new Error('Google ADC source substitution refused');
      await lease.assertOriginal();
      await directory();
      if (!sameMetadata(original, await fileMetadata(lease.snapshotPath)))
        throw new Error('Original Google ADC snapshot identity changed');
      const handle = await open4(lease.snapshotPath, constants4.O_RDONLY | constants4.O_NOFOLLOW);
      try {
        const opened = await handle.stat({ bigint: true });
        if (opened.dev !== original.dev || opened.ino !== original.ino || !opened.isFile())
          throw new Error('Original Google ADC snapshot replaced during open');
        const bytes = await handle.readFile();
        if (hash3(bytes) !== lease.snapshotSha256 || !sameMetadata(original, await fileMetadata(lease.snapshotPath)))
          throw new Error('Original Google ADC snapshot bytes changed');
        const credential = JSON.parse(bytes.toString('utf8'));
        if (
          credential?.type !== 'authorized_user' ||
          typeof credential.client_id !== 'string' ||
          hash3(credential.client_id) !== lease.audienceSha256 ||
          typeof credential.client_secret !== 'string' ||
          !credential.client_secret ||
          typeof credential.refresh_token !== 'string' ||
          !credential.refresh_token ||
          (credential.quota_project_id !== undefined && credential.quota_project_id !== lease.owner.account) ||
          (credential.token_uri !== undefined && credential.token_uri !== 'https://oauth2.googleapis.com/token') ||
          (credential.universe_domain !== undefined && credential.universe_domain !== 'googleapis.com') ||
          (credential.account !== undefined &&
            credential.account !== '' &&
            (typeof credential.account !== 'string' || hash3(credential.account) !== lease.accountSha256)) ||
          ['client_id', 'client_secret', 'refresh_token'].some(
            (key) => typeof credential[key] !== 'string' || !credential[key] || /[\0\r\n]/.test(credential[key]),
          )
        )
          throw new Error('Qualified authorized-user Google ADC mapping required');
      } finally {
        await handle.close();
      }
      await directory();
      await lease.assertOriginal();
      if (refused || retiring) throw new Error('Original Google ADC input event observed');
    } catch {
      refused = true;
      watcher.close();
      throw new Error('Original reviewed Google ADC session verification failed');
    }
  };
  const environment = () => Object.freeze({ GOOGLE_APPLICATION_CREDENTIALS: lease.snapshotPath });
  await verify(environment());
  return Object.freeze({ environment, verify, close });
}
var googleCredentialAlternatives,
  hash3 = (value) => createHash8('sha256').update(value).digest('hex'),
  validHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value),
  sameOwner2 = (a, b) =>
    a?.engine === 'terraform' &&
    a.provider === 'gcp' &&
    b?.engine === a.engine &&
    b.provider === a.provider &&
    a.deploymentId === b.deploymentId &&
    a.account === b.account &&
    a.region === b.region,
  sameMetadata = (a, b) => Object.keys(a).every((key) => a[key] === b[key]);
var init_google_adc_session = __esm(() => {
  googleCredentialAlternatives = Object.freeze([
    'GOOGLE_OAUTH_ACCESS_TOKEN',
    'GOOGLE_ACCESS_TOKEN',
    'GOOGLE_CREDENTIALS',
    'GOOGLE_IMPERSONATE_SERVICE_ACCOUNT',
    'GOOGLE_IMPERSONATE_SERVICE_ACCOUNT_DELEGATES',
    'GCLOUD_KEYFILE_JSON',
    'GOOGLE_CLOUD_KEYFILE_JSON',
  ]);
});

// plugins/terraform/src/bootstrap-grant-publication.ts
var _directories;
var init_bootstrap_grant_publication = __esm(() => {
  init_gcp_capture_source_pins();
  init_installed_runtime();
  init_installed_runtime_pins();
  init_original_input_monitor();
  init_original_reader_group_closure();
  init_signal_free_executor();
  _directories = new WeakMap();
});

// plugins/platform/src/ce/security.ts
function containsControlCharacters(value) {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}
var init_security = () => {};

// plugins/terraform/src/installed-xcsh-creation-reader.ts
var _origins20, _openings, _targetOrigins, _readerClosures;
var init_installed_xcsh_creation_reader = __esm(() => {
  init_evidence_json();
  init_gcp_capture_source_pins();
  init_installed_capture_context();
  init_installed_runtime();
  init_installed_runtime_pins();
  init_installed_version_profile();
  init_linux_clock();
  init_original_input_monitor();
  init_original_reader_group_closure();
  init_prepared_creation_scope();
  init_signal_free_executor();
  _origins20 = new WeakMap();
  _openings = new WeakSet();
  _targetOrigins = new WeakMap();
  _readerClosures = new WeakMap();
});

// plugins/terraform/src/xcsh-creation-body.ts
var _issued3, _contexts, _providerProfiles, _callbacks2;
var init_xcsh_creation_body = __esm(() => {
  init_security();
  init_installed_apply_controller();
  init_installed_version_profile();
  init_installed_xcsh_creation_reader();
  init_linux_clock();
  init_prepared_creation_scope();
  _issued3 = new WeakMap();
  _contexts = new WeakMap();
  _providerProfiles = new WeakMap();
  _callbacks2 = new WeakMap();
});

// plugins/terraform/src/gcp-preapply-bootstrap.ts
var _issued4, _contextChecks, _callbackChecks, _siteAccessReads;
var init_gcp_preapply_bootstrap = __esm(() => {
  init_discovery();
  init_site_access();
  init_installed_runtime();
  init_installed_version_profile();
  init_original_input_monitor();
  init_xcsh_creation_body();
  _issued4 = new WeakMap();
  _contextChecks = new WeakMap();
  _callbackChecks = new WeakMap();
  _siteAccessReads = new WeakMap();
});

// plugins/gcloud/src/ce/bootstrap.ts
function formatGcpUserData(binding, now = Date.now()) {
  for (const name of [binding.deploymentName, binding.siteName, binding.nodeName]) {
    if (!/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) throw new Error('Invalid GCP bootstrap binding');
  }
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(binding.jwt))
    throw new Error('Invalid site-bound JWT syntax');
  const expiry = Date.parse(binding.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now || expiry - now > 24 * 60 * 60 * 1000)
    throw new Error('Bootstrap expiry must be within 24 hours');
  return [
    '#cloud-config',
    'write_files:',
    '  - path: /etc/vpm/user_data',
    '    permissions: "0600"',
    '    owner: root',
    '    content: |',
    `      token: ${binding.jwt}`,
    '',
  ].join(`
`);
}

// plugins/gcloud/src/ce/bootstrap-checkout.ts
function ownerEqual(a, b) {
  return ['project', 'deploymentName', 'siteName', 'nodeName', 'engine'].every((field) => a[field] === b[field]);
}
function valid(owner) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(owner.project) || !['native', 'terraform'].includes(owner.engine))
    throw new Error('Invalid bootstrap ownership');
  for (const name of [owner.deploymentName, owner.siteName, owner.nodeName])
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(name)) throw new Error('Invalid bootstrap ownership');
}
function path(owner) {
  return `gcp-bootstrap-${owner.nodeName}.json`;
}
async function storeGcpBootstrap(store, owner, binding) {
  valid(owner);
  if (
    binding.deploymentName !== owner.deploymentName ||
    binding.siteName !== owner.siteName ||
    binding.nodeName !== owner.nodeName
  )
    throw new Error('Bootstrap deployment/site/node binding differs');
  formatGcpUserData(binding);
  await store.exclusive(async () => {
    let prior;
    try {
      prior = await store.read(path(owner));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (prior !== undefined)
      throw new Error('Bootstrap already issued; explicit revocation and new node identity required');
    const record = {
      schemaVersion: 1,
      owner: structuredClone(owner),
      expiresAt: binding.expiresAt,
      jwt: binding.jwt,
      state: 'issued',
    };
    await store.write(path(owner), record);
  });
}
async function checkoutGcpBootstrap(store, owner, now = Date.now()) {
  valid(owner);
  return store.exclusive(async () => {
    const record = await store.read(path(owner));
    if (record?.schemaVersion !== 1 || !ownerEqual(record.owner, owner) || record.state !== 'issued')
      throw new Error('Bootstrap unavailable for this deployment/site/node/engine');
    const material = formatGcpUserData({ ...owner, jwt: record.jwt, expiresAt: record.expiresAt }, now);
    await store.write(path(owner), { ...record, jwt: '', state: 'consumed' });
    return material;
  });
}
var init_bootstrap_checkout = () => {};

// plugins/terraform/src/gcp-preapply-checkout.ts
var init_gcp_preapply_checkout = __esm(() => {
  init_bootstrap_checkout();
  init_process_lock();
  init_gcp_preapply_bootstrap();
});

// plugins/terraform/src/original-plan-inputs.ts
var init_original_plan_inputs = __esm(() => {
  init_installed_runtime();
  init_original_input_monitor();
  init_runner();
});

// plugins/terraform/src/prepared-creation-scope.ts
var _preparations2, _leases;
var init_prepared_creation_scope = __esm(() => {
  init_process_lock();
  init_bootstrap_grant_publication();
  init_gcp_preapply_bootstrap();
  init_gcp_preapply_checkout();
  init_installed_xcsh_creation_reader();
  init_linux_clock();
  init_original_input_monitor();
  init_original_plan_inputs();
  init_runner();
  _preparations2 = new WeakMap();
  _leases = new WeakMap();
});

// plugins/terraform/src/installed-gcp-invocation.ts
var originalLoaderAlternatives, _hostKeys;
var init_installed_gcp_invocation = __esm(() => {
  init_google_adc_session();
  init_prepared_creation_scope();
  originalLoaderAlternatives = Object.freeze([
    'PYTHONPATH',
    'PYTHONHOME',
    'PYTHONSTARTUP',
    'PYTHONINSPECT',
    'PYTHONUSERBASE',
    'LD_PRELOAD',
    'LD_LIBRARY_PATH',
    'DYLD_INSERT_LIBRARIES',
  ]);
  _hostKeys = Object.freeze([
    'PATH',
    'HOME',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'no_proxy',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
  ]);
});

// plugins/terraform/src/pinned-executable.ts
function assertPinnedExecutableMetadata(original, invokerUid) {
  if (
    !Number.isSafeInteger(invokerUid) ||
    invokerUid < 0 ||
    !original.isFile() ||
    (original.uid !== 0n && original.uid !== BigInt(invokerUid)) ||
    original.nlink !== 1n ||
    (original.mode & 0o6022n) !== 0n ||
    (original.mode & 0o111n) === 0n
  )
    throw new Error('Owned pinned original executable required');
}

// plugins/terraform/src/signal-free-executor.ts
import { createHash as createHash9, randomUUID as randomUUID4 } from 'node:crypto';
import { constants as constants5, watch as watch3 } from 'node:fs';
import {
  lstat as lstat7,
  mkdir as mkdir4,
  open as open5,
  readFile as readFile4,
  readlink,
  realpath as realpath6,
  stat as stat2,
  writeFile as writeFile3,
} from 'node:fs/promises';
import { dirname as dirname6, isAbsolute as isAbsolute8, join as join7, resolve as resolve6 } from 'node:path';

async function pinned(binding) {
  if (
    !binding ||
    !isAbsolute8(binding.path) ||
    resolve6(binding.path) !== binding.path ||
    !/^[a-f0-9]{64}$/.test(binding.sha256)
  )
    throw new Error('Reviewed original executable binding required');
  const canonical = await realpath6(binding.path);
  const original = await stat2(canonical, { bigint: true });
  const link = await lstat7(binding.path, { bigint: true });
  assertPinnedExecutableMetadata(original, process.getuid?.() ?? -1);
  if (hash4(await readFile4(canonical)) !== binding.sha256)
    throw new Error('Owned pinned original executable required');
  let changed = false;
  const watcher = watch3(canonical, { persistent: false }, () => {
    changed = true;
  });
  const parent = watch3(dirname6(binding.path), { persistent: false }, (_event, name) => {
    if (!name || name.toString() === binding.path.split('/').at(-1)) changed = true;
  });
  watcher.on('error', () => {
    changed = true;
  });
  parent.on('error', () => {
    changed = true;
  });
  return {
    canonical,
    async require() {
      const current = await stat2(canonical, { bigint: true });
      const currentLink = await lstat7(binding.path, { bigint: true });
      if (
        changed ||
        (await realpath6(binding.path)) !== canonical ||
        ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].some(
          (key) => current[key] !== original[key],
        ) ||
        currentLink.ino !== link.ino ||
        currentLink.ctimeNs !== link.ctimeNs
      )
        throw new Error('Original executable lifetime changed');
    },
    close() {
      watcher.close();
      parent.close();
    },
  };
}
async function retainOriginalUnspawnedInvocation(input) {
  const { cwd, policy } = input;
  const current = await lstat7(cwd);
  if (
    !current.isDirectory() ||
    current.isSymbolicLink() ||
    current.uid !== process.getuid?.() ||
    (current.mode & 63) !== 0 ||
    (await realpath6(cwd)) !== cwd
  )
    throw new Error('Original unspawned execution directory required');
  const directory = join7(cwd, 'executor-unspawned', randomUUID4());
  await mkdir4(directory, { recursive: true, mode: 448 });
  const path = join7(directory, 'source.private.json');
  const file = await open5(path, 'wx', 256);
  try {
    await file.writeFile(
      JSON.stringify({
        schemaVersion: 2,
        kind: 'original-executor-unspawned',
        layer: input.layer,
        phase: input.phase,
        directory: cwd,
        args: [...input.args],
        python: { path: policy.python.path, sha256: policy.python.sha256 },
        executable: { path: policy.executable.path, sha256: policy.executable.sha256 },
        originalStartMs: policy.originalStartMs,
        originalDeadlineMs: policy.originalDeadlineMs,
        executionDeadlineMs: input.finalReserve?.finalDeadlineMs ?? policy.originalDeadlineMs,
        invocationStartedMs: input.began,
        ...(input.finalReserve ? { finalReserve: input.finalReserve } : {}),
        cancellationRequested: input.signal?.aborted === true,
        loaderVariables: originalLoaderAlternatives.filter((key) => input.environment[key] !== undefined),
        nativeSpawnInvoked: false,
        commandSubmitted: false,
        signalsSent: false,
        executionAccepted: false,
        errorType: input.error instanceof Error ? input.error.name : typeof input.error,
        gateSha256: hash4(Buffer.from(signalFreeBootstrapSource)),
      }),
    );
    await file.sync();
  } finally {
    await file.close();
  }
  for (const path of [directory, dirname6(directory), cwd]) {
    const before = await lstat7(path, { bigint: true });
    if (
      !before.isDirectory() ||
      before.isSymbolicLink() ||
      before.uid !== BigInt(process.getuid?.() ?? -1) ||
      (before.mode & 0o077n) !== 0n ||
      (await realpath6(path)) !== path
    )
      throw new Error('Original no-spawn evidence parent directory required');
    const parent = await open5(path, constants5.O_RDONLY | constants5.O_DIRECTORY | constants5.O_NOFOLLOW);
    try {
      const opened = await parent.stat({ bigint: true });
      if (opened.dev !== before.dev || opened.ino !== before.ino)
        throw new Error('Original no-spawn evidence parent changed during flush');
      await parent.sync();
    } finally {
      await parent.close();
    }
  }
  return (await owned(path)).binding;
}
function signalFreeTerraformExecutor(input) {
  return originalExecutor(input);
}
function originalExecutor(input, reserve, lockName = '.terraform-executor-lock') {
  const stdin = input.stdin === undefined ? undefined : freezeAdmittedCaptureInputs({ stdin: input.stdin }).stdin;
  const policy = { ...input, stdin, python: { ...input.python }, executable: { ...input.executable } };
  const inherited = reserve ? inspectFinalReaderReserve(reserve) : undefined;
  const executionDeadline = inherited?.finalDeadlineMs ?? policy.originalDeadlineMs;
  const assertOriginalPolicy = async () => {
    await policy.assertOriginal();
    if (reserve) await assertFinalReaderReserve(reserve);
  };
  const assertOriginalIdentityPolicy = async () => {
    await (policy.assertOriginalIdentity ?? policy.assertOriginal)();
    if (reserve) await assertFinalReaderReserve(reserve);
  };
  const beforeRelease = policy.beforeRelease;
  if (
    process.platform !== 'linux' ||
    !Number.isSafeInteger(policy.originalStartMs) ||
    !Number.isSafeInteger(policy.originalDeadlineMs) ||
    policy.originalStartMs < 0 ||
    policy.originalDeadlineMs !== policy.originalStartMs + 7200000 ||
    typeof policy.assertOriginal !== 'function' ||
    (policy.assertOriginalIdentity !== undefined && typeof policy.assertOriginalIdentity !== 'function') ||
    (policy.assertFinalInputs !== undefined && typeof policy.assertFinalInputs !== 'function') ||
    (policy.assertOriginalIdentity !== undefined) !== (policy.assertFinalInputs !== undefined) ||
    (beforeRelease !== undefined && typeof beforeRelease !== 'function') ||
    typeof policy.finalCapture !== 'function'
  )
    throw new Error('Original Linux operation budget and trusted lifetime policy required');
  const timeout = policy.timeoutMs ?? 7200000;
  const startup = policy.startupTimeoutMs ?? 15000;
  const maximum = policy.maxOutputBytes ?? 64 * 1024 * 1024;
  if (![timeout, startup, maximum].every((value) => Number.isSafeInteger(value) && value > 0) || startup > 15000)
    throw new Error('Bounded original execution limits required');
  const unspawned = [];
  const execute = async ({ cwd, args: inputArgs, env: inputEnvironment, signal }) => {
    let generatedInputs;
    const assertOriginal = async () => {
      await generatedInputs?.assertOriginal();
      await assertOriginalPolicy();
    };
    const assertOriginalIdentity = async () => {
      await generatedInputs?.assertOriginalIdentity();
      await assertOriginalIdentityPolicy();
    };
    let stdinSnapshot;
    const args = [...inputArgs];
    const env = { ...inputEnvironment };
    const began = now();
    const refuse = async (phase, error) => {
      try {
        unspawned.push(
          await retainOriginalUnspawnedInvocation({
            cwd,
            args,
            environment: env,
            signal,
            policy,
            began,
            phase,
            layer: 'native',
            finalReserve: inherited,
            error,
          }),
        );
      } catch (retention) {
        throw new AggregateError([error, retention], 'Original initial guard refusal and unspawned retention failed');
      }
      throw error;
    };
    if (originalLoaderAlternatives.some((key) => env[key] !== undefined))
      return refuse('loader-validation', new Error('Original execution loader substitution refused'));
    if (began < policy.originalStartMs || began >= executionDeadline)
      return refuse('deadline-validation', new Error('Original operation deadline exhausted'));
    try {
      signal?.throwIfAborted();
    } catch (error) {
      return refuse('cancellation', error);
    }
    try {
      await assertOriginal();
    } catch (error) {
      return refuse('initial-input-guard', error);
    }
    const directory = await lstat7(cwd);
    if (
      !directory.isDirectory() ||
      directory.isSymbolicLink() ||
      directory.uid !== process.getuid?.() ||
      (directory.mode & 63) !== 0 ||
      !args.length ||
      args.some((arg) => typeof arg !== 'string' || arg.includes('\x00'))
    )
      throw new Error('Original private command workspace and exact arguments required');
    const python = await pinned(policy.python);
    let executable;
    try {
      executable = await pinned(policy.executable);
    } catch (error) {
      python.close();
      throw error;
    }
    const root = join7(cwd, 'executor-diagnostics', randomUUID4());
    await mkdir4(root, { recursive: true, mode: 448 });
    const script = join7(root, 'gate.py');
    const bootstrap = join7(root, 'bootstrap.json');
    await writeFile3(script, signalFreeBootstrapSource, { flag: 'wx', mode: 256 });
    const generatedBindings = {};
    const gate = await owned(script);
    if (gate.binding.sha256 !== hash4(Buffer.from(signalFreeBootstrapSource)))
      throw new Error('Original generated gate bytes changed before admission');
    generatedBindings.gate = gate.binding;
    if (stdin) {
      const source = await owned(stdin.path, 16 * 1024 * 1024);
      assertSameOriginalInput(stdin, source.binding);
      if ((BigInt(source.binding.expectedIdentity?.mode ?? '-1') & 0o777n) !== 0o400n)
        throw new Error('Original command stdin must be a read-only owned file');
      generatedBindings.stdin = source.binding;
      const metadata = JSON.stringify(stdin);
      const path = `${bootstrap}.stdin-binding.json`;
      await writeFile3(path, metadata, { flag: 'wx', mode: 256 });
      const control = await owned(path);
      if (control.binding.sha256 !== hash4(Buffer.from(metadata)))
        throw new Error('Original stdin metadata bytes changed before admission');
      generatedBindings.stdinControl = control.binding;
    }
    const stdoutPath = join7(root, 'stdout.private');
    const stderrPath = join7(root, 'stderr.private');
    const stdout = await open5(
      stdoutPath,
      constants5.O_CREAT | constants5.O_EXCL | constants5.O_WRONLY | constants5.O_NOFOLLOW,
      384,
    );
    const stderr = await open5(
      stderrPath,
      constants5.O_CREAT | constants5.O_EXCL | constants5.O_WRONLY | constants5.O_NOFOLLOW,
      384,
    );
    const outIdentity = await stdout.stat({ bigint: true });
    const errIdentity = await stderr.stat({ bigint: true });
    const lock = join7(cwd, lockName);
    let release;
    let child;
    let submitted = false;
    let originalIdentity;
    let reason;
    let inputFailureEvidence;
    let inputFailureObserved = false;
    const inputPersistenceErrors = [];
    let finalStarted;
    let actualExitCode = null;
    let groupClosed = false;
    let captureClosed = false;
    let finalCaptureActive = false;
    let captureStartup;
    let originalOutput;
    const fail = (value) => {
      if (!reason) reason = value;
      finalStarted ??= now();
    };
    const startupEvidence = [];
    const startupPersistenceErrors = [];
    const startupFields = () =>
      startupEvidence.length ? { startupFailureEvidence: Object.freeze([...startupEvidence]) } : {};
    const retainStartupFailure = async (phase, error) => {
      fail('startup');
      const path = join7(root, `startup-${phase}-failure.private.json`);
      const raw = JSON.stringify({
        schemaVersion: 1,
        kind: 'original-executor-startup-failure',
        phase,
        identity: originalIdentity,
        pid: child?.pid,
        originalStartMs: policy.originalStartMs,
        originalDeadlineMs: policy.originalDeadlineMs,
        invocationStartedMs: began,
        finalStartedMs: finalStarted,
        observedMs: now(),
        error:
          error instanceof Error
            ? { name: error.name, message: error.message, stack: error.stack }
            : { type: typeof error, value: typeof error === 'string' ? error : undefined },
        signalsSent: false,
      });
      try {
        await writeFile3(path, raw, { mode: 256, flag: 'wx' });
        startupEvidence.push(Object.freeze({ schemaVersion: 1, phase, path, sha256: hash4(Buffer.from(raw)) }));
      } catch (persistenceError) {
        startupPersistenceErrors.push(
          new AggregateError([error, persistenceError], 'Original startup failure and persistence unresolved'),
        );
      }
    };
    const retainInputFailure = async (phase, error) => {
      fail('input-changed');
      if (inputFailureObserved) return;
      inputFailureObserved = true;
      const path = join7(root, 'input-failure.private.json');
      const raw = JSON.stringify({
        schemaVersion: 1,
        kind: 'original-executor-input-failure',
        phase,
        identity: originalIdentity,
        pid: child?.pid,
        originalStartMs: policy.originalStartMs,
        originalDeadlineMs: policy.originalDeadlineMs,
        invocationStartedMs: began,
        finalStartedMs: finalStarted,
        observedMs: now(),
        error:
          error instanceof Error
            ? { name: error.name, message: error.message, stack: error.stack }
            : { type: typeof error, value: typeof error === 'string' ? error : undefined },
        signalsSent: false,
      });
      try {
        await writeFile3(path, raw, { mode: 256, flag: 'wx' });
        inputFailureEvidence = Object.freeze({ schemaVersion: 1, path, sha256: hash4(Buffer.from(raw)) });
      } catch (persistenceError) {
        inputPersistenceErrors.push(
          new AggregateError([error, persistenceError], 'Original input failure and persistence unresolved'),
        );
      }
    };
    const check = async () => {
      if (signal?.aborted) fail('cancelled');
      if (now() >= Math.min(began + timeout, executionDeadline)) fail('deadline');
      let inputPhase = 'python-executable-check';
      try {
        await python.require();
        inputPhase = 'command-executable-check';
        await executable.require();
        inputPhase = 'original-input-check';
        await assertOriginalIdentity();
      } catch (error) {
        await retainInputFailure(inputPhase, error);
      }
      for (const [path, original] of [
        [stdoutPath, outIdentity],
        [stderrPath, errIdentity],
      ]) {
        let current;
        try {
          current = await lstat7(path, { bigint: true });
        } catch (error) {
          await retainInputFailure(path === stdoutPath ? 'stdout-path-inspection' : 'stderr-path-inspection', error);
          continue;
        }
        if (
          current.ino !== original.ino ||
          current.dev !== original.dev ||
          current.uid !== original.uid ||
          current.nlink !== 1n
        )
          await retainInputFailure(
            path === stdoutPath ? 'stdout-identity-check' : 'stderr-identity-check',
            new Error('Original output file identity changed'),
          );
        if (current.size > maximum) fail('output-limit');
      }
    };
    try {
      generatedInputs = await monitorOriginalInputs(generatedBindings);
      await generatedInputs.assertOriginal();
      const nativeStartupStartedMs = now();
      child = Bun.spawn([policy.python.path, '-I', '-B', script, bootstrap, policy.executable.path, ...args], {
        cwd,
        env: { ...env },
        stdin: 'pipe',
        stdout: stdout.fd,
        stderr: stderr.fd,
      });
      const childDone = child.exited.then((code) => {
        actualExitCode = code;
      });
      const startupDeadline = Math.min(nativeStartupStartedMs + startup, began + timeout, executionDeadline);
      while (!(await Bun.file(bootstrap).exists()) && actualExitCode === null && !reason) {
        await check();
        if (now() >= startupDeadline) fail('startup');
        await pause();
      }
      if (!reason && actualExitCode === null) {
        const evidence = JSON.parse(await readFile4(bootstrap, 'utf8'));
        if (stdin) {
          const snapshot = evidence.stdin;
          if (
            snapshot?.schemaVersion !== 1 ||
            snapshot.kind !== 'sealed-original-file-stdin' ||
            snapshot.path !== stdin.path ||
            snapshot.sha256 !== stdin.sha256 ||
            snapshot.bytes !== Number(stdin.expectedIdentity?.size) ||
            snapshot.sealed !== true ||
            !Number.isSafeInteger(snapshot.snapshotFd) ||
            snapshot.snapshotFd < 3 ||
            !/^\d+$/.test(snapshot.dev) ||
            !/^\d+$/.test(snapshot.ino)
          )
            throw new Error('Original stdin snapshot admission differs');
          const descriptor = `/proc/${child.pid}/fd/${snapshot.snapshotFd}`;
          const metadata = await stat2(descriptor, { bigint: true });
          if (
            (await readlink(descriptor)) !== '/memfd:xcsh-original-stdin (deleted)' ||
            metadata.dev.toString() !== snapshot.dev ||
            metadata.ino.toString() !== snapshot.ino ||
            metadata.uid !== BigInt(process.getuid?.() ?? -1) ||
            metadata.size !== BigInt(snapshot.bytes) ||
            hash4(await readFile4(descriptor)) !== stdin.sha256
          )
            throw new Error('Original stdin descriptor or sealed bytes differ');
          stdinSnapshot = Object.freeze({ ...snapshot });
        } else if (evidence.stdin !== undefined) throw new Error('Unexpected original command stdin snapshot');
        const raw = await readFile4(`/proc/${child.pid}/stat`, 'utf8');
        const fields = raw
          .slice(raw.lastIndexOf(') ') + 2)
          .trim()
          .split(/\s+/);
        if (
          evidence.pid !== child.pid ||
          evidence.group !== child.pid ||
          evidence.ppid !== process.pid ||
          evidence.pythonSha256 !== policy.python.sha256 ||
          evidence.start !== fields[19] ||
          evidence.boot !== (await readFile4('/proc/sys/kernel/random/boot_id', 'utf8')).trim() ||
          !Number.isSafeInteger(evidence.monotonicMs) ||
          evidence.monotonicMs > now() ||
          now() - evidence.monotonicMs >= 15000
        )
          fail('startup');
        else {
          originalIdentity = Object.freeze({
            pid: evidence.pid,
            group: evidence.group,
            start: evidence.start,
            boot: evidence.boot,
          });
          release = await acquireProcessLock(lock, child.pid, { trackProcessGroup: true });
          await check();
          if (now() >= startupDeadline) fail('startup');
          if (!reason && beforeRelease) {
            captureStartup = Promise.resolve()
              .then(async () => {
                if (!originalIdentity) throw new Error('Original execution identity unavailable');
                originalOutput = await bindOriginalExecutionOutput({
                  directory: cwd,
                  identity: originalIdentity,
                  stdout: { path: stdoutPath, writer: stdout },
                  stderr: { path: stderrPath, writer: stderr },
                  maximum,
                  assertInputs: async () => {
                    await python.require();
                    await executable.require();
                    if (finalCaptureActive && policy.assertFinalInputs) {
                      await generatedInputs?.assertOriginal();
                      if (reserve) await assertFinalReaderReserve(reserve);
                      await policy.assertFinalInputs();
                      if (reserve) await assertFinalReaderReserve(reserve);
                    } else if (policy.assertOriginalIdentity) {
                      await assertOriginalIdentity();
                    } else await assertOriginal();
                    const readerDeadline =
                      inherited?.finalDeadlineMs ??
                      (finalStarted === undefined ? executionDeadline : finalStarted + 300000);
                    if (now() >= readerDeadline) throw new Error('Original output capture deadline exhausted');
                  },
                  originalGroupClosed: async () => {
                    if (actualExitCode === null) return false;
                    try {
                      await assertExecutorGroupClosed(lock);
                      return true;
                    } catch (error) {
                      if (error instanceof Error && error.message === 'Original executor process group remains live')
                        return false;
                      throw error;
                    }
                  },
                });
                const admission = Object.freeze({
                  ...(stdinSnapshot ? { stdin: stdinSnapshot } : {}),
                  output: originalOutput.output,
                  directory: cwd,
                  args: Object.freeze([...args]),
                  identity: Object.freeze({
                    pid: evidence.pid,
                    group: evidence.group,
                    start: evidence.start,
                    boot: evidence.boot,
                  }),
                  stdoutPath,
                  stderrPath,
                  originalStartMs: policy.originalStartMs,
                  originalDeadlineMs: policy.originalDeadlineMs,
                  startupDeadlineMs: startupDeadline,
                });
                await beforeRelease(admission);
              })
              .catch(async (error) => {
                await retainStartupFailure('callback', error);
                throw error;
              });
            const startupDeadlineError = new Error('Original capture startup deadline exhausted');
            let startupTimer;
            try {
              await Promise.race([
                captureStartup,
                new Promise((_resolve, reject) => {
                  startupTimer = setTimeout(() => reject(startupDeadlineError), Math.max(0, startupDeadline - now()));
                }),
              ]);
            } catch (error) {
              fail('startup');
              if (error === startupDeadlineError) await retainStartupFailure('deadline', error);
            } finally {
              if (startupTimer) clearTimeout(startupTimer);
            }
            await check();
            if (now() >= startupDeadline || actualExitCode !== null) fail('startup');
          }
        }
      } else if (!reason) fail('startup');
      if (!reason && policy.assertOriginalIdentity) {
        try {
          await assertOriginal();
        } catch (error) {
          await retainInputFailure('release-original-input-check', error);
        }
        await check();
        if (now() >= startupDeadline || actualExitCode !== null) fail('startup');
      }
      if (!reason) {
        await writeFile3(
          join7(root, 'submission.private.json'),
          JSON.stringify({
            schemaVersion: 1,
            pid: child.pid,
            originalStartMs: policy.originalStartMs,
            originalDeadlineMs: policy.originalDeadlineMs,
            args,
            executable: policy.executable,
            ...(stdinSnapshot ? { stdin: stdinSnapshot } : {}),
          }),
          { mode: 256, flag: 'wx' },
        );
        submitted = true;
        child.stdin?.write(`go
`);
        await child.stdin?.flush();
      }
      await child.stdin?.end();
      while (actualExitCode === null && !reason) {
        await check();
        if (finalStarted !== undefined && now() >= finalStarted + 300000) break;
        await pause();
      }
      if (actualExitCode !== null) await childDone;
      finalStarted ??= now();
      await check();
      if (release && actualExitCode !== null) {
        try {
          await assertExecutorGroupClosed(lock);
          groupClosed = true;
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'Original executor process group remains live')
            await retainInputFailure('original-group-closure', error);
        }
      } else if (!release && actualExitCode !== null) groupClosed = true;
      const capture = {
        ...startupFields(),
        ...(stdinSnapshot ? { stdin: stdinSnapshot } : {}),
        invocationStartedMs: began,
        finalStartedMs: inherited?.finalStartedMs ?? finalStarted,
        finalDeadlineMs: inherited?.finalDeadlineMs ?? finalStarted + 300000,
        ...(inherited ? { inheritedReaderReserve: inherited } : {}),
        originalDeadlineMs: policy.originalDeadlineMs,
        finishedMs: now(),
        stdoutPath,
        stderrPath,
        pid: child.pid,
        identity: originalIdentity,
        submitted,
        actualExitCode,
        originalGroupClosed: groupClosed,
        signalsSent: false,
        reason,
        ...(inputFailureEvidence ? { inputFailureEvidence } : {}),
      };
      const finalErrors = [];
      try {
        await writeFile3(join7(root, 'final.private.json'), JSON.stringify(capture), { mode: 256, flag: 'wx' });
      } catch (error) {
        finalErrors.push(error);
      }
      let captureTimer;
      try {
        await Promise.race([
          (async () => {
            await captureStartup?.catch(() => {
              return;
            });
            if (now() >= capture.finalDeadlineMs) throw new Error('Original final capture deadline exhausted');
            const retainFinalCheck = async () => {
              try {
                await generatedInputs?.assertOriginal();
                await policy.assertFinalInputs?.();
              } catch (error) {
                finalErrors.push(error);
              }
            };
            await retainFinalCheck();
            try {
              finalCaptureActive = true;
              await policy.finalCapture(Object.freeze({ ...capture, ...startupFields() }));
            } finally {
              finalCaptureActive = false;
              await retainFinalCheck();
            }
          })(),
          new Promise((_resolve, reject) => {
            captureTimer = setTimeout(
              () => reject(new Error('Original final capture deadline exhausted')),
              Math.max(0, capture.finalDeadlineMs - now()),
            );
          }),
        ]);
        captureClosed = finalErrors.length === 0;
      } catch (error) {
        finalErrors.push(error);
      } finally {
        if (captureTimer) clearTimeout(captureTimer);
      }
      while (!groupClosed && now() < capture.finalDeadlineMs) {
        await check();
        if (actualExitCode !== null) {
          await childDone;
          if (release) {
            try {
              await assertExecutorGroupClosed(lock);
              groupClosed = true;
            } catch (error) {
              if (!(error instanceof Error) || error.message !== 'Original executor process group remains live') {
                finalErrors.push(error);
                break;
              }
            }
          } else groupClosed = true;
        }
        if (!groupClosed) await pause();
      }
      try {
        await writeFile3(
          join7(root, 'completion.private.json'),
          JSON.stringify({
            ...capture,
            ...startupFields(),
            finishedMs: now(),
            actualExitCode,
            originalGroupClosed: groupClosed,
            captureClosed,
            reason,
            ...(inputFailureEvidence ? { inputFailureEvidence } : {}),
          }),
          { mode: 256, flag: 'wx' },
        );
      } catch (error) {
        finalErrors.push(error);
      }
      finalErrors.push(...inputPersistenceErrors, ...startupPersistenceErrors);
      if (!groupClosed || actualExitCode === null) {
        const closureError = new Error('Original executor closure unresolved; lock remains held');
        if (finalErrors.length)
          throw new AggregateError([...finalErrors, closureError], 'Original final capture evidence unresolved');
        throw closureError;
      }
      if (finalErrors.length === 1) throw finalErrors[0];
      if (finalErrors.length) throw new AggregateError(finalErrors, 'Original final capture evidence unresolved');
      if (release) {
        await release();
        release = undefined;
      }
      if (reason) return { code: 1, stdout: '', failureCategory: 'unknown' };
      const stderrBytes = await readFile4(stderrPath);
      const categories = new Set(terraformFailureCategories(stderrBytes.toString('utf8')));
      const category = categories.size === 1 ? [...categories][0] : 'unknown';
      return {
        code: actualExitCode,
        stdout: await readFile4(stdoutPath, 'utf8'),
        ...(actualExitCode ? { failureCategory: category } : {}),
      };
    } catch (error) {
      const failures = [error];
      if (child && !submitted && actualExitCode === null) {
        try {
          await child.stdin.end();
        } catch (closureError) {
          failures.push(closureError);
        }
      }
      if (release) {
        try {
          await writeFile3(
            join7(lock, 'capture-unresolved.json'),
            JSON.stringify({
              schemaVersion: 1,
              pid: child?.pid,
              originalStartMs: policy.originalStartMs,
              originalDeadlineMs: policy.originalDeadlineMs,
              finalStartedMs: finalStarted,
              errorType: error instanceof Error ? error.name : 'unknown',
            }),
            { mode: 256, flag: 'wx' },
          );
        } catch (persistenceError) {
          failures.push(persistenceError);
        }
      }
      if (failures.length > 1) throw new AggregateError(failures, 'Original executor evidence unresolved');
      throw error;
    } finally {
      await originalOutput?.close();
      await stdout.close();
      await stderr.close();
      generatedInputs?.close();
      python.close();
      executable.close();
    }
  };
  unspawnedExecutors.set(execute, unspawned);
  return execute;
}
var unspawnedExecutors,
  hash4 = (value) => createHash9('sha256').update(value).digest('hex'),
  now,
  pause = () => Bun.sleep(25),
  signalFreeBootstrapSource = `import fcntl,hashlib,json,os,stat,sys,time
import psutil
# Stable Linux UAPI: linux/fcntl.h, F_LINUX_SPECIFIC_BASE (1024) + 9/+10.
LINUX_F_ADD_SEALS=1033
LINUX_F_GET_SEALS=1034
LINUX_ALL_INPUT_SEALS=0x0001|0x0002|0x0004|0x0008
os.umask(0o077)
os.setsid()
pid=os.getpid()
raw=open('/proc/self/stat').read()
fields=raw[raw.rfind(')')+2:].split()
boot=open('/proc/sys/kernel/random/boot_id').read().strip()
process=psutil.Process(pid)
exe=os.readlink('/proc/self/exe')
ticks=os.sysconf('SC_CLK_TCK')
btime=int(next(line.split()[1] for line in open('/proc/stat') if line.startswith('btime ')))
birth=btime+int(fields[19])/ticks
if process.pid!=pid or process.ppid()!=int(fields[1]) or process.uids().real!=os.getuid() or abs(process.create_time()-birth)>1/ticks:
 raise RuntimeError('Independent original process identity differs')
snapshot_fd=None
stdin_value=None
stdin_spec=sys.argv[1]+'.stdin-binding.json'
if os.path.lexists(stdin_spec):
 meta=os.lstat(stdin_spec)
 if not stat.S_ISREG(meta.st_mode) or meta.st_uid!=os.getuid() or meta.st_nlink!=1 or meta.st_mode&0o777!=0o400 or not 0<meta.st_size<=65536:
  raise RuntimeError('Original stdin metadata ownership differs')
 with open(stdin_spec,'rb') as source:
  binding=json.load(source)
 path=binding['path']
 expected=binding['expectedIdentity']
 parent_expected=binding['expectedParentIdentity']
 if not os.path.isabs(path) or os.path.realpath(path)!=path:
  raise RuntimeError('Canonical original stdin file required')
 parent=os.stat(os.path.dirname(path))
 if any(str(getattr(parent,'st_'+key))!=parent_expected[key] for key in ('dev','ino','uid','mode')):
  raise RuntimeError('Original stdin parent differs')
 source_fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  source_stat=os.fstat(source_fd)
  def same_source(value):
   fields={'dev':value.st_dev,'ino':value.st_ino,'uid':value.st_uid,'nlink':value.st_nlink,'mode':value.st_mode,'size':value.st_size,'mtimeNs':value.st_mtime_ns,'ctimeNs':value.st_ctime_ns}
   return all(str(fields[key])==expected[key] for key in fields)
  if not stat.S_ISREG(source_stat.st_mode) or source_stat.st_uid!=os.getuid() or source_stat.st_nlink!=1 or source_stat.st_mode&0o777!=0o400 or not 0<source_stat.st_size<=16777216 or not same_source(source_stat):
   raise RuntimeError('Original stdin file identity differs')
  snapshot_fd=os.memfd_create('xcsh-original-stdin',os.MFD_CLOEXEC|os.MFD_ALLOW_SEALING)
  digest=hashlib.sha256()
  total=0
  while chunk:=os.read(source_fd,65536):
   total+=len(chunk)
   if total>16777216: raise RuntimeError('Original stdin snapshot exceeds bound')
   digest.update(chunk)
   offset=0
   while offset<len(chunk): offset+=os.write(snapshot_fd,chunk[offset:])
  parent_after=os.stat(os.path.dirname(path))
  if total!=source_stat.st_size or digest.hexdigest()!=binding['sha256'] or not same_source(os.fstat(source_fd)) or not same_source(os.lstat(path)) or any(str(getattr(parent_after,'st_'+key))!=parent_expected[key] for key in ('dev','ino','uid','mode')):
   raise RuntimeError('Original stdin bytes or parent changed during snapshot')
  seals=LINUX_ALL_INPUT_SEALS
  fcntl.fcntl(snapshot_fd,LINUX_F_ADD_SEALS,seals)
  if fcntl.fcntl(snapshot_fd,LINUX_F_GET_SEALS)!=seals:
   raise RuntimeError('Original stdin snapshot is not sealed')
  os.lseek(snapshot_fd,0,os.SEEK_SET)
  snapshot_stat=os.fstat(snapshot_fd)
  stdin_value={'schemaVersion':1,'kind':'sealed-original-file-stdin','path':path,'sha256':digest.hexdigest(),'bytes':total,'sealed':True,'snapshotFd':snapshot_fd,'dev':str(snapshot_stat.st_dev),'ino':str(snapshot_stat.st_ino)}
 finally:
  os.close(source_fd)
value={'pid':pid,'group':int(fields[2]),'start':fields[19],'boot':boot,'ppid':int(fields[1]),'pythonSha256':hashlib.sha256(open(exe,'rb').read()).hexdigest(),'sdkCreateTime':process.create_time(),'monotonicMs':time.monotonic_ns()//1000000}
if stdin_value is not None: value['stdin']=stdin_value
partial=sys.argv[1]+'.partial'
with open(partial,'x') as out:
 json.dump(value,out);out.flush();os.fsync(out.fileno())
os.chmod(partial,0o400)
os.link(partial,sys.argv[1])
os.unlink(partial)
if sys.stdin.buffer.readline(4)!=b'go\\n' or sys.stdin.buffer.read(1)!=b'': sys.exit(73)
if snapshot_fd is not None:
 os.dup2(snapshot_fd,0,inheritable=True)
 os.close(snapshot_fd)
os.execve(sys.argv[2],[sys.argv[2],*sys.argv[3:]],dict(os.environ))
`;
var init_signal_free_executor = __esm(() => {
  init_process_lock();
  init_closed_gcp_create_recovery();
  init_failure();
  init_gcp_keyscan_command();
  init_gcp_observer_client_delivery_command();
  init_gcp_observer_ssh_command();
  init_installed_capture_context();
  init_installed_gcp_invocation();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_original_output_stream();
  init_reader_final_reserve();
  init_gcp_observer_client_abi_command();
  init_gcp_observer_client_abi_renewal_command();
  init_gcp_ce_keyscan_command();
  unspawnedExecutors = new WeakMap();
  now = linuxMonotonicMs;
});

// plugins/terraform/src/original-reader-group-closure.ts
import { createHash as createHash10 } from 'node:crypto';
import { basename as basename3, dirname as dirname7, join as join8 } from 'node:path';

function originalAccessReaderPrefix(family, role) {
  if (family === 'ce') {
    if (role === 'wire') return 'gcp-ce-keyscan-captures-';
    if (role === 'trust') return 'gcp-host-trust-readers-';
  } else if (family === 'observer') {
    const prefixes = {
      wire: 'gcp-wire-key-readers-',
      trust: 'gcp-host-trust-readers-',
      peer: 'gcp-observer-peers-',
      delivery: 'gcp-observer-client-captures-',
      abi: 'gcp-observer-abi-captures-',
      renewal: 'gcp-observer-abi-renewal-captures-',
    };
    if (Object.hasOwn(prefixes, role)) return prefixes[role];
  }
  throw new Error('Original access reader family and role required');
}
function assertOriginalAccessReaderStdin(expected, snapshot) {
  if (expected === undefined && snapshot === undefined) return;
  const input = expected;
  const value = snapshot;
  if (
    !input?.expectedIdentity ||
    !value ||
    value.schemaVersion !== 1 ||
    value.kind !== 'sealed-original-file-stdin' ||
    value.sealed !== true ||
    value.path !== input.path ||
    value.sha256 !== input.sha256 ||
    !Number.isSafeInteger(value.bytes) ||
    value.bytes !== Number(input.expectedIdentity.size) ||
    !Number.isSafeInteger(value.snapshotFd) ||
    value.snapshotFd < 0 ||
    typeof value.dev !== 'string' ||
    !/^[0-9]+$/.test(value.dev) ||
    typeof value.ino !== 'string' ||
    !/^[1-9][0-9]*$/.test(value.ino)
  )
    throw new Error('Original access sealed stdin source differs');
}
function sameIdentity(a, b) {
  if (!a || typeof a !== 'object') return false;
  const row = a;
  return (
    Object.keys(row).sort().join(',') === 'boot,group,pid,start' &&
    ['pid', 'group', 'start', 'boot'].every((key) => row[key] === b[key])
  );
}
async function inspectGuestOrigin(witness) {
  const origin = witness.origin;
  if (origin?.kind !== 'original-installed-guest-reader-origin') return;
  if (
    origin.schemaVersion !== 1 ||
    origin.kind !== 'original-installed-guest-reader-origin' ||
    origin.owner?.provider !== 'gcp' ||
    origin.owner.engine !== 'terraform' ||
    Object.keys(origin.owner).sort().join(',') !== 'account,deploymentId,engine,provider,region' ||
    ['account', 'region', 'deploymentId'].some((key) => typeof origin.owner[key] !== 'string' || !origin.owner[key]) ||
    !['before', 'after'].includes(origin.phase) ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(origin.nodeName) ||
    ![origin.instanceId, origin.observerId].every((value) => /^[1-9][0-9]{0,19}$/.test(value)) ||
    ![origin.tokenSha256, origin.ownershipSha256].every((value) => /^[a-f0-9]{64}$/.test(value)) ||
    origin.request?.path !== join8(witness.directory, 'request.private.json') ||
    origin.admission?.path !== join8(witness.directory, 'original-execution.private.json') ||
    !witness.inputs.capture ||
    witness.inputs.capture.path !== join8(witness.directory, 'final-execution.private.json') ||
    [origin.request, origin.admission].some(
      (row) =>
        !row.expectedIdentity || !row.expectedParentIdentity || (Number(row.expectedIdentity.mode) & 511) !== 256,
    )
  )
    throw new Error('Original guest reader source origin required');
  const bindings = { request: origin.request, admission: origin.admission, ...witness.inputs };
  const monitor = await monitorOriginalInputs(bindings);
  try {
    const read = async (binding) => {
      const current = await owned(binding.path, 4 * 1024 * 1024);
      assertSameOriginalInput(binding, current.binding);
      return decodeEvidenceObject(current.bytes);
    };
    const request = await read(origin.request),
      admission = await read(origin.admission);
    const binding = request.binding;
    const inputs = request.inputs;
    const script = inputs?.['script:guest_entrypoint.py'],
      python = inputs?.python;
    const expectedArgs = [
      '-I',
      '-B',
      script?.path,
      '--request',
      origin.request.path,
      '--sha256',
      origin.request.sha256,
    ];
    const before = origin.phase === 'before';
    const deadlines = request.deadlines;
    if (
      request.schemaVersion !== (before ? 1 : 2) ||
      request.kind !== (before ? 'original-gcp-guest-worker' : 'original-gcp-final-guest-worker') ||
      request.originalStartMs !== witness.originalBudget.start ||
      !Array.isArray(deadlines) ||
      deadlines.length !== 2 ||
      (before &&
        (deadlines[0] !== witness.originalBudget.deadline ||
          deadlines[1] !== witness.originalBudget.deadline + 300000)) ||
      (!before && request.originalDeadlineMs !== witness.originalBudget.deadline) ||
      binding?.project !== origin.owner.account ||
      binding?.region !== origin.owner.region ||
      binding?.node_name !== origin.nodeName ||
      binding?.token_node !== origin.nodeName ||
      binding?.instance_id !== origin.instanceId ||
      binding?.observer_id !== origin.observerId ||
      binding?.token_sha256 !== origin.tokenSha256 ||
      binding?.ownership_sha256 !== origin.ownershipSha256 ||
      !script ||
      !python ||
      !/^[a-f0-9]{64}$/.test(script.sha256) ||
      python.sha256 !== witness.pythonSha256 ||
      admission.schemaVersion !== 1 ||
      admission.kind !== 'original-installed-guest-worker-admission' ||
      admission.phase !== origin.phase ||
      !sameOwner3(admission.owner, origin.owner) ||
      admission.requestSha256 !== origin.request.sha256 ||
      !sameIdentity(admission.identity, witness.identity) ||
      JSON.stringify(admission.args) !== JSON.stringify(expectedArgs) ||
      JSON.stringify(admission.budget) !== JSON.stringify(witness.originalBudget)
    )
      throw new Error('Original guest request, actor or ownership source differs');
    const capture = await read(witness.inputs.capture);
    if (!before && (deadlines[0] !== capture.finalDeadlineMs || deadlines[1] !== capture.finalDeadlineMs))
      throw new Error('Original final guest request reserve differs');
    if (witness.inputs.submission) {
      const submission = await read(witness.inputs.submission);
      const executable = submission.executable;
      if (JSON.stringify(submission.args) !== JSON.stringify(expectedArgs) || executable?.path !== python.path)
        throw new Error('Original guest submitted command source differs');
    }
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
async function inspectXcshOrigin(witness) {
  const origin = witness.origin;
  if (origin?.kind !== 'original-installed-xcsh-reader-origin') return;
  if (
    origin.schemaVersion !== 1 ||
    origin.owner?.provider !== 'gcp' ||
    origin.owner.engine !== 'terraform' ||
    Object.keys(origin.owner).sort().join(',') !== 'account,deploymentId,engine,provider,region' ||
    ['account', 'region', 'deploymentId'].some((key) => typeof origin.owner[key] !== 'string' || !origin.owner[key]) ||
    !Number.isSafeInteger(origin.parent?.pid) ||
    origin.parent.pid <= 0 ||
    origin.parent.group !== origin.parent.pid ||
    !/^[1-9][0-9]*$/.test(origin.parent.start) ||
    !/^[a-f0-9-]{36}$/.test(origin.parent.boot) ||
    ![origin.planSha256, origin.providerSha256].every((value) => /^[a-f0-9]{64}$/.test(value)) ||
    dirname7(witness.directory) !== origin.executionDirectory ||
    !basename3(witness.directory).startsWith('xcsh-creation-readers-') ||
    origin.preparedScope?.path !==
      join8(origin.executionDirectory, '.xcsh-original-creation', origin.planSha256, 'scope.json') ||
    origin.request?.path !== join8(witness.directory, 'request.private.json') ||
    origin.admission?.path !== join8(witness.directory, 'original-execution.private.json') ||
    witness.inputs.capture?.path !== join8(witness.directory, 'reader-capture.private.json') ||
    [origin.request, origin.admission, origin.preparedScope].some(
      (row) =>
        !row.expectedIdentity || !row.expectedParentIdentity || (Number(row.expectedIdentity.mode) & 511) !== 256,
    )
  )
    throw new Error('Original xcsh reader source origin required');
  const bindings = {
    request: origin.request,
    admission: origin.admission,
    scope: origin.preparedScope,
    ...witness.inputs,
  };
  const monitor = await monitorOriginalInputs(bindings);
  try {
    const read = async (binding) => {
      const current = await owned(binding.path, 4 * 1024 * 1024);
      assertSameOriginalInput(binding, current.binding);
      return decodeEvidenceObject(current.bytes);
    };
    const request = await read(origin.request),
      admission = await read(origin.admission),
      prepared = await read(origin.preparedScope);
    const scope = request.scope;
    const inputs = request.inputs;
    if (!inputs) throw new Error('Original xcsh request inputs required');
    const executables = request.executables;
    const script = inputs?.['script:xcsh_creation_reader.py'],
      python = inputs?.python;
    const expectedArgs = [
      '-I',
      '-B',
      script?.path,
      '--request',
      origin.request.path,
      '--sha256',
      origin.request.sha256,
    ];
    if (
      request.schemaVersion !== 1 ||
      request.kind !== 'original-xcsh-creation-window' ||
      request.originalStartMs !== witness.originalBudget.start ||
      request.deadlineMs !== witness.originalBudget.deadline ||
      (request.windowMs !== 45000 && request.windowMs !== 7200000 - 300000) ||
      !sameIdentity(request.executor, origin.parent) ||
      !Number.isSafeInteger(request.startupDeadlineMs) ||
      request.startupDeadlineMs <= witness.originalBudget.start ||
      request.startupDeadlineMs > witness.originalBudget.deadline ||
      scope?.path !== origin.preparedScope.path ||
      scope?.sha256 !== origin.preparedScope.sha256 ||
      scope?.planSha256 !== origin.planSha256 ||
      !Array.isArray(scope?.targets) ||
      !scope.targets.length ||
      scope.targets.length > 128 ||
      prepared.schema_version !== 2 ||
      prepared.scope_sha256 !== origin.planSha256 ||
      prepared.directory !== dirname7(origin.preparedScope.path) ||
      prepared.provider_executable_sha256 !== origin.providerSha256 ||
      JSON.stringify(prepared.resources) !== JSON.stringify(scope.targets) ||
      !script ||
      !/^[a-f0-9]{64}$/.test(script.sha256) ||
      !python ||
      python.sha256 !== witness.pythonSha256 ||
      executables?.bootstrap?.path !== python.path ||
      executables.bootstrap.sha256 !== witness.pythonSha256 ||
      executables?.xcsh?.sha256 !== origin.providerSha256 ||
      !Object.entries(inputs).some(
        ([name, row]) =>
          /^registry\.terraform\.io\/f5-sales-demo\/xcsh:terraform-provider-xcsh_v[0-9]+\.[0-9]+\.[0-9]+$/.test(name) &&
          row.path === executables?.xcsh?.path &&
          row.sha256 === origin.providerSha256,
      ) ||
      admission.schemaVersion !== 1 ||
      admission.kind !== 'original-installed-xcsh-reader-admission' ||
      !sameOwner3(admission.owner, origin.owner) ||
      !sameIdentity(admission.parent, origin.parent) ||
      admission.requestSha256 !== origin.request.sha256 ||
      !sameIdentity(admission.identity, witness.identity) ||
      JSON.stringify(admission.args) !== JSON.stringify(expectedArgs) ||
      JSON.stringify(admission.budget) !== JSON.stringify(witness.originalBudget)
    )
      throw new Error('Original xcsh request, parent, scope or actor source differs');
    assertSameOriginalInput(origin.preparedScope, inputs['prepared:scope']);
    if (witness.inputs.submission) {
      const submission = await read(witness.inputs.submission);
      const executable = submission.executable;
      if (JSON.stringify(submission.args) !== JSON.stringify(expectedArgs) || executable?.path !== python.path)
        throw new Error('Original xcsh submitted command source differs');
    }
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
async function inspectAccessOrigin(witness) {
  const origin = witness.origin;
  if (origin?.kind !== 'original-installed-gcp-access-reader-origin') return;
  const prefix = originalAccessReaderPrefix(origin.family, origin.role);
  if (
    origin.schemaVersion !== 1 ||
    origin.owner?.provider !== 'gcp' ||
    origin.owner.engine !== 'terraform' ||
    Object.keys(origin.owner).sort().join(',') !== 'account,deploymentId,engine,provider,region' ||
    ['account', 'region', 'deploymentId'].some((key) => typeof origin.owner[key] !== 'string' || !origin.owner[key]) ||
    !['before', 'after'].includes(origin.phase) ||
    !/^[1-9][0-9]{0,19}$/.test(origin.instanceId) ||
    !Number.isSafeInteger(origin.parent?.pid) ||
    origin.parent.pid <= 0 ||
    origin.parent.group !== origin.parent.pid ||
    !/^[1-9][0-9]*$/.test(origin.parent.start) ||
    origin.parent.boot !== witness.identity.boot ||
    dirname7(witness.directory) !== origin.executionDirectory ||
    !basename3(witness.directory).startsWith(prefix) ||
    origin.request?.path !== join8(witness.directory, 'reader-source.private.json') ||
    witness.inputs.capture?.path !== join8(witness.directory, 'reader-final.private.json') ||
    typeof origin.admissionRecorded !== 'boolean' ||
    origin.admissionRecorded !== !!origin.admission ||
    (origin.admission && origin.admission.path !== join8(witness.directory, 'reader-admission.private.json')) ||
    [origin.request, ...(origin.admission ? [origin.admission] : [])].some(
      (row) =>
        !row.expectedIdentity || !row.expectedParentIdentity || (Number(row.expectedIdentity.mode) & 511) !== 256,
    )
  )
    throw new Error('Original access reader source origin required');
  const monitor = await monitorOriginalInputs({
    request: origin.request,
    ...(origin.admission ? { admission: origin.admission } : {}),
    ...witness.inputs,
  });
  try {
    const read = async (binding) => {
      const file = await owned(binding.path, 1024 * 1024);
      assertSameOriginalInput(binding, file.binding);
      return decodeEvidenceObject(file.bytes);
    };
    const request = await read(origin.request),
      capture = await read(witness.inputs.capture);
    const python = request.python;
    const executable = request.executable;
    if (
      request.schemaVersion !== 1 ||
      request.kind !== 'original-installed-gcp-access-reader-request' ||
      !sameOwner3(request.owner, origin.owner) ||
      !sameIdentity(request.parent, origin.parent) ||
      request.family !== origin.family ||
      request.role !== origin.role ||
      request.phase !== origin.phase ||
      request.instanceId !== origin.instanceId ||
      request.executionDirectory !== origin.executionDirectory ||
      JSON.stringify(request.budget) !== JSON.stringify(witness.originalBudget) ||
      !Array.isArray(request.args) ||
      !request.args.length ||
      request.args.some((arg) => typeof arg !== 'string' || arg.includes('\x00')) ||
      !python ||
      python.sha256 !== witness.pythonSha256 ||
      typeof python.path !== 'string' ||
      !executable ||
      executable.sha256 !== witness.executableSha256 ||
      typeof executable.path !== 'string'
    )
      throw new Error('Original access request ownership, parent or command differs');
    if (origin.admission) {
      const admission = await read(origin.admission);
      if (
        admission.schemaVersion !== 1 ||
        admission.kind !== 'original-installed-gcp-access-reader-admission' ||
        admission.requestSha256 !== origin.request.sha256 ||
        !sameIdentity(admission.identity, witness.identity) ||
        JSON.stringify(admission.args) !== JSON.stringify(request.args) ||
        JSON.stringify(admission.budget) !== JSON.stringify(witness.originalBudget)
      )
        throw new Error('Original access reader admission differs');
      assertOriginalAccessReaderStdin(request.stdin, admission.stdin);
      if (JSON.stringify(capture.stdin) !== JSON.stringify(admission.stdin))
        throw new Error('Original access capture stdin snapshot differs');
    } else if (capture.submitted !== false)
      throw new Error('Unadmitted original access reader cannot have a submission');
    if (witness.inputs.submission) {
      const submission = await read(witness.inputs.submission),
        submitted = submission.executable;
      if (
        JSON.stringify(submission.args) !== JSON.stringify(request.args) ||
        submitted?.path !== executable.path ||
        JSON.stringify(submission.stdin) !== JSON.stringify(capture.stdin)
      )
        throw new Error('Original access submitted command or stdin differs');
      assertOriginalAccessReaderStdin(request.stdin, submission.stdin);
    }
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
async function inspectBootstrapPublisherOrigin(witness) {
  const origin = witness.origin;
  if (origin?.kind !== 'original-bootstrap-publisher-origin') return;
  if (
    origin.schemaVersion !== 1 ||
    origin.owner?.provider !== 'gcp' ||
    origin.owner.engine !== 'terraform' ||
    !/^[a-f0-9]{64}$/.test(origin.planSha256) ||
    !/^[a-f0-9]{32}$/.test(origin.nonce) ||
    witness.directory !== join8(origin.executionDirectory, '.xcsh-original-bootstrap', origin.planSha256) ||
    origin.request?.path !== join8(witness.directory, `publisher-${origin.nonce}-request.json`) ||
    origin.claim?.path !== join8(witness.directory, `claim-${origin.nonce}.json`) ||
    witness.inputs.capture?.path !== join8(witness.directory, `publication-${origin.nonce}.json`) ||
    typeof origin.admissionRecorded !== 'boolean' ||
    origin.admissionRecorded !== !!origin.admission ||
    (origin.admission &&
      origin.admission.path !== join8(witness.directory, `publisher-${origin.nonce}-admission.json`)) ||
    [origin.request, origin.claim, ...(origin.admission ? [origin.admission] : [])].some(
      (row) =>
        !row.expectedIdentity || !row.expectedParentIdentity || (Number(row.expectedIdentity.mode) & 511) !== 256,
    )
  )
    throw new Error('Original bootstrap publisher source origin required');
  const monitor = await monitorOriginalInputs({
    request: origin.request,
    claim: origin.claim,
    ...(origin.admission ? { admission: origin.admission } : {}),
    ...witness.inputs,
  });
  try {
    const read = async (binding) => {
      const file = await owned(binding.path, 1024 * 1024);
      assertSameOriginalInput(binding, file.binding);
      return decodeEvidenceObject(file.bytes);
    };
    const request = await read(origin.request),
      claim = await read(origin.claim),
      capture = await read(witness.inputs.capture);
    const { python, script } = request;
    const args = request.args,
      actor = claim.executor;
    if (
      request.schemaVersion !== 1 ||
      request.kind !== 'original-bootstrap-publisher-request' ||
      !sameOwner3(request.owner, origin.owner) ||
      request.planSha256 !== origin.planSha256 ||
      request.nonce !== origin.nonce ||
      JSON.stringify(request.budget) !== JSON.stringify(witness.originalBudget) ||
      typeof request.grantSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(request.grantSha256) ||
      python?.sha256 !== witness.pythonSha256 ||
      typeof python?.path !== 'string' ||
      typeof script?.path !== 'string' ||
      !Array.isArray(args) ||
      args.length !== 11 ||
      args[0] !== '-I' ||
      args[1] !== '-B' ||
      args[2] !== script.path ||
      args[3] !== witness.directory ||
      typeof args[4] !== 'string' ||
      !new RegExp(`^\\.grant-${origin.nonce}-[a-f0-9]{32}\\.partial$`).test(args[4]) ||
      args[5] !== origin.nonce ||
      args[6] !== request.grantSha256 ||
      args
        .slice(7)
        .some(
          (value, index) => value !== origin.request.expectedParentIdentity?.[['dev', 'ino', 'uid', 'mode'][index]],
        ) ||
      claim.schemaVersion !== 1 ||
      claim.kind !== 'original-gcp-bootstrap-grant-claim' ||
      !sameOwner3(claim.owner, origin.owner) ||
      claim.planSha256 !== origin.planSha256 ||
      claim.nonce !== origin.nonce ||
      claim.originalStartMs !== witness.originalBudget.start ||
      claim.originalDeadlineMs !== witness.originalBudget.deadline ||
      typeof claim.nodeName !== 'string' ||
      !/^[a-z][a-z0-9-]{0,62}$/.test(claim.nodeName) ||
      typeof claim.tokenName !== 'string' ||
      !/^[a-z][a-z0-9-]{0,62}$/.test(claim.tokenName) ||
      typeof claim.jwtSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(claim.jwtSha256) ||
      !actor ||
      !Number.isSafeInteger(actor.pid) ||
      actor.pid <= 0 ||
      actor.group !== actor.pid ||
      actor.boot !== witness.identity.boot ||
      !/^[1-9][0-9]*$/.test(actor.start)
    )
      throw new Error('Original bootstrap publisher request, claim or actor differs');
    assertSameOriginalInput(origin.claim, request.claim);
    if (origin.admission) {
      const admission = await read(origin.admission);
      if (
        admission.schemaVersion !== 1 ||
        admission.kind !== 'original-bootstrap-publisher-admission' ||
        admission.requestSha256 !== origin.request.sha256 ||
        !sameIdentity(admission.identity, witness.identity) ||
        JSON.stringify(admission.args) !== JSON.stringify(args) ||
        JSON.stringify(admission.budget) !== JSON.stringify(witness.originalBudget)
      )
        throw new Error('Original bootstrap publisher admission differs');
    } else if (capture.submitted !== false) throw new Error('Unadmitted bootstrap publisher cannot submit');
    if (witness.inputs.submission) {
      const submitted = await read(witness.inputs.submission),
        executable = submitted.executable;
      if (
        JSON.stringify(submitted.args) !== JSON.stringify(args) ||
        executable?.path !== python.path ||
        submitted.stdin !== undefined
      )
        throw new Error('Original bootstrap publisher submitted command differs');
    }
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
async function inspect(witness) {
  const expected = [
    'bootstrap',
    'completion',
    'gate',
    ...(witness.inputs.submission ? ['submission'] : []),
    ...(witness.inputs.capture ? ['capture'] : []),
  ];
  if (
    witness.schemaVersion !== 1 ||
    witness.kind !== 'original-reader-group-closure' ||
    witness.executionAccepted !== false ||
    witness.physicalGroupAbsent !== true ||
    Object.keys(witness.inputs).sort().join(',') !== expected.sort().join(',') ||
    ![witness.pythonSha256, witness.executableSha256, witness.gateSha256].every((value) =>
      /^[a-f0-9]{64}$/.test(value),
    ) ||
    !Number.isSafeInteger(witness.originalBudget.start) ||
    !Number.isSafeInteger(witness.originalBudget.deadline) ||
    witness.originalBudget.deadline <= witness.originalBudget.start
  )
    throw new Error('Original reader group closure source required');
  if (
    witness.origin &&
    ![
      'original-installed-guest-reader-origin',
      'original-installed-xcsh-reader-origin',
      'original-installed-gcp-access-reader-origin',
      'original-bootstrap-publisher-origin',
    ].includes(witness.origin.kind)
  )
    throw new Error('Unknown original reader source origin');
  const root = dirname7(witness.inputs.completion.path);
  if (
    dirname7(dirname7(root)) !== witness.directory ||
    basename3(dirname7(root)) !== 'executor-diagnostics' ||
    witness.inputs.bootstrap.path !== join8(root, 'bootstrap.json') ||
    witness.inputs.gate.path !== join8(root, 'gate.py') ||
    witness.inputs.completion.path !== join8(root, 'completion.private.json') ||
    (witness.inputs.submission && witness.inputs.submission.path !== join8(root, 'submission.private.json')) ||
    Object.values(witness.inputs).some(
      (row) =>
        !row.expectedIdentity || !row.expectedParentIdentity || (Number(row.expectedIdentity.mode) & 511) !== 256,
    )
  )
    throw new Error('Original reader evidence directory or identity differs');
  const monitor = await monitorOriginalInputs(witness.inputs);
  try {
    const read = async (name) => {
      const expected = witness.inputs[name];
      const current = await owned(expected.path, 1024 * 1024);
      assertSameOriginalInput(expected, current.binding);
      return current;
    };
    const boot = decodeEvidenceObject((await read('bootstrap')).bytes);
    const complete = decodeEvidenceObject((await read('completion')).bytes);
    const gate = await read('gate');
    if (
      ['pid', 'group', 'start', 'boot'].some((key) => boot[key] !== witness.identity[key]) ||
      boot.pythonSha256 !== witness.pythonSha256 ||
      !Number.isSafeInteger(boot.ppid) ||
      boot.ppid < 1 ||
      gate.binding.sha256 !== witness.gateSha256 ||
      !sameIdentity(complete.identity, witness.identity) ||
      complete.pid !== witness.identity.pid ||
      typeof complete.originalGroupClosed !== 'boolean' ||
      complete.originalGroupClosed !== witness.producerReportedClosed ||
      complete.signalsSent !== false ||
      (complete.actualExitCode !== null && !Number.isSafeInteger(complete.actualExitCode)) ||
      complete.originalDeadlineMs !== witness.originalBudget.deadline ||
      typeof complete.captureClosed !== 'boolean' ||
      complete.captureClosed !== witness.captureComplete ||
      complete.stdoutPath !== join8(root, 'stdout.private') ||
      complete.stderrPath !== join8(root, 'stderr.private') ||
      !Number.isSafeInteger(complete.finalStartedMs) ||
      !Number.isSafeInteger(complete.finalDeadlineMs) ||
      complete.finalDeadlineMs - complete.finalStartedMs !== 300000 ||
      !Number.isSafeInteger(complete.finishedMs) ||
      complete.finishedMs < complete.finalStartedMs
    )
      throw new Error('Original bootstrap, completion, actor or reserve differs');
    if (complete.submitted === true) {
      if (!witness.inputs.submission) throw new Error('Original submitted reader evidence missing');
      const submission = decodeEvidenceObject((await read('submission')).bytes);
      const executable = submission.executable;
      if (
        submission.schemaVersion !== 1 ||
        submission.pid !== witness.identity.pid ||
        submission.originalStartMs !== witness.originalBudget.start ||
        submission.originalDeadlineMs !== witness.originalBudget.deadline ||
        executable?.sha256 !== witness.executableSha256
      )
        throw new Error('Original reader submission source differs');
    } else if (complete.submitted !== false) throw new Error('Original reader submission status missing');
    if (witness.inputs.capture) {
      const capture = decodeEvidenceObject((await read('capture')).bytes);
      if (
        !sameIdentity(capture.identity, witness.identity) ||
        capture.pid !== witness.identity.pid ||
        capture.originalDeadlineMs !== witness.originalBudget.deadline ||
        capture.stdoutPath !== complete.stdoutPath ||
        capture.stderrPath !== complete.stderrPath ||
        capture.finalStartedMs !== complete.finalStartedMs ||
        capture.finalDeadlineMs !== complete.finalDeadlineMs
      )
        throw new Error('Original owning reader capture binding differs');
    }
    await inspectGuestOrigin(witness);
    await inspectXcshOrigin(witness);
    await inspectAccessOrigin(witness);
    await inspectBootstrapPublisherOrigin(witness);
    await assertRecordedProcessGroupAbsent(witness.identity);
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
async function assertOriginalReaderGroupClosure(witness) {
  await inspect(structuredClone(witness));
}
async function assertOriginalUnspawnedSource(input, owner) {
  const monitor = await monitorOriginalInputs(input);
  try {
    const read = async (binding) => {
      const file = await owned(binding.path, 1024 * 1024);
      assertSameOriginalInput(binding, file.binding);
      return decodeEvidenceObject(file.bytes);
    };
    const request = await read(input.request),
      evidence = await read(input.evidence);
    const budget = request.budget;
    const python = request.python;
    const expectedExecutable = request.executable ?? request.python;
    const final = evidence.finalReserve;
    if (evidence.schemaVersion === 1 && (evidence.finalReserve !== undefined || request.finalReserve !== undefined))
      throw new Error('Legacy original unspawned source cannot adopt a final reserve');
    if (evidence.schemaVersion === 2) {
      if (
        evidence.executionAccepted !== false ||
        evidence.executionDeadlineMs !== (final?.finalDeadlineMs ?? budget?.deadline)
      )
        throw new Error('Original unspawned execution refusal and deadline differ');
      if (final) {
        if (
          request.kind !== 'original-installed-gcp-access-reader-request' ||
          request.phase !== 'after' ||
          JSON.stringify(request.finalReserve) !== JSON.stringify(final) ||
          JSON.stringify(request.parent) !== JSON.stringify(final.identity) ||
          final.schemaVersion !== 1 ||
          final.kind !== 'original-final-reader-reserve' ||
          final.originalStartMs !== budget?.start ||
          final.originalDeadlineMs !== budget?.deadline ||
          !Number.isSafeInteger(final.finalStartedMs) ||
          !Number.isSafeInteger(final.finalDeadlineMs) ||
          final.finalStartedMs < budget?.start ||
          evidence.invocationStartedMs < final.finalStartedMs ||
          final.finalDeadlineMs - final.finalStartedMs !== 300000 ||
          !Number.isSafeInteger(final.identity?.pid) ||
          final.identity?.pid < 1 ||
          final.identity?.group !== final.identity?.pid ||
          typeof final.identity?.start !== 'string' ||
          !/^[0-9]+$/.test(final.identity.start) ||
          typeof final.identity?.boot !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(final.identity.boot)
        )
          throw new Error('Original unspawned final reserve or parent differs');
        await assertRecordedProcessGroupAbsent({
          pid: final.identity.pid,
          group: final.identity.group,
          boot: final.identity.boot,
          start: final.identity.start,
        });
      } else if (request.finalReserve !== undefined || request.phase === 'after') {
        throw new Error('Original unspawned final reserve is missing');
      }
      if (
        evidence.phase === 'deadline-validation' &&
        evidence.invocationStartedMs >= budget?.start &&
        evidence.invocationStartedMs < evidence.executionDeadlineMs
      )
        throw new Error('Original unspawned deadline refusal does not match its clock');
      if (evidence.phase === 'cancellation' && evidence.cancellationRequested !== true)
        throw new Error('Original unspawned cancellation source required');
      if (
        evidence.phase === 'loader-validation' &&
        (!Array.isArray(evidence.loaderVariables) || !evidence.loaderVariables.length)
      )
        throw new Error('Original unspawned loader source required');
    }
    if (
      request.schemaVersion !== 1 ||
      !['original-bootstrap-publisher-request', 'original-installed-gcp-access-reader-request'].includes(
        request.kind,
      ) ||
      !sameOwner3(request.owner, owner) ||
      !Number.isSafeInteger(budget?.start) ||
      !Number.isSafeInteger(budget?.deadline) ||
      budget?.deadline - budget?.start !== 7200000 ||
      ![1, 2].includes(evidence.schemaVersion) ||
      evidence.kind !== 'original-executor-unspawned' ||
      (evidence.schemaVersion === 1
        ? evidence.phase !== 'initial-input-guard'
        : evidence.layer === 'command'
          ? evidence.phase !== 'owning-command-guard'
          : evidence.layer !== 'native' ||
            !['initial-input-guard', 'loader-validation', 'deadline-validation', 'cancellation'].includes(
              evidence.phase,
            )) ||
      evidence.nativeSpawnInvoked !== false ||
      evidence.commandSubmitted !== false ||
      evidence.signalsSent !== false ||
      evidence.directory !== dirname7(input.request.path) ||
      dirname7(dirname7(dirname7(input.evidence.path))) !== evidence.directory ||
      basename3(dirname7(dirname7(input.evidence.path))) !== 'executor-unspawned' ||
      basename3(input.evidence.path) !== 'source.private.json' ||
      JSON.stringify(evidence.args) !== JSON.stringify(request.args) ||
      evidence.originalStartMs !== budget?.start ||
      evidence.originalDeadlineMs !== budget?.deadline ||
      JSON.stringify(evidence.python) !== JSON.stringify({ path: python?.path, sha256: python?.sha256 }) ||
      JSON.stringify(evidence.executable) !==
        JSON.stringify({
          path: expectedExecutable?.path,
          sha256: expectedExecutable?.sha256,
        }) ||
      evidence.gateSha256 !== createHash10('sha256').update(signalFreeBootstrapSource).digest('hex') ||
      !Number.isSafeInteger(evidence.invocationStartedMs) ||
      evidence.invocationStartedMs < budget?.start ||
      (evidence.invocationStartedMs >= (final?.finalDeadlineMs ?? budget?.deadline) &&
        !(
          evidence.schemaVersion === 2 &&
          ['loader-validation', 'deadline-validation', 'owning-command-guard'].includes(evidence.phase)
        )) ||
      ![input.request, input.evidence].every(
        (binding) =>
          binding.expectedIdentity &&
          binding.expectedParentIdentity &&
          (Number(binding.expectedIdentity.mode) & 511) === 256,
      )
    )
      throw new Error('Original unspawned source request, execution or owner differs');
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
function sameOwner3(a, b) {
  return ['provider', 'engine', 'account', 'region', 'deploymentId'].every((key) => a?.[key] === b[key]);
}
async function assertSourceCoverage(sources, required, owner) {
  if (
    !required.length ||
    new Set(required).size !== required.length ||
    required.some((name) => !/^[a-z][a-z0-9-]{0,63}$/.test(name)) ||
    sources
      .map((row) => row.name)
      .sort()
      .join(',') !== required.slice().sort().join(',')
  )
    throw new Error('Original reader source coverage differs');
  const original = new Map();
  const unspawnedInputs = new Set();
  for (const source of sources) {
    if (source.unspawned !== undefined) {
      if (
        !Array.isArray(source.unspawned) ||
        !Number.isSafeInteger(source.invocationCount) ||
        source.invocationCount !== source.attemptCount + source.unspawned.length ||
        new Set(source.unspawned.map((row) => row.evidence.path)).size !== source.unspawned.length
      )
        throw new Error('Original unspawned invocation coverage incomplete');
      for (const input of source.unspawned) {
        if (unspawnedInputs.has(input.evidence.path))
          throw new Error('Original unspawned invocation attributed to multiple sources');
        unspawnedInputs.add(input.evidence.path);
        await assertOriginalUnspawnedSource(input, owner);
      }
    } else if (source.invocationCount !== undefined && source.invocationCount !== source.attemptCount)
      throw new Error('Original invocation coverage differs');
    if (
      !Number.isSafeInteger(source.attemptCount) ||
      source.attemptCount < 0 ||
      source.attemptCount !== source.witnesses.length
    )
      throw new Error('Original reader attempt coverage incomplete');
    for (const witness of source.witnesses) {
      if (witness.origin && !sameOwner3(witness.origin.owner, owner))
        throw new Error('Original reader set owner differs');
      const id = JSON.stringify(witness.identity),
        value = JSON.stringify(witness);
      const prior = original.get(id);
      if (prior && prior !== value) throw new Error('Original shared reader group evidence differs');
      original.set(id, value);
      await assertOriginalReaderGroupClosure(witness);
    }
  }
}
async function assertOriginalReaderGroupInputs(input) {
  const values = Object.values(input.inputs);
  if (values.length !== 1) throw new Error('One original reader group set required');
  const binding = values[0];
  const monitor = await monitorOriginalInputs(input.inputs);
  try {
    const file = await owned(binding.path, 16 * 1024 * 1024);
    assertSameOriginalInput(binding, file.binding);
    const record = decodeEvidenceObject(file.bytes);
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'original-reader-group-set' ||
      record.executionAccepted !== false ||
      record.guestAcceptanceComplete !== false ||
      !sameOwner3(record.owner, input.owner) ||
      !Array.isArray(record.requiredSources) ||
      !Array.isArray(record.sources) ||
      record.requiredSources.slice().sort().join(',') !== input.requiredSources.slice().sort().join(',')
    )
      throw new Error('Original reader set owner or source coverage differs');
    await assertSourceCoverage(record.sources, input.requiredSources, input.owner);
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}
var init_original_reader_group_closure = __esm(() => {
  init_process_lock();
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_signal_free_executor();
});

// plugins/terraform/src/unsubmitted-gcp-create.ts
import { createHash as createHash11 } from 'node:crypto';
import { lstat as lstat8, realpath as realpath7 } from 'node:fs/promises';
import { join as join9 } from 'node:path';

function receiptName(receipt, reference = false) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    !receipt.changes.length ||
    receipt.changes.some((r) => !Array.isArray(r.actions) || r.actions.join(',') !== 'create') ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256)
  )
    throw new Error('Original resource-only GCP create receipt required');
  return `immutable-gcp-unsubmitted-${reference ? 'reference' : 'create'}-${receipt.planSha256}.json`;
}
function originalParent(binding) {
  const parent = binding.expectedParentIdentity;
  if (!parent) throw new Error('Original source parent identity required');
  return parent;
}
async function assertAbsent(directory, parent, includeRunnerLock = true) {
  const value = await lstat8(directory, { bigint: true });
  if (
    !value.isDirectory() ||
    value.isSymbolicLink() ||
    (await realpath7(directory)) !== directory ||
    ['dev', 'ino', 'uid', 'mode'].some((k) => String(value[k]) !== parent[k])
  )
    throw new Error('Original unsubmitted execution directory changed');
  for (const name of [
    'terraform.tfstate',
    '.terraform-executor-lock',
    ...(includeRunnerLock ? ['.runner-lock'] : []),
  ]) {
    try {
      await lstat8(join9(directory, name));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    throw new Error('Original unsubmitted state or executor lock is no longer absent');
  }
}
async function readUnsubmittedGcpCreateReference(input) {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    { capture, store } = input;
  const name = receiptName(receipt);
  if (
    !capture.readUnsubmittedReference ||
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    receipt.deploymentId !== owner.deploymentId ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash5(deployment.configuration) ||
    receipt.providerLockSha256 !== hash5(deployment.providerLock)
  )
    throw new Error('Original source no-submission capability and receipt required');
  await store.verify();
  await capture.assertIndependentClosure();
  const reference = await capture.readUnsubmittedReference();
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    reference.name !== name ||
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-gcp-unsubmitted-create' ||
    record.nativeExecutorInvoked !== false ||
    record.executionAuthorized !== false ||
    record.publicationQualified !== false ||
    record.executionDirectory !== join9(store.directory, owner.deploymentId) ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    fingerprint(store.owner) !== fingerprint(owner) ||
    fingerprint(record.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original source no-submission receipt or owner differs');
  await capture.assertIndependentClosure();
  await store.verify();
  await store.readImmutableBytes(reference);
  return freeze3(structuredClone(reference));
}
function assertUnsubmittedGcpCreateSource(source, owner, deployment, receipt) {
  const original = recoveredUnsubmitted.get(source);
  if (
    !original ||
    original.owner !== fingerprint(owner) ||
    original.deployment !== fingerprint(deployment) ||
    original.receipt !== fingerprint(receipt)
  )
    throw new Error('Original source-issued no-submission recovery required');
}
async function recoverUnsubmittedGcpCreateSource(input) {
  const store = input.store,
    owner = freeze3(structuredClone(input.owner)),
    deployment = freeze3(structuredClone(input.deployment)),
    receipt = freeze3(structuredClone(input.receipt));
  const directory = join9(store.directory, owner.deploymentId);
  const name = receiptName(receipt),
    publicationName = receiptName(receipt, true);
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.deploymentId !== owner.deploymentId ||
    receipt.deploymentId !== owner.deploymentId ||
    deployment.backendIdentity !== `local:${owner.deploymentId}` ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash5(deployment.configuration) ||
    receipt.providerLockSha256 !== hash5(deployment.providerLock)
  )
    throw new Error('Original no-submission recovery owner or receipt differs');
  await store.verify();
  if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original no-submission recovery owner differs');
  const published = await owned(join9(store.directory, publicationName), 65536);
  if ((Number(published.binding.expectedIdentity.mode) & 511) !== 256)
    throw new Error('Immutable original no-submission publication required');
  const publication = decodeEvidenceObject(published.bytes);
  if (
    publication.schemaVersion !== 1 ||
    publication.kind !== 'original-installed-gcp-unsubmitted-create-reference' ||
    fingerprint(publication.owner) !== fingerprint(owner) ||
    fingerprint(publication.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original no-submission publication owner or receipt differs');
  const reference = publication.reference;
  if (
    reference?.name !== name ||
    (input.expectedReference && fingerprint(reference) !== fingerprint(input.expectedReference))
  )
    throw new Error('Original no-submission reference differs');
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  const originalInputs = record.originalInputs;
  const snapshots = record.snapshots;
  if (
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-gcp-unsubmitted-create' ||
    record.nativeExecutorInvoked !== false ||
    record.executionAuthorized !== false ||
    record.publicationQualified !== false ||
    record.executionDirectory !== directory ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    fingerprint(record.createReceipt) !== fingerprint(receipt) ||
    !originalInputs ||
    !snapshots ||
    fingerprint(Object.keys(originalInputs).sort()) !== fingerprint([...originalFiles].sort()) ||
    fingerprint(Object.keys(snapshots).sort()) !== fingerprint([...originalFiles].sort())
  )
    throw new Error('Original no-submission snapshot coverage differs');
  const parent = originalParent(originalInputs['deployment.json']);
  if (fingerprint(record.state) !== fingerprint({ presence: 'absent', directoryIdentity: parent }))
    throw new Error('Original absent-state descriptor differs');
  const bytes = {};
  for (const name of originalFiles) {
    const ref = snapshots[name],
      binding = originalInputs[name];
    if (
      binding.path !== join9(directory, name) ||
      fingerprint(binding.expectedParentIdentity) !== fingerprint(parent) ||
      ref.name !== `immutable-gcp-unsubmitted-${receipt.planSha256}-${name.replaceAll('.', '_')}.json`
    )
      throw new Error('Original no-submission snapshot path differs');
    bytes[name] = await store.readImmutableBytes(ref);
    if (
      bytes[name].byteLength > (['main.tf.json', 'saved.tfplan'].includes(name) ? 16 * 1024 * 1024 : 65536) ||
      hash5(bytes[name]) !== binding.sha256
    )
      throw new Error('Original no-submission snapshot digest differs');
  }
  const { configuration, providerLock, ...identity } = deployment;
  const manifest = { ...identity, configurationSha256: hash5(configuration), providerLockSha256: hash5(providerLock) };
  const journal = decodeEvidenceObject(bytes['plan-receipt.json']);
  const configurationValue = decodeEvidenceObject(bytes['main.tf.json']);
  const terraform = configurationValue.terraform;
  if (
    fingerprint(decodeEvidenceObject(bytes['deployment.json'])) !== fingerprint(manifest) ||
    hash5(bytes['main.tf.json']) !== receipt.configurationSha256 ||
    hash5(bytes['.terraform.lock.hcl']) !== receipt.providerLockSha256 ||
    hash5(bytes['saved.tfplan']) !== receipt.planSha256 ||
    journal.state !== 'applying' ||
    fingerprint(journal.receipt) !== fingerprint(receipt) ||
    terraform?.backend ||
    terraform?.cloud
  )
    throw new Error('Original consumed no-submission inputs or local backend differ');
  const readerReference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  if (fingerprint(record.readerReference) !== fingerprint(readerReference))
    throw new Error('Original no-submission reader issuance differs');
  const reader = decodeEvidenceObject(await store.readImmutableBytes(readerReference));
  const readers = reader.readerInputs;
  const values = Object.values(readers);
  if (values.length !== 1 || !Array.isArray(reader.executionGroups))
    throw new Error('Original no-submission reader coverage required');
  const readerRecord = decodeEvidenceObject((await owned(values[0].path, 16 * 1024 * 1024)).bytes);
  if (
    !Array.isArray(readerRecord.requiredSources) ||
    !readerRecord.requiredSources.length ||
    readerRecord.requiredSources.some((value) => typeof value !== 'string')
  )
    throw new Error('Original no-submission reader source names required');
  const required = readerRecord.requiredSources;
  const groups = reader.executionGroups;
  const bindings = {
    publication: published.binding,
    reference: reference.binding,
    reader: readerReference.binding,
    ...readers,
    ...Object.fromEntries(Object.entries(snapshots).map(([name, ref]) => [`snapshot:${name}`, ref.binding])),
    ...Object.fromEntries(staticFiles.map((name) => [`current:${name}`, originalInputs[name]])),
  };
  for (const [i, group] of groups.entries()) {
    if (
      Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
      group.inputs.claim.path !== join9(group.directory, 'claim.json') ||
      group.inputs.lifetime.path !== join9(group.directory, 'lifetime.json')
    )
      throw new Error('Original no-submission executor group bindings differ');
    bindings[`group:${i}:claim`] = group.inputs.claim;
    bindings[`group:${i}:lifetime`] = group.inputs.lifetime;
  }
  const monitor = await monitorOriginalInputs(bindings);
  let retired = false,
    refusal;
  const assertOriginal = async () => {
    if (retired) throw new Error('Original no-submission recovery retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original no-submission owner changed');
      await assertAbsent(directory, parent, false);
      for (const group of groups) await assertExecutorProcessGroupAbsent(group.directory);
      await assertOriginalReaderGroupInputs({ inputs: readers, owner, requiredSources: required });
      await store.readImmutableBytes(reference);
      await assertAbsent(directory, parent, false);
      await monitor.assertOriginal();
      if (retired) throw new Error('Original no-submission recovery retired during inspection');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertOriginal();
    const source = Object.freeze({
      executionAuthorized: false,
      owner,
      deployment,
      createReceipt: receipt,
      reference: freeze3(structuredClone(reference)),
      readerReference: freeze3(structuredClone(readerReference)),
      snapshots: freeze3(structuredClone(snapshots)),
      originalInputs: freeze3(structuredClone(originalInputs)),
      assertOriginal,
      close: () => {
        retired = true;
        monitor.close();
      },
    });
    recoveredUnsubmitted.set(source, {
      owner: fingerprint(owner),
      deployment: fingerprint(deployment),
      receipt: fingerprint(receipt),
      directory,
    });
    return source;
  } catch (error) {
    monitor.close();
    throw error;
  }
}
function unsubmittedGcpCreateReferenceName(receipt) {
  return receiptName(receipt, true);
}
var originalFiles,
  staticFiles,
  hash5 = (bytes) => createHash11('sha256').update(bytes).digest('hex'),
  freeze3 = (value) => {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze3);
      Object.freeze(value);
    }
    return value;
  },
  recoveredUnsubmitted;
var init_unsubmitted_gcp_create = __esm(() => {
  init_discovery();
  init_process_lock();
  init_closed_gcp_create_readers();
  init_evidence_json();
  init_installed_reader_input_retention();
  init_installed_runtime();
  init_original_input_monitor();
  init_original_reader_group_closure();
  init_runner();
  originalFiles = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    'saved.tfplan',
    'plan-receipt.json',
  ];
  staticFiles = originalFiles.slice(0, 4);
  recoveredUnsubmitted = new WeakMap();
});

// plugins/terraform/src/runner.ts
import { createHash as createHash12, randomUUID as randomUUID6 } from 'node:crypto';
import {
  chmod as chmod2,
  lstat as lstat9,
  mkdir as mkdir5,
  readFile as readFile5,
  realpath as realpath8,
  rename as rename3,
  rm as rm3,
  writeFile as writeFile4,
} from 'node:fs/promises';
import { dirname as dirname8, isAbsolute as isAbsolute9, join as join10, resolve as resolve7 } from 'node:path';

function freezeOriginalPlan(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeOriginalPlan(child);
    Object.freeze(value);
  }
  return value;
}
function object4(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Terraform JSON object is malformed');
  return value;
}
function decode(value) {
  try {
    return object4(
      JSON.parse(value, (_key, parsed, context) => {
        if (typeof parsed === 'number' && Number.isInteger(parsed) && !Number.isSafeInteger(parsed)) {
          if (!context?.source || !/^-?\d+$/.test(context.source))
            throw new Error('Exact Terraform integer representation unavailable');
          return context.source;
        }
        return parsed;
      }),
    );
  } catch {
    throw new Error('Terraform returned malformed JSON');
  }
}
function canonical3(value) {
  if (Array.isArray(value)) return `[${value.map(canonical3).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical3(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function changeActions(value, output = false) {
  const allowed = output
    ? ['no-op', 'create', 'update', 'delete']
    : ['no-op', 'read', 'create', 'update', 'delete', 'delete,create', 'create,delete'];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.includes(',')) ||
    !allowed.includes(value.join(','))
  )
    throw new Error('Terraform change actions are malformed or unsupported');
  return value;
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
  const action = object4(invocations[0]);
  if (
    action.address !== expected.address ||
    action.type !== expected.type ||
    action.provider_name !== expected.providerName ||
    action.lifecycle_action_trigger !== undefined ||
    Object.keys(object4(action.invoke_action_trigger)).length ||
    !allFalse(action.config_unknown) ||
    !allFalse(action.config_sensitive) ||
    digest2(canonical3(object4(action.config_values))) !== expected.configValuesSha256
  )
    throw new Error('Terraform action identity, trigger or configuration differs');
  return [{ ...expected }];
}
async function privateDirectory(path) {
  await mkdir5(path, { recursive: true, mode: 448 });
  const stat = await lstat9(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (await realpath8(path)) !== path
  )
    throw new Error('Terraform storage ownership is invalid');
  await chmod2(path, 448);
}
async function privateRead(path) {
  const stat = await lstat9(path);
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
  await writeFile4(temporary, JSON.stringify(value), { mode: 384, flag: 'wx' });
  await rename3(temporary, path);
}
async function startTerraformGate(child, acquire, timeoutMs = 15000, killAfterMs = 5000, transition = async () => {}) {
  let stopped = false;
  let failed = false;
  let release;
  let releasing;
  const releaseOnce = () => (releasing ??= release?.());
  let timer;
  const startup = (async () => {
    await transition('identity-pending');
    release = await acquire();
    if (failed) {
      if (stopped) await releaseOnce();
      throw new Error('Terraform executor gate startup deadline exceeded');
    }
    await transition('identity-persisted');
    if (failed) throw new Error('Terraform executor gate startup deadline exceeded');
    child.stdin.write(`go
`);
    await child.stdin.flush();
    await child.stdin.end();
    await transition('gate-released');
    return release;
  })();
  try {
    return await Promise.race([
      startup,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Terraform executor gate startup deadline exceeded')), timeoutMs);
      }),
    ]);
  } catch (error) {
    failed = true;
    try {
      child.kill('SIGKILL');
    } catch {}
    let exitTimer;
    try {
      await Promise.race([
        child.exited,
        new Promise((_, reject) => {
          exitTimer = setTimeout(
            () => reject(new Error('Terraform executor stop unresolved; recovery remains blocked')),
            killAfterMs,
          );
        }),
      ]);
      stopped = true;
      if (release) await releaseOnce();
      await transition('startup-failed-child-exited');
    } finally {
      if (exitTimer) clearTimeout(exitTimer);
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function terraformExecutor(
  limits = {
    timeoutMs: 900000,
    applyTimeoutMs: 3600000,
    maxOutputBytes: 64 * 1024 * 1024,
    killAfterMs: 5000,
    startupTimeoutMs: 15000,
  },
  retainFailure = false,
) {
  return async ({ cwd, args, env, signal }) => {
    signal?.throwIfAborted();
    const child = Bun.spawn(
      [
        '/bin/sh',
        '-c',
        'umask 077; IFS= read -r gate && test "$gate" = go && exec "$@"',
        'ce-terraform',
        'terraform',
        ...args,
      ],
      {
        cwd,
        env,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const invocationId = randomUUID6();
    const transition = async (phase) => {
      if (!retainFailure) return;
      const directory = join10(cwd, 'executor-diagnostics');
      await privateDirectory(directory);
      const claim = await privateRead(join10(cwd, '.terraform-executor-lock', 'claim.json')).then(
        (bytes) => JSON.parse(bytes.toString('utf8')),
        () => {
          return;
        },
      );
      const executable = Bun.which('terraform', { cwd, PATH: env.PATH });
      await persist(join10(directory, `${invocationId}-${phase}.json`), {
        schemaVersion: 1,
        invocationId,
        phase,
        observedAt: new Date().toISOString(),
        pid: child.pid,
        operation: args[0],
        launcher: '/bin/sh',
        executable,
        executableSha256: executable ? digest2(await readFile5(executable)) : undefined,
        executorIdentity: claim?.pid === child.pid ? claim : undefined,
      });
    };
    const releaseExecutor = await startTerraformGate(
      child,
      () => acquireProcessLock(join10(cwd, '.terraform-executor-lock'), child.pid),
      limits.startupTimeoutMs ?? 15000,
      limits.killAfterMs,
      transition,
    );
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
        const directory = join10(cwd, 'failure-diagnostics');
        await privateDirectory(directory);
        await persist(join10(directory, `${randomUUID6()}.json`), {
          schemaVersion: 1,
          observedAt: new Date().toISOString(),
          operation: args[0],
          exitCode: code,
          category: failureCategory,
          stdout,
          stderr,
        });
      }
      return code === 0 ? { code, stdout } : { code, stdout: '', failureCategory };
    } catch {
      stop('Terraform process failed');
      await child.exited;
      throw new Error(failure ?? 'Terraform process failed');
    } finally {
      clearTimeout(timer);
      if (escalation) clearTimeout(escalation);
      signal?.removeEventListener('abort', abort);
      await releaseExecutor?.();
    }
  };
}
function validateResourceSelections(selections) {
  if (
    !selections ||
    typeof selections !== 'object' ||
    Array.isArray(selections) ||
    !Object.keys(selections).length ||
    Object.entries(selections).some(
      ([address, fields]) =>
        !/^(?:data\.)?[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address) ||
        !Array.isArray(fields) ||
        !fields.length ||
        new Set(fields).size !== fields.length ||
        fields.some(
          (field) =>
            typeof field !== 'string' ||
            !/^[a-z][a-z0-9_]*(?:\.(?:[a-z][a-z0-9_]*|0|[1-9][0-9]*))*$/.test(field) ||
            field.split('.').some((part) => ['__proto__', 'constructor', 'prototype'].includes(part)),
        ),
    )
  )
    throw new Error('Explicit root resource addresses and unique fields with explicit paths are required');
}
function projectResourceFields(values, sensitivity, fields) {
  const nonsensitive = (value) =>
    value === undefined ||
    value === false ||
    (value !== null && typeof value === 'object' && Object.values(value).every(nonsensitive));
  const selected = {};
  for (const field of fields) {
    let value = values;
    let marker = sensitivity;
    const parts = field.split('.');
    for (const [index, part] of parts.entries()) {
      if (
        marker === true ||
        !value ||
        typeof value !== 'object' ||
        !Object.hasOwn(value, part) ||
        (Array.isArray(value) && !(part === 'length' && index === parts.length - 1) && !/^(0|[1-9][0-9]*)$/.test(part))
      )
        throw new Error('Terraform resource field is unavailable or sensitive');
      marker =
        Array.isArray(value) && part === 'length'
          ? false
          : marker !== null && typeof marker === 'object'
            ? marker[part]
            : marker;
      value = value[part];
    }
    if (!nonsensitive(marker)) throw new Error('Terraform resource field is unavailable or sensitive');
    selected[field] = value;
  }
  return selected;
}
function projectAppliedStateSnapshot(state, identity, terraformVersion, receipt, selections) {
  const minimalEmptyState =
    Object.keys(state).length === 1 &&
    state.format_version === '1.0' &&
    identity.version === 4 &&
    identity.terraform_version === terraformVersion &&
    Array.isArray(identity.resources) &&
    identity.resources.length === 0 &&
    identity.outputs !== null &&
    typeof identity.outputs === 'object' &&
    !Array.isArray(identity.outputs) &&
    Object.keys(identity.outputs).length === 0;
  if (state.format_version !== '1.0' || (state.terraform_version !== terraformVersion && !minimalEmptyState))
    throw new Error('Terraform state format or version changed');
  const module = object4(object4(state.values ?? {}).root_module ?? {});
  const resources = module.resources ?? [];
  if (!Array.isArray(resources)) throw new Error('Terraform state resource identities unavailable');
  if (
    (Array.isArray(module.child_modules) && module.child_modules.length) ||
    resources
      .map(object4)
      .some((resource) => typeof resource.address !== 'string' || !Object.hasOwn(selections, resource.address))
  )
    throw new Error('Foreign state resource requires reconciliation');
  const result = {};
  for (const [address, fields] of Object.entries(selections)) {
    const reviewed = receipt.changes.filter((change) => change.address === address);
    if (reviewed.length !== 1) throw new Error('Terraform state resource is outside the reviewed plan');
    const matches = resources.map(object4).filter((resource) => resource.address === address);
    if (matches.length > 1) throw new Error('Terraform state resource identity is ambiguous');
    if (!matches.length) {
      result[address] = null;
      continue;
    }
    const resource = matches[0];
    if (
      resource.mode !== (address.startsWith('data.') ? 'data' : 'managed') ||
      resource.type !== reviewed[0].type ||
      resource.type !== address.split('.')[address.startsWith('data.') ? 1 : 0]
    )
      throw new Error('Terraform state resource differs from reviewed identity');
    if (!Object.hasOwn(resource, 'sensitive_values')) throw new Error('Terraform state sensitivity unavailable');
    result[address] = projectResourceFields(object4(resource.values), resource.sensitive_values, fields);
  }
  return result;
}
async function readCaptureCleanupAttemptResourceFields(input, signal) {
  const directory = input.directory;
  const receipt = structuredClone(input.receipt);
  const selections = structuredClone(input.selections);
  const bindings = structuredClone(input.inputs);
  const environment = { ...input.environment };
  const execute = input.execute;
  const closure = input.assertIndependentClosure.bind(input);
  const files = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    'terraform.tfstate',
    'plan-receipt.json',
    'saved.tfplan',
  ];
  const locks = ['claim.json', 'lifetime.json', 'capture-unresolved.json'];
  const required = [...files, ...locks.map((name) => `lock:${name}`)];
  validateResourceSelections(selections);
  if (
    !isAbsolute9(directory) ||
    resolve7(directory) !== directory ||
    execute === executeTerraform ||
    canonical3(Object.keys(bindings).sort()) !== canonical3(required.sort()) ||
    required.some((name) => {
      const expected = name.startsWith('lock:')
        ? join10(directory, '.terraform-executor-lock', name.slice(5))
        : join10(directory, name);
      return (
        bindings[name].path !== expected || !bindings[name].expectedIdentity || !bindings[name].expectedParentIdentity
      );
    }) ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !Array.isArray(receipt.changes) ||
    receipt.changes.length !== Object.keys(selections).length ||
    receipt.changes.some(
      (row) => !row || !Object.hasOwn(selections, row.address) || canonical3(row.actions) !== canonical3(['create']),
    ) ||
    new Set(receipt.changes.map((row) => row.address)).size !== receipt.changes.length
  )
    throw new Error('Exact original read-only capture inspection required');
  const monitor = await monitorOriginalInputs(bindings);
  const assertClosed = async () => {
    signal?.throwIfAborted();
    await monitor.assertOriginal();
    await assertExecutorProcessGroupAbsent(join10(directory, '.terraform-executor-lock'));
    await closure();
    await monitor.assertOriginal();
    signal?.throwIfAborted();
  };
  try {
    await assertClosed();
    const snapshots = new Map();
    for (const name of files) snapshots.set(name, await privateRead(join10(directory, name)));
    const raw = (name) => {
      const value = snapshots.get(name);
      if (!value) throw new Error('Original capture inspection snapshot unavailable');
      return value;
    };
    const manifest = decode(raw('deployment.json').toString());
    const checkpoint = decode(raw('plan-receipt.json').toString());
    const identity = decode(raw('terraform.tfstate').toString());
    if (
      manifest.schemaVersion !== 1 ||
      manifest.engine !== 'terraform' ||
      manifest.deploymentId !== receipt.deploymentId ||
      manifest.backendIdentity !== receipt.backendIdentity ||
      manifest.configurationSha256 !== receipt.configurationSha256 ||
      manifest.providerLockSha256 !== receipt.providerLockSha256 ||
      digest2(raw('main.tf.json')) !== receipt.configurationSha256 ||
      digest2(raw('.terraform.lock.hcl')) !== receipt.providerLockSha256 ||
      digest2(raw('deployment.tfrc')) !== digest2(cliConfig) ||
      digest2(raw('saved.tfplan')) !== receipt.planSha256 ||
      canonical3(checkpoint.receipt) !== canonical3(receipt) ||
      !['applying', 'applied'].includes(String(checkpoint.state)) ||
      identity.version !== 4 ||
      typeof identity.lineage !== 'string' ||
      !identity.lineage.trim() ||
      !Number.isSafeInteger(identity.serial) ||
      identity.serial < 0 ||
      !Array.isArray(identity.resources)
    )
      throw new Error('Original interrupted create or state binding differs');
    const seen = new Set();
    for (const value of identity.resources) {
      const row = object4(value);
      if (row.mode === 'data') continue;
      const address = `${row.type}.${row.name}`;
      if (
        row.mode !== 'managed' ||
        row.module !== undefined ||
        !Object.hasOwn(selections, address) ||
        seen.has(address) ||
        !Array.isArray(row.instances) ||
        row.instances.length !== 1 ||
        object4(row.instances[0]).deposed !== undefined ||
        object4(row.instances[0]).index_key !== undefined
      )
        throw new Error('Original interrupted state resource is ambiguous or foreign');
      seen.add(address);
    }
    await assertClosed();
    const run = async (args) => {
      await assertClosed();
      const result = await execute({ cwd: directory, args, env: environment, signal });
      await assertClosed();
      if (result.code !== 0) throw new Error('Original read-only capture inspection command failed');
      return decode(result.stdout);
    };
    const version = await run(['version', '-json']);
    if (typeof manifest.terraformVersion !== 'string' || version.terraform_version !== manifest.terraformVersion)
      throw new Error('Original capture inspection Terraform version changed');
    let state = await run(['show', '-json', 'terraform.tfstate']);
    if (hasReviewedDataSources(identity, state, Object.keys(selections))) {
      const plan = await run(['show', '-json', 'saved.tfplan']);
      state = projectReviewedDataSources(
        decode(raw('main.tf.json').toString()),
        plan,
        identity,
        state,
        manifest.terraformVersion,
      );
    }
    const resources = projectAppliedStateSnapshot(state, identity, manifest.terraformVersion, receipt, selections);
    await assertClosed();
    return {
      schemaVersion: 1,
      applyState: checkpoint.state,
      planSha256: receipt.planSha256,
      stateSha256: digest2(raw('terraform.tfstate')),
      lineage: identity.lineage,
      serial: identity.serial,
      resources,
    };
  } finally {
    monitor.close();
  }
}
async function verifyEmptyOriginalCaptureCleanup(scope, directory, manifest) {
  const proof = scope.emptyOriginal;
  const owner = object4(manifest);
  const prefix = `${join10(directory, 'capture-cleanup-verification')}/`;
  if (
    !proof ||
    scope.resources.length ||
    scope.verification ||
    proof.schemaVersion !== 1 ||
    proof.kind !== 'original-empty-create-state-verification' ||
    !proof.checkpoint.path.startsWith(prefix) ||
    !proof.savedPlan.path.startsWith(prefix) ||
    dirname8(proof.savedPlan.path) !== dirname8(proof.checkpoint.path) ||
    [proof.checkpoint, proof.savedPlan].some((binding) => (Number(binding.expectedIdentity?.mode) & 511) !== 256)
  )
    throw new Error('Original empty capture verification evidence required');
  const monitor = await monitorOriginalInputs({ checkpoint: proof.checkpoint, savedPlan: proof.savedPlan });
  try {
    const row = decode((await privateRead(proof.checkpoint.path)).toString());
    const receipt = proof.receipt;
    const bytes = await privateRead(join10(directory, 'terraform.tfstate'));
    const state = decode(bytes.toString());
    if (
      !['applying', 'applied'].includes(String(row.state)) ||
      canonical3(row.receipt) !== canonical3(receipt) ||
      receipt.schemaVersion !== 1 ||
      receipt.engine !== 'terraform' ||
      receipt.operation !== undefined ||
      receipt.noChanges !== false ||
      (receipt.actionInvocations !== undefined &&
        (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
      receipt.deploymentId !== scope.deploymentId ||
      receipt.deploymentId !== owner.deploymentId ||
      receipt.backendIdentity !== owner.backendIdentity ||
      receipt.configurationSha256 !== owner.configurationSha256 ||
      receipt.providerLockSha256 !== owner.providerLockSha256 ||
      !Array.isArray(receipt.changes) ||
      !receipt.changes.length ||
      receipt.changes.some((change) => canonical3(change.actions) !== canonical3(['create'])) ||
      digest2(await privateRead(proof.savedPlan.path)) !== receipt.planSha256 ||
      digest2(bytes) !== scope.state.sha256 ||
      state.version !== 4 ||
      state.terraform_version !== owner.terraformVersion ||
      state.lineage !== scope.state.lineage ||
      state.serial !== scope.state.serial ||
      !Array.isArray(state.resources) ||
      state.resources.length !== 0 ||
      !state.outputs ||
      typeof state.outputs !== 'object' ||
      Array.isArray(state.outputs) ||
      Object.keys(state.outputs).length !== 0
    )
      throw new Error('Original empty state, create checkpoint or binary differs');
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}

class TerraformRunner {
  root;
  execute;
  #directory;
  #manifest;
  #busy = false;
  #planSource;
  #cleanup;
  #unsubmitted;
  #cleanupEmpty = false;
  #cleanupMonitor;
  #verificationMonitor;
  constructor(root, execute = executeTerraform, cleanup, planSource, unsubmitted) {
    this.root = root;
    this.execute = execute;
    if (planSource !== undefined && (planSource !== 'gcp-resource-plan-v1' || execute === executeTerraform))
      throw new Error('Trusted versioned owning plan source requires its original executor');
    this.#planSource = planSource === 'gcp-resource-plan-v1';
    if (unsubmitted) {
      assertUnsubmittedGcpCreateSource(
        unsubmitted,
        unsubmitted.owner,
        unsubmitted.deployment,
        unsubmitted.createReceipt,
      );
      if (
        cleanup ||
        execute === executeTerraform ||
        unsubmitted.reference.binding.path !== join10(root, unsubmitted.reference.name)
      )
        throw new Error('Original no-submission verification requires its own local runner and qualified executor');
      this.#unsubmitted = unsubmitted;
    }
    if (!isAbsolute9(root) || resolve7(root) !== root) throw new Error('Terraform storage must be an absolute path');
    if (cleanup) {
      if (
        execute === executeTerraform ||
        !safeId.test(cleanup.deploymentId) ||
        !/^[a-f0-9]{64}$/.test(cleanup.deploymentManifestSha256) ||
        !/^[a-f0-9]{64}$/.test(cleanup.state.sha256) ||
        !cleanup.state.lineage ||
        !Number.isSafeInteger(cleanup.state.serial) ||
        cleanup.state.serial < 0 ||
        (!cleanup.resources.length && !cleanup.emptyOriginal) ||
        new Set(cleanup.resources.map((r) => r.address)).size !== cleanup.resources.length ||
        cleanup.resources.some((r) => !r.address || !r.id) ||
        typeof cleanup.assertIndependentClosure !== 'function' ||
        ['claim.json', 'lifetime.json', 'capture-unresolved.json'].some(
          (name) => !/^[a-f0-9]{64}$/.test(cleanup.retainedLockSha256[name]),
        )
      )
        throw new Error('Reviewed capture-independent cleanup scope and executor required');
      const empty = cleanup.emptyOriginal;
      if (
        empty &&
        (cleanup.resources.length ||
          cleanup.verification ||
          empty.schemaVersion !== 1 ||
          empty.kind !== 'original-empty-create-state-verification')
      )
        throw new Error('Original empty create verification scope required');
      const emptyInputs = empty
        ? freezeAdmittedCaptureInputs({ checkpoint: empty.checkpoint, savedPlan: empty.savedPlan })
        : undefined;
      const verification = cleanup.verification;
      if (
        verification &&
        (verification.schemaVersion !== 1 ||
          verification.kind !== 'applied-destroy-state-verification' ||
          !/^[a-f0-9]{64}$/.test(verification.state?.sha256 ?? '') ||
          verification.state.lineage !== cleanup.state.lineage ||
          !Number.isSafeInteger(verification.state.serial) ||
          verification.state.serial <= cleanup.state.serial)
      )
        throw new Error('Original applied cleanup verification scope required');
      const verificationInput = verification
        ? freezeAdmittedCaptureInputs({ checkpoint: verification.checkpoint }).checkpoint
        : undefined;
      this.#cleanup = Object.freeze({
        ...cleanup,
        state: Object.freeze({ ...cleanup.state }),
        resources: Object.freeze(cleanup.resources.map((r) => Object.freeze({ ...r }))),
        retainedLockInputs: freezeAdmittedCaptureInputs(cleanup.retainedLockInputs),
        retainedLockSha256: Object.freeze({ ...cleanup.retainedLockSha256 }),
        ...(verification && verificationInput
          ? {
              verification: Object.freeze({
                ...verification,
                checkpoint: verificationInput,
                state: Object.freeze({ ...verification.state }),
              }),
            }
          : {}),
        ...(empty && emptyInputs
          ? {
              emptyOriginal: Object.freeze({
                ...empty,
                checkpoint: emptyInputs.checkpoint,
                savedPlan: emptyInputs.savedPlan,
                receipt: freezeOriginalPlan(structuredClone(empty.receipt)),
              }),
            }
          : {}),
        assertIndependentClosure: cleanup.assertIndependentClosure,
      });
    }
  }
  async prepare(deployment) {
    if (this.#unsubmitted) throw new Error('No-submission verification requires original resume only');
    if (this.#cleanup) throw new Error('Capture-independent cleanup cannot prepare a new deployment');
    if (deployment.schemaVersion !== 1 || deployment.engine !== 'terraform' || !safeId.test(deployment.deploymentId))
      throw new Error('Terraform deployment identity or owning engine is unsupported');
    if (deployment.stage !== undefined && !safeId.test(deployment.stage))
      throw new Error('Invalid Terraform stage identity');
    if (!/^\d+\.\d+\.\d+$/.test(deployment.terraformVersion) || !deployment.providerLock.trim())
      throw new Error('Exact Terraform version and provider lock are required');
    const configuration = decode(deployment.configuration);
    if (
      object4(configuration.terraform ?? {}).backend ||
      object4(configuration.terraform ?? {}).cloud ||
      deployment.backendIdentity !==
        `local:${deployment.deploymentId}${deployment.stage ? `:stage:${deployment.stage}` : ''}`
    )
      throw new Error('This runner currently admits isolated local backends only');
    if (
      !deployment.scope.account ||
      !deployment.scope.region ||
      !['aws', 'azure', 'gcp'].includes(deployment.scope.cloud)
    )
      throw new Error('Explicit deployment scope is required');
    await privateDirectory(this.root);
    const directory = join10(this.root, deployment.deploymentId);
    await mkdir5(directory, { mode: 448 });
    const { configuration: source, providerLock, ...identity } = deployment;
    const manifest = { ...identity, configurationSha256: digest2(source), providerLockSha256: digest2(providerLock) };
    await writeFile4(join10(directory, 'main.tf.json'), source, { mode: 384, flag: 'wx' });
    await writeFile4(join10(directory, '.terraform.lock.hcl'), providerLock, { mode: 384, flag: 'wx' });
    await writeFile4(join10(directory, 'deployment.tfrc'), cliConfig, { mode: 384, flag: 'wx' });
    await persist(join10(directory, 'deployment.json'), manifest);
    this.#directory = directory;
    this.#manifest = manifest;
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
      const configuration = await privateRead(join10(directory, 'main.tf.json'));
      if (digest2(configuration) !== expectedSha256) throw new Error('Terraform configuration snapshot changed');
      return configuration.toString();
    });
  }
  async reconcileApplyFromEvidence(receipt, evidenceSha256) {
    if (this.#cleanup) throw new Error('Capture-independent cleanup cannot reconcile creation');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
      if (
        !['applying', 'applied'].includes(String(journal.state)) ||
        canonical3(receipt) !== canonical3(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== manifest.deploymentId ||
        receipt.backendIdentity !== manifest.backendIdentity ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan'))) ||
        !/^[a-f0-9]{64}$/.test(evidenceSha256)
      )
        throw new Error('Terraform interrupted apply evidence differs from the exact saved plan');
      await this.#replacePrivate(
        join10(directory, 'plan-receipt.json'),
        JSON.stringify({ state: 'applied', receipt, reconciledEvidenceSha256: evidenceSha256 }),
      );
    });
  }
  async reviseConfiguration(expectedSha256, configuration) {
    if (this.#cleanup) throw new Error('Capture-independent cleanup cannot revise configuration');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      if (manifest.configurationSha256 !== expectedSha256) throw new Error('Terraform configuration revision is stale');
      this.#validateRevision(configuration, (await privateRead(join10(directory, 'main.tf.json'))).toString());
      const nextSha256 = digest2(configuration);
      if (nextSha256 === expectedSha256) return nextSha256;
      let receipt;
      try {
        receipt = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (receipt?.state === 'applying')
        throw new Error('Reconcile interrupted Terraform apply before revising configuration');
      const transition = {
        previous: manifest,
        next: { ...manifest, configurationSha256: nextSha256 },
        configuration,
        archiveId: randomUUID6(),
      };
      await this.#replacePrivate(join10(directory, 'configuration-transition.json'), JSON.stringify(transition));
      await this.#recoverRevision();
      return nextSha256;
    });
  }
  #validateRevision(configuration, previousConfiguration) {
    const next = decode(configuration);
    const terraform = object4(next.terraform ?? {});
    if (terraform.backend || terraform.cloud) throw new Error('Terraform configuration revision cannot change backend');
    if (previousConfiguration !== undefined) {
      const previous = decode(previousConfiguration);
      for (const key of ['terraform', 'provider'])
        if (canonical3(previous[key] ?? {}) !== canonical3(next[key] ?? {}))
          throw new Error('Terraform configuration revision cannot change provider or execution identity');
    }
  }
  async #replacePrivate(path, content) {
    const temporary = `${path}.${randomUUID6()}.new`;
    await writeFile4(temporary, content, { mode: 384, flag: 'wx' });
    await rename3(temporary, path);
  }
  async #recoverRevision() {
    const { directory } = this.#state();
    let transition;
    try {
      transition = decode((await privateRead(join10(directory, 'configuration-transition.json'))).toString());
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    const previous = object4(transition.previous);
    const next = object4(transition.next);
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
    const owner = decode((await privateRead(join10(directory, 'deployment.json'))).toString());
    const current = await privateRead(join10(directory, 'main.tf.json'));
    if (
      ![canonical3(previous), canonical3(next)].includes(canonical3(owner)) ||
      ![previous.configurationSha256, next.configurationSha256].includes(digest2(current)) ||
      digest2(await privateRead(join10(directory, '.terraform.lock.hcl'))) !== previous.providerLockSha256 ||
      digest2(await privateRead(join10(directory, 'deployment.tfrc'))) !== digest2(cliConfig)
    )
      throw new Error('Terraform configuration transition ownership or inputs changed');
    const archive = join10(directory, 'revisions', transition.archiveId);
    await privateDirectory(archive);
    const archiveFile = async (name, content) => {
      try {
        await writeFile4(join10(archive, name), content, { mode: 384, flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST' || digest2(await privateRead(join10(archive, name))) !== digest2(content))
          throw error;
      }
    };
    if (digest2(current) === previous.configurationSha256) await archiveFile('main.tf.json', current);
    if (digest2(await privateRead(join10(archive, 'main.tf.json'))) !== previous.configurationSha256)
      throw new Error('Previous Terraform configuration archive is missing');
    this.#validateRevision(transition.configuration, (await privateRead(join10(archive, 'main.tf.json'))).toString());
    await archiveFile('deployment.json', Buffer.from(JSON.stringify(previous)));
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        await archiveFile(name, await privateRead(join10(directory, name)));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    await this.#replacePrivate(join10(directory, 'main.tf.json'), transition.configuration);
    await this.#replacePrivate(join10(directory, 'deployment.json'), JSON.stringify(next));
    this.#manifest = next;
    await rm3(join10(directory, 'configuration-transition.json'));
  }
  async resume(deploymentId, expected, configurationMode = 'exact') {
    if (
      this.#unsubmitted &&
      (deploymentId !== this.#unsubmitted.deployment.deploymentId ||
        configurationMode !== 'exact' ||
        (expected && canonical3(expected) !== canonical3(this.#unsubmitted.deployment)))
    )
      throw new Error('Original no-submission deployment and configuration required');
    if (configurationMode === 'current' && !expected) throw new Error('Current configuration resume requires identity');
    if (!safeId.test(deploymentId)) throw new Error('Invalid Terraform deployment identity');
    const directory = join10(this.root, deploymentId);
    await privateDirectory(directory);
    const manifest = decode((await privateRead(join10(directory, 'deployment.json'))).toString());
    if (manifest.schemaVersion !== 1 || manifest.engine !== 'terraform' || manifest.deploymentId !== deploymentId)
      throw new Error('Terraform deployment ownership is invalid');
    this.#directory = directory;
    this.#manifest = manifest;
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
        this.#validateRevision((await privateRead(join10(directory, 'main.tf.json'))).toString(), configuration);
    }
    this.#directory = directory;
    this.#manifest = recoveredManifest;
    await this.#verifyInputs();
  }
  async resumeCompletedCleanupReadOnly(deploymentId) {
    const scope = this.#cleanup;
    if (!scope || scope.deploymentId !== deploymentId || !safeId.test(deploymentId))
      throw new Error('Original completed cleanup inspection scope required');
    const directory = join10(this.root, deploymentId);
    const files = [
      'deployment.json',
      'main.tf.json',
      '.terraform.lock.hcl',
      'deployment.tfrc',
      'terraform.tfstate',
      'plan-receipt.json',
      'saved.tfplan',
    ];
    const snapshots = new Map();
    const inputs = { ...scope.retainedLockInputs };
    for (const name of files) {
      const path = join10(directory, name),
        parent = await lstat9(directory, { bigint: true });
      const first = await lstat9(path, { bigint: true });
      const raw = await privateRead(path);
      const second = await lstat9(path, { bigint: true });
      const identity = (value) =>
        Object.fromEntries(
          ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].map((key) => [key, String(value[key])]),
        );
      if (canonical3(identity(first)) !== canonical3(identity(second)))
        throw new Error('Original cleanup inspection inputs changed');
      snapshots.set(name, raw);
      inputs[`inspection:${name}`] = {
        path,
        sha256: digest2(raw),
        expectedIdentity: identity(second),
        expectedParentIdentity: {
          dev: String(parent.dev),
          ino: String(parent.ino),
          uid: String(parent.uid),
          mode: String(parent.mode),
        },
      };
    }
    if (scope.emptyOriginal) {
      inputs['empty:checkpoint'] = scope.emptyOriginal.checkpoint;
      inputs['empty:savedPlan'] = scope.emptyOriginal.savedPlan;
    }
    const monitor = await monitorOriginalInputs(inputs);
    try {
      await monitor.assertOriginal();
      await assertExecutorProcessGroupAbsent(join10(directory, '.terraform-executor-lock'));
      await scope.assertIndependentClosure();
      const raw = (name) => {
        const value = snapshots.get(name);
        if (!value) throw new Error('Original inspection snapshot missing');
        return value;
      };
      const owner = decode(raw('deployment.json').toString()),
        state = decode(raw('terraform.tfstate').toString());
      const checkpoint = decode(raw('plan-receipt.json').toString()),
        receipt = object4(checkpoint.receipt);
      if (scope.emptyOriginal) await verifyEmptyOriginalCaptureCleanup(scope, directory, owner);
      if (
        digest2(raw('deployment.json')) !== scope.deploymentManifestSha256 ||
        owner.engine !== 'terraform' ||
        owner.deploymentId !== deploymentId ||
        digest2(raw('main.tf.json')) !== owner.configurationSha256 ||
        digest2(raw('.terraform.lock.hcl')) !== owner.providerLockSha256 ||
        digest2(raw('deployment.tfrc')) !== digest2(cliConfig) ||
        state.lineage !== scope.state.lineage ||
        !Number.isSafeInteger(state.serial) ||
        (state.serial <= scope.state.serial && (!scope.emptyOriginal || state.serial !== scope.state.serial)) ||
        !Array.isArray(state.resources) ||
        state.resources.length ||
        checkpoint.state !== 'planned' ||
        receipt.schemaVersion !== 1 ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== deploymentId ||
        receipt.backendIdentity !== owner.backendIdentity ||
        receipt.configurationSha256 !== owner.configurationSha256 ||
        receipt.providerLockSha256 !== owner.providerLockSha256 ||
        receipt.operation !== 'destroy' ||
        receipt.noChanges !== true ||
        !Array.isArray(receipt.changes) ||
        receipt.changes.length ||
        (receipt.actionInvocations !== undefined &&
          (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length)) ||
        receipt.planSha256 !== digest2(raw('saved.tfplan'))
      )
        throw new Error('Original stable empty state and recorded empty destroy plan required');
      await scope.assertIndependentClosure();
      await assertExecutorProcessGroupAbsent(join10(directory, '.terraform-executor-lock'));
      await monitor.assertOriginal();
      return Object.freeze({
        schemaVersion: 1,
        kind: 'completed-cleanup-read-only-resume',
        readOnly: true,
        deploymentId,
        engine: 'terraform',
        stateSha256: digest2(raw('terraform.tfstate')),
        stateSerial: state.serial,
        lineage: state.lineage,
        emptyPlanSha256: receipt.planSha256,
        executorSubmissions: 0,
        originalFailedLocksRetained: true,
      });
    } finally {
      monitor.close();
    }
  }
  #state() {
    if (!this.#directory || !this.#manifest) throw new Error('Prepare or resume the deployment first');
    return { directory: this.#directory, manifest: this.#manifest };
  }
  async #verifyInputs() {
    if (!this.#manifest || !this.#directory) throw new Error('Prepare or resume the deployment first');
    try {
      await lstat9(join10(this.#directory, 'configuration-transition.json'));
      throw new Error('Resume the interrupted Terraform configuration transition before execution');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const owner = decode((await privateRead(join10(this.#directory, 'deployment.json'))).toString());
    if (canonical3(owner) !== canonical3(this.#manifest) || owner.engine !== 'terraform')
      throw new Error('Terraform deployment ownership changed');
    for (const [file, expected] of [
      ['main.tf.json', this.#manifest.configurationSha256],
      ['.terraform.lock.hcl', this.#manifest.providerLockSha256],
      ['deployment.tfrc', digest2(cliConfig)],
    ]) {
      if (digest2(await privateRead(join10(this.#directory, file))) !== expected)
        throw new Error('Terraform configuration or provider lock changed');
    }
  }
  #environment(ambient) {
    const env = Object.fromEntries(Object.entries(ambient).filter(([key]) => !key.startsWith('TF_')));
    return {
      ...env,
      TF_CLI_CONFIG_FILE: join10(this.#state().directory, 'deployment.tfrc'),
      TF_DATA_DIR: join10(this.#state().directory, '.terraform'),
      TF_IN_AUTOMATION: '1',
      TF_INPUT: '0',
      TF_WORKSPACE: 'default',
    };
  }
  async #run(args, env, signal, originalPlanSource) {
    signal?.throwIfAborted();
    if (this.#unsubmitted) {
      if (
        !['version', 'init', 'validate', 'plan', 'show'].includes(args[0]) ||
        (args[0] === 'plan' && !args.includes('-destroy'))
      )
        throw new Error('No-submission verification permits read-only empty destroy commands only');
      await this.#unsubmitted.assertOriginal();
    }
    const result = await this.execute({
      cwd: this.#state().directory,
      args,
      env: this.#environment(env),
      signal,
      ...(originalPlanSource ? { originalPlanSource } : {}),
    });
    await this.#unsubmitted?.assertOriginal();
    if (result.code !== 0) throw new TerraformCommandError(args[0], result.code, result.failureCategory);
    return result.stdout;
  }
  async #exclusive(operation) {
    if (this.#busy) throw new Error('Terraform deployment operation is already running');
    if (!this.#directory) throw new Error('Prepare or resume the deployment first');
    this.#busy = true;
    const lock = join10(this.#directory, '.runner-lock');
    let release;
    try {
      release = await acquireProcessLock(lock);
      if (this.#unsubmitted) await this.#unsubmitted.assertOriginal();
      else if (this.#cleanup) await this.#verifyCaptureCleanup();
      else {
        const executorStopped = await acquireProcessLock(join10(this.#directory, '.terraform-executor-lock'));
        await executorStopped();
      }
      return await operation();
    } finally {
      if (release) await release();
      this.#busy = false;
    }
  }
  async #verifyCaptureCleanup() {
    const scope = this.#cleanup;
    if (!scope || !this.#directory || this.#manifest?.deploymentId !== scope.deploymentId)
      throw new Error('Original cleanup owner differs');
    const directory = this.#directory;
    if (digest2(await privateRead(join10(directory, 'deployment.json'))) !== scope.deploymentManifestSha256)
      throw new Error('Original cleanup manifest changed');
    const lock = join10(directory, '.terraform-executor-lock');
    for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
      if (
        scope.retainedLockInputs[name]?.path !== join10(lock, name) ||
        scope.retainedLockInputs[name]?.sha256 !== scope.retainedLockSha256[name]
      )
        throw new Error('Original retained cleanup lock admission differs');
    this.#cleanupMonitor ??= await monitorOriginalInputs(scope.retainedLockInputs);
    await this.#cleanupMonitor.assertOriginal();
    for (const [name, expected] of Object.entries(scope.retainedLockSha256))
      if (digest2(await privateRead(join10(lock, name))) !== expected)
        throw new Error('Original failed cleanup lock changed');
    await assertExecutorProcessGroupAbsent(lock);
    await scope.assertIndependentClosure();
    const raw = await privateRead(join10(directory, 'terraform.tfstate'));
    const state = decode(raw.toString());
    if (
      state.lineage !== scope.state.lineage ||
      !Number.isSafeInteger(state.serial) ||
      state.serial < scope.state.serial
    )
      throw new Error('Original reviewed cleanup state identity changed');
    if (!Array.isArray(state.resources)) throw new Error('Original cleanup state resources are malformed');
    if (scope.emptyOriginal) {
      await verifyEmptyOriginalCaptureCleanup(scope, directory, this.#manifest);
      this.#cleanupEmpty = true;
    }
    const verification = scope.verification;
    if (verification) {
      if (
        !verification.checkpoint.path.startsWith(`${join10(directory, 'capture-cleanup-verification')}/`) ||
        digest2(raw) !== verification.state.sha256 ||
        state.lineage !== verification.state.lineage ||
        state.serial !== verification.state.serial
      )
        throw new Error('Original empty cleanup verification state differs');
      this.#verificationMonitor ??= await monitorOriginalInputs({ checkpoint: verification.checkpoint });
      await this.#verificationMonitor.assertOriginal();
      const checkpoint = decode((await privateRead(verification.checkpoint.path)).toString());
      const receipt = object4(checkpoint.receipt);
      const changes = receipt.changes;
      if (
        checkpoint.state !== 'applied' ||
        receipt.schemaVersion !== 1 ||
        receipt.engine !== 'terraform' ||
        receipt.operation !== 'destroy' ||
        receipt.noChanges !== false ||
        !/^[a-f0-9]{64}$/.test(String(receipt.planSha256)) ||
        receipt.deploymentId !== scope.deploymentId ||
        receipt.backendIdentity !== this.#manifest.backendIdentity ||
        receipt.configurationSha256 !== this.#manifest.configurationSha256 ||
        receipt.providerLockSha256 !== this.#manifest.providerLockSha256 ||
        !Array.isArray(changes) ||
        !changes.length ||
        changes.some(
          (change) =>
            object4(change).actions === undefined || canonical3(object4(change).actions) !== canonical3(['delete']),
        ) ||
        canonical3(changes.map((change) => object4(change).address).sort()) !==
          canonical3(scope.resources.map((resource) => resource.address).sort())
      )
        throw new Error('Original applied destroy checkpoint required for cleanup verification');
      await this.#verificationMonitor.assertOriginal();
      this.#cleanupEmpty = true;
    }
    const resources = state.resources.map(object4);
    const actual = resources
      .filter((r) => r.mode === 'managed')
      .flatMap((r) => {
        if (typeof r.type !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.instances))
          throw new Error('Original cleanup state resource malformed');
        return r.instances.map((instance) => {
          const row = object4(instance),
            attributes = object4(row.attributes);
          const prefix = typeof r.module === 'string' ? `${r.module}.` : '';
          const suffix = row.index_key === undefined ? '' : `[${JSON.stringify(row.index_key)}]`;
          return { address: `${prefix}${r.type}.${r.name}${suffix}`, id: attributes.id };
        });
      });
    if (this.#cleanupEmpty) {
      if (actual.length) throw new Error('Owned cleanup resources remain');
    } else if (
      digest2(raw) !== scope.state.sha256 ||
      canonical3(actual.sort((a, b) => a.address.localeCompare(b.address))) !==
        canonical3([...scope.resources].sort((a, b) => a.address.localeCompare(b.address)))
    )
      throw new Error('Original reviewed cleanup state or owned resources changed');
    await assertExecutorProcessGroupAbsent(lock);
    await scope.assertIndependentClosure();
  }
  async readStateIdentity() {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const state = await privateRead(join10(this.#state().directory, 'terraform.tfstate'));
      const value = decode(state.toString());
      if (
        typeof value.lineage !== 'string' ||
        !value.lineage.trim() ||
        !Number.isSafeInteger(value.serial) ||
        value.serial < 0
      )
        throw new Error('Stable Terraform state identity unavailable');
      return { sha256: digest2(state), lineage: value.lineage, serial: value.serial };
    });
  }
  async #archivePlanAttempt() {
    const { directory } = this.#state();
    const files = new Map();
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        files.set(name, await privateRead(join10(directory, name)));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (!files.size) return;
    for (const name of ['main.tf.json', 'deployment.json', '.terraform.lock.hcl', 'deployment.tfrc'])
      files.set(name, await privateRead(join10(directory, name)));
    const inventory = JSON.stringify(Object.fromEntries([...files].map(([name, bytes]) => [name, digest2(bytes)])));
    const archive = join10(directory, 'plan-history', digest2(inventory));
    await privateDirectory(archive);
    files.set('inventory.json', Buffer.from(inventory));
    for (const [name, bytes] of files) {
      try {
        await writeFile4(join10(archive, name), bytes, { mode: 384, flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (digest2(await privateRead(join10(archive, name))) !== digest2(bytes))
          throw new Error('Terraform plan history differs');
      }
    }
  }
  async plan(env, signal) {
    return this.#plan(env, signal);
  }
  async planDestroy(env, signal) {
    return this.#plan(env, signal, undefined, true);
  }
  async planAction(intent, env, signal) {
    intent = structuredClone(intent);
    validateActionIntent(intent);
    return this.#plan(env, signal, intent);
  }
  #inspectPlan(plan, action, destroy = false) {
    if (
      !plan ||
      typeof plan.format_version !== 'string' ||
      !/^1\.\d+$/.test(plan.format_version) ||
      plan.terraform_version !== this.#state().manifest.terraformVersion ||
      plan.errored !== false ||
      plan.complete !== true ||
      typeof plan[['apply', 'able'].join('')] !== 'boolean' ||
      !Array.isArray(plan.resource_changes ?? [])
    )
      throw new Error('Terraform plan JSON is malformed or unsupported');
    const actionInvocations = inspectActionInvocations(plan, action);
    const changes = [];
    for (const value of plan.resource_changes ?? []) {
      const resource = object4(value);
      const actions = changeActions(object4(resource.change).actions);
      if (
        typeof resource.address !== 'string' ||
        typeof resource.type !== 'string' ||
        changes.some((change) => change.address === resource.address)
      )
        throw new Error('Terraform resource change is malformed');
      changes.push({ address: resource.address, type: resource.type, actions });
    }
    const outputs = Object.values(object4(plan.output_changes ?? {})).map((output) =>
      changeActions(object4(output).actions, true),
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
    const noChanges = resourcesUnchanged && actionInvocations.length === 0;
    if (!noChanges && !plan[['apply', 'able'].join('')])
      throw new Error('Terraform plan has changes but cannot be applied');
    return { changes, noChanges, actionInvocations };
  }
  async #plan(env, signal, action, destroy = false) {
    if (this.#cleanup && !destroy) throw new Error('Capture-independent cleanup permits destroy plans only');
    if (this.#unsubmitted && !destroy) throw new Error('No-submission verification permits empty destroy plans only');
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
      const { changes, noChanges, actionInvocations } = this.#inspectPlan(decode(raw), action, destroy);
      if (this.#unsubmitted && (!destroy || !noChanges || changes.length || actionInvocations.length))
        throw new Error('No-submission verification requires an empty destroy without resource or action changes');
      const manifest = this.#state().manifest;
      const receipt = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        engine: 'terraform',
        backendIdentity: manifest.backendIdentity,
        configurationSha256: manifest.configurationSha256,
        providerLockSha256: manifest.providerLockSha256,
        planSha256: digest2(await privateRead(join10(this.#state().directory, 'saved.tfplan'))),
        changes,
        noChanges,
        ...(actionInvocations.length ? { actionInvocations } : {}),
        ...(destroy ? { operation: 'destroy' } : {}),
      };
      await persist(join10(this.#state().directory, 'plan-receipt.json'), { state: 'planned', receipt });
      return receipt;
    });
  }
  async #assertActionUnsubmitted() {
    try {
      await privateRead(join10(this.#state().directory, 'action-attempt.json'));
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
      journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (!['applying', 'applied'].includes(String(journal.state))) return;
    const actions = object4(journal.receipt).actionInvocations;
    if (!Array.isArray(actions) || actions.length === 0) return;
    try {
      await privateRead(join10(directory, 'action-attempt.json'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await persist(join10(directory, 'action-attempt.json'), {
        schemaVersion: 1,
        legacyJournalState: journal.state,
        receipt: journal.receipt,
      });
    }
  }
  async readOutputs(names, env, signal) {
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
      const journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
      const receipt = object4(journal.receipt);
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
        const output = object4(outputs[name]);
        if (output.sensitive !== false || !Object.hasOwn(output, 'value') || !Object.hasOwn(output, 'type'))
          throw new Error('Requested Terraform output is unavailable, malformed or sensitive');
        selected[name] = output.value;
      }
      return selected;
    });
  }
  async assertApplied(receipt) {
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
      if (
        journal.state !== 'applied' ||
        canonical3(journal.receipt) !== canonical3(receipt) ||
        receipt.deploymentId !== manifest.deploymentId ||
        receipt.engine !== 'terraform' ||
        receipt.backendIdentity !== manifest.backendIdentity ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan')))
      )
        throw new Error('Exact applied Terraform receipt required for ownership capture');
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
    validateResourceSelections(selections);
    selections = structuredClone(selections);
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
      if (
        journal.state !== 'planned' ||
        canonical3(journal.receipt) !== canonical3(receipt) ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan')))
      )
        throw new Error('Terraform identity inspection saved plan differs');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
      const changes = plan.resource_changes === undefined ? [] : plan.resource_changes;
      if (!Array.isArray(changes)) throw new Error('Terraform plan resource identities unavailable');
      const result = {};
      for (const [address, fields] of Object.entries(selections)) {
        const matches = changes.map(object4).filter((resource) => resource.address === address);
        if (matches.length > 1) throw new Error('Terraform resource identity is ambiguous');
        if (!matches.length) {
          result[address] = null;
          continue;
        }
        const change = object4(matches[0].change);
        if (change.before === null || change.before === undefined) {
          result[address] = null;
          continue;
        }
        const before = object4(change.before);
        const sensitivity =
          change.before_sensitive === undefined || change.before_sensitive === false
            ? {}
            : change.before_sensitive === true
              ? true
              : object4(change.before_sensitive);
        const selected = projectResourceFields(before, sensitivity, fields);
        result[address] = selected;
      }
      if (receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan'))))
        throw new Error('Terraform identity inspection saved plan changed');
      return result;
    });
  }
  async readAppliedResourceFields(receipt, selections, env, signal) {
    const { applyState: _applyState, ...projection } = await this.#readApplyStateFields(
      receipt,
      selections,
      env,
      signal,
      ['applied'],
    );
    return projection;
  }
  async readApplyAttemptResourceFields(receipt, selections, env, signal) {
    return this.#readApplyStateFields(receipt, selections, env, signal, ['applying', 'applied']);
  }
  async readNoChangeResourceFields(receipt, selections, env, signal) {
    if (
      receipt.noChanges !== true ||
      receipt.operation ||
      receipt.actionInvocations?.length ||
      receipt.changes.some((change) => change.actions.length !== 1 || change.actions[0] !== 'no-op')
    )
      throw new Error('Exact no-change Terraform receipt required for planned state inspection');
    const projection = await this.#readApplyStateFields(receipt, selections, env, signal, ['planned']);
    return { ...projection, observation: 'no-change' };
  }
  async readPlannedStateResourceFields(receipt, selections, env, signal) {
    receipt = structuredClone(receipt);
    if (
      receipt.schemaVersion !== 1 ||
      typeof receipt.noChanges !== 'boolean' ||
      !Array.isArray(receipt.changes) ||
      receipt.actionInvocations?.length ||
      (receipt.operation && receipt.operation !== 'destroy')
    )
      throw new Error('Exact resource-only planned receipt required for state inspection');
    const projection = await this.#readApplyStateFields(receipt, selections, env, signal, ['planned']);
    return { ...projection, observation: 'planned-state' };
  }
  async readCurrentResourcePlanReceipt(env, signal) {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journalPath = join10(directory, 'plan-receipt.json'),
        planPath = join10(directory, 'saved.tfplan');
      const journalBytes = await privateRead(journalPath),
        planBytes = await privateRead(planPath);
      const journal = decode(journalBytes.toString()),
        stored = object4(journal.receipt);
      if (journal.state !== 'planned' || (stored.operation && stored.operation !== 'destroy'))
        throw new Error('Current resource plan is consumed or requires reconciliation');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const { changes, noChanges } = this.#inspectPlan(
        decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal)),
        undefined,
        stored.operation === 'destroy',
      );
      const receipt = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        engine: 'terraform',
        backendIdentity: manifest.backendIdentity,
        configurationSha256: manifest.configurationSha256,
        providerLockSha256: manifest.providerLockSha256,
        planSha256: digest2(planBytes),
        changes,
        noChanges,
        ...(stored.operation === 'destroy' ? { operation: 'destroy' } : {}),
      };
      if (canonical3(stored) !== canonical3(receipt))
        throw new Error('Current resource receipt differs from saved binary plan');
      const state = await this.#verifyApplyReceipt(receipt, ['planned']);
      if (
        digest2(journalBytes) !== digest2(await privateRead(journalPath)) ||
        digest2(planBytes) !== digest2(await privateRead(planPath))
      )
        throw new Error('Current receipt or binary changed during recovery');
      return { schemaVersion: 1, receipt, checkpoint: { schemaVersion: 1, planSha256: receipt.planSha256, state } };
    });
  }
  async readApplyCheckpoint(receipt) {
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const state = await this.#verifyApplyReceipt(receipt, ['planned', 'applying', 'applied']);
      return { schemaVersion: 1, planSha256: receipt.planSha256, state };
    });
  }
  async #verifyApplyReceipt(receipt, states) {
    const { directory, manifest } = this.#state();
    const journal = decode((await privateRead(join10(directory, 'plan-receipt.json'))).toString());
    const state = journal.state;
    if (
      !states.includes(state) ||
      canonical3(journal.receipt) !== canonical3(receipt) ||
      receipt.engine !== 'terraform' ||
      receipt.deploymentId !== manifest.deploymentId ||
      receipt.backendIdentity !== manifest.backendIdentity ||
      receipt.configurationSha256 !== manifest.configurationSha256 ||
      receipt.providerLockSha256 !== manifest.providerLockSha256 ||
      receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan')))
    )
      throw new Error(`Exact ${states.join('/')} Terraform receipt required for state identity inspection`);
    return state;
  }
  async #readApplyStateFields(receipt, selections, env, signal, states) {
    validateResourceSelections(selections);
    selections = structuredClone(selections);
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const applyState = await this.#verifyApplyReceipt(receipt, states);
      const statePath = join10(directory, 'terraform.tfstate');
      const snapshot = await privateRead(statePath);
      const identity = decode(snapshot.toString());
      if (
        typeof identity.lineage !== 'string' ||
        !identity.lineage.trim() ||
        !Number.isSafeInteger(identity.serial) ||
        identity.serial < 0
      )
        throw new Error('Terraform state identity is malformed');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      let state = decode(await this.#run(['show', '-json', 'terraform.tfstate'], env, signal));
      if (hasReviewedDataSources(identity, state, Object.keys(selections))) {
        const configuration = await privateRead(join10(directory, 'main.tf.json'));
        const planBytes = await privateRead(join10(directory, 'saved.tfplan'));
        if (digest2(configuration) !== receipt.configurationSha256 || digest2(planBytes) !== receipt.planSha256)
          throw new Error('Reviewed Terraform data inputs changed before inspection');
        const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
        if (digest2(planBytes) !== digest2(await privateRead(join10(directory, 'saved.tfplan'))))
          throw new Error('Reviewed Terraform data plan changed during inspection');
        state = projectReviewedDataSources(
          decode(configuration.toString()),
          plan,
          identity,
          state,
          manifest.terraformVersion,
          receipt.operation,
          Object.keys(selections),
        );
      }
      const result = projectAppliedStateSnapshot(state, identity, manifest.terraformVersion, receipt, selections);
      if (digest2(snapshot) !== digest2(await privateRead(statePath)))
        throw new Error('Terraform state changed during identity inspection');
      await this.#verifyInputs();
      if ((await this.#verifyApplyReceipt(receipt, states)) !== applyState)
        throw new Error('Terraform apply checkpoint changed during inspection');
      if (receipt.planSha256 !== digest2(await privateRead(join10(directory, 'saved.tfplan'))))
        throw new Error('Terraform saved plan changed during state identity inspection');
      return {
        schemaVersion: 1,
        applyState,
        planSha256: receipt.planSha256,
        stateSha256: digest2(snapshot),
        lineage: identity.lineage,
        serial: identity.serial,
        resources: result,
      };
    });
  }
  async #openOriginalPlanSource(plan, receipt) {
    const { directory, manifest } = this.#state();
    if (!this.#busy || manifest.scope.cloud !== 'gcp' || receipt.actionInvocations?.length)
      throw new Error('Original GCP resource-only plan producer required');
    const inspected = this.#inspectPlan(plan, undefined, receipt.operation === 'destroy');
    if (canonical3(inspected.changes) !== canonical3(receipt.changes) || inspected.noChanges !== receipt.noChanges)
      throw new Error('Original owning resource plan inspection differs');
    const identityFields = [
      'id',
      'name',
      'project',
      'region',
      'zone',
      'namespace',
      'site_name',
      'image_id',
      'self_link',
    ];
    const resources = (plan.resource_changes === undefined ? [] : plan.resource_changes).map((input) => {
      const row = object4(input),
        change = object4(row.change);
      if (
        typeof row.address !== 'string' ||
        typeof row.type !== 'string' ||
        (row.mode !== 'managed' && row.mode !== 'data') ||
        !Array.isArray(change.actions)
      )
        throw new Error('Exact original resource plan identity required');
      const phase = receipt.operation === 'destroy' ? 'before' : 'after';
      const values = change[phase] === null || change[phase] === undefined ? {} : object4(change[phase]);
      const sensitivity = change[`${phase}_sensitive`],
        unknown = change[`${phase}_unknown`];
      if (
        unknown !== undefined &&
        typeof unknown !== 'boolean' &&
        (unknown === null || typeof unknown !== 'object' || Array.isArray(unknown))
      )
        throw new Error('Original Terraform identity unknown marker is malformed');
      const fields = {};
      for (const field of identityFields) {
        const unknownMarker =
          unknown === true ? true : unknown && typeof unknown === 'object' ? unknown[field] : undefined;
        if (unknownMarker !== undefined && typeof unknownMarker !== 'boolean')
          throw new Error('Original Terraform identity unknown marker is malformed');
        if (unknownMarker === true) {
          fields[field] = { status: 'unknown' };
        } else if (!Object.hasOwn(values, field)) {
          fields[field] = { status: 'unavailable' };
        } else {
          const value = projectResourceFields(values, sensitivity, [field])[field];
          if (
            value !== null &&
            typeof value !== 'string' &&
            typeof value !== 'boolean' &&
            !(typeof value === 'number' && Number.isSafeInteger(value))
          )
            throw new Error('Original Terraform plan identity scalar required');
          fields[field] = { status: 'known', value };
        }
      }
      return { address: row.address, type: row.type, mode: row.mode, actions: change.actions, fields };
    });
    const files = {};
    const hashes = {
      'saved.tfplan': receipt.planSha256,
      'main.tf.json': receipt.configurationSha256,
      '.terraform.lock.hcl': receipt.providerLockSha256,
      'deployment.json': digest2(await privateRead(join10(directory, 'deployment.json'))),
    };
    const fileKeys = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
    const parentKeys = ['dev', 'ino', 'uid', 'mode'];
    for (const [name, hash] of Object.entries(hashes)) {
      const path = join10(directory, name),
        before = await lstat9(path, { bigint: true }),
        parent = await lstat9(dirname8(path), { bigint: true });
      const raw = await privateRead(path),
        after = await lstat9(path, { bigint: true }),
        finalParent = await lstat9(dirname8(path), { bigint: true });
      if (
        digest2(raw) !== hash ||
        fileKeys.some((key) => before[key] !== after[key]) ||
        parentKeys.some((key) => parent[key] !== finalParent[key])
      )
        throw new Error('Original owning plan input changed during admission');
      if (name === 'deployment.json' && canonical3(decode(raw.toString())) !== canonical3(manifest))
        throw new Error('Original owning deployment manifest changed');
      files[name] = {
        path,
        sha256: hash,
        expectedIdentity: Object.fromEntries(fileKeys.map((key) => [key, before[key].toString()])),
        expectedParentIdentity: Object.fromEntries(parentKeys.map((key) => [key, parent[key].toString()])),
      };
    }
    const monitor = await monitorOriginalInputs(files);
    const projection = freezeOriginalPlan(
      structuredClone({
        schemaVersion: 1,
        kind: 'original-terraform-resource-plan',
        directory,
        scope: manifest.scope,
        terraformVersion: manifest.terraformVersion,
        receipt,
        resources,
        executionAuthorized: false,
      }),
    );
    const source = Object.freeze({
      schemaVersion: 1,
      kind: 'original-terraform-plan-source',
      directory,
      planSha256: receipt.planSha256,
    });
    const lease = { projection, assertOriginal: monitor.assertOriginal, active: true };
    originalPlanSources.set(source, lease);
    originalPlanProjections.set(projection, lease);
    return {
      source,
      assertOriginal: monitor.assertOriginal,
      close: () => {
        lease.active = false;
        monitor.close();
      },
    };
  }
  async apply(receipt, env, signal) {
    receipt = structuredClone(receipt);
    if (this.#unsubmitted) throw new Error('No-submission verification is read-only and cannot apply');
    if (this.#cleanup?.verification) throw new Error('Capture cleanup verification cannot submit an apply');
    if (
      this.#cleanup &&
      (receipt.operation !== 'destroy' ||
        receipt.actionInvocations?.length ||
        receipt.changes.some(
          (change) =>
            !this.#cleanup?.resources.some((resource) => resource.address === change.address) ||
            JSON.stringify(change.actions) !== '["delete"]',
        ))
    )
      throw new Error('Capture-independent cleanup cannot apply creates, unrelated objects or provider actions');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const journal = decode((await privateRead(join10(this.#state().directory, 'plan-receipt.json'))).toString());
      if (journal.state !== 'planned') throw new Error('Saved plan is consumed or requires reconciliation');
      if (
        canonical3(receipt) !== canonical3(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== this.#state().manifest.deploymentId ||
        receipt.configurationSha256 !== this.#state().manifest.configurationSha256 ||
        receipt.providerLockSha256 !== this.#state().manifest.providerLockSha256 ||
        receipt.planSha256 !== digest2(await privateRead(join10(this.#state().directory, 'saved.tfplan')))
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
      if (receipt.planSha256 !== digest2(await privateRead(join10(this.#state().directory, 'saved.tfplan'))))
        throw new Error('Terraform saved plan changed during action inspection');
      if (expectedActions.length) {
        await this.#assertActionUnsubmitted();
        await persist(join10(this.#state().directory, 'action-attempt.json'), {
          schemaVersion: 1,
          submittedAt: new Date().toISOString(),
          receipt,
        });
      }
      const originalSource =
        this.#planSource && this.#state().manifest.scope.cloud === 'gcp' && !expectedActions.length
          ? await this.#openOriginalPlanSource(plan, receipt)
          : undefined;
      try {
        await originalSource?.assertOriginal();
        await persist(join10(this.#state().directory, 'plan-receipt.json'), { state: 'applying', receipt });
        await this.#run(
          ['apply', '-input=false', '-lock=true', '-lock-timeout=60s', 'saved.tfplan'],
          env,
          signal,
          originalSource?.source,
        );
        await originalSource?.assertOriginal();
      } finally {
        originalSource?.close();
      }
      await persist(join10(this.#state().directory, 'plan-receipt.json'), { state: 'applied', receipt });
      if (this.#cleanup) {
        this.#cleanupEmpty = true;
        await this.#verifyCaptureCleanup();
      }
    });
  }
}
var originalPlanSources,
  originalPlanProjections,
  cliConfig = `provider_installation {
  direct {}
}
disable_checkpoint = true
`,
  digest2 = (value) => createHash12('sha256').update(value).digest('hex'),
  safeId,
  executeTerraform;
var init_runner = __esm(() => {
  init_process_lock();
  init_failure();
  init_installed_capture_context();
  init_original_input_monitor();
  init_unsubmitted_gcp_create();
  originalPlanSources = new WeakMap();
  originalPlanProjections = new WeakMap();
  safeId = /^[a-z][a-z0-9-]{0,62}$/;
  executeTerraform = terraformExecutor(undefined, true);
});

// plugins/gcloud/src/ce/terraform-context.ts
function publicTerraformContextHash(intent, apiUrl) {
  if (!apiUrl) throw new Error('Scoped Terraform context endpoint unavailable');
  const base = new URL(apiUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash)
    throw new Error('Scoped Terraform context endpoint differs');
  return fingerprint({ platformContext: intent.platformContext, apiUrl: base.href });
}
async function assertPublicTerraformContext(runtime, intent) {
  if (runtime.capturedTeardownOrigin !== undefined && runtime.appliedSourceTeardownOrigin !== undefined)
    throw new Error('Ambiguous original Terraform source origins');
  if (runtime.appliedSourceTeardownOrigin !== undefined) {
    await Promise.resolve().then(() => init_applied_source_teardown_origin());
    const original = await readGcpAppliedSourceTeardownOrigin(runtime.appliedSourceTeardownOrigin, intent);
    if (original.contextHash !== publicTerraformContextHash(intent, runtime.environment.XCSH_API_URL))
      throw new Error('Original applied source Terraform context endpoint changed');
    return original.contextHash;
  }
  if (runtime.capturedTeardownOrigin !== undefined) {
    await Promise.resolve().then(() => init_captured_teardown_origin());
    const original = await readGcpCapturedTeardownOrigin(runtime.capturedTeardownOrigin, intent);
    if (original.contextHash !== publicTerraformContextHash(intent, runtime.environment.XCSH_API_URL))
      throw new Error('Original captured Terraform context endpoint changed');
    return original.contextHash;
  }
  const saved = await runtime.store.read('gcp-tf-public-platform-context.json');
  if (
    saved.schemaVersion !== 1 ||
    saved.contextHash !== publicTerraformContextHash(intent, runtime.environment.XCSH_API_URL)
  )
    throw new Error('Original public Terraform context endpoint changed');
  return saved.contextHash;
}
var init_terraform_context = __esm(() => {
  init_discovery();
});

// plugins/gcloud/src/ce/capture-cleanup-durable.ts
import { basename as basename4, isAbsolute as isAbsolute10, join as join11, resolve as resolve8 } from 'node:path';

function cleanupReviewOriginal(review) {
  if ('kind' in review) {
    if (
      review.kind !== 'initial-gcp-qualification-cleanup-review' ||
      review.schemaVersion !== 1 ||
      review.executionAuthorized !== false ||
      review.publicationQualified !== false ||
      review.original.schemaVersion !== 1 ||
      review.original.kind !== 'initial-gcp-qualification-cleanup' ||
      !/^[a-f0-9]{64}$/.test(review.original.reviewSourceSha256) ||
      !/^[a-f0-9]{64}$/.test(review.original.authorizationSourceSha256)
    )
      throw new Error('Original initial cleanup review schema and provenance required');
    return review.original;
  }
  return review.originalAuthorization;
}
async function retainCleanupEffect(store, origin, reviewReference, receipt, stateIdentity, absent) {
  const id = fingerprint({ origin, reviewReference, receipt, stateIdentity, absent }).slice(7);
  const name = `immutable-effects-${id}.json`;
  const referenceName = `cleanup-effects-source-${id}.json`;
  const expected = {
    schemaVersion: 1,
    state: 'applied',
    receipt,
    executionObserved: false,
    kind: 'independent-owned-cleanup-effects',
    stateIdentity,
    absent,
  };
  const verify = async (reference) => {
    if (reference.name !== name) throw new Error('Original cleanup effect reference differs');
    const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
    const { observedAt, ...body } = record;
    if (
      fingerprint(body) !== fingerprint(expected) ||
      typeof observedAt !== 'string' ||
      !Number.isFinite(Date.parse(observedAt)) ||
      Date.parse(observedAt) > Date.now() + 5000
    )
      throw new Error('Original cleanup effect content differs');
    return reference;
  };
  let savedReference;
  try {
    savedReference = await store.read(referenceName);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (savedReference !== undefined) return verify(savedReference);
  let reference;
  try {
    const file = await owned(join11(store.directory, name));
    reference = await verify({ schemaVersion: 1, kind: 'ce-immutable-file', name, binding: file.binding });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    reference = await store.writeImmutableBytes(
      name,
      Buffer.from(JSON.stringify({ ...expected, observedAt: new Date().toISOString() })),
    );
  }
  await store.write(referenceName, reference);
  return reference;
}
function mergeInputs(...sets) {
  const paths = new Map();
  for (const set of sets)
    for (const row of Object.values(set)) {
      const prior = paths.get(row.path);
      if (prior && fingerprint(prior) !== fingerprint(row)) throw new Error('Original cleanup input alias differs');
      paths.set(row.path, row);
    }
  return Object.fromEntries([...paths.values()].map((row, index) => [`source-${index}`, row]));
}
async function storeFor(intent, directory) {
  if (
    intent.engine !== 'terraform' ||
    !isAbsolute10(directory) ||
    resolve8(directory) !== directory ||
    basename4(directory) !== intent.deploymentName
  )
    throw new Error('Original GCP cleanup storage binding required');
  return CeDeploymentStore.open(join11(directory, 'capture-cleanup-verification', 'admissions'), {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  });
}
function assertCandidate(origin, current) {
  const ids = new Map(origin.candidate.resources.map((row) => [row.address, row.id]));
  if (
    current.state.lineage !== origin.candidate.state.lineage ||
    current.state.serial < origin.candidate.state.serial ||
    (current.state.serial === origin.candidate.state.serial &&
      current.state.sha256 !== origin.candidate.state.sha256) ||
    current.resources.some((row) => ids.get(row.address) !== row.id)
  )
    throw new Error('Original GCP cleanup state replaced, rolled back or added identities');
}
function assertDelete(origin, receipt, addresses) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== origin.intent.deploymentName ||
    receipt.backendIdentity !== origin.receipt.backendIdentity ||
    receipt.configurationSha256 !== origin.receipt.configurationSha256 ||
    receipt.providerLockSha256 !== origin.receipt.providerLockSha256 ||
    receipt.operation !== 'destroy' ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    receipt.noChanges !== (addresses.length === 0) ||
    !Array.isArray(receipt.changes) ||
    fingerprint(receipt.changes.map((row) => row.address).sort()) !== fingerprint(addresses.slice().sort()) ||
    receipt.changes.some((row) => row.actions.join(',') !== 'delete' || row.type !== row.address.split('.')[0])
  )
    throw new Error('Exact original reviewed delete-only cleanup required');
}
async function loadOrigin(input) {
  const store = await storeFor(input.intent, input.executionDirectory);
  const origin = decodeEvidenceObject(await store.readImmutableBytes(input.reference));
  if (
    origin.schemaVersion !== 1 ||
    origin.kind !== 'gcp-capture-cleanup-origin' ||
    origin.directory !== input.executionDirectory ||
    fingerprint(origin.intent) !== fingerprint(input.intent) ||
    origin.contextHash !== publicTerraformContextHash(input.intent, input.environment.XCSH_API_URL) ||
    fingerprint(Object.keys(origin.scopeInputs).sort()) !== fingerprint(scopeNames.slice().sort())
  )
    throw new Error('Original durable GCP cleanup context differs');
  for (const name of scopeNames) {
    const path = name.startsWith('lock:')
      ? join11(origin.directory, '.terraform-executor-lock', name.slice(5))
      : join11(origin.directory, name);
    if (origin.scopeInputs[name].path !== path) throw new Error('Original durable cleanup source path differs');
  }
  const raw = await store.readImmutableBytes(origin.stateSnapshot);
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent: input.intent,
    createReceipt: origin.receipt,
    bytes: raw,
    expectedStateSha256: origin.candidate.state.sha256,
  });
  const checkpoint = decodeEvidenceObject(await store.readImmutableBytes(origin.checkpointSnapshot));
  await store.readImmutableBytes(origin.planSnapshot);
  if (
    fingerprint(candidate) !== fingerprint(origin.candidate) ||
    origin.planSnapshot.binding.sha256 !== origin.receipt.planSha256 ||
    fingerprint(checkpoint.receipt) !== fingerprint(origin.receipt) ||
    !['applying', 'applied'].includes(String(checkpoint.state)) ||
    origin.ownership.intentFingerprint !== fingerprint(input.intent) ||
    origin.ownership.receiptFingerprint !== fingerprint(origin.receipt) ||
    fingerprint(origin.ownership.state) !== fingerprint(candidate.state) ||
    fingerprint(origin.ownership.addresses.slice().sort()) !==
      fingerprint(candidate.resources.map((row) => row.address).sort())
  )
    throw new Error('Original durable cleanup snapshots differ');
  const monitor = await monitorOriginalInputs(
    mergeInputs(origin.scopeInputs, origin.readerInputs, {
      origin: input.reference.binding,
      state: origin.stateSnapshot.binding,
      plan: origin.planSnapshot.binding,
      checkpoint: origin.checkpointSnapshot.binding,
    }),
  );
  const assertClosed = async () => {
    await monitor.assertOriginal();
    await assertExecutorProcessGroupAbsent(join11(origin.directory, '.terraform-executor-lock'));
    await input.assertIndependentClosure(freeze4(structuredClone(origin.readerInputs)));
    await monitor.assertOriginal();
  };
  try {
    await assertClosed();
  } catch (error) {
    monitor.close();
    throw error;
  }
  return { store, origin: freeze4(origin), monitor, assertClosed };
}
async function currentSnapshot(origin) {
  const state = await owned(join11(origin.directory, 'terraform.tfstate'));
  const checkpoint = await owned(join11(origin.directory, 'plan-receipt.json'));
  const plan = await owned(join11(origin.directory, 'saved.tfplan'));
  const current = readGcpCaptureCleanupStateCandidate({
    intent: origin.intent,
    createReceipt: origin.receipt,
    bytes: state.bytes,
    expectedStateSha256: state.binding.sha256,
  });
  assertCandidate(origin, current);
  const journal = decodeEvidenceObject(checkpoint.bytes);
  const monitor = await monitorOriginalInputs({
    state: state.binding,
    checkpoint: checkpoint.binding,
    plan: plan.binding,
  });
  return { state, checkpoint, plan, candidate: current, journal, monitor };
}
async function verifyCurrent(input, origin, current, signal) {
  const clients = boundedGcpCleanupObservers(input.api, input.observePlatform);
  const absent = await verifyPublicTerraformLiveOwnership(
    clients,
    input.intent,
    origin.ownership,
    gcpCleanupSignal(300000, signal),
    true,
  );
  const remaining = origin.ownership.addresses.filter((address) => !absent.includes(address));
  if (fingerprint(remaining.slice().sort()) !== fingerprint(current.resources.map((row) => row.address).sort()))
    throw new Error('Original live cleanup subset requires state reconciliation');
  return absent;
}
async function persistGcpCaptureCleanupOrigin(input, signal) {
  const contextHash = publicTerraformContextHash(input.intent, input.environment.XCSH_API_URL);
  if (contextHash !== publicTerraformContextHash(input.intent, input.inspection.environment.XCSH_API_URL))
    throw new Error('Original cleanup publisher context differs');
  const admission = await openGcpCaptureCleanupAdmission(input, signal);
  let monitor;
  try {
    const store = await storeFor(input.intent, input.executionDirectory);
    const scopeInputs = Object.fromEntries(scopeNames.map((name) => [name, input.inspection.inputs[name]]));
    monitor = await monitorOriginalInputs(mergeInputs(scopeInputs, input.readerInputs, input.inspection.inputs));
    await admission.assertLiveOwnership(signal);
    await input.assertIndependentClosure(input.readerInputs);
    await monitor.assertOriginal();
    const state = await owned(join11(input.executionDirectory, 'terraform.tfstate'));
    const checkpoint = await owned(join11(input.executionDirectory, 'plan-receipt.json'));
    const plan = await owned(join11(input.executionDirectory, 'saved.tfplan'));
    if (
      state.binding.sha256 !== admission.candidate.state.sha256 ||
      plan.binding.sha256 !== input.inspection.receipt.planSha256
    )
      throw new Error('Original GCP cleanup publication inputs changed');
    const id = fingerprint({
      intent: input.intent,
      receipt: input.inspection.receipt,
      state: admission.candidate.state,
      scopeInputs,
      readerInputs: input.readerInputs,
    }).slice(7);
    const stateSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-state.json`, state.bytes);
    const planSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-plan.bin`, plan.bytes);
    const checkpointSnapshot = await store.writeImmutableBytes(
      `immutable-origin-${id}-checkpoint.json`,
      checkpoint.bytes,
    );
    const origin = {
      schemaVersion: 1,
      kind: 'gcp-capture-cleanup-origin',
      intent: structuredClone(input.intent),
      directory: input.executionDirectory,
      contextHash,
      receipt: structuredClone(input.inspection.receipt),
      candidate: admission.candidate,
      ownership: admission.ownership,
      scopeInputs,
      readerInputs: structuredClone(input.readerInputs),
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    await monitor.assertOriginal();
    const reference = await store.writeImmutableBytes(
      `immutable-origin-${id}.json`,
      Buffer.from(JSON.stringify(origin)),
    );
    return Object.freeze({
      reference,
      ownership: admission.ownership,
      state: admission.candidate.state,
      executionAuthorized: false,
    });
  } finally {
    monitor?.close();
    admission.close();
  }
}
async function persistGcpCaptureCleanupReview(input, signal) {
  const source = await loadOrigin(input);
  let current;
  try {
    current = await currentSnapshot(source.origin);
    const { planHash, ...body } = input.review;
    const originalAuthorization = cleanupReviewOriginal(input.review);
    assertDelete(
      source.origin,
      input.review.savedPlan,
      current.candidate.resources.map((row) => row.address),
    );
    if (
      input.review.operation !== 'teardown' ||
      input.review.engine !== 'terraform' ||
      input.review.intentFingerprint !== fingerprint(input.intent) ||
      input.review.ownershipHash !== fingerprint(source.origin.ownership) ||
      fingerprint(body) !== planHash ||
      originalAuthorization.receiptFingerprint !== fingerprint(source.origin.receipt) ||
      originalAuthorization.intentFingerprint !== fingerprint(input.intent) ||
      fingerprint(input.review.state) !== fingerprint(current.candidate.state) ||
      current.journal.state !== 'planned' ||
      fingerprint(current.journal.receipt) !== fingerprint(input.review.savedPlan) ||
      current.plan.binding.sha256 !== input.review.savedPlan.planSha256 ||
      !Number.isFinite(Date.parse(input.review.createdAt)) ||
      Date.now() - Date.parse(input.review.createdAt) >= 300000 ||
      Date.parse(input.review.createdAt) - Date.now() > 5000
    )
      throw new Error('Original current cleanup review is stale or differs');
    await verifyCurrent(input, source.origin, current.candidate, signal);
    await source.assertClosed();
    await current.monitor.assertOriginal();
    const id = planHash.slice(7);
    const stateSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-state.json`,
      current.state.bytes,
    );
    const planSnapshot = await source.store.writeImmutableBytes(`immutable-review-${id}-plan.bin`, current.plan.bytes);
    const checkpointSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-checkpoint.json`,
      current.checkpoint.bytes,
    );
    const record = {
      schemaVersion: 1,
      kind: 'gcp-capture-cleanup-review',
      origin: input.reference,
      review: structuredClone(input.review),
      candidate: current.candidate,
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    const reference = await source.store.writeImmutableBytes(
      `immutable-review-${id}.json`,
      Buffer.from(JSON.stringify(record)),
    );
    await source.assertClosed();
    await current.monitor.assertOriginal();
    return Object.freeze({ reference, executionAuthorized: false });
  } finally {
    current?.monitor.close();
    source.monitor.close();
  }
}
async function resumeGcpCaptureCleanupOrigin(input, signal) {
  const source = await loadOrigin(input);
  let current;
  let reviewMonitor;
  let release;
  let closed = false;
  let result;
  const failures = [];
  try {
    release = await acquireProcessLock(join11(source.store.directory, '.gcp-cleanup-resume-lock'));
    current = await currentSnapshot(source.origin);
    const candidate = current.candidate;
    const currentReceipt = current.journal.receipt;
    if (current.plan.binding.sha256 !== currentReceipt.planSha256) throw new Error('Current cleanup binary differs');
    const absent = await verifyCurrent(input, source.origin, candidate, signal);
    await source.assertClosed();
    await current.monitor.assertOriginal();
    let review;
    if (input.reviewReference) {
      review = decodeEvidenceObject(await source.store.readImmutableBytes(input.reviewReference));
      const { planHash, ...body } = review.review;
      const originalAuthorization = cleanupReviewOriginal(review.review);
      const before = readGcpCaptureCleanupStateCandidate({
        intent: input.intent,
        createReceipt: source.origin.receipt,
        bytes: await source.store.readImmutableBytes(review.stateSnapshot),
        expectedStateSha256: review.candidate.state.sha256,
      });
      await source.store.readImmutableBytes(review.planSnapshot);
      const checkpoint = decodeEvidenceObject(await source.store.readImmutableBytes(review.checkpointSnapshot));
      if (
        review.schemaVersion !== 1 ||
        review.kind !== 'gcp-capture-cleanup-review' ||
        fingerprint(review.origin) !== fingerprint(input.reference) ||
        fingerprint(body) !== planHash ||
        originalAuthorization.receiptFingerprint !== fingerprint(source.origin.receipt) ||
        originalAuthorization.intentFingerprint !== fingerprint(input.intent) ||
        fingerprint(before) !== fingerprint(review.candidate) ||
        review.planSnapshot.binding.sha256 !== review.review.savedPlan.planSha256 ||
        checkpoint.state !== 'planned' ||
        fingerprint(checkpoint.receipt) !== fingerprint(review.review.savedPlan)
      )
        throw new Error('Original immutable cleanup review differs');
      assertCandidate(source.origin, before);
      assertDelete(
        source.origin,
        review.review.savedPlan,
        before.resources.map((row) => row.address),
      );
      if (candidate.state.serial < before.state.serial) throw new Error('Cleanup review state rolled back');
      reviewMonitor = await monitorOriginalInputs({
        review: input.reviewReference.binding,
        state: review.stateSnapshot.binding,
        plan: review.planSnapshot.binding,
        checkpoint: review.checkpointSnapshot.binding,
      });
    }
    const retainedLockInputs = Object.fromEntries(
      ['claim.json', 'lifetime.json', 'capture-unresolved.json'].map((name) => [
        name,
        source.origin.scopeInputs[`lock:${name}`],
      ]),
    );
    const retainedLockSha256 = Object.fromEntries(
      Object.entries(retainedLockInputs).map(([name, binding]) => [name, binding.sha256]),
    );
    const close = () => {
      closed = true;
      source.monitor.close();
      current?.monitor.close();
      reviewMonitor?.close();
    };
    const assertClosed = async () => {
      if (closed) throw new Error('Original durable cleanup resume retired');
      await source.assertClosed();
      await reviewMonitor?.assertOriginal();
      if (closed) throw new Error('Original durable cleanup resume retired during inspection');
    };
    let mode;
    let recovery = {
      deploymentId: input.intent.deploymentName,
      deploymentManifestSha256: source.origin.scopeInputs['deployment.json'].sha256,
      state: candidate.state,
      resources: candidate.resources,
      retainedLockInputs,
      retainedLockSha256,
      assertIndependentClosure: assertClosed,
    };
    if (!source.origin.candidate.resources.length) {
      if (candidate.resources.length) throw new Error('Original empty cleanup gained resources');
      if (fingerprint(candidate.state) !== fingerprint(source.origin.candidate.state))
        throw new Error('Original empty cleanup state changed');
      if (currentReceipt.operation === 'destroy') {
        assertDelete(source.origin, currentReceipt, []);
        if (current.journal.state !== 'planned') throw new Error('Original empty destroy checkpoint differs');
      } else if (
        fingerprint(currentReceipt) !== fingerprint(source.origin.receipt) ||
        !['applying', 'applied'].includes(String(current.journal.state))
      ) {
        throw new Error('Original empty creation checkpoint differs');
      }
      recovery = {
        ...recovery,
        emptyOriginal: {
          schemaVersion: 1,
          kind: 'original-empty-create-state-verification',
          checkpoint: source.origin.checkpointSnapshot.binding,
          savedPlan: source.origin.planSnapshot.binding,
          receipt: source.origin.receipt,
        },
      };
      mode = 'original';
    } else if (!candidate.resources.length) {
      if (!review?.candidate.resources.length || candidate.state.serial <= review.candidate.state.serial)
        throw new Error('Original reviewed destroy required for completed cleanup effects');
      if (
        currentReceipt.operation !== 'destroy' ||
        !['planned', 'applying', 'applied'].includes(String(current.journal.state))
      )
        throw new Error('Completed cleanup current checkpoint differs');
      if (!currentReceipt.noChanges && fingerprint(currentReceipt) !== fingerprint(review.review.savedPlan))
        throw new Error('Completed cleanup applying receipt differs');
      if (currentReceipt.noChanges) assertDelete(source.origin, currentReceipt, []);
      if (!input.reviewReference) throw new Error('Original completed cleanup review reference required');
      const effect = await retainCleanupEffect(
        source.store,
        input.reference,
        input.reviewReference,
        review.review.savedPlan,
        candidate.state,
        absent,
      );
      recovery = {
        ...recovery,
        state: review.candidate.state,
        resources: review.candidate.resources,
        verification: {
          schemaVersion: 1,
          kind: 'applied-destroy-state-verification',
          checkpoint: effect.binding,
          state: candidate.state,
        },
      };
      mode = 'completed-readonly';
    } else if (currentReceipt.operation === 'destroy') {
      if (
        !review ||
        fingerprint(currentReceipt) !== fingerprint(review.review.savedPlan) ||
        !['planned', 'applying', 'applied'].includes(String(current.journal.state))
      )
        throw new Error('Original reviewed current destroy required');
      mode =
        current.journal.state === 'planned' && fingerprint(candidate.state) === fingerprint(review.candidate.state)
          ? 'planned-destroy'
          : 'partial-replan-required';
    } else {
      if (
        fingerprint(currentReceipt) !== fingerprint(source.origin.receipt) ||
        !['applying', 'applied'].includes(String(current.journal.state)) ||
        fingerprint(candidate.state) !== fingerprint(source.origin.candidate.state)
      )
        throw new Error('Original interrupted create checkpoint differs');
      mode = 'original';
    }
    await assertClosed();
    await current.monitor.assertOriginal();
    result = Object.freeze({
      createReceipt: source.origin.receipt,
      ownership: source.origin.ownership,
      mode,
      recovery: freeze4(recovery),
      absent,
      executionAuthorized: false,
      requiresNewReviewedPlan: Boolean(
        mode === 'partial-replan-required' ||
          (mode === 'planned-destroy' && review && Date.now() - Date.parse(review.review.createdAt) >= 300000),
      ),
      close,
    });
  } catch (error) {
    failures.push(error);
  } finally {
    try {
      if (release) await release();
    } catch (error) {
      failures.push(error);
    }
    if (!result || failures.length) {
      source.monitor.close();
      current?.monitor.close();
      reviewMonitor?.close();
    }
  }
  if (failures.length)
    throw new AggregateError(failures, 'Original durable cleanup reconstruction or lock closure failed');
  if (!result) throw new Error('Original durable cleanup result unavailable');
  return result;
}
var freeze4 = (value) => {
    if (value && typeof value === 'object') {
      for (const row of Object.values(value)) freeze4(row);
      Object.freeze(value);
    }
    return value;
  },
  scopeNames;
var init_capture_cleanup_durable = __esm(() => {
  init_deployment_store();
  init_process_lock();
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_capture_cleanup_admission();
  init_capture_cleanup_state();
  init_discovery();
  init_terraform_context();
  init_terraform_public_teardown();
  scopeNames = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    'lock:claim.json',
    'lock:lifetime.json',
    'lock:capture-unresolved.json',
  ];
});

// plugins/gcloud/src/ce/source-campaign-evidence.ts
import { dirname as dirname9, join as join12 } from 'node:path';

async function openGcpSourceCampaignEvidence(input) {
  const intent = structuredClone(input.intent),
    source = structuredClone(input.source);
  const names = ['authorization', 'identity', 'review', 'terminal'];
  if (
    intent.schemaVersion !== 2 ||
    intent.engine !== 'terraform' ||
    Object.keys(source).sort().join(',') !== names.join(',')
  )
    throw new Error('Original captured GCP source evidence required');
  const directory = dirname9(source.authorization.path);
  if (
    source.authorization.path !== join12(directory, 'qualification-authorization.private.json') ||
    source.identity.path !== join12(directory, 'worker-identity.private.json') ||
    source.terminal.path !== join12(directory, 'worker-terminal.private.json') ||
    source.review.path !== join12(directory, 'fresh-review', 'review.private.json') ||
    Object.values(source).some((row) => (Number(row.expectedIdentity?.mode) & 511) !== 256)
  )
    throw new Error('Original source worker evidence paths or private modes differ');
  const monitor = await monitorOriginalInputs(source);
  let closed = false,
    returned = false;
  const close = () => {
    closed = true;
    monitor.close();
  };
  try {
    const read = async (name) => {
      const value = await owned(source[name].path, 1048576);
      assertSameOriginalInput(source[name], value.binding);
      return decodeEvidenceObject(value.bytes);
    };
    const authorization = await read('authorization'),
      review = await read('review');
    const identity = await read('identity'),
      terminal = await read('terminal');
    const owner = {
      provider: 'gcp',
      engine: 'terraform',
      account: intent.project,
      region: intent.region,
      deploymentId: intent.deploymentName,
    };
    const timestamp = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
    if (
      authorization.kind !== 'user-authorized-source-gcp-qualification' ||
      (authorization.schemaVersion !== undefined && authorization.schemaVersion !== 1) ||
      [authorization.owner, review.owner, identity.owner].some((value) => fingerprint(value) !== fingerprint(owner)) ||
      authorization.reviewSha256 !== source.review.sha256 ||
      review.resourceCount !== 21 ||
      authorization.resourceCount !== 21 ||
      review.campaignKeysBound !== true ||
      review.creationReviewed !== true ||
      review.executionAuthorized !== false ||
      review.ceImageId !== intent.image.id ||
      authorization.ceImageId !== intent.image.id ||
      review.observerImageId !== GCP_TERRAFORM_OBSERVER_IMAGE.id ||
      authorization.observerImageId !== GCP_TERRAFORM_OBSERVER_IMAGE.id ||
      !Array.isArray(review.absences) ||
      review.absences.length !== 21 ||
      fingerprint(review.absences.map((row) => row.address).sort()) !==
        fingerprint(publicTerraformAddresses(intent).sort()) ||
      review.absences.some((row) => row.present !== false) ||
      !timestamp(identity.startedAt) ||
      !timestamp(review.reviewBegan) ||
      !timestamp(review.reviewedAt) ||
      !timestamp(authorization.createdAt) ||
      !timestamp(terminal.finishedAt) ||
      identity.startedAt > review.reviewBegan ||
      review.reviewBegan > review.reviewedAt ||
      review.reviewedAt > authorization.createdAt ||
      authorization.createdAt - review.reviewedAt >= 300000 ||
      authorization.createdAt > terminal.finishedAt ||
      terminal.finishedAt > Date.now() + 5000 ||
      terminal.applyAttempted !== true
    )
      throw new Error('Original captured source authorization or reviewed campaign evidence differs');
    await monitor.assertOriginal();
    const assertOriginal = async () => {
      if (closed) throw new Error('Original source campaign evidence is retired');
      await monitor.assertOriginal();
      if (closed) throw new Error('Original source campaign evidence retired during inspection');
    };
    const assertReceipt = async (receipt) => {
      await assertOriginal();
      if (
        authorization.planSha256 !== receipt.planSha256 ||
        review.planSha256 !== receipt.planSha256 ||
        identity.planSha256 !== receipt.planSha256 ||
        authorization.configurationSha256 !== receipt.configurationSha256 ||
        review.configurationSha256 !== receipt.configurationSha256 ||
        authorization.providerLockSha256 !== receipt.providerLockSha256 ||
        review.providerLockSha256 !== receipt.providerLockSha256 ||
        review.backendIdentity !== receipt.backendIdentity
      )
        throw new Error('Original source authorization and durable create receipt differ');
    };
    returned = true;
    return Object.freeze({
      terminal: Object.freeze(structuredClone(terminal)),
      assertOriginal,
      assertReceipt,
      close,
      authorizationSha256: source.authorization.sha256,
      reviewSha256: source.review.sha256,
      sourceHash: fingerprint(source),
    });
  } finally {
    if (!returned) close();
  }
}
function assertSuccessfulGcpSourceTerminal(terminal) {
  const absent = (value) => value === undefined || fingerprint(value) === fingerprint({ type: 'undefined' });
  if (
    terminal.applySucceeded !== true ||
    terminal.closeSucceeded !== true ||
    !absent(terminal.failure) ||
    !absent(terminal.closeFailure)
  )
    throw new Error('Original successful apply and completed capture closure required');
}
var init_source_campaign_evidence = __esm(() => {
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_discovery();
  init_observer_scope();
  init_terraform_public_ownership();
});

// plugins/gcloud/src/ce/captured-teardown-origin.ts
async function openGcpCapturedTeardownOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    source = structuredClone(input.source);
  const environment = { ...input.environment },
    reference = structuredClone(input.reference);
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  const evidence = await openGcpSourceCampaignEvidence({ intent, source });
  let resumed;
  let closed = false,
    returned = false;
  const close = () => {
    closed = true;
    evidence.close();
    resumed?.close();
  };
  try {
    resumed = await resumeGcpCaptureCleanupOrigin({ ...input, intent, environment, reference }, signal);
    const receipt = resumed.createReceipt;
    await evidence.assertReceipt(receipt);
    if (resumed.ownership.receiptFingerprint !== fingerprint(receipt))
      throw new Error('Original captured source authorization and durable create receipt differ');
    const original = Object.freeze({
      schemaVersion: 1,
      kind: 'captured-source-qualification',
      planHash: `sha256:${source.authorization.sha256}`,
      receiptFingerprint: fingerprint(receipt),
      intentFingerprint: fingerprint(intent),
      originSha256: reference.binding.sha256,
      authorizationSha256: source.authorization.sha256,
      reviewSha256: source.review.sha256,
    });
    const assertOriginal = async () => {
      if (closed) throw new Error('Original captured teardown source is retired');
      await evidence.assertOriginal();
      await resumed?.recovery.assertIndependentClosure();
      await evidence.assertOriginal();
      if (closed) throw new Error('Original captured teardown source retired during inspection');
    };
    await assertOriginal();
    const value = Object.freeze({
      schemaVersion: 1,
      kind: 'captured-gcp-teardown-origin',
      executionAuthorized: false,
      recovery: resumed.recovery,
      close,
    });
    issued5.set(value, {
      intent: fingerprint(intent),
      contextHash,
      original,
      owned: resumed.ownership,
      assertOriginal,
    });
    returned = true;
    return value;
  } finally {
    if (!returned) close();
  }
}
async function readGcpCapturedTeardownOrigin(value, intent) {
  const original = issued5.get(value);
  if (!original || original.intent !== fingerprint(intent))
    throw new Error('Source-issued original captured teardown capability required');
  await original.assertOriginal();
  return Object.freeze({ original: original.original, owned: original.owned, contextHash: original.contextHash });
}
var issued5;
var init_captured_teardown_origin = __esm(() => {
  init_capture_cleanup_durable();
  init_discovery();
  init_source_campaign_evidence();
  init_terraform_context();
  issued5 = new WeakMap();
});

// plugins/gcloud/src/ce/corporate-funding.ts
import { createHash as createHash13 } from 'node:crypto';
import { lstat as lstat10, readFile as readFile6 } from 'node:fs/promises';
import { homedir as homedir2 } from 'node:os';
import { join as join13 } from 'node:path';

async function readGcpCorporateFundingPolicy(
  project,
  filename = process.env.XCSH_GCP_FUNDING_POLICY_FILE ?? join13(homedir2(), '.config', 'xcsh', 'gcp-ce-funding.json'),
) {
  validateScope(project);
  const stat = await lstat10(filename);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 63) !== 0 ||
    stat.size > 64 * 1024
  )
    throw new Error('Restricted corporate funding policy required');
  const raw = await readFile6(filename, 'utf8');
  const policy = JSON.parse(raw);
  validatePolicy(policy, project);
  return { policy, policySha256: `sha256:${createHash13('sha256').update(raw).digest('hex')}` };
}
function validatePolicy(policy, project) {
  if (
    policy.schemaVersion !== 1 ||
    policy.project !== project ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(policy.expectedOrganizationDomain) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(policy.expectedAccountDomain) ||
    !/^billingAccounts\/[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(policy.expectedBillingAccountName) ||
    policy.fundingAuthority !== 'explicit-user-confirmation-in-current-session' ||
    policy.billingChangesAuthorized !== false ||
    policy.personalPaymentAuthorized !== false
  )
    throw new Error('Explicit corporate funding binding required');
}
async function collectGcpCorporateFunding(api, policy, policySha256, signal) {
  validateScope(policy.project);
  validatePolicy(policy, policy.project);
  if (!/^sha256:[a-f0-9]{64}$/.test(policySha256)) throw new Error('Corporate funding policy digest required');
  const sourceReceipts = [];
  const read = async (source, args) => {
    signal?.throwIfAborted();
    const result = await api.exec('gcloud', [...args, `--project=${policy.project}`, '--format=json', '--quiet'], {
      signal,
    });
    signal?.throwIfAborted();
    if (result.exitCode !== 0) throw new Error('Corporate funding observation unavailable');
    const value = JSON.parse(result.stdout);
    sourceReceipts.push({ source, sha256: fingerprint(value) });
    return value;
  };
  const accounts = await read('active-account', ['auth', 'list', '--filter=status:ACTIVE']);
  if (
    !Array.isArray(accounts) ||
    accounts.length !== 1 ||
    accounts[0].status !== 'ACTIVE' ||
    typeof accounts[0].account !== 'string' ||
    accounts[0].account.split('@').length !== 2 ||
    accounts[0].account.split('@')[1].toLowerCase() !== policy.expectedAccountDomain
  )
    throw new Error('Active Google account is not the approved corporate identity');
  const billing = await read('project-billing', ['billing', 'projects', 'describe', policy.project]);
  if (
    billing.projectId !== policy.project ||
    billing.billingEnabled !== true ||
    billing.billingAccountName !== policy.expectedBillingAccountName
  )
    throw new Error('Project corporate billing association changed or is unavailable');
  const ancestors = await read('project-ancestors', ['projects', 'get-ancestors', policy.project]);
  const organizations = Array.isArray(ancestors)
    ? ancestors.filter((row) => row.type === 'organization' && /^\d+$/.test(row.id))
    : [];
  if (organizations.length !== 1) throw new Error('Corporate project organization unavailable');
  const organization = await read('organization', ['organizations', 'describe', organizations[0].id]);
  if (organization.displayName?.toLowerCase() !== policy.expectedOrganizationDomain)
    throw new Error('Project is outside the approved corporate organization');
  return {
    schemaVersion: 1,
    project: policy.project,
    accountDomain: policy.expectedAccountDomain,
    organizationDomain: policy.expectedOrganizationDomain,
    billingAccountName: policy.expectedBillingAccountName,
    billingEnabled: true,
    policySha256,
    observedAt: new Date().toISOString(),
    sourceReceipts,
  };
}
async function collectCurrentGcpCorporateFunding(api, project, signal) {
  const { policy, policySha256 } = await readGcpCorporateFundingPolicy(project);
  return collectGcpCorporateFunding(api, policy, policySha256, signal);
}
function assertGcpCorporateFundingCurrent(receipt, project, expectedBillingAccountName) {
  const age = Date.now() - Date.parse(receipt.observedAt);
  if (
    receipt.schemaVersion !== 1 ||
    receipt.project !== project ||
    receipt.billingEnabled !== true ||
    receipt.billingAccountName !== expectedBillingAccountName ||
    !/^billingAccounts\/[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(receipt.billingAccountName) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(receipt.accountDomain) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(receipt.organizationDomain) ||
    !Array.isArray(receipt.sourceReceipts) ||
    receipt.sourceReceipts.length !== 4 ||
    receipt.sourceReceipts.some((source) => !/^sha256:[a-f0-9]{64}$/.test(source.sha256)) ||
    !/^sha256:[a-f0-9]{64}$/.test(receipt.policySha256) ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 5 * 60000
  )
    throw new Error('Current corporate funding receipt required before billable execution');
}
var init_corporate_funding = __esm(() => {
  init_discovery();
  init_validation();
});

// plugins/gcloud/src/ce/byol-terms.ts
import { createHash as createHash14 } from 'node:crypto';

async function normalizedGoogleMarketplaceTerms(bytes) {
  const cleaned = await new HTMLRewriter()
    .on('script,style,head', {
      element(element) {
        element.remove();
      },
    })
    .transform(new Response(new Uint8Array(bytes)))
    .text();
  const chunks = [];
  await new HTMLRewriter()
    .onDocument({
      text(text) {
        chunks.push(text.text);
      },
    })
    .transform(new Response(cleaned))
    .text();
  const text = chunks.join(' ').replace(/\s+/g, ' ').trim();
  const start = text.indexOf('Google Cloud Marketplace Terms of Service');
  const end = text.indexOf('Previous versions', start);
  if (start < 0 || end <= start || end - start < 1000 || !text.slice(start, end).includes('By using the Marketplace'))
    throw new Error('Current Google Marketplace legal text unavailable');
  return text.slice(start, end).trim();
}
async function fetchGcpByolDocument(url, signal) {
  if (!byol_vm_contract_default.documents.some((document) => document.url === url))
    throw new Error('Unqualified BYOL document URL');
  const response = await fetch(url, {
    credentials: 'omit',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
  });
  if (!response.ok || !response.body) throw new Error('BYOL legal document unavailable');
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 4 * 1024 * 1024) throw new Error('BYOL document exceeds size limit');
      parts.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return Buffer.concat(parts);
}
async function binding(intent, source, signal, profile = byol_vm_contract_default) {
  const contract = profile;
  validateIntent(intent);
  if (
    intent.image.name !== contract.evidence.imageVersion ||
    intent.image.id !== contract.evidence.imageId ||
    intent.image.licenses.length !== 1 ||
    intent.image.licenses[0] !== contract.evidence.licenseSelfLink
  )
    throw new Error('Evidence-backed BYOL image profile unavailable');
  const image = await source.query(intent.image.selfLink.replace('https://www.googleapis.com', ''), undefined, signal);
  if (
    String(image.id) !== intent.image.id ||
    image.name !== intent.image.name ||
    image.selfLink !== intent.image.selfLink ||
    image.status !== 'READY' ||
    fingerprint(image.licenses) !== fingerprint(intent.image.licenses)
  )
    throw new Error('BYOL image identity changed');
  const link = intent.image.licenses[0];
  const license = await source.query(link.replace('https://www.googleapis.com', ''), undefined, signal);
  if (
    String(license.id) !== contract.evidence.licenseId ||
    String(license.licenseCode) !== contract.evidence.licenseCode ||
    license.selfLink !== link ||
    license.chargesUseFee !== false ||
    license.description !==
      `License for Cloud Marketplace virtual machine image solution with billing service ${contract.billingService}: default`
  )
    throw new Error('BYOL license/product identity unqualified');
  const documents = [];
  for (const expected of contract.documents) {
    const bytes = await source.document(expected.url, signal);
    const content =
      expected.digestKind === 'normalized-current-legal-text' ? await normalizedGoogleMarketplaceTerms(bytes) : bytes;
    const sha256 = `sha256:${createHash14('sha256').update(content).digest('hex')}`;
    if (sha256 !== expected.sha256) throw new Error('BYOL legal document changed; requalification required');
    documents.push({ role: expected.role, url: expected.url, version: expected.version, sha256 });
  }
  return {
    contractId: contract.contractId,
    contractSha256: fingerprint(contract),
    apiRelease: GCP_CE_API_RELEASE,
    intentFingerprint: fingerprint(intent),
    project: intent.project,
    engine: intent.engine,
    platformContext: intent.platformContext,
    imageId: intent.image.id,
    imageSelfLink: intent.image.selfLink,
    licenseId: String(license.id),
    licenseCode: String(license.licenseCode),
    licenseSelfLink: link,
    billingService: contract.billingService,
    productUrl: contract.productUrl,
    documents,
  };
}
async function planGcpByolTerms(intent, source, funding, store, signal, profile = byol_vm_contract_default) {
  assertGcpCorporateFundingCurrent(funding, intent.project, funding.billingAccountName);
  const evidence = await binding(intent, source, signal, profile);
  const body = {
    schemaVersion: 1,
    operation: 'authorize-byol-terms',
    acceptanceMechanism: profile.acceptanceMechanism,
    binding: evidence,
    funding,
    createdAt: new Date().toISOString(),
    approval: 'required',
    purchases: 0,
    resourcesCreated: 0,
    softwareLicenseAcquired: false,
  };
  const plan = { ...body, planHash: fingerprint(body) };
  await store.write(`gcp-byol-reviewed-${plan.planHash.slice(7)}.json`, plan);
  return plan;
}
async function authorizeGcpByolTerms(
  intent,
  source,
  funding,
  store,
  approvedHash,
  signal,
  profile = byol_vm_contract_default,
) {
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact BYOL terms review required');
  const plan = await store.read(`gcp-byol-reviewed-${approvedHash.slice(7)}.json`);
  const { planHash, ...body } = plan;
  const age = Date.now() - Date.parse(plan.createdAt);
  if (
    planHash !== approvedHash ||
    fingerprint(body) !== approvedHash ||
    plan.schemaVersion !== 1 ||
    plan.operation !== 'authorize-byol-terms' ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 5 * 60000
  )
    throw new Error('BYOL terms review changed or expired');
  assertGcpCorporateFundingCurrent(funding, intent.project, plan.funding.billingAccountName);
  if (funding.policySha256 !== plan.funding.policySha256)
    throw new Error('Corporate funding changed after terms review');
  const current = await binding(intent, source, signal, profile);
  if (fingerprint(current) !== fingerprint(plan.binding)) throw new Error('BYOL terms/image/context binding changed');
  const authorization = {
    schemaVersion: 1,
    state: 'authorized-for-access-or-use',
    planHash: approvedHash,
    binding: current,
    fundingPolicySha256: funding.policySha256,
    billingAccountName: funding.billingAccountName,
    authorizedAt: new Date().toISOString(),
    remoteConsentGranted: false,
    purchases: 0,
    resourcesCreated: 0,
    softwareLicenseAcquired: false,
  };
  const receipt = { ...authorization, authorizationHash: fingerprint(authorization) };
  await store.write('gcp-byol-authorization.json', receipt);
  return receipt;
}
async function assertGcpByolAuthorization(intent, source, funding, store, signal) {
  const receipt = await store.read('gcp-byol-authorization.json');
  const { authorizationHash, ...body } = receipt;
  if (
    receipt.schemaVersion !== 1 ||
    receipt.state !== 'authorized-for-access-or-use' ||
    authorizationHash !== fingerprint(body) ||
    !/^sha256:[a-f0-9]{64}$/.test(receipt.planHash)
  )
    throw new Error('Original BYOL terms authorization required');
  assertGcpCorporateFundingCurrent(funding, intent.project, receipt.billingAccountName);
  if (receipt.fundingPolicySha256 !== funding.policySha256) throw new Error('BYOL corporate funding policy changed');
  const current = await binding(intent, source, signal);
  if (fingerprint(current) !== fingerprint(receipt.binding))
    throw new Error('BYOL authorization image/context/documents changed');
  return receipt;
}
var init_byol_terms = __esm(() => {
  init_byol_vm_contract();
  init_contract();
  init_corporate_funding();
  init_discovery();
  init_validation();
});

// plugins/gcloud/src/ce/ownership.ts
function validateGcpResourceSelector(resource) {
  if (
    !resource ||
    typeof resource !== 'object' ||
    Array.isArray(resource) ||
    Object.keys(resource).some(
      (key) => !['selfLink', 'kind', 'project', 'deploymentName', 'siteName', 'nodeName', 'engine'].includes(key),
    )
  )
    throw new Error('Unexpected GCP ownership identity fields');
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(resource.project) || !['native', 'terraform'].includes(resource.engine))
    throw new Error('Invalid GCP resource identity');
  for (const name of [resource.deploymentName, resource.siteName, resource.nodeName].filter((x) => x !== undefined))
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(name)) throw new Error('Invalid GCP ownership binding');
  const collection = GCP_RESOURCE_COLLECTIONS[resource.kind];
  if (!collection) throw new Error('Unsupported GCP resource kind');
  const prefix = `https://www.googleapis.com/compute/v1/projects/${resource.project}/`;
  const suffix = resource.selfLink.slice(prefix.length);
  if (
    !resource.selfLink.startsWith(prefix) ||
    !new RegExp(
      `^${resource.kind === 'instance' || resource.kind === 'disk' ? 'zones/[a-z]+(?:-[a-z]+)+[0-9]-[a-z]' : resource.kind === 'subnetwork' || resource.kind === 'router' ? 'regions/[a-z]+(?:-[a-z]+)+[0-9]' : resource.kind === 'address' ? '(?:global|regions/[a-z]+(?:-[a-z]+)+[0-9])' : 'global'}/${collection}/[a-z][a-z0-9-]{0,62}$`,
    ).test(suffix)
  )
    throw new Error('Resource must have an exact scoped selfLink');
}
function validateGcpResourceIdentity(resource) {
  if (!resource || typeof resource !== 'object' || Array.isArray(resource))
    throw new Error('Unexpected GCP ownership identity fields');
  const { id, ...selector } = resource;
  if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n)
    throw new Error('Invalid GCP resource identity');
  validateGcpResourceSelector(selector);
}
async function readGcpResourceInventory(store, scope) {
  const ledger = await store.read('gcp-resources.json');
  if (ledger?.schemaVersion !== 1 || !sameScope(ledger, scope) || !Array.isArray(ledger.resources))
    throw new Error('GCP ownership ledger is unavailable');
  const links = new Set();
  for (const resource of ledger.resources) {
    validateGcpResourceIdentity(resource);
    if (!sameScope(resource, scope) || links.has(resource.selfLink))
      throw new Error('GCP ledger contains mixed ownership or duplicate identities');
    links.add(resource.selfLink);
  }
  return structuredClone(ledger.resources);
}
function sameScope(a, b) {
  return a.project === b.project && a.deploymentName === b.deploymentName && a.engine === b.engine;
}
async function recordGcpResource(store, resource) {
  validateGcpResourceIdentity(resource);
  let ledger;
  try {
    ledger = await store.read('gcp-resources.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    ledger = {
      schemaVersion: 1,
      project: resource.project,
      deploymentName: resource.deploymentName,
      engine: resource.engine,
      resources: [],
    };
  }
  if (ledger?.schemaVersion !== 1 || !sameScope(ledger, resource) || !Array.isArray(ledger.resources))
    throw new Error('GCP ledger scope differs');
  if (ledger.resources.length) await readGcpResourceInventory(store, resource);
  const prior = ledger.resources.find((r) => r.selfLink === resource.selfLink);
  if (prior && fingerprint(prior) !== fingerprint(resource))
    throw new Error('GCP resource identity changed; explicit replacement required');
  if (!prior) {
    ledger.resources.push(structuredClone(resource));
    await store.write('gcp-resources.json', ledger);
  }
}
async function assertGcpResourceOwnership(store, expected, observed) {
  validateGcpResourceIdentity(expected);
  const resources = await readGcpResourceInventory(store, expected);
  const owned = resources.find((r) => r.id === expected.id && r.selfLink === expected.selfLink);
  if (
    !owned ||
    fingerprint(owned) !== fingerprint(expected) ||
    observed.id !== expected.id ||
    observed.selfLink !== expected.selfLink
  )
    throw new Error('GCP resource ownership mismatch');
}
var GCP_RESOURCE_COLLECTIONS;
var init_ownership = __esm(() => {
  init_discovery();
  GCP_RESOURCE_COLLECTIONS = {
    instance: 'instances',
    disk: 'disks',
    network: 'networks',
    subnetwork: 'subnetworks',
    address: 'addresses',
    firewall: 'firewalls',
    router: 'routers',
    route: 'routes',
  };
});

// plugins/gcloud/src/ce/native-operation.ts
function targetIdentity(value, binding) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed operation target identity');
  const target = value;
  const prefix = `https://www.googleapis.com/compute/v1/projects/${binding.project}/${scopePath(binding)}/`;
  if (
    typeof target.selfLink !== 'string' ||
    !target.selfLink.startsWith(prefix) ||
    Object.keys(target).some((key) => !['selfLink', 'id'].includes(key))
  )
    throw new Error('Invalid operation target identity');
  const collection = target.selfLink.slice(prefix.length).split('/')[0];
  const mapping = Object.entries(GCP_RESOURCE_COLLECTIONS).find(([, name]) => name === collection);
  if (!mapping) throw new Error('Unsupported operation target identity');
  try {
    validateGcpResourceIdentity({
      id: target.id,
      selfLink: target.selfLink,
      kind: mapping[0],
      project: binding.project,
      deploymentName: binding.deploymentName,
      engine: binding.engine,
    });
  } catch (error) {
    throw new Error('Invalid operation target identity', { cause: error });
  }
  return { selfLink: target.selfLink, id: target.id };
}
function valid2(binding) {
  if (binding.engine !== 'native') throw new Error('GCP native reconciliation requires owning engine native');
  if (
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(binding.project) ||
    [binding.zone !== undefined, binding.region !== undefined, binding.global === true].filter(Boolean).length !== 1 ||
    (binding.zone !== undefined && !/^[a-z]+(?:-[a-z]+)+\d-[a-z]$/.test(binding.zone)) ||
    (binding.region !== undefined && !/^[a-z]+(?:-[a-z]+)+\d$/.test(binding.region))
  )
    throw new Error('Explicit GCP operation scope required');
  for (const name of [binding.deploymentName, binding.actionId])
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(name)) throw new Error('Invalid GCP operation binding');
}
function scopePath(binding) {
  return binding.zone ? `zones/${binding.zone}` : binding.region ? `regions/${binding.region}` : 'global';
}
function parseOperation(value, binding) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed GCP operation');
  const row = value;
  const prefix = `https://www.googleapis.com/compute/v1/projects/${binding.project}/${scopePath(binding)}/operations/`;
  if (typeof row.name !== 'string' || !/^operation-[a-z0-9-]+$/.test(row.name) || row.selfLink !== prefix + row.name)
    throw new Error('GCP operation identity mismatch');
  if (!['PENDING', 'RUNNING', 'DONE'].includes(String(row.status))) throw new Error('Unknown GCP operation state');
  const error = row.error;
  if (error && (!Array.isArray(error.errors) || error.errors.length === 0))
    throw new Error('Malformed GCP operation failure');
  const errors = (error?.errors ?? []).map((item) =>
    typeof item.code === 'string' && /^[A-Z0-9_]+$/.test(item.code) ? item.code : 'UNKNOWN_OPERATION_ERROR',
  );
  return { name: row.name, status: String(row.status), errors };
}
function filename(binding) {
  return `gcp-operation-${binding.actionId}.json`;
}
async function readGcpOperationTarget(store, binding) {
  valid2(binding);
  const checkpoint = await store.read(filename(binding));
  if (
    checkpoint?.schemaVersion !== 2 ||
    fingerprint(checkpoint.binding) !== fingerprint(binding) ||
    !/^operation-[a-z0-9-]+$/.test(checkpoint.operationName) ||
    !['pending', 'done', 'failed'].includes(checkpoint.state)
  )
    throw new Error('Operation checkpoint ownership differs');
  return targetIdentity(checkpoint.target, binding);
}
async function recordGcpOperation(store, binding, response, expectedTarget) {
  valid2(binding);
  const operation = parseOperation(response, binding);
  let previous;
  try {
    previous = await store.read(filename(binding));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const original = targetIdentity(expectedTarget, binding);
  const row = response;
  const target = targetIdentity({ id: row.targetId, selfLink: row.targetLink }, binding);
  if (target.id !== original.id || target.selfLink !== original.selfLink)
    throw new Error('Operation target identity differs');
  const checkpoint = {
    schemaVersion: 2,
    binding: structuredClone(binding),
    operationName: operation.name,
    state: operation.status === 'DONE' ? (operation.errors.length ? 'failed' : 'done') : 'pending',
    errorCodes: operation.errors,
    target,
  };
  if (previous) {
    if (
      previous.schemaVersion !== 2 ||
      fingerprint(previous.binding) !== fingerprint(binding) ||
      previous.operationName !== checkpoint.operationName
    )
      throw new Error('Operation checkpoint identity cannot be overwritten');
    if (fingerprint(targetIdentity(previous.target, binding)) !== fingerprint(target))
      throw new Error('Operation target identity changed');
    if (!['pending', 'done', 'failed'].includes(previous.state))
      throw new Error('Malformed operation checkpoint state');
    if (previous.state !== 'pending' && fingerprint(previous) !== fingerprint(checkpoint))
      throw new Error('Terminal operation evidence cannot change');
  }
  await store.write(filename(binding), checkpoint);
  return checkpoint;
}
async function reconcileGcpOperation(store, api, binding, signal) {
  valid2(binding);
  const checkpoint = await store.read(filename(binding));
  if (
    checkpoint?.schemaVersion !== 2 ||
    fingerprint(checkpoint.binding) !== fingerprint(binding) ||
    !/^operation-[a-z0-9-]+$/.test(checkpoint.operationName)
  )
    throw new Error('Operation checkpoint ownership differs');
  targetIdentity(checkpoint.target, binding);
  if (checkpoint.state === 'done' || checkpoint.state === 'failed') return checkpoint;
  if (checkpoint.state !== 'pending') throw new Error('Malformed operation checkpoint state');
  if (signal?.aborted) throw new Error('GCP operation observation cancelled');
  const args = [
    'compute',
    'operations',
    'describe',
    checkpoint.operationName,
    `--project=${binding.project}`,
    ...(binding.zone ? [`--zone=${binding.zone}`] : binding.region ? [`--region=${binding.region}`] : ['--global']),
    '--format=json(name,selfLink,status,error.errors.code,targetId,targetLink)',
  ];
  const output = await api.exec('gcloud', args, { signal });
  if (output.exitCode !== 0) throw new Error('GCP operation observation failed');
  let value;
  try {
    value = JSON.parse(output.stdout);
  } catch {
    throw new Error('Malformed GCP operation response');
  }
  const operation = parseOperation(value, binding);
  if (operation.name !== checkpoint.operationName) throw new Error('GCP operation identity changed');
  return recordGcpOperation(store, binding, value, checkpoint.target);
}
var init_native_operation = __esm(() => {
  init_discovery();
  init_ownership();
});

// plugins/gcloud/src/ce/native-create-driver.ts
import { lstat as lstat11, realpath as realpath9, rm as rm4, writeFile as writeFile5 } from 'node:fs/promises';
import { join as join14 } from 'node:path';

function createGcpNativeCreationDriver(api, store, privateDirectory, intent) {
  const plan = translateGcpNativeCompute(intent);
  const admit = (action) => {
    if (!plan.actions.some((expected) => fingerprint(expected) === fingerprint(action)))
      throw new Error('Cloud creation action differs from translated plan');
    const node = intent.sites.flatMap((site) => site.nodes).find((node) => action.id === `instance-${node.name}`);
    const site = intent.sites.find((site) => site.nodes.some((n) => n.name === node?.name));
    const name = action.argv[action.kind === 'subnetwork' ? 4 : 3];
    return { node, site, name };
  };
  const binding = (action, executionId) => {
    const { node } = admit(action);
    return {
      project: intent.project,
      deploymentName: intent.deploymentName,
      engine: 'native',
      actionId: executionId,
      ...(action.kind === 'instance'
        ? { zone: node?.zone }
        : action.kind === 'subnetwork'
          ? { region: intent.region }
          : { global: true }),
    };
  };
  const plannedLink = (action) => {
    const { name, node } = admit(action);
    if (action.kind === 'instance') {
      if (!node) throw new Error('Exact node required for operation target');
      return `https://www.googleapis.com/compute/v1/projects/${intent.project}/zones/${node.zone}/instances/${name}`;
    }
    const scope = action.kind === 'subnetwork' ? `regions/${intent.region}/subnetworks` : 'global/networks';
    return `https://www.googleapis.com/compute/v1/projects/${intent.project}/${scope}/${name}`;
  };
  const completion = async (action, executionId) => {
    const value = await store.read(`gcp-create-completed-${executionId}.json`);
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      value.actionFingerprint !== fingerprint(action) ||
      value.completed !== true
    )
      throw new Error('Ambiguous creation requires a completed command receipt');
    if (value.schemaVersion !== 2) throw new Error('Current versioned creation completion receipt required');
    const resource = value.resource;
    if (!resource || typeof resource.id !== 'string' || typeof resource.selfLink !== 'string')
      throw new Error('Original create identity is unavailable');
    validateGcpResourceIdentity(resource);
    if (
      resource.project !== intent.project ||
      resource.deploymentName !== intent.deploymentName ||
      resource.engine !== 'native' ||
      resource.kind !== action.kind ||
      resource.selfLink !== plannedLink(action)
    )
      throw new Error('Original create identity differs from planned resource');
    return value;
  };
  const assertCreatedIdentity = async (action, executionId, observed) => {
    if (action.kind === 'instance') {
      const original = await readGcpOperationTarget(store, binding(action, executionId));
      if (original.id !== observed.id || original.selfLink !== observed.selfLink)
        throw new Error('Original operation target identity was replaced');
      return;
    }
    const original = await completion(action, executionId);
    if (original.resource.id !== observed.id || original.resource.selfLink !== observed.selfLink)
      throw new Error('Original create identity was replaced');
  };
  const observe = async (action, signal) => {
    const { node, site, name } = admit(action);
    const args =
      action.kind === 'subnetwork'
        ? ['compute', 'networks', 'subnets', 'describe', name, `--region=${intent.region}`]
        : [
            'compute',
            action.kind === 'instance' ? 'instances' : 'networks',
            'describe',
            name,
            ...(node ? [`--zone=${node.zone}`] : []),
          ];
    const result = await api.exec(
      'gcloud',
      [...args, `--project=${intent.project}`, '--format=json(id,selfLink,name,labels)'],
      { signal },
    );
    if (result.exitCode !== 0) {
      if (/\b404\b|was not found|not found/i.test(result.stderr)) return null;
      throw new Error('Scoped cloud creation observation failed');
    }
    let row;
    try {
      row = JSON.parse(result.stdout);
    } catch {
      throw new Error('Malformed creation observation');
    }
    if (row.name !== name || typeof row.id !== 'string' || typeof row.selfLink !== 'string')
      throw new Error('Creation observation identity differs');
    if (
      node &&
      (row.labels?.['xcsh-deployment'] !== intent.deploymentName ||
        row.labels['xcsh-engine'] !== 'native' ||
        row.labels['xcsh-node'] !== node.name ||
        row.labels['xcsh-site'] !== site?.name)
    )
      throw new Error('Created VM ownership labels differ');
    return {
      id: row.id,
      selfLink: row.selfLink,
      kind: action.kind,
      project: intent.project,
      deploymentName: intent.deploymentName,
      engine: 'native',
      ...(node ? { nodeName: node.name, siteName: site?.name } : {}),
    };
  };
  return {
    observe,
    assertCreatedIdentity,
    async submit(action, executionId, signal) {
      const { node, site } = admit(action);
      if (!/^create-[a-f0-9]{40}$/.test(executionId)) throw new Error('Exact creation execution ID required');
      let metadataPath;
      const args = [...action.argv];
      try {
        if (node) {
          if ((await realpath9(privateDirectory)) !== privateDirectory)
            throw new Error('Private bootstrap directory differs');
          const stat = await lstat11(privateDirectory);
          if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.() || stat.mode & 63)
            throw new Error('Private bootstrap directory ownership differs');
          const material = await store.read(`gcp-bootstrap-material-${node.name}.json`);
          if (
            material.nodeName !== node.name ||
            material.project !== intent.project ||
            material.deploymentName !== intent.deploymentName ||
            material.siteName !== site?.name ||
            material.engine !== 'native' ||
            !Number.isFinite(Date.parse(material.expiresAt)) ||
            Date.parse(material.expiresAt) <= Date.now() ||
            material.consumed ||
            typeof material.userData !== 'string' ||
            !material.userData.startsWith(`#cloud-config
`)
          )
            throw new Error('Bound staged bootstrap unavailable');
          metadataPath = join14(privateDirectory, `bootstrap-${executionId}.private`);
          await writeFile5(metadataPath, material.userData, { flag: 'wx', mode: 384 });
          await store.write(`gcp-bootstrap-material-${node.name}.json`, {
            nodeName: node.name,
            project: material.project,
            deploymentName: material.deploymentName,
            siteName: material.siteName,
            engine: material.engine,
            expiresAt: material.expiresAt,
            userData: '',
            consumed: true,
          });
          args.push(`--metadata-from-file=user-data=${metadataPath}`);
        }
        signal?.throwIfAborted();
        const result = await api.exec('gcloud', args, { signal });
        if (result.exitCode !== 0) throw new Error('Cloud creation outcome requires reconciliation');
        let response;
        try {
          response = JSON.parse(result.stdout);
        } catch {
          throw new Error('Creation operation receipt unavailable');
        }
        if (Array.isArray(response) && response.length !== 1)
          throw new Error('Cloud creation returned an ambiguous result count');
        const row = Array.isArray(response) ? response[0] : response;
        if (!row || typeof row !== 'object' || Array.isArray(row))
          throw new Error('Cloud creation returned a malformed result');
        if (action.kind !== 'instance') {
          const created = row;
          const { name } = admit(action);
          if (typeof created.id !== 'string' || created.name !== name || created.selfLink !== plannedLink(action))
            throw new Error('Synchronous create result lacks exact planned identity');
          const resource = {
            id: created.id,
            selfLink: String(created.selfLink),
            project: intent.project,
            deploymentName: intent.deploymentName,
            engine: 'native',
            kind: action.kind,
          };
          validateGcpResourceIdentity(resource);
          await store.write(`gcp-create-completed-${executionId}.json`, {
            schemaVersion: 2,
            actionFingerprint: fingerprint(action),
            completed: true,
            resource,
          });
          return { completedCommand: true };
        }
        await recordGcpOperation(store, binding(action, executionId), row, {
          id: row.targetId,
          selfLink: plannedLink(action),
        });
        return { operationRecorded: true };
      } finally {
        if (metadataPath) await rm4(metadataPath, { force: true });
      }
    },
    async reconcile(action, executionId, _receipt, signal) {
      if (action.kind !== 'instance') {
        await completion(action, executionId);
        const observed = await observe(action, signal);
        if (!observed) return 'pending';
        await assertCreatedIdentity(action, executionId, observed);
        return 'done';
      }
      let recorded;
      try {
        recorded = await store.read(`gcp-operation-${executionId}.json`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (!recorded) throw new Error('Ambiguous creation needs exact operation receipt reconciliation');
      const outcome = await reconcileGcpOperation(store, api, binding(action, executionId), signal);
      if (outcome.state === 'done' && action.kind === 'instance') {
        const { node, site } = admit(action);
        if (!node || !site) throw new Error('Exact node binding required');
        const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}/zones/${node.zone}`;
        const vmResult = await api.exec(
          'gcloud',
          [
            'compute',
            'instances',
            'describe',
            node.name,
            `--project=${intent.project}`,
            `--zone=${node.zone}`,
            '--format=json(id,selfLink,disks)',
          ],
          { signal },
        );
        if (vmResult.exitCode !== 0) throw new Error('Boot disk ownership observation unavailable');
        const vm = JSON.parse(vmResult.stdout);
        if (vm.id !== outcome.target.id || vm.selfLink !== outcome.target.selfLink)
          throw new Error('Original operation target identity was replaced before disk capture');
        const boots = vm.disks?.filter((d) => d.boot === true) ?? [];
        if (
          vm.selfLink !== `${prefix}/instances/${node.name}` ||
          boots.length !== 1 ||
          !boots[0].source?.startsWith(`${prefix}/disks/`)
        )
          throw new Error('Exact owned boot disk link required');
        const diskName = boots[0].source.split('/').at(-1);
        if (!/^[a-z][a-z0-9-]{0,62}$/.test(diskName)) throw new Error('Invalid boot disk name');
        const diskResult = await api.exec(
          'gcloud',
          [
            'compute',
            'disks',
            'describe',
            diskName,
            `--project=${intent.project}`,
            `--zone=${node.zone}`,
            '--format=json(id,selfLink,users)',
          ],
          { signal },
        );
        if (diskResult.exitCode !== 0) throw new Error('Boot disk identity observation unavailable');
        const disk = JSON.parse(diskResult.stdout);
        if (disk.selfLink !== boots[0].source || disk.users?.length !== 1 || disk.users[0] !== vm.selfLink)
          throw new Error('Boot disk attachment ownership differs');
        await recordGcpResource(store, {
          id: disk.id,
          selfLink: disk.selfLink,
          kind: 'disk',
          project: intent.project,
          deploymentName: intent.deploymentName,
          siteName: site.name,
          nodeName: node.name,
          engine: 'native',
        });
      }
      return outcome.state;
    },
  };
}
var init_native_create_driver = __esm(() => {
  init_compute_plan();
  init_discovery();
  init_native_operation();
  init_ownership();
});

// plugins/gcloud/src/ce/bootstrap-issue.ts
function token(value, plan) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed bound registration token');
  const row = value;
  if (
    row.metadata?.name !== plan.tokenName ||
    row.metadata.namespace !== 'system' ||
    row.metadata.labels?.['xcsh-deployment'] !== plan.owner.deploymentName ||
    row.metadata.labels['xcsh-engine'] !== plan.owner.engine ||
    row.metadata.labels['xcsh-node'] !== plan.owner.nodeName ||
    row.spec?.site_name !== plan.owner.siteName ||
    ![1, 'JWT'].includes(row.spec.type) ||
    typeof row.spec.content !== 'string'
  )
    throw new Error('Registration token ownership differs');
  return row.spec.content;
}
async function issueUnlocked(store, plan, approvedHash, qualifiedContractDigest, driver, signal) {
  const { sha256, ...body } = plan;
  if (
    plan.schemaVersion !== 1 ||
    sha256 !== fingerprint(body) ||
    approvedHash !== sha256 ||
    plan.owner.engine !== 'native' ||
    !/^sha256:[a-f0-9]{64}$/.test(qualifiedContractDigest) ||
    qualifiedContractDigest !== plan.contractDigest ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(plan.tokenName)
  )
    throw new Error('Reviewed native bootstrap contract/authorization differs');
  signal?.throwIfAborted();
  formatGcpUserData({ ...plan.owner, jwt: 'fixtureheader.fixturepayload.fixturesignature', expiresAt: plan.expiresAt });
  const checkpointName = `gcp-bootstrap-issue-${sha256.slice(7)}.json`;
  let checkpoint;
  try {
    checkpoint = await store.read(checkpointName);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (
    checkpoint &&
    (checkpoint.planHash !== sha256 || !['prepared', 'submitting', 'issued'].includes(checkpoint.state))
  )
    throw new Error('Bootstrap issuance checkpoint differs');
  if (checkpoint?.state === 'issued') return { issued: true, nodeName: plan.owner.nodeName, replay: false };
  await driver.assertSiteOwnership(plan.owner, signal);
  let response = await driver.readToken(plan.tokenName, signal);
  if (!checkpoint && response !== null) throw new Error('Existing registration token is not owned by this issuance');
  if (checkpoint?.state === 'submitting' && response === null)
    throw new Error('Ambiguous bootstrap submission requires reconciliation');
  if (response === null) {
    checkpoint = { state: 'submitting', planHash: sha256 };
    await store.write(checkpointName, checkpoint);
    signal?.throwIfAborted();
    response = await driver.createToken(plan.tokenName, plan.owner, signal);
  }
  const jwt = token(response, plan);
  let stored;
  try {
    stored = await store.read(`gcp-bootstrap-${plan.owner.nodeName}.json`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!stored) await storeGcpBootstrap(store, plan.owner, { ...plan.owner, jwt, expiresAt: plan.expiresAt });
  else if (
    (stored.state !== 'issued' && stored.state !== 'consumed') ||
    fingerprint(stored.owner) !== fingerprint(plan.owner) ||
    stored.expiresAt !== plan.expiresAt ||
    (stored.state === 'issued' && stored.jwt !== jwt) ||
    (stored.state === 'consumed' && stored.jwt !== '')
  )
    throw new Error('Stored bootstrap state differs');
  await store.write(checkpointName, { state: 'issued', planHash: sha256 });
  return { issued: true, nodeName: plan.owner.nodeName, replay: false };
}
async function issueGcpBootstrap(store, plan, approvedHash, qualifiedContractDigest, driver, signal) {
  return store.exclusive(() =>
    issueUnlocked(
      {
        read: (name) => store.read(name),
        write: (name, value) => store.write(name, value),
        exclusive: async (fn) => fn(),
      },
      plan,
      approvedHash,
      qualifiedContractDigest,
      driver,
      signal,
    ),
  );
}
var init_bootstrap_issue = __esm(() => {
  init_bootstrap_checkout();
  init_discovery();
});

// plugins/gcloud/src/ce/native-create.ts
async function applyGcpNativeCreation(store, intent, reviewedHash, driver, signal, beforeInstance) {
  if (typeof driver?.assertCreatedIdentity !== 'function')
    throw new Error('Original created identity verification is required');
  const plan = translateGcpNativeCompute(intent);
  if (reviewedHash !== plan.sha256) throw new Error('Reviewed native creation plan differs');
  signal?.throwIfAborted();
  return store.exclusive(async () => {
    const name = `gcp-create-${plan.sha256.slice(7)}.json`;
    let checkpoint;
    try {
      checkpoint = await store.read(name);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      checkpoint = { planHash: plan.sha256, actions: {} };
    }
    if (
      checkpoint.planHash !== reviewedHash ||
      !checkpoint.actions ||
      typeof checkpoint.actions !== 'object' ||
      Array.isArray(checkpoint.actions) ||
      Object.keys(checkpoint.actions).some((id) => !plan.actions.some((action) => action.id === id))
    )
      throw new Error('Native creation checkpoint differs');
    for (const action of plan.actions) {
      signal?.throwIfAborted();
      const prior = checkpoint.actions[action.id];
      if (prior && !['submitting', 'pending', 'done', 'failed'].includes(prior.state))
        throw new Error('Invalid creation checkpoint state');
      if (action.dependencies.some((id) => checkpoint.actions[id]?.state !== 'done'))
        return { state: 'pending', actionId: action.id };
      if (prior?.state === 'failed') throw new Error('Creation failed; reviewed repair plan required');
      const executionId = `create-${fingerprint({ plan: plan.sha256, action: action.id }).slice(7, 47)}`;
      if (prior?.state === 'done') {
        const observed = await driver.observe(action, signal);
        if (!observed) throw new Error('Created resource disappeared');
        await assertGcpResourceOwnership(store, observed, observed);
        await driver.assertCreatedIdentity(action, executionId, observed);
        continue;
      }
      if (!prior) {
        if (await driver.observe(action, signal)) throw new Error('Preexisting cloud resource collision');
        if (action.kind === 'instance') await beforeInstance?.(action, signal);
        checkpoint.actions[action.id] = { state: 'submitting' };
        await store.write(name, checkpoint);
        signal?.throwIfAborted();
        const receipt = await driver.submit(action, executionId, signal);
        checkpoint.actions[action.id] = { state: 'pending', receipt };
        await store.write(name, checkpoint);
      }
      const current = checkpoint.actions[action.id];
      const result = await driver.reconcile(action, executionId, current.receipt, signal);
      if (result !== 'done') {
        if (result === 'failed') {
          current.state = 'failed';
          await store.write(name, checkpoint);
        }
        return { state: result, actionId: action.id };
      }
      const observed = await driver.observe(action, signal);
      if (
        !observed ||
        observed.project !== intent.project ||
        observed.deploymentName !== intent.deploymentName ||
        observed.engine !== 'native' ||
        observed.kind !== action.kind
      )
        throw new Error('Created cloud identity differs');
      const node = intent.sites.flatMap((site) => site.nodes).find((node) => action.id === `instance-${node.name}`);
      const resourceName = action.argv[action.kind === 'subnetwork' ? 4 : 3];
      const scope =
        action.kind === 'instance'
          ? `zones/${node?.zone}`
          : action.kind === 'subnetwork'
            ? `regions/${intent.region}`
            : 'global';
      const collection =
        action.kind === 'instance' ? 'instances' : action.kind === 'subnetwork' ? 'subnetworks' : 'networks';
      if (
        observed.selfLink !==
        `https://www.googleapis.com/compute/v1/projects/${intent.project}/${scope}/${collection}/${resourceName}`
      )
        throw new Error('Created resource is not the exact planned identity');
      await driver.assertCreatedIdentity(action, executionId, observed);
      await recordGcpResource(store, observed);
      current.state = 'done';
      await store.write(name, checkpoint);
    }
    return { state: 'done', planHash: plan.sha256 };
  });
}
var init_native_create = __esm(() => {
  init_compute_plan();
  init_discovery();
  init_ownership();
});

// plugins/gcloud/src/ce/qualification-gates.ts
function assertGcpLaunchGates(gates, reviewedHash) {
  if (
    gates.schemaVersion !== 1 ||
    gates.approvalPlanHash !== reviewedHash ||
    !/^sha256:[a-f0-9]{64}$/.test(reviewedHash)
  )
    throw new Error('Reviewed launch identity differs');
  if (
    gates.apiContract.publication !== 'immutable-release' ||
    gates.apiContract.gcpMapping !== 'available' ||
    !/^sha256:[a-f0-9]{64}$/.test(gates.apiContract.sha256)
  )
    throw new Error('Immutable qualified GCP API mapping required before launch');
  if (
    gates.policy.identity !== 'f5xc-ce-automation-policy/v2' ||
    gates.policy.verified !== true ||
    !/^sha256:[a-f0-9]{64}$/.test(gates.policy.sha256)
  )
    throw new Error('Current verified CE policy required before launch');
  if (
    !gates.sharedRuntime ||
    !gates.exactImageVerified ||
    !gates.iamVerified ||
    !gates.quotaVerified ||
    !gates.organizationPolicyVerified ||
    !['accepted', 'not-required', 'authorized-for-access-or-use'].includes(gates.legalAcceptance)
  )
    throw new Error('Launch prerequisites remain unavailable');
  if (gates.engine === 'terraform' && !gates.providerLocksVerified)
    throw new Error('Exact Terraform provider locks required');
}
var init_qualification_gates = __esm(() => {
  init_discovery();
});

// plugins/gcloud/src/ce/native-deploy.ts
import { join as join15 } from 'node:path';

async function applyGcpNativeDeployment(
  platform,
  api,
  intent,
  approvedHash,
  gates,
  signal,
  funding = collectCurrentGcpCorporateFunding,
  onMutation,
) {
  const plan = translateGcpNativeCompute(intent);
  assertGcpLaunchGates(gates, approvedHash);
  if (
    intent.engine !== 'native' ||
    plan.sha256 !== approvedHash ||
    gates.project !== intent.project ||
    gates.region !== intent.region ||
    gates.engine !== 'native' ||
    gates.apiContract.sha256 !== GCP_CE_API_RELEASE.contractDigest ||
    !platform.gcpLifecycle
  )
    throw new Error('Native deployment ownership/qualified contract differs');
  if (!gates.fundingReceipt) throw new Error('Reviewed corporate funding binding required');
  assertGcpCorporateFundingCurrent(gates.fundingReceipt, intent.project, gates.fundingReceipt.billingAccountName);
  const currentFunding = await funding(api, intent.project, signal);
  assertGcpCorporateFundingCurrent(currentFunding, intent.project, gates.fundingReceipt.billingAccountName);
  if (currentFunding.policySha256 !== gates.fundingReceipt.policySha256)
    throw new Error('Corporate funding policy changed after launch review');
  const owner = {
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: 'native',
    account: intent.project,
    region: intent.region,
  };
  const store = await platform.storage(owner);
  const release = await acquireProcessLock(join15(store.directory, '.gcp-deployment-lock'));
  try {
    if (intent.image.name.endsWith('-byol') || gates.legalAcceptance === 'authorized-for-access-or-use')
      await assertGcpByolAuthorization(
        intent,
        { query: createGcpPreflightPort(api, intent.project).query, document: fetchGcpByolDocument },
        currentFunding,
        store,
        signal,
      );
    const identity = {
      intent: structuredClone(intent),
      intentFingerprint: fingerprint(intent),
      platformContext: intent.platformContext,
    };
    let saved;
    try {
      saved = await store.read('gcp-deployment-intent.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (saved && fingerprint(saved) !== fingerprint(identity))
      throw new Error('Persisted native deployment intent differs');
    if (!saved) await store.write('gcp-deployment-intent.json', identity);
    const shared = {
      read: (name) => store.read(name),
      write: (name, value) => store.write(name, value),
      exclusive: async (fn) => fn(),
    };
    const lifecycle = await platform.gcpLifecycle(owner, intent.platformContext, signal);
    const driver = createGcpNativeCreationDriver(api, shared, store.directory, intent);
    const trackedDriver = {
      ...driver,
      submit: async (...args) => {
        onMutation?.();
        return driver.submit(...args);
      },
    };
    return await applyGcpNativeCreation(
      shared,
      intent,
      approvedHash,
      trackedDriver,
      signal,
      async (_action, signal) => {
        onMutation?.();
        await lifecycle.store.exclusive(() => lifecycle.ensureSite(signal));
        const site = intent.sites[0],
          node = site.nodes[0],
          tokenName = `${node.name}-token`;
        if (tokenName.length > 63) throw new Error('Node name leaves no token suffix space');
        const bootstrapOwner = {
          project: intent.project,
          deploymentName: intent.deploymentName,
          siteName: site.name,
          nodeName: node.name,
          engine: 'native',
        };
        const key = `gcp-bootstrap-plan-${node.name}.json`;
        let bootstrap;
        try {
          bootstrap = await store.read(key);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        if (!bootstrap) {
          const body = {
            schemaVersion: 1,
            owner: bootstrapOwner,
            tokenName,
            expiresAt: new Date(Date.now() + 60 * 60000).toISOString(),
            contractDigest: gates.apiContract.sha256,
          };
          bootstrap = { ...body, sha256: fingerprint(body) };
          await store.write(key, bootstrap);
        }
        await issueGcpBootstrap(
          shared,
          bootstrap,
          bootstrap.sha256,
          gates.apiContract.sha256,
          lifecycle.bootstrapDriver(),
          signal,
        );
        const materialKey = `gcp-bootstrap-material-${node.name}.json`;
        let staged;
        try {
          staged = await store.read(materialKey);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        if (!staged) {
          const userData = await checkoutGcpBootstrap(shared, bootstrapOwner);
          await store.write(materialKey, {
            ...bootstrapOwner,
            expiresAt: bootstrap.expiresAt,
            userData,
            consumed: false,
          });
        }
      },
    );
  } finally {
    await release();
  }
}
var init_native_deploy = __esm(() => {
  init_process_lock();
  init_bootstrap_checkout();
  init_bootstrap_issue();
  init_byol_terms();
  init_compute_plan();
  init_contract();
  init_corporate_funding();
  init_discovery();
  init_native_create();
  init_native_create_driver();
  init_preflight_port();
  init_qualification_gates();
});

// plugins/gcloud/src/ce/planner.ts
function planGcpCe(intent, discovery, now = Date.now(), policyReceipt, preflight, fundingReceipt, byolAuthorization) {
  validateIntent(intent);
  if (fundingReceipt)
    assertGcpCorporateFundingCurrent(fundingReceipt, intent.project, fundingReceipt.billingAccountName);
  if (byolAuthorization) {
    const { authorizationHash, ...authorizationBody } = byolAuthorization;
    if (
      authorizationHash !== fingerprint(authorizationBody) ||
      byolAuthorization.state !== 'authorized-for-access-or-use' ||
      byolAuthorization.binding.intentFingerprint !== fingerprint(intent) ||
      !fundingReceipt ||
      byolAuthorization.fundingPolicySha256 !== fundingReceipt.policySha256 ||
      byolAuthorization.billingAccountName !== fundingReceipt.billingAccountName
    )
      throw new Error('BYOL authorization does not match readiness intent/funding');
  }
  if (discovery.schemaVersion !== 1 || discovery.project !== intent.project || discovery.region !== intent.region)
    throw new Error('Discovery scope does not match the intent');
  const observed = Date.parse(discovery.observedAt);
  if (!Number.isFinite(observed) || observed > now || now - observed > 5 * 60000) throw new Error('Discovery is stale');
  if (!discovery.images.some((image) => fingerprint(image) === fingerprint(intent.image)))
    throw new Error('Exact image and license identity is not present in discovery');
  if (preflight) {
    const timestamp = Date.parse(preflight.observedAt);
    if (
      preflight.schemaVersion !== 1 ||
      preflight.project !== intent.project ||
      preflight.region !== intent.region ||
      preflight.intentFingerprint !== fingerprint(intent) ||
      !Number.isFinite(timestamp) ||
      timestamp > now ||
      now - timestamp > 5 * 60000
    )
      throw new Error('Preflight scope/intent differs or evidence is stale');
  }
  for (const site of intent.sites)
    for (const node of site.nodes) {
      const machine = discovery.machineTypes.find((m) => m.name === intent.machineType && m.zone === node.zone);
      if (
        !machine ||
        !Number.isFinite(machine.guestCpus) ||
        machine.guestCpus < 8 ||
        !Number.isFinite(machine.memoryMb) ||
        machine.memoryMb < 32 * 1024
      )
        throw new Error('Every node requires an observed machine with at least 8 vCPUs and 32 GiB RAM');
    }
  const unavailable = [
    'gcp_executable_api_mapping_not_qualified',
    ...(policyReceipt ? [] : ['current_policy_release_not_bound']),
    'shared_platform_gcp_runtime_not_available',
    ...(intent.engine === 'terraform' ? ['shared_terraform_gcp_runner_not_available'] : []),
    ...(discovery.billingEnabled !== true ? ['billing_not_verified'] : []),
    ...(fundingReceipt ? [] : ['corporate_funding_not_verified']),
    ...['compute.googleapis.com', 'serviceusage.googleapis.com']
      .filter((api) => !discovery.enabledApis.includes(api))
      .map((api) => `api_not_enabled:${api}`),
    ...(preflight
      ? [
          ...['iam', 'organizationPolicy', 'machineNicLimit', 'image', 'zone']
            .filter((check) => preflight.checks[check] !== 'verified')
            .map((check) => `${check}_not_verified`),
          ...(preflight.checks.quota === 'verified' ? [] : ['quota_headroom_not_qualified']),
          ...(byolAuthorization ? [] : ['licenseAcceptance_not_verified']),
          'zone_capacity_not_reserved',
        ]
      : [...Object.keys(discovery.checks).map((check) => `${check}_not_verified`), 'quota_headroom_not_qualified']),
    'routing_and_return_path_not_qualified',
  ];
  const body = {
    schemaVersion: 1,
    policyIdentity: GCP_CE_POLICY,
    ...(policyReceipt ? { policyReceipt } : {}),
    ...(preflight ? { preflight: structuredClone(preflight) } : {}),
    ...(fundingReceipt ? { fundingReceipt: structuredClone(fundingReceipt) } : {}),
    ...(byolAuthorization ? { byolAuthorization: structuredClone(byolAuthorization) } : {}),
    apiRelease: GCP_CE_API_RELEASE,
    engine: intent.engine,
    intent: structuredClone(intent),
    discoveryFingerprint: fingerprint(discovery),
    executable: false,
    unavailable,
    actions: [],
    approval: 'not-requested',
  };
  return { ...body, planHash: fingerprint(body) };
}
var init_planner = __esm(() => {
  init_contract();
  init_corporate_funding();
  init_discovery();
  init_types2();
  init_validation();
});

// plugins/gcloud/src/ce/policy.ts
import { createHash as createHash15 } from 'node:crypto';

function parseGcpCePolicy(text, observedAt = new Date().toISOString()) {
  if (!/^contract_id:\s*f5xc-ce-automation-policy\s*$/m.test(text) || !/^contract_version:\s*v2\s*$/m.test(text))
    throw new Error('Unknown CE policy identity/version');
  for (const phrase of ['exact reviewed saved plan', 'registration', 'ownership', 'restoration', 'Marketplace'])
    if (!text.includes(phrase)) throw new Error('Incomplete CE automation policy');
  const normalized = `${text
    .replace(
      /\r\n?/g,
      `
`,
    )
    .trim()}
`;
  return {
    identity: 'f5xc-ce-automation-policy/v2',
    url: GCP_CE_POLICY_URL,
    observedAt,
    normalizedSha256: `sha256:${createHash15('sha256').update(normalized).digest('hex')}`,
  };
}
async function readGcpCePolicy(fetcher = fetch) {
  const response = await fetcher(GCP_CE_POLICY_URL);
  if (!response.ok) throw new Error('CE policy retrieval failed');
  return parseGcpCePolicy(await response.text());
}
var GCP_CE_POLICY_URL =
  'https://f5-sales-demo.github.io/multi-cloud-networking/_llms-txt/en/customer-edge/automation-contract.txt';
var init_policy = () => {};

// plugins/gcloud/src/ce/preflight.ts
function object5(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed preflight source');
  return value;
}
function quota(value, metric, required) {
  const rows = object5(value).quotas;
  if (!Array.isArray(rows)) return false;
  const matches = rows.map(object5).filter((row) => row.metric === metric);
  return (
    matches.length === 1 &&
    typeof matches[0].limit === 'number' &&
    typeof matches[0].usage === 'number' &&
    Number.isFinite(matches[0].limit) &&
    Number.isFinite(matches[0].usage) &&
    matches[0].usage >= 0 &&
    matches[0].limit - matches[0].usage >= required
  );
}
function unconditional(value, field, expected) {
  const spec = object5(object5(value).spec),
    rules = spec.rules;
  return (
    !spec.reset &&
    Array.isArray(rules) &&
    rules.length === 1 &&
    !object5(rules[0]).condition &&
    object5(rules[0])[field] === expected
  );
}
function supportsGcpLaunchPreflight(intent) {
  return (
    intent.egress.mode === 'external-ip' &&
    intent.sites.every((site) =>
      site.nodes.every((node) => node.interfaces.length === 2 && node.interfaces[1].role === 'sli'),
    )
  );
}
async function collectGcpLaunchPreflight(intent, port, signal, publisherProfile = GCP_PUBLISHER_IMAGE_CONTRACT) {
  validateIntent(intent);
  if (!supportsGcpLaunchPreflight(intent)) throw new Error('Preflight requires the two-interface external-IP profile');
  signal?.throwIfAborted();
  const nodes = intent.sites.flatMap((site) => site.nodes),
    zones = [...new Set(nodes.map((node) => node.zone))],
    networks = new Set(nodes.flatMap((node) => node.interfaces.map((nic) => nic.network))),
    prefix = `/compute/v1/projects/${intent.project}`;
  const checks = {
    iam: 'unavailable',
    quota: 'unavailable',
    organizationPolicy: 'unavailable',
    image: 'unavailable',
    machineNicLimit: 'unavailable',
    zone: 'unavailable',
    licenseUseFee: 'unknown',
    legalAcceptance: 'unknown',
    zoneCapacity: 'not-reserved',
  };
  const receipts = [];
  const read = async (source, fn) => {
    signal?.throwIfAborted();
    const value = await fn();
    signal?.throwIfAborted();
    receipts.push({ source, observedAt: new Date().toISOString(), sha256: fingerprint(value) });
    return object5(value);
  };
  const attempt = async (fn) => {
    try {
      await fn();
    } catch {
      signal?.throwIfAborted();
    }
  };
  await attempt(async () => {
    const result = await read('project-iam', () =>
      port.query(
        `/cloudresourcemanager/v1/projects/${intent.project}:testIamPermissions`,
        { permissions: [...GCP_CREATE_PERMISSIONS] },
        signal,
      ),
    );
    const permissions = result.permissions;
    if (Array.isArray(permissions) && GCP_CREATE_PERMISSIONS.every((permission) => permissions.includes(permission)))
      checks.iam = 'verified';
  });
  const machines = new Map();
  const availableZones = new Set();
  for (const zone of zones) {
    await attempt(async () => {
      const machine = await read(`machine-type:${zone}`, () =>
        port.query(`${prefix}/zones/${zone}/machineTypes/${intent.machineType}`, undefined, signal),
      );
      if (
        intent.machineType === 'n2-standard-8' &&
        machine.name === intent.machineType &&
        machine.guestCpus === 8 &&
        machine.memoryMb === 32768
      )
        machines.set(zone, machine);
    });
    await attempt(async () => {
      const result = await read(`zone:${zone}`, () => port.query(`${prefix}/zones/${zone}`, undefined, signal));
      if (result.name === zone && result.status === 'UP') availableZones.add(zone);
    });
  }
  if (machines.size === zones.length) checks.machineNicLimit = 'verified';
  if (availableZones.size === zones.length) checks.zone = 'verified';
  await attempt(async () => {
    const region = await read('regional-quotas', () =>
      port.query(`${prefix}/regions/${intent.region}`, undefined, signal),
    );
    const project = await read('project-quotas', () => port.query(prefix, undefined, signal));
    if (
      checks.machineNicLimit === 'verified' &&
      quota(region, 'N2_CPUS', nodes.length * 8) &&
      quota(region, 'SSD_TOTAL_GB', nodes.length * intent.diskGiB) &&
      quota(region, 'IN_USE_ADDRESSES', nodes.length) &&
      quota(project, 'NETWORKS', networks.size)
    )
      checks.quota = 'verified';
  });
  await attempt(async () => {
    const raw = await read('exact-image', () =>
      port.query(intent.image.selfLink.replace('https://www.googleapis.com', ''), undefined, signal),
    );
    const identityMatches =
      ['id', 'name', 'selfLink', 'status', 'licenses'].every(
        (key) => fingerprint(raw[key]) === fingerprint(intent.image[key]),
      ) && (raw.architecture ?? null) === (intent.image.architecture ?? null);
    if (identityMatches && intent.image.publisherSupport && port.publisherSupport) {
      await attempt(async () => {
        verifyGcpPublisherImageSupport(intent.image.publisherSupport, intent.image, publisherProfile);
        const support = await port.publisherSupport?.(raw, signal);
        verifyGcpPublisherImageSupport(support, raw, publisherProfile);
        if (fingerprint(support) !== fingerprint(intent.image.publisherSupport))
          throw new Error('Reviewed publisher support changed');
        receipts.push({
          source: 'publisher-image-support',
          observedAt: new Date().toISOString(),
          sha256: fingerprint(support),
        });
        checks.image = 'verified';
      });
    } else if (identityMatches && raw.architecture === 'X86_64' && !intent.image.publisherSupport)
      checks.image = 'verified';
    const licenses = [];
    for (const license of intent.image.licenses)
      licenses.push(
        await read('image-license', () =>
          port.query(license.replace('https://www.googleapis.com', ''), undefined, signal),
        ),
      );
    if (licenses.every((license) => license.chargesUseFee === false)) checks.licenseUseFee = 'none';
    else if (licenses.some((license) => license.chargesUseFee === true)) checks.licenseUseFee = 'charged';
  });
  await attempt(async () => {
    const values = [];
    for (const constraint of [
      'compute.vmExternalIpAccess',
      'compute.trustedImageProjects',
      'compute.requireShieldedVm',
      'compute.restrictNonConfidentialComputing',
      'compute.disableSerialPortAccess',
    ])
      values.push(await read(constraint, () => port.policy(intent.project, constraint, signal)));
    if (
      unconditional(values[0], 'allowAll', true) &&
      unconditional(values[1], 'allowAll', true) &&
      unconditional(values[2], 'enforce', false) &&
      unconditional(values[3], 'allowAll', true) &&
      unconditional(values[4], 'enforce', true)
    )
      checks.organizationPolicy = 'verified';
  });
  return {
    schemaVersion: 1,
    project: intent.project,
    region: intent.region,
    intentFingerprint: fingerprint(intent),
    observedAt: new Date().toISOString(),
    checks,
    receipts,
  };
}
var GCP_CREATE_PERMISSIONS;
var init_preflight = __esm(() => {
  init_discovery();
  init_publisher_image_support();
  init_validation();
  GCP_CREATE_PERMISSIONS = [
    'compute.instances.create',
    'compute.instances.delete',
    'compute.instances.get',
    'compute.instances.setMetadata',
    'compute.instances.setLabels',
    'compute.instances.setTags',
    'compute.disks.create',
    'compute.disks.delete',
    'compute.disks.get',
    'compute.disks.use',
    'compute.images.useReadOnly',
    'compute.networks.create',
    'compute.networks.delete',
    'compute.networks.get',
    'compute.networks.use',
    'compute.subnetworks.create',
    'compute.subnetworks.delete',
    'compute.subnetworks.get',
    'compute.subnetworks.use',
    'compute.subnetworks.useExternalIp',
    'compute.zoneOperations.get',
    'compute.globalOperations.get',
    'compute.regionOperations.get',
    'compute.machineTypes.get',
    'compute.regions.get',
    'compute.zones.get',
  ];
});

// plugins/gcloud/src/ce/deployment-review.ts
import { join as join16 } from 'node:path';

function createGcpDeploymentSources(platform, api) {
  return {
    contract: (signal) => resolveGcpContract(undefined, signal),
    policy: readGcpCePolicy,
    discovery: (intent, signal) => discoverGcp(api, intent.project, intent.region, signal),
    preflight: (intent, signal) =>
      collectGcpLaunchPreflight(intent, createGcpPreflightPort(api, intent.project), signal),
    funding: (intent, signal) => collectCurrentGcpCorporateFunding(api, intent.project, signal),
    byol: async (intent, funding, signal) =>
      assertGcpByolAuthorization(
        intent,
        { query: createGcpPreflightPort(api, intent.project).query, document: fetchGcpByolDocument },
        funding,
        await storage(platform, intent),
        signal,
      ),
  };
}
function storage(platform, intent) {
  return platform.storage({
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: intent.engine,
    account: intent.project,
    region: intent.region,
  });
}
function profile(intent, boundary, platform) {
  assertGcpTeardownProfile(intent, boundary);
  if (intent.operation !== 'deploy' || intent.machineType !== 'n2-standard-8' || !intent.image.name.endsWith('-byol'))
    throw new Error('Qualified native single-node BYOL deployment profile required');
  if (!platform.gcpLifecycle) throw new Error('Qualified native shared deployment runtime unavailable');
}
function fundingBinding(funding) {
  return {
    project: funding.project,
    billingAccountName: funding.billingAccountName,
    policySha256: funding.policySha256,
    accountDomain: funding.accountDomain,
    organizationDomain: funding.organizationDomain,
  };
}
async function collectGcpDeploymentPrerequisites(platform, intent, sources, signal, resume = false, engine = 'native') {
  signal?.throwIfAborted();
  assertGcpSiteAccessProfile(intent);
  const boundary = await sources.contract(signal);
  if (engine === 'native') profile(intent, boundary, platform);
  else {
    assertGcpTeardownProfile(intent, boundary, 'terraform');
    if (intent.sites[0].nodes.length === 3) assertGcpTerraformHaProfile(intent, boundary, true);
    if (
      intent.operation !== 'deploy' ||
      intent.machineType !== 'n2-standard-8' ||
      !intent.image.name.endsWith('-byol') ||
      !platform.gcpObservations
    )
      throw new Error('Qualified Terraform single-node BYOL profile required');
  }
  return collectGcpDeploymentFacts(intent, sources, boundary, signal, resume);
}
async function collectGcpDeploymentFacts(intent, sources, boundary, signal, resume = false) {
  const policy = await sources.policy();
  assertGcpTeardownPolicyFresh(policy);
  const discovery = await sources.discovery(intent, signal);
  const preflight = await sources.preflight(intent, signal);
  const funding = await sources.funding(intent, signal);
  planGcpCe(intent, discovery, Date.now(), policy, preflight, funding);
  if (
    discovery.billingEnabled !== true ||
    !['compute.googleapis.com', 'serviceusage.googleapis.com'].every((api) => discovery.enabledApis.includes(api))
  )
    throw new Error('Deployment billing/APIs unavailable');
  if (
    ['iam', ...(resume ? [] : ['quota']), 'organizationPolicy', 'image', 'machineNicLimit', 'zone'].some(
      (key) => preflight.checks[key] !== 'verified',
    ) ||
    preflight.checks.licenseUseFee !== 'none'
  )
    throw new Error('Current deployment prerequisites unavailable');
  const byol = await sources.byol(intent, funding, signal);
  if (!/^sha256:[a-f0-9]{64}$/.test(byol.authorizationHash)) throw new Error('Exact BYOL authorization required');
  return { boundary, policy, discovery, preflight, funding, byol };
}
async function planGcpDeploymentReview(
  platform,
  api,
  intent,
  sources = createGcpDeploymentSources(platform, api),
  signal,
) {
  intent = structuredClone(intent);
  const current = await collectGcpDeploymentPrerequisites(platform, intent, sources, signal);
  const cloud = translateGcpNativeCompute(intent);
  const store = await storage(platform, intent);
  const release = await acquireProcessLock(join16(store.directory, '.gcp-review-lock'));
  try {
    const identity = { intent, intentFingerprint: fingerprint(intent), platformContext: intent.platformContext };
    let prior;
    try {
      prior = await store.read('gcp-deployment-intent.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (prior && fingerprint(prior) !== fingerprint(identity)) throw new Error('Persisted native intent differs');
    if (!prior) await store.write('gcp-deployment-intent.json', identity);
    const lifecycle = await platform.gcpLifecycle?.(
      {
        deploymentId: intent.deploymentName,
        provider: 'gcp',
        engine: 'native',
        account: intent.project,
        region: intent.region,
      },
      intent.platformContext,
      signal,
    );
    if (!lifecycle) throw new Error('Scoped native lifecycle unavailable');
    const objects = await lifecycle.observeTeardown(`${intent.sites[0].nodes[0].name}-token`, signal);
    if (!objects.siteAbsent || !objects.tokenAbsent) throw new Error('Deployment site/token already exists');
    const driver = createGcpNativeCreationDriver(
      api,
      {
        read: (name) => store.read(name),
        write: (name, value) => store.write(name, value),
        exclusive: async (fn) => fn(),
      },
      store.directory,
      intent,
    );
    for (const action of cloud.actions)
      if (await driver.observe(action, signal)) throw new Error('Deployment cloud resource already exists');
    const body = {
      schemaVersion: 1,
      operation: 'deploy',
      engine: 'native',
      intent,
      intentFingerprint: fingerprint(intent),
      platformContext: intent.platformContext,
      apiRelease: current.boundary.release,
      contractFingerprint: current.boundary.fingerprint,
      lifecycleFingerprint: fingerprint(current.boundary.singleNodeLifecycle),
      policyReceipt: current.policy,
      funding: fundingBinding(current.funding),
      byolAuthorizationHash: current.byol.authorizationHash,
      discoveryFingerprint: fingerprint(current.discovery),
      preflight: current.preflight,
      cloud,
      createdAt: new Date().toISOString(),
      approval: 'required',
      capacity: 'not-reserved',
      routing: 'unknown',
      applicationTraffic: 'unknown',
    };
    const plan = { ...body, planHash: fingerprint(body) };
    await store.write(`gcp-deploy-reviewed-${plan.planHash.slice(7)}.json`, plan);
    return plan;
  } finally {
    await release();
  }
}
async function applyGcpDeploymentReview(
  platform,
  api,
  intent,
  approvedHash,
  sources = createGcpDeploymentSources(platform, api),
  signal,
  onMutation,
  execute = applyGcpNativeDeployment,
) {
  intent = structuredClone(intent);
  signal?.throwIfAborted();
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact deployment review hash required');
  const boundary = await sources.contract(signal);
  profile(intent, boundary, platform);
  const store = await storage(platform, intent);
  const release = await acquireProcessLock(join16(store.directory, '.gcp-review-lock'));
  try {
    const plan = await store.read(`gcp-deploy-reviewed-${approvedHash.slice(7)}.json`);
    const { planHash, ...body } = plan;
    if (
      planHash !== approvedHash ||
      fingerprint(body) !== approvedHash ||
      plan.schemaVersion !== 1 ||
      plan.operation !== 'deploy' ||
      plan.engine !== 'native' ||
      plan.intentFingerprint !== fingerprint(intent) ||
      fingerprint(plan.intent) !== fingerprint(intent) ||
      plan.platformContext !== intent.platformContext ||
      fingerprint(plan.apiRelease) !== fingerprint(boundary.release) ||
      plan.contractFingerprint !== boundary.fingerprint ||
      plan.lifecycleFingerprint !== fingerprint(boundary.singleNodeLifecycle) ||
      fingerprint(plan.cloud) !== fingerprint(translateGcpNativeCompute(intent))
    )
      throw new Error('Reviewed deployment intent/contract/translation differs');
    const name = `gcp-deploy-authorized-${approvedHash.slice(7)}.json`;
    let authorization;
    try {
      authorization = await store.read(name);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const age = Date.now() - Date.parse(plan.createdAt);
    let original;
    try {
      original = await store.read('gcp-deploy-original-authorization.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (original && (original.planHash !== approvedHash || original.intentFingerprint !== fingerprint(intent)))
      throw new Error('Deployment must resume original overall authorization');
    if (authorization && !original) throw new Error('Deployment original authorization unavailable');
    if (
      authorization
        ? authorization.planHash !== approvedHash || authorization.intentFingerprint !== fingerprint(intent)
        : !Number.isFinite(age) || age < 0 || age > 5 * 60000
    )
      throw new Error('Deployment authorization differs or review stale');
    const policy = await sources.policy();
    assertGcpTeardownPolicyFresh(policy);
    if (policy.normalizedSha256 !== plan.policyReceipt.normalizedSha256) throw new Error('Reviewed policy changed');
    const funding = await sources.funding(intent, signal);
    assertGcpCorporateFundingCurrent(funding, intent.project, plan.funding.billingAccountName);
    if (fingerprint(fundingBinding(funding)) !== fingerprint(plan.funding))
      throw new Error('Reviewed corporate funding changed');
    const byol = await sources.byol(intent, funding, signal);
    if (byol.authorizationHash !== plan.byolAuthorizationHash) throw new Error('Reviewed BYOL authorization changed');
    {
      const launch = await collectGcpDeploymentPrerequisites(platform, intent, sources, signal, !!authorization);
      if (
        fingerprint(fundingBinding(launch.funding)) !== fingerprint(plan.funding) ||
        launch.byol.authorizationHash !== plan.byolAuthorizationHash ||
        launch.policy.normalizedSha256 !== plan.policyReceipt.normalizedSha256 ||
        launch.boundary.fingerprint !== plan.contractFingerprint
      )
        throw new Error('Launch binding changed during qualification');
      signal?.throwIfAborted();
      if (!authorization) {
        const launchAge = Date.now() - Date.parse(plan.createdAt);
        if (!Number.isFinite(launchAge) || launchAge < 0 || launchAge > 5 * 60000)
          throw new Error('Deployment review expired during qualification');
        const binding = { planHash: approvedHash, intentFingerprint: fingerprint(intent) };
        if (!original) await store.write('gcp-deploy-original-authorization.json', binding);
        await store.write(name, binding);
      }
    }
    const gates = {
      schemaVersion: 1,
      project: intent.project,
      region: intent.region,
      engine: 'native',
      approvalPlanHash: plan.cloud.sha256,
      apiContract: {
        publication: 'immutable-release',
        gcpMapping: 'available',
        sha256: boundary.release.contractDigest,
      },
      policy: { identity: policy.identity, sha256: policy.normalizedSha256, verified: true },
      fundingReceipt: funding,
      sharedRuntime: true,
      exactImageVerified: true,
      legalAcceptance: 'authorized-for-access-or-use',
      iamVerified: true,
      quotaVerified: true,
      organizationPolicyVerified: true,
      providerLocksVerified: false,
    };
    const outcome = await execute(
      platform,
      api,
      intent,
      plan.cloud.sha256,
      gates,
      signal,
      async () => funding,
      onMutation,
    );
    return {
      ...outcome,
      planHash: approvedHash,
      engine: 'native',
      cloudProvisioning: outcome.state === 'done' ? 'created' : 'pending',
      registration: 'unknown',
      physicalInterfaceIdentity: 'unknown',
      platformHealth: 'unknown',
      routing: 'unknown',
      applicationTraffic: 'unknown',
    };
  } finally {
    await release();
  }
}
var init_deployment_review = __esm(() => {
  init_process_lock();
  init_byol_terms();
  init_compute_plan();
  init_contract();
  init_corporate_funding();
  init_deployment_teardown();
  init_discovery();
  init_native_create_driver();
  init_native_deploy();
  init_planner();
  init_policy();
  init_preflight();
  init_preflight_port();
  init_site_access();
  init_terraform_ha_profile();
});

// plugins/gcloud/src/ce/terraform-admission.ts
function admitGcpTerraformTransition(intent, receipt) {
  if (
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== intent.deploymentName ||
    receipt.backendIdentity !== intent.backendIdentity ||
    receipt.backendIdentity !== `local:${intent.deploymentName}`
  )
    throw new Error('Terraform transition ownership/backend differs');
  for (const [actual, expected] of [
    [receipt.planSha256, intent.savedPlanSha256],
    [receipt.configurationSha256, intent.configurationSha256],
    [receipt.providerLockSha256, intent.providerLockSha256],
  ])
    if (!/^[a-f0-9]{64}$/.test(actual) || actual !== expected)
      throw new Error('Reviewed Terraform transition artifact differs');
  if (
    !['deploy', 'start', 'stop', 'resize', 'replace-node', 'teardown'].includes(intent.operation) ||
    !intent.addresses.length ||
    new Set(intent.addresses).size !== intent.addresses.length
  )
    throw new Error('Explicit unique transition resource inventory required');
  if (receipt.actionInvocations?.length) throw new Error('Compute transitions do not admit implicit provider actions');
  const allowedTypes = new Set([
    'google_compute_instance',
    'google_compute_disk',
    'google_compute_network',
    'google_compute_subnetwork',
    'google_compute_address',
    'google_compute_firewall',
    'google_compute_route',
    'google_compute_router',
    'google_compute_router_nat',
    'google_compute_region_backend_service',
    'google_compute_forwarding_rule',
    'google_compute_region_health_check',
    'google_compute_instance_group',
    'xcsh_securemesh_site_v2',
    'xcsh_token',
  ]);
  const actual = new Map();
  for (const change of receipt.changes) {
    if (actual.has(change.address) || !allowedTypes.has(change.type) || !change.address.startsWith(`${change.type}.`))
      throw new Error('Unknown or duplicate Terraform transition resource');
    actual.set(change.address, change.actions);
    if (change.actions.join(',') === 'no-op') continue;
    if (
      !intent.addresses.includes(change.address) ||
      fingerprint(change.actions) !== fingerprint(intent.expectedActions[change.address])
    )
      throw new Error('Terraform plan contains unrelated or unexpected changes');
    const actions = change.actions.join(',');
    if (intent.operation === 'deploy' && actions !== 'create') throw new Error('Deploy admits only owned creates');
    if (intent.operation === 'teardown' && actions !== 'delete') throw new Error('Teardown admits only owned deletes');
    if (
      ['start', 'stop', 'resize'].includes(intent.operation) &&
      (change.type !== 'google_compute_instance' || actions !== 'update')
    )
      throw new Error('Power/resize plan must update only the owned VM');
    if (
      intent.operation === 'replace-node' &&
      !['delete,create', 'create,delete', 'update', 'create', 'delete'].includes(actions)
    )
      throw new Error('Replacement transition unsupported');
  }
  for (const address of intent.addresses) {
    if (
      !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address) ||
      !intent.expectedActions[address] ||
      fingerprint(actual.get(address)) !== fingerprint(intent.expectedActions[address])
    )
      throw new Error('Expected Terraform transition missing from saved plan');
  }
  if ((intent.operation === 'teardown') !== (receipt.operation === 'destroy'))
    throw new Error('Saved-plan destroy mode differs');
  return {
    admitted: true,
    engine: 'terraform',
    operation: intent.operation,
    planSha256: receipt.planSha256,
    fingerprint: fingerprint({ intent, receipt }),
  };
}
var init_terraform_admission = __esm(() => {
  init_discovery();
});

// plugins/gcloud/src/ce/terraform-teardown.ts
import { join as join17 } from 'node:path';

function gcpTerraformResourceAddresses(intent) {
  const site = intent.sites[0],
    node = site.nodes[0];
  return [
    `google_compute_instance.${node.name.replaceAll('-', '_')}`,
    ...node.interfaces.flatMap((nic) => [
      `google_compute_network.${nic.network.replaceAll('-', '_')}`,
      `google_compute_subnetwork.${nic.subnet.replaceAll('-', '_')}`,
    ]),
    `xcsh_securemesh_site_v2.${site.name.replaceAll('-', '_')}`,
    `xcsh_token.${node.name.replaceAll('-', '_')}`,
  ];
}
function assertGcpTerraformOwnedTransition(intent, receipt, operation, expected) {
  if (receipt.noChanges || receipt.changes.length !== expected.length)
    throw new Error('Complete Terraform transition inventory required');
  const action = operation === 'deploy' ? 'create' : 'delete';
  return admitGcpTerraformTransition(
    {
      operation,
      deploymentName: intent.deploymentName,
      addresses: expected,
      expectedActions: Object.fromEntries(expected.map((address) => [address, [action]])),
      savedPlanSha256: receipt.planSha256,
      configurationSha256: receipt.configurationSha256,
      providerLockSha256: receipt.providerLockSha256,
      backendIdentity: `local:${intent.deploymentName}`,
    },
    receipt,
  );
}
async function savedIntent(store, intent) {
  const saved = await store.read('gcp-terraform-input-identity.json');
  if (
    !saved.intent ||
    fingerprint(saved.intent) !== fingerprint(intent) ||
    saved.intentFingerprint !== fingerprint(intent) ||
    saved.platformContext !== intent.platformContext
  )
    throw new Error('Persisted Terraform teardown context differs');
}
function platformNames(intent, observation) {
  if (
    Object.keys(observation).some(
      (key) =>
        ![
          'siteName',
          'siteUid',
          'tokenName',
          'tokenIdentityHash',
          'siteIdentitySha256',
          'tokenIdentitySha256',
          'siteAbsent',
          'tokenAbsent',
        ].includes(key),
    ) ||
    typeof observation.siteAbsent !== 'boolean' ||
    typeof observation.tokenAbsent !== 'boolean' ||
    (!observation.siteAbsent &&
      (typeof observation.siteUid !== 'string' || !observation.siteUid || observation.siteUid.includes('.'))) ||
    (!observation.tokenAbsent && !/^sha256:[a-f0-9]{64}$/.test(observation.tokenIdentityHash ?? '')) ||
    observation.siteName !== intent.sites[0].name ||
    observation.tokenName !== `${intent.sites[0].nodes[0].name}-token`
  )
    throw new Error('Terraform platform observation escaped intent');
}
async function platformIdentity(runtime, intent, contract) {
  const saved = await runtime.store.read('gcp-terraform-platform-identity.json');
  const { identityHash, ...body } = saved;
  if (
    saved.schemaVersion !== 1 ||
    saved.engine !== 'terraform' ||
    saved.intentFingerprint !== fingerprint(intent) ||
    fingerprint(saved.apiRelease) !== fingerprint(contract.release) ||
    !/^[a-f0-9]{64}$/.test(saved.creationPlanSha256) ||
    identityHash !== fingerprint(body) ||
    !saved.observation.siteUid ||
    !saved.observation.tokenIdentityHash ||
    saved.observation.siteAbsent ||
    saved.observation.tokenAbsent
  )
    throw new Error('Original Terraform Platform ledger required');
  platformNames(intent, saved.observation);
  return saved;
}
async function observe(runtime, intent, resources, original, signal) {
  let cloudAbsent = 0;
  for (const resource of resources) {
    const live = await observeGcpTeardownResource(runtime.api, resource, signal);
    if (live) await assertGcpResourceOwnership(runtime.store, resource, live);
    else cloudAbsent++;
  }
  const platform = await runtime.observePlatform(original.siteName, original.tokenName, signal);
  platformNames(intent, platform);
  if (
    (!platform.siteAbsent && platform.siteUid !== original.siteUid) ||
    (!platform.tokenAbsent && platform.tokenIdentityHash !== original.tokenIdentityHash)
  )
    throw new Error('Original Terraform Platform object was replaced');
  return { cloudAbsent, siteAbsent: platform.siteAbsent, tokenAbsent: platform.tokenAbsent };
}
function gcpTerraformIdentitySelections(intent) {
  const selections = {};
  const expected = gcpTerraformResourceAddresses(intent);
  for (const address of expected) {
    if (address.startsWith('google_compute_instance.'))
      selections[address] = [
        'name',
        'project',
        'zone',
        'self_link',
        'instance_id',
        'boot_disk.length',
        'boot_disk.0.source',
        'boot_disk.0.auto_delete',
        'network_interface.length',
        ...intent.sites[0].nodes[0].interfaces.flatMap((_, index) => [
          `network_interface.${index}.network`,
          `network_interface.${index}.subnetwork`,
        ]),
      ];
    else if (address.startsWith('google_compute_network.'))
      selections[address] = ['name', 'project', 'self_link', 'numeric_id'];
    else if (address.startsWith('google_compute_subnetwork.'))
      selections[address] = ['name', 'project', 'region', 'self_link'];
    else
      selections[address] = [
        'id',
        'name',
        'namespace',
        'labels',
        ...(address.startsWith('xcsh_token.') ? ['site_name'] : []),
      ];
  }
  return selections;
}
function assertGcpTerraformProjectedIdentities(intent, fields, resources) {
  const expected = gcpTerraformResourceAddresses(intent),
    selections = gcpTerraformIdentitySelections(intent);
  if (fingerprint(Object.keys(fields).sort()) !== fingerprint(expected.slice().sort()))
    throw new Error('Terraform ownership projection resource inventory differs');
  const node = intent.sites[0].nodes[0],
    disk = resources.find((resource) => resource.kind === 'disk');
  for (const address of expected) {
    const value = fields[address];
    if (!value) throw new Error('Complete Terraform ownership ownership projection required');
    if (fingerprint(Object.keys(value).sort()) !== fingerprint(selections[address].slice().sort()))
      throw new Error('Terraform ownership projection contains unexpected fields');
    if (address.startsWith('xcsh_')) {
      const name = address.startsWith('xcsh_token.') ? `${node.name}-token` : intent.sites[0].name;
      const labels = value.labels;
      if (
        value.id !== name ||
        value.name !== name ||
        value.namespace !== 'system' ||
        labels?.['xcsh-deployment'] !== intent.deploymentName ||
        labels['xcsh-engine'] !== 'terraform' ||
        (address.startsWith('xcsh_token.') &&
          (value.site_name !== intent.sites[0].name || labels['xcsh-node'] !== node.name))
      )
        throw new Error('Terraform ownership Platform ownership differs');
    } else {
      const resource = resources.find((resource) => resource.selfLink === value.self_link);
      if (!resource || value.project !== intent.project || value.name !== resource.selfLink.split('/').at(-1))
        throw new Error('Terraform ownership cloud identity differs');
      if (address.startsWith('google_compute_instance.')) {
        if (
          resource.kind !== 'instance' ||
          String(value.instance_id) !== resource.id ||
          value.zone !== node.zone ||
          !disk ||
          value['boot_disk.length'] !== 1 ||
          value['boot_disk.0.source'] !== disk.selfLink ||
          value['boot_disk.0.auto_delete'] !== true ||
          value['network_interface.length'] !== node.interfaces.length ||
          node.interfaces.some(
            (_, index) =>
              value[`network_interface.${index}.network`] !==
                `https://www.googleapis.com/compute/v1/projects/${intent.project}/global/networks/${node.interfaces[index].network}` ||
              value[`network_interface.${index}.subnetwork`] !==
                `https://www.googleapis.com/compute/v1/projects/${intent.project}/regions/${intent.region}/subnetworks/${node.interfaces[index].subnet}`,
          )
        )
          throw new Error('Terraform ownership VM/disk identity differs');
      } else if (address.startsWith('google_compute_network.')) {
        if (resource.kind !== 'network' || String(value.numeric_id) !== resource.id)
          throw new Error('Terraform ownership VPC identity differs');
      } else if (resource.kind !== 'subnetwork' || value.region !== intent.region)
        throw new Error('Terraform ownership subnet identity differs');
    }
  }
  return fingerprint(fields);
}
async function projectSavedPlan(runtime, intent, receipt, resources, signal) {
  const selections = gcpTerraformIdentitySelections(intent);
  const fields = await runtime.session.readPlannedResourceFields(receipt, selections, runtime.environment, signal);
  return assertGcpTerraformProjectedIdentities(intent, fields, resources);
}
async function planGcpTerraformTeardown(runtime, intent, contract, policy, signal) {
  assertGcpTeardownProfile(intent, contract, 'terraform');
  assertGcpTeardownPolicyFresh(policy);
  await savedIntent(runtime.store, intent);
  const release = await acquireProcessLock(join17(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    const resources = await readGcpResourceInventory(runtime.store, intent);
    assertGcpTeardownTopology(intent, resources);
    const original = await platformIdentity(runtime, intent, contract);
    const current = await observe(runtime, intent, resources, original.observation, signal);
    if (current.cloudAbsent || current.siteAbsent || current.tokenAbsent)
      throw new Error('Initial Terraform teardown review requires complete live inventory');
    const receipt = await runtime.session.planDestroy(runtime.environment, signal);
    assertGcpTerraformOwnedTransition(intent, receipt, 'teardown', gcpTerraformResourceAddresses(intent));
    const projectionHash = await projectSavedPlan(runtime, intent, receipt, resources, signal);
    const body = {
      schemaVersion: 1,
      operation: 'teardown',
      engine: 'terraform',
      intentFingerprint: fingerprint(intent),
      apiRelease: contract.release,
      policyReceipt: policy,
      createdAt: new Date().toISOString(),
      resources,
      platform: original.observation,
      savedPlan: receipt,
      projectionHash,
    };
    const plan = { ...body, planHash: fingerprint(body) };
    await runtime.store.write(`gcp-tf-reviewed-${plan.planHash.slice(7)}.json`, plan);
    return plan;
  } finally {
    await release();
  }
}
async function applyGcpTerraformTeardown(runtime, intent, contract, policy, approvedHash, signal, onMutation) {
  assertGcpTeardownProfile(intent, contract, 'terraform');
  assertGcpTeardownPolicyFresh(policy);
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact Terraform teardown review required');
  await savedIntent(runtime.store, intent);
  const release = await acquireProcessLock(join17(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    const plan = await runtime.store.read(`gcp-tf-reviewed-${approvedHash.slice(7)}.json`);
    const { planHash, ...body } = plan;
    if (
      plan.schemaVersion !== 1 ||
      plan.operation !== 'teardown' ||
      plan.engine !== 'terraform' ||
      planHash !== approvedHash ||
      fingerprint(body) !== approvedHash ||
      plan.intentFingerprint !== fingerprint(intent) ||
      fingerprint(plan.apiRelease) !== fingerprint(contract.release) ||
      plan.policyReceipt.normalizedSha256 !== policy.normalizedSha256
    )
      throw new Error('Reviewed Terraform teardown binding differs');
    const resources = await readGcpResourceInventory(runtime.store, intent);
    assertGcpTeardownTopology(intent, resources);
    if (fingerprint(resources) !== fingerprint(plan.resources))
      throw new Error('Reviewed Terraform teardown ledger changed');
    const original = await platformIdentity(runtime, intent, contract);
    if (fingerprint(original.observation) !== fingerprint(plan.platform))
      throw new Error('Reviewed Terraform Platform ledger changed');
    const checkpointName = `gcp-tf-authorized-${approvedHash.slice(7)}.json`;
    let checkpoint;
    try {
      checkpoint = await runtime.store.read(checkpointName);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const age = Date.now() - Date.parse(plan.createdAt);
    if (
      checkpoint
        ? checkpoint.planHash !== approvedHash || !['submitting', 'applied', 'absent'].includes(checkpoint.state)
        : !Number.isFinite(age) || age < 0 || age > 5 * 60000
    )
      throw new Error('Terraform teardown authorization differs or review stale');
    let absence = await observe(runtime, intent, resources, plan.platform, signal);
    const allAbsent = () => absence.cloudAbsent === resources.length && absence.siteAbsent && absence.tokenAbsent;
    if (!checkpoint) {
      if (absence.cloudAbsent || absence.siteAbsent || absence.tokenAbsent)
        throw new Error('Initial approved destroy requires complete live inventory');
      assertGcpTerraformOwnedTransition(intent, plan.savedPlan, 'teardown', gcpTerraformResourceAddresses(intent));
      if ((await projectSavedPlan(runtime, intent, plan.savedPlan, resources, signal)) !== plan.projectionHash)
        throw new Error('Saved destroy ownership projection changed');
      await runtime.session.assertApplyReady?.();
      signal?.throwIfAborted();
      checkpoint = { planHash: approvedHash, state: 'submitting' };
      await runtime.store.write(checkpointName, checkpoint);
      onMutation?.();
      await runtime.session.apply(plan.savedPlan, runtime.environment, signal);
      checkpoint.state = 'applied';
      await runtime.store.write(checkpointName, checkpoint);
      absence = await observe(runtime, intent, resources, plan.platform, signal);
    } else if (checkpoint.state === 'absent' && !allAbsent()) throw new Error('Deleted Terraform resources reappeared');
    if (!allAbsent()) return { state: 'pending', planHash: approvedHash, phase: 'independent-absence' };
    const evidenceHash = fingerprint({ planHash: approvedHash, absence });
    await runtime.store.write(`gcp-tf-outcome-${approvedHash.slice(7)}.json`, {
      planHash: approvedHash,
      evidenceHash,
      absence,
    });
    if (checkpoint.state === 'submitting')
      await runtime.session.reconcileApplyFromEvidence(plan.savedPlan, evidenceHash.slice(7));
    checkpoint.state = 'absent';
    await runtime.store.write(checkpointName, checkpoint);
    const finalPlan = await runtime.session.planDestroy(runtime.environment, signal);
    if (
      !finalPlan.noChanges ||
      finalPlan.changes.length ||
      finalPlan.operation !== 'destroy' ||
      finalPlan.actionInvocations?.length ||
      finalPlan.engine !== 'terraform' ||
      finalPlan.deploymentId !== intent.deploymentName ||
      finalPlan.backendIdentity !== plan.savedPlan.backendIdentity ||
      finalPlan.configurationSha256 !== plan.savedPlan.configurationSha256 ||
      finalPlan.providerLockSha256 !== plan.savedPlan.providerLockSha256
    )
      throw new Error('Final Terraform destroy reconciliation is not empty/current');
    absence = await observe(runtime, intent, resources, plan.platform, signal);
    if (!allAbsent()) throw new Error('Independent Terraform absence changed during final reconciliation');
    const evidence = {
      schemaVersion: 1,
      engine: 'terraform',
      state: 'done',
      planHash: approvedHash,
      absence,
      finalPlanSha256: finalPlan.planSha256,
      observedAt: new Date().toISOString(),
    };
    await runtime.store.write(`gcp-tf-evidence-${approvedHash.slice(7)}.json`, evidence);
    return evidence;
  } finally {
    await release();
  }
}
var init_terraform_teardown = __esm(() => {
  init_process_lock();
  init_deployment_teardown();
  init_discovery();
  init_ownership();
  init_terraform_admission();
});

// plugins/gcloud/src/ce/terraform-public.ts
import { join as join18 } from 'node:path';

async function readOptional(runtime, name) {
  try {
    return await runtime.store.read(name);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
}
async function sessionBinding(runtime, intent, boundary) {
  const saved = await runtime.store.read('gcp-terraform-session-inputs.json');
  const identity = await runtime.store.read('gcp-terraform-input-identity.json');
  if (
    saved.schemaVersion !== 1 ||
    saved.inputs?.configurationVersion !== (intent.schemaVersion === 2 ? 3 : 2) ||
    intent.engine !== 'terraform' ||
    fingerprint(saved.inputs.intent) !== fingerprint(intent) ||
    fingerprint(identity.intent) !== fingerprint(intent) ||
    identity.intentFingerprint !== fingerprint(intent) ||
    identity.platformContext !== intent.platformContext ||
    saved.inputs.expectedLockSha256 !== identity.providerLockSha256 ||
    !runtime.session.readConfigurationSha256
  )
    throw new Error('Original public Terraform input binding differs');
  if (intent.sites[0].nodes.length === 3) {
    const profile = assertGcpTerraformHaProfile(intent, boundary);
    if (
      fingerprint(saved.inputs.versions) !== fingerprint(profile.versions) ||
      saved.inputs.expectedLockSha256 !== profile.providerLockSha256
    )
      throw new Error('Qualified Terraform HA provider versions or lock differ');
  }
  return {
    platformContextHash: await assertPublicTerraformContext(runtime, intent),
    inputHash: fingerprint(saved),
    configurationSha256: await runtime.session.readConfigurationSha256(),
    providerLockSha256: saved.inputs.expectedLockSha256.slice(7),
    versions: saved.inputs.versions,
  };
}
async function planPublicTerraformDeployment(runtime, platform, intent, sources, signal) {
  intent = structuredClone(intent);
  const current = await collectGcpDeploymentPrerequisites(platform, intent, sources, signal, false, 'terraform');
  const release = await acquireProcessLock(join18(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    if (await readOptional(runtime, 'gcp-tf-deploy-original-authorization.json'))
      throw new Error('Deployment must resume its original authorization');
    await verifyPublicTerraformLiveOwnership(
      runtime,
      intent,
      {
        schemaVersion: intent.schemaVersion === 2 ? 3 : 2,
        intentFingerprint: fingerprint(intent),
        receiptFingerprint: '',
        state: { sha256: '', lineage: '', serial: 0 },
        projectionHash: '',
        addresses: [],
        resources: [],
        platform: {},
        complete: false,
      },
      signal,
    );
    const binding = await sessionBinding(runtime, intent, current.boundary);
    const receipt = await runtime.session.plan(runtime.environment, signal);
    assertGcpTerraformOwnedTransition(intent, receipt, 'deploy', publicTerraformAddresses(intent));
    if (
      receipt.configurationSha256 !== binding.configurationSha256 ||
      receipt.providerLockSha256 !== binding.providerLockSha256
    )
      throw new Error('Saved-plan configuration/lock differs');
    const body = {
      schemaVersion: 2,
      operation: 'deploy',
      engine: 'terraform',
      intentFingerprint: fingerprint(intent),
      platformContext: intent.platformContext,
      apiRelease: current.boundary.release,
      contractFingerprint: current.boundary.fingerprint,
      lifecycleFingerprint: gcpDeploymentLifecycleFingerprint(intent, current.boundary),
      ...(intent.sites[0].nodes.length === 3
        ? {
            operationalContractFingerprint: current.boundary.operationalHealthContract?.contractFingerprint,
            operationalQualificationFingerprint: current.boundary.operationalHealthContract?.qualificationFingerprint,
          }
        : {}),
      policyReceipt: current.policy,
      funding: fundingBinding(current.funding),
      byolAuthorizationHash: current.byol.authorizationHash,
      discoveryFingerprint: fingerprint(current.discovery),
      preflight: current.preflight,
      binding,
      savedPlan: receipt,
      createdAt: new Date().toISOString(),
      approval: 'required',
    };
    const plan = { ...body, planHash: fingerprint(body) };
    await runtime.store.write(`gcp-tf-deploy-reviewed-${plan.planHash.slice(7)}.json`, plan);
    return plan;
  } finally {
    await release();
  }
}
function publicResult(journal, ownership) {
  const phase = journal.completionReconciliation ? 'reconciliation-required' : journal.phase;
  return {
    schemaVersion: 2,
    engine: 'terraform',
    planHash: journal.planHash,
    state: phase === 'completed' ? 'done' : phase === 'partial' ? 'partial' : 'reconciliation-required',
    phase,
    cloudProvisioning: phase === 'completed' ? 'created' : 'incomplete',
    ...(ownership ? { ownedObjects: ownership.addresses.length, ownershipHash: fingerprint(ownership) } : {}),
    ...(journal.followUp ? { finalPlanSha256: journal.followUp.planSha256 } : {}),
    registration: 'unknown',
    physicalInterfaceIdentity: 'unknown',
    platformHealth: 'unknown',
    routing: 'unknown',
    applicationTraffic: 'unknown',
    ...(phase === 'partial'
      ? { cleanup: 'separate-delete-only-review-required' }
      : phase !== 'completed'
        ? { reconciliation: 'original-attempt-inspection-required' }
        : {}),
  };
}
function assertPublicTerraformNoChange(intent, original, followUp) {
  if (
    !followUp.noChanges ||
    followUp.engine !== 'terraform' ||
    followUp.deploymentId !== intent.deploymentName ||
    followUp.backendIdentity !== original.backendIdentity ||
    followUp.configurationSha256 !== original.configurationSha256 ||
    followUp.providerLockSha256 !== original.providerLockSha256 ||
    followUp.operation ||
    followUp.actionInvocations?.length ||
    followUp.changes.some((c) => c.actions.join(',') !== 'no-op') ||
    fingerprint(followUp.changes.map((c) => c.address).sort()) !== fingerprint(publicTerraformAddresses(intent).sort())
  )
    throw new Error('Follow-up Terraform plan is not an exact no-op');
}
async function applyPublicTerraformDeployment(runtime, platform, intent, approvedHash, sources, signal, onMutation) {
  intent = structuredClone(intent);
  signal?.throwIfAborted();
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact Terraform deployment review required');
  const boundary = await sources.contract(signal);
  assertGcpTeardownProfile(intent, boundary, 'terraform');
  const release = await acquireProcessLock(join18(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    const plan = await runtime.store.read(`gcp-tf-deploy-reviewed-${approvedHash.slice(7)}.json`);
    const { planHash, ...body } = plan;
    if (
      plan.schemaVersion !== 2 ||
      plan.engine !== 'terraform' ||
      plan.operation !== 'deploy' ||
      planHash !== approvedHash ||
      fingerprint(body) !== approvedHash ||
      plan.intentFingerprint !== fingerprint(intent) ||
      plan.platformContext !== intent.platformContext ||
      fingerprint(plan.apiRelease) !== fingerprint(boundary.release) ||
      plan.contractFingerprint !== boundary.fingerprint ||
      plan.lifecycleFingerprint !== gcpDeploymentLifecycleFingerprint(intent, boundary) ||
      plan.operationalContractFingerprint !==
        (intent.sites[0].nodes.length === 3 ? boundary.operationalHealthContract?.contractFingerprint : undefined) ||
      plan.operationalQualificationFingerprint !==
        (intent.sites[0].nodes.length === 3
          ? boundary.operationalHealthContract?.qualificationFingerprint
          : undefined) ||
      fingerprint(plan.binding) !== fingerprint(await sessionBinding(runtime, intent, boundary))
    )
      throw new Error('Reviewed Terraform deployment bindings changed');
    assertGcpTerraformOwnedTransition(intent, plan.savedPlan, 'deploy', publicTerraformAddresses(intent));
    const original = await readOptional(runtime, 'gcp-tf-deploy-original-authorization.json');
    const authorization = {
      planHash: approvedHash,
      receiptFingerprint: fingerprint(plan.savedPlan),
      intentFingerprint: fingerprint(intent),
    };
    if (original && fingerprint(original) !== fingerprint(authorization))
      throw new Error('Original Terraform authorization differs');
    let journal = await readOptional(runtime, 'gcp-tf-public-deployment.json');
    if (
      journal &&
      (!original ||
        journal.schemaVersion !== 2 ||
        journal.planHash !== approvedHash ||
        journal.receiptFingerprint !== authorization.receiptFingerprint)
    )
      throw new Error('Original Terraform deployment journal differs');
    if (
      plan.savedPlan.configurationSha256 !== plan.binding.configurationSha256 ||
      plan.savedPlan.providerLockSha256 !== plan.binding.providerLockSha256
    )
      throw new Error('Reviewed saved binary bindings differ');
    if (!original) {
      if (
        !runtime.session.readApplyCheckpoint ||
        (await runtime.session.readApplyCheckpoint(plan.savedPlan)).state !== 'planned'
      )
        throw new Error('Initial saved plan is not unsubmitted');
    }
    if (!original) {
      const age = Date.now() - Date.parse(plan.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Initial Terraform review is stale');
    }
    const current = await collectGcpDeploymentPrerequisites(platform, intent, sources, signal, !!original, 'terraform');
    if (
      current.policy.normalizedSha256 !== plan.policyReceipt.normalizedSha256 ||
      fingerprint(fundingBinding(current.funding)) !== fingerprint(plan.funding) ||
      current.byol.authorizationHash !== plan.byolAuthorizationHash ||
      current.boundary.fingerprint !== plan.contractFingerprint ||
      gcpDeploymentLifecycleFingerprint(intent, current.boundary) !== plan.lifecycleFingerprint
    )
      throw new Error('Reviewed prerequisites/funding/BYOL changed');
    signal?.throwIfAborted();
    if (!original) {
      const age = Date.now() - Date.parse(plan.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000)
        throw new Error('Initial Terraform review expired during qualification');
      await runtime.session.assertApplyReady?.();
      signal?.throwIfAborted();
      await runtime.store.write('gcp-tf-deploy-original-authorization.json', authorization);
    }
    journal ??= {
      schemaVersion: 2,
      planHash: approvedHash,
      receiptFingerprint: authorization.receiptFingerprint,
      phase: 'authorized',
    };
    await runtime.store.write('gcp-tf-public-deployment.json', journal);
    let ownership = await readOptional(runtime, 'gcp-tf-public-ownership.json');
    if (journal.phase === 'completed') {
      try {
        if (!ownership?.complete || !journal.followUp || !journal.finalState || !runtime.session.readStateIdentity)
          throw new Error('Completed Terraform evidence missing');
        assertPublicTerraformNoChange(intent, plan.savedPlan, journal.followUp);
        if (fingerprint(journal.finalState) !== fingerprint(await runtime.session.readStateIdentity()))
          throw new Error('Completed Terraform state binding changed');
        await verifyPublicTerraformLiveOwnership(runtime, intent, ownership, signal, false);
        delete journal.completionReconciliation;
      } catch {
        signal?.throwIfAborted();
        journal.completionReconciliation = true;
      }
      await runtime.store.write('gcp-tf-public-deployment.json', journal);
      return publicResult(journal, ownership);
    }
    try {
      if (journal.phase !== 'reconciling') {
        if (!runtime.session.readApplyCheckpoint)
          throw new Error('Original executor/checkpoint inspection unavailable');
        const checkpoint = await runtime.session.readApplyCheckpoint(plan.savedPlan);
        if (checkpoint.state === 'planned') {
          if (!['authorized', 'submitting'].includes(journal.phase))
            throw new Error('Consumed submission reverted to planned');
          await runtime.session.assertApplyReady?.();
          signal?.throwIfAborted();
          journal.phase = 'submitting';
          await runtime.store.write('gcp-tf-public-deployment.json', journal);
          signal?.throwIfAborted();
          onMutation?.();
          try {
            await runtime.session.apply(plan.savedPlan, runtime.environment, signal);
          } catch {
            signal?.throwIfAborted();
          }
          const submitted = await runtime.session.readApplyCheckpoint(plan.savedPlan);
          if (submitted.state === 'planned') return publicResult(journal);
        }
        journal.phase = 'inspecting';
        await runtime.store.write('gcp-tf-public-deployment.json', journal);
        const inspected = await inspectPublicTerraformOwnership(runtime, intent, plan.savedPlan, signal);
        if (ownership && fingerprint(ownership) !== fingerprint(inspected))
          throw new Error('Original ownership snapshot changed');
        ownership = inspected;
        await runtime.store.write('gcp-tf-public-ownership.json', ownership);
        for (const resource of ownership.resources) await recordGcpResource(runtime.store, resource);
        if (!ownership.complete) {
          journal.phase = 'partial';
          await runtime.store.write('gcp-tf-public-deployment.json', journal);
          return publicResult(journal, ownership);
        }
        journal.phase = 'ownership-captured';
        await runtime.store.write('gcp-tf-public-deployment.json', journal);
        const applied = await runtime.session.readApplyCheckpoint(plan.savedPlan);
        if (applied.state === 'applying')
          await runtime.session.reconcileApplyFromEvidence(plan.savedPlan, fingerprint(ownership).slice(7));
        journal.phase = 'reconciling';
        await runtime.store.write('gcp-tf-public-deployment.json', journal);
      }
      if (!ownership?.complete) throw new Error('Complete ownership evidence required before follow-up');
      await verifyPublicTerraformLiveOwnership(runtime, intent, ownership, signal, false);
      if (!runtime.session.readStateIdentity) throw new Error('Stable owning state binding unavailable');
      const before = await runtime.session.readStateIdentity();
      if (before.lineage !== ownership.state.lineage || before.serial < ownership.state.serial)
        throw new Error('Foreign or rolled-back completion state');
      journal.followUp = await runtime.session.plan(runtime.environment, signal);
      assertPublicTerraformNoChange(intent, plan.savedPlan, journal.followUp);
      const finalState = await runtime.session.readStateIdentity();
      if (fingerprint(before) !== fingerprint(finalState))
        throw new Error('Completion state changed during no-op verification');
      await verifyPublicTerraformLiveOwnership(runtime, intent, ownership, signal, false);
      journal.finalState = finalState;
      journal.phase = 'completed';
      await runtime.store.write('gcp-tf-public-deployment.json', journal);
      return publicResult(journal, ownership);
    } catch (_error) {
      signal?.throwIfAborted();
      if (journal.phase !== 'reconciling') journal.phase = 'reconciliation-required';
      await runtime.store.write('gcp-tf-public-deployment.json', journal);
      return publicResult(journal);
    }
  } finally {
    await release();
  }
}
var init_terraform_public = __esm(() => {
  init_process_lock();
  init_deployment_review();
  init_deployment_teardown();
  init_discovery();
  init_ownership();
  init_terraform_context();
  init_terraform_ha_profile();
  init_terraform_public_ownership();
  init_terraform_public_teardown();
  init_terraform_teardown();
});

// plugins/gcloud/src/ce/terraform-public-teardown.ts
import { join as join19 } from 'node:path';

async function verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal, allowAbsent = true) {
  if (
    owned.schemaVersion !== (intent.schemaVersion === 2 ? 3 : 2) ||
    owned.intentFingerprint !== fingerprint(intent) ||
    new Set(owned.addresses).size !== owned.addresses.length ||
    owned.addresses.some((a) => !publicTerraformAddresses(intent).includes(a))
  )
    throw new Error('Original Terraform ownership binding differs');
  const absent = [];
  const addresses = publicTerraformAddresses(intent),
    scope = publicTerraformCloudScope(intent);
  const observations = await mapCleanupObservations(
    scope,
    async (expected, n) => {
      const original = owned.resources.find((resource) => resource.selfLink === expected.selfLink);
      const live = await observeGcpTeardownResource(runtime.api, expected, signal);
      if (
        live ? !original || original.id !== live.id || original.selfLink !== live.selfLink : !!original && !allowAbsent
      )
        throw new Error('Original cloud identity replaced or unavailable');
      return live ? undefined : addresses[n];
    },
    signal,
    readCleanupObservationConcurrency(runtime.api),
  );
  for (const address of observations) if (address !== undefined) absent.push(address);
  if (intent.schemaVersion === 2) {
    const present = owned.resources.filter(
      (row) =>
        !absent.includes(
          publicTerraformAddresses(intent)[scope.findIndex((expected) => expected.selfLink === row.selfLink)],
        ),
    );
    await assertOriginalObserverLiveBindings(runtime, intent, present, signal);
  }
  for (const { address, absent: isAbsent, hash } of await observePublicTerraformPlatform(runtime, intent, signal)) {
    if (
      isAbsent
        ? !!owned.platform[address] && !allowAbsent
        : !owned.platform[address] || hash !== owned.platform[address]
    )
      throw new Error('Original XC identity replaced or unavailable');
    if (isAbsent) absent.push(address);
  }
  return absent;
}
async function stableState(runtime) {
  if (!runtime.session.readStateIdentity) throw new Error('Stable owning state binding unavailable');
  return runtime.session.readStateIdentity();
}
async function readPublicTerraformCleanupOwnership(runtime, intent) {
  if (runtime.capturedTeardownOrigin !== undefined && runtime.appliedSourceTeardownOrigin !== undefined)
    throw new Error('Ambiguous original Terraform source origins');
  if (runtime.appliedSourceTeardownOrigin !== undefined)
    return readGcpAppliedSourceTeardownOrigin(runtime.appliedSourceTeardownOrigin, intent);
  if (runtime.capturedTeardownOrigin !== undefined)
    return readGcpCapturedTeardownOrigin(runtime.capturedTeardownOrigin, intent);
  const original = await runtime.store.read('gcp-tf-deploy-original-authorization.json');
  const owned = await runtime.store.read('gcp-tf-public-ownership.json');
  const journal = await runtime.store.read('gcp-tf-public-deployment.json');
  if (
    original.intentFingerprint !== fingerprint(intent) ||
    owned.intentFingerprint !== fingerprint(intent) ||
    owned.receiptFingerprint !== original.receiptFingerprint ||
    journal.planHash !== original.planHash ||
    journal.receiptFingerprint !== original.receiptFingerprint ||
    !['completed', 'partial'].includes(journal.phase)
  )
    throw new Error('Reconciled original creation subset required for cleanup');
  return { original, owned };
}
function assertDeleteOnly(intent, receipt, addresses) {
  if (!addresses.length) {
    if (
      !receipt.noChanges ||
      receipt.changes.length ||
      receipt.operation !== 'destroy' ||
      receipt.actionInvocations?.length
    )
      throw new Error('Expected empty destroy plan');
  } else assertGcpTerraformOwnedTransition(intent, receipt, 'teardown', addresses);
}
function assertFinalDestroy(intent, original, final) {
  assertDeleteOnly(intent, final, []);
  if (
    final.engine !== 'terraform' ||
    final.deploymentId !== intent.deploymentName ||
    final.backendIdentity !== original.backendIdentity ||
    final.configurationSha256 !== original.configurationSha256 ||
    final.providerLockSha256 !== original.providerLockSha256
  )
    throw new Error('Final empty destroy ownership binding differs');
}
async function projectDestroy(runtime, intent, receipt, owned, absent, signal) {
  const selections = publicTerraformSelections(intent);
  const fields = await runtime.session.readPlannedResourceFields(receipt, selections, runtime.environment, signal);
  if (fingerprint(Object.keys(fields).sort()) !== fingerprint(Object.keys(selections).sort()))
    throw new Error('Destroy projection escaped owning configuration');
  const remaining = [];
  for (const [address, value] of Object.entries(fields)) {
    if (!value) {
      if (!absent.includes(address)) throw new Error('Live object is missing from owning state');
      continue;
    }
    if (
      absent.includes(address) ||
      !owned.addresses.includes(address) ||
      fingerprint(Object.keys(value).sort()) !== fingerprint(selections[address].slice().sort())
    )
      throw new Error('Destroy projection contains absent, foreign or sensitive identity');
    if (address.startsWith('xcsh_')) {
      const binding = publicTerraformPlatformScope(intent).find((row) => row.address === address);
      const tokenName = binding && 'tokenName' in binding ? binding.tokenName : undefined;
      if (
        !binding ||
        value.creation_identity_sha256 !== owned.platform[address] ||
        value.namespace !== 'system' ||
        value.name !== (tokenName ?? binding.siteName) ||
        (tokenName && value.site_name !== binding.siteName)
      )
        throw new Error('Destroy XC original identity differs');
    } else {
      const resource = owned.resources.find((r) => r.selfLink === value.self_link);
      const field = address.startsWith('google_compute_instance.')
        ? 'instance_id'
        : address.startsWith('google_compute_disk.')
          ? 'disk_id'
          : address.startsWith('google_compute_network.')
            ? 'numeric_id'
            : address.startsWith('google_compute_firewall.')
              ? 'firewall_id'
              : 'subnetwork_id';
      if (resource && address.startsWith('google_compute_firewall.'))
        await assertOriginalFirewallInsert(runtime, intent, value, resource.id, signal);
      if (
        !resource ||
        (address.startsWith('google_compute_firewall.') ? false : String(value[field]) !== resource.id) ||
        value.project !== intent.project ||
        value.name !== resource.selfLink.split('/').at(-1)
      )
        throw new Error('Destroy cloud original identity differs');
    }
    remaining.push(address);
  }
  assertDeleteOnly(intent, receipt, remaining);
  return { remaining, projectionHash: fingerprint(fields) };
}
async function planPublicTerraformTeardown(runtime, intent, contract, policy, signal) {
  const lifecycleFingerprint = await resolveGcpTerraformTeardownLifecycle(runtime, intent, contract);
  await assertPublicTerraformContext(runtime, intent);
  assertGcpTeardownPolicyFresh(policy);
  const release = await acquireProcessLock(join19(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    const { original, owned } = await readPublicTerraformCleanupOwnership(runtime, intent);
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
    const before = await stableState(runtime);
    if (before.lineage !== owned.state.lineage || before.serial < owned.state.serial)
      throw new Error('Foreign or rolled-back cleanup state');
    const receipt = await runtime.session.planDestroy(runtime.environment, signal);
    const projection = await projectDestroy(runtime, intent, receipt, owned, absent, signal);
    const state = await stableState(runtime);
    if (state.lineage !== before.lineage || state.serial < before.serial)
      throw new Error('Cleanup state lineage changed');
    const body = {
      schemaVersion: intent.schemaVersion === 2 ? 3 : 2,
      operation: 'teardown',
      engine: 'terraform',
      intentFingerprint: fingerprint(intent),
      apiRelease: contract.release,
      ...(intent.sites[0].nodes.length === 3 ? { lifecycleFingerprint } : {}),
      policyReceipt: policy,
      originalAuthorization: original,
      ownershipHash: fingerprint(owned),
      state,
      savedPlan: receipt,
      ...projection,
      createdAt: new Date().toISOString(),
    };
    const plan = { ...body, planHash: fingerprint(body) };
    await runtime.store.write(`gcp-tf-public-cleanup-reviewed-${plan.planHash.slice(7)}.json`, plan);
    return plan;
  } finally {
    await release();
  }
}
async function applyPublicTerraformTeardown(runtime, intent, contract, policy, approvedHash, signal, onMutation) {
  const lifecycleFingerprint = await resolveGcpTerraformTeardownLifecycle(runtime, intent, contract);
  await assertPublicTerraformContext(runtime, intent);
  assertGcpTeardownPolicyFresh(policy);
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact cleanup review required');
  const release = await acquireProcessLock(join19(runtime.store.directory, '.gcp-deployment-lock'));
  try {
    const plan = await runtime.store.read(`gcp-tf-public-cleanup-reviewed-${approvedHash.slice(7)}.json`);
    const { planHash, ...body } = plan;
    if (
      plan.schemaVersion !== (intent.schemaVersion === 2 ? 3 : 2) ||
      plan.operation !== 'teardown' ||
      plan.engine !== 'terraform' ||
      planHash !== approvedHash ||
      fingerprint(body) !== approvedHash ||
      plan.intentFingerprint !== fingerprint(intent) ||
      fingerprint(plan.apiRelease) !== fingerprint(contract.release) ||
      plan.lifecycleFingerprint !== lifecycleFingerprint ||
      plan.policyReceipt.normalizedSha256 !== policy.normalizedSha256
    )
      throw new Error('Reviewed cleanup binding changed');
    const { original, owned } = await readPublicTerraformCleanupOwnership(runtime, intent);
    if (fingerprint(original) !== fingerprint(plan.originalAuthorization) || fingerprint(owned) !== plan.ownershipHash)
      throw new Error('Original cleanup attempt changed');
    const name = `gcp-tf-public-cleanup-authorized-${approvedHash.slice(7)}.json`;
    let journal = await readOptional(runtime, name);
    if (
      journal &&
      (journal.planHash !== approvedHash || !['authorized', 'submitting', 'applied', 'absent'].includes(journal.phase))
    )
      throw new Error('Cleanup authorization changed');
    let absent = await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
    if (!journal) {
      const age = Date.now() - Date.parse(plan.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Initial cleanup review is stale');
      if (fingerprint(await stableState(runtime)) !== fingerprint(plan.state))
        throw new Error('Reviewed stable cleanup state changed');
      const projection = await projectDestroy(runtime, intent, plan.savedPlan, owned, absent, signal);
      if (
        projection.projectionHash !== plan.projectionHash ||
        fingerprint(projection.remaining) !== fingerprint(plan.remaining)
      )
        throw new Error('Reviewed delete projection changed');
      journal = { planHash: approvedHash, phase: 'authorized' };
      await runtime.store.write(name, journal);
    }
    if (['authorized', 'submitting'].includes(journal.phase)) {
      if (plan.remaining.length) {
        if (!runtime.session.readApplyCheckpoint) throw new Error('Executor/checkpoint inspection unavailable');
        const checkpoint = await runtime.session.readApplyCheckpoint(plan.savedPlan);
        if (checkpoint.state === 'planned') {
          if (fingerprint(await stableState(runtime)) !== fingerprint(plan.state))
            throw new Error('Authorized cleanup state changed before submission');
          await runtime.session.assertApplyReady?.();
          signal?.throwIfAborted();
          journal.phase = 'submitting';
          await runtime.store.write(name, journal);
          signal?.throwIfAborted();
          onMutation?.();
          try {
            await runtime.session.apply(plan.savedPlan, runtime.environment, signal);
          } catch {
            signal?.throwIfAborted();
          }
        }
      }
      absent = await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
      if (absent.length !== publicTerraformAddresses(intent).length)
        return {
          state: 'reconciliation-required',
          phase: 'partial-cleanup',
          planHash: approvedHash,
          engine: 'terraform',
          reconciliation: 'new-delete-only-review-required',
        };
      if (plan.remaining.length) {
        const checkpoint = await runtime.session.readApplyCheckpoint?.(plan.savedPlan);
        if (!checkpoint) throw new Error('Original cleanup checkpoint unavailable');
        if (checkpoint.state === 'applying')
          await runtime.session.reconcileApplyFromEvidence(
            plan.savedPlan,
            fingerprint({ planHash: approvedHash, absent }).slice(7),
          );
        else if (checkpoint.state !== 'applied') throw new Error('Unsubmitted cleanup cannot be attested');
      }
      journal.phase = 'applied';
      await runtime.store.write(name, journal);
    }
    if (absent.length !== publicTerraformAddresses(intent).length)
      throw new Error('Resources reappeared after cleanup');
    if (journal.phase !== 'absent') {
      const before = await stableState(runtime);
      const finalPlan = await runtime.session.planDestroy(runtime.environment, signal);
      assertFinalDestroy(intent, plan.savedPlan, finalPlan);
      const finalState = await stableState(runtime);
      if (fingerprint(before) !== fingerprint(finalState))
        throw new Error('Final empty destroy state changed during verification');
      const after = await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
      if (after.length !== publicTerraformAddresses(intent).length) throw new Error('Independent absence changed');
      journal = { ...journal, phase: 'absent', finalPlan, finalState };
      await runtime.store.write(name, journal);
    }
    if (!journal.finalPlan) throw new Error('Final empty destroy receipt unavailable');
    assertFinalDestroy(intent, plan.savedPlan, journal.finalPlan);
    if (!journal.finalState || fingerprint(journal.finalState) !== fingerprint(await stableState(runtime)))
      throw new Error('Final empty destroy state binding changed');
    return {
      schemaVersion: intent.schemaVersion === 2 ? 3 : 2,
      engine: 'terraform',
      state: 'done',
      phase: 'independent-absence',
      planHash: approvedHash,
      absentObjects: absent.length,
      finalPlanSha256: journal.finalPlan?.planSha256,
    };
  } finally {
    await release();
  }
}
var init_terraform_public_teardown = __esm(() => {
  init_process_lock();
  init_applied_source_teardown_origin();
  init_bounded_cleanup_observations();
  init_captured_teardown_origin();
  init_deployment_teardown();
  init_discovery();
  init_terraform_context();
  init_terraform_public();
  init_terraform_public_ownership();
  init_terraform_teardown();
});

// plugins/gcloud/src/ce/capture-cleanup-admission.ts
import { randomUUID as randomUUID7 } from 'node:crypto';
import { constants as constants6 } from 'node:fs';
import { lstat as lstat12, mkdir as mkdir6, open as open6, realpath as realpath10 } from 'node:fs/promises';
import { join as join20 } from 'node:path';

async function preserveEmptyOriginalProof(inspection) {
  if (process.platform !== 'linux') throw new Error('Original GCP cleanup capture requires Linux');
  const base = join20(inspection.directory, 'capture-cleanup-verification');
  try {
    await mkdir6(base, { mode: 448 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const ownedDirectory = async (path) => {
    const metadata = await lstat12(path);
    if (
      !metadata.isDirectory() ||
      metadata.isSymbolicLink() ||
      metadata.uid !== process.getuid?.() ||
      (metadata.mode & 511) !== 448 ||
      (await realpath10(path)) !== path
    )
      throw new Error('Original private cleanup verification directory required');
    return metadata;
  };
  await ownedDirectory(base);
  const directory = join20(base, randomUUID7());
  await mkdir6(directory, { mode: 448 });
  const original = await ownedDirectory(directory);
  const descriptor = await open6(directory, constants6.O_RDONLY | constants6.O_DIRECTORY | constants6.O_NOFOLLOW);
  try {
    const opened = await descriptor.stat();
    if (
      opened.dev !== original.dev ||
      opened.ino !== original.ino ||
      opened.uid !== original.uid ||
      opened.mode !== original.mode
    )
      throw new Error('Original cleanup verification directory changed before write');
    const journal = await owned(join20(inspection.directory, 'plan-receipt.json'));
    const binary = await owned(join20(inspection.directory, 'saved.tfplan'));
    if (
      journal.binding.sha256 !== inspection.inputs['plan-receipt.json'].sha256 ||
      binary.binding.sha256 !== inspection.receipt.planSha256
    )
      throw new Error('Original empty cleanup checkpoint or binary changed');
    for (const [name, bytes] of [
      ['original-empty-create.private.json', journal.bytes],
      ['saved-create.tfplan', binary.bytes],
    ]) {
      const file = await open6(
        `/proc/self/fd/${descriptor.fd}/${name}`,
        constants6.O_WRONLY | constants6.O_CREAT | constants6.O_EXCL | constants6.O_NOFOLLOW,
        256,
      );
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
    }
    const current = await ownedDirectory(directory);
    if (current.dev !== opened.dev || current.ino !== opened.ino)
      throw new Error('Original private cleanup verification directory replaced');
  } finally {
    await descriptor.close();
  }
  return freeze5({
    schemaVersion: 1,
    kind: 'original-empty-create-state-verification',
    checkpoint: (await owned(join20(directory, 'original-empty-create.private.json'))).binding,
    savedPlan: (await owned(join20(directory, 'saved-create.tfplan'))).binding,
    receipt: structuredClone(inspection.receipt),
  });
}
function boundedGcpCleanupObservers(api, observePlatform) {
  const exec = api.exec.bind(api);
  const observation = {
    api: {
      exec: async (command, args, options = {}) => {
        const bounded = gcpCleanupSignal(60000, options.signal);
        const result = await exec(command, args, { ...options, signal: bounded });
        bounded.throwIfAborted();
        return result;
      },
    },
    observePlatform: async (site, token, parent) => {
      const bounded = gcpCleanupSignal(60000, parent);
      const result = await observePlatform(site, token, bounded);
      bounded.throwIfAborted();
      return result;
    },
  };
  bindCleanupObservationConcurrency(observation.api, readCleanupObservationConcurrency(api));
  return observation;
}
async function openGcpCaptureCleanupAdmission(input, signal) {
  const intent = structuredClone(input.intent);
  const original = input.inspection;
  const inspection = {
    directory: original.directory,
    inputs: structuredClone(original.inputs),
    receipt: structuredClone(original.receipt),
    selections: publicTerraformSelections(intent),
    environment: { ...original.environment },
    execute: original.execute,
    assertIndependentClosure: original.assertIndependentClosure.bind(original),
  };
  const closure = inspection.assertIndependentClosure;
  const signalFor = gcpCleanupSignal;
  const openingSignal = signalFor(300000, signal);
  const observation = boundedGcpCleanupObservers(input.api, input.observePlatform);
  const monitor = await monitorOriginalInputs(inspection.inputs);
  let scopeMonitor;
  let stateMonitor;
  let closed = false,
    returned = false,
    liveRead = false;
  let refusal;
  const close = () => {
    closed = true;
    scopeMonitor?.close();
    stateMonitor?.close();
  };
  const assertScope = async () => {
    if (closed) throw new Error('Original GCP cleanup admission retired');
    if (refusal) throw refusal;
    if (!scopeMonitor) throw new Error('Original GCP cleanup scope is unavailable');
    await scopeMonitor.assertOriginal();
    await assertExecutorProcessGroupAbsent(join20(inspection.directory, '.terraform-executor-lock'));
    await closure();
    await scopeMonitor.assertOriginal();
    if (closed) throw new Error('Original GCP cleanup admission retired during inspection');
  };
  try {
    await monitor.assertOriginal();
    const manifestFile = await owned(join20(inspection.directory, 'deployment.json'));
    const manifest = decodeEvidenceObject(manifestFile.bytes);
    const scope = manifest.scope;
    if (
      manifest.engine !== 'terraform' ||
      manifest.deploymentId !== intent.deploymentName ||
      scope?.cloud !== 'gcp' ||
      scope.account !== intent.project ||
      scope.region !== intent.region
    )
      throw new Error('Original GCP capture cleanup manifest scope differs');
    const stateFile = await owned(join20(inspection.directory, 'terraform.tfstate'));
    const candidate = readGcpCaptureCleanupStateCandidate({
      intent,
      createReceipt: inspection.receipt,
      bytes: stateFile.bytes,
      expectedStateSha256: inspection.inputs['terraform.tfstate'].sha256,
    });
    await monitor.assertOriginal();
    const runtime = {
      ...observation,
      environment: inspection.environment,
      session: {
        readApplyAttemptResourceFields: async (receipt, selections, environment, parent) => {
          if (
            fingerprint(receipt) !== fingerprint(inspection.receipt) ||
            fingerprint(selections) !== fingerprint(inspection.selections) ||
            fingerprint(environment) !== fingerprint(inspection.environment)
          )
            throw new Error('Original GCP cleanup read request differs');
          return readCaptureCleanupAttemptResourceFields(inspection, parent);
        },
      },
    };
    const owned2 = await inspectPublicTerraformOwnership(runtime, intent, inspection.receipt, openingSignal);
    if (
      fingerprint(owned2.state) !== fingerprint(candidate.state) ||
      fingerprint(owned2.addresses.slice().sort()) !== fingerprint(candidate.resources.map((row) => row.address).sort())
    )
      throw new Error('Original GCP cleanup candidate and independent owning snapshot differ');
    await verifyPublicTerraformLiveOwnership(observation, intent, owned2, openingSignal, false);
    await monitor.assertOriginal();
    openingSignal.throwIfAborted();
    const retained = {};
    for (const name of ['deployment.json', 'main.tf.json', '.terraform.lock.hcl', 'deployment.tfrc'])
      retained[name] = inspection.inputs[name];
    const lockNames = ['claim.json', 'lifetime.json', 'capture-unresolved.json'];
    const retainedLockInputs = {};
    for (const name of lockNames) {
      retained[`lock:${name}`] = inspection.inputs[`lock:${name}`];
      retainedLockInputs[name] = inspection.inputs[`lock:${name}`];
    }
    scopeMonitor = await monitorOriginalInputs(retained);
    stateMonitor = await monitorOriginalInputs({ state: inspection.inputs['terraform.tfstate'] });
    await assertScope();
    const ownership = freeze5(structuredClone(owned2));
    const emptyOriginal = candidate.resources.length ? undefined : await preserveEmptyOriginalProof(inspection);
    await monitor.assertOriginal();
    const recovery = freeze5({
      deploymentId: intent.deploymentName,
      deploymentManifestSha256: inspection.inputs['deployment.json'].sha256,
      state: candidate.state,
      resources: candidate.resources,
      retainedLockInputs,
      retainedLockSha256: Object.fromEntries(lockNames.map((name) => [name, retainedLockInputs[name].sha256])),
      ...(emptyOriginal ? { emptyOriginal } : {}),
      assertIndependentClosure: assertScope,
    });
    const assertLiveOwnership = async (parent) => {
      if (liveRead) throw new Error('Original GCP cleanup ownership inspection is already running');
      liveRead = true;
      try {
        await assertScope();
        await stateMonitor?.assertOriginal();
        const began = linuxMonotonicMs();
        const bounded = signalFor(300000, parent);
        const absent = await verifyPublicTerraformLiveOwnership(observation, intent, ownership, bounded, false);
        await stateMonitor?.assertOriginal();
        await assertScope();
        bounded.throwIfAborted();
        if (linuxMonotonicMs() - began >= 300000) throw new Error('Original GCP cleanup ownership observation expired');
        return absent;
      } catch (error) {
        refusal ??= error;
        throw error;
      } finally {
        liveRead = false;
      }
    };
    returned = true;
    return Object.freeze({
      schemaVersion: 1,
      kind: 'gcp-capture-cleanup-admission',
      candidate,
      ownership,
      recovery,
      emptyOriginalState: candidate.resources.length === 0,
      executionAuthorized: false,
      assertLiveOwnership,
      close,
    });
  } finally {
    monitor.close();
    if (!returned) close();
  }
}
var freeze5 = (value) => {
    if (value && typeof value === 'object') {
      for (const nested of Object.values(value)) freeze5(nested);
      Object.freeze(value);
    }
    return value;
  },
  gcpCleanupSignal = (milliseconds, parent) =>
    parent ? AbortSignal.any([parent, AbortSignal.timeout(milliseconds)]) : AbortSignal.timeout(milliseconds);
var init_capture_cleanup_admission = __esm(() => {
  init_process_lock();
  init_evidence_json();
  init_installed_runtime();
  init_linux_clock();
  init_original_input_monitor();
  init_runner();
  init_bounded_cleanup_observations();
  init_capture_cleanup_state();
  init_discovery();
  init_terraform_public_ownership();
  init_terraform_public_teardown();
});

// plugins/gcloud/src/ce/initial-qualification.ts
function assertInitialGcpQualificationScope(intent) {
  intent = structuredClone(intent);
  validateIntent(intent);
  const nodes = intent.sites[0]?.nodes;
  if (
    intent.schemaVersion !== 2 ||
    intent.engine !== 'terraform' ||
    intent.operation !== 'deploy' ||
    intent.region !== 'northamerica-northeast1' ||
    intent.machineType !== 'n2-standard-8' ||
    intent.diskGiB !== 80 ||
    !intent.image.name.endsWith('-byol') ||
    intent.sites.length !== 1 ||
    nodes?.length !== 3 ||
    !intent.observer ||
    intent.egress.mode !== 'external-ip' ||
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0 ||
    fingerprint(nodes.map((node) => node.zone).sort()) !==
      fingerprint(['northamerica-northeast1-a', 'northamerica-northeast1-b', 'northamerica-northeast1-c']) ||
    nodes.some((node) => fingerprint(node.interfaces) !== fingerprint(nodes[0].interfaces))
  )
    throw new Error('Exact initial three-node Terraform qualification scope required');
  const translated = translateGcpTerraformObserverSiteCompute(
    intent,
    GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    intent.observer,
  );
  return {
    schemaVersion: 1,
    kind: 'initial-gcp-terraform-ha-qualification',
    intentFingerprint: fingerprint(intent),
    inventory: translated.inventory,
    configurationFingerprint: fingerprint(translated.configuration),
    originalOperationMs: 7200000,
    finalReserveMs: 300000,
    executionAuthorized: false,
    publicationQualified: false,
  };
}
async function collectInitialGcpQualificationPrerequisites(intent, sources, signal) {
  intent = structuredClone(intent);
  signal?.throwIfAborted();
  const scope = assertInitialGcpQualificationScope(intent);
  const boundary = await sources.contract(signal);
  if (
    fingerprint(boundary.release) !== fingerprint(GCP_CE_API_RELEASE) ||
    boundary.reason !== 'gcp_provider_requires_consumer_qualification' ||
    !boundary.observations ||
    !boundary.haObservations ||
    boundary.singleNodeLifecycle?.availability !== 'evidence_backed_single_node' ||
    boundary.singleNodeLifecycle.node_count !== 1 ||
    boundary.singleNodeLifecycle.interface_count !== 2 ||
    boundary.singleNodeLifecycle.consumer_runtime_qualification_required !== true ||
    fingerprint(boundary.observations) !==
      fingerprint({
        configuration: '/api/config/namespaces/system/securemesh_site_v2s/{site}',
        registrations: '/api/register/namespaces/system/registrations_by_site/{site}',
        health: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health',
      }) ||
    fingerprint(boundary.haObservations) !==
      fingerprint({
        componentStatus: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/ves-system/status?cached=false',
        serviceInventory: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/list-service',
      })
  )
    throw new Error('Verified immutable GCP bootstrap and observation mapping required');
  const prerequisites = await collectGcpDeploymentFacts(intent, sources, boundary, signal);
  return { ...scope, prerequisites };
}
var init_initial_qualification = __esm(() => {
  init_contract();
  init_deployment_review();
  init_discovery();
  init_observer_plan();
  init_terraform_public_artifacts();
  init_validation();
});

// plugins/terraform/src/installed-cleanup-service.ts
import { lstat as lstat13 } from 'node:fs/promises';
import { join as join21 } from 'node:path';

async function openInstalledGcpCleanupExecution(input) {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    platform = input.platform;
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region
  )
    throw new Error('Original GCP creation owner required for installed cleanup');
  const store = await platform.storage(owner),
    directory = store.directory;
  let unsubmitted;
  let hasUnsubmitted = true;
  try {
    await lstat13(join21(directory, unsubmittedGcpCreateReferenceName(receipt)));
  } catch (error) {
    if (error.code === 'ENOENT') hasUnsubmitted = false;
    else throw error;
  }
  if (hasUnsubmitted) {
    unsubmitted = await recoverUnsubmittedGcpCreateSource({
      store,
      owner,
      deployment,
      receipt,
      ...(input.original ? { expectedReference: input.original.reference } : {}),
    });
  }
  const durable = unsubmitted
    ? durableUnsubmittedGcpCreateSource(unsubmitted, owner, deployment, receipt, join21(directory, owner.deploymentId))
    : input.original
      ? await openDurableGcpCreateSource({
          store,
          owner,
          deployment,
          receipt,
          original: input.original,
          platform,
        })
      : undefined;
  let source;
  try {
    source = await recoverClosedGcpCreateReaders({
      store,
      owner,
      deployment,
      receipt,
      ...(durable ? { durable } : {}),
    });
  } catch (error) {
    durable?.close();
    throw error;
  }
  let runtime;
  let readerReference;
  try {
    readerReference = durable
      ? await source.readReference()
      : await readClosedGcpCreateReaderReference({ store, owner, deployment, receipt, capture: source });
    runtime = await input.resolveRuntime({
      owner,
      deployment,
      directory,
      resume: true,
      platform,
      cleanupSource: source,
    });
    if (!runtime.execute || !runtime.googleAdc)
      throw new Error('Installed cleanup requires the original compiled executor and Google ADC policy');
  } catch (error) {
    source.close();
    throw error;
  }
  const execute = runtime.execute,
    policy = runtime.googleAdc;
  if (!execute || !policy) {
    source.close();
    throw new Error('Installed cleanup execution policy unavailable');
  }
  let adc;
  let lease;
  let retiring = false,
    active = 0,
    disposal;
  const guard = async () => {
    await source.assertIndependentClosure();
    await store.verify();
    const current = await platform.storage(owner);
    if (
      current.directory !== directory ||
      fingerprint(current.owner) !== fingerprint(owner) ||
      fingerprint(store.owner) !== fingerprint(owner)
    )
      throw new Error('Original installed cleanup storage changed');
    await store.readImmutableBytes(readerReference);
    await source.assertIndependentClosure();
  };
  const acquire = () =>
    (adc ??= (async () => {
      await guard();
      lease = await policy.acquire({
        owner: structuredClone(owner),
        deployment: structuredClone(deployment),
        directory,
        resume: true,
      });
      return openGoogleAdcSession(lease, {
        owner,
        directory,
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
      });
    })());
  const withAdc = async (operation) => {
    if (retiring) throw new Error('Original installed cleanup execution retired');
    active++;
    try {
      await guard();
      return await operation(await acquire());
    } finally {
      active--;
    }
  };
  const guardedExecute = (invocation) =>
    withAdc(async (session) => {
      if (invocation.cwd !== join21(directory, owner.deploymentId))
        throw new Error('Original installed cleanup execution directory differs');
      const environment = { ...invocation.env, ...session.environment() };
      if (
        invocation.env.GOOGLE_APPLICATION_CREDENTIALS !== undefined &&
        invocation.env.GOOGLE_APPLICATION_CREDENTIALS !== environment.GOOGLE_APPLICATION_CREDENTIALS
      )
        throw new Error('Original installed cleanup ADC source differs');
      await session.verify(environment);
      return withFinalCheck(
        () => execute({ ...invocation, env: environment }),
        async () => {
          await session.verify(environment);
          await guard();
        },
        'Original installed cleanup execution and source verification failed',
      );
    });
  return Object.freeze({
    executionAuthorized: false,
    ...(unsubmitted
      ? {
          unsubmittedReference: unsubmitted.reference,
          readAbsentState: async () => {
            await guard();
            const parent = unsubmitted.originalInputs['deployment.json'].expectedParentIdentity;
            if (!parent) throw new Error('Original no-state directory identity missing');
            return {
              presence: 'absent',
              directoryIdentitySha256: fingerprint(parent),
              observedAt: new Date().toISOString(),
            };
          },
        }
      : {}),
    readerReference,
    execute: guardedExecute,
    openSession: async (recovery) => {
      if (retiring) throw new Error('Original installed cleanup session retired');
      await guard();
      if (unsubmitted && recovery) throw new Error('No-state verification cannot adopt a captured state recovery');
      const service = createCeTerraformService(async () => platform, {
        ...(unsubmitted ? { unsubmittedGcpCreate: unsubmitted } : {}),
        execute: guardedExecute,
        planSource: 'gcp-resource-plan-v1',
        assertApplyReady: guard,
        ...(recovery ? { captureCleanup: recovery } : {}),
      });
      const session = await service.open(owner, deployment, true);
      const guarded = Object.fromEntries(
        Object.entries(session).map(([name, operation]) => [
          name,
          typeof operation !== 'function'
            ? operation
            : async (...args) => {
                if (retiring) throw new Error('Original installed cleanup session retired');
                await guard();
                if (['plan', 'planAction', 'reviseConfiguration'].includes(name))
                  throw new Error('Original installed cleanup session permits reviewed destroy only');
                if (name === 'apply' && args[0]?.operation !== 'destroy')
                  throw new Error('Original installed cleanup cannot replay create or lifecycle plans');
                return withFinalCheck(() => operation(...args), guard, 'Original installed cleanup session changed');
              },
        ]),
      );
      return Object.freeze(guarded);
    },
    assertIndependentClosure: guard,
    googleAdcEnvironment: () =>
      withAdc(async (session) => {
        const environment = session.environment();
        await session.verify(environment);
        return environment;
      }),
    close: () => {
      retiring = true;
      if (active) return Promise.reject(new Error('Original installed cleanup invocation remains in flight'));
      disposal ??= (async () => {
        await guard();
        if (adc) {
          let session;
          try {
            session = await adc;
          } catch (error) {
            if (lease) await lease.closeAfterExecutorExit();
            else if (policy.closeFailedAcquisition) await policy.closeFailedAcquisition();
            else throw error;
            source.close();
            return;
          }
          await session.close();
        } else await policy.closeFailedAcquisition?.();
        source.close();
      })().catch((error) => {
        disposal = undefined;
        throw error;
      });
      return disposal;
    },
  });
}
var init_installed_cleanup_service = __esm(() => {
  init_discovery();
  init_closed_gcp_create_readers();
  init_closed_gcp_create_recovery();
  init_durable_gcp_create_source();
  init_google_adc_session();
  init_service();
  init_unsubmitted_gcp_create();
});

// plugins/terraform/src/service.ts
import { join as join22 } from 'node:path';

function snapshotCaptureCleanup(input, execute) {
  if (!input) return;
  if (!execute || typeof input.assertIndependentClosure !== 'function')
    throw new Error('Captured cleanup requires a compiled original executor and closure capability');
  const { assertIndependentClosure, ...fields } = input;
  const snapshot = structuredClone(fields);
  const freeze = (value) => {
    if (value && typeof value === 'object') {
      for (const row of Object.values(value)) freeze(row);
      Object.freeze(value);
    }
    return value;
  };
  return Object.freeze({ ...freeze(snapshot), assertIndependentClosure: assertIndependentClosure.bind(input) });
}
function assertCaptureCleanupSession(cleanup, owner, deployment, resume) {
  if (
    cleanup &&
    (!resume ||
      owner.provider !== 'gcp' ||
      deployment.stage !== undefined ||
      cleanup.deploymentId !== owner.deploymentId)
  )
    throw new Error('Captured cleanup requires its original GCP owning workspace and resume');
}
function freezeRuntime(options) {
  const execute = options.execute;
  const unsubmittedGcpCreate = options.unsubmittedGcpCreate;
  if (unsubmittedGcpCreate) {
    assertUnsubmittedGcpCreateSource(
      unsubmittedGcpCreate,
      unsubmittedGcpCreate.owner,
      unsubmittedGcpCreate.deployment,
      unsubmittedGcpCreate.createReceipt,
    );
    if (!execute || options.captureCleanup)
      throw new Error('No-submission verification requires its own qualified read-only executor');
  }
  const captureCleanup = snapshotCaptureCleanup(options.captureCleanup, execute);
  const planSource = options.planSource;
  if (planSource !== undefined && (planSource !== 'gcp-resource-plan-v1' || !execute))
    throw new Error('Qualified versioned plan source requires its original executor');
  const assertApplyReady = options.assertApplyReady;
  const googleAdc = options.googleAdc
    ? Object.freeze({ ...options.googleAdc, acquire: options.googleAdc.acquire })
    : undefined;
  if (googleAdc && !execute) throw new Error('Google ADC policy requires a qualified original-lifetime executor');
  const closedGcpCreateReaders =
    options.closedGcpCreateReaders &&
    Object.freeze({
      assertIndependentClosure: options.closedGcpCreateReaders.assertIndependentClosure.bind(
        options.closedGcpCreateReaders,
      ),
      readReference: options.closedGcpCreateReaders.readReference.bind(options.closedGcpCreateReaders),
      ...(options.closedGcpCreateReaders.readUnsubmittedReference
        ? {
            readUnsubmittedReference: options.closedGcpCreateReaders.readUnsubmittedReference.bind(
              options.closedGcpCreateReaders,
            ),
          }
        : {}),
    });
  if (closedGcpCreateReaders && (!googleAdc || !execute))
    throw new Error('Original closed GCP reader capability requires its owning installed runtime');
  return Object.freeze({
    execute,
    googleAdc,
    assertApplyReady,
    planSource,
    captureCleanup,
    closedGcpCreateReaders,
    unsubmittedGcpCreate,
  });
}
function createCeTerraformService(platform, options = {}) {
  const defaults = freezeRuntime(options);
  const resolveRuntime = options.resolveRuntime;
  if (
    resolveRuntime &&
    (defaults.execute ||
      defaults.googleAdc ||
      defaults.assertApplyReady ||
      defaults.planSource ||
      defaults.captureCleanup ||
      defaults.closedGcpCreateReaders)
  )
    throw new Error('Select one trusted runtime policy source');
  return {
    ...(resolveRuntime
      ? {
          resumeGcpCleanupExecution: async (owner, deployment, receipt, original) =>
            openInstalledGcpCleanupExecution({
              owner,
              deployment,
              receipt,
              original,
              platform: await platform(),
              resolveRuntime: async (request) => freezeRuntime(await resolveRuntime(request)),
            }),
          openGcpCleanupExecution: async (owner, deployment, receipt) =>
            openInstalledGcpCleanupExecution({
              owner,
              deployment,
              receipt,
              platform: await platform(),
              resolveRuntime: async (request) => freezeRuntime(await resolveRuntime(request)),
            }),
        }
      : {}),
    async open(owner, deployment, resume) {
      owner = structuredClone(owner);
      deployment = structuredClone(deployment);
      if (
        owner.engine !== 'terraform' ||
        deployment.engine !== 'terraform' ||
        owner.deploymentId !== deployment.deploymentId ||
        owner.provider !== deployment.scope.cloud ||
        owner.account !== deployment.scope.account ||
        owner.region !== deployment.scope.region
      )
        throw new Error('Terraform deployment and cloud ownership differ');
      assertCaptureCleanupSession(defaults.captureCleanup, owner, deployment, resume);
      const shared = await platform();
      const store = await shared.storage(owner);
      if (deployment.stage !== undefined && !/^[a-z][a-z0-9-]{0,62}$/.test(deployment.stage))
        throw new Error('Invalid Terraform stage identity');
      const directory = deployment.stage
        ? join22(store.directory, 'terraform-stages', deployment.stage)
        : store.directory;
      const {
        execute,
        googleAdc,
        assertApplyReady,
        planSource,
        captureCleanup,
        closedGcpCreateReaders,
        unsubmittedGcpCreate,
      } = resolveRuntime
        ? freezeRuntime(
            await resolveRuntime({
              owner: structuredClone(owner),
              deployment: structuredClone(deployment),
              directory,
              resume,
              platform: shared,
            }),
          )
        : defaults;
      assertCaptureCleanupSession(captureCleanup, owner, deployment, resume);
      if (unsubmittedGcpCreate) {
        if (!resume || owner.provider !== 'gcp') throw new Error('Original no-submission GCP resume required');
        assertUnsubmittedGcpCreateSource(unsubmittedGcpCreate, owner, deployment, unsubmittedGcpCreate.createReceipt);
      }
      let adcSession;
      let originalLease;
      if (closedGcpCreateReaders && (owner.provider !== 'gcp' || deployment.stage !== undefined))
        throw new Error('Original closed reader capability requires its owning GCP creation scope');
      let closureRequested = false;
      let retiring = false;
      let inFlight = 0;
      let disposal;
      const policy = owner.provider === 'gcp' ? googleAdc : undefined;
      const acquireAdc = () =>
        (adcSession ??= (async () => {
          if (!policy) throw new Error('Trusted Google ADC policy unavailable');
          await shared.storage(owner);
          const lease = await policy.acquire({
            owner: structuredClone(owner),
            deployment: structuredClone(deployment),
            directory,
            resume,
          });
          originalLease = Object.freeze({ ...lease, owner: structuredClone(lease.owner) });
          return openGoogleAdcSession(originalLease, {
            owner,
            directory,
            accountSha256: policy.accountSha256,
            audienceSha256: policy.audienceSha256,
            qualificationSha256: policy.qualificationSha256,
          });
        })());
      const withAdc = async (operation) => {
        if (retiring) throw new Error('Original Google ADC session is retired');
        inFlight++;
        try {
          return await operation(await acquireAdc());
        } finally {
          inFlight--;
        }
      };
      const guardedExecute =
        policy && execute
          ? (request) =>
              withAdc(async (adc) => {
                const environment = { ...request.env, ...adc.environment() };
                if (
                  request.env.GOOGLE_APPLICATION_CREDENTIALS !== undefined &&
                  request.env.GOOGLE_APPLICATION_CREDENTIALS !== environment.GOOGLE_APPLICATION_CREDENTIALS
                )
                  throw new Error('Original Google ADC source changed');
                await adc.verify(environment);
                return withFinalCheck(
                  () => execute({ ...request, env: environment }),
                  () => adc.verify(environment),
                  'Original Terraform invocation and ADC verification failed',
                );
              })
          : execute;
      const runner = new TerraformRunner(directory, guardedExecute, captureCleanup, planSource, unsubmittedGcpCreate);
      if (resume) await runner.resume(deployment.deploymentId, deployment, resume === 'current' ? 'current' : 'exact');
      else await runner.prepare(deployment);
      const checkOwner = async () => {
        await shared.storage(owner);
        await captureCleanup?.assertIndependentClosure();
      };
      const checkApplyReady = async () => {
        await checkOwner();
        if (retiring) throw new Error('Original Google ADC session is retired');
        await assertApplyReady?.();
      };
      return {
        ...(closedGcpCreateReaders
          ? {
              readClosedGcpCreateReaderReference: async (receipt) => {
                if (!closureRequested || inFlight)
                  throw new Error('Original installed GCP runtime retirement required');
                await disposal?.catch(() => {
                  return;
                });
                await checkOwner();
                return readClosedGcpCreateReaderReference({
                  store,
                  owner,
                  deployment,
                  receipt,
                  capture: closedGcpCreateReaders,
                });
              },
            }
          : {}),
        ...(closedGcpCreateReaders?.readUnsubmittedReference
          ? {
              readUnsubmittedGcpCreateReference: async (receipt) => {
                if (!closureRequested || inFlight)
                  throw new Error('Original installed GCP runtime retirement required');
                await disposal?.catch(() => {
                  return;
                });
                await checkOwner();
                return readUnsubmittedGcpCreateReference({
                  store,
                  owner,
                  deployment,
                  receipt,
                  capture: closedGcpCreateReaders,
                });
              },
            }
          : {}),
        ...(assertApplyReady || captureCleanup ? { assertApplyReady: checkApplyReady } : {}),
        ...(policy
          ? {
              googleAdcEnvironment: () =>
                withAdc(async (adc) => {
                  await checkOwner();
                  const environment = adc.environment();
                  await adc.verify(environment);
                  return environment;
                }),
              closeGoogleAdc: () => {
                retiring = true;
                closureRequested = true;
                if (inFlight) return Promise.reject(new Error('Original Google ADC invocation is in flight'));
                if (!disposal)
                  disposal = (async () => {
                    await checkOwner();
                    if (!adcSession) return;
                    let adc;
                    try {
                      adc = await adcSession;
                    } catch {
                      if (!originalLease && policy.closeFailedAcquisition) {
                        await policy.closeFailedAcquisition();
                        return;
                      }
                      if (
                        !originalLease ||
                        originalLease.owner.deploymentId !== owner.deploymentId ||
                        originalLease.owner.engine !== owner.engine ||
                        originalLease.owner.provider !== owner.provider ||
                        originalLease.owner.account !== owner.account ||
                        originalLease.owner.region !== owner.region ||
                        typeof originalLease.closeAfterExecutorExit !== 'function'
                      )
                        throw new Error('Original Google ADC lease closure ownership unavailable');
                      await originalLease.closeAfterExecutorExit();
                      return;
                    }
                    await adc.close();
                  })().catch((error) => {
                    disposal = undefined;
                    throw error;
                  });
                return disposal;
              },
            }
          : {}),
        async readStateIdentity() {
          await checkOwner();
          return runner.readStateIdentity();
        },
        async assertApplied(receipt) {
          await checkOwner();
          return runner.assertApplied(receipt);
        },
        async readConfigurationSha256() {
          await checkOwner();
          return runner.readConfigurationSha256();
        },
        async readPlannedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceFields(receipt, selections, env, signal);
        },
        async readAppliedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readAppliedResourceFields(receipt, selections, env, signal);
        },
        async readNoChangeResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readNoChangeResourceFields(receipt, selections, env, signal);
        },
        async readPlannedStateResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedStateResourceFields(receipt, selections, env, signal);
        },
        async readCurrentResourcePlanReceipt(env, signal) {
          await checkOwner();
          return runner.readCurrentResourcePlanReceipt(env, signal);
        },
        async readApplyCheckpoint(receipt) {
          await checkOwner();
          return runner.readApplyCheckpoint(receipt);
        },
        async readApplyAttemptResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readApplyAttemptResourceFields(receipt, selections, env, signal);
        },
        async readPlannedResourceIds(receipt, addresses, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceIds(receipt, addresses, env, signal);
        },
        async readConfiguration(expectedSha256) {
          await checkOwner();
          return runner.readConfiguration(expectedSha256);
        },
        async readOutputs(names, env, signal) {
          await checkOwner();
          return runner.readOutputs(names, env, signal);
        },
        async reviseConfiguration(expectedSha256, configuration) {
          await checkOwner();
          return runner.reviseConfiguration(expectedSha256, configuration);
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
        async plan(env, signal) {
          await checkOwner();
          return runner.plan(env, signal);
        },
        async apply(receipt, env, signal) {
          signal?.throwIfAborted();
          await checkApplyReady();
          signal?.throwIfAborted();
          await runner.apply(receipt, env, signal);
        },
      };
    },
  };
}
var TERRAFORM_SERVICE_CHANNEL = 'xcsh:ce-terraform:v1:service';
var init_service = __esm(() => {
  init_closed_gcp_create_readers();
  init_google_adc_session();
  init_installed_cleanup_service();
  init_runner();
  init_unsubmitted_gcp_create();
});

// plugins/gcloud/src/ce/runtime-prerequisites.ts
function requestGcpTerraformService(events, signal) {
  const bus = events;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    if (typeof bus?.emit !== 'function') return reject(new GcpTerraformSetupRequired());
    const finish = (error, service) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else if (service && typeof service.open === 'function') resolve(service);
      else reject(new GcpTerraformSetupRequired());
    };
    const cancel = () => finish(signal?.reason);
    const timer = setTimeout(() => finish(new GcpTerraformSetupRequired()), 2000);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      bus.emit(TERRAFORM_SERVICE_CHANNEL, {
        version: 1,
        resolve: (service) => finish(undefined, service),
      });
    } catch {
      finish(new GcpTerraformSetupRequired());
    }
  });
}
var GcpTerraformSetupRequired;
var init_runtime_prerequisites = __esm(() => {
  init_service();
  GcpTerraformSetupRequired = class GcpTerraformSetupRequired extends Error {
    constructor() {
      super('Install and set up the Terraform plugin before selecting the Terraform engine');
    }
  };
});

// plugins/gcloud/src/ce/initial-plan-diagnostics.ts
async function initialGcpPlanStage(stage, run, signal) {
  try {
    return await run();
  } catch (error) {
    signal?.throwIfAborted();
    if (
      error instanceof InitialGcpPlanUnavailable ||
      error instanceof GcpTerraformSetupRequired ||
      error instanceof GcpSiteAccessMappingUnavailable ||
      error instanceof GcloudExecError
    )
      throw error;
    throw new InitialGcpPlanUnavailable(stage, error);
  }
}
function initialGcpPlanSources(sources) {
  const contract = sources.contract.bind(sources),
    policy = sources.policy.bind(sources),
    discovery = sources.discovery.bind(sources),
    preflight = sources.preflight.bind(sources),
    funding = sources.funding.bind(sources),
    byol = sources.byol.bind(sources);
  return {
    contract,
    policy: () => initialGcpPlanStage('policy', policy),
    discovery: (intent, signal) => initialGcpPlanStage('discovery', () => discovery(intent, signal), signal),
    preflight: (intent, signal) => initialGcpPlanStage('preflight', () => preflight(intent, signal), signal),
    funding: (intent, signal) => initialGcpPlanStage('funding', () => funding(intent, signal), signal),
    byol: (intent, receipt, signal) => initialGcpPlanStage('byol', () => byol(intent, receipt, signal), signal),
  };
}
var INITIAL_GCP_PLAN_GUIDANCE, InitialGcpPlanUnavailable;
var init_initial_plan_diagnostics = __esm(() => {
  init_exec();
  init_runtime_prerequisites();
  init_site_access();
  INITIAL_GCP_PLAN_GUIDANCE = {
    'platform-sources': ['installed and enabled Platform CE service v2'],
    'terraform-runtime': [
      'verified owning Terraform runtime, original campaign access and selected Google ADC environment',
    ],
    prerequisites: ['current GCP policy, image, IAM/quotas, corporate funding policy and exact BYOL authorization'],
    policy: ['current verified GCP automation policy'],
    discovery: ['fresh scoped Google project, image, billing, API and quota discovery'],
    preflight: ['current exact image/license, per-zone IAM/quota/organization and NIC prerequisites'],
    funding: [
      'original approved owner-only corporate funding policy and unchanged identity/organization/billing binding',
    ],
    byol: ['current exact image/license/document BYOL review and owning-intent access/use authorization'],
    'original-inputs': ['unchanged original intent, configuration, provider lock and Platform credential binding'],
    'initial-absences': ['independent absence evidence for every original resource in the21-resource scope'],
    'saved-plan': ['successful original Terraform initialization and saved create-plan inspection'],
    'immutable-review': ['owned private storage and durable original review publication'],
    'review-reference': ['durable original immutable review reference in the owning deployment storage'],
    'initial-review': [
      'original initial review scope and exclusive lock; preserve existing authorization and failures',
    ],
    'session-final-check': [
      'independent closure of the original Terraform session; preserve all operation and closure failures',
    ],
  };
  InitialGcpPlanUnavailable = class InitialGcpPlanUnavailable extends Error {
    stage;
    code = 'initial_plan_prerequisite_unavailable';
    constructor(stage, original) {
      super(`initial_plan_prerequisite_unavailable:${stage}`, { cause: original });
      this.stage = stage;
    }
  };
});

// plugins/gcloud/src/ce/initial-qualification-plan.ts
import { createHash as createHash16 } from 'node:crypto';
import { join as join23 } from 'node:path';

async function readInitialGcpQualificationBinding(runtime, intent, readCleanupConfiguration) {
  const scope = assertInitialGcpQualificationScope(intent);
  await runtime.store.verify();
  const owner = runtime.store.owner;
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    owner.account !== intent.project ||
    owner.region !== intent.region ||
    owner.deploymentId !== intent.deploymentName
  )
    throw new Error('Initial qualification storage owner differs');
  const saved = await runtime.store.read('gcp-terraform-session-inputs.json');
  const identity = await runtime.store.read('gcp-terraform-input-identity.json');
  if (
    saved.schemaVersion !== 1 ||
    !saved.inputs ||
    saved.inputs.configurationVersion !== 3 ||
    identity.schemaVersion !== 1 ||
    identity.engine !== 'terraform' ||
    fingerprint(saved.inputs.intent) !== fingerprint(intent) ||
    fingerprint(identity.intent) !== fingerprint(intent) ||
    identity.intentFingerprint !== fingerprint(intent) ||
    identity.platformContext !== intent.platformContext
  )
    throw new Error('Original initial qualification intent binding differs');
  const artifacts = resolveGcpTerraformArtifacts(saved.inputs);
  if (
    fingerprint(artifacts) !== fingerprint(GCP_OBSERVER_TERRAFORM_ARTIFACTS) ||
    identity.providerLockSha256 !== artifacts.expectedLockSha256 ||
    bytesHash(saved.inputs.providerLock) !== artifacts.expectedLockSha256.slice(7)
  )
    throw new Error('Original initial qualification artifact binding differs');
  assertGcpTerraformRequestReason(saved.inputs.requestReason, intent, artifacts.versions.google);
  if (identity.requestReasonFingerprint !== fingerprint(saved.inputs.requestReason))
    throw new Error('Original initial qualification request reason differs');
  if (!intent.observer) throw new Error('Initial observer required');
  const translated = translateGcpTerraformObserverSiteCompute(
    intent,
    artifacts.versions,
    intent.observer,
    saved.inputs.requestReason,
  );
  if (
    identity.configurationFingerprint !== fingerprint(translated.configuration) ||
    fingerprint(scope.inventory.all) !== fingerprint(publicTerraformAddresses(intent).sort())
  )
    throw new Error('Original initial qualification configuration differs');
  if (!runtime.session.readConfigurationSha256) throw new Error('Original configuration inspection required');
  const configurationSha256 = await (
    readCleanupConfiguration ?? runtime.session.readConfigurationSha256.bind(runtime.session)
  )();
  if (configurationSha256 !== bytesHash(JSON.stringify(translated.configuration)))
    throw new Error('Original initial qualification configuration bytes differ');
  const platformContextHash = await assertPublicTerraformContext(runtime, intent);
  const credential = runtime.environment.XCSH_API_TOKEN;
  if (typeof credential !== 'string' || !credential) throw new Error('Original scoped Platform credential unavailable');
  return {
    inputFingerprint: fingerprint(saved),
    configurationSha256,
    providerLockSha256: artifacts.expectedLockSha256.slice(7),
    platformContextHash,
    platformCredentialSha256: bytesHash(credential),
  };
}
async function planInitialGcpQualification(runtime, intent, sources, signal) {
  intent = structuredClone(intent);
  const scope = assertInitialGcpQualificationScope(intent);
  const release = await acquireProcessLock(join23(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    for (const name of ['immutable-gcp-initial-authorization.json', 'gcp-tf-deploy-original-authorization.json']) {
      try {
        await runtime.store.read(name);
        throw new Error('Original authorization must resume without replanning');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const current = await initialGcpPlanStage(
      'prerequisites',
      () => collectInitialGcpQualificationPrerequisites(intent, sources, signal),
      signal,
    );
    const binding = await initialGcpPlanStage(
      'original-inputs',
      () => readInitialGcpQualificationBinding(runtime, intent),
      signal,
    );
    const empty = {
      schemaVersion: 3,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: '',
      state: { sha256: '', lineage: '', serial: 0 },
      projectionHash: '',
      addresses: [],
      resources: [],
      platform: {},
      complete: false,
    };
    const absent = await initialGcpPlanStage(
      'initial-absences',
      () => verifyPublicTerraformLiveOwnership(runtime, intent, empty, signal),
      signal,
    );
    if (fingerprint(absent.sort()) !== fingerprint(scope.inventory.all))
      throw new Error('Complete independent21-resource initial absence inventory required');
    const observedAt = new Date().toISOString();
    const savedPlan = await initialGcpPlanStage(
      'saved-plan',
      () => runtime.session.plan(runtime.environment, signal),
      signal,
    );
    if (savedPlan.schemaVersion !== 1) throw new Error('Current saved-plan schema required');
    if (Date.now() - Date.parse(observedAt) > 300000) throw new Error('Initial absence evidence is stale');
    assertGcpTerraformOwnedTransition(intent, savedPlan, 'deploy', scope.inventory.all);
    if (
      savedPlan.configurationSha256 !== binding.configurationSha256 ||
      savedPlan.providerLockSha256 !== binding.providerLockSha256
    )
      throw new Error('Saved initial plan configuration or lock differs');
    if (fingerprint(binding) !== fingerprint(await readInitialGcpQualificationBinding(runtime, intent)))
      throw new Error('Initial qualification inputs changed during planning');
    const prerequisites = current.prerequisites;
    planGcpCe(
      intent,
      prerequisites.discovery,
      Date.now(),
      prerequisites.policy,
      prerequisites.preflight,
      prerequisites.funding,
    );
    const body = {
      schemaVersion: 1,
      kind: 'initial-gcp-terraform-ha-review',
      operation: 'deploy',
      engine: 'terraform',
      intentFingerprint: fingerprint(intent),
      scope,
      apiRelease: prerequisites.boundary.release,
      contractFingerprint: prerequisites.boundary.fingerprint,
      policyReceipt: prerequisites.policy,
      funding: fundingBinding(prerequisites.funding),
      byolAuthorizationHash: prerequisites.byol.authorizationHash,
      discoveryFingerprint: fingerprint(prerequisites.discovery),
      preflightFingerprint: fingerprint(prerequisites.preflight),
      binding,
      absences: { addresses: absent, observedAt },
      savedPlan,
      createdAt: new Date().toISOString(),
      approval: 'required',
      executionAuthorized: false,
      publicationQualified: false,
    };
    const review = { ...body, planHash: fingerprint(body) };
    const record = await initialGcpPlanStage(
      'immutable-review',
      () =>
        runtime.store.writeImmutableBytes(
          `immutable-gcp-initial-review-${review.planHash.slice(7)}.json`,
          Buffer.from(JSON.stringify(review)),
        ),
      signal,
    );
    return { review, record };
  } finally {
    await release();
  }
}
var bytesHash = (value) => createHash16('sha256').update(value).digest('hex');
var init_initial_qualification_plan = __esm(() => {
  init_process_lock();
  init_deployment_review();
  init_discovery();
  init_initial_plan_diagnostics();
  init_initial_qualification();
  init_observer_plan();
  init_planner();
  init_request_reason();
  init_terraform_context();
  init_terraform_public_artifacts();
  init_terraform_public_ownership();
  init_terraform_public_teardown();
  init_terraform_teardown();
});

// plugins/gcloud/src/ce/initial-qualification-apply.ts
import { join as join24 } from 'node:path';

async function readInitialGcpQualificationReview(runtime, intent, record, approvedPlanHash) {
  const review = JSON.parse((await runtime.store.readImmutableBytes(record)).toString());
  const { planHash, ...body } = review;
  if (
    !/^sha256:[a-f0-9]{64}$/.test(approvedPlanHash) ||
    planHash !== approvedPlanHash ||
    planHash !== fingerprint(body) ||
    review.schemaVersion !== 1 ||
    review.kind !== 'initial-gcp-terraform-ha-review' ||
    review.operation !== 'deploy' ||
    review.engine !== 'terraform' ||
    review.approval !== 'required' ||
    review.executionAuthorized !== false ||
    review.publicationQualified !== false ||
    review.intentFingerprint !== fingerprint(intent) ||
    fingerprint(review.scope) !== fingerprint(assertInitialGcpQualificationScope(intent))
  )
    throw new Error('Original reviewed initial qualification approval differs');
  if (review.savedPlan.schemaVersion !== 1) throw new Error('Current original saved-plan schema required');
  assertGcpTerraformOwnedTransition(intent, review.savedPlan, 'deploy', review.scope.inventory.all);
  return review;
}
async function applyInitialGcpQualification(runtime, intent, record, approvedPlanHash, sources, signal) {
  intent = structuredClone(intent);
  assertInitialGcpQualificationScope(intent);
  signal?.throwIfAborted();
  const release = await acquireProcessLock(join24(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const review = await readInitialGcpQualificationReview(runtime, intent, record, approvedPlanHash);
    let original;
    try {
      original = await runtime.store.read(INITIAL_GCP_AUTHORIZATION);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (original) {
      const source = await runtime.store.read('gcp-initial-authorization-source.json');
      if (
        source.name !== INITIAL_GCP_AUTHORIZATION ||
        fingerprint(JSON.parse((await runtime.store.readImmutableBytes(source)).toString())) !== fingerprint(original)
      )
        throw new Error('Original initial authorization source changed');
      const authorization = original;
      if (
        authorization.schemaVersion !== 1 ||
        authorization.kind !== 'original-initial-gcp-terraform-ha-authorization' ||
        authorization.planHash !== review.planHash ||
        authorization.intentFingerprint !== fingerprint(intent) ||
        authorization.receiptFingerprint !== fingerprint(review.savedPlan) ||
        authorization.bindingFingerprint !== fingerprint(review.binding) ||
        authorization.reviewSourceSha256 !== record.binding.sha256
      )
        throw new Error('Consumed original initial qualification authorization differs');
      if (!runtime.session.readApplyCheckpoint) throw new Error('Original apply checkpoint inspection required');
      const checkpoint = await runtime.session.readApplyCheckpoint(review.savedPlan);
      if (checkpoint.schemaVersion !== 1 || checkpoint.planSha256 !== review.savedPlan.planSha256)
        throw new Error('Original initial apply checkpoint differs');
      return {
        state: 'original-submission-inspected',
        checkpoint,
        executionSubmitted: false,
        resumeRequired: true,
        publicationQualified: false,
      };
    }
    const age = Date.now() - Date.parse(review.createdAt);
    if (!Number.isFinite(age) || age < 0 || age > 300000)
      throw new Error('Original initial qualification review is stale');
    const current = await collectInitialGcpQualificationPrerequisites(intent, sources, signal);
    const prerequisites = current.prerequisites;
    if (
      fingerprint(prerequisites.boundary.release) !== fingerprint(review.apiRelease) ||
      prerequisites.boundary.fingerprint !== review.contractFingerprint ||
      prerequisites.policy.normalizedSha256 !== review.policyReceipt.normalizedSha256 ||
      fingerprint(fundingBinding(prerequisites.funding)) !== fingerprint(review.funding) ||
      prerequisites.byol.authorizationHash !== review.byolAuthorizationHash
    )
      throw new Error('Current initial qualification prerequisite binding changed');
    if (fingerprint(await readInitialGcpQualificationBinding(runtime, intent)) !== fingerprint(review.binding))
      throw new Error('Current initial qualification input binding changed');
    const empty = {
      schemaVersion: 3,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: '',
      state: { sha256: '', lineage: '', serial: 0 },
      projectionHash: '',
      addresses: [],
      resources: [],
      platform: {},
      complete: false,
    };
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, empty, signal);
    if (fingerprint(absent.sort()) !== fingerprint(review.scope.inventory.all))
      throw new Error('Current complete initial absence inventory differs');
    if (!runtime.session.assertApplyReady || !runtime.session.assertApplied || !runtime.session.readApplyCheckpoint)
      throw new Error('Original installed apply readiness and inspection required');
    await runtime.session.assertApplyReady();
    if (fingerprint(await readInitialGcpQualificationBinding(runtime, intent)) !== fingerprint(review.binding))
      throw new Error('Initial qualification binding changed inside readiness');
    if (Date.now() - Date.parse(review.createdAt) > 300000)
      throw new Error('Initial qualification review became stale during readiness');
    signal?.throwIfAborted();
    const authorization = {
      schemaVersion: 1,
      kind: 'original-initial-gcp-terraform-ha-authorization',
      planHash: review.planHash,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: fingerprint(review.savedPlan),
      bindingFingerprint: fingerprint(review.binding),
      reviewSourceSha256: record.binding.sha256,
      createdAt: new Date().toISOString(),
    };
    const authorizationRecord = await runtime.store.writeImmutableBytes(
      INITIAL_GCP_AUTHORIZATION,
      Buffer.from(JSON.stringify(authorization)),
    );
    await runtime.store.write('gcp-initial-authorization-source.json', authorizationRecord);
    await runtime.session.apply(review.savedPlan, runtime.environment, signal);
    await runtime.session.assertApplied(review.savedPlan);
    return {
      state: 'applied-qualification-pending',
      executionSubmitted: true,
      resumeRequired: false,
      publicationQualified: false,
    };
  } finally {
    await release();
  }
}
var INITIAL_GCP_AUTHORIZATION = 'immutable-gcp-initial-authorization.json';
var init_initial_qualification_apply = __esm(() => {
  init_process_lock();
  init_deployment_review();
  init_discovery();
  init_initial_qualification();
  init_initial_qualification_plan();
  init_terraform_public_teardown();
  init_terraform_teardown();
});

// plugins/gcloud/src/ce/initial-qualification-cleanup-origin.ts
import { join as join25 } from 'node:path';

function freeze6(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze6);
    Object.freeze(value);
  }
  return value;
}
async function readInitialGcpCleanupAuthority(input) {
  const { runtime, intent } = input;
  const record = structuredClone(input.review);
  const review = await readInitialGcpQualificationReview(runtime, intent, record, input.approvedPlanHash);
  const authorizationRecord = await runtime.store.read('gcp-initial-authorization-source.json');
  if (authorizationRecord.name !== INITIAL_GCP_AUTHORIZATION)
    throw new Error('Original initial authorization source required');
  const authorization = JSON.parse((await runtime.store.readImmutableBytes(authorizationRecord)).toString());
  const age = Date.parse(authorization.createdAt ?? '') - Date.parse(review.createdAt);
  if (
    authorization.schemaVersion !== 1 ||
    authorization.kind !== 'original-initial-gcp-terraform-ha-authorization' ||
    authorization.planHash !== review.planHash ||
    authorization.intentFingerprint !== fingerprint(intent) ||
    authorization.receiptFingerprint !== fingerprint(review.savedPlan) ||
    authorization.bindingFingerprint !== fingerprint(review.binding) ||
    authorization.reviewSourceSha256 !== record.binding.sha256 ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 300000
  )
    throw new Error('Original initial cleanup consumed authorization differs');
  return { record, review, authorizationRecord };
}
function lifetime(runtime, intent, source, assertClosure, closeSource = () => {}, signal) {
  const { record, review, authorizationRecord } = source;
  const { store, environment, session } = runtime;
  const { api, observePlatform } = runtime;
  const readCleanupConfiguration = runtime.readCleanupConfigurationSha256;
  let closed = false,
    refusal;
  const close = () => {
    closed = true;
    closeSource();
  };
  const same = () => {
    if (
      closed ||
      runtime.store !== store ||
      runtime.environment !== environment ||
      runtime.session !== session ||
      runtime.api !== api ||
      runtime.observePlatform !== observePlatform ||
      runtime.readCleanupConfigurationSha256 !== readCleanupConfiguration
    )
      throw new Error('Original initial cleanup runtime or lifetime changed');
  };
  const binding = async () => {
    const { platformCredentialSha256: _current, ...current } = await readInitialGcpQualificationBinding(
      runtime,
      intent,
      readCleanupConfiguration,
    );
    const { platformCredentialSha256: _original, ...original } = review.binding;
    if (
      fingerprint(current) !== fingerprint(original) ||
      publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash
    )
      throw new Error('Original initial cleanup input or context changed');
  };
  const guard = async () => {
    same();
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      await assertClosure();
      await binding();
      await assertClosure();
      await binding();
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      same();
      if (publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash)
        throw new Error('Original initial cleanup context changed during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  return { guard, close };
}
function issue(runtime, intent, source, owned, life) {
  const proof = freeze6({
    storageDirectory: runtime.store.directory,
    original: {
      schemaVersion: 1,
      kind: 'initial-gcp-qualification-cleanup',
      intentFingerprint: fingerprint(intent),
      planHash: source.review.planHash,
      receiptFingerprint: fingerprint(source.review.savedPlan),
      reviewSourceSha256: source.record.binding.sha256,
      authorizationSourceSha256: source.authorizationRecord.binding.sha256,
    },
    owned: structuredClone(owned),
    contextHash: source.review.binding.platformContextHash,
    review: structuredClone(source.review),
  });
  const origin = Object.freeze({
    schemaVersion: 1,
    kind: 'initial-gcp-cleanup-origin',
    executionAuthorized: false,
    close: life.close,
  });
  issued6.set(origin, { proof, assertOriginal: life.guard });
  return origin;
}
async function openInitialGcpCleanupOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    runtime = input.runtime;
  const readCheckpoint = runtime.session.readApplyCheckpoint?.bind(runtime.session);
  const readState = runtime.session.readStateIdentity?.bind(runtime.session);
  if (
    !readCheckpoint ||
    !readState ||
    !runtime.session.readApplyAttemptResourceFields ||
    typeof input.assertIndependentClosure !== 'function'
  )
    throw new Error('Original initial cleanup checkpoint, state, observations and closure required');
  const source = await authority({ ...input, intent });
  const life = lifetime(runtime, intent, source, input.assertIndependentClosure.bind(input), undefined, signal);
  try {
    await life.guard();
    const checkpoint = await readCheckpoint(source.review.savedPlan);
    if (
      checkpoint.schemaVersion !== 1 ||
      checkpoint.planSha256 !== source.review.savedPlan.planSha256 ||
      !['applying', 'applied'].includes(checkpoint.state)
    )
      throw new Error('Original submitted initial apply checkpoint required');
    if (input.successful) {
      if (checkpoint.state !== 'applied' || !runtime.session.assertApplied)
        throw new Error('Original successful initial attestation required');
      await runtime.session.assertApplied(source.review.savedPlan);
    }
    const before = await readState();
    const owned = await inspectPublicTerraformOwnership(runtime, intent, source.review.savedPlan, signal);
    if (input.successful && !owned.complete) throw new Error('Complete successful initial ownership required');
    const after = await readState();
    if (fingerprint(before) !== fingerprint(after) || fingerprint(owned.state) !== fingerprint(after))
      throw new Error('Original initial cleanup owning state changed');
    await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
    if (fingerprint(await readState()) !== fingerprint(after))
      throw new Error('Original initial cleanup state changed during independent observation');
    await life.guard();
    return issue(runtime, intent, source, owned, life);
  } catch (error) {
    life.close();
    throw error;
  }
}
async function resumeInitialGcpCleanupOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    runtime = input.runtime;
  if (
    fingerprint(input.source.intent) !== fingerprint(intent) ||
    input.source.executionDirectory !== join25(runtime.store.directory, intent.deploymentName)
  )
    throw new Error('Original initial durable cleanup source scope differs');
  const source = await authority({ ...input, intent });
  const resumed = await resumeGcpCaptureCleanupOrigin(
    {
      ...input.source,
      intent,
      environment: runtime.environment,
      api: runtime.api,
      observePlatform: runtime.observePlatform,
    },
    signal,
  );
  const life = lifetime(runtime, intent, source, resumed.recovery.assertIndependentClosure, resumed.close, signal);
  try {
    if (
      fingerprint(resumed.createReceipt) !== fingerprint(source.review.savedPlan) ||
      resumed.ownership.intentFingerprint !== fingerprint(intent) ||
      resumed.ownership.receiptFingerprint !== fingerprint(source.review.savedPlan)
    )
      throw new Error('Original initial authority and durable captured receipt differ');
    await life.guard();
    const origin = issue(runtime, intent, source, resumed.ownership, life);
    return Object.freeze({
      origin,
      recovery: resumed.recovery,
      mode: resumed.mode,
      requiresNewReviewedPlan: resumed.requiresNewReviewedPlan,
      absent: resumed.absent,
      close: origin.close,
    });
  } catch (error) {
    life.close();
    throw error;
  }
}
async function resumeInitialGcpAppliedCleanupOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    runtime = input.runtime;
  if (
    fingerprint(input.source.intent) !== fingerprint(intent) ||
    input.source.executionDirectory !== join25(runtime.store.directory, intent.deploymentName)
  )
    throw new Error('Original initial successful cleanup source scope differs');
  const source = await authority({ ...input, intent });
  const resumed = await inspectInitialGcpAppliedCleanupResume(
    {
      ...input.source,
      intent,
      environment: runtime.environment,
      api: runtime.api,
      observePlatform: runtime.observePlatform,
    },
    signal,
  );
  const life = lifetime(runtime, intent, source, resumed.assertOriginal, resumed.close, signal);
  try {
    if (
      resumed.proof.original.kind !== 'initial-gcp-qualification-cleanup' ||
      fingerprint(resumed.createReceipt) !== fingerprint(source.review.savedPlan) ||
      resumed.proof.original.reviewSourceSha256 !== source.record.binding.sha256 ||
      resumed.proof.original.authorizationSourceSha256 !== source.authorizationRecord.binding.sha256 ||
      !('storageDirectory' in resumed.proof) ||
      resumed.proof.storageDirectory !== runtime.store.directory
    )
      throw new Error('Original successful initial authority and archived applied proof differ');
    await life.guard();
    const origin = issue(runtime, intent, source, resumed.proof.owned, life);
    return Object.freeze({ origin, mode: resumed.mode, close: origin.close });
  } catch (error) {
    life.close();
    throw error;
  }
}
async function readInitialGcpCleanupOrigin(origin, intent) {
  const source = issued6.get(origin);
  if (!source || source.proof.original.intentFingerprint !== fingerprint(intent))
    throw new Error('Source-issued original initial cleanup capability required');
  await source.assertOriginal();
  return source.proof;
}
var issued6, authority;
var init_initial_qualification_cleanup_origin = __esm(() => {
  init_applied_source_cleanup_durable();
  init_capture_cleanup_durable();
  init_discovery();
  init_initial_qualification_apply();
  init_initial_qualification_plan();
  init_terraform_context();
  init_terraform_public_ownership();
  init_terraform_public_teardown();
  issued6 = new WeakMap();
  authority = readInitialGcpCleanupAuthority;
});

// plugins/gcloud/src/ce/applied-source-cleanup-durable.ts
import { lstat as lstat14 } from 'node:fs/promises';
import { basename as basename5, isAbsolute as isAbsolute11, join as join26, resolve as resolve9 } from 'node:path';

function initialSource(source) {
  return 'kind' in source;
}
function closedSource(source) {
  return initialSource(source) && source.kind === 'initial-gcp-closed-authority';
}
async function openAuthority(intent, directory, source, receipt, proof) {
  if (initialSource(source)) {
    if (
      !['initial-gcp-applied-authority', 'initial-gcp-closed-authority'].includes(source.kind) ||
      proof.original.kind !== 'initial-gcp-qualification-cleanup'
    )
      throw new Error('Original initial successful authority required');
    const store = await CeDeploymentStore.open(join26(directory, '..', '..'), {
      provider: 'gcp',
      engine: 'terraform',
      account: intent.project,
      region: intent.region,
      deploymentId: intent.deploymentName,
    });
    const read = () =>
      readInitialGcpCleanupAuthority({
        runtime: { store },
        intent,
        review: source.review,
        approvedPlanHash: source.approvedPlanHash,
      });
    const authority = await read();
    const expected = {
      schemaVersion: 1,
      kind: 'initial-gcp-qualification-cleanup',
      intentFingerprint: fingerprint(intent),
      planHash: authority.review.planHash,
      receiptFingerprint: fingerprint(receipt),
      reviewSourceSha256: authority.record.binding.sha256,
      authorizationSourceSha256: authority.authorizationRecord.binding.sha256,
    };
    if (
      !('storageDirectory' in proof) ||
      proof.storageDirectory !== store.directory ||
      fingerprint(proof.original) !== fingerprint(expected) ||
      fingerprint(proof.review) !== fingerprint(authority.review) ||
      fingerprint(authority.review.savedPlan) !== fingerprint(receipt) ||
      proof.contextHash !== authority.review.binding.platformContextHash
    )
      throw new Error('Original initial successful authority differs');
    const inputs = { review: authority.record.binding, authorization: authority.authorizationRecord.binding };
    let closed = false;
    return {
      inputs,
      close: () => {
        closed = true;
      },
      assertOriginal: async () => {
        if (closed) throw new Error('Original initial successful authority retired');
        const current = await read();
        if (fingerprint(current) !== fingerprint(authority))
          throw new Error('Original initial successful authority changed');
      },
    };
  }
  if (proof.original.kind !== 'applied-source-qualification')
    throw new Error('Original successful worker authority required');
  const evidence = await openGcpSourceCampaignEvidence({ intent, source });
  try {
    assertSuccessfulGcpSourceTerminal(evidence.terminal);
    await evidence.assertReceipt(receipt);
    const expected = {
      schemaVersion: 1,
      kind: 'applied-source-qualification',
      planHash: `sha256:${evidence.authorizationSha256}`,
      receiptFingerprint: fingerprint(receipt),
      intentFingerprint: fingerprint(intent),
      originSha256: evidence.sourceHash.slice(7),
      authorizationSha256: evidence.authorizationSha256,
      reviewSha256: evidence.reviewSha256,
    };
    if (fingerprint(proof.original) !== fingerprint(expected))
      throw new Error('Original durable applied authorization differs');
    return { inputs: source, assertOriginal: evidence.assertOriginal, close: evidence.close };
  } catch (error) {
    evidence.close();
    throw error;
  }
}
function freeze7(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze7);
    Object.freeze(value);
  }
  return value;
}
function mergeInputs2(...sets) {
  const paths = new Map();
  for (const set of sets)
    for (const row of Object.values(set)) {
      const prior = paths.get(row.path);
      if (prior && fingerprint(prior) !== fingerprint(row)) throw new Error('Original applied cleanup aliases differ');
      paths.set(row.path, row);
    }
  return Object.fromEntries([...paths.values()].map((row, index) => [`original-${index}`, row]));
}
async function assertRetainedExecutorAbsent(directory, successfulInitial = false) {
  if (successfulInitial) {
    let failed = false;
    try {
      await lstat14(join26(directory, '.terraform-executor-lock', 'capture-unresolved.json'));
      failed = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (failed) throw new Error('Failed capture cannot enter successful initial cleanup');
  }
  const lock = join26(directory, '.terraform-executor-lock');
  try {
    await lstat14(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  await assertExecutorProcessGroupAbsent(lock);
}
async function storeFor2(intent, directory) {
  if (
    intent.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    !isAbsolute11(directory) ||
    resolve9(directory) !== directory ||
    basename5(directory) !== intent.deploymentName
  )
    throw new Error('Original applied GCP cleanup directory required');
  return CeDeploymentStore.open(join26(directory, 'applied-source-cleanup-verification', 'admissions'), {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  });
}
function assertCandidate2(origin, current) {
  const ids = new Map(origin.candidate.resources.map((row) => [row.address, row.id]));
  if (
    current.state.lineage !== origin.candidate.state.lineage ||
    current.state.serial < origin.candidate.state.serial ||
    (current.state.serial === origin.candidate.state.serial &&
      current.state.sha256 !== origin.candidate.state.sha256) ||
    current.resources.some((row) => ids.get(row.address) !== row.id)
  )
    throw new Error('Original applied cleanup state replaced or rolled back');
}
function assertDelete2(origin, receipt, addresses) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== 'destroy' ||
    receipt.deploymentId !== origin.intent.deploymentName ||
    receipt.backendIdentity !== origin.receipt.backendIdentity ||
    receipt.configurationSha256 !== origin.receipt.configurationSha256 ||
    receipt.providerLockSha256 !== origin.receipt.providerLockSha256 ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256) ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    receipt.noChanges !== (addresses.length === 0) ||
    !Array.isArray(receipt.changes) ||
    fingerprint(receipt.changes.map((row) => row.address).sort()) !== fingerprint(addresses.slice().sort()) ||
    receipt.changes.some((row) => row.actions.join(',') !== 'delete' || row.type !== row.address.split('.')[0])
  )
    throw new Error('Exact original applied cleanup delete-only plan required');
}
async function currentSnapshot2(origin) {
  const state = await owned(join26(origin.directory, 'terraform.tfstate'));
  const checkpoint = await owned(join26(origin.directory, 'plan-receipt.json'));
  const plan = await owned(join26(origin.directory, 'saved.tfplan'));
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent: origin.intent,
    createReceipt: origin.receipt,
    bytes: state.bytes,
    expectedStateSha256: state.binding.sha256,
  });
  const journal = decodeEvidenceObject(checkpoint.bytes);
  const monitor = await monitorOriginalInputs({
    state: state.binding,
    checkpoint: checkpoint.binding,
    plan: plan.binding,
  });
  return { state, checkpoint, plan, candidate, journal, monitor };
}
async function verifyCurrent2(input, origin, candidate, signal) {
  const clients = boundedGcpCleanupObservers(input.api, input.observePlatform);
  const absent = await verifyPublicTerraformLiveOwnership(
    clients,
    input.intent,
    origin.proof.owned,
    gcpCleanupSignal(300000, signal),
    true,
  );
  const remaining = origin.proof.owned.addresses.filter((address) => !absent.includes(address));
  if (fingerprint(remaining.slice().sort()) !== fingerprint(candidate.resources.map((row) => row.address).sort()))
    throw new Error('Original applied live cleanup subset requires state reconciliation');
  return { absent, remaining };
}
async function loadOrigin2(input, signal) {
  const intent = structuredClone(input.intent),
    environment = input.environment;
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  const store = await storeFor2(intent, input.executionDirectory);
  const origin = decodeEvidenceObject(await store.readImmutableBytes(input.reference));
  if (
    origin.schemaVersion !== 1 ||
    origin.kind !==
      (initialSource(origin.source)
        ? closedSource(origin.source)
          ? 'initial-gcp-closed-cleanup-origin'
          : 'initial-gcp-applied-cleanup-origin'
        : 'gcp-applied-source-cleanup-origin') ||
    origin.directory !== input.executionDirectory ||
    fingerprint(origin.intent) !== fingerprint(intent) ||
    origin.contextHash !== contextHash ||
    fingerprint(Object.keys(origin.scopeInputs).sort()) !== fingerprint(scopeNames2.slice().sort())
  )
    throw new Error('Original durable applied cleanup context differs');
  for (const name of scopeNames2)
    if (origin.scopeInputs[name].path !== join26(origin.directory, name))
      throw new Error('Original applied cleanup source path differs');
  if (
    origin.scopeInputs['main.tf.json'].sha256 !== origin.receipt.configurationSha256 ||
    origin.scopeInputs['.terraform.lock.hcl'].sha256 !== origin.receipt.providerLockSha256
  )
    throw new Error('Original applied cleanup configuration differs');
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent,
    createReceipt: origin.receipt,
    bytes: await store.readImmutableBytes(origin.stateSnapshot),
    expectedStateSha256: origin.candidate.state.sha256,
  });
  const checkpoint = decodeEvidenceObject(await store.readImmutableBytes(origin.checkpointSnapshot));
  await store.readImmutableBytes(origin.planSnapshot);
  if (
    fingerprint(candidate) !== fingerprint(origin.candidate) ||
    (!closedSource(origin.source) && candidate.resources.length !== publicTerraformAddresses(intent).length) ||
    origin.planSnapshot.binding.sha256 !== origin.receipt.planSha256 ||
    (closedSource(origin.source)
      ? !['applying', 'applied'].includes(String(checkpoint.state))
      : checkpoint.state !== 'applied') ||
    fingerprint(checkpoint.receipt) !== fingerprint(origin.receipt) ||
    (!closedSource(origin.source) && !origin.proof.owned.complete) ||
    fingerprint(origin.proof.owned.state) !== fingerprint(candidate.state) ||
    origin.proof.owned.intentFingerprint !== fingerprint(intent) ||
    origin.proof.owned.receiptFingerprint !== fingerprint(origin.receipt) ||
    fingerprint(origin.proof.owned.addresses.slice().sort()) !==
      fingerprint(candidate.resources.map((row) => row.address).sort())
  )
    throw new Error('Original durable applied cleanup snapshots differ');
  const evidence = await openAuthority(intent, origin.directory, origin.source, origin.receipt, origin.proof);
  let monitor;
  let closed = false,
    refusal;
  const close = () => {
    closed = true;
    evidence.close();
    monitor?.close();
  };
  try {
    if (origin.proof.contextHash !== contextHash) throw new Error('Original durable applied authorization differs');
    monitor = await monitorOriginalInputs(
      mergeInputs2(origin.scopeInputs, origin.readerInputs, evidence.inputs, {
        origin: input.reference.binding,
        state: origin.stateSnapshot.binding,
        plan: origin.planSnapshot.binding,
        checkpoint: origin.checkpointSnapshot.binding,
      }),
    );
    const assertOriginal = async () => {
      if (closed) throw new Error('Original durable applied cleanup retired');
      if (refusal) throw refusal;
      try {
        signal?.throwIfAborted();
        await monitor?.assertOriginal();
        await evidence.assertOriginal();
        if (
          input.environment !== environment ||
          publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original durable applied context changed');
        await assertRetainedExecutorAbsent(origin.directory, initialSource(origin.source));
        await assertIndependentClosure(freeze7(structuredClone(origin.readerInputs)));
        await monitor?.assertOriginal();
        await evidence.assertOriginal();
        if (
          input.environment !== environment ||
          publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original durable applied context changed during closure');
        signal?.throwIfAborted();
        if (closed) throw new Error('Original durable applied cleanup retired during inspection');
      } catch (error) {
        refusal = error;
        throw error;
      }
    };
    await assertOriginal();
    return { store, origin: freeze7(origin), assertOriginal, close };
  } catch (error) {
    close();
    throw error;
  }
}
async function persistSuccessfulGcpCleanupOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    receipt = structuredClone(input.receipt);
  const source = structuredClone(input.source),
    readerInputs = structuredClone(input.readerInputs);
  const environment = input.environment,
    contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  const store = await storeFor2(intent, input.executionDirectory);
  const readProof = () =>
    initialSource(source)
      ? readInitialGcpCleanupOrigin(input.origin, intent)
      : readGcpAppliedSourceTeardownOrigin(input.origin, intent);
  const proof = await readProof();
  if (proof.contextHash !== contextHash || proof.original.receiptFingerprint !== fingerprint(receipt))
    throw new Error('Original applied cleanup publisher context or receipt differs');
  const evidence = await openAuthority(intent, input.executionDirectory, source, receipt, proof);
  let current;
  let monitor;
  try {
    const scopeInputs = Object.fromEntries(
      await Promise.all(
        scopeNames2.map(async (name) => [name, (await owned(join26(input.executionDirectory, name))).binding]),
      ),
    );
    if (
      scopeInputs['main.tf.json'].sha256 !== receipt.configurationSha256 ||
      scopeInputs['.terraform.lock.hcl'].sha256 !== receipt.providerLockSha256
    )
      throw new Error('Original applied configuration hash differs');
    current = await currentSnapshot2({ intent, receipt, directory: input.executionDirectory });
    if (
      (closedSource(source)
        ? !['applying', 'applied'].includes(String(current.journal.state))
        : current.journal.state !== 'applied') ||
      fingerprint(current.journal.receipt) !== fingerprint(receipt) ||
      current.plan.binding.sha256 !== receipt.planSha256 ||
      fingerprint(current.candidate.state) !== fingerprint(proof.owned.state) ||
      (!closedSource(source) && current.candidate.resources.length !== publicTerraformAddresses(intent).length)
    )
      throw new Error('Original successful applied checkpoint and complete state required');
    monitor = await monitorOriginalInputs(mergeInputs2(evidence.inputs, scopeInputs, readerInputs));
    const guard = async () => {
      signal?.throwIfAborted();
      await monitor?.assertOriginal();
      await current?.monitor.assertOriginal();
      await readProof();
      await assertRetainedExecutorAbsent(input.executionDirectory, initialSource(source));
      await assertIndependentClosure(freeze7(structuredClone(readerInputs)));
      await monitor?.assertOriginal();
      await current?.monitor.assertOriginal();
      if (
        input.environment !== environment ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
      )
        throw new Error('Original applied cleanup publication context changed');
      signal?.throwIfAborted();
    };
    await guard();
    const id = fingerprint({
      intent,
      receipt,
      source,
      scopeInputs,
      readerInputs,
      state: current.candidate.state,
    }).slice(7);
    const stateSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-state.json`, current.state.bytes);
    const planSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-plan.bin`, current.plan.bytes);
    const checkpointSnapshot = await store.writeImmutableBytes(
      `immutable-origin-${id}-checkpoint.json`,
      current.checkpoint.bytes,
    );
    const origin = {
      schemaVersion: 1,
      kind: initialSource(source)
        ? closedSource(source)
          ? 'initial-gcp-closed-cleanup-origin'
          : 'initial-gcp-applied-cleanup-origin'
        : 'gcp-applied-source-cleanup-origin',
      intent,
      directory: input.executionDirectory,
      contextHash,
      receipt,
      source,
      proof,
      candidate: current.candidate,
      scopeInputs,
      readerInputs,
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    await guard();
    const reference = await store.writeImmutableBytes(
      `immutable-origin-${id}.json`,
      Buffer.from(JSON.stringify(origin)),
    );
    await guard();
    return freeze7({ reference, ownership: proof.owned, original: proof.original, executionAuthorized: false });
  } finally {
    current?.monitor.close();
    monitor?.close();
    evidence.close();
  }
}
function assertReview(origin, review, before) {
  const { planHash, ...body } = review;
  assertDelete2(
    origin,
    review.savedPlan,
    before.resources.map((row) => row.address),
  );
  if (
    (initialSource(origin.source)
      ? review.schemaVersion !== 1 ||
        !('kind' in review) ||
        review.kind !== 'initial-gcp-qualification-cleanup-review' ||
        review.executionAuthorized !== false ||
        review.publicationQualified !== false
      : review.schemaVersion !== 3) ||
    review.operation !== 'teardown' ||
    review.engine !== 'terraform' ||
    review.intentFingerprint !== fingerprint(origin.intent) ||
    review.ownershipHash !== fingerprint(origin.proof.owned) ||
    fingerprint('original' in review ? review.original : review.originalAuthorization) !==
      fingerprint(origin.proof.original) ||
    fingerprint(review.state) !== fingerprint(before.state) ||
    fingerprint(body) !== planHash ||
    fingerprint(review.remaining.slice().sort()) !== fingerprint(before.resources.map((row) => row.address).sort())
  )
    throw new Error('Original durable applied cleanup review differs');
  assertCandidate2(origin, before);
}
async function persistGcpAppliedSourceCleanupReview(input, signal) {
  const source = await loadOrigin2(input, signal);
  let current;
  try {
    current = await currentSnapshot2(source.origin);
    assertReview(source.origin, input.review, current.candidate);
    const age = Date.now() - Date.parse(input.review.createdAt);
    if (
      !Number.isFinite(age) ||
      age >= 300000 ||
      age < -5000 ||
      current.journal.state !== 'planned' ||
      fingerprint(current.journal.receipt) !== fingerprint(input.review.savedPlan) ||
      current.plan.binding.sha256 !== input.review.savedPlan.planSha256
    )
      throw new Error('Current original applied cleanup review is stale or differs');
    await verifyCurrent2(input, source.origin, current.candidate, signal);
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    const id = input.review.planHash.slice(7);
    const stateSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-state.json`,
      current.state.bytes,
    );
    const planSnapshot = await source.store.writeImmutableBytes(`immutable-review-${id}-plan.bin`, current.plan.bytes);
    const checkpointSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-checkpoint.json`,
      current.checkpoint.bytes,
    );
    const review = {
      schemaVersion: 1,
      kind: 'gcp-applied-source-cleanup-review',
      origin: input.reference,
      review: structuredClone(input.review),
      candidate: current.candidate,
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    const reference = await source.store.writeImmutableBytes(
      `immutable-review-${id}.json`,
      Buffer.from(JSON.stringify(review)),
    );
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    return Object.freeze({ reference, executionAuthorized: false });
  } finally {
    current?.monitor.close();
    source.close();
  }
}
async function inspectSuccessfulGcpCleanupResume(input, signal) {
  const source = await loadOrigin2(input, signal);
  let current;
  let reviewMonitor;
  let release;
  let returned = false;
  try {
    release = await acquireProcessLock(join26(source.store.directory, '.gcp-cleanup-resume-lock'));
    current = await currentSnapshot2(source.origin);
    assertCandidate2(source.origin, current.candidate);
    const receipt = current.journal.receipt;
    if (current.plan.binding.sha256 !== receipt.planSha256) throw new Error('Current applied cleanup binary differs');
    const { absent, remaining } = await verifyCurrent2(input, source.origin, current.candidate, signal);
    let review;
    if (input.reviewReference) {
      review = decodeEvidenceObject(await source.store.readImmutableBytes(input.reviewReference));
      if (
        review.schemaVersion !== 1 ||
        review.kind !== 'gcp-applied-source-cleanup-review' ||
        fingerprint(review.origin) !== fingerprint(input.reference)
      )
        throw new Error('Original applied immutable review differs');
      const before = readGcpCaptureCleanupStateCandidate({
        intent: input.intent,
        createReceipt: source.origin.receipt,
        bytes: await source.store.readImmutableBytes(review.stateSnapshot),
        expectedStateSha256: review.candidate.state.sha256,
      });
      const checkpoint = decodeEvidenceObject(await source.store.readImmutableBytes(review.checkpointSnapshot));
      await source.store.readImmutableBytes(review.planSnapshot);
      assertReview(source.origin, review.review, before);
      if (
        fingerprint(before) !== fingerprint(review.candidate) ||
        checkpoint.state !== 'planned' ||
        fingerprint(checkpoint.receipt) !== fingerprint(review.review.savedPlan) ||
        review.planSnapshot.binding.sha256 !== review.review.savedPlan.planSha256 ||
        current.candidate.state.serial < before.state.serial
      )
        throw new Error('Original applied immutable review snapshots differ');
      reviewMonitor = await monitorOriginalInputs({
        review: input.reviewReference.binding,
        state: review.stateSnapshot.binding,
        plan: review.planSnapshot.binding,
        checkpoint: review.checkpointSnapshot.binding,
      });
    }
    let mode;
    if (!remaining.length && closedSource(source.origin.source) && source.origin.candidate.resources.length === 0) {
      if (receipt.operation === undefined) {
        if (
          !['applying', 'applied'].includes(String(current.journal.state)) ||
          fingerprint(receipt) !== fingerprint(source.origin.receipt) ||
          fingerprint(current.candidate.state) !== fingerprint(source.origin.candidate.state)
        )
          throw new Error('Original empty closed create checkpoint differs');
        mode = 'original';
      } else {
        if (
          review?.candidate.resources.length !== 0 ||
          !receipt.noChanges ||
          receipt.operation !== 'destroy' ||
          current.journal.state !== 'planned' ||
          fingerprint(receipt) !== fingerprint(review.review.savedPlan) ||
          fingerprint(current.candidate.state) !== fingerprint(review.candidate.state)
        )
          throw new Error('Original reviewed empty closed cleanup state differs');
        mode = 'planned-destroy';
      }
    } else if (!remaining.length) {
      if (
        !review?.candidate.resources.length ||
        current.candidate.state.serial <= review.candidate.state.serial ||
        receipt.operation !== 'destroy'
      )
        throw new Error('Original reviewed applied destroy required for completed cleanup');
      if (receipt.noChanges) {
        assertDelete2(source.origin, receipt, []);
        if (current.journal.state !== 'planned') throw new Error('Final empty destroy checkpoint differs');
      } else if (
        !['applying', 'applied'].includes(String(current.journal.state)) ||
        fingerprint(receipt) !== fingerprint(review.review.savedPlan)
      )
        throw new Error('Completed original applied destroy checkpoint differs');
      mode = 'completed-readonly';
    } else if (receipt.operation === 'destroy') {
      if (
        !review ||
        fingerprint(receipt) !== fingerprint(review.review.savedPlan) ||
        !['planned', 'applying', 'applied'].includes(String(current.journal.state))
      )
        throw new Error('Original current reviewed applied destroy required');
      mode =
        current.journal.state === 'planned' &&
        fingerprint(current.candidate.state) === fingerprint(review.candidate.state)
          ? 'planned-destroy'
          : 'partial-replan-required';
    } else {
      if (
        (closedSource(source.origin.source)
          ? !['applying', 'applied'].includes(String(current.journal.state))
          : current.journal.state !== 'applied') ||
        fingerprint(receipt) !== fingerprint(source.origin.receipt) ||
        fingerprint(current.candidate.state) !== fingerprint(source.origin.candidate.state)
      )
        throw new Error('Original successful create checkpoint differs');
      mode = 'original';
    }
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    await reviewMonitor?.assertOriginal();
    const close = () => {
      source.close();
      current?.monitor.close();
      reviewMonitor?.close();
    };
    const assertOriginal = async () => {
      await source.assertOriginal();
      await reviewMonitor?.assertOriginal();
    };
    await release();
    release = undefined;
    const result = Object.freeze({
      proof: source.origin.proof,
      createReceipt: source.origin.receipt,
      state: current.candidate.state,
      mode,
      absent: freeze7(absent),
      remaining: freeze7(remaining),
      executionAuthorized: false,
      requiresNewReviewedPlan:
        mode === 'partial-replan-required' ||
        (mode === 'planned-destroy' && Boolean(review && Date.now() - Date.parse(review.review.createdAt) >= 300000)),
      assertOriginal,
      close,
    });
    returned = true;
    return result;
  } finally {
    try {
      await release?.();
    } finally {
      if (!returned) {
        current?.monitor.close();
        reviewMonitor?.close();
        source.close();
      }
    }
  }
}
async function persistGcpAppliedSourceCleanupOrigin(input, signal) {
  const result = await persistSuccessfulGcpCleanupOrigin(input, signal);
  if (result.original.kind !== 'applied-source-qualification')
    throw new Error('Original worker cleanup authority required');
  return Object.freeze({ ...result, original: result.original });
}
async function persistInitialGcpAppliedCleanupOrigin(input, signal) {
  const result = await persistSuccessfulGcpCleanupOrigin(input, signal);
  if (result.original.kind !== 'initial-gcp-qualification-cleanup')
    throw new Error('Original initial cleanup authority required');
  return Object.freeze({ ...result, original: result.original });
}
async function inspectGcpAppliedSourceCleanupResume(input, signal) {
  const result = await inspectSuccessfulGcpCleanupResume(input, signal);
  if ('storageDirectory' in result.proof) {
    result.close();
    throw new Error('Original worker cleanup authority required');
  }
  return Object.freeze({ ...result, proof: result.proof });
}
async function inspectInitialGcpAppliedCleanupResume(input, signal) {
  const result = await inspectSuccessfulGcpCleanupResume(input, signal);
  if (!('storageDirectory' in result.proof)) {
    result.close();
    throw new Error('Original initial cleanup authority required');
  }
  return Object.freeze({ ...result, proof: result.proof });
}
var scopeNames2;
var init_applied_source_cleanup_durable = __esm(() => {
  init_deployment_store();
  init_process_lock();
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_applied_source_teardown_origin();
  init_capture_cleanup_admission();
  init_capture_cleanup_state();
  init_discovery();
  init_initial_qualification_cleanup_origin();
  init_source_campaign_evidence();
  init_terraform_context();
  init_terraform_public_ownership();
  init_terraform_public_teardown();
  scopeNames2 = ['deployment.json', 'main.tf.json', '.terraform.lock.hcl', 'deployment.tfrc'];
});

// plugins/gcloud/src/ce/applied-source-teardown-origin.ts
function freeze8(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze8);
    Object.freeze(value);
  }
  return value;
}
async function openGcpAppliedSourceTeardownOrigin(input, signal) {
  const intent = structuredClone(input.intent),
    receipt = structuredClone(input.receipt),
    source = structuredClone(input.source);
  const runtime = input.runtime,
    environment = runtime.environment;
  const assertApplied = runtime.session.assertApplied?.bind(runtime.session),
    readState = runtime.session.readStateIdentity?.bind(runtime.session),
    readFields = runtime.session.readApplyAttemptResourceFields?.bind(runtime.session);
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  if (
    intent.schemaVersion !== 2 ||
    intent.engine !== 'terraform' ||
    !assertApplied ||
    !readState ||
    !readFields ||
    typeof input.assertIndependentClosure !== 'function' ||
    runtime.capturedTeardownOrigin ||
    runtime.appliedSourceTeardownOrigin
  )
    throw new Error('Original successful source scope and shared applied inspection required');
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  assertGcpTerraformOwnedTransition(intent, receipt, 'deploy', publicTerraformAddresses(intent));
  const observation = {
    api: runtime.api,
    observePlatform: runtime.observePlatform.bind(runtime),
    environment,
    session: { readApplyAttemptResourceFields: readFields },
  };
  const evidence = await openGcpSourceCampaignEvidence({ intent, source });
  let closed = false,
    returned = false;
  let refusal;
  const close = () => {
    closed = true;
    evidence.close();
  };
  const guard = async () => {
    if (closed) throw new Error('Original applied source teardown is retired');
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await evidence.assertOriginal();
      if (publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash)
        throw new Error('Original applied source context changed');
      await assertIndependentClosure();
      await evidence.assertOriginal();
      if (
        runtime.environment !== environment ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
      )
        throw new Error('Original applied source environment or context changed during closure');
      signal?.throwIfAborted();
      if (closed) throw new Error('Original applied source teardown retired during inspection');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    assertSuccessfulGcpSourceTerminal(evidence.terminal);
    await guard();
    await evidence.assertReceipt(receipt);
    await assertApplied(receipt);
    await guard();
    const state = await readState();
    const owned = await inspectPublicTerraformOwnership(observation, intent, receipt, signal);
    await guard();
    await assertApplied(receipt);
    if (
      !owned.complete ||
      fingerprint(owned.state) !== fingerprint(state) ||
      fingerprint(await readState()) !== fingerprint(state)
    )
      throw new Error('Complete original applied ownership and stable state required');
    await guard();
    const original = freeze8({
      schemaVersion: 1,
      kind: 'applied-source-qualification',
      planHash: `sha256:${evidence.authorizationSha256}`,
      receiptFingerprint: fingerprint(receipt),
      intentFingerprint: fingerprint(intent),
      originSha256: evidence.sourceHash.slice(7),
      authorizationSha256: evidence.authorizationSha256,
      reviewSha256: evidence.reviewSha256,
    });
    const value = Object.freeze({
      schemaVersion: 1,
      kind: 'applied-source-gcp-teardown-origin',
      executionAuthorized: false,
      close,
    });
    issued7.set(value, {
      intent: fingerprint(intent),
      contextHash,
      original,
      owned: freeze8(structuredClone(owned)),
      assertOriginal: guard,
    });
    returned = true;
    return value;
  } finally {
    if (!returned) close();
  }
}
async function readGcpAppliedSourceTeardownOrigin(value, intent) {
  const original = issued7.get(value);
  if (!original || original.intent !== fingerprint(intent))
    throw new Error('Source-issued original applied teardown capability required');
  await original.assertOriginal();
  return Object.freeze({ original: original.original, owned: original.owned, contextHash: original.contextHash });
}
async function resumeGcpAppliedSourceTeardownOrigin(input, signal) {
  const resumed = await inspectGcpAppliedSourceCleanupResume(input, signal);
  const origin = Object.freeze({
    schemaVersion: 1,
    kind: 'applied-source-gcp-teardown-origin',
    executionAuthorized: false,
    close: resumed.close,
  });
  issued7.set(origin, {
    intent: fingerprint(input.intent),
    contextHash: resumed.proof.contextHash,
    original: resumed.proof.original,
    owned: resumed.proof.owned,
    assertOriginal: resumed.assertOriginal,
  });
  const { proof: _proof, assertOriginal: _assertOriginal, ...view } = resumed;
  return Object.freeze({ ...view, origin });
}
var issued7;
var init_applied_source_teardown_origin = __esm(() => {
  init_applied_source_cleanup_durable();
  init_discovery();
  init_source_campaign_evidence();
  init_terraform_context();
  init_terraform_public_ownership();
  init_terraform_teardown();
  issued7 = new WeakMap();
});

// plugins/gcloud/src/ce/terraform-ha-profile.ts
function qualifiedGcpTerraformHaProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value;
  return (
    Object.keys(p).sort().join(',') ===
      'diskGiB,imageIdentitySha256,lifecycleEvidenceSha256,machineType,operationalContractFingerprint,providerLockSha256,region,schemaVersion,scope,versions,zones' &&
    Array.isArray(p.zones) &&
    !!p.versions &&
    typeof p.versions === 'object' &&
    p.schemaVersion === 2 &&
    p.scope === 'original-three-node-terraform-ha' &&
    p.region === 'northamerica-northeast1' &&
    fingerprint(p.zones) ===
      fingerprint(['northamerica-northeast1-a', 'northamerica-northeast1-b', 'northamerica-northeast1-c']) &&
    p.machineType === 'n2-standard-8' &&
    p.diskGiB === 80 &&
    fingerprint(p.versions) === fingerprint({ terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.13' }) &&
    [p.imageIdentitySha256, p.providerLockSha256, p.operationalContractFingerprint, p.lifecycleEvidenceSha256].every(
      hash6,
    )
  );
}
function assertGcpTerraformHaScope(intent, boundary) {
  assertGcpSiteAccessProfile(intent);
  const p = boundary.terraformHaLifecycle;
  const contract = boundary.operationalHealthContract;
  const expected = boundary.operationalHealthExpected;
  if (
    !qualifiedGcpTerraformHaProfile(p) ||
    p.operationalContractFingerprint !== (contract?.contractFingerprint ?? expected?.contractFingerprint) ||
    !hash6(contract?.qualificationFingerprint ?? expected?.qualificationFingerprint) ||
    intent.engine !== 'terraform' ||
    intent.sites.length !== 1 ||
    intent.sites[0].nodes.length !== 3 ||
    intent.region !== p.region ||
    intent.machineType !== p.machineType ||
    intent.diskGiB !== p.diskGiB ||
    fingerprint(intent.sites[0].nodes.map((n) => n.zone).sort()) !== fingerprint(p.zones) ||
    intent.sites[0].nodes.some(
      (n) => n.interfaces.length !== 2 || n.interfaces[0].role !== 'slo' || n.interfaces[1].role !== 'sli',
    )
  )
    throw new Error('Qualified immutable Terraform HA lifecycle scope required');
  return p;
}
function assertGcpTerraformHaProfile(intent, boundary, deployment = false) {
  const p = assertGcpTerraformHaScope(intent, boundary);
  if (fingerprint(intent.image) !== p.imageIdentitySha256)
    throw new Error('Qualified immutable Terraform HA lifecycle scope required');
  const contract = boundary.operationalHealthContract;
  if (
    deployment &&
    (!contract ||
      !qualifiedOperationalRelease(
        contract.qualification,
        contract.qualificationFingerprint,
        contract.contractFingerprint,
      ))
  )
    throw new Error('Qualified operational release required for Terraform HA deployment');
  return p;
}
function gcpDeploymentLifecycleFingerprint(intent, boundary) {
  if (intent.sites[0]?.nodes.length !== 3) return fingerprint(boundary.singleNodeLifecycle);
  return terraformHaLifecycleFingerprint(intent, boundary, assertGcpTerraformHaProfile(intent, boundary));
}
function terraformHaLifecycleFingerprint(intent, boundary, profile) {
  const siteAccessFingerprint = gcpSiteAccessFingerprint(intent);
  return fingerprint({
    profile,
    ...(intent.schemaVersion === 2
      ? {
          observerScope: {
            access: intent.observer,
            identity: gcpTerraformObserverIdentity(intent),
            image: GCP_TERRAFORM_OBSERVER_IMAGE,
          },
        }
      : {}),
    ...(siteAccessFingerprint ? { siteAccessFingerprint } : {}),
    operationalQualificationFingerprint:
      boundary.operationalHealthContract?.qualificationFingerprint ??
      boundary.operationalHealthExpected?.qualificationFingerprint,
  });
}
async function gcpOwnedTerraformCleanupLifecycleFingerprint(runtime, intent, boundary) {
  const profile = assertGcpTerraformHaScope(intent, boundary);
  if (fingerprint(intent.image) === profile.imageIdentitySha256)
    return gcpDeploymentLifecycleFingerprint(intent, boundary);
  if (runtime.capturedTeardownOrigin && runtime.appliedSourceTeardownOrigin)
    throw new Error('Ambiguous original Terraform source origins');
  const source = runtime.capturedTeardownOrigin
    ? await readGcpCapturedTeardownOrigin(runtime.capturedTeardownOrigin, intent)
    : runtime.appliedSourceTeardownOrigin
      ? await readGcpAppliedSourceTeardownOrigin(runtime.appliedSourceTeardownOrigin, intent)
      : undefined;
  if (
    !source ||
    source.original.intentFingerprint !== fingerprint(intent) ||
    source.owned.intentFingerprint !== fingerprint(intent)
  )
    throw new Error('Source-issued original cleanup image required');
  return fingerprint({
    schemaVersion: 1,
    kind: 'original-owned-terraform-ha-cleanup',
    qualifiedLifecycleFingerprint: terraformHaLifecycleFingerprint(intent, boundary, profile),
    originalImageIdentitySha256: fingerprint(intent.image),
    originalAuthorizationFingerprint: fingerprint(source.original),
  });
}
var hash6 = (v) => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/.test(v);
var init_terraform_ha_profile = __esm(() => {
  init_applied_source_teardown_origin();
  init_captured_teardown_origin();
  init_discovery();
  init_observer_scope();
  init_operational_health();
  init_site_access();
});

// plugins/gcloud/src/ce/operational-release.ts
import { createHash as createHash17 } from 'node:crypto';

async function resolveGcpOperationalRelease(
  fetcher = fetchGcpRelease,
  signal,
  pin = GCP_OPERATIONAL_RELEASE_PIN,
  compiledSourceHashes = operational_source_hashes_default,
) {
  if (!pin) return;
  if (
    !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(pin.tag) ||
    !/^[a-f0-9]{40}$/.test(pin.sourceCommit) ||
    ![
      pin.profileAssetDigest,
      pin.contractFingerprint,
      pin.qualificationAssetDigest,
      pin.qualificationFingerprint,
    ].every((value) => /^sha256:[a-f0-9]{64}$/.test(value))
  )
    throw new Error('Operational release pin malformed');
  const bounded = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  const read = async (url, maximum = 4 * 1024 * 1024) => {
    bounded.throwIfAborted();
    const response = await fetcher(url, { signal: bounded, headers: { Accept: 'application/vnd.github+json' } });
    if (!response.ok || !response.body) throw new Error('Operational immutable asset unavailable');
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        bounded.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximum) throw new Error('Operational immutable asset exceeds bound');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    bounded.throwIfAborted();
    return Buffer.concat(chunks);
  };
  const decode = (bytes) => {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Operational release JSON malformed');
    return value;
  };
  const base = `https://api.github.com/repos/${repository}`;
  const release = decode(await read(`${base}/releases/tags/${pin.tag}`));
  if (
    release.tag_name !== pin.tag ||
    release.immutable !== true ||
    release.draft !== false ||
    release.prerelease !== false
  )
    throw new Error('Operational release is not final and immutable');
  const reference = decode(await read(`${base}/git/ref/tags/${pin.tag}`));
  let target = reference.object;
  if (target?.type === 'tag' && typeof target.sha === 'string' && /^[a-f0-9]{40}$/.test(target.sha)) {
    const tag = decode(await read(`${base}/git/tags/${target.sha}`));
    target = tag.object;
  }
  if (target?.type !== 'commit' || target.sha !== pin.sourceCommit)
    throw new Error('Operational release immutable source differs');
  const asset = async (name, digest) => {
    if (!Array.isArray(release.assets)) throw new Error('Operational release assets malformed');
    const assets = release.assets.filter((value) => value && typeof value === 'object' && value.name === name);
    const url = `https://github.com/${repository}/releases/download/${pin.tag}/${name}`;
    if (assets.length !== 1 || assets[0].digest !== digest || assets[0].browser_download_url !== url)
      throw new Error('Operational release asset identity differs');
    const bytes = await read(url);
    if (`sha256:${createHash17('sha256').update(bytes).digest('hex')}` !== digest)
      throw new Error('Operational release asset bytes differ');
    return decode(bytes);
  };
  const profile = await asset('gcp-operational-health-v2.json', pin.profileAssetDigest);
  const qualification = await asset('gcp-operational-qualification-v2.json', pin.qualificationAssetDigest);
  if (
    !qualifiedOperationalProfile(profile, pin.contractFingerprint) ||
    !qualifiedOperationalRelease(qualification, pin.qualificationFingerprint, pin.contractFingerprint)
  )
    throw new Error('Operational profile or qualification differs');
  if (fingerprint(profile.sourceHashes) !== fingerprint(compiledSourceHashes))
    throw new Error('Operational parser source drift requires explicit requalification');
  if (
    (pin.terraformHaLifecycle !== undefined || pin.terraformHaLifecycleFingerprint !== undefined) &&
    (!qualifiedGcpTerraformHaProfile(pin.terraformHaLifecycle) ||
      pin.terraformHaLifecycle.operationalContractFingerprint !== pin.contractFingerprint ||
      fingerprint(pin.terraformHaLifecycle) !== pin.terraformHaLifecycleFingerprint ||
      fingerprint(qualification.terraformHaLifecycle) !== pin.terraformHaLifecycleFingerprint)
  )
    throw new Error('Operational lifecycle qualification differs');
  return {
    profile,
    contractFingerprint: pin.contractFingerprint,
    qualification,
    qualificationFingerprint: pin.qualificationFingerprint,
    ...(pin.terraformHaLifecycle ? { terraformHaLifecycle: structuredClone(pin.terraformHaLifecycle) } : {}),
  };
}
var GCP_OPERATIONAL_RELEASE_PIN,
  repository = 'f5-sales-demo/api-specs-enriched';
var init_operational_release = __esm(() => {
  init_discovery();
  init_operational_health();
  init_operational_source_hashes();
  init_release_fetch();
  init_terraform_ha_profile();
});

// plugins/gcloud/src/ce/contract.ts
import { createHash as createHash18 } from 'node:crypto';

function qualifiedGcpHaObservationMappings(assets) {
  if (!Array.isArray(assets)) return;
  const matches = assets.filter((asset) => asset && asset.name === 'openapi.json');
  if (
    matches.length !== 1 ||
    matches[0].digest !== SMSV2_RELEASE.assets['openapi.json'] ||
    matches[0].browser_download_url !==
      `https://github.com/${GCP_CE_API_RELEASE.repository}/releases/download/${GCP_CE_API_RELEASE.tag}/openapi.json`
  )
    return;
  return {
    componentStatus: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/ves-system/status?cached=false',
    serviceInventory: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/list-service',
  };
}
async function resolveGcpContract(fetcher = fetchGcpRelease, signal) {
  const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  const read = async (url, maximum = 1024 * 1024) => {
    combined.throwIfAborted();
    const response = await fetcher(url, {
      signal: combined,
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`Contract release unavailable: HTTP ${response.status}`);
    if (!response.body) throw new Error('Contract response body unavailable');
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        combined.throwIfAborted();
        const { done, value } = await reader.read();
        combined.throwIfAborted();
        if (done) break;
        size += value.length;
        if (size > maximum) throw new Error('Contract response exceeds size limit');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    return Buffer.concat(chunks);
  };
  const decode = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const base = `https://api.github.com/repos/${GCP_CE_API_RELEASE.repository}`;
  const release = decode(await read(`${base}/releases/tags/${GCP_CE_API_RELEASE.tag}`));
  if (
    release.tag_name !== GCP_CE_API_RELEASE.tag ||
    release.immutable !== true ||
    release.draft !== false ||
    release.prerelease !== false
  )
    throw new Error('Contract release is not final and immutable');
  const assets = release.assets;
  if (!Array.isArray(assets)) throw new Error('Malformed contract release assets');
  const matches = assets.filter((asset) => asset.name === 'smsv2-contract.json');
  const expectedUrl = `https://github.com/${GCP_CE_API_RELEASE.repository}/releases/download/${GCP_CE_API_RELEASE.tag}/smsv2-contract.json`;
  if (
    matches.length !== 1 ||
    matches[0].digest !== GCP_CE_API_RELEASE.contractDigest ||
    matches[0].browser_download_url !== expectedUrl
  )
    throw new Error('Contract asset identity mismatch');
  const bytes = await read(expectedUrl, 4 * 1024 * 1024);
  if (`sha256:${createHash18('sha256').update(bytes).digest('hex')}` !== GCP_CE_API_RELEASE.contractDigest)
    throw new Error('Contract asset digest mismatch');
  const contract = decode(bytes);
  if (
    contract.contract_id !== 'f5xc-smsv2-api/v1' ||
    !contract.providers ||
    typeof contract.providers !== 'object' ||
    Array.isArray(contract.providers)
  )
    throw new Error('Malformed executable CE contract');
  const gcp = contract.providers.gcp;
  const observations =
    gcp?.registration_observation?.availability === 'observational_read_only' &&
    gcp.registration_observation.path === '/api/register/namespaces/system/registrations_by_site/{site_name}' &&
    gcp.registration_observation.method === 'GET' &&
    gcp.registration_observation.required_provider === 'GOOGLE' &&
    gcp.physical_interface_observation?.availability === 'observational_read_only' &&
    gcp.global_health_observation?.availability === 'observational_read_only' &&
    gcp.global_health_observation.path === '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health' &&
    gcp.global_health_observation.method === 'GET' &&
    gcp.global_health_observation.healthy_state === 'PROVISIONED' &&
    gcp.global_health_observation.exact_node_join_required === true &&
    fingerprint(gcp.global_health_observation.state_values) ===
      fingerprint(['WAITING_FOR_CONFIG', 'WAITING_FOR_APPROVAL', 'PROVISIONING', 'PROVISIONED', 'FAILED', 'RESETTING'])
      ? {
          configuration: '/api/config/namespaces/system/securemesh_site_v2s/{site}',
          registrations: '/api/register/namespaces/system/registrations_by_site/{site}',
          health: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health',
        }
      : undefined;
  let operationalHealthContract;
  if (observations) {
    try {
      operationalHealthContract = await resolveGcpOperationalRelease(fetcher, combined);
    } catch {
      signal?.throwIfAborted();
    }
  }
  return {
    release: GCP_CE_API_RELEASE,
    fingerprint: fingerprint(contract),
    availability: 'unavailable',
    reason: Object.hasOwn(contract.providers, 'gcp')
      ? 'gcp_provider_requires_consumer_qualification'
      : 'gcp_provider_not_published',
    ...(observations ? { observations } : {}),
    ...(operationalHealthContract ? { operationalHealthContract } : {}),
    ...(GCP_OPERATIONAL_RELEASE_PIN?.terraformHaLifecycle &&
    qualifiedGcpTerraformHaProfile(GCP_OPERATIONAL_RELEASE_PIN.terraformHaLifecycle) &&
    fingerprint(GCP_OPERATIONAL_RELEASE_PIN.terraformHaLifecycle) ===
      GCP_OPERATIONAL_RELEASE_PIN.terraformHaLifecycleFingerprint
      ? { terraformHaLifecycle: structuredClone(GCP_OPERATIONAL_RELEASE_PIN.terraformHaLifecycle) }
      : {}),
    ...(GCP_OPERATIONAL_RELEASE_PIN
      ? {
          operationalHealthExpected: {
            contractFingerprint: GCP_OPERATIONAL_RELEASE_PIN.contractFingerprint,
            qualificationFingerprint: GCP_OPERATIONAL_RELEASE_PIN.qualificationFingerprint,
          },
        }
      : {}),
    ...(observations && qualifiedGcpHaObservationMappings(assets)
      ? { haObservations: qualifiedGcpHaObservationMappings(assets) }
      : {}),
    ...(gcp?.single_node_lifecycle?.availability === 'evidence_backed_single_node' &&
    gcp.single_node_lifecycle.node_count === 1 &&
    gcp.single_node_lifecycle.interface_count === 2 &&
    gcp.single_node_lifecycle.consumer_runtime_qualification_required === true
      ? { singleNodeLifecycle: structuredClone(gcp.single_node_lifecycle) }
      : {}),
  };
}
var GCP_CE_API_RELEASE;
var init_contract = __esm(() => {
  init_release_publication();
  init_discovery();
  init_operational_release();
  init_release_fetch();
  init_terraform_ha_profile();
  GCP_CE_API_RELEASE = {
    repository: SMSV2_RELEASE.repository,
    tag: SMSV2_RELEASE.tag,
    contractDigest: SMSV2_RELEASE.assets['smsv2-contract.json'],
  };
});

// plugins/gcloud/src/ce/teardown-plan.ts
function planGcpOwnedTeardown(resources, scope) {
  if (!/^[a-z]+(?:-[a-z]+)+\d$/.test(scope.region)) throw new Error('Explicit teardown region required');
  if (!resources.length) throw new Error('Independent absence verification required for empty teardown inventory');
  const identities = new Set();
  for (const r of resources) {
    validateGcpResourceIdentity(r);
    if (
      r.project !== scope.project ||
      r.deploymentName !== scope.deploymentName ||
      r.engine !== scope.engine ||
      !/^\d+$/.test(r.id) ||
      identities.has(r.selfLink)
    )
      throw new Error('Teardown inventory ownership differs or duplicates');
    identities.add(r.selfLink);
    const prefix = `https://www.googleapis.com/compute/v1/projects/${scope.project}/`;
    if (!r.selfLink.startsWith(prefix) || !Number.isInteger(ORDER[r.kind]))
      throw new Error('Teardown inventory identity is invalid');
    const segments = r.selfLink.slice(prefix.length).split('/');
    if (
      (segments[0] === 'regions' && segments[1] !== scope.region) ||
      (segments[0] === 'zones' && !new RegExp(`^${scope.region}-[a-z]$`).test(segments[1]))
    )
      throw new Error('Teardown resource region differs');
  }
  const ordered = [...resources].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.selfLink.localeCompare(b.selfLink));
  return {
    schemaVersion: 1,
    scope: structuredClone(scope),
    resources: structuredClone(ordered),
    executable: false,
    required: [
      'exact ledger/live ownership recheck',
      'reviewed teardown approval',
      'platform drain and registration cleanup',
      'brownfield restoration inventory',
      'independent absence checks',
    ],
    sha256: fingerprint({ scope, resources: ordered }),
  };
}
var ORDER;
var init_teardown_plan = __esm(() => {
  init_discovery();
  init_ownership();
  ORDER = {
    route: 0,
    firewall: 1,
    instance: 2,
    disk: 3,
    address: 4,
    router: 5,
    subnetwork: 6,
    network: 7,
  };
});

// plugins/gcloud/src/ce/native-teardown.ts
async function applyGcpNativeTeardown(store, api, plan, approvedHash, signal) {
  const expected = planGcpOwnedTeardown(plan.resources, plan.scope);
  if (plan.scope.engine !== 'native' || approvedHash !== expected.sha256 || plan.sha256 !== expected.sha256)
    throw new Error('Reviewed native teardown differs');
  signal?.throwIfAborted();
  return store.exclusive(async () => {
    const owned = await readGcpResourceInventory(store, plan.scope);
    if (
      fingerprint(owned.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink))) !==
      fingerprint(plan.resources.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink)))
    )
      throw new Error('Complete teardown ledger differs');
    const filename = `gcp-teardown-${plan.sha256.slice(7)}.json`;
    let checkpoint;
    try {
      checkpoint = await store.read(filename);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      checkpoint = { planHash: plan.sha256, resources: {} };
    }
    if (checkpoint.planHash !== approvedHash || !checkpoint.resources) throw new Error('Teardown checkpoint differs');
    for (const resource of plan.resources) {
      signal?.throwIfAborted();
      const parts = resource.selfLink.split('/'),
        scope = parts[7],
        location = scope === 'global' ? undefined : parts[8],
        name = parts.at(-1);
      const base =
        resource.kind === 'subnetwork'
          ? ['compute', 'networks', 'subnets']
          : [
              'compute',
              resource.kind === 'instance'
                ? 'instances'
                : resource.kind === 'network'
                  ? 'networks'
                  : resource.kind === 'disk'
                    ? 'disks'
                    : resource.kind === 'address'
                      ? 'addresses'
                      : resource.kind === 'firewall'
                        ? 'firewall-rules'
                        : resource.kind === 'router'
                          ? 'routers'
                          : 'routes',
            ];
      const flags = [
        `--project=${plan.scope.project}`,
        ...(scope === 'zones' ? [`--zone=${location}`] : scope === 'regions' ? [`--region=${location}`] : []),
      ];
      const observe = async () => {
        const r = await api.exec('gcloud', [...base, 'describe', name, ...flags, '--format=json(id,selfLink)'], {
          signal,
        });
        if (r.exitCode !== 0) {
          if (/\b404\b|was not found|not found/i.test(r.stderr)) return null;
          throw new Error('Teardown observation unavailable');
        }
        let v;
        try {
          v = JSON.parse(r.stdout);
        } catch {
          throw new Error('Malformed teardown identity');
        }
        return v;
      };
      const live = await observe();
      if (!live) {
        checkpoint.resources[resource.selfLink] = 'done';
        await store.write(filename, checkpoint);
        continue;
      }
      await assertGcpResourceOwnership(store, resource, live);
      if (checkpoint.resources[resource.selfLink] === 'done') throw new Error('Deleted resource reappeared');
      if (!checkpoint.resources[resource.selfLink]) {
        checkpoint.resources[resource.selfLink] = 'submitting';
        await store.write(filename, checkpoint);
        const r = await api.exec('gcloud', [...base, 'delete', name, ...flags, '--quiet', '--format=json'], {
          signal,
        });
        if (r.exitCode !== 0) throw new Error('Teardown submission requires reconciliation');
        if (await observe()) return { state: 'pending', resource: resource.selfLink };
      } else {
        throw new Error('Ambiguous deletion requires independent outcome reconciliation');
      }
      checkpoint.resources[resource.selfLink] = 'done';
      await store.write(filename, checkpoint);
    }
    return { state: 'done', absence: 'cloud-observed', independentAbsence: 'not-established', planHash: plan.sha256 };
  });
}
var init_native_teardown = __esm(() => {
  init_discovery();
  init_ownership();
  init_teardown_plan();
});

// plugins/gcloud/src/ce/deployment-teardown.ts
import { join as join27 } from 'node:path';

function assertGcpTeardownProfile(intent, contract, engine = 'native') {
  validateIntent(intent);
  if (intent.engine !== engine) throw new Error(`Teardown requires owning engine ${engine}`);
  const ha = engine === 'terraform' && intent.sites.length === 1 && intent.sites[0].nodes.length === 3;
  if (ha) assertGcpTerraformHaProfile(intent, contract);
  assertTeardownScope(intent, contract, ha);
}
function assertTeardownScope(intent, contract, ha) {
  if (!contract.singleNodeLifecycle || fingerprint(contract.release) !== fingerprint(GCP_CE_API_RELEASE))
    throw new Error('Qualified immutable teardown contract required');
  if (
    intent.sites.length !== 1 ||
    (!ha && intent.sites[0].nodes.length !== 1) ||
    intent.sites[0].nodes[0].interfaces.length !== 2 ||
    intent.sites[0].nodes[0].interfaces[1].role !== 'sli' ||
    intent.egress.mode !== 'external-ip' ||
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0
  )
    throw new Error('Qualified disposable single-node teardown profile required');
}
async function storage2(platform, intent) {
  const store = await platform.storage({
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: 'native',
    account: intent.project,
    region: intent.region,
  });
  const saved = await store.read('gcp-deployment-intent.json');
  if (
    !saved.intent ||
    saved.intentFingerprint !== fingerprint(intent) ||
    fingerprint(saved.intent) !== fingerprint(intent) ||
    saved.platformContext !== intent.platformContext
  )
    throw new Error('Persisted teardown deployment context differs');
  return store;
}
async function resolveGcpTerraformTeardownLifecycle(runtime, intent, contract) {
  if (intent.engine !== 'terraform') throw new Error('Teardown requires owning engine terraform');
  validateIntent(intent);
  const ha = intent.sites.length === 1 && intent.sites[0].nodes.length === 3;
  if (!ha) {
    assertGcpTeardownProfile(intent, contract, 'terraform');
    return;
  }
  const lifecycle = await gcpOwnedTerraformCleanupLifecycleFingerprint(runtime, intent, contract);
  assertTeardownScope(intent, contract, true);
  return lifecycle;
}
function assertGcpTeardownTopology(intent, resources) {
  const node = intent.sites[0].nodes[0],
    site = intent.sites[0].name;
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const required = [
    `${prefix}/zones/${node.zone}/instances/${node.name}`,
    ...node.interfaces.flatMap((nic) => [
      `${prefix}/global/networks/${nic.network}`,
      `${prefix}/regions/${intent.region}/subnetworks/${nic.subnet}`,
    ]),
  ];
  const disks = resources.filter((resource) => resource.kind === 'disk');
  if (
    resources.length !== 6 ||
    disks.length !== 1 ||
    disks[0].nodeName !== node.name ||
    disks[0].siteName !== site ||
    !disks[0].selfLink.startsWith(`${prefix}/zones/${node.zone}/disks/`) ||
    required.some((link) => resources.filter((r) => r.selfLink === link).length !== 1)
  )
    throw new Error('Complete disposable teardown topology required');
}
async function assertNativeCleanupTopology(store, intent, resources) {
  if (resources.length === 6) return assertGcpTeardownTopology(intent, resources);
  const cloud = translateGcpNativeCompute(intent);
  const checkpoint = await store.read(`gcp-create-${cloud.sha256.slice(7)}.json`);
  if (
    checkpoint.planHash !== cloud.sha256 ||
    !checkpoint.actions ||
    !resources.length ||
    Object.entries(checkpoint.actions).some(
      ([id, action]) => action.state !== 'done' || !cloud.actions.some((a) => a.id === id),
    )
  )
    throw new Error('Partial cleanup requires reconciled creation journal');
  const node = intent.sites[0].nodes[0];
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const expected = cloud.actions
    .filter((action) => checkpoint.actions?.[action.id]?.state === 'done')
    .map((action) => {
      if (action.dependencies.some((id) => checkpoint.actions?.[id]?.state !== 'done'))
        throw new Error('Creation journal dependency differs');
      const name = action.argv[action.kind === 'subnetwork' ? 4 : 3];
      const scope =
        action.kind === 'instance'
          ? `zones/${node.zone}/instances`
          : action.kind === 'network'
            ? 'global/networks'
            : `regions/${intent.region}/subnetworks`;
      return `${prefix}/${scope}/${name}`;
    });
  const disks = resources.filter((resource) => resource.kind === 'disk');
  const hasInstance = expected.includes(`${prefix}/zones/${node.zone}/instances/${node.name}`);
  if (
    disks.length !== (hasInstance ? 1 : 0) ||
    resources.length !== expected.length + disks.length ||
    expected.some((link) => resources.filter((resource) => resource.selfLink === link).length !== 1) ||
    disks.some(
      (disk) =>
        disk.nodeName !== node.name ||
        disk.siteName !== intent.sites[0].name ||
        !disk.selfLink.startsWith(`${prefix}/zones/${node.zone}/disks/`),
    )
  )
    throw new Error('Partial cleanup ledger differs from completed creation journal');
}
function gcpTeardownResourceObservationArgs(resource) {
  if (Object.hasOwn(resource, 'id')) validateGcpResourceIdentity(resource);
  else validateGcpResourceSelector(resource);
  if (!['instance', 'disk', 'network', 'subnetwork', 'firewall'].includes(resource.kind))
    throw new Error('Qualified disposable teardown resource kind required');
  const parts = resource.selfLink.split('/'),
    scope = parts[7],
    location = parts[8],
    name = parts.at(-1);
  const base =
    resource.kind === 'subnetwork'
      ? ['compute', 'networks', 'subnets']
      : [
          'compute',
          resource.kind === 'instance'
            ? 'instances'
            : resource.kind === 'disk'
              ? 'disks'
              : resource.kind === 'firewall'
                ? 'firewall-rules'
                : 'networks',
        ];
  return [
    ...base,
    'describe',
    name,
    `--project=${resource.project}`,
    ...(scope === 'zones' ? [`--zone=${location}`] : scope === 'regions' ? [`--region=${location}`] : []),
    '--format=json(id,selfLink)',
  ];
}
async function observeGcpTeardownResource(api, resource, signal) {
  const response = await api.exec('gcloud', gcpTeardownResourceObservationArgs(resource), { signal });
  signal?.throwIfAborted();
  if (response.exitCode !== 0) {
    if (/\b404\b|was not found|not found/i.test(response.stderr)) return null;
    throw new Error('Teardown ownership observation unavailable');
  }
  const result = JSON.parse(response.stdout);
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.selfLink !== resource.selfLink)
    throw new Error('Observed GCP resource scope differs');
  validateGcpResourceIdentity({ ...resource, id: result.id, selfLink: result.selfLink });
  return { id: result.id, selfLink: result.selfLink };
}
function assertGcpTeardownPolicyFresh(policy) {
  const age = Date.now() - Date.parse(policy.observedAt);
  if (
    policy.identity !== 'f5xc-ce-automation-policy/v2' ||
    !/^sha256:[a-f0-9]{64}$/.test(policy.normalizedSha256) ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 5 * 60000
  )
    throw new Error('Current teardown policy required');
}
async function planGcpDeploymentTeardown(platform, api, intent, contract, policy, signal) {
  assertGcpTeardownProfile(intent, contract);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  if (!platform.gcpLifecycle) throw new Error('Qualified shared teardown lifecycle unavailable');
  const store = await storage2(platform, intent),
    resources = await readGcpResourceInventory(store, intent);
  await assertNativeCleanupTopology(store, intent, resources);
  const cloud = planGcpOwnedTeardown(resources, {
    project: intent.project,
    region: intent.region,
    deploymentName: intent.deploymentName,
    engine: 'native',
  });
  const sources = [];
  for (const resource of resources) {
    const live = await observeGcpTeardownResource(api, resource, signal);
    if (!live) throw new Error('Initial teardown planning requires complete live inventory');
    await assertGcpResourceOwnership(store, resource, live);
    sources.push({ source: resource.selfLink, sha256: fingerprint(live) });
  }
  const lifecycle = await platform.gcpLifecycle(
    {
      deploymentId: intent.deploymentName,
      provider: 'gcp',
      engine: 'native',
      account: intent.project,
      region: intent.region,
    },
    intent.platformContext,
    signal,
  );
  const node = intent.sites[0].nodes[0],
    tokenName = `${node.name}-token`;
  const binding = await lifecycle.observeTeardown(tokenName, signal);
  const body = {
    schemaVersion: 1,
    operation: 'teardown',
    engine: 'native',
    intentFingerprint: fingerprint(intent),
    deploymentName: intent.deploymentName,
    project: intent.project,
    region: intent.region,
    platformContext: intent.platformContext,
    apiRelease: contract.release,
    policyReceipt: policy,
    createdAt: new Date().toISOString(),
    cloud,
    platform: binding,
    sourceReceipts: sources,
    approval: 'required',
    independentAbsence: 'required',
  };
  const plan = { ...body, planHash: fingerprint(body) };
  await store.write(`gcp-reviewed-${plan.planHash.slice(7)}.json`, plan);
  return plan;
}
async function applyGcpDeploymentTeardown(platform, api, intent, approvedHash, contract, policy, signal, onMutation) {
  assertGcpTeardownProfile(intent, contract);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash) || !platform.gcpLifecycle)
    throw new Error('Exact reviewed teardown authorization required');
  const store = await storage2(platform, intent);
  const plan = await store.read(`gcp-reviewed-${approvedHash.slice(7)}.json`);
  const { planHash, ...body } = plan;
  if (
    plan.schemaVersion !== 1 ||
    plan.operation !== 'teardown' ||
    plan.engine !== 'native' ||
    plan.project !== intent.project ||
    plan.region !== intent.region ||
    plan.deploymentName !== intent.deploymentName ||
    plan.platformContext !== intent.platformContext ||
    planHash !== approvedHash ||
    fingerprint(body) !== approvedHash ||
    plan.intentFingerprint !== fingerprint(intent) ||
    fingerprint(plan.apiRelease) !== fingerprint(contract.release) ||
    plan.policyReceipt.normalizedSha256 !== policy.normalizedSha256
  )
    throw new Error('Reviewed teardown plan/contract differs');
  const authorizationName = `gcp-authorized-${approvedHash.slice(7)}.json`;
  let authorization;
  try {
    authorization = await store.read(authorizationName);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const age = Date.now() - Date.parse(plan.createdAt);
  if (authorization ? authorization.planHash !== approvedHash : !Number.isFinite(age) || age < 0 || age > 5 * 60000)
    throw new Error('Teardown authorization missing or review stale');
  const release = await acquireProcessLock(join27(store.directory, '.gcp-deployment-lock'));
  try {
    const resources = await readGcpResourceInventory(store, intent);
    await assertNativeCleanupTopology(store, intent, resources);
    if (
      fingerprint(plan.cloud.resources.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink))) !==
      fingerprint(resources.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink)))
    )
      throw new Error('Reviewed teardown inventory differs');
    for (const resource of resources) {
      const live = await observeGcpTeardownResource(api, resource, signal);
      if (live) await assertGcpResourceOwnership(store, resource, live);
    }
    const lifecycle = await platform.gcpLifecycle(
      {
        deploymentId: intent.deploymentName,
        provider: 'gcp',
        engine: 'native',
        account: intent.project,
        region: intent.region,
      },
      intent.platformContext,
      signal,
    );
    const current = await lifecycle.observeTeardown(plan.platform.tokenName, signal);
    if (
      current.siteUid !== plan.platform.siteUid ||
      (plan.platform.siteAbsent && !current.siteAbsent) ||
      (!current.tokenAbsent && current.tokenIdentityHash !== plan.platform.tokenIdentityHash)
    )
      throw new Error('Reviewed teardown platform identity differs');
    await store.write(authorizationName, { planHash: approvedHash });
    const mutatingApi = {
      exec: async (command, args, options) => {
        if (args.includes('delete')) onMutation?.();
        return api.exec(command, args, options);
      },
    };
    const shared = {
      read: (name) => store.read(name),
      write: (name, value) => store.write(name, value),
      exclusive: async (fn) => fn(),
    };
    const outcome = await applyGcpNativeTeardown(shared, mutatingApi, plan.cloud, plan.cloud.sha256, signal);
    if (outcome.state !== 'done') return { state: 'pending', phase: 'cloud', planHash: approvedHash };
    const token = current.tokenAbsent
      ? { absent: true }
      : await (async () => {
          onMutation?.();
          return lifecycle.revokeToken(plan.platform.tokenName, signal, plan.platform.tokenIdentityHash);
        })();
    if (!token.absent) return { state: 'pending', phase: 'token-revocation', planHash: approvedHash };
    const site = current.siteAbsent
      ? { absent: true }
      : await (async () => {
          onMutation?.();
          return lifecycle.deleteSite(signal);
        })();
    if (!site.absent) return { state: 'pending', phase: 'site-deletion', planHash: approvedHash };
    for (const resource of resources)
      if (await observeGcpTeardownResource(api, resource, signal))
        throw new Error('Independent cloud absence check failed');
    const absence = await lifecycle.observeTeardown(plan.platform.tokenName, signal);
    if (!absence.siteAbsent || !absence.tokenAbsent) throw new Error('Independent platform absence check failed');
    const evidence = {
      schemaVersion: 1,
      engine: 'native',
      deploymentName: intent.deploymentName,
      planHash: approvedHash,
      observedAt: new Date().toISOString(),
      cloudAbsent: resources.length,
      siteAbsent: true,
      tokenAbsent: true,
      state: 'done',
    };
    await store.write(`gcp-evidence-${approvedHash.slice(7)}.json`, evidence);
    return evidence;
  } finally {
    await release();
  }
}
var init_deployment_teardown = __esm(() => {
  init_process_lock();
  init_compute_plan();
  init_contract();
  init_discovery();
  init_native_teardown();
  init_ownership();
  init_teardown_plan();
  init_terraform_ha_profile();
  init_validation();
});

// plugins/gcloud/src/ce/terraform-public-ownership.ts
function publicTerraformPlatformScope(intent) {
  return intent.sites.flatMap((site) => [
    { address: `xcsh_securemesh_site_v2.${site.name.replaceAll('-', '_')}`, siteName: site.name },
    ...site.nodes.map((node) => ({
      address: `xcsh_token.${node.name.replaceAll('-', '_')}`,
      siteName: site.name,
      tokenName: `${node.name}-token`,
    })),
  ]);
}
function publicTerraformAddresses(intent) {
  return [
    ...publicTerraformCloudScope(intent).map(
      (resource) =>
        `google_compute_${resource.kind}.${resource.selfLink.substring(resource.selfLink.lastIndexOf('/') + 1).replaceAll('-', '_')}`,
    ),
    ...publicTerraformPlatformScope(intent).map((resource) => resource.address),
  ];
}
function publicTerraformSelections(intent) {
  return Object.fromEntries(
    publicTerraformAddresses(intent).map((address) => {
      const common = ['name', 'project', 'self_link'];
      const observer = intent.schemaVersion === 2 ? gcpTerraformObserverIdentity(intent) : undefined;
      if (observer && address === `google_compute_instance.${observer.key}`)
        return [
          address,
          [
            ...common,
            'zone',
            'instance_id',
            'boot_disk.length',
            'boot_disk.0.source',
            'boot_disk.0.auto_delete',
            'network_interface.length',
            'network_interface.0.network',
            'network_interface.0.subnetwork',
            'network_interface.0.access_config.length',
            'service_account.length',
            'can_ip_forward',
            'machine_type',
            'tags',
            'labels',
            'metadata',
          ],
        ];
      if (observer && address === `google_compute_disk.${observer.key}`)
        return [address, [...common, 'zone', 'disk_id', 'image', 'size', 'type', 'labels']];
      if (address.startsWith('google_compute_instance.'))
        return [
          address,
          [
            ...common,
            'zone',
            'instance_id',
            'boot_disk.length',
            'boot_disk.0.source',
            'boot_disk.0.auto_delete',
            'network_interface.length',
            ...(intent.sites.some((site) => site.nodes.length === 3) ? ['tags'] : []),
            ...[0, 1].flatMap((n) => [`network_interface.${n}.network`, `network_interface.${n}.subnetwork`]),
          ],
        ];
      if (address.startsWith('google_compute_disk.')) return [address, [...common, 'zone', 'disk_id']];
      if (address.startsWith('google_compute_network.')) return [address, [...common, 'numeric_id']];
      if (address.startsWith('google_compute_firewall.'))
        return [
          address,
          [
            ...common,
            'creation_timestamp',
            'network',
            'direction',
            'source_ranges',
            'destination_ranges',
            'target_tags',
            'allow',
          ],
        ];
      if (address.startsWith('google_compute_subnetwork.'))
        return [address, [...common, 'region', 'subnetwork_id', 'network', 'ip_cidr_range']];
      return [
        address,
        ['name', 'namespace', 'creation_identity_sha256', ...(address.startsWith('xcsh_token.') ? ['site_name'] : [])],
      ];
    }),
  );
}
function publicTerraformCloudScope(intent) {
  validateIntent(intent);
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const resources = intent.sites.flatMap((site) =>
    site.nodes.flatMap((node) => [
      {
        kind: 'instance',
        selfLink: `${prefix}/zones/${node.zone}/instances/${node.name}`,
        siteName: site.name,
        nodeName: node.name,
      },
      {
        kind: 'disk',
        selfLink: `${prefix}/zones/${node.zone}/disks/${node.name}`,
        siteName: site.name,
        nodeName: node.name,
      },
      ...node.interfaces.flatMap((nic) => [
        { kind: 'network', selfLink: `${prefix}/global/networks/${nic.network}` },
        { kind: 'subnetwork', selfLink: `${prefix}/regions/${intent.region}/subnetworks/${nic.subnet}` },
      ]),
    ]),
  );
  for (const site of intent.sites.filter((site) => site.nodes.length === 3))
    for (const nic of site.nodes[0].interfaces)
      for (const direction of ['ingress', 'egress'])
        resources.push({
          kind: 'firewall',
          selfLink: `${prefix}/global/firewalls/${site.name}-ha-${nic.role}-${direction}`,
        });
  if (intent.schemaVersion === 2) {
    const observer = gcpTerraformObserverIdentity(intent);
    resources.push(
      { kind: 'instance', selfLink: `${prefix}/zones/${observer.zone}/instances/${observer.name}` },
      { kind: 'disk', selfLink: `${prefix}/zones/${observer.zone}/disks/${observer.name}` },
      { kind: 'firewall', selfLink: `${prefix}/global/firewalls/${observer.firewallName}` },
    );
  }
  return [...new Map(resources.map((resource) => [resource.selfLink, resource])).values()].map((resource) => ({
    ...resource,
    project: intent.project,
    deploymentName: intent.deploymentName,
    engine: 'terraform',
  }));
}
async function inspectPublicTerraformOwnership(runtime, intent, receipt, signal) {
  if (intent.engine !== 'terraform') throw new Error('Terraform ownership requires the owning engine');
  if (!runtime.session.readApplyAttemptResourceFields) throw new Error('Restricted attempt inspection unavailable');
  const selections = publicTerraformSelections(intent);
  const projected = await runtime.session.readApplyAttemptResourceFields(
    receipt,
    selections,
    runtime.environment,
    signal,
  );
  assertPublicTerraformSnapshot(intent, receipt, projected);
  const scope = publicTerraformCloudScope(intent);
  const concurrency = readCleanupObservationConcurrency(runtime.api);
  const observations = await mapCleanupObservations(
    scope,
    async (expected, index) => {
      const address = publicTerraformAddresses(intent)[index];
      const value = projected.resources[address];
      const live = await observeGcpTeardownResource(runtime.api, expected, signal);
      if (!value) {
        if (live) throw new Error('Unidentified cloud object requires reconciliation');
        return;
      }
      if (!live || live.selfLink !== expected.selfLink || !/^\d+$/.test(live.id))
        throw new Error('Missing owning cloud object requires reconciliation');
      const idField = ['instance_id', 'disk_id', 'numeric_id', 'subnetwork_id'][
        ['instance', 'disk', 'network', 'subnetwork', 'firewall'].indexOf(expected.kind)
      ];
      if (
        value.name !== expected.selfLink.split('/').at(-1) ||
        value.project !== intent.project ||
        value.self_link !== expected.selfLink ||
        (expected.kind !== 'firewall' && String(value[idField]) !== live.id)
      )
        throw new Error('Replacement cloud identity requires reconciliation');
      if (
        ['instance', 'disk'].includes(expected.kind) &&
        value.zone !== expected.selfLink.split('/zones/')[1]?.split('/')[0]
      )
        throw new Error('Cloud zone identity differs');
      if (expected.kind === 'subnetwork') {
        const nic = intent.sites
          .flatMap((site) => site.nodes.flatMap((node) => node.interfaces))
          .find((n) => expected.selfLink.endsWith(`/subnetworks/${n.subnet}`));
        if (
          !nic ||
          value.region !== intent.region ||
          value.ip_cidr_range !== nic.cidr ||
          value.network !==
            scope.find((r) => r.kind === 'network' && r.selfLink.endsWith(`/networks/${nic.network}`))?.selfLink
        )
          throw new Error('Subnet ownership topology differs');
      }
      if (expected.kind === 'firewall') {
        if (concurrency === 1) await assertOriginalFirewallInsert(runtime, intent, value, live.id, signal);
        const observer = intent.schemaVersion === 2 ? gcpTerraformObserverIdentity(intent) : undefined;
        if (observer && value.name === observer.firewallName) {
          if (
            value.network !==
              `https://www.googleapis.com/compute/v1/projects/${intent.project}/global/networks/${observer.network}` ||
            value.direction !== 'INGRESS' ||
            fingerprint(value.source_ranges) !== fingerprint([intent.observer?.sshSourceCidr]) ||
            fingerprint(value.destination_ranges ?? []) !== fingerprint([]) ||
            fingerprint(value.target_tags) !== fingerprint([observer.name]) ||
            fingerprint(value.allow) !== fingerprint([{ protocol: 'tcp', ports: ['22'] }])
          )
            throw new Error('Original observer SSH firewall topology differs');
        } else {
          const binding = intent.sites
            .flatMap((site) =>
              site.nodes[0].interfaces.flatMap((nic) =>
                ['INGRESS', 'EGRESS'].map((direction) => ({
                  site,
                  nic,
                  direction,
                  name: `${site.name}-ha-${nic.role}-${direction.toLowerCase()}`,
                })),
              ),
            )
            .find((row) => expected.selfLink.endsWith(`/firewalls/${row.name}`));
          if (
            !binding ||
            value.network !==
              `https://www.googleapis.com/compute/v1/projects/${intent.project}/global/networks/${binding.nic.network}` ||
            value.direction !== binding.direction ||
            fingerprint(value.source_ranges ?? []) !==
              fingerprint(binding.direction === 'INGRESS' ? ['0.0.0.0/0'] : []) ||
            fingerprint(value.destination_ranges ?? []) !==
              fingerprint(binding.direction === 'EGRESS' ? ['0.0.0.0/0'] : []) ||
            fingerprint(value.target_tags) !== fingerprint([`${binding.site.name}-ha-peer`]) ||
            fingerprint(value.allow) !== fingerprint([{ protocol: 'all', ports: [] }])
          )
            throw new Error('HA interface firewall ownership topology differs');
        }
      }
      return { ...expected, id: live.id };
    },
    signal,
    concurrency,
  );
  const resources = observations.filter((row) => row !== undefined);
  if (concurrency !== 1)
    await mapCleanupObservations(
      resources.filter((resource) => resource.kind === 'firewall'),
      async (resource) => {
        const address = `google_compute_firewall.${resource.selfLink.split('/').at(-1)?.replaceAll('-', '_')}`;
        const value = projected.resources[address];
        if (!value) throw new Error('Original firewall state binding unavailable');
        await assertOriginalFirewallInsert(runtime, intent, value, resource.id, signal);
      },
      signal,
      concurrency,
    );
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  for (const site of intent.sites)
    for (const node of site.nodes) {
      const key = node.name.replaceAll('-', '_');
      const instance = projected.resources[`google_compute_instance.${key}`];
      if (
        instance &&
        (instance['boot_disk.length'] !== 1 ||
          instance['boot_disk.0.source'] !== `${prefix}/zones/${node.zone}/disks/${node.name}` ||
          instance['boot_disk.0.auto_delete'] !== false ||
          !projected.resources[`google_compute_disk.${key}`] ||
          instance['network_interface.length'] !== node.interfaces.length ||
          (site.nodes.length === 3 &&
            (!Array.isArray(instance.tags) || !instance.tags.includes(`${site.name}-ha-peer`))) ||
          node.interfaces.some(
            (nic) =>
              instance[`network_interface.${nic.index}.network`] !== `${prefix}/global/networks/${nic.network}` ||
              instance[`network_interface.${nic.index}.subnetwork`] !==
                `${prefix}/regions/${intent.region}/subnetworks/${nic.subnet}`,
          ))
      )
        throw new Error('VM/disk/NIC owning topology differs');
    }
  if (intent.schemaVersion === 2) {
    const observer = gcpTerraformObserverIdentity(intent),
      key = observer.key;
    const disk = projected.resources[`google_compute_disk.${key}`],
      vm = projected.resources[`google_compute_instance.${key}`];
    const labels = { 'xcsh-deployment': intent.deploymentName, 'xcsh-engine': 'terraform', 'xcsh-role': 'observer' };
    const image = `https://www.googleapis.com/compute/v1/projects/${GCP_TERRAFORM_OBSERVER_IMAGE.project}/global/images/${GCP_TERRAFORM_OBSERVER_IMAGE.name}`;
    if (
      disk &&
      (disk.image !== image ||
        disk.size !== 20 ||
        disk.type !== 'pd-balanced' ||
        fingerprint(disk.labels) !== fingerprint(labels))
    )
      throw new Error('Original observer disk/image ownership differs');
    if (
      vm &&
      (!disk ||
        vm['boot_disk.length'] !== 1 ||
        vm['boot_disk.0.auto_delete'] !== false ||
        vm['boot_disk.0.source'] !== `${prefix}/zones/${observer.zone}/disks/${observer.name}` ||
        vm['network_interface.length'] !== 1 ||
        vm['network_interface.0.access_config.length'] !== 1 ||
        vm['service_account.length'] !== 0 ||
        vm.can_ip_forward !== false ||
        vm.machine_type !== 'e2-micro' ||
        vm['network_interface.0.network'] !== `${prefix}/global/networks/${observer.network}` ||
        vm['network_interface.0.subnetwork'] !== `${prefix}/regions/${intent.region}/subnetworks/${observer.subnet}` ||
        fingerprint(vm.tags) !== fingerprint([observer.name]) ||
        fingerprint(vm.labels) !== fingerprint(labels) ||
        fingerprint(vm.metadata) !==
          fingerprint({
            'ssh-keys': `ubuntu:${intent.observer?.publicKey}`,
            'block-project-ssh-keys': 'TRUE',
            'enable-oslogin': 'FALSE',
          }))
    )
      throw new Error('Original observer VM/disk/NIC/access ownership differs');
    await assertOriginalObserverLiveBindings(runtime, intent, resources, signal);
  }
  const platform = {};
  for (const observation of await observePublicTerraformPlatform(runtime, intent, signal)) {
    const { address, absent, hash, siteName, tokenName } = observation;
    const value = projected.resources[address];
    if (!value) {
      if (!absent) throw new Error('Unidentified XC object requires reconciliation');
      continue;
    }
    if (
      absent ||
      typeof hash !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/.test(hash) ||
      value.creation_identity_sha256 !== hash ||
      value.namespace !== 'system' ||
      value.name !== (tokenName ?? siteName) ||
      (tokenName && value.site_name !== siteName)
    )
      throw new Error('Original XC creation identity differs');
    platform[address] = hash;
  }
  const addresses = Object.keys(projected.resources).filter((address) => projected.resources[address] !== null);
  return {
    schemaVersion: intent.schemaVersion === 2 ? 3 : 2,
    intentFingerprint: fingerprint(intent),
    receiptFingerprint: fingerprint(receipt),
    state: { sha256: projected.stateSha256, lineage: projected.lineage, serial: projected.serial },
    projectionHash: fingerprint(projected.resources),
    addresses,
    resources,
    platform,
    complete: addresses.length === publicTerraformAddresses(intent).length,
  };
}
async function observePublicTerraformPlatform(runtime, intent, signal) {
  const rows = new Map();
  for (const site of intent.sites)
    for (const node of site.nodes) {
      signal?.throwIfAborted();
      const tokenName = `${node.name}-token`;
      const observed = await runtime.observePlatform(site.name, tokenName, signal);
      signal?.throwIfAborted();
      if (
        observed.siteName !== site.name ||
        observed.tokenName !== tokenName ||
        typeof observed.siteAbsent !== 'boolean' ||
        typeof observed.tokenAbsent !== 'boolean'
      )
        throw new Error('Scoped Platform observation differs');
      const siteRow = {
        address: `xcsh_securemesh_site_v2.${site.name.replaceAll('-', '_')}`,
        siteName: site.name,
        absent: observed.siteAbsent,
        hash: observed.siteIdentitySha256,
      };
      const prior = rows.get(siteRow.address);
      if (prior && fingerprint(prior) !== fingerprint(siteRow))
        throw new Error('XC site identity changed during node observations');
      rows.set(siteRow.address, siteRow);
      const address = `xcsh_token.${node.name.replaceAll('-', '_')}`;
      rows.set(address, {
        address,
        siteName: site.name,
        tokenName,
        absent: observed.tokenAbsent,
        hash: observed.tokenIdentitySha256,
      });
    }
  return [...rows.values()];
}
function assertPublicTerraformSnapshot(intent, receipt, projected) {
  const selections = publicTerraformSelections(intent);
  if (
    projected.schemaVersion !== 1 ||
    projected.planSha256 !== receipt.planSha256 ||
    !['applying', 'applied'].includes(projected.applyState) ||
    !/^[a-f0-9]{64}$/.test(projected.stateSha256) ||
    !projected.lineage?.trim() ||
    !Number.isSafeInteger(projected.serial) ||
    projected.serial < 0 ||
    fingerprint(Object.keys(projected.resources).sort()) !== fingerprint(Object.keys(selections).sort())
  )
    throw new Error('Original state snapshot binding differs');
  for (const [address, value] of Object.entries(projected.resources))
    if (value !== null && fingerprint(Object.keys(value).sort()) !== fingerprint(selections[address].slice().sort()))
      throw new Error('Unexpected or sensitive state projection');
}
function gcpFirewallInsertObservationArgs(intent, name, selfLink) {
  return [
    [
      'compute',
      'firewall-rules',
      'describe',
      name,
      '--project',
      intent.project,
      '--format=json(id,selfLink,creationTimestamp)',
      '--quiet',
    ],
    [
      'compute',
      'operations',
      'list',
      '--project',
      intent.project,
      '--filter',
      `operationType=insert AND targetLink=${selfLink}`,
      '--format=json',
      '--quiet',
    ],
  ];
}
async function assertOriginalFirewallInsert(runtime, intent, value, originalId, signal) {
  if (
    typeof value.creation_timestamp !== 'string' ||
    !Number.isFinite(Date.parse(value.creation_timestamp)) ||
    typeof value.name !== 'string' ||
    typeof value.self_link !== 'string' ||
    !/^[1-9]\d*$/.test(originalId)
  )
    throw new Error('Original firewall insert timestamp unavailable');
  signal?.throwIfAborted();
  const creation = Date.parse(value.creation_timestamp);
  const observation = await runtime.api.exec(
    'gcloud',
    gcpFirewallInsertObservationArgs(intent, value.name, value.self_link)[0],
    { signal },
  );
  signal?.throwIfAborted();
  if (observation.exitCode !== 0) throw new Error('Original firewall creation identity unavailable');
  const live = parseGcloudJsonOutput(observation.stdout);
  if (
    !live ||
    String(live.id) !== originalId ||
    live.selfLink !== value.self_link ||
    typeof live.creationTimestamp !== 'string' ||
    Date.parse(live.creationTimestamp) !== creation
  )
    throw new Error('Original firewall live creation identity differs');
  const result = await runtime.api.exec(
    'gcloud',
    gcpFirewallInsertObservationArgs(intent, value.name, value.self_link)[1],
    { signal },
  );
  signal?.throwIfAborted();
  if (result.exitCode !== 0) throw new Error('Original firewall insert evidence unavailable');
  const rows = parseGcloudJsonOutput(result.stdout);
  if (!Array.isArray(rows)) throw new Error('Original firewall insert evidence malformed');
  const original = rows.filter(
    (row) =>
      row.operationType === 'insert' &&
      row.status === 'DONE' &&
      !row.error &&
      row.targetLink === value.self_link &&
      typeof row.insertTime === 'string' &&
      typeof row.startTime === 'string' &&
      typeof row.endTime === 'string' &&
      Date.parse(row.insertTime) <= creation &&
      creation <= Date.parse(row.endTime) &&
      Date.parse(row.insertTime) <= Date.parse(row.startTime) &&
      Date.parse(row.startTime) <= Date.parse(row.endTime),
  );
  if (original.length !== 1 || String(original[0].targetId) !== originalId)
    throw new Error('Original firewall insert target identity differs');
  return {
    targetId: originalId,
    creationTimestamp: value.creation_timestamp,
    evidenceHash: fingerprint({ operation: original[0], live }),
  };
}
function gcpObserverLiveObservationArgs(intent, kind) {
  const observer = gcpTerraformObserverIdentity(intent);
  return [
    'compute',
    kind === 'disk' ? 'disks' : 'instances',
    'describe',
    observer.name,
    `--project=${intent.project}`,
    `--zone=${observer.zone}`,
    kind === 'disk'
      ? '--format=json(id,selfLink,sourceImage,sourceImageId)'
      : '--format=json(id,selfLink,serviceAccounts,canIpForward,networkInterfaces)',
  ];
}
async function assertOriginalObserverLiveBindings(runtime, intent, resources, signal) {
  if (intent.schemaVersion !== 2) return;
  const observer = gcpTerraformObserverIdentity(intent),
    prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const expectedImage = `https://www.googleapis.com/compute/v1/projects/${GCP_TERRAFORM_OBSERVER_IMAGE.project}/global/images/${GCP_TERRAFORM_OBSERVER_IMAGE.name}`;
  await mapCleanupObservations(
    ['disk', 'instance'],
    async (kind) => {
      const link = `${prefix}/zones/${observer.zone}/${kind === 'disk' ? 'disks' : 'instances'}/${observer.name}`;
      const original = resources.find((row) => row.selfLink === link);
      if (!original) return;
      const result = await runtime.api.exec('gcloud', gcpObserverLiveObservationArgs(intent, kind), { signal });
      signal?.throwIfAborted();
      if (result.exitCode !== 0) throw new Error('Original observer live ownership projection unavailable');
      const live = parseGcloudJsonOutput(result.stdout);
      if (String(live.id) !== original.id || live.selfLink !== link)
        throw new Error('Original observer numeric identity changed');
      if (kind === 'disk') {
        if (live.sourceImage !== expectedImage || live.sourceImageId !== GCP_TERRAFORM_OBSERVER_IMAGE.id)
          throw new Error('Original observer numeric image binding differs');
      } else {
        const nics = live.networkInterfaces;
        const noAccounts =
          live.serviceAccounts === undefined ||
          (Array.isArray(live.serviceAccounts) && live.serviceAccounts.length === 0);
        if (
          !noAccounts ||
          live.canIpForward !== false ||
          !Array.isArray(nics) ||
          nics.length !== 1 ||
          !nics[0] ||
          typeof nics[0] !== 'object' ||
          nics[0].network !== `${prefix}/global/networks/${observer.network}` ||
          nics[0].subnetwork !== `${prefix}/regions/${intent.region}/subnetworks/${observer.subnet}`
        )
          throw new Error('Original observer live account/NIC ownership differs');
      }
    },
    signal,
    readCleanupObservationConcurrency(runtime.api),
  );
}
var init_terraform_public_ownership = __esm(() => {
  init_exec();
  init_bounded_cleanup_observations();
  init_deployment_teardown();
  init_discovery();
  init_observer_scope();
  init_validation();
});

// plugins/gcloud/src/ce/capture-cleanup-state.ts
import { createHash as createHash19 } from 'node:crypto';

function readGcpCaptureCleanupStateCandidate(input) {
  const intent = structuredClone(input.intent);
  validateIntent(intent);
  const receipt = structuredClone(input.createReceipt);
  const expected = publicTerraformAddresses(intent);
  if (
    intent.engine !== 'terraform' ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== intent.deploymentName ||
    receipt.backendIdentity !== `local:${intent.deploymentName}` ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256) ||
    !/^[a-f0-9]{64}$/.test(receipt.configurationSha256) ||
    !/^[a-f0-9]{64}$/.test(receipt.providerLockSha256) ||
    !Array.isArray(receipt.changes) ||
    receipt.changes.length !== expected.length ||
    receipt.changes.some(
      (row) =>
        !row ||
        !expected.includes(row.address) ||
        row.type !== row.address.split('.')[0] ||
        !Array.isArray(row.actions) ||
        row.actions.length !== 1 ||
        row.actions[0] !== 'create',
    ) ||
    new Set(receipt.changes.map((row) => row.address)).size !== expected.length ||
    input.bytes.byteLength > 16 * 1024 * 1024
  )
    throw fail();
  const bytes = Buffer.from(input.bytes);
  const stateSha256 = createHash19('sha256').update(bytes).digest('hex');
  if (stateSha256 !== input.expectedStateSha256 || !/^[a-f0-9]{64}$/.test(input.expectedStateSha256)) throw fail();
  const state = decodeEvidenceObject(bytes);
  if (
    state.version !== 4 ||
    !plainString(state.lineage) ||
    !Number.isSafeInteger(state.serial) ||
    state.serial < 0 ||
    !Array.isArray(state.resources)
  )
    throw fail();
  const resources = [];
  const seen = new Set();
  const identities = new Set();
  for (const value of state.resources) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail();
    const row = value;
    if (row.mode === 'data') continue;
    if (
      row.mode !== 'managed' ||
      row.module !== undefined ||
      !plainString(row.type) ||
      !plainString(row.name) ||
      !Array.isArray(row.instances) ||
      row.instances.length !== 1
    )
      throw fail();
    const address = `${row.type}.${row.name}`;
    if (!expected.includes(address) || seen.has(address)) throw fail();
    const instance = row.instances[0];
    if (!instance || typeof instance !== 'object' || Array.isArray(instance)) throw fail();
    const item = instance;
    if (
      item.deposed !== undefined ||
      item.index_key !== undefined ||
      !item.attributes ||
      typeof item.attributes !== 'object' ||
      Array.isArray(item.attributes)
    )
      throw fail();
    const id = item.attributes.id;
    if (!plainString(id) || identities.has(`${row.type}:${id}`)) throw fail();
    seen.add(address);
    identities.add(`${row.type}:${id}`);
    resources.push(Object.freeze({ address, id }));
  }
  return Object.freeze({
    schemaVersion: 1,
    kind: 'gcp-capture-cleanup-state-candidate',
    intentFingerprint: fingerprint(intent),
    createPlanSha256: receipt.planSha256,
    state: Object.freeze({ sha256: stateSha256, lineage: state.lineage, serial: state.serial }),
    resources: Object.freeze(resources.sort((a, b) => a.address.localeCompare(b.address))),
    liveOwnershipVerified: false,
    readerClosureVerified: false,
    executionAuthorized: false,
  });
}
var fail = () => new Error('Original declared GCP capture cleanup state required'),
  plainString = (value) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 2048 &&
    value.trim() === value &&
    !/[\0\r\n]/.test(value);
var init_capture_cleanup_state = __esm(() => {
  init_evidence_json();
  init_discovery();
  init_terraform_public_ownership();
  init_validation();
});

// plugins/terraform/src/durable-gcp-create-source.ts
import { createHash as createHash20 } from 'node:crypto';
import { lstat as lstat15 } from 'node:fs/promises';
import { basename as basename6, join as join28 } from 'node:path';

function assertDurableGcpCreateSource(value, owner, deployment, receipt, directory) {
  const proof = issued8.get(value);
  if (
    !proof ||
    proof.owner !== fingerprint(owner) ||
    proof.deployment !== fingerprint(deployment) ||
    proof.receipt !== fingerprint(receipt) ||
    proof.directory !== directory
  )
    throw new Error('Original source-issued durable GCP create proof required');
}
function identityRows(bytes) {
  const state = decodeEvidenceObject(bytes);
  const result = new Map();
  for (const row of state.resources) {
    if (row.mode === 'data') continue;
    const attributes = row.instances[0].attributes;
    result.set(
      `${row.type}.${row.name}`,
      fingerprint(
        Object.fromEntries(
          identityFields.filter((key) => Object.hasOwn(attributes, key)).map((key) => [key, attributes[key]]),
        ),
      ),
    );
  }
  return result;
}
function bounded(record, maximum) {
  const size = Number(record?.binding?.expectedIdentity?.size);
  if (!Number.isSafeInteger(size) || size < 1 || size > maximum)
    throw new Error('Bounded original durable GCP evidence required');
}
async function openDurableGcpCreateSource(input) {
  const store = input.store,
    owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    original = structuredClone(input.original),
    platform = input.platform;
  const directory = join28(store.directory, owner.deploymentId);
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash7(deployment.configuration) ||
    receipt.providerLockSha256 !== hash7(deployment.providerLock)
  )
    throw new Error('Original durable GCP deployment scope differs');
  const readerReference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  const reader = decodeEvidenceObject(await store.readImmutableBytes(readerReference));
  const family = familyNames.find(
    (name) =>
      original.reference?.binding?.path ===
      join28(directory, name, 'admissions', basename6(store.directory), original.reference.name),
  );
  if (!family) throw new Error('Original owned GCP cleanup origin path required');
  bounded(original.reference, 16 * 1024 * 1024);
  await owned(original.reference.binding.path, 16 * 1024 * 1024);
  const originStore = await CeDeploymentStore.open(join28(directory, family, 'admissions'), owner);
  const origin = decodeEvidenceObject(await originStore.readImmutableBytes(original.reference));
  const applied = family === 'applied-source-cleanup-verification';
  const closed = origin.kind === 'initial-gcp-closed-cleanup-origin';
  if (
    origin.schemaVersion !== 1 ||
    (applied
      ? !['initial-gcp-applied-cleanup-origin', 'initial-gcp-closed-cleanup-origin'].includes(String(origin.kind))
      : origin.kind !== 'gcp-capture-cleanup-origin') ||
    origin.directory !== directory ||
    fingerprint(origin.receipt) !== fingerprint(receipt) ||
    fingerprint(origin.readerInputs) !== fingerprint(reader.readerInputs)
  )
    throw new Error('Original durable GCP create origin or readers differ');
  const intent = origin.intent;
  if (
    intent?.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    intent.project !== owner.account ||
    intent.region !== owner.region ||
    intent.deploymentName !== owner.deploymentId
  )
    throw new Error('Original durable GCP intent owner differs');
  const authority = await readInitialGcpCleanupAuthority({
    runtime: { store },
    intent,
    review: original.review,
    approvedPlanHash: original.approvedPlanHash,
  });
  if (fingerprint(authority.review.savedPlan) !== fingerprint(receipt))
    throw new Error('Original durable GCP consumed authority receipt differs');
  const scope = origin.scopeInputs;
  const required = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    ...(applied ? [] : ['lock:claim.json', 'lock:lifetime.json', 'lock:capture-unresolved.json']),
  ];
  if (!scope || fingerprint(Object.keys(scope).sort()) !== fingerprint(required.sort()))
    throw new Error('Original durable GCP source coverage differs');
  for (const name of required) {
    const expected = name.startsWith('lock:')
      ? join28(directory, '.terraform-executor-lock', name.slice(5))
      : join28(directory, name);
    if (scope[name]?.path !== expected) throw new Error('Original durable GCP source path differs');
  }
  if (
    scope['main.tf.json'].sha256 !== receipt.configurationSha256 ||
    scope['.terraform.lock.hcl'].sha256 !== receipt.providerLockSha256
  )
    throw new Error('Original durable GCP source configuration differs');
  const manifest = decodeEvidenceObject((await owned(scope['deployment.json'].path, 65536)).bytes);
  if (
    manifest.schemaVersion !== 1 ||
    manifest.engine !== 'terraform' ||
    manifest.stage !== undefined ||
    manifest.deploymentId !== deployment.deploymentId ||
    fingerprint(manifest.scope) !== fingerprint(deployment.scope) ||
    manifest.backendIdentity !== deployment.backendIdentity ||
    manifest.terraformVersion !== deployment.terraformVersion ||
    manifest.configurationSha256 !== receipt.configurationSha256 ||
    manifest.providerLockSha256 !== receipt.providerLockSha256
  )
    throw new Error('Original durable GCP deployment manifest differs');
  const { stateSnapshot, planSnapshot, checkpointSnapshot } = origin;
  bounded(stateSnapshot, 16 * 1024 * 1024);
  bounded(planSnapshot, 16 * 1024 * 1024);
  bounded(checkpointSnapshot, 65536);
  const originalStateBytes = await originStore.readImmutableBytes(stateSnapshot);
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent,
    createReceipt: receipt,
    bytes: originalStateBytes,
    expectedStateSha256: origin.candidate.state.sha256,
  });
  if (decodeEvidenceObject(originalStateBytes).terraform_version !== deployment.terraformVersion)
    throw new Error('Original durable GCP state Terraform version differs');
  const originalIdentities = identityRows(originalStateBytes);
  const checkpoint = decodeEvidenceObject(await originStore.readImmutableBytes(checkpointSnapshot));
  await originStore.readImmutableBytes(planSnapshot);
  const ownership = applied ? origin.proof?.owned : origin.ownership;
  if (
    fingerprint(candidate) !== fingerprint(origin.candidate) ||
    planSnapshot.binding.sha256 !== receipt.planSha256 ||
    fingerprint(checkpoint.receipt) !== fingerprint(receipt) ||
    (applied && !closed
      ? checkpoint.state !== 'applied'
      : !['applying', 'applied'].includes(String(checkpoint.state))) ||
    !ownership ||
    ownership.intentFingerprint !== fingerprint(intent) ||
    ownership.receiptFingerprint !== fingerprint(receipt) ||
    fingerprint(ownership.state) !== fingerprint(candidate.state) ||
    fingerprint(ownership.addresses.slice().sort()) !==
      fingerprint(candidate.resources.map((row) => row.address).sort()) ||
    (applied && !closed && ownership.complete !== true)
  )
    throw new Error('Original durable GCP create snapshots or ownership differ');
  if (applied) {
    const source = origin.source;
    const proof = origin.proof;
    if (
      source?.kind !== (closed ? 'initial-gcp-closed-authority' : 'initial-gcp-applied-authority') ||
      fingerprint(source.review) !== fingerprint(original.review) ||
      source.approvedPlanHash !== original.approvedPlanHash ||
      proof?.original?.reviewSourceSha256 !== original.review.binding.sha256 ||
      proof.original.authorizationSourceSha256 !== authority.authorizationRecord.binding.sha256 ||
      proof.original.receiptFingerprint !== fingerprint(receipt) ||
      proof.original.planHash !== original.approvedPlanHash
    )
      throw new Error('Original durable GCP applied authority differs');
  }
  if (!platform.gcpObservations) throw new Error('Normal Platform selected GCP context required');
  const observations = await platform.gcpObservations(owner, intent.platformContext);
  const readEnvironment = observations.terraformEnvironment?.bind(observations);
  if (!readEnvironment) throw new Error('Normal Platform GCP cleanup environment required');
  const inputs = {
    ...Object.fromEntries(Object.entries(scope).map(([name, value]) => [`scope:${name}`, value])),
    reader: readerReference.binding,
    origin: original.reference.binding,
    state: stateSnapshot.binding,
    plan: planSnapshot.binding,
    checkpoint: checkpointSnapshot.binding,
    review: original.review.binding,
    authorization: authority.authorizationRecord.binding,
  };
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    refusal;
  const close = () => {
    retired = true;
    monitor.close();
  };
  const assertOriginal = async () => {
    if (retired) throw new Error('Original durable GCP create proof retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      await originStore.verify();
      if (applied) {
        try {
          await lstat15(join28(directory, '.terraform-executor-lock', 'capture-unresolved.json'));
          throw new Error('Retained capture failure cannot enter successful durable cleanup');
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
      if (fingerprint(store.owner) !== fingerprint(owner) || fingerprint(originStore.owner) !== fingerprint(owner))
        throw new Error('Original durable GCP owner changed');
      await store.readImmutableBytes(readerReference);
      await store.readImmutableBytes(original.review);
      await store.readImmutableBytes(authority.authorizationRecord);
      const environment = await readEnvironment();
      if (
        !environment.XCSH_API_TOKEN ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== origin.contextHash
      )
        throw new Error('Original durable GCP selected context changed');
      const current = await owned(join28(directory, 'terraform.tfstate'), 16 * 1024 * 1024);
      if (decodeEvidenceObject(current.bytes).terraform_version !== deployment.terraformVersion)
        throw new Error('Original durable GCP current state Terraform version changed');
      const state = readGcpCaptureCleanupStateCandidate({
        intent,
        createReceipt: receipt,
        bytes: current.bytes,
        expectedStateSha256: current.binding.sha256,
      });
      const originalIds = new Map(candidate.resources.map((row) => [row.address, row.id]));
      const currentIdentities = identityRows(current.bytes);
      if (
        state.state.lineage !== candidate.state.lineage ||
        state.state.serial < candidate.state.serial ||
        (state.state.serial === candidate.state.serial && state.state.sha256 !== candidate.state.sha256) ||
        state.resources.some(
          (row) =>
            originalIds.get(row.address) !== row.id ||
            originalIdentities.get(row.address) !== currentIdentities.get(row.address),
        )
      )
        throw new Error('Original durable GCP current state lineage or identities changed');
      await monitor.assertOriginal();
      await store.verify();
      if (retired) throw new Error('Original durable GCP proof retired during verification');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertOriginal();
    const proof = Object.freeze({ readerReference, assertOriginal, close });
    issued8.set(proof, {
      owner: fingerprint(owner),
      deployment: fingerprint(deployment),
      receipt: fingerprint(receipt),
      directory,
    });
    return proof;
  } catch (error) {
    close();
    throw error;
  }
}
function durableUnsubmittedGcpCreateSource(source, owner, deployment, receipt, directory) {
  assertUnsubmittedGcpCreateSource(source, owner, deployment, receipt);
  if (source.originalInputs['deployment.json'].path !== join28(directory, 'deployment.json'))
    throw new Error('Original no-submission durable directory differs');
  const durable = Object.freeze({
    readerReference: source.readerReference,
    assertOriginal: source.assertOriginal,
    close: source.close,
  });
  issued8.set(durable, {
    owner: fingerprint(owner),
    deployment: fingerprint(deployment),
    receipt: fingerprint(receipt),
    directory,
  });
  return durable;
}
var issued8,
  hash7 = (bytes) => createHash20('sha256').update(bytes).digest('hex'),
  identityFields,
  familyNames;
var init_durable_gcp_create_source = __esm(() => {
  init_capture_cleanup_state();
  init_discovery();
  init_initial_qualification_cleanup_origin();
  init_terraform_context();
  init_deployment_store();
  init_evidence_json();
  init_installed_reader_input_retention();
  init_installed_runtime();
  init_original_input_monitor();
  init_unsubmitted_gcp_create();
  issued8 = new WeakMap();
  identityFields = [
    'name',
    'project',
    'self_link',
    'zone',
    'region',
    'namespace',
    'site_name',
    'id',
    'instance_id',
    'disk_id',
    'numeric_id',
    'subnetwork_id',
    'creation_timestamp',
    'creation_identity_sha256',
  ];
  familyNames = ['capture-cleanup-verification', 'applied-source-cleanup-verification'];
});

// plugins/terraform/src/closed-gcp-create-recovery.ts
import { lstat as lstat16 } from 'node:fs/promises';
import { join as join29 } from 'node:path';

async function recoverClosedGcpCreateReaders(input) {
  const store = input.store,
    owner = structuredClone(input.owner),
    receipt = structuredClone(input.receipt),
    deployment = structuredClone(input.deployment);
  const directory = join29(store.directory, owner.deploymentId);
  const durable = input.durable;
  if (durable) {
    assertDurableGcpCreateSource(durable, owner, deployment, receipt, directory);
    await durable.assertOriginal();
  }
  const reference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.stage !== undefined ||
    !Array.isArray(record.executionGroups)
  )
    throw new Error('Original closed GCP execution group scope required');
  const groups = record.executionGroups;
  const readers = record.readerInputs;
  const values = Object.values(readers);
  if (values.length !== 1) throw new Error('One original reader group-set source required');
  const readerRecord = decodeEvidenceObject((await owned(values[0].path, 16 * 1024 * 1024)).bytes);
  if (!Array.isArray(readerRecord.requiredSources) || !readerRecord.requiredSources.length)
    throw new Error('Original reader source coverage required');
  const required = readerRecord.requiredSources;
  const bindings = { reference: reference.binding, ...readers };
  for (const [index, group] of groups.entries()) {
    if (
      !group ||
      Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
      group.inputs.claim.path !== join29(group.directory, 'claim.json') ||
      group.inputs.lifetime.path !== join29(group.directory, 'lifetime.json')
    )
      throw new Error('Original executor group bindings differ');
    bindings[`executor-${index}-claim`] = group.inputs.claim;
    bindings[`executor-${index}-lifetime`] = group.inputs.lifetime;
  }
  const monitor = await monitorOriginalInputs(bindings);
  let retired = false,
    refusal;
  const close = () => {
    retired = true;
    monitor.close();
    durable?.close();
  };
  const assertIndependentClosure = async () => {
    if (retired) throw new Error('Original closed GCP reader recovery retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original reader recovery owner changed');
      await store.readImmutableBytes(reference);
      await durable?.assertOriginal();
      for (const group of groups) await assertExecutorProcessGroupAbsent(group.directory);
      const parent = join29(directory, '.terraform-executor-lock');
      let exists = true;
      try {
        await lstat16(parent);
      } catch (error) {
        if (error.code === 'ENOENT') exists = false;
        else throw error;
      }
      if (exists) await assertExecutorProcessGroupAbsent(parent);
      await assertOriginalReaderGroupInputs({ inputs: readers, owner, requiredSources: required });
      await monitor.assertOriginal();
      await store.verify();
      if (retired || fingerprint(store.owner) !== fingerprint(owner))
        throw new Error('Original reader closure changed during verification');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertIndependentClosure();
    if (durable) {
      if (fingerprint(durable.readerReference) !== fingerprint(reference))
        throw new Error('Original durable reader reference differs');
      await durable.assertOriginal();
    } else
      await readClosedGcpCreateReaderReference({
        store,
        owner,
        deployment,
        receipt,
        capture: { assertIndependentClosure, readReference: async () => reference },
      });
    const recovered = Object.freeze({
      executionAuthorized: false,
      executionDirectory: directory,
      assertIndependentClosure,
      readReference: async () => {
        await assertIndependentClosure();
        return reference;
      },
      close,
    });
    recoveredSources.add(recovered);
    return recovered;
  } catch (error) {
    close();
    throw error;
  }
}
var recoveredSources;
var init_closed_gcp_create_recovery = __esm(() => {
  init_discovery();
  init_process_lock();
  init_closed_gcp_create_readers();
  init_durable_gcp_create_source();
  init_evidence_json();
  init_installed_reader_input_retention();
  init_installed_runtime();
  init_original_input_monitor();
  init_original_reader_group_closure();
  recoveredSources = new WeakSet();
});
// plugins/terraform/src/installed-cleanup-executor.ts
var init_installed_cleanup_executor = __esm(() => {
  init_closed_gcp_create_recovery();
  init_signal_free_executor();
});

// plugins/terraform/src/installed-final-capture.ts
var init_installed_final_capture = __esm(() => {
  init_installed_capture_context();
  init_reader_final_reserve();
});

// plugins/terraform/src/installed-runtime-source-closure.ts
var init_installed_runtime_source_closure = __esm(() => {
  init_process_lock();
  init_closed_gcp_create_recovery();
  init_original_input_monitor();
});

// plugins/terraform/src/installed-terraform-executable.ts
var init_installed_terraform_executable = __esm(() => {
  init_installed_runtime();
});

// plugins/terraform/src/provider-package.ts
var init_provider_package = () => {};

// plugins/terraform/src/installed-runtime.ts
import { createHash as createHash21 } from 'node:crypto';
import { constants as constants7 } from 'node:fs';
import { lstat as lstat17, open as open7, realpath as realpath11 } from 'node:fs/promises';
import { dirname as dirname10, isAbsolute as isAbsolute12, join as join30, resolve as resolve10 } from 'node:path';

async function owned(path, maximum = 256 * 1024 * 1024) {
  if (!isAbsolute12(path) || resolve10(path) !== path || (await realpath11(path)) !== path)
    throw new Error('Canonical owned runtime input required');
  const before = await lstat17(path, { bigint: true });
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.uid !== BigInt(process.getuid?.() ?? -1) ||
    before.nlink !== 1n ||
    (before.mode & 0o022n) !== 0n ||
    before.size < 1n ||
    before.size > BigInt(maximum)
  )
    throw new Error('Owned original runtime input required');
  const handle = await open7(path, constants7.O_RDONLY | constants7.O_NOFOLLOW);
  try {
    const opened = await handle.stat({ bigint: true });
    const keys = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
    if (keys.some((key) => opened[key] !== before[key])) throw new Error('Original runtime input changed during open');
    const bytes = await handle.readFile();
    const after = await lstat17(path, { bigint: true });
    if (keys.some((key) => after[key] !== before[key])) throw new Error('Original runtime input changed during read');
    const parent = await lstat17(dirname10(path), { bigint: true });
    return {
      bytes,
      binding: Object.freeze({
        path,
        sha256: hash8(bytes),
        expectedIdentity: Object.freeze(Object.fromEntries(keys.map((key) => [key, before[key].toString()]))),
        expectedParentIdentity: Object.freeze({
          dev: parent.dev.toString(),
          ino: parent.ino.toString(),
          uid: parent.uid.toString(),
          mode: parent.mode.toString(),
        }),
      }),
    };
  } finally {
    await handle.close();
  }
}
var hash8 = (raw) => createHash21('sha256').update(raw).digest('hex'),
  _installer,
  _retainedInspectionMonitors;
var init_installed_runtime = __esm(() => {
  init_discovery();
  init_process_lock();
  init_state_directory();
  init_closed_gcp_create_recovery();
  init_gcp_capture_source_pins();
  init_google_adc_authentication();
  init_installed_apply_controller();
  init_installed_capture_context();
  init_installed_cleanup_executor();
  init_installed_final_capture();
  init_installed_gcp_invocation();
  init_installed_reader_input_retention();
  init_installed_runtime_pins();
  init_installed_runtime_source_closure();
  init_installed_terraform_executable();
  init_installed_version_profile();
  init_linux_clock();
  init_original_input_monitor();
  init_prepared_creation_scope();
  init_provider_package();
  init_runner();
  init_signal_free_executor();
  init_unsubmitted_gcp_create();
  _installer = join30(import.meta.dir, '../scripts/install_runtime.py');
  _retainedInspectionMonitors = new Map();
});

// plugins/gcloud/src/ce/initial-qualification-captured-cleanup.ts
import { createHash as createHash24 } from 'node:crypto';
import { dirname as dirname14, join as join34 } from 'node:path';

async function compose(input, signal, successful = false, closedCreate = false) {
  const intent = structuredClone(input.intent),
    review = structuredClone(input.review);
  const original = 'inspection' in input;
  const platform = input.platform,
    execute = input.execution?.execute,
    openSession = input.execution?.openSession?.bind(input.execution),
    api = input.api;
  const directory = original ? input.inspection.directory : input.executionDirectory;
  const assertClosure = original ? input.inspection.assertIndependentClosure.bind(input.inspection) : undefined;
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  if (
    intent.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    typeof execute !== 'function' ||
    typeof openSession !== 'function' ||
    (original
      ? typeof assertClosure !== 'function' || !Object.keys(input.readerInputs).length
      : typeof input.assertIndependentClosure !== 'function')
  )
    throw new Error('Original initial captured cleanup scope, readers and compiled executor required');
  await assertClosure?.();
  if (!platform.gcpObservations) throw new Error('Normal Platform cleanup observations required');
  const store = await platform.storage(owner);
  const checkStore = async () => {
    const current = await platform.storage(owner);
    if (
      directory !== join34(store.directory, intent.deploymentName) ||
      dirname14(directory) !== store.directory ||
      current.directory !== store.directory ||
      fingerprint(store.owner) !== fingerprint(owner) ||
      fingerprint(current.owner) !== fingerprint(owner)
    )
      throw new Error('Original initial cleanup Platform storage differs');
    await current.verify();
    await store.verify();
  };
  await checkStore();
  const observations = await platform.gcpObservations(owner, intent.platformContext, signal);
  if (!observations.teardown || !observations.terraformEnvironment)
    throw new Error('Normal Platform cleanup environment and observations unavailable');
  const readEnvironment = observations.terraformEnvironment.bind(observations);
  const teardown = observations.teardown.bind(observations);
  const environment = { ...(await readEnvironment()) };
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  if (
    !environment.XCSH_API_TOKEN ||
    (original && contextHash !== publicTerraformContextHash(intent, input.inspection.environment.XCSH_API_URL))
  )
    throw new Error('Original initial captured cleanup context differs');
  const paths = [
    join34(directory, 'deployment.json'),
    join34(directory, 'main.tf.json'),
    join34(directory, '.terraform.lock.hcl'),
    join34(store.directory, 'gcp-terraform-input-identity.json'),
    join34(store.directory, 'gcp-terraform-session-inputs.json'),
  ];
  const inputs = Object.fromEntries(
    await Promise.all(paths.map(async (path, n) => [String(n), (await owned(path)).binding])),
  );
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    refusal;
  let admission;
  let recovered;
  let origin;
  let applied;
  const close = () => {
    retired = true;
    origin?.close();
    recovered?.close();
    applied?.close();
    admission?.close();
    monitor.close();
  };
  const guard = async () => {
    if (retired) throw new Error('Original initial captured cleanup runtime is retired');
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await checkStore();
      await monitor.assertOriginal();
      await assertClosure?.();
      await admission?.recovery.assertIndependentClosure();
      await recovered?.recovery.assertIndependentClosure();
      await applied?.assertOriginal();
      const selected = await readEnvironment();
      if (publicTerraformContextHash(intent, selected.XCSH_API_URL) !== contextHash || !selected.XCSH_API_TOKEN)
        throw new Error('Original initial cleanup selected context changed');
      Object.assign(environment, selected);
      await monitor.assertOriginal();
      await checkStore();
      if (retired) throw new Error('Original initial captured cleanup retired during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await guard();
    const manifest = decodeEvidenceObject((await owned(paths[0])).bytes);
    const configuration = (await owned(paths[1])).bytes;
    const lock = (await owned(paths[2])).bytes;
    const hash = (bytes) => createHash24('sha256').update(bytes).digest('hex');
    if (
      manifest.stage !== undefined ||
      manifest.configurationSha256 !== hash(configuration) ||
      manifest.providerLockSha256 !== hash(lock)
    )
      throw new Error('Original initial cleanup deployment bytes differ');
    const observePlatform = async (...args) => {
      await guard();
      return withFinalCheck(() => teardown(...args), guard, 'Original initial Platform cleanup observation changed');
    };
    const runtimeFor = (session) => ({
      store,
      session,
      api,
      observePlatform,
      environment,
      readCleanupConfigurationSha256: async () => {
        await guard();
        const bytes = (await owned(paths[1])).bytes;
        await guard();
        return hash(bytes);
      },
    });
    let reference;
    let source;
    if (successful) {
      const session = await openSession();
      const guarded = Object.fromEntries(
        Object.entries(session).map(([name, operation]) => [
          name,
          typeof operation !== 'function'
            ? operation
            : async (...args) => {
                await guard();
                if (['plan', 'planAction', 'reviseConfiguration'].includes(name))
                  throw new Error('Successful initial cleanup cannot prepare create or lifecycle actions');
                if (name === 'apply' || name === 'reconcileApplyFromEvidence') {
                  if (args[0]?.operation !== 'destroy' || applied?.mode === 'completed-readonly')
                    throw new Error('Successful initial cleanup cannot replay creation or completed destruction');
                }
                return withFinalCheck(() => operation(...args), guard, 'Original successful initial session changed');
              },
        ]),
      );
      const runtime = runtimeFor(Object.freeze(guarded));
      const readers = original ? structuredClone(input.readerInputs) : undefined;
      const assertReaders = original
        ? async (current) => {
            if (fingerprint(current) !== fingerprint(readers))
              throw new Error('Original successful initial reader bindings differ');
            await assertClosure?.();
          }
        : input.assertIndependentClosure.bind(input);
      if (original) {
        if (!readers) throw new Error('Original successful initial reader bindings required');
        origin = await openInitialGcpCleanupOrigin(
          {
            runtime,
            intent,
            review,
            approvedPlanHash: input.approvedPlanHash,
            successful: !closedCreate,
            assertIndependentClosure: guard,
          },
          signal,
        );
        const persisted = await persistInitialGcpAppliedCleanupOrigin(
          {
            intent,
            executionDirectory: directory,
            environment,
            api,
            observePlatform,
            assertIndependentClosure: assertReaders,
            readerInputs: readers,
            origin,
            receipt: input.inspection.receipt,
            source: {
              kind: closedCreate ? 'initial-gcp-closed-authority' : 'initial-gcp-applied-authority',
              review,
              approvedPlanHash: input.approvedPlanHash,
            },
          },
          signal,
        );
        reference = persisted.reference;
        await store.write(
          closedCreate ? 'gcp-initial-closed-source-reference.json' : 'gcp-initial-applied-source-reference.json',
          reference,
        );
      } else reference = structuredClone(input.reference);
      const appliedSource = {
        intent,
        executionDirectory: directory,
        environment,
        api,
        observePlatform,
        reference,
        ...(!original && input.reviewReference ? { reviewReference: structuredClone(input.reviewReference) } : {}),
        assertIndependentClosure: assertReaders,
      };
      applied = await inspectInitialGcpAppliedCleanupResume(appliedSource, signal);
      if (!original) {
        const issued = await resumeInitialGcpAppliedCleanupOrigin(
          { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, source: appliedSource },
          signal,
        );
        origin = issued.origin;
        if (issued.mode !== applied.mode) throw new Error('Original successful initial cleanup mode changed');
      }
      if (!origin) throw new Error('Original successful initial cleanup authority missing');
      const proof = await readInitialGcpCleanupOrigin(origin, intent);
      if (
        fingerprint(proof.owned) !== fingerprint(applied.proof.owned) ||
        fingerprint(proof.review.savedPlan) !== fingerprint(applied.createReceipt)
      )
        throw new Error('Original successful initial ownership or receipt differs');
      runtime.initialCleanupPersistence = Object.freeze({
        reference,
        persistReview: async (record, planHash) => {
          await guard();
          const current = decodeEvidenceObject(await store.readImmutableBytes(record));
          if (
            current.kind !== 'initial-gcp-qualification-cleanup-review' ||
            current.planHash !== planHash ||
            fingerprint(current.original) !== fingerprint(proof.original)
          )
            throw new Error('Original successful initial immutable cleanup review differs');
          const retained = await persistGcpAppliedSourceCleanupReview({ ...appliedSource, review: current }, signal);
          await store.write(`gcp-initial-applied-review-${planHash.slice(7)}.json`, retained.reference);
          await guard();
          return retained.reference;
        },
      });
      await guard();
      return Object.freeze({ runtime, origin, reference, mode: applied.mode, close });
    }
    if (original) {
      const readerInputs = structuredClone(input.readerInputs);
      const assertReaders = async (current) => {
        if (fingerprint(current) !== fingerprint(readerInputs))
          throw new Error('Original initial reader bindings differ');
        await guard();
        await input.inspection.assertIndependentClosure();
        await guard();
      };
      admission = await openGcpCaptureCleanupAdmission(
        { intent, inspection: input.inspection, api, observePlatform },
        signal,
      );
      const persisted = await persistGcpCaptureCleanupOrigin(
        {
          intent,
          executionDirectory: directory,
          environment,
          api,
          observePlatform,
          assertIndependentClosure: assertReaders,
          inspection: input.inspection,
          readerInputs,
        },
        signal,
      );
      reference = persisted.reference;
      source = {
        intent,
        executionDirectory: directory,
        environment,
        api,
        observePlatform,
        reference,
        assertIndependentClosure: assertReaders,
      };
      await store.write('gcp-initial-captured-source-reference.json', reference);
    } else {
      reference = structuredClone(input.reference);
      source = {
        intent,
        executionDirectory: directory,
        environment,
        api,
        observePlatform,
        reference,
        ...(input.reviewReference ? { reviewReference: structuredClone(input.reviewReference) } : {}),
        assertIndependentClosure: input.assertIndependentClosure.bind(input),
      };
      recovered = await resumeGcpCaptureCleanupOrigin(source, signal);
    }
    await guard();
    const recovery = admission?.recovery ?? recovered?.recovery;
    if (!recovery) throw new Error('Original initial captured cleanup recovery missing');
    const owningSession = await openSession({ ...recovery, assertIndependentClosure: guard });
    const session = Object.freeze(
      Object.fromEntries(
        Object.entries(owningSession).map(([name, operation]) => [
          name,
          typeof operation !== 'function'
            ? operation
            : async (...args) => {
                await guard();
                if (['plan', 'planAction', 'reviseConfiguration'].includes(name))
                  throw new Error('Original captured cleanup cannot prepare create or lifecycle actions');
                if (name === 'apply' && args[0]?.operation !== 'destroy')
                  throw new Error('Original captured cleanup cannot replay create or lifecycle plans');
                return withFinalCheck(
                  () => operation(...args),
                  guard,
                  'Original installed captured cleanup session changed',
                );
              },
        ]),
      ),
    );
    const runtime = {
      store,
      session,
      api,
      observePlatform,
      environment,
      readCleanupConfigurationSha256: async () => {
        await guard();
        const bytes = (await owned(paths[1])).bytes;
        await guard();
        return hash(bytes);
      },
    };
    if (original) {
      origin = await openInitialGcpCleanupOrigin(
        { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, assertIndependentClosure: guard },
        signal,
      );
    } else {
      const issued = await resumeInitialGcpCleanupOrigin(
        { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, source },
        signal,
      );
      origin = issued.origin;
      if (issued.mode !== recovered?.mode) throw new Error('Original initial resumed cleanup mode changed');
    }
    const proof = await readInitialGcpCleanupOrigin(origin, intent);
    const owned2 = admission?.ownership ?? recovered?.ownership;
    const receipt = original ? input.inspection.receipt : recovered?.createReceipt;
    if (
      fingerprint(proof.owned) !== fingerprint(owned2) ||
      fingerprint(proof.review.savedPlan) !== fingerprint(receipt)
    )
      throw new Error('Original initial immutable authority and captured ownership differ');
    runtime.initialCleanupPersistence = Object.freeze({
      reference,
      persistReview: async (record, planHash) => {
        await guard();
        const current = decodeEvidenceObject(await store.readImmutableBytes(record));
        if (
          current.kind !== 'initial-gcp-qualification-cleanup-review' ||
          current.planHash !== planHash ||
          fingerprint(current.original) !== fingerprint(proof.original)
        )
          throw new Error('Original initial immutable cleanup review differs');
        const retained = await persistGcpCaptureCleanupReview({ ...source, review: current }, signal);
        await store.write(`gcp-initial-captured-review-${planHash.slice(7)}.json`, retained.reference);
        await guard();
        return retained.reference;
      },
    });
    await guard();
    return Object.freeze({ runtime, origin, reference, mode: recovered?.mode ?? 'original', close });
  } catch (error) {
    close();
    throw error;
  }
}
function openInitialGcpCapturedCleanupRuntime(input, signal) {
  return compose(input, signal);
}
function resumeInitialGcpCapturedCleanupRuntime(input, signal) {
  return compose(input, signal);
}
function openInitialGcpAppliedCleanupRuntime(input, signal) {
  return compose(input, signal, true);
}
function resumeInitialGcpAppliedCleanupRuntime(input, signal) {
  return compose(input, signal, true);
}
function openInitialGcpClosedCleanupRuntime(input, signal) {
  return compose(input, signal, true, true);
}
function resumeInitialGcpClosedCleanupRuntime(input, signal) {
  return compose(input, signal, true, true);
}
var init_initial_qualification_captured_cleanup = __esm(() => {
  init_evidence_json();
  init_installed_runtime();
  init_original_input_monitor();
  init_applied_source_cleanup_durable();
  init_capture_cleanup_admission();
  init_capture_cleanup_durable();
  init_discovery();
  init_initial_qualification_cleanup_origin();
  init_terraform_context();
});

// plugins/gcloud/src/ce/initial-qualification-applied-cleanup.ts
var init_initial_qualification_applied_cleanup = __esm(() => {
  init_initial_qualification_captured_cleanup();
});

// plugins/gcloud/src/gcloud/formatters.ts
function basename7(url) {
  const idx = url.lastIndexOf('/');
  return idx === -1 ? url : url.slice(idx + 1);
}
function normalizeConfig(raw) {
  const core = raw.core ?? {};
  const compute = raw.compute ?? {};
  return {
    project: String(core.project ?? ''),
    account: String(core.account ?? ''),
    region: String(compute.region ?? ''),
    zone: String(compute.zone ?? ''),
  };
}
function normalizeProject(raw) {
  return {
    projectId: String(raw.projectId ?? ''),
    name: String(raw.name ?? ''),
    projectNumber: String(raw.projectNumber ?? ''),
    lifecycleState: String(raw.lifecycleState ?? ''),
  };
}
function normalizeInstance(raw) {
  const interfaces = raw.networkInterfaces ?? [];
  const primary = interfaces[0] ?? {};
  const accessConfigs = primary.accessConfigs ?? [];
  const primaryAccess = accessConfigs[0] ?? {};
  return {
    name: String(raw.name ?? ''),
    zone: basename7(String(raw.zone ?? '')),
    machineType: basename7(String(raw.machineType ?? '')),
    status: String(raw.status ?? ''),
    internalIp: String(primary.networkIP ?? ''),
    externalIp: String(primaryAccess.natIP ?? ''),
  };
}
function normalizeBucket(raw) {
  return {
    name: String(raw.name ?? ''),
    location: String(raw.location ?? ''),
    storageClass: String(raw.storageClass ?? raw.storage_class ?? ''),
    created: String(raw.timeCreated ?? raw.creation_time ?? ''),
  };
}
function normalizeProjects(raw) {
  return raw.map((item) => normalizeProject(item));
}
function normalizeInstances(raw) {
  return raw.map((item) => normalizeInstance(item));
}
function normalizeBuckets(raw) {
  return raw.map((item) => normalizeBucket(item));
}
function formatConfigDetail(config) {
  return [
    `**Project:** ${config.project || '-'}`,
    `**Account:** ${config.account || '-'}`,
    `**Region:** ${config.region || '-'}`,
    `**Zone:** ${config.zone || '-'}`,
  ].join(`
`);
}
function formatProjectTable(projects) {
  if (projects.length === 0) return 'No projects found.';
  const header = '| Project ID | Name | Number | State |';
  const sep = '|------------|------|--------|-------|';
  const rows = projects.map(
    (p) => `| ${p.projectId} | ${p.name || '-'} | ${p.projectNumber || '-'} | ${p.lifecycleState || '-'} |`,
  );
  return [header, sep, ...rows].join(`
`);
}
function formatInstanceTable(instances) {
  if (instances.length === 0) return 'No instances found.';
  const header = '| Name | Zone | Machine Type | Status | Internal IP | External IP |';
  const sep = '|------|------|--------------|--------|-------------|-------------|';
  const rows = instances.map(
    (i) =>
      `| ${i.name} | ${i.zone} | ${i.machineType} | ${i.status} | ${i.internalIp || '-'} | ${i.externalIp || '-'} |`,
  );
  return [header, sep, ...rows].join(`
`);
}
function formatBucketTable(buckets) {
  if (buckets.length === 0) return 'No buckets found.';
  const header = '| Name | Location | Storage Class | Created |';
  const sep = '|------|----------|---------------|---------|';
  const rows = buckets.map(
    (b) => `| ${b.name} | ${b.location || '-'} | ${b.storageClass || '-'} | ${b.created || '-'} |`,
  );
  return [header, sep, ...rows].join(`
`);
}

// plugins/gcloud/src/prompts/gcloud-config-list.md
var gcloud_config_list_default =
  '# Show Google Cloud CLI Configuration\n\nShow the active Google Cloud CLI configuration via `gcloud config list`.\n\nReturns the resolved project, account, region, and zone for the current `gcloud` configuration. Use this to confirm which project and identity subsequent commands will target.\n\nTakes no parameters. For richer configuration queries (all properties, named configurations), run `gcloud_exec` with `config list --all` and your own `--filter`/`--format` expressions.\n';
var init_gcloud_config_list = () => {};

// plugins/gcloud/src/tools/gcloud-config-list.ts
function createGcloudConfigListTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({});
  return {
    name: 'gcloud_config_list',
    label: 'Google Cloud Config',
    description: gcloud_config_list_default,
    parameters,
    async execute(_toolCallId, _params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_config_list' };
      const api = makeApi(ctx.cwd);
      const args = ['config', 'list'];
      try {
        const raw = await execGcloudJson(api, args, signal);
        const config = normalizeConfig(raw);
        return textResult(formatConfigDetail(config), { ...base, config });
      } catch (err) {
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
var init_gcloud_config_list2 = __esm(() => {
  init_exec();
  init_gcloud_config_list();
  init_shared();
});

// plugins/gcloud/src/prompts/gcloud-projects-list.md
var gcloud_projects_list_default =
  '# List Google Cloud Projects\n\nList the Google Cloud projects accessible to the active account via `gcloud projects list`.\n\nReturns a table of project ID, name, number, and lifecycle state.\n\n## Parameters\n\n| Parameter | Description                                                           |\n| --------- | --------------------------------------------------------------------- |\n| `filter`  | Optional gcloud `--filter` expression, e.g. `"lifecycleState=ACTIVE"` |\n| `limit`   | Optional positive integer capping the number of results               |\n\nFor richer queries (custom projections, sorting, sub-field selection), run `gcloud_exec` with `projects list` and your own `--filter`/`--format` flags.\n';
var init_gcloud_projects_list = () => {};

// plugins/gcloud/src/tools/gcloud-projects-list.ts
function createGcloudProjectsListTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({
    filter: Type.Optional(Type.String({ description: 'gcloud --filter expression, e.g. "lifecycleState=ACTIVE"' })),
    limit: Type.Optional(Type.Number({ description: 'Maximum number of projects to return (positive integer)' })),
  });
  return {
    name: 'gcloud_projects_list',
    label: 'Google Cloud Projects',
    description: gcloud_projects_list_default,
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_projects_list' };
      if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
        return errorResult(`Error: limit must be a positive integer, got "${params.limit}".`, base);
      }
      const api = makeApi(ctx.cwd);
      const args = listArgs('projects', params);
      try {
        const raw = await execGcloudJson(api, args, signal);
        const projects = normalizeProjects(raw);
        return textResult(formatProjectTable(projects), { ...base, projects });
      } catch (err) {
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
var init_gcloud_projects_list2 = __esm(() => {
  init_exec();
  init_gcloud_projects_list();
  init_shared();
});

// plugins/gcloud/src/prompts/gcloud-compute-instances-list.md
var gcloud_compute_instances_list_default =
  '# List Compute Engine Instances\n\nList Compute Engine virtual machine instances via `gcloud compute instances list`.\n\nReturns a table of instance name, zone, machine type, status, and internal/external IP.\n\n## Parameters\n\n| Parameter | Description                                                                            |\n| --------- | -------------------------------------------------------------------------------------- |\n| `zone`    | Optional zone to restrict results (mapped to gcloud `--zones`), e.g. `"us-central1-a"` |\n| `filter`  | Optional gcloud `--filter` expression, e.g. `"status=RUNNING"`                         |\n| `limit`   | Optional positive integer capping the number of results                                |\n\nFor richer queries (custom projections, sorting, sub-field selection), run `gcloud_exec` with `compute instances list` and your own `--filter`/`--format` flags.\n';
var init_gcloud_compute_instances_list = () => {};

// plugins/gcloud/src/tools/gcloud-compute-instances-list.ts
function createGcloudComputeInstancesListTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({
    zone: Type.Optional(Type.String({ description: 'Restrict results to a zone, e.g. "us-central1-a"' })),
    filter: Type.Optional(Type.String({ description: 'gcloud --filter expression, e.g. "status=RUNNING"' })),
    limit: Type.Optional(Type.Number({ description: 'Maximum number of instances to return (positive integer)' })),
  });
  return {
    name: 'gcloud_compute_instances_list',
    label: 'Google Cloud Compute Instances',
    description: gcloud_compute_instances_list_default,
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_compute_instances_list' };
      if (params.zone !== undefined && !ZONE_PATTERN.test(params.zone)) {
        return errorResult(`Error: invalid zone "${params.zone}". Expected a gcloud zone like "us-central1-a".`, base);
      }
      if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
        return errorResult(`Error: limit must be a positive integer, got "${params.limit}".`, base);
      }
      const api = makeApi(ctx.cwd);
      const args = listArgs('instances', params);
      try {
        const raw = await execGcloudJson(api, args, signal);
        const instances = normalizeInstances(raw);
        return textResult(formatInstanceTable(instances), { ...base, instances });
      } catch (err) {
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
var init_gcloud_compute_instances_list2 = __esm(() => {
  init_exec();
  init_types();
  init_gcloud_compute_instances_list();
  init_shared();
});

// plugins/gcloud/src/prompts/gcloud-storage-buckets-list.md
var gcloud_storage_buckets_list_default =
  '# List Cloud Storage Buckets\n\nList Cloud Storage buckets via `gcloud storage buckets list`.\n\nReturns a table of bucket name, location, storage class, and creation time.\n\n## Parameters\n\n| Parameter | Description                                                 |\n| --------- | ----------------------------------------------------------- |\n| `filter`  | Optional gcloud `--filter` expression, e.g. `"location=US"` |\n| `limit`   | Optional positive integer capping the number of results     |\n\nFor richer queries (custom projections, sorting, sub-field selection), run `gcloud_exec` with `storage buckets list` and your own `--filter`/`--format` flags.\n';
var init_gcloud_storage_buckets_list = () => {};

// plugins/gcloud/src/tools/gcloud-storage-buckets-list.ts
function createGcloudStorageBucketsListTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({
    filter: Type.Optional(Type.String({ description: 'gcloud --filter expression, e.g. "location=US"' })),
    limit: Type.Optional(Type.Number({ description: 'Maximum number of buckets to return (positive integer)' })),
  });
  return {
    name: 'gcloud_storage_buckets_list',
    label: 'Google Cloud Storage Buckets',
    description: gcloud_storage_buckets_list_default,
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_storage_buckets_list' };
      if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
        return errorResult(`Error: limit must be a positive integer, got "${params.limit}".`, base);
      }
      const api = makeApi(ctx.cwd);
      const args = listArgs('buckets', params);
      try {
        const raw = await execGcloudJson(api, args, signal);
        const buckets = normalizeBuckets(raw);
        return textResult(formatBucketTable(buckets), { ...base, buckets });
      } catch (err) {
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
var init_gcloud_storage_buckets_list2 = __esm(() => {
  init_exec();
  init_gcloud_storage_buckets_list();
  init_shared();
});

// plugins/gcloud/src/prompts/gcloud-exec.md
var gcloud_exec_default = `# Execute Google Cloud CLI Commands

Execute any \`gcloud\` CLI command directly.

This is the general-purpose tool for running Google Cloud CLI commands that are not covered by the typed tools. Use typed tools when available \u2014 they validate inputs and return structured data.

## Usage

Pass the group, verb, and flags as an array of arguments. Do NOT include \`gcloud\` itself \u2014 it is prepended automatically.

**Example:** To run \`gcloud compute instances list --filter="status=RUNNING"\`:

\`\`\`json
{ "args": ["compute", "instances", "list", "--filter=status=RUNNING"] }
\`\`\`

When the command starts with \`alpha\` or \`beta\`, the plugin checks local SDK
component state and automatically installs that missing command group with
\`gcloud components install <group> --quiet\`. Installation is coordinated across
callers and verified before the requested command runs. Child CLI prompts are
disabled. If the installation's component manager is unavailable or installation
cannot be verified, the command fails with package-manager recovery guidance.
Cloud write and credential guards still apply before group preparation.

## Safety

- Arguments are passed as an array directly to the \`gcloud\` binary \u2014 **no shell** is involved, so shell metacharacters are inert and never filtered. Any valid \`gcloud\` invocation runs, including full \`--filter\` and \`--format\` expressions. Only NUL/control bytes are rejected.
- **Read-only by default.** Only recognized read verbs run:
  - Exact reads: \`list\`, \`describe\`, \`get-iam-policy\`, \`get-value\`, \`get-server-config\`, \`get-ancestors\`, \`list-grantable-roles\`, \`print-settings\`, \`version\`, \`info\`.
  - Read prefixes: any verb starting with \`list-\` or \`describe-\`.
  - Top-level: \`version\`, \`info\`, \`help\`, \`topic\`, \`cheat-sheet\`.
- **Mutating verbs are blocked** (\`create\`, \`delete\`, \`update\`, \`patch\`, \`set\`, \`deploy\`, \`enable\`, \`disable\`, \`set-iam-policy\`, \`add-iam-policy-binding\`, \u2026). Run write/destructive operations through an explicitly confirmed path \u2014 delegate to the \`gcloud:cli-operator\` agent, not \`gcloud_exec\`.
- **Execution and credential vectors are blocked** even though some look read-shaped: \`ssh\`, \`scp\`, \`connect\`, \`call\`, \`execute\`, \`interactive\`, \`login\`, \`revoke\`, \`get-credentials\`, \`print-access-token\`, \`print-identity-token\`, \`reset-windows-password\`, \`simulate-maintenance-event\`, \`enable-service\`, \`configure-docker\`.
  These open sessions, run code, or mint/print credentials \u2014 route them through the \`gcloud:cli-operator\` agent.
- Unrecognized verbs are blocked (fail-safe): provide an explicit read-only verb.
- Output is capped to prevent context overflow.

## Querying: \`--filter\` vs \`--format\`

gcloud splits querying into two distinct, complementary flags. This is **not** Azure \`--query\` (JMESPath): filtering and projection are separate.

### \`--filter\` \u2014 server-side selection (which resources)

Restricts *which* resources are returned, evaluated before results are sent back.

- Equality: \`--filter="status=RUNNING"\` (\`key=value\`)
- Boolean logic: \`--filter="status=RUNNING AND zone:us-central1"\` (\`AND\` / \`OR\`)
- Substring match: \`--filter="name:prod"\` (\`:\` \u2014 has-substring)
- Regex match: \`--filter="name~^web-.*"\` (\`~\`)

### \`--format\` \u2014 client-side projection (how to show it)

Shapes *how* the selected resources are rendered locally.

- \`--format=json\` (default when you pass no \`--format\`)
- \`--format=value(name)\` \u2014 bare field value(s), no keys
- \`--format="table(name,status,zone)"\` \u2014 tabular columns
- \`--format=csv(name,status)\` \u2014 comma-separated
- \`--format=yaml\` \u2014 YAML document
- \`--format=flattened\` \u2014 flat \`key: value\` lines

## Tips

- \`--format=json\` is added automatically unless you pass your own \`--format\` (e.g. \`--format="table(name)"\`, \`--format=yaml\`), which is respected.
- \`--limit=N\` caps the number of results; \`--sort-by=field\` orders them.
- \`--project=PROJECT_ID\` targets a specific Google Cloud project.
- Combine freely: \`["compute", "instances", "list", "--filter=status=RUNNING", "--sort-by=name", "--format=value(name)"]\`.
`;
var init_gcloud_exec = () => {};

// plugins/gcloud/src/tools/gcloud-exec.ts
function createGcloudExecTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({
    args: Type.Array(Type.String({ description: 'Individual argument (do NOT include "gcloud" itself)' }), {
      description: 'gcloud group, verb, and flags as an array, e.g. ["compute", "instances", "list", "--format=json"]',
    }),
  });
  return {
    name: 'gcloud_exec',
    label: 'Google Cloud CLI Execute',
    description: gcloud_exec_default,
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_exec' };
      const args = params.args ?? [];
      if (args.length === 0) {
        return errorResult('Error: args array must not be empty. Provide a gcloud group and verb.', base);
      }
      for (const arg of args) {
        if (hasControlChars(arg)) {
          return errorResult(
            `Error: argument contains a control character and cannot be passed to gcloud: "${arg}"`,
            base,
          );
        }
      }
      const c = checkGcloud(args);
      if (c.blocked) {
        return errorResult(`Error: ${c.reason}`, base);
      }
      try {
        const api = makeApi(ctx.cwd);
        const result = await api.exec('gcloud', buildGcloudArgs(args), { signal });
        if (result.exitCode !== 0) {
          const failure = detectGcloudError(result.stderr || result.stdout, result.exitCode);
          return errorResult(`gcloud command failed (exit ${result.exitCode}): ${failure.message}`, {
            ...base,
            errorType: detectErrorType(failure),
          });
        }
        let output = result.stdout;
        const fullOutput = output;
        if (output.length > MAX_OUTPUT_LENGTH) {
          output = `${output.slice(0, MAX_OUTPUT_LENGTH)}

[Output truncated at ${MAX_OUTPUT_LENGTH} characters]`;
        }
        return textResult(output, { ...base, fullOutput, modelPreviewTruncated: output !== fullOutput });
      } catch (err) {
        return errorResult(`Error: ${err instanceof Error ? err.message : String(err)}`, {
          ...base,
          errorType: detectErrorType(err),
        });
      }
    },
  };
}
var MAX_OUTPUT_LENGTH = 50000;
var init_gcloud_exec2 = __esm(() => {
  init_exec();
  init_gcloud_exec();
  init_gcloud_exec_guard();
  init_shared();
});

// plugins/gcloud/src/prompts/gcloud-help.md
var gcloud_help_default = `# View Google Cloud CLI Help

Fetch help documentation for any \`gcloud\` CLI group or command.

Use this tool to discover available groups, commands, and flags for Google Cloud CLI operations that are not covered by the embedded typed tools.

## Usage

Pass the command path (without the \`gcloud\` prefix) to get help. The tool appends \`--help\` for you.

Paths beginning with \`alpha\` or \`beta\` automatically prepare the matching missing
SDK command group before loading help. Installation uses noninteractive CLI
arguments and verifies local component state. An unavailable component manager
returns explicit package-manager recovery guidance.

**Example:** To see help for the \`compute instances\` group:

\`\`\`json
{ "command_path": "compute instances" }
\`\`\`

**Example:** To see help for a top-level group:

\`\`\`json
{ "command_path": "projects" }
\`\`\`

**Example:** To see top-level \`gcloud\` help:

\`\`\`json
{ "command_path": "" }
\`\`\`

## When to Use

- Before using \`gcloud_exec\` with an unfamiliar group or command
- To discover available commands within a group
- To find the correct flags for a specific command (e.g. \`--filter\`, \`--format\`)
- To check required versus optional arguments

## Output

Returns the raw \`gcloud <command> --help\` output as plain text, including available commands, flags, and usage examples. Once you know the command, run the read through \`gcloud_exec\`.
`;
var init_gcloud_help = () => {};

// plugins/gcloud/src/tools/gcloud-help.ts
function createGcloudHelpTool(pi, makeApi = makeExecApi) {
  const { Type } = pi.typebox;
  const parameters = Type.Object({
    command_path: Type.Optional(
      Type.String({
        description:
          'Command path without "gcloud" prefix, e.g. "compute instances" or "projects". Empty for top-level help.',
      }),
    ),
  });
  return {
    name: 'gcloud_help',
    label: 'Google Cloud CLI Help',
    description: gcloud_help_default,
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const base = { tool: 'gcloud_help' };
      const commandPath = params.command_path?.trim() ?? '';
      if (commandPath.length > 0 && !HELP_PATH_PATTERN.test(commandPath)) {
        return errorResult(
          `Error: invalid command path "${commandPath}". Only lowercase letters, digits, hyphens, and spaces are allowed.`,
          base,
        );
      }
      const parts = commandPath.length > 0 ? commandPath.split(' ').filter(Boolean) : [];
      if (parts.some((p) => p.startsWith('-'))) {
        return errorResult(
          `Error: invalid command path "${commandPath}". Command path parts must not start with "-".`,
          base,
        );
      }
      const args = helpArgs(params.command_path);
      const api = makeApi(ctx.cwd);
      try {
        const result = await api.exec('gcloud', args, { signal });
        if (result.exitCode !== 0) {
          const msg = result.stderr || result.stdout || `gcloud ${commandPath} --help failed (exit ${result.exitCode})`;
          return errorResult(`Error: ${msg}`, { ...base, errorType: 'exec_error' });
        }
        const output = result.stdout || result.stderr;
        if (!output.trim()) {
          return errorResult(`No help output for "gcloud ${commandPath}".`, { ...base, errorType: 'exec_error' });
        }
        return textResult(output, base);
      } catch (err) {
        return errorResult(`Error: ${err instanceof Error ? err.message : String(err)}`, {
          ...base,
          errorType: detectErrorType(err),
        });
      }
    },
  };
}
var init_gcloud_help2 = __esm(() => {
  init_types();
  init_gcloud_help();
  init_shared();
});

// plugins/platform/src/ce/deployment-store-root.ts
var init_deployment_store_root = __esm(() => {
  init_deployment_store();
  init_state_directory();
});

// plugins/platform/src/ce/gcp-http-capture.ts
import { createHash as createHash25 } from 'node:crypto';

async function assertOriginalGcpPlatformHttpBody(value) {
  const issued = bodies.get(value);
  if (!issued || hash9(value.bytes) !== issued.sha256) throw new Error('Original GCP Platform HTTP body required');
  await issued.assertOriginal();
}
var hash9 = (bytes) => createHash25('sha256').update(bytes).digest('hex'),
  bodies;
var init_gcp_http_capture = __esm(() => {
  bodies = new WeakMap();
});

// plugins/platform/src/ce/gcp-bootstrap-evidence.ts
import { createHash as createHash26 } from 'node:crypto';

function object6(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Original bootstrap ownership object required');
  return value;
}
function required(value, key) {
  if (!Object.hasOwn(value, key)) throw new Error('Original bootstrap ownership field required');
  return value[key];
}
async function original(body, path, owner) {
  await assertOriginalGcpPlatformHttpBody(body);
  const record = body.evidence,
    now = Date.now();
  if (
    record.path !== path ||
    record.method !== 'GET' ||
    record.status !== 200 ||
    !record.responseComplete ||
    !record.accepted ||
    record.truncated ||
    ['provider', 'engine', 'account', 'region', 'deploymentId'].some((key) => record.owner[key] !== owner[key])
  )
    throw new Error('Original bootstrap ownership response required');
  const started = Date.parse(record.startedAt),
    finished = Date.parse(record.finishedAt);
  if (
    !Number.isFinite(started) ||
    !Number.isFinite(finished) ||
    finished < started ||
    finished > now ||
    now - started >= 300000
  )
    throw new Error('Original bootstrap ownership evidence is stale');
  return decodeEvidenceObject(body.bytes);
}
function metadata2(value, expectedName, expectedUid, binding, node) {
  const meta = object6(required(value, 'metadata')),
    labels = object6(required(meta, 'labels')),
    system = object6(required(value, 'system_metadata'));
  if (
    required(meta, 'name') !== expectedName ||
    required(meta, 'namespace') !== 'system' ||
    required(system, 'uid') !== expectedUid ||
    required(labels, 'xcsh-deployment') !== binding.deploymentName ||
    required(labels, 'xcsh-engine') !== binding.owner.engine ||
    (node !== undefined && required(labels, 'xcsh-node') !== node)
  )
    throw new Error('Original bootstrap ownership differs');
}
function jwt(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))
    throw new Error('Original site-bound JWT required');
  const segment = value.split('.')[1],
    raw = Buffer.from(segment, 'base64url');
  if (raw.toString('base64url') !== segment) throw new Error('Original JWT encoding required');
  let claims;
  try {
    claims = decodeEvidenceObject(raw);
  } catch {
    throw new Error('Original JWT claims required');
  }
  const exp = claims.exp;
  if (
    !Object.hasOwn(claims, 'exp') ||
    typeof exp !== 'number' ||
    !Number.isSafeInteger(exp) ||
    !Number.isFinite(new Date(exp * 1000).getTime()) ||
    exp * 1000 <= Date.now() + 60000
  )
    throw new Error('Original JWT expiry is missing or too near');
  return { jwt: value, expiresAt: new Date(exp * 1000).toISOString() };
}
async function inspectOriginalGcpBootstrap(site, token, input) {
  const binding = structuredClone(input);
  if (
    binding?.owner?.provider !== 'gcp' ||
    !['native', 'terraform'].includes(binding.owner.engine) ||
    [binding.deploymentName, binding.siteName, binding.nodeName, binding.tokenName].some(
      (value) => typeof value !== 'string' || !name2.test(value),
    ) ||
    [binding.siteUid, binding.tokenUid].some(
      (value) => typeof value !== 'string' || !value || value.length > 128 || containsControlCharacters(value),
    )
  )
    throw new Error('Original bootstrap ownership binding required');
  const siteValue = await original(
    site,
    `/api/config/namespaces/system/securemesh_site_v2s/${binding.siteName}`,
    binding.owner,
  );
  const tokenValue = await original(
    token,
    `/api/register/namespaces/system/tokens/${binding.tokenName}`,
    binding.owner,
  );
  if (
    site.evidence.captureId !== token.evidence.captureId ||
    site.evidence.origin !== token.evidence.origin ||
    site.evidence.credentialSha256 !== token.evidence.credentialSha256
  )
    throw new Error('Original bootstrap recorder context differs');
  metadata2(siteValue, binding.siteName, binding.siteUid, binding);
  metadata2(tokenValue, binding.tokenName, binding.tokenUid, binding, binding.nodeName);
  const spec = object6(required(tokenValue, 'spec'));
  if (required(spec, 'site_name') !== binding.siteName || ![1, 'JWT'].includes(required(spec, 'type')))
    throw new Error('Original bootstrap token ownership differs');
  const material = jwt(required(spec, 'content'));
  await assertOriginalGcpPlatformHttpBody(site);
  await assertOriginalGcpPlatformHttpBody(token);
  const value = Object.freeze({
    schemaVersion: 1,
    kind: 'original-gcp-platform-bootstrap-candidate',
    owner: Object.freeze(binding.owner),
    deploymentName: binding.deploymentName,
    siteName: binding.siteName,
    siteUid: binding.siteUid,
    nodeName: binding.nodeName,
    tokenName: binding.tokenName,
    tokenUid: binding.tokenUid,
    siteBodySha256: site.evidence.bodySha256,
    tokenBodySha256: token.evidence.bodySha256,
    jwtSha256: hash10(material.jwt),
    expiresAt: material.expiresAt,
    metadataCorroborated: true,
    bootstrapOwnershipQualified: false,
  });
  issued9.set(value, { site, token, jwt: material.jwt });
  return value;
}
async function readOriginalGcpBootstrapJwt(value) {
  const source = issued9.get(value);
  if (!source) throw new Error('Original bootstrap candidate required');
  await assertOriginalGcpPlatformHttpBody(source.site);
  await assertOriginalGcpPlatformHttpBody(source.token);
  return source.jwt;
}
var hash10 = (value) => createHash26('sha256').update(value).digest('hex'),
  name2,
  issued9,
  _originalGcpBootstrapSource;
var init_gcp_bootstrap_evidence = __esm(() => {
  init_gcp_http_capture();
  init_security();
  name2 = /^[a-z][a-z0-9-]{0,62}$/;
  issued9 = new WeakMap();
  _originalGcpBootstrapSource = Object.freeze({
    assertBody: assertOriginalGcpPlatformHttpBody,
    inspect: inspectOriginalGcpBootstrap,
    readJwt: readOriginalGcpBootstrapJwt,
  });
});

// plugins/platform/src/ce/bgp-evidence.ts
var init_bgp_evidence = () => {};

// plugins/platform/src/ce/bgp-route-evidence.ts
var init_bgp_route_evidence = () => {};

// plugins/platform/src/ce/bootstrap.ts
var init_bootstrap = () => {};

// plugins/platform/src/ce/ingress-lifecycle.ts
var init_ingress_lifecycle = __esm(() => {
  init_process_lock();
  init_runtime();
});
// plugins/platform/src/ce/interface-evidence.ts
var init_interface_evidence = () => {};

// plugins/platform/src/ce/origin-teardown.ts
var init_origin_teardown = __esm(() => {
  init_runtime();
});

// plugins/platform/src/ce/platform-drain.ts
var init_platform_drain = __esm(() => {
  init_runtime();
});
// plugins/platform/src/ce/teardown-inventory.ts
var init_teardown_inventory = __esm(() => {
  init_runtime();
});

// plugins/platform/src/ce/upgrade-evidence.ts
var init_upgrade_evidence = () => {};

// plugins/platform/src/ce/runtime.ts
var init_runtime = __esm(() => {
  init_bgp_evidence();
  init_bgp_route_evidence();
  init_bootstrap();
  init_ingress_lifecycle();
  init_interface_evidence();
  init_origin_teardown();
  init_platform_drain();
  init_teardown_inventory();
  init_upgrade_evidence();
});

// plugins/platform/src/ce/gcp-http.ts
var init_gcp_http = __esm(() => {
  init_runtime();
});

// plugins/platform/src/ce/gcp-bootstrap-observation.ts
var init_gcp_bootstrap_observation = __esm(() => {
  init_gcp_http();
  init_gcp_http_capture();
  init_security();
});

// plugins/platform/src/ce/gcp-lifecycle.ts
var init_gcp_lifecycle = __esm(() => {
  init_discovery();
  init_site_access();
  init_validation();
});

// plugins/gcloud/src/ce/interface-identity.ts
function object7(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed GCP interface identity evidence');
  return value;
}
function correlateGcpPhysicalInterfaces(expected, cloudValue, registrationValue, configurationValue) {
  const cloud = object7(cloudValue),
    registration = object7(registrationValue),
    configuration = object7(configurationValue);
  if (
    !/^\d+$/.test(expected.instanceId) ||
    cloud.id !== expected.instanceId ||
    cloud.name !== expected.nodeName ||
    cloud.zone !== `https://www.googleapis.com/compute/v1/projects/${expected.project}/zones/${expected.zone}`
  )
    throw new Error('Owned GCP VM identity mismatch');
  const metadata = object7(configuration.metadata);
  if (metadata.name !== expected.siteName || metadata.namespace !== 'system')
    throw new Error('Exact GCP site configuration identity required');
  const spec = object7(registration.get_spec),
    infra = object7(spec.infra),
    passport = object7(spec.passport);
  const status = object7(object7(registration.object).status);
  if (
    infra.provider !== 'GOOGLE' ||
    String(infra.instance_id) !== expected.instanceId ||
    infra.hostname !== expected.nodeName ||
    infra.availability_zone !== expected.zone ||
    passport.cluster_name !== expected.siteName ||
    status.current_state !== 'ONLINE'
  )
    throw new Error('Registration is not ONLINE for the exact owned GCP node');
  const nodes = object7(object7(object7(configuration.spec).gcp).not_managed).node_list;
  if (!Array.isArray(nodes)) throw new Error('Missing configured GCP node inventory');
  const matches = nodes.map(object7).filter((node) => node.hostname === expected.nodeName);
  if (matches.length !== 1) throw new Error('Exact configured GCP node must be unique');
  const configured = matches[0].interface_list;
  const hardware = object7(infra.hw_info).network;
  const cloudNics = cloud.networkInterfaces;
  if (
    !Array.isArray(configured) ||
    !Array.isArray(hardware) ||
    !Array.isArray(cloudNics) ||
    configured.length !== expected.nics.length ||
    cloudNics.length !== expected.nics.length
  )
    throw new Error('GCP interface topology evidence is incomplete');
  const used = new Set();
  const macs = new Set();
  return configured
    .map((value) => {
      const nic = object7(value),
        ethernet = object7(nic.ethernet_interface),
        option = object7(nic.network_option);
      if (
        typeof ethernet.device !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(ethernet.device) ||
        typeof ethernet.mac !== 'string' ||
        !/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/.test(ethernet.mac)
      )
        throw new Error('Configured device and MAC are required');
      const mac = ethernet.mac;
      if (macs.has(mac)) throw new Error('Duplicate configured MAC');
      macs.add(mac);
      const hw = hardware
        .map(object7)
        .filter(
          (item) =>
            item.name === ethernet.device &&
            typeof item.mac_address === 'string' &&
            item.mac_address.toLowerCase() === mac,
        );
      if (hw.length !== 1 || !Array.isArray(hw[0].ip_address)) throw new Error('Device/MAC hardware join is ambiguous');
      const addresses = hw[0].ip_address.map((address) => (typeof address === 'string' ? address.split('/')[0] : ''));
      const indices = cloudNics
        .map(object7)
        .flatMap((cloudNic, index) => (addresses.includes(String(cloudNic.networkIP)) ? [index] : []));
      if (indices.length !== 1 || used.has(indices[0])) throw new Error('Cloud address/NIC join is ambiguous');
      const index = indices[0],
        cloudNic = object7(cloudNics[index]);
      const wanted = expected.nics.find((item) => item.index === index);
      if (
        !wanted ||
        cloudNic.name !== `nic${index}` ||
        cloudNic.network !== wanted.network ||
        cloudNic.subnetwork !== wanted.subnet
      )
        throw new Error('Cloud NIC network/subnet/order differs');
      const roleField = wanted.role === 'slo' ? 'site_local_network' : 'site_local_inside_network';
      if (
        Object.keys(option).length !== 1 ||
        !Object.hasOwn(option, roleField) ||
        nic.is_primary !== (index === 0) ||
        (wanted.role === 'slo') !== (index === 0)
      )
        throw new Error('Configured role/primary interface differs');
      used.add(index);
      return {
        cloudNicIndex: index,
        role: wanted.role,
        vrf: wanted.vrf,
        device: ethernet.device,
        mac,
        source: 'owned-cloud-vm-and-site-registration',
      };
    })
    .sort((a, b) => a.cloudNicIndex - b.cloudNicIndex);
}

// plugins/platform/src/ce/gcp-operational-binding.ts
var init_gcp_operational_binding = __esm(() => {
  init_discovery();
});

// plugins/platform/src/ce/gcp-runtime-diagnostics.ts
var init_gcp_runtime_diagnostics = __esm(() => {
  init_discovery();
});

// plugins/platform/src/ce/gcp-operational-command.ts
var init_gcp_operational_command = __esm(() => {
  init_discovery();
  init_gcp_runtime_diagnostics();
});

// plugins/platform/src/ce/gcp-operational-placement.ts
var init_gcp_operational_placement = __esm(() => {
  init_operational_health();
});

// plugins/platform/src/ce/gcp-operational-diagnosis.ts
var init_gcp_operational_diagnosis = () => {};

// plugins/platform/src/ce/gcp-operational-observation.ts
var init_gcp_operational_observation = __esm(() => {
  init_discovery();
  init_operational_health();
});

// plugins/platform/src/ce/gcp-operational-runtime.ts
var init_gcp_operational_runtime = __esm(() => {
  init_operational_health();
  init_gcp_runtime_diagnostics();
});

// plugins/platform/src/ce/gcp-operational-site-status.ts
var init_gcp_operational_site_status = __esm(() => {
  init_discovery();
});

// plugins/platform/src/ce/gcp-operational-source.ts
var init_gcp_operational_source = __esm(() => {
  init_discovery();
  init_gcp_operational_command();
  init_gcp_operational_diagnosis();
  init_gcp_operational_observation();
  init_gcp_operational_runtime();
  init_gcp_operational_site_status();
});

// plugins/platform/src/ce/gcp-owned-operational.ts
var init_gcp_owned_operational = __esm(() => {
  init_discovery();
  init_operational_health();
  init_ownership();
  init_terraform_public_ownership();
  init_gcp_operational_binding();
  init_gcp_operational_command();
  init_gcp_operational_placement();
  init_gcp_operational_source();
  init_gcp_runtime_diagnostics();
  init_process_lock();
});

// plugins/platform/src/ce/gcp-observation.ts
var init_gcp_observation = __esm(() => {
  init_discovery();
  init_operational_health();
  init_ownership();
  init_gcp_http();
  init_gcp_owned_operational();
  init_runtime();
});

// plugins/platform/src/ce/verified-api-release.ts
var repository2, tag, commit, digest3, _assetUrl, _CE_API_RELEASE;
var init_verified_api_release = __esm(() => {
  init_release_publication();
  repository2 = SMSV2_RELEASE.repository;
  tag = SMSV2_RELEASE.tag;
  commit = SMSV2_RELEASE.commit;
  digest3 = SMSV2_RELEASE.assets['openapi.json'];
  _assetUrl = `https://github.com/${repository2}/releases/download/${tag}/openapi.json`;
  _CE_API_RELEASE = Object.freeze({ tag, commit, fingerprint: digest3 });
});
// plugins/platform/src/ce/wire-schema.ts
var _keywords;
var init_wire_schema = __esm(() => {
  _keywords = new Set([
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
});

// plugins/platform/src/ce/wire-routing.ts
var init_wire_routing = __esm(() => {
  init_wire_schema();
});

// plugins/platform/src/ce/wire-site.ts
var init_wire_site = __esm(() => {
  init_wire_schema();
});

// plugins/platform/src/ce/verified-contract.ts
var _publishedAssets, _publishedBase;
var init_verified_contract = __esm(() => {
  init_release_publication();
  init_verified_api_release();
  init_wire_routing();
  init_wire_schema();
  init_wire_site();
  _publishedAssets = Object.freeze({
    'smsv2-contract.json': SMSV2_RELEASE.assets['smsv2-contract.json'],
    'smsv2-contract-manifest.json': SMSV2_RELEASE.assets['smsv2-contract-manifest.json'],
    'smsv2-evidence-receipt.json': SMSV2_RELEASE.assets['smsv2-evidence-receipt.json'],
  });
  _publishedBase = `https://github.com/${SMSV2_RELEASE.repository}/releases/download/${SMSV2_RELEASE.tag}`;
});

// plugins/platform/src/ce/service.ts
var CE_SERVICE_CHANNEL = 'xcsh:ce-platform:v2:service';
var init_service2 = __esm(() => {
  init_contract();
  init_discovery();
  init_deployment_store_root();
  init_gcp_bootstrap_evidence();
  init_gcp_bootstrap_observation();
  init_gcp_http();
  init_gcp_lifecycle();
  init_gcp_observation();
  init_process_lock();
  init_runtime();
  init_verified_contract();
});

// plugins/terraform/src/installed-access-preparation.ts
var GCP_CAPTURE_PREPARATION_STAGES;
var init_installed_access_preparation = __esm(() => {
  GCP_CAPTURE_PREPARATION_STAGES = ['runtime', 'ssh-clients', 'platform-service', 'storage', 'keys'];
});

// plugins/gcloud/src/ce/initial-qualification-planner.ts
function createInitialGcpQualificationPlanner(services) {
  const sourcesFor = services.sources.bind(services);
  const runtimeFor = services.runtime.bind(services);
  return async (input, signal) => {
    const request = structuredClone(input),
      intent = request.intent;
    signal?.throwIfAborted();
    if (request.engine !== 'terraform' || intent?.engine !== 'terraform')
      throw new Error('Initial qualification requires explicitly selecting the owning Terraform engine');
    assertInitialGcpQualificationScope(intent);
    if (
      request.project !== intent.project ||
      request.region !== intent.region ||
      request.deploymentName !== intent.deploymentName ||
      request.platformContext !== intent.platformContext
    )
      throw new Error('Initial qualification request and original owning scope differ');
    const sources = await initialGcpPlanStage(
      'platform-sources',
      () => sourcesFor(structuredClone(intent), signal),
      signal,
    );
    signal?.throwIfAborted();
    const runtime = await initialGcpPlanStage(
      'terraform-runtime',
      () => runtimeFor(structuredClone(intent), signal),
      signal,
    );
    return initialGcpPlanStage(
      'session-final-check',
      () =>
        withTerraformSession(runtime.session, async () => {
          signal?.throwIfAborted();
          const reviewed = await initialGcpPlanStage(
            'initial-review',
            () => planInitialGcpQualification(runtime, intent, initialGcpPlanSources(sources), signal),
            signal,
          );
          await initialGcpPlanStage(
            'review-reference',
            () =>
              runtime.store.write(
                `gcp-initial-review-source-${reviewed.review.planHash.slice(7)}.json`,
                reviewed.record,
              ),
            signal,
          );
          return reviewed;
        }),
      signal,
    );
  };
}
var init_initial_qualification_planner = __esm(() => {
  init_initial_plan_diagnostics();
  init_initial_qualification();
  init_initial_qualification_plan();
});

// plugins/gcloud/src/ce/initial-qualification-cleanup.ts
import { join as join35 } from 'node:path';

async function source(runtime, intent, origin) {
  const proof = await readInitialGcpCleanupOrigin(origin, intent);
  await runtime.store.verify();
  if (
    runtime.store.directory !== proof.storageDirectory ||
    publicTerraformContextHash(intent, runtime.environment.XCSH_API_URL) !== proof.contextHash ||
    !runtime.environment.XCSH_API_TOKEN
  )
    throw new Error('Original initial cleanup storage or selected context differs');
  return proof;
}
async function optional(runtime, name) {
  try {
    return await runtime.store.read(name);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
function bindReceipt(original, current) {
  if (
    current.schemaVersion !== 1 ||
    current.engine !== 'terraform' ||
    current.operation !== 'destroy' ||
    current.deploymentId !== original.deploymentId ||
    current.configurationSha256 !== original.configurationSha256 ||
    current.providerLockSha256 !== original.providerLockSha256 ||
    current.backendIdentity !== original.backendIdentity
  )
    throw new Error('Initial cleanup original saved-plan binding differs');
}
async function planInitialGcpQualificationCleanup(runtime, intent, origin, policy, signal) {
  intent = structuredClone(intent);
  assertGcpTeardownPolicyFresh(policy);
  const release = await acquireProcessLock(join35(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const proof = await source(runtime, intent, origin);
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
    const before = await stableState(runtime);
    if (before.lineage !== proof.owned.state.lineage || before.serial < proof.owned.state.serial)
      throw new Error('Initial cleanup owning state is foreign or rolled back');
    const savedPlan = await runtime.session.planDestroy(runtime.environment, signal);
    bindReceipt(proof.review.savedPlan, savedPlan);
    const projection = await projectDestroy(runtime, intent, savedPlan, proof.owned, absent, signal);
    const state = await stableState(runtime);
    if (fingerprint(before) !== fingerprint(state)) throw new Error('Initial cleanup state changed during review');
    await source(runtime, intent, origin);
    const body = {
      schemaVersion: 1,
      kind: 'initial-gcp-qualification-cleanup-review',
      engine: 'terraform',
      operation: 'teardown',
      intentFingerprint: fingerprint(intent),
      original: proof.original,
      ownershipHash: fingerprint(proof.owned),
      state,
      savedPlan,
      ...projection,
      policyReceipt: policy,
      createdAt: new Date().toISOString(),
      executionAuthorized: false,
      publicationQualified: false,
    };
    const review = { ...body, planHash: fingerprint(body) };
    const record = await runtime.store.writeImmutableBytes(
      `immutable-gcp-initial-cleanup-review-${review.planHash.slice(7)}.json`,
      Buffer.from(JSON.stringify(review)),
    );
    const captureReviewReference = await runtime.initialCleanupPersistence?.persistReview(record, review.planHash);
    return { review, record, ...(captureReviewReference ? { captureReviewReference } : {}) };
  } finally {
    await release();
  }
}
async function applyInitialGcpQualificationCleanup(runtime, intent, origin, policy, record, approvedPlanHash, signal) {
  intent = structuredClone(intent);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  const release = await acquireProcessLock(join35(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const proof = await source(runtime, intent, origin);
    const review = JSON.parse((await runtime.store.readImmutableBytes(record)).toString());
    const { planHash, ...body } = review;
    if (
      !/^sha256:[a-f0-9]{64}$/.test(approvedPlanHash) ||
      planHash !== approvedPlanHash ||
      fingerprint(body) !== planHash ||
      review.schemaVersion !== 1 ||
      review.kind !== 'initial-gcp-qualification-cleanup-review' ||
      review.engine !== 'terraform' ||
      review.operation !== 'teardown' ||
      review.executionAuthorized !== false ||
      review.publicationQualified !== false ||
      review.intentFingerprint !== fingerprint(intent) ||
      fingerprint(review.original) !== fingerprint(proof.original) ||
      review.ownershipHash !== fingerprint(proof.owned) ||
      review.policyReceipt.normalizedSha256 !== policy.normalizedSha256
    )
      throw new Error('Original initial cleanup approved review differs');
    bindReceipt(proof.review.savedPlan, review.savedPlan);
    const suffix = approvedPlanHash.slice(7);
    const authorizationName = `immutable-gcp-initial-cleanup-authorization-${suffix}.json`;
    const referenceName = `gcp-initial-cleanup-source-${suffix}.json`;
    const journalName = `gcp-initial-cleanup-checkpoint-${suffix}.json`;
    const authorizationRecord = await optional(runtime, referenceName);
    let journal = await optional(runtime, journalName),
      submitted = false;
    let absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
    const count = proof.review.scope.inventory.all.length;
    if (authorizationRecord) {
      if (authorizationRecord.name !== authorizationName)
        throw new Error('Original cleanup authorization source differs');
      const consumed = JSON.parse((await runtime.store.readImmutableBytes(authorizationRecord)).toString());
      if (
        consumed.schemaVersion !== 1 ||
        consumed.kind !== 'original-initial-gcp-cleanup-authorization' ||
        consumed.planHash !== approvedPlanHash ||
        consumed.reviewSourceSha256 !== record.binding.sha256 ||
        consumed.originalFingerprint !== fingerprint(proof.original)
      )
        throw new Error('Consumed original cleanup authority differs');
      if (!journal) {
        journal = { planHash: approvedPlanHash, phase: review.remaining.length ? 'submitting' : 'applied' };
        await runtime.store.write(journalName, journal);
      }
    } else {
      if (journal) throw new Error('Initial cleanup journal has no original authorization');
      const age = Date.now() - Date.parse(review.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Initial cleanup review is stale');
      const ready = runtime.session.assertApplyReady?.bind(runtime.session);
      if (!ready || !runtime.session.readApplyCheckpoint)
        throw new Error('Original installed cleanup readiness and checkpoint required');
      const check = async () => {
        await source(runtime, intent, origin);
        if (fingerprint(await stableState(runtime)) !== fingerprint(review.state))
          throw new Error('Reviewed initial cleanup state changed');
        absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
        const projection = await projectDestroy(runtime, intent, review.savedPlan, proof.owned, absent, signal);
        if (
          projection.projectionHash !== review.projectionHash ||
          fingerprint(projection.remaining) !== fingerprint(review.remaining)
        )
          throw new Error('Reviewed initial cleanup ownership projection changed');
        await runtime.store.readImmutableBytes(record);
        if (Date.now() - Date.parse(review.createdAt) > 300000) throw new Error('Initial cleanup review became stale');
        signal?.throwIfAborted();
      };
      await check();
      await ready();
      await check();
      const checkpoint = await runtime.session.readApplyCheckpoint(review.savedPlan);
      if (
        checkpoint.schemaVersion !== 1 ||
        checkpoint.planSha256 !== review.savedPlan.planSha256 ||
        checkpoint.state !== 'planned'
      )
        throw new Error('Original unconsumed cleanup runner checkpoint required');
      await check();
      const consumed = await runtime.store.writeImmutableBytes(
        authorizationName,
        Buffer.from(
          JSON.stringify({
            schemaVersion: 1,
            kind: 'original-initial-gcp-cleanup-authorization',
            planHash: approvedPlanHash,
            reviewSourceSha256: record.binding.sha256,
            originalFingerprint: fingerprint(proof.original),
            createdAt: new Date().toISOString(),
          }),
        ),
      );
      await runtime.store.write(referenceName, consumed);
      journal = { planHash: approvedPlanHash, phase: review.remaining.length ? 'submitting' : 'applied' };
      await runtime.store.write(journalName, journal);
      if (review.remaining.length) {
        submitted = true;
        try {
          await runtime.session.apply(review.savedPlan, runtime.environment, signal);
        } catch {
          signal?.throwIfAborted();
        }
      }
      absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
    }
    if (journal.planHash !== approvedPlanHash || !['submitting', 'applied', 'absent'].includes(journal.phase))
      throw new Error('Original initial cleanup checkpoint differs');
    await source(runtime, intent, origin);
    if (journal.phase === 'submitting') {
      if (absent.length !== count)
        return {
          state: 'reconciliation-required',
          executionSubmitted: submitted,
          absentObjects: absent.length,
          planHash: approvedPlanHash,
          reconciliation: 'new-delete-only-review-required',
          publicationQualified: false,
        };
      const checkpoint = await runtime.session.readApplyCheckpoint?.(review.savedPlan);
      if (checkpoint?.schemaVersion !== 1 || checkpoint.planSha256 !== review.savedPlan.planSha256)
        throw new Error('Original initial cleanup checkpoint unavailable');
      if (checkpoint.state === 'applying')
        await runtime.session.reconcileApplyFromEvidence(review.savedPlan, fingerprint({ planHash, absent }).slice(7));
      else if (checkpoint.state !== 'applied') throw new Error('Unsubmitted initial cleanup cannot be attested');
      journal.phase = 'applied';
      await runtime.store.write(journalName, journal);
    }
    if (absent.length !== count) throw new Error('Resources reappeared after initial cleanup');
    if (journal.phase !== 'absent') {
      const before = await stableState(runtime);
      const finalPlan = await runtime.session.planDestroy(runtime.environment, signal);
      bindReceipt(review.savedPlan, finalPlan);
      assertFinalDestroy(intent, review.savedPlan, finalPlan);
      const finalState = await stableState(runtime);
      if (fingerprint(before) !== fingerprint(finalState))
        throw new Error('Initial final destroy state changed during verification');
      const after = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
      if (after.length !== count) throw new Error('Initial independent absences changed');
      await source(runtime, intent, origin);
      journal = { ...journal, phase: 'absent', finalPlan, finalState };
      await runtime.store.write(journalName, journal);
    }
    if (!journal.finalPlan || !journal.finalState) throw new Error('Initial final destroy proof unavailable');
    bindReceipt(review.savedPlan, journal.finalPlan);
    assertFinalDestroy(intent, review.savedPlan, journal.finalPlan);
    if (fingerprint(await stableState(runtime)) !== fingerprint(journal.finalState))
      throw new Error('Initial final destroy state changed');
    await source(runtime, intent, origin);
    return {
      state: 'done',
      executionSubmitted: submitted,
      absentObjects: absent.length,
      planHash: approvedPlanHash,
      finalPlanSha256: journal.finalPlan.planSha256,
      publicationQualified: false,
    };
  } finally {
    await release();
  }
}
var init_initial_qualification_cleanup = __esm(() => {
  init_process_lock();
  init_deployment_teardown();
  init_discovery();
  init_initial_qualification_cleanup_origin();
  init_terraform_context();
  init_terraform_public_teardown();
});

// plugins/gcloud/src/ce/initial-unsubmitted-cleanup.ts
import { join as join36 } from 'node:path';

function emptyPlan(original, current) {
  if (
    current.schemaVersion !== 1 ||
    current.engine !== 'terraform' ||
    current.operation !== 'destroy' ||
    current.deploymentId !== original.deploymentId ||
    current.backendIdentity !== original.backendIdentity ||
    current.configurationSha256 !== original.configurationSha256 ||
    current.providerLockSha256 !== original.providerLockSha256 ||
    current.noChanges !== true ||
    current.changes.length ||
    current.actionInvocations?.length
  )
    throw new Error('Original no-submission cleanup requires exact empty destroy planning');
}
function stable(value) {
  if (value.presence !== 'absent' || !/^sha256:[a-f0-9]{64}$/.test(value.directoryIdentitySha256))
    throw new Error('Original stable absent state evidence required');
  const age = Date.now() - Date.parse(value.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Original absent state observation is stale');
  return { presence: 'absent', directoryIdentitySha256: value.directoryIdentitySha256 };
}
async function runInitialGcpUnsubmittedCleanup(input, signal) {
  const intent = structuredClone(input.intent),
    policy = structuredClone(input.policy);
  const scope = assertInitialGcpQualificationScope(intent);
  assertGcpTeardownPolicyFresh(policy);
  const execution = input.execution,
    reference = execution.unsubmittedReference;
  const readAbsent = execution.readAbsentState?.bind(execution);
  if (!reference || !readAbsent)
    throw new Error('Original installed no-submission and absent-state capabilities required');
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  const store = await input.platform.storage(owner);
  const authority = await readInitialGcpCleanupAuthority({
    runtime: { store },
    intent,
    review: input.review,
    approvedPlanHash: input.approvedCreateHash,
  });
  const observations = await input.platform.gcpObservations?.(owner, intent.platformContext, signal);
  if (!observations?.terraformEnvironment || !observations.teardown)
    throw new Error('Normal Platform no-submission cleanup observations required');
  const environment = { ...(await observations.terraformEnvironment()), ...(await execution.googleAdcEnvironment()) };
  const session = await execution.openSession();
  const runtime = {
    store,
    environment,
    session,
    api: input.api,
    observePlatform: observations.teardown.bind(observations),
  };
  const guard = async () => {
    signal?.throwIfAborted();
    const current = await input.platform.storage(owner);
    if (current.directory !== store.directory || fingerprint(current.owner) !== fingerprint(owner))
      throw new Error('Original no-submission cleanup storage differs');
    await store.verify();
    await execution.assertIndependentClosure();
    const source = JSON.parse((await store.readImmutableBytes(reference)).toString());
    if (
      source.kind !== 'original-installed-gcp-unsubmitted-create' ||
      source.nativeExecutorInvoked !== false ||
      source.executionDirectory !== join36(store.directory, intent.deploymentName) ||
      fingerprint(source.owner) !== fingerprint(owner) ||
      fingerprint(source.createReceipt) !== fingerprint(authority.review.savedPlan)
    )
      throw new Error('Original no-submission source scope or receipt differs');
    const { platformCredentialSha256: _current, ...binding } = await readInitialGcpQualificationBinding(
      runtime,
      intent,
    );
    const { platformCredentialSha256: _original, ...original } = authority.review.binding;
    if (
      fingerprint(binding) !== fingerprint(original) ||
      publicTerraformContextHash(intent, environment.XCSH_API_URL) !== authority.review.binding.platformContextHash
    )
      throw new Error('Original no-submission cleanup intent or context differs');
    await store.readImmutableBytes(authority.record);
    await store.readImmutableBytes(authority.authorizationRecord);
    await execution.assertIndependentClosure();
  };
  const ownership = {
    schemaVersion: 3,
    intentFingerprint: fingerprint(intent),
    receiptFingerprint: '',
    state: { sha256: '', lineage: '', serial: 0 },
    projectionHash: '',
    addresses: [],
    resources: [],
    platform: {},
    complete: false,
  };
  const absences = async () => {
    await guard();
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, ownership, signal);
    if (fingerprint(absent.sort()) !== fingerprint(scope.inventory.all))
      throw new Error('Complete independent21-resource no-submission absence inventory required');
    await guard();
    return absent;
  };
  return withTerraformSession(session, async () => {
    const release = await acquireProcessLock(join36(store.directory, '.gcp-initial-qualification-lock'));
    try {
      await guard();
      if (input.phase === 'cleanup-plan') {
        const absent = await absences(),
          state = stable(await readAbsent());
        const savedPlan = await session.planDestroy(environment, signal);
        emptyPlan(authority.review.savedPlan, savedPlan);
        if (fingerprint(stable(await readAbsent())) !== fingerprint(state))
          throw new Error('Original absent state changed during cleanup review');
        await absences();
        const body = {
          schemaVersion: 1,
          kind: 'initial-gcp-unsubmitted-cleanup-review',
          engine: 'terraform',
          operation: 'teardown',
          intentFingerprint: fingerprint(intent),
          originalPlanHash: authority.review.planHash,
          originalSourceSha256: reference.binding.sha256,
          reviewSourceSha256: authority.record.binding.sha256,
          authorizationSourceSha256: authority.authorizationRecord.binding.sha256,
          state,
          savedPlan,
          absent,
          remaining: [],
          policyReceipt: policy,
          createdAt: new Date().toISOString(),
          executionAuthorized: false,
          publicationQualified: false,
        };
        const review = { ...body, planHash: fingerprint(body) };
        const record = await store.writeImmutableBytes(
          `immutable-gcp-unsubmitted-review-${review.planHash.slice(7)}.json`,
          Buffer.from(JSON.stringify(review)),
        );
        await store.write(`gcp-initial-cleanup-review-source-${review.planHash.slice(7)}.json`, { record });
        await guard();
        return {
          state: 'initial-cleanup-review-required',
          plan: review,
          executionSubmitted: false,
          publicationQualified: false,
        };
      }
      const hash = input.approvedCleanupHash;
      if (!/^sha256:[a-f0-9]{64}$/.test(hash ?? ''))
        throw new Error('Exact reviewed no-submission cleanup approval required');
      const suffix = hash.slice(7);
      const pointer = await store.read(`gcp-initial-cleanup-review-source-${suffix}.json`);
      const review = JSON.parse((await store.readImmutableBytes(pointer.record)).toString());
      const { planHash, ...body } = review;
      if (
        planHash !== hash ||
        fingerprint(body) !== hash ||
        review.schemaVersion !== 1 ||
        review.kind !== 'initial-gcp-unsubmitted-cleanup-review' ||
        review.engine !== 'terraform' ||
        review.operation !== 'teardown' ||
        review.executionAuthorized !== false ||
        review.publicationQualified !== false ||
        review.intentFingerprint !== fingerprint(intent) ||
        review.originalPlanHash !== authority.review.planHash ||
        review.originalSourceSha256 !== reference.binding.sha256 ||
        review.reviewSourceSha256 !== authority.record.binding.sha256 ||
        review.authorizationSourceSha256 !== authority.authorizationRecord.binding.sha256 ||
        review.policyReceipt.normalizedSha256 !== policy.normalizedSha256 ||
        review.remaining.length ||
        fingerprint([...review.absent].sort()) !== fingerprint(scope.inventory.all)
      )
        throw new Error('Exact original no-submission cleanup review differs');
      emptyPlan(authority.review.savedPlan, review.savedPlan);
      const journalName = `gcp-initial-unsubmitted-cleanup-${suffix}.json`;
      let journal;
      try {
        journal = await store.read(journalName);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const approvalName = `immutable-gcp-unsubmitted-approval-${suffix}.json`;
      const approvalBody = {
        schemaVersion: 1,
        kind: 'initial-gcp-unsubmitted-cleanup-approval',
        planHash: hash,
        reviewSourceSha256: pointer.record.binding.sha256,
        originalSourceSha256: reference.binding.sha256,
        executorSubmissions: 0,
      };
      let approval;
      try {
        approval = await owned(join36(store.directory, approvalName), 65536);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (
        approval &&
        ((Number(approval.binding.expectedIdentity.mode) & 511) !== 256 ||
          fingerprint(JSON.parse(approval.bytes.toString())) !== fingerprint(approvalBody))
      )
        throw new Error('Original no-submission cleanup approval differs');
      if (journal && !approval) throw new Error('Original completed no-state cleanup approval is missing');
      if (!journal && !approval) {
        const age = Date.now() - Date.parse(review.createdAt);
        if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('No-submission cleanup review is stale');
      } else if (journal && journal.planHash !== hash)
        throw new Error('Original completed no-submission journal differs');
      if (!session.readCurrentResourcePlanReceipt)
        throw new Error('Installed current empty destroy receipt inspection required');
      const currentPlan = await session.readCurrentResourcePlanReceipt(environment, signal);
      const expected = journal?.finalPlan ?? review.savedPlan;
      if (fingerprint(currentPlan.receipt) !== fingerprint(expected) && (journal || !approval))
        throw new Error('Original empty destroy checkpoint differs');
      emptyPlan(authority.review.savedPlan, currentPlan.receipt);
      const state = stable(await readAbsent());
      if (fingerprint(state) !== fingerprint(journal?.state ?? review.state))
        throw new Error('Original absent state changed');
      const absent = await absences();
      if (!journal) {
        if (!approval) await store.writeImmutableBytes(approvalName, Buffer.from(JSON.stringify(approvalBody)));
        approval ??= await owned(join36(store.directory, approvalName), 65536);
        const finalPlan = await session.planDestroy(environment, signal);
        emptyPlan(authority.review.savedPlan, finalPlan);
        if (fingerprint(stable(await readAbsent())) !== fingerprint(state))
          throw new Error('Absent state changed during final planning');
        await absences();
        await store.write(journalName, { planHash: hash, finalPlan, state });
      }
      if (!approval) throw new Error('Original no-state cleanup approval missing');
      const currentApproval = await owned(join36(store.directory, approvalName), 65536);
      assertSameOriginalInput(approval.binding, currentApproval.binding);
      await store.readImmutableBytes(pointer.record);
      await guard();
      return {
        state: 'done',
        absentObjects: absent.length,
        executionSubmitted: false,
        stateEvidence: state,
        publicationQualified: false,
      };
    } finally {
      await release();
    }
  });
}
var init_initial_unsubmitted_cleanup = __esm(() => {
  init_process_lock();
  init_installed_runtime();
  init_original_input_monitor();
  init_deployment_teardown();
  init_discovery();
  init_initial_qualification();
  init_initial_qualification_cleanup_origin();
  init_initial_qualification_plan();
  init_terraform_context();
  init_terraform_public_teardown();
});

// plugins/gcloud/src/ce/initial-qualification-workflow.ts
import { createHash as createHash27 } from 'node:crypto';
import { join as join37 } from 'node:path';

async function optional2(store, name) {
  try {
    return await store.read(name);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
}
function bindApply(session, notify) {
  const apply = session.apply.bind(session);
  return Object.freeze({
    ...session,
    apply: async (...args) => {
      notify();
      return apply(...args);
    },
  });
}
function createInitialGcpQualificationWorkflow(services) {
  const platformFor = services.platform.bind(services),
    apiFor = services.api.bind(services),
    terraformFor = services.terraform.bind(services),
    sourcesFor = services.sources.bind(services),
    runtimeFor = services.runtime.bind(services),
    notify = services.onApplyRequested?.bind(services) ?? (() => {});
  return async (request, signal) => {
    const input = structuredClone(request),
      intent = input.intent;
    signal?.throwIfAborted();
    if (!['apply', 'cleanup-plan', 'cleanup-apply'].includes(input.phase))
      throw new Error('Invalid initial workflow operation');
    if (input.engine !== 'terraform' || intent?.engine !== 'terraform')
      throw new Error('Initial execution requires explicit owning Terraform engine');
    assertInitialGcpQualificationScope(intent);
    if (
      input.project !== intent.project ||
      input.region !== intent.region ||
      input.deploymentName !== intent.deploymentName ||
      input.platformContext !== intent.platformContext
    )
      throw new Error('Initial execution request and intent scope differ');
    if (input.phase !== 'cleanup-plan' && !/^sha256:[a-f0-9]{64}$/.test(input.approvedPlanHash ?? ''))
      throw new Error('Exact reviewed initial plan approval required');
    const platform = await platformFor(),
      api = apiFor(),
      terraform = await terraformFor(signal);
    if (!terraform.openGcpCleanupExecution || !terraform.resumeGcpCleanupExecution || !terraform.bindGcpCaptureAccess)
      throw new InitialGcpWorkflowUnavailable([
        'installed original reader/cleanup session capabilities',
        'xcsh plugin upgrade terraform',
        'xcsh plugin setup terraform',
      ]);
    const openCleanup = terraform.openGcpCleanupExecution.bind(terraform),
      resumeCleanup = terraform.resumeGcpCleanupExecution.bind(terraform);
    const owner = {
      provider: 'gcp',
      engine: 'terraform',
      account: intent.project,
      region: intent.region,
      deploymentId: intent.deploymentName,
    };
    const store = await platform.storage(owner);
    const check = async () => {
      signal?.throwIfAborted();
      const current = await platform.storage(owner);
      if (current.directory !== store.directory || fingerprint(current.owner) !== fingerprint(owner))
        throw new Error('Original initial workflow storage differs');
      await store.verify();
      const saved = await store.read('gcp-terraform-input-identity.json');
      if (
        saved.intentFingerprint !== fingerprint(intent) ||
        fingerprint(saved.intent) !== fingerprint(intent) ||
        saved.platformContext !== intent.platformContext
      )
        throw new Error('Original initial workflow stored intent differs');
    };
    await check();
    const authorization = await optional2(store, 'gcp-initial-authorization-source.json');
    let originalHash;
    if (input.phase === 'apply') originalHash = input.approvedPlanHash;
    else {
      if (!authorization)
        throw new InitialGcpWorkflowUnavailable([
          'original consumed initial deployment authority',
          'original closed executor/reader evidence',
        ]);
      const data = JSON.parse((await store.readImmutableBytes(authorization)).toString());
      originalHash = data.planHash;
      if (!/^sha256:[a-f0-9]{64}$/.test(originalHash ?? ''))
        throw new Error('Original initial authority plan identity missing');
    }
    const reviewRecord = await store.read(`gcp-initial-review-source-${originalHash.slice(7)}.json`);
    const review = await readInitialGcpQualificationReview({ store }, intent, reviewRecord, originalHash);
    if (input.phase === 'apply') {
      if (authorization) {
        await readInitialGcpCleanupAuthority({
          runtime: { store },
          intent,
          review: reviewRecord,
          approvedPlanHash: originalHash,
        });
        const applied = await optional2(store, 'gcp-initial-applied-source-reference.json');
        const captured = await optional2(store, 'gcp-initial-captured-source-reference.json');
        const closed = await optional2(store, 'gcp-initial-closed-source-reference.json');
        const unsubmitted = await optional2(store, 'gcp-initial-unsubmitted-source-reference.json');
        if ([applied, captured, closed, unsubmitted].filter(Boolean).length > 1)
          throw new Error('Ambiguous original initial cleanup source');
        if (!applied && !captured && !closed && !unsubmitted) {
          const path = join37(store.directory, intent.deploymentName, 'plan-receipt.json');
          const file = await owned(path, 65536);
          const monitor = await monitorOriginalInputs({ checkpoint: file.binding });
          try {
            const journal = JSON.parse(file.bytes.toString());
            if (
              !['applying', 'applied'].includes(journal.state) ||
              fingerprint(journal.receipt) !== fingerprint(review.savedPlan)
            )
              throw new Error('Original initial submitted checkpoint differs');
            await monitor.assertOriginal();
            await check();
            return {
              state: 'original-submission-inspected',
              checkpoint: { state: journal.state, planSha256: review.savedPlan.planSha256 },
              executionSubmitted: false,
              resumeRequired: true,
              publicationQualified: false,
            };
          } finally {
            monitor.close();
          }
        }
        await check();
        return {
          state: 'original-submission-retained',
          executionSubmitted: false,
          resumeRequired: true,
          cleanupRequired: true,
          publicationQualified: false,
        };
      }
      const age = Date.now() - Date.parse(review.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000)
        throw new Error('Original initial qualification review is stale');
      const sources = await sourcesFor(intent, signal),
        runtime = await runtimeFor(intent, signal);
      const session = bindApply(runtime.session, notify);
      const selected = { ...runtime, session };
      return withTerraformSession(session, async () => {
        await check();
        return applyInitialGcpQualification(selected, intent, reviewRecord, originalHash, sources, signal);
      });
    }
    const directory = join37(store.directory, intent.deploymentName);
    const files = await (async () => {
      try {
        return Object.fromEntries(
          await Promise.all(
            [
              'deployment.json',
              'main.tf.json',
              '.terraform.lock.hcl',
              'deployment.tfrc',
              'plan-receipt.json',
              'saved.tfplan',
            ].map(async (name) => [
              name,
              await owned(
                join37(directory, name),
                name === 'saved.tfplan' || name === 'terraform.tfstate' || name === 'main.tf.json'
                  ? 16 * 1024 * 1024
                  : 65536,
              ),
            ]),
          ),
        );
      } catch (error) {
        if (error.code === 'ENOENT')
          throw new InitialGcpWorkflowUnavailable([
            'original saved create/state and closed reader evidence',
            'independent 21-resource outcome reconciliation',
          ]);
        throw error;
      }
    })();
    const stateFile = await owned(join37(directory, 'terraform.tfstate'), 16 * 1024 * 1024).catch((error) => {
      if (error.code === 'ENOENT') return;
      throw error;
    });
    if (stateFile) files['terraform.tfstate'] = stateFile;
    const manifest = JSON.parse(files['deployment.json'].bytes.toString());
    const { configurationSha256, providerLockSha256, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: files['main.tf.json'].bytes.toString(),
      providerLock: files['.terraform.lock.hcl'].bytes.toString(),
    };
    if (
      configurationSha256 !== hash11(deployment.configuration) ||
      providerLockSha256 !== hash11(deployment.providerLock)
    )
      throw new Error('Original initial cleanup configuration differs');
    const applied = await optional2(store, 'gcp-initial-applied-source-reference.json');
    const captured = await optional2(store, 'gcp-initial-captured-source-reference.json');
    const closed = await optional2(store, 'gcp-initial-closed-source-reference.json');
    const unsubmitted = await optional2(store, 'gcp-initial-unsubmitted-source-reference.json');
    if ([applied, captured, closed, unsubmitted].filter(Boolean).length > 1)
      throw new Error('Ambiguous original initial cleanup source');
    const originalReference = applied ?? closed ?? captured ?? unsubmitted;
    let execution;
    let opened;
    return withFinalCheck(
      async () => {
        execution = originalReference
          ? await resumeCleanup(owner, deployment, review.savedPlan, {
              reference: originalReference,
              review: reviewRecord,
              approvedPlanHash: originalHash,
            })
          : await openCleanup(owner, deployment, review.savedPlan);
        const originalExecution = execution;
        if (!stateFile || unsubmitted) {
          if (applied || captured || closed || !execution.unsubmittedReference || !execution.readAbsentState)
            throw new InitialGcpWorkflowUnavailable([
              'original source-issued no-submission proof and absent-state verification',
            ]);
          if (!unsubmitted)
            await store.write('gcp-initial-unsubmitted-source-reference.json', execution.unsubmittedReference);
          const sources = await sourcesFor(intent, signal),
            policy = await sources.policy();
          await check();
          return runInitialGcpUnsubmittedCleanup(
            {
              phase: input.phase,
              intent,
              platform,
              api,
              execution,
              review: reviewRecord,
              approvedCreateHash: originalHash,
              approvedCleanupHash: input.approvedPlanHash,
              policy,
            },
            signal,
          );
        }
        const selectedExecution = {
          execute: execution.execute,
          openSession: async (...args) => bindApply(await originalExecution.openSession(...args), notify),
        };
        const common = {
          intent,
          platform,
          review: reviewRecord,
          approvedPlanHash: originalHash,
          api,
          execution: selectedExecution,
        };
        let cleanupReview;
        if (input.phase === 'cleanup-apply') {
          cleanupReview = await store.read(
            `gcp-initial-cleanup-review-source-${input.approvedPlanHash?.slice(7)}.json`,
          );
          if (!cleanupReview?.record) throw new Error('Original reviewed initial cleanup source missing');
        }
        if (originalReference) {
          const resume = applied
            ? resumeInitialGcpAppliedCleanupRuntime
            : closed
              ? resumeInitialGcpClosedCleanupRuntime
              : resumeInitialGcpCapturedCleanupRuntime;
          opened = await resume(
            {
              ...common,
              reference: originalReference,
              executionDirectory: directory,
              ...(cleanupReview?.captureReviewReference
                ? { reviewReference: cleanupReview.captureReviewReference }
                : {}),
              assertIndependentClosure: async () => {
                await originalExecution.assertIndependentClosure();
              },
            },
            signal,
          );
        } else {
          const journal = JSON.parse(files['plan-receipt.json'].bytes.toString());
          if (
            !['applying', 'applied'].includes(journal.state) ||
            fingerprint(journal.receipt) !== fingerprint(review.savedPlan)
          )
            throw new Error('Original initial create checkpoint required for first cleanup');
          const record = JSON.parse((await store.readImmutableBytes(execution.readerReference)).toString());
          if (
            record.kind !== 'original-installed-reader-inputs' ||
            fingerprint(record.owner) !== fingerprint(owner) ||
            fingerprint(record.createReceipt) !== fingerprint(review.savedPlan) ||
            !record.readerInputs
          )
            throw new Error('Original source-issued initial cleanup readers differ');
          const failure = await owned(
            join37(directory, '.terraform-executor-lock', 'capture-unresolved.json'),
            65536,
          ).catch((error) => {
            if (error.code === 'ENOENT') return;
            throw error;
          });
          const successful = journal.state === 'applied' && !failure;
          const inputs = Object.fromEntries(Object.entries(files).map(([name, file]) => [name, file.binding]));
          if (failure) {
            for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
              inputs[`lock:${name}`] = (
                await owned(join37(directory, '.terraform-executor-lock', name), 65536)
              ).binding;
          }
          const observations = await platform.gcpObservations?.(owner, intent.platformContext, signal);
          if (!observations?.terraformEnvironment)
            throw new Error('Normal Platform initial cleanup credentials required');
          const environment = {
            ...(await observations.terraformEnvironment()),
            ...(await execution.googleAdcEnvironment()),
          };
          const inspection = {
            directory,
            inputs,
            receipt: review.savedPlan,
            selections: {},
            environment,
            execute: execution.execute,
            assertIndependentClosure: execution.assertIndependentClosure,
          };
          const open = successful
            ? openInitialGcpAppliedCleanupRuntime
            : failure
              ? openInitialGcpCapturedCleanupRuntime
              : openInitialGcpClosedCleanupRuntime;
          opened = await open({ ...common, inspection, readerInputs: record.readerInputs }, signal);
        }
        const sources = await sourcesFor(intent, signal),
          policy = await sources.policy();
        await check();
        if (input.phase === 'cleanup-plan') {
          const planned = await planInitialGcpQualificationCleanup(
            opened.runtime,
            intent,
            opened.origin,
            policy,
            signal,
          );
          await store.write(`gcp-initial-cleanup-review-source-${planned.review.planHash.slice(7)}.json`, {
            record: planned.record,
            ...(planned.captureReviewReference ? { captureReviewReference: planned.captureReviewReference } : {}),
          });
          return {
            state: 'initial-cleanup-review-required',
            plan: planned.review,
            executionSubmitted: false,
            publicationQualified: false,
          };
        }
        return await applyInitialGcpQualificationCleanup(
          opened.runtime,
          intent,
          opened.origin,
          policy,
          cleanupReview.record,
          input.approvedPlanHash,
          signal,
        );
      },
      async () => {
        opened?.close();
        await execution?.close();
      },
      'Original initial workflow and source closure failed',
    );
  };
}
var InitialGcpWorkflowUnavailable,
  hash11 = (value) => createHash27('sha256').update(value).digest('hex');
var init_initial_qualification_workflow = __esm(() => {
  init_installed_runtime();
  init_original_input_monitor();
  init_discovery();
  init_initial_qualification();
  init_initial_qualification_applied_cleanup();
  init_initial_qualification_apply();
  init_initial_qualification_captured_cleanup();
  init_initial_qualification_cleanup();
  init_initial_qualification_cleanup_origin();
  init_initial_unsubmitted_cleanup();
  InitialGcpWorkflowUnavailable = class InitialGcpWorkflowUnavailable extends Error {
    required;
    constructor(required) {
      super('Installed original initial execution or cleanup evidence unavailable');
      this.required = required;
    }
  };
});

// plugins/gcloud/src/ce/intent-input.ts
function inspectGcpCeIntentInput(value) {
  const issues = [];
  let truncated = false;
  const issue = (field, requirement) => {
    if (issues.length === MAXIMUM_ISSUES) truncated = true;
    else issues.push({ field, requirement });
  };
  const object = (item, path, fields) => {
    if (item === undefined || item === null) {
      issue(path, 'required');
      return;
    }
    if (!record2(item)) {
      issue(path, 'object');
      return;
    }
    for (const field of fields)
      if (item[field] === undefined || item[field] === null) issue(`${path}.${field}`, 'required');
    return item;
  };
  const array = (items, path, visit) => {
    if (!Array.isArray(items)) {
      issue(path, 'array');
      return;
    }
    if (!items.length) {
      issue(path, 'nonempty-array');
      return;
    }
    for (const [index, item] of items.entries()) {
      if (issues.length === MAXIMUM_ISSUES) {
        truncated = true;
        break;
      }
      visit(item, `${path}[${index}]`);
    }
  };
  const root = object(value, 'intent', GCP_CE_REQUIRED_INTENT_FIELDS);
  if (root) {
    if (root.schemaVersion === 2 && (root.observer === undefined || root.observer === null))
      issue('intent.observer', 'required');
    for (const [field, fields] of [
      [
        'image',
        [
          'id',
          'name',
          'selfLink',
          'licenses',
          'status',
          ...(record2(root.image) && root.image.publisherSupport !== undefined
            ? ['publisherSupport']
            : ['architecture']),
        ],
      ],
      ['egress', ['mode']],
      ['ingress', ['profile']],
      ['routing', ['profile', 'destinationCidrs']],
    ])
      if (root[field] !== undefined && root[field] !== null) object(root[field], `intent.${field}`, fields);
    if (root.sites !== undefined && root.sites !== null)
      array(root.sites, 'intent.sites', (site, sitePath) => {
        const s = object(site, sitePath, ['name', 'nodes']);
        if (s?.nodes !== undefined && s.nodes !== null)
          array(s.nodes, `${sitePath}.nodes`, (node, nodePath) => {
            const n = object(node, nodePath, ['name', 'zone', 'interfaces']);
            if (n?.interfaces !== undefined && n.interfaces !== null)
              array(n.interfaces, `${nodePath}.interfaces`, (nic, nicPath) => {
                object(nic, nicPath, ['index', 'role', 'vrf', 'network', 'subnet', 'cidr']);
              });
          });
      });
  }
  return { issues, truncated };
}
var GCP_CE_REQUIRED_INTENT_FIELDS,
  MAXIMUM_ISSUES = 64,
  record2 = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
var init_intent_input = __esm(() => {
  GCP_CE_REQUIRED_INTENT_FIELDS = [
    'schemaVersion',
    'project',
    'region',
    'deploymentName',
    'platformContext',
    'engine',
    'operation',
    'sites',
    'machineType',
    'diskGiB',
    'image',
    'ipForwarding',
    'egress',
    'ingress',
    'routing',
  ];
});

// plugins/gcloud/src/ce/marketplace-agreement.ts
function validateGcpMarketplaceBinding(binding) {
  if (
    Object.keys(binding).some(
      (key) =>
        ![
          'project',
          'projectNumber',
          'imageId',
          'imageSelfLink',
          'licenseId',
          'licenseSelfLink',
          'billingService',
          'agreement',
          'agreementDocument',
        ].includes(key),
    ) ||
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(binding.project) ||
    ![binding.projectNumber, binding.imageId, binding.licenseId].every((id) => /^\d+$/.test(id)) ||
    !/^https:\/\/www\.googleapis\.com\/compute\/v1\/projects\/f5-7626-networks-public\/global\/images\/[a-z][a-z0-9-]{0,62}$/.test(
      binding.imageSelfLink,
    ) ||
    !/^https:\/\/www\.googleapis\.com\/compute\/v1\/projects\/f5-7626-networks-public\/global\/licenses\/[a-z][a-z0-9-]{0,62}$/.test(
      binding.licenseSelfLink,
    ) ||
    !/^[a-z][a-z0-9-]*\.endpoints\.f5-7626-networks-public\.cloud\.goog$/.test(binding.billingService)
  )
    throw new Error('Exact Marketplace image/project/license identity required');
  const prefix = `commerceoffercatalog.googleapis.com/services/${binding.billingService}/standardOffers/`;
  const suffix = binding.agreement.slice(prefix.length);
  if (
    !binding.agreement.startsWith(prefix) ||
    !/^[a-zA-Z0-9_-]+\/agreements\/[a-zA-Z0-9_-]+$/.test(suffix) ||
    !binding.agreementDocument.startsWith(`${binding.agreement}/documents/`) ||
    !/^[a-zA-Z0-9_-]+$/.test(binding.agreementDocument.slice(`${binding.agreement}/documents/`.length))
  )
    throw new Error('Agreement document must match the image billing service');
}
function activeConsent(value, binding) {
  const consent = value?.consent;
  if (!consent) return;
  if (
    consent.state !== 'ACTIVE' ||
    consent.agreement !== binding.agreement ||
    consent.agreementDocument !== binding.agreementDocument ||
    typeof consent.name !== 'string' ||
    !consent.name.startsWith(`projects/${binding.projectNumber}/consents/`) ||
    !/^[a-zA-Z0-9_-]+$/.test(consent.name.slice(`projects/${binding.projectNumber}/consents/`.length))
  )
    throw new Error('Marketplace consent identity/state differs');
  return {
    nameHash: fingerprint(consent.name),
    identityHash: fingerprint({
      name: consent.name,
      agreement: consent.agreement,
      agreementDocument: consent.agreementDocument,
    }),
  };
}
async function planGcpMarketplaceAcceptance(port, store) {
  const binding = await port.binding();
  validateGcpMarketplaceBinding(binding);
  const current = activeConsent(await port.check(binding), binding);
  if (!current) await port.validateGrant(binding);
  const body = {
    schemaVersion: 1,
    operation: 'marketplace-consent',
    binding,
    createdAt: new Date().toISOString(),
    alreadyAccepted: !!current,
    action: current ? 'observe' : 'grant-consent',
    purchases: 0,
    approval: 'required',
  };
  const plan = { ...body, planHash: fingerprint(body) };
  await store.write(`gcp-marketplace-plan-${plan.planHash.slice(7)}.json`, plan);
  return plan;
}
async function applyGcpMarketplaceAcceptance(port, store, approvedHash, onMutation) {
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash)) throw new Error('Exact agreement review required');
  const plan = await store.read(`gcp-marketplace-plan-${approvedHash.slice(7)}.json`);
  const { planHash, ...body } = plan;
  if (planHash !== approvedHash || fingerprint(body) !== approvedHash) throw new Error('Agreement review changed');
  validateGcpMarketplaceBinding(plan.binding);
  const live = await port.binding();
  if (fingerprint(live) !== fingerprint(plan.binding)) throw new Error('Marketplace binding changed after review');
  const checkpointName = `gcp-marketplace-grant-${approvedHash.slice(7)}.json`;
  let checkpoint;
  try {
    checkpoint = await store.read(checkpointName);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (checkpoint && (checkpoint.planHash !== approvedHash || !['submitting', 'accepted'].includes(checkpoint.state)))
    throw new Error('Marketplace consent checkpoint differs');
  const age = Date.now() - Date.parse(plan.createdAt);
  if (!checkpoint && (!Number.isFinite(age) || age < 0 || age > 5 * 60000)) throw new Error('Marketplace review stale');
  let consent = activeConsent(await port.check(live), live);
  if (!consent) {
    if (checkpoint) throw new Error('Ambiguous or revoked Marketplace consent requires reconciliation');
    if (plan.alreadyAccepted) throw new Error('Reviewed Marketplace consent is no longer active');
    await port.validateGrant(live);
    await store.write(checkpointName, { planHash: approvedHash, state: 'submitting' });
    onMutation?.();
    await port.grant(live);
    consent = activeConsent(await port.check(live), live);
    if (!consent) throw new Error('Marketplace consent not independently established');
  }
  await store.write(checkpointName, { planHash: approvedHash, state: 'accepted' });
  const receipt = {
    schemaVersion: 1,
    project: live.project,
    planHash: approvedHash,
    bindingHash: fingerprint(live),
    ...consent,
    state: 'accepted',
    observedAt: new Date().toISOString(),
    purchases: 0,
  };
  await store.write(`gcp-marketplace-receipt-${approvedHash.slice(7)}.json`, receipt);
  return receipt;
}
var init_marketplace_agreement = __esm(() => {
  init_discovery();
});

// plugins/gcloud/src/ce/marketplace-port.ts
function gcpMarketplacePrerequisiteGuidance(reason) {
  if (reason !== 'cloud_terms_not_accepted') return {};
  return {
    prerequisite: 'google-cloud-terms',
    providerCode: 'UREQ_TOS_NOT_ACCEPTED',
    acceptanceUrl: GCP_CLOUD_TERMS_URL,
    nextSteps: [
      'Open the acceptance URL and sign in with the same Google account used by gcloud.',
      'Review and accept the Google Cloud terms shown; select the intended project if prompted.',
      'Retry scoped Consumer Procurement API enablement and agreement qualification to verify recovery.',
    ],
    marketplaceConsent: 'not-established',
  };
}
async function enableGcpMarketplaceApi(api, project, signal) {
  validateScope(project);
  signal?.throwIfAborted();
  const response = await api.exec(
    'gcloud',
    ['services', 'enable', 'cloudcommerceconsumerprocurement.googleapis.com', `--project=${project}`, '--quiet'],
    { signal },
  );
  if (response.exitCode !== 0) {
    if (response.stderr.includes('UREQ_TOS_NOT_ACCEPTED'))
      throw new GcpMarketplaceUnavailable('cloud_terms_not_accepted');
    throw new GcpMarketplaceUnavailable('source_unavailable');
  }
}
function createGcpMarketplacePort(api, intent, reference, fetcher = fetch, signal) {
  validateIntent(intent);
  const scoped = structuredClone(intent);
  const selected = reference ? structuredClone(reference) : undefined;
  let credential;
  let admittedBinding;
  const request = async (url, body) => {
    const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
    combined.throwIfAborted();
    if (!credential) {
      const response = await api.exec(
        'gcloud',
        ['auth', 'print-access-token', `--project=${scoped.project}`, '--quiet'],
        { signal: combined },
      );
      if (response.exitCode !== 0 || !response.stdout.trim() || /\s/.test(response.stdout.trim()))
        throw new GcpMarketplaceUnavailable('source_unavailable');
      credential = response.stdout.trim();
    }
    const response = await fetcher(url, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: combined,
      headers: {
        Authorization: `Bearer ${credential}`,
        'Content-Type': 'application/json',
        'x-goog-user-project': scoped.project,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (text.length > 4 * 1024 * 1024) throw new GcpMarketplaceUnavailable('source_unavailable');
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new GcpMarketplaceUnavailable('source_unavailable');
    }
    if (!response.ok) {
      const reasons = value.error?.details?.map((d) => d.reason) ?? [];
      if (reasons.includes('UREQ_TOS_NOT_ACCEPTED')) throw new GcpMarketplaceUnavailable('cloud_terms_not_accepted');
      if (reasons.includes('SERVICE_DISABLED')) throw new GcpMarketplaceUnavailable('api_disabled');
      if (response.status === 404 && value.error?.message === 'Method not found.')
        throw new GcpMarketplaceUnavailable('method_unavailable');
      if (response.status === 403) throw new GcpMarketplaceUnavailable('permission_denied');
      throw new GcpMarketplaceUnavailable('source_unavailable');
    }
    return value;
  };
  const apiRoot = 'https://cloudcommerceconsumerprocurement.googleapis.com/v1alpha1';
  const assertBinding = (b) => {
    validateGcpMarketplaceBinding(b);
    if (
      admittedBinding !== fingerprint(b) ||
      b.project !== scoped.project ||
      b.imageId !== scoped.image.id ||
      b.imageSelfLink !== scoped.image.selfLink ||
      !scoped.image.licenses.includes(b.licenseSelfLink)
    )
      throw new Error('Consent escaped pinned image/project');
  };
  const grant = async (binding, validateOnly) => {
    assertBinding(binding);
    return request(`${apiRoot}/projects/${binding.projectNumber}/consents:grant`, {
      consent: { agreementDocument: binding.agreementDocument },
      validateOnly,
    });
  };
  return {
    async binding() {
      if (scoped.image.licenses.length !== 1) throw new GcpMarketplaceUnavailable('agreement_mapping_unavailable');
      const project = await request(`https://cloudresourcemanager.googleapis.com/v1/projects/${scoped.project}`);
      if (
        project.projectId !== scoped.project ||
        typeof project.projectNumber !== 'string' ||
        !/^\d+$/.test(project.projectNumber)
      )
        throw new Error('Marketplace project differs');
      const imagePrefix = 'https://www.googleapis.com/compute/v1/projects/f5-7626-networks-public/global/images/';
      if (
        !scoped.image.selfLink.startsWith(imagePrefix) ||
        !/^[a-z][a-z0-9-]{0,62}$/.test(scoped.image.selfLink.slice(imagePrefix.length))
      )
        throw new Error('Pinned F5 image required');
      const image = await request(scoped.image.selfLink.replace('www.googleapis.com', 'compute.googleapis.com'));
      if (
        String(image.id) !== scoped.image.id ||
        image.selfLink !== scoped.image.selfLink ||
        image.status !== 'READY' ||
        JSON.stringify(image.licenses) !== JSON.stringify(scoped.image.licenses)
      )
        throw new Error('Marketplace image changed');
      const licenseLink = scoped.image.licenses[0];
      if (
        !/^https:\/\/www\.googleapis\.com\/compute\/v1\/projects\/f5-7626-networks-public\/global\/licenses\/[a-z][a-z0-9-]{0,62}$/.test(
          licenseLink,
        )
      )
        throw new Error('Pinned F5 license required');
      const license = await request(licenseLink.replace('www.googleapis.com', 'compute.googleapis.com'));
      const billingService =
        typeof license.description === 'string'
          ? license.description.match(
              /^License for Cloud Marketplace virtual machine image solution with billing service ([a-z][a-z0-9-]*\.endpoints\.f5-7626-networks-public\.cloud\.goog): default$/,
            )?.[1]
          : undefined;
      if (!billingService || license.selfLink !== licenseLink || !/^\d+$/.test(String(license.id)))
        throw new GcpMarketplaceUnavailable('agreement_mapping_unavailable');
      let resolved = selected;
      if (!resolved) {
        const prefix = `commerceoffercatalog.googleapis.com/services/${billingService}/standardOffers/`;
        const matches = [];
        const tokens = new Set();
        let pageToken = '';
        do {
          const url = new URL(`${apiRoot}/projects/${project.projectNumber}/consents`);
          url.searchParams.set('pageSize', '100');
          if (pageToken) url.searchParams.set('pageToken', pageToken);
          const page = await request(url.href);
          if (page.consents !== undefined && !Array.isArray(page.consents))
            throw new GcpMarketplaceUnavailable('source_unavailable');
          for (const consent of page.consents ?? [])
            if (
              typeof consent.agreement === 'string' &&
              consent.agreement.startsWith(prefix) &&
              typeof consent.agreementDocument === 'string'
            )
              matches.push({ agreement: consent.agreement, agreementDocument: consent.agreementDocument });
          if (page.nextPageToken !== undefined && typeof page.nextPageToken !== 'string')
            throw new GcpMarketplaceUnavailable('source_unavailable');
          pageToken = page.nextPageToken ?? '';
          if (pageToken && tokens.has(pageToken)) throw new GcpMarketplaceUnavailable('source_unavailable');
          tokens.add(pageToken);
          if (tokens.size > 100) throw new GcpMarketplaceUnavailable('source_unavailable');
        } while (pageToken);
        const unique = [...new Map(matches.map((m) => [m.agreementDocument, m])).values()];
        if (unique.length !== 1) throw new GcpMarketplaceUnavailable('agreement_mapping_unavailable');
        resolved = unique[0];
      }
      const binding = {
        project: scoped.project,
        projectNumber: String(project.projectNumber),
        imageId: scoped.image.id,
        imageSelfLink: scoped.image.selfLink,
        licenseId: String(license.id),
        licenseSelfLink: licenseLink,
        billingService,
        ...resolved,
      };
      validateGcpMarketplaceBinding(binding);
      admittedBinding = fingerprint(binding);
      return binding;
    },
    async check(binding) {
      assertBinding(binding);
      return request(`${apiRoot}/projects/${binding.projectNumber}/consents:check`, {
        agreement: binding.agreement,
      });
    },
    async validateGrant(binding) {
      await grant(binding, true);
    },
    grant(binding) {
      return grant(binding, false);
    },
  };
}
var GCP_CLOUD_TERMS_URL = 'https://console.developers.google.com/terms/cloud',
  GcpMarketplaceUnavailable;
var init_marketplace_port = __esm(() => {
  init_discovery();
  init_marketplace_agreement();
  init_validation();
  GcpMarketplaceUnavailable = class GcpMarketplaceUnavailable extends Error {
    reason;
    constructor(reason) {
      super(`GCP Marketplace unavailable: ${reason}`);
      this.reason = reason;
    }
  };
});

// plugins/gcloud/src/ce/health.ts
function parseGcpGlobalHealth(value, nodeName) {
  const base = { nodeName, source: 'f5xc-global-health', scope: 'site-global-only' };
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(nodeName)) throw new Error('Invalid expected GCP node');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return { ...base, status: 'unknown', reason: 'malformed-health' };
  const row = value;
  if (typeof row.hostname !== 'string' || (row.hostname !== nodeName && !row.hostname.startsWith(`${nodeName}.`)))
    return { ...base, status: 'unknown', reason: 'node-identity-mismatch' };
  if (
    typeof row.state !== 'string' ||
    !['WAITING_FOR_CONFIG', 'WAITING_FOR_APPROVAL', 'PROVISIONING', 'PROVISIONED', 'FAILED', 'RESETTING'].includes(
      row.state,
    )
  )
    return { ...base, status: 'unknown', reason: 'unknown-health-state' };
  return { ...base, state: row.state, status: row.state === 'PROVISIONED' ? 'healthy' : 'degraded' };
}
function record3(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}
function evidenceFingerprint(value) {
  try {
    return fingerprint(value);
  } catch {
    return;
  }
}
function qualifiedGcpHaHealthContract(value) {
  const row = record3(value);
  if (!row) return false;
  const { evidenceSha256, ...semantics } = row;
  return (
    typeof evidenceSha256 === 'string' &&
    HASH2.test(evidenceSha256) &&
    evidenceFingerprint(semantics) === fingerprint(GCP_HA_HEALTH_SEMANTICS)
  );
}
function evaluateGcpHaHealth(value, expected, contractFingerprint, healthContract, now = Date.now()) {
  const reasons = new Set();
  const collection = record3(value);
  if (!qualifiedGcpHaHealthContract(healthContract)) reasons.add('health-contract-unqualified');
  if (
    expected.length !== 3 ||
    new Set(expected.map((n) => n.nodeName)).size !== 3 ||
    new Set(expected.map((n) => n.instanceId)).size !== 3 ||
    expected.some((n) => !/^[a-z][a-z0-9-]{0,62}$/.test(n.nodeName) || !/^\d+$/.test(n.instanceId))
  )
    reasons.add('invalid-original-node-set');
  if (
    collection?.schemaVersion !== 1 ||
    collection.contractFingerprint !== contractFingerprint ||
    collection.ownershipFingerprint !== fingerprint(expected) ||
    evidenceFingerprint(collection?.ownedNodes) !== fingerprint(expected) ||
    typeof collection.siteIdentitySha256 !== 'string' ||
    !HASH2.test(collection.siteIdentitySha256)
  )
    reasons.add('collection-binding-mismatch');
  const start = typeof collection?.startedAt === 'string' ? Date.parse(collection.startedAt) : NaN;
  const finish = typeof collection?.finishedAt === 'string' ? Date.parse(collection.finishedAt) : NaN;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(finish) ||
    !Number.isFinite(now) ||
    start > finish ||
    finish > now ||
    now - start > 300000
  )
    reasons.add('stale-or-malformed-observation');
  const receipts = [];
  const reads = (key) => {
    const read = record3(collection?.[key]);
    const at = typeof read?.observedAt === 'string' ? Date.parse(read.observedAt) : NaN;
    if (!Number.isFinite(at) || at < start || at > finish) reasons.add(`${key}-observation-time-invalid`);
    if (read?.available !== true || typeof read.receiptHash !== 'string' || !HASH2.test(read.receiptHash)) {
      reasons.add(`${key}-unavailable`);
      return;
    }
    if (evidenceFingerprint(read.value) !== read.receiptHash) {
      reasons.add(`${key}-receipt-mismatch`);
      return;
    }
    if (Number.isFinite(at) && at >= start && at <= finish)
      receipts.push({ source: key, sha256: read.receiptHash, observedAt: new Date(at).toISOString() });
    const body = record3(read.value);
    if (
      !body ||
      body.next_page_token ||
      body.continue ||
      (body.errors !== undefined && (!Array.isArray(body.errors) || body.errors.length))
    ) {
      reasons.add(`${key}-malformed-or-partial`);
      return;
    }
    return body;
  };
  const component = reads('componentStatus'),
    inventory = reads('serviceInventory'),
    global = reads('globalHealth');
  const parseRows = (body, field, identity, source) => {
    const map = new Map();
    const rows = body?.[field];
    if (!Array.isArray(rows) || !rows.length) reasons.add(`${source}-missing-rows`);
    for (const raw of Array.isArray(rows) ? rows : []) {
      const row = record3(raw);
      if (!row || typeof row.node !== 'string' || !row.node || typeof row[identity] !== 'string' || !row[identity]) {
        reasons.add(`${source}-malformed-row`);
        continue;
      }
      if (!expected.some((n) => n.nodeName === row.node)) {
        reasons.add(`${source}-foreign-node`);
        continue;
      }
      const nodeRows = map.get(row.node) ?? new Map();
      const name = row[identity];
      if (nodeRows.has(name)) reasons.add(`${source}-duplicate-identity`);
      nodeRows.set(name, row);
      map.set(row.node, nodeRows);
    }
    return map;
  };
  const components = parseRows(component, 'status', 'name', 'component-status');
  const services = parseRows(inventory, 'service', 'value', 'service-inventory');
  if (global && (typeof global.hostname !== 'string' || !expected.some((n) => n.nodeName === global.hostname)))
    reasons.add('global-health-foreign-hostname');
  const nodes = expected.map((node) => {
    const nodeReasons = new Set();
    const required = services.get(node.nodeName) ?? new Map();
    const statuses = components.get(node.nodeName) ?? new Map();
    if (!required.size) nodeReasons.add('missing-service-inventory');
    let covered = 0,
      unhealthy = 0;
    for (const name of required.keys()) {
      const row = statuses.get(name);
      if (!row) {
        nodeReasons.add('missing-component-coverage');
        continue;
      }
      covered++;
      if (typeof row.status !== 'string' || !row.status || typeof row.message !== 'string')
        nodeReasons.add('malformed-component-state');
      else if (row.status !== 'Ready') unhealthy++;
    }
    if ([...statuses.keys()].some((name) => !required.has(name))) nodeReasons.add('unmapped-component');
    let globalStatus = 'unknown';
    if (global?.hostname === node.nodeName) {
      globalStatus = parseGcpGlobalHealth(global, node.nodeName).status;
      if (globalStatus === 'unknown') nodeReasons.add('malformed-global-health');
    }
    return {
      nodeName: node.nodeName,
      status: nodeReasons.size ? 'unknown' : unhealthy || globalStatus === 'degraded' ? 'degraded' : 'healthy',
      requiredServices: required.size,
      coveredServices: covered,
      unhealthyServices: unhealthy,
      globalHealth: globalStatus,
      reasonCodes: [...nodeReasons],
    };
  });
  if (reasons.size)
    for (const node of nodes) {
      node.status = 'unknown';
      node.reasonCodes.push(...reasons);
    }
  const status =
    nodes.some((n) => n.status === 'unknown') || reasons.size
      ? 'unknown'
      : nodes.some((n) => n.status === 'degraded')
        ? 'degraded'
        : 'healthy';
  return {
    schemaVersion: 1,
    status,
    nodes,
    reasonCodes: [...new Set([...reasons, ...nodes.flatMap((n) => n.reasonCodes)])],
    startedAt: Number.isFinite(start) ? new Date(start).toISOString() : undefined,
    finishedAt: Number.isFinite(finish) ? new Date(finish).toISOString() : undefined,
    sourceReceipts: receipts,
  };
}
var GCP_HA_HEALTH_SEMANTICS, HASH2;
var init_health = __esm(() => {
  init_discovery();
  GCP_HA_HEALTH_SEMANTICS = {
    schemaVersion: 1,
    completeInventory: true,
    requiredServices: 'all-inventoried',
    inventoryIdentity: 'service[].(node,value)',
    componentIdentity: 'status[].(node,name)',
    healthyState: 'Ready',
    duplicateIdentity: 'reject',
    globalScope: 'exact-hostname-only',
    maximumAgeMs: 300000,
  };
  HASH2 = /^sha256:[a-f0-9]{64}$/;
});

// plugins/gcloud/src/ce/status.ts
function object8(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed status observation');
  return value;
}
async function observeGcpSiteStatus(expected, engine, source, signal) {
  signal?.throwIfAborted();
  if (!['native', 'terraform'].includes(engine)) throw new Error('Explicit status owning engine required');
  const evidence = {
    schemaVersion: 1,
    project: expected.project,
    zone: expected.zone,
    siteName: expected.siteName,
    nodeName: expected.nodeName,
    instanceId: expected.instanceId,
    engine,
    observedAt: new Date().toISOString(),
    cloudProvisioning: 'unknown',
    registration: 'unknown',
    physicalInterfaceIdentity: 'unknown',
    platformHealth: 'unknown',
    routing: 'unknown',
    applicationTraffic: 'unknown',
    sourceReceipts: [],
  };
  const read = async (name, fn) => {
    signal?.throwIfAborted();
    const value = await fn();
    signal?.throwIfAborted();
    evidence.sourceReceipts.push({ source: name, sha256: fingerprint(value) });
    return object8(value);
  };
  let cloud;
  try {
    cloud = await read('gcloud-instance', () => source.cloud(expected.nodeName, signal));
    if (
      String(cloud.id) !== expected.instanceId ||
      cloud.name !== expected.nodeName ||
      cloud.zone !== `https://www.googleapis.com/compute/v1/projects/${expected.project}/zones/${expected.zone}`
    )
      return evidence;
    evidence.cloudProvisioning = cloud.status === 'RUNNING' ? 'running' : 'observed';
  } catch {
    signal?.throwIfAborted();
    return evidence;
  }
  let configuration, registration;
  try {
    configuration = await read('xc-site-configuration', () => source.configuration(expected.siteName, signal));
    const metadata = object8(configuration.metadata);
    if (metadata.name !== expected.siteName || metadata.namespace !== 'system') return evidence;
    const response = await read('xc-site-registrations', () => source.registrations(expected.siteName, signal));
    if (
      !Array.isArray(response.items) ||
      (response.errors !== undefined && (!Array.isArray(response.errors) || response.errors.length)) ||
      response.next_page_token ||
      response.continue
    )
      return evidence;
    const matches = response.items.map(object8).filter((item) => {
      const spec = object8(item.get_spec),
        infra = object8(spec.infra),
        passport = object8(spec.passport);
      return infra.hostname === expected.nodeName && passport.cluster_name === expected.siteName;
    });
    if (matches.length !== 1) return evidence;
    registration = matches[0];
    const infra = object8(object8(registration.get_spec).infra);
    const state = object8(object8(registration.object).status).current_state;
    if (
      infra.provider !== 'GOOGLE' ||
      String(infra.instance_id) !== expected.instanceId ||
      infra.availability_zone !== expected.zone
    )
      return evidence;
    evidence.registration = state === 'ONLINE' ? 'online' : 'observed-not-online';
    if (state !== 'ONLINE') return evidence;
  } catch {
    signal?.throwIfAborted();
    return evidence;
  }
  try {
    correlateGcpPhysicalInterfaces(expected, cloud, registration, configuration);
    evidence.physicalInterfaceIdentity = 'observed';
  } catch {
    return evidence;
  }
  try {
    const health = await read('xc-global-health', () => source.health(expected.siteName, signal));
    evidence.platformHealth = parseGcpGlobalHealth(health, expected.nodeName).status;
  } catch {
    signal?.throwIfAborted();
    evidence.platformHealth = 'unknown';
  }
  return evidence;
}
var init_status = __esm(() => {
  init_discovery();
  init_health();
});

// plugins/gcloud/src/ce/owned-status.ts
async function observeGcpOwnedDeployment(store, intent, source, signal) {
  signal?.throwIfAborted();
  validateIntent(intent);
  const saved = await store.read(
    intent.engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
  );
  if (
    !saved?.intent ||
    saved.intentFingerprint !== fingerprint(saved.intent) ||
    saved.intentFingerprint !== fingerprint(intent) ||
    saved.platformContext !== intent.platformContext
  )
    throw new Error('Status intent is not bound to persisted deployment context');
  const resources = await readGcpResourceInventory(store, intent);
  const instances = resources.filter((resource) => resource.kind === 'instance');
  const nodes = intent.sites.flatMap((site) => site.nodes.map((node) => ({ site, node })));
  if (instances.length !== nodes.length) throw new Error('Complete owned deployment node inventory required');
  const identities = nodes.map(({ site, node }) => {
    const matches = instances.filter((resource) => resource.siteName === site.name && resource.nodeName === node.name);
    const expectedLink = `https://www.googleapis.com/compute/v1/projects/${intent.project}/zones/${node.zone}/instances/${node.name}`;
    if (matches.length !== 1 || matches[0].selfLink !== expectedLink)
      throw new Error('Owned deployment node identity differs');
    return {
      project: intent.project,
      zone: node.zone,
      instanceId: matches[0].id,
      siteName: site.name,
      nodeName: node.name,
      nics: node.interfaces.map((nic) => {
        if (nic.role === 'management') throw new Error('Management interface observation is not qualified');
        return {
          index: nic.index,
          role: nic.role,
          vrf: nic.vrf,
          network: `https://www.googleapis.com/compute/v1/projects/${intent.project}/global/networks/${nic.network}`,
          subnet: `https://www.googleapis.com/compute/v1/projects/${intent.project}/regions/${intent.region}/subnetworks/${nic.subnet}`,
        };
      }),
    };
  });
  const observations = [];
  for (const expected of identities) {
    signal?.throwIfAborted();
    observations.push(
      await observeGcpSiteStatus(expected, intent.engine, source(expected.nodeName, expected.zone), signal),
    );
  }
  const haResults = [];
  const operationalResults = [];
  for (const site of intent.sites.filter((site) => site.nodes.length === 3)) {
    const expected = identities
      .filter((n) => n.siteName === site.name)
      .map(({ nodeName, instanceId }) => ({ nodeName, instanceId }));
    const port = source(site.nodes[0].name, site.nodes[0].zone);
    if (port.operationalHealthExpected && !port.operationalHealthContract) {
      const binding = {
        contextFingerprint: '',
        ownershipFingerprint: '',
        configurationIdentitySha256: '',
        runtimeIdentitySha256: '',
        siteName: site.name,
        nodes: expected.map((node) => ({
          ...node,
          role: '',
          registrationIdentitySha256: '',
          tokenIdentitySha256: '',
          nics: ['', ''],
        })),
      };
      operationalResults.push({
        ...evaluateGcpOperationalHealth(
          undefined,
          binding,
          undefined,
          port.operationalHealthExpected.contractFingerprint,
        ),
        releaseQualificationFingerprint: port.operationalHealthExpected.qualificationFingerprint,
      });
      continue;
    }
    if (port.operationalHealthContract) {
      const contract = port.operationalHealthContract;
      const original = await store.read('gcp-tf-public-ownership.json');
      if (!original.complete || original.intentFingerprint !== fingerprint(intent))
        throw new Error('Original operational deployment ownership unavailable');
      let binding = {
        contextFingerprint: '',
        ownershipFingerprint: '',
        configurationIdentitySha256: '',
        runtimeIdentitySha256: '',
        siteName: site.name,
        nodes: expected.map((node) => ({
          ...node,
          role: '',
          registrationIdentitySha256: '',
          tokenIdentitySha256: '',
          nics: ['', ''],
        })),
      };
      let collection;
      let returnedBinding;
      try {
        const collected = await port.operationalHealth?.(
          site.name,
          async (nodeName, readSignal) => {
            const node = site.nodes.find((node) => node.name === nodeName);
            if (!node) throw new Error('Original operational cloud node required');
            return source(node.name, node.zone).cloud(node.name, readSignal);
          },
          signal,
        );
        collection = collected?.collection;
        returnedBinding = collected?.binding;
      } catch {
        signal?.throwIfAborted();
      }
      try {
        const persisted = await store.read('gcp-operational-original-binding.json');
        const candidate = persisted.binding;
        if (
          persisted.contractFingerprint === contract.contractFingerprint &&
          candidate?.siteName === site.name &&
          candidate.ownershipFingerprint === fingerprint(original) &&
          Array.isArray(candidate.nodes) &&
          candidate.nodes.length === 3 &&
          candidate.configurationIdentitySha256 ===
            original.platform?.[`xcsh_securemesh_site_v2.${site.name.replaceAll('-', '_')}`] &&
          candidate.nodes.every(
            (node) =>
              expected.filter(
                (identity) => identity.nodeName === node.nodeName && identity.instanceId === node.instanceId,
              ).length === 1 &&
              node.tokenIdentitySha256 === original.platform?.[`xcsh_token.${node.nodeName.replaceAll('-', '_')}`],
          )
        ) {
          binding = candidate;
          if (returnedBinding !== undefined && fingerprint(returnedBinding) !== fingerprint(binding))
            collection = undefined;
        } else collection = undefined;
      } catch {
        collection = undefined;
        signal?.throwIfAborted();
      }
      const releaseQualified = qualifiedOperationalRelease(
        contract.qualification,
        contract.qualificationFingerprint,
        contract.contractFingerprint,
      );
      operationalResults.push({
        ...evaluateGcpOperationalHealth(
          collection,
          binding,
          releaseQualified ? contract.profile : undefined,
          contract.contractFingerprint,
        ),
        releaseQualificationFingerprint: contract.qualificationFingerprint,
      });
      if (fingerprint(await store.read('gcp-tf-public-ownership.json')) !== fingerprint(original))
        throw new Error('Operational creation ownership changed during observation');
      continue;
    }
    let collection;
    try {
      collection = await port.haHealth?.(site.name, signal);
    } catch {
      signal?.throwIfAborted();
    }
    const health = evaluateGcpHaHealth(collection, expected, port.contractFingerprint ?? '', port.haHealthContract);
    for (const node of health.nodes) {
      const observed = observations.find((n) => n.nodeName === node.nodeName && n.siteName === site.name);
      if (observed?.registration !== 'online' || observed.physicalInterfaceIdentity !== 'observed') {
        node.status = 'unknown';
        node.reasonCodes.push('node-not-online-with-both-nics');
        health.status = 'unknown';
        health.reasonCodes.push('node-not-online-with-both-nics');
      }
    }
    haResults.push(health);
  }
  const reloaded = await store.read(
    intent.engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
  );
  if (
    fingerprint(reloaded) !== fingerprint(saved) ||
    fingerprint(await readGcpResourceInventory(store, intent)) !== fingerprint(resources)
  )
    throw new Error('Status ownership changed during collection');
  const ha = haResults.length
    ? {
        schemaVersion: 1,
        status: haResults.some((r) => r.status === 'unknown')
          ? 'unknown'
          : haResults.some((r) => r.status === 'degraded')
            ? 'degraded'
            : 'healthy',
        sites: haResults,
      }
    : undefined;
  const operationalHealth = operationalResults.length
    ? {
        schemaVersion: 2,
        scope: 'original-three-node-operational-health',
        status: operationalResults.some((result) => result.status === 'unknown')
          ? 'unknown'
          : operationalResults.some((result) => result.status === 'degraded')
            ? 'degraded'
            : 'healthy',
        sites: operationalResults,
      }
    : undefined;
  return {
    schemaVersion: operationalHealth ? 2 : 1,
    project: intent.project,
    region: intent.region,
    deploymentName: intent.deploymentName,
    platformContext: intent.platformContext,
    engine: intent.engine,
    nodes: observations,
    routing: 'unknown',
    applicationTraffic: 'unknown',
    haHealth: 'not-established',
    ...(ha ? { ha } : {}),
    ...(operationalHealth ? { operationalHealth } : {}),
    absence: 'not-established',
  };
}
var init_owned_status = __esm(() => {
  init_discovery();
  init_health();
  init_operational_health();
  init_ownership();
  init_status();
  init_validation();
});

// plugins/gcloud/src/ce/terraform-google-environment.ts
import { isAbsolute as isAbsolute14, resolve as resolve12 } from 'node:path';

async function googleTerraformEnvironment(session, api, intent, ambient, signal) {
  if (intent.engine !== 'terraform') throw new Error('Explicit Terraform owning engine required');
  signal?.throwIfAborted();
  if (session.googleAdcEnvironment) {
    const snapshot = await session.googleAdcEnvironment();
    signal?.throwIfAborted();
    if (
      !snapshot ||
      Object.keys(snapshot).join(',') !== 'GOOGLE_APPLICATION_CREDENTIALS' ||
      typeof snapshot.GOOGLE_APPLICATION_CREDENTIALS !== 'string' ||
      !isAbsolute14(snapshot.GOOGLE_APPLICATION_CREDENTIALS) ||
      resolve12(snapshot.GOOGLE_APPLICATION_CREDENTIALS) !== snapshot.GOOGLE_APPLICATION_CREDENTIALS
    )
      throw new Error('Trusted original Google ADC environment unavailable');
    const environment = { ...ambient };
    for (const key of [...googleCredentialAlternatives, 'GOOGLE_APPLICATION_CREDENTIALS']) delete environment[key];
    return { ...environment, ...snapshot };
  }
  const access = await api.exec('gcloud', ['auth', 'print-access-token', `--project=${intent.project}`, '--quiet'], {
    signal,
  });
  if (access.exitCode !== 0 || !access.stdout.trim() || /\s/.test(access.stdout.trim()))
    throw new Error('Scoped Terraform Google authentication unavailable');
  return { ...ambient, GOOGLE_OAUTH_ACCESS_TOKEN: access.stdout.trim() };
}
var init_terraform_google_environment = __esm(() => {
  init_google_adc_session();
});

// plugins/gcloud/src/ce/funding-session.ts
function billable(receipt) {
  return receipt.changes.some(
    (change) =>
      change.type.startsWith('google_') && change.actions.some((action) => action === 'create' || action === 'update'),
  );
}
function withGcpCorporateFunding(session, store, api, project, collect = collectCurrentGcpCorporateFunding, intent) {
  return {
    ...session,
    async plan(environment, signal) {
      const receipt = await session.plan(environment, signal);
      if (billable(receipt)) {
        const funding = await collect(api, project, signal);
        await store.write(`gcp-funding-${receipt.planSha256}.json`, {
          schemaVersion: 1,
          receiptFingerprint: fingerprint(receipt),
          funding,
        });
      }
      return receipt;
    },
    async apply(receipt, environment, signal) {
      if (billable(receipt)) {
        const saved = await store.read(`gcp-funding-${receipt.planSha256}.json`);
        if (saved.schemaVersion !== 1 || saved.receiptFingerprint !== fingerprint(receipt))
          throw new Error('Reviewed Terraform corporate funding binding differs');
        const current = await collect(api, project, signal);
        assertGcpCorporateFundingCurrent(current, project, saved.funding.billingAccountName);
        if (current.policySha256 !== saved.funding.policySha256)
          throw new Error('Corporate funding policy changed after Terraform review');
        if (intent?.image.name.endsWith('-byol'))
          await assertGcpByolAuthorization(
            intent,
            { query: createGcpPreflightPort(api, project).query, document: fetchGcpByolDocument },
            current,
            store,
            signal,
          );
      }
      return session.apply(receipt, environment, signal);
    },
  };
}
var init_funding_session = __esm(() => {
  init_byol_terms();
  init_corporate_funding();
  init_discovery();
  init_preflight_port();
});

// plugins/gcloud/src/ce/terraform-preparation-resume.ts
import { lstat as lstat19, readdir as readdir3 } from 'node:fs/promises';
import { join as join38 } from 'node:path';

async function resolveGcpTerraformPreparationResume(store, deploymentId, resume) {
  if (!resume) return false;
  await store.verify();
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(deploymentId)) throw new Error('Original preparation identity required');
  try {
    const existing = await lstat19(join38(store.directory, deploymentId));
    if (!existing.isDirectory() || existing.isSymbolicLink())
      throw new Error('Original runner directory differs; reconcile preparation');
    return resume;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const required = ['owner.json', 'gcp-terraform-input-identity.json', 'gcp-terraform-session-inputs.json'];
  const allowed = new Set([...required, 'gcp-campaign-access', 'google-runtime-mode.json']);
  const snapshot = async () => {
    const names = (await readdir3(store.directory)).sort();
    if (required.some((name) => !names.includes(name)) || names.some((name) => !allowed.has(name)))
      throw new Error('Original preparation has missing or additional evidence; reconcile without recreation');
    const records = [];
    for (const name of ['', ...names]) {
      const stat = await lstat19(join38(store.directory, name), { bigint: true });
      const directory = name === '' || name === 'gcp-campaign-access';
      if (
        stat.isSymbolicLink() ||
        (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) ||
        stat.uid !== BigInt(process.getuid?.() ?? -1) ||
        (stat.mode & 0o022n) !== 0n
      )
        throw new Error('Original preparation record differs; reconcile without recreation');
      const fields = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
      records.push([name, ...fields.map((key) => stat[key].toString())]);
    }
    return JSON.stringify(records);
  };
  const before = await snapshot();
  await store.verify();
  let after;
  try {
    after = await snapshot();
  } catch {
    throw new Error('Original preparation changed; reconcile without recreation');
  }
  if (before !== after) throw new Error('Original preparation changed; reconcile without recreation');
  return false;
}
var init_terraform_preparation_resume = () => {};

// plugins/gcloud/src/ce/terraform-session.ts
async function openGcpTerraformSession(platform, inputs, resume = false, installedService) {
  inputs = structuredClone(inputs);
  validateIntent(inputs.intent);
  if (
    inputs.configurationVersion !== undefined &&
    inputs.configurationVersion !== 2 &&
    inputs.configurationVersion !== 3
  )
    throw new Error('Unsupported original Terraform configuration version');
  if ((inputs.intent.schemaVersion === 2) !== (inputs.configurationVersion === 3))
    throw new Error('Observer intent requires its original version3 configuration');
  if (inputs.configurationVersion === 3 && !installedService)
    throw new Error('Installed owning Terraform service required for observer configuration');
  if (inputs.intent.engine !== 'terraform') throw new Error('Terraform adapter cannot mutate a native deployment');
  if (!resume) await installedService?.assertNewRuntime?.('gcp');
  if (!/^sha256:[a-f0-9]{64}$/.test(inputs.expectedLockSha256)) throw new Error('Exact provider lock digest required');
  const { createHash } = await import('node:crypto');
  const digest = `sha256:${createHash('sha256').update(inputs.providerLock).digest('hex')}`;
  if (digest !== inputs.expectedLockSha256) throw new Error('GCP Terraform provider lock bytes changed');
  for (const [provider, version] of [
    ['hashicorp/google', inputs.versions.google],
    ['f5-sales-demo/xcsh', inputs.versions.xcsh],
  ]) {
    const blocks = inputs.providerLock
      .split('provider "')
      .filter((block) => block.startsWith(`registry.terraform.io/${provider}"`));
    if (
      blocks.length !== 1 ||
      !blocks[0].includes(`version     = "${version}"`) ||
      !/"(?:h1:[A-Za-z0-9+/=]+|zh:[a-f0-9]{64})"/.test(blocks[0])
    )
      throw new Error('Pinned provider version/checksums missing from lock');
  }
  const translated =
    inputs.configurationVersion === 3
      ? translateGcpTerraformObserverSiteCompute(
          inputs.intent,
          inputs.versions,
          inputs.intent.observer,
          inputs.requestReason,
        )
      : inputs.configurationVersion === 2
        ? translateGcpPublicTerraformSiteCompute(inputs.intent, inputs.versions, inputs.requestReason)
        : translateGcpTerraformSiteCompute(inputs.intent, inputs.versions, inputs.requestReason);
  const owner = {
    deploymentId: inputs.intent.deploymentName,
    engine: 'terraform',
    provider: 'gcp',
    account: inputs.intent.project,
    region: inputs.intent.region,
  };
  const deployment = {
    schemaVersion: 1,
    deploymentId: owner.deploymentId,
    engine: 'terraform',
    scope: { cloud: 'gcp', account: owner.account, region: owner.region },
    terraformVersion: inputs.versions.terraform,
    configuration: JSON.stringify(translated.configuration),
    providerLock: inputs.providerLock,
    backendIdentity: `local:${owner.deploymentId}`,
  };
  if (!resume && inputs.configurationVersion === 3) {
    if (!installedService?.bindGcpCaptureAccess || !inputs.intent.initialAccess || !inputs.intent.observer)
      throw new Error('Installed original campaign access preparation required before observer planning');
    await installedService.bindGcpCaptureAccess(owner, {
      schemaVersion: 1,
      platformContext: inputs.intent.platformContext,
      sshSourceCidr: inputs.intent.observer.sshSourceCidr,
      cePublicKey: inputs.intent.initialAccess.publicKey,
      observerPublicKey: inputs.intent.observer.publicKey,
      intentSha256: fingerprint(inputs.intent).slice(7),
    });
  }
  const store = await platform.storage(owner);
  const identity = {
    schemaVersion: 1,
    engine: 'terraform',
    platformContext: inputs.intent.platformContext,
    intentFingerprint: fingerprint(inputs.intent),
    intent: structuredClone(inputs.intent),
    configurationFingerprint: fingerprint(translated.configuration),
    providerLockSha256: digest,
    ...(inputs.requestReason !== undefined ? { requestReasonFingerprint: fingerprint(inputs.requestReason) } : {}),
  };
  if (resume) {
    const saved = await store.read('gcp-terraform-input-identity.json');
    if (fingerprint(saved) !== fingerprint(identity)) throw new Error('GCP Terraform resume input identity differs');
  } else {
    let prior;
    try {
      prior = await store.read('gcp-terraform-input-identity.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (prior !== undefined) throw new Error('Existing GCP Terraform deployment must resume');
    await store.write('gcp-terraform-input-identity.json', identity);
    await store.write('gcp-terraform-session-inputs.json', { schemaVersion: 1, inputs: structuredClone(inputs) });
  }
  const session = await (installedService ?? createCeTerraformService(async () => platform)).open(
    owner,
    deployment,
    await resolveGcpTerraformPreparationResume(store, owner.deploymentId, resume),
  );
  return withGcpCorporateFunding(
    session,
    store,
    makeExecApi(store.directory),
    inputs.intent.project,
    undefined,
    inputs.intent,
  );
}
async function resumeGcpTerraformSession(platform, intent, installedService) {
  if (intent.engine !== 'terraform') throw new Error('Terraform session cannot change owning engine');
  const store = await platform.storage({
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
  });
  const saved = await store.read('gcp-terraform-session-inputs.json');
  if (saved.schemaVersion !== 1 || !saved.inputs || fingerprint(saved.inputs.intent) !== fingerprint(intent))
    throw new Error('Persisted Terraform session inputs unavailable or changed');
  return openGcpTerraformSession(platform, saved.inputs, 'current', installedService);
}
var init_terraform_session = __esm(() => {
  init_service();
  init_shared();
  init_compute_plan();
  init_discovery();
  init_funding_session();
  init_observer_plan();
  init_terraform_preparation_resume();
  init_validation();
});

// plugins/gcloud/src/ce/terraform-public-runtime.ts
async function openPublicTerraformRuntime(platform, api, intent, signal, installedService) {
  intent = structuredClone(intent);
  validateIntent(intent);
  const currentArtifacts =
    intent.schemaVersion === 2 ? GCP_OBSERVER_TERRAFORM_ARTIFACTS : GCP_PUBLIC_TERRAFORM_ARTIFACTS;
  assertGcpSiteAccessProfile(intent);
  if (
    intent.engine !== 'terraform' ||
    !currentArtifacts ||
    currentArtifacts.configurationVersion !== (intent.schemaVersion === 2 ? 3 : 2)
  )
    throw new Error('Published creation identity provider qualification unavailable');
  const owner = {
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
  };
  if (intent.schemaVersion === 2) {
    if (!installedService?.bindGcpCaptureAccess || !intent.initialAccess || !intent.observer)
      throw new Error('Installed original campaign access required for observer deployment');
    await installedService.bindGcpCaptureAccess(owner, {
      schemaVersion: 1,
      platformContext: intent.platformContext,
      sshSourceCidr: intent.observer.sshSourceCidr,
      cePublicKey: intent.initialAccess.publicKey,
      observerPublicKey: intent.observer.publicKey,
      intentSha256: fingerprint(intent).slice(7),
    });
  }
  const store = await platform.storage(owner);
  let inputs;
  try {
    inputs = await store.read('gcp-terraform-session-inputs.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const artifacts = inputs ? resolveGcpTerraformArtifacts(inputs.inputs) : currentArtifacts;
  const requestReason = inputs ? inputs.inputs?.requestReason : createGcpTerraformRequestReason(intent);
  assertGcpTerraformRequestReason(requestReason, intent, artifacts.versions.google);
  const expected = {
    schemaVersion: 1,
    inputs: { ...artifacts, intent, requestReason },
  };
  if (inputs && fingerprint(inputs) !== fingerprint(expected))
    throw new Error('Public Terraform original packaged inputs differ');
  const session = inputs
    ? await resumeGcpTerraformSession(platform, intent, installedService)
    : await openGcpTerraformSession(platform, expected.inputs, false, installedService);
  try {
    if (!platform.gcpObservations) throw new Error('Scoped Terraform observations unavailable');
    const observations = await platform.gcpObservations(owner, intent.platformContext, signal);
    if (!observations.teardown || !observations.terraformEnvironment)
      throw new Error('Qualified Terraform runtime channels unavailable');
    const credentials = await observations.terraformEnvironment();
    const context = { schemaVersion: 1, contextHash: publicTerraformContextHash(intent, credentials.XCSH_API_URL) };
    let originalContext;
    try {
      originalContext = await store.read('gcp-tf-public-platform-context.json');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try {
        await store.read('gcp-tf-deploy-original-authorization.json');
        throw new Error('Original authorized public Terraform context receipt unavailable');
      } catch (authorizationError) {
        if (authorizationError.code !== 'ENOENT') throw authorizationError;
      }
      await store.write('gcp-tf-public-platform-context.json', context);
      originalContext = context;
    }
    if (fingerprint(originalContext) !== fingerprint(context))
      throw new Error('Original public Terraform context endpoint changed');
    const environment = await googleTerraformEnvironment(
      session,
      api,
      intent,
      { ...process.env, ...credentials },
      signal,
    );
    return {
      store,
      session,
      api,
      observePlatform: observations.teardown,
      environment,
    };
  } catch (error) {
    return withTerraformSession(session, async () => {
      throw error;
    });
  }
}
var init_terraform_public_runtime = __esm(() => {
  init_discovery();
  init_request_reason();
  init_site_access();
  init_terraform_context();
  init_terraform_google_environment();
  init_terraform_public_artifacts();
  init_terraform_session();
  init_validation();
});

// plugins/gcloud/src/tools/gcp-ce.ts
import { join as join39 } from 'node:path';

function result(tool, data, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    details: { tool, ...data },
    ...(isError ? { isError: true } : {}),
  };
}
async function platformService(pi) {
  const events = pi.events;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Shared Platform CE service unavailable')), 2000);
    events?.emit?.(CE_SERVICE_CHANNEL, {
      version: 2,
      resolve: (service) => {
        clearTimeout(timer);
        resolve(service);
      },
    });
  });
}
function createGcpCeTools(
  pi,
  makeApi = makeExecApi,
  contract = resolveGcpContract,
  getPlatform = () => platformService(pi),
  preflight = collectGcpLaunchPreflight,
  policy = readGcpCePolicy,
  terraformSession = async (platform, intent) =>
    resumeGcpTerraformSession(platform, intent, await requestGcpTerraformService(pi.events, undefined)),
  funding = collectCurrentGcpCorporateFunding,
  publicTerraformRuntime = async (platform, api, intent, signal) =>
    openPublicTerraformRuntime(platform, api, intent, signal, await requestGcpTerraformService(pi.events, signal)),
  initialPlanner,
  initialWorkflow,
) {
  const { Type } = pi.typebox;
  const definitions = [
    [
      'gcp_ce_access_prepare',
      'Prepare one original campaign-only CE and observer SSH key set before Terraform HA planning. Requires explicit Terraform engine, deployment, Platform context and one SSH source IPv4 /32. Returns public keys only; submits no cloud resources.',
    ],
    [
      'gcp_project_identity',
      'Describe an explicit Google Cloud (GCP/GCloud) project via gcloud projects describe: project ID, project number and lifecycle state. Does not change the active project or authenticate.',
    ],
    [
      'gcp_compute_discover',
      'Discover exact F5 images and licenses, billing, APIs, machines and quotas for an explicit project/region. Unknown prerequisites remain explicit.',
    ],
    [
      'gcp_marketplace_agreement',
      'Discover and qualify the pinned F5 image Marketplace consent. Save an exact agreement document review and accept programmatically with its approvedPlanHash. Unavailable API, prerequisite terms and ambiguous mappings remain explicit; this tool places no orders.',
    ],
    [
      'gcp_ce_inventory',
      'List cloud instances labeled for a CE deployment. Labels are candidate ownership only; platform registration, interface identity and traffic remain unknown.',
    ],
    [
      'gcp_ce_plan',
      'Review a single-node BYOL deployment or owning-engine teardown. Explicit initial-terraform-ha qualification reviews the exact three-node Terraform scope and 21 resources. Initial execution requires original capture and cleanup admission. Collects prerequisites server-side; without an operation, returns readiness.',
    ],
    [
      'gcp_ce_apply',
      'Apply or resume an exact reviewed deployment or owning-engine teardown with operation and approvedPlanHash. Explicit initial-terraform-ha executes the reviewed three-node scope with original capture and typed cleanup. Terraform inspects consumed submissions and requires a separate delete-only review for partial cleanup. Cloud creation does not imply registration, health or traffic.',
    ],
    [
      'gcp_ce_status',
      'Observe cloud instance provisioning for an explicit deployment without inferring F5 or traffic health.',
    ],
    [
      'gcp_ce_diagnose',
      'Report read-only cloud provisioning and separate unknown platform/interface/routing/traffic evidence. No packet collection or intrusive diagnostics.',
    ],
    ['gcp_ce_upgrade', 'Report GCP upgrade availability; upgrades require a reviewed plan and qualified F5 contract.'],
    ['gcp_ce_failover', 'Report GCP failover availability; no outage is induced without a qualified reviewed plan.'],
    [
      'gcp_ce_teardown',
      'Prepare an owning-engine teardown plan from exact deployment and identity ledgers; initial-terraform-ha uses the original 21-resource reviewed scope. Apply only with its approvedPlanHash; labels alone never authorize deletion.',
    ],
  ];
  return definitions.map(([tool, description]) => ({
    name: tool,
    label: tool.replaceAll('_', ' '),
    description,
    parameters: Type.Object({
      project: Type.String({ description: 'Explicit target project ID' }),
      region: Type.Optional(Type.String({ description: 'Explicit region; required for discovery and plan' })),
      deploymentName: Type.Optional(
        Type.String({ description: 'Exact deployment label; required for inventory/status/diagnose' }),
      ),
      platformContext: Type.Optional(
        Type.String({ description: 'Persisted F5 context; use with explicit region for ledger-bound status/diagnose' }),
      ),
      sshSourceCidr: Type.Optional(
        Type.String({ description: 'One canonical IPv4 /32 source for campaign observer SSH' }),
      ),
      engine: Type.Optional(
        Type.Union([Type.Literal('native'), Type.Literal('terraform')], {
          description: 'Owning engine; native is the conversational default',
        }),
      ),
      intent: Type.Optional(
        Type.Object(
          {
            engine: Type.Optional(Type.Union([Type.Literal('native'), Type.Literal('terraform')])),
          },
          {
            additionalProperties: true,
            description:
              'Required for readiness planning and deployment as a versioned JSON object; ledger-based teardown can omit it. The owning engine stays in intent.engine; deployment fields are validated by the selected operation.',
          },
        ),
      ),
      operation: Type.Optional(
        Type.Union(
          GCP_CE_OPERATIONS.map((operation) => Type.Literal(operation)),
          {
            description: 'Explicit owning-engine operation; unqualified mappings refuse before cloud access',
          },
        ),
      ),
      qualification: Type.Optional(
        Type.Literal('initial-terraform-ha', {
          description:
            'Use the exact three-node Terraform initial qualification for reviewed deployment or typed cleanup with separate approval.',
        }),
      ),
      approvedPlanHash: Type.Optional(
        Type.String({
          description: 'Exact SHA-256 of the saved deployment, teardown or agreement plan approved for execution',
        }),
      ),
      agreement: Type.Optional(
        Type.String({
          description: 'Exact Google Marketplace agreement resource, if automatic mapping is unavailable',
        }),
      ),
      agreementDocument: Type.Optional(
        Type.String({ description: 'Exact versioned document beneath that agreement; server validation is required' }),
      ),
      enableMarketplaceApi: Type.Optional(
        Type.Boolean({
          description:
            'Explicitly request enabling the scoped Consumer Procurement API prerequisite before consent qualification',
        }),
      ),
    }),
    async execute(_id, params, signal, _update, ctx) {
      let mutationAttempted = false;
      try {
        validateScope(params.project, params.region);
        if (params.engine !== undefined && !['native', 'terraform'].includes(params.engine))
          throw new Error('Invalid owning engine');
        const requestedEngine = params.engine ?? 'native';
        const owningEngine = params.intent?.engine;
        if ((owningEngine === 'native' || owningEngine === 'terraform') && owningEngine !== requestedEngine) {
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'owning_engine_mismatch',
              requestedEngine,
              owningEngine,
              required: ['Select the owning deployment engine'],
              cloudReadAttempted: false,
              mutationAttempted: false,
            },
            true,
          );
        }
        if (signal?.aborted) throw new Error('Operation cancelled');
        if (params.qualification !== undefined && params.qualification !== 'initial-terraform-ha')
          throw new Error('Invalid initial qualification selector');
        if (params.operation && !GCP_CE_OPERATIONS.includes(params.operation))
          throw new Error('Invalid lifecycle operation');
        const requestedOperation =
          tool === 'gcp_ce_upgrade' ? 'upgrade' : tool === 'gcp_ce_failover' ? 'failover' : params.operation;
        if (
          ['gcp_ce_plan', 'gcp_ce_apply', 'gcp_ce_upgrade', 'gcp_ce_failover'].includes(tool) &&
          requestedOperation &&
          !['deploy', 'teardown'].includes(requestedOperation)
        ) {
          if (
            params.intent &&
            (params.intent.operation !== requestedOperation ||
              params.intent.engine !== (params.engine ?? 'native') ||
              params.intent.project !== params.project ||
              params.intent.region !== params.region)
          )
            throw new Error('Operation intent scope differs');
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'gcp_operation_not_qualified',
              operation: requestedOperation,
              engine: requestedEngine,
              ...(requestedEngine === 'terraform' ? { terraformReadiness: 'not_checked' } : {}),
              mutationAttempted: false,
              required: [
                `qualified GCP ${requestedOperation} mapping and consumer admission`,
                'reviewed owning-engine plan',
                'original resource identity and restoration evidence',
                ...(requestedOperation === 'upgrade' ? ['current supported software and OS upgrade targets'] : []),
                ...(['repair', 'failover'].includes(requestedOperation)
                  ? ['content-verified recovery within 120 seconds from the required command or disruption start']
                  : []),
                ...(requestedEngine === 'terraform' ? TERRAFORM_PREREQUISITES : []),
              ],
            },
            true,
          );
        }
        if (
          (tool === 'gcp_ce_plan' && (params.operation === undefined || params.operation === 'deploy')) ||
          (tool === 'gcp_ce_apply' && params.operation === 'deploy')
        ) {
          const inspected = inspectGcpCeIntentInput(params.intent);
          const inputIssues = [
            ...(!params.region ? [{ field: 'region', requirement: 'required' }] : []),
            ...inspected.issues,
          ];
          if (inputIssues.length) {
            const absent = params.intent === undefined || params.intent === null;
            return result(
              tool,
              {
                schemaVersion: 2,
                availability: 'unavailable',
                reason: absent
                  ? 'gcp_ce_intent_required'
                  : inputIssues.some(({ requirement }) => requirement === 'object' || requirement === 'array')
                    ? 'gcp_ce_intent_invalid'
                    : 'gcp_ce_intent_incomplete',
                engine: requestedEngine,
                ...(requestedEngine === 'terraform' ? { terraformReadiness: 'not_checked' } : {}),
                requiredFields: absent
                  ? [
                      ...(!params.region ? ['region'] : []),
                      ...GCP_CE_REQUIRED_INTENT_FIELDS.map((field) => `intent.${field}`),
                    ]
                  : inputIssues.map(({ field }) => field),
                inputIssues,
                inputIssuesTruncated: inspected.truncated,
                required: [
                  'Provide a schema-v1 or schema-v2 CE intent with explicit site/node, image/license and network identities',
                  'Use the selected engine and matching explicit project and region',
                  ...(requestedEngine === 'terraform' ? TERRAFORM_PREREQUISITES : []),
                ],
                cloudReadAttempted: false,
                mutationAttempted: false,
              },
              true,
            );
          }
        }
        if (params.qualification === 'initial-terraform-ha') {
          const requiredFields = ['intent', 'region', 'deploymentName', 'platformContext'].filter(
            (field) => !params[field],
          );
          if (requiredFields.length)
            return result(
              tool,
              {
                schemaVersion: 2,
                availability: 'unavailable',
                reason: 'initial_request_scope_required',
                engine: requestedEngine,
                requiredFields,
                required: ['Provide the retained original initial deployment intent and matching scope'],
                cloudReadAttempted: false,
                mutationAttempted: false,
              },
              true,
            );
          if (!params.intent) throw new Error('Original initial request intent required');
          if (params.engine !== 'terraform' || params.intent.engine !== 'terraform')
            throw new Error('Initial qualification requires explicitly selecting Terraform');
          assertInitialGcpQualificationScope(params.intent);
          if (
            params.project !== params.intent.project ||
            params.region !== params.intent.region ||
            params.deploymentName !== params.intent.deploymentName ||
            params.platformContext !== params.intent.platformContext
          )
            throw new Error('Original initial request scope differs');
          const deploymentPlan =
            tool === 'gcp_ce_plan' && params.operation === 'deploy' && params.approvedPlanHash === undefined;
          if (!deploymentPlan) {
            const phase =
              tool === 'gcp_ce_apply' && params.operation === 'deploy'
                ? 'apply'
                : tool === 'gcp_ce_plan' && params.operation === 'teardown' && params.approvedPlanHash === undefined
                  ? 'cleanup-plan'
                  : ['gcp_ce_apply', 'gcp_ce_teardown'].includes(tool) && params.operation === 'teardown'
                    ? 'cleanup-apply'
                    : undefined;
            if (!phase) throw new Error('Unsupported initial qualification tool operation');
            if (phase !== 'cleanup-plan' && !/^sha256:[a-f0-9]{64}$/.test(params.approvedPlanHash ?? ''))
              return result(
                tool,
                {
                  schemaVersion: 2,
                  availability: 'unavailable',
                  reason: 'initial_plan_approval_required',
                  engine: 'terraform',
                  required: [
                    'approvedPlanHash from the exact reviewed initial plan',
                    phase === 'apply'
                      ? 'Review deployment with gcp_ce_plan operation=deploy qualification=initial-terraform-ha'
                      : 'Review cleanup with gcp_ce_plan operation=teardown qualification=initial-terraform-ha',
                  ],
                  cloudReadAttempted: false,
                  mutationAttempted: false,
                },
                true,
              );
            let selected, selectedApi;
            const platform = () => (selected ??= getPlatform()),
              api = () => (selectedApi ??= makeApi(ctx.cwd));
            const workflow =
              initialWorkflow ??
              createInitialGcpQualificationWorkflow({
                platform,
                api,
                terraform: (initialSignal) => requestGcpTerraformService(pi.events, initialSignal),
                sources: async () => createGcpDeploymentSources(await platform(), api()),
                runtime: async (intent, initialSignal) =>
                  openPublicTerraformRuntime(
                    await platform(),
                    api(),
                    intent,
                    initialSignal,
                    await requestGcpTerraformService(pi.events, initialSignal),
                  ),
                onApplyRequested: () => {
                  mutationAttempted = true;
                },
              });
            try {
              const output = await workflow(
                {
                  phase,
                  project: params.project,
                  region: params.region,
                  deploymentName: params.deploymentName,
                  platformContext: params.platformContext,
                  engine: params.engine,
                  intent: params.intent,
                  approvedPlanHash: params.approvedPlanHash,
                },
                signal,
              );
              return result(tool, { qualification: 'initial-terraform-ha', engine: 'terraform', ...output });
            } catch (error) {
              if (error instanceof InitialGcpWorkflowUnavailable)
                return result(
                  tool,
                  {
                    availability: 'unavailable',
                    reason: 'initial_qualification_execution_unavailable',
                    engine: 'terraform',
                    mutationAttempted,
                    required: error.required,
                  },
                  true,
                );
              throw error;
            }
          }
          let selectedPlatform;
          let selectedApi;
          const initialPlatform = () => (selectedPlatform ??= getPlatform());
          const initialApi = () => (selectedApi ??= makeApi(ctx.cwd));
          const planner =
            initialPlanner ??
            createInitialGcpQualificationPlanner({
              sources: async () => createGcpDeploymentSources(await initialPlatform(), initialApi()),
              runtime: async (intent, initialSignal) => {
                const installed = await requestGcpTerraformService(pi.events, initialSignal);
                if (!installed.bindGcpCaptureAccess) throw new GcpTerraformSetupRequired();
                return openPublicTerraformRuntime(
                  await initialPlatform(),
                  initialApi(),
                  intent,
                  initialSignal,
                  installed,
                );
              },
            });
          const reviewed = await planner(
            {
              project: params.project,
              region: params.region,
              deploymentName: params.deploymentName,
              platformContext: params.platformContext,
              engine: params.engine,
              intent: params.intent,
            },
            signal,
          );
          return result(tool, {
            qualification: 'initial-terraform-ha',
            availability: 'initial-review-required',
            engine: 'terraform',
            plan: reviewed.review,
            reviewSourceSha256: reviewed.record.binding.sha256,
            executionSubmitted: false,
            publicationQualified: false,
          });
        }
        const api = makeApi(ctx.cwd);
        if (tool === 'gcp_ce_access_prepare') {
          if (
            params.engine !== 'terraform' ||
            !params.region ||
            !params.deploymentName ||
            !params.platformContext ||
            !params.sshSourceCidr ||
            params.operation ||
            params.approvedPlanHash ||
            params.intent
          )
            throw new Error('Explicit pre-plan GCP Terraform campaign access scope required');
          const service = await requestGcpTerraformService(pi.events, signal);
          if (!service.prepareGcpCaptureAccess) throw new GcpTerraformSetupRequired();
          const access = await service.prepareGcpCaptureAccess(
            {
              deploymentId: params.deploymentName,
              provider: 'gcp',
              engine: 'terraform',
              account: params.project,
              region: params.region,
            },
            { platformContext: params.platformContext, sshSourceCidr: params.sshSourceCidr },
          );
          if (
            access?.schemaVersion !== 1 ||
            Object.keys(access).sort().join(',') !== 'cePublicKey,observerPublicKey,schemaVersion' ||
            access.cePublicKey === access.observerPublicKey
          )
            throw new Error('Original campaign public access result differs');
          for (const publicKey of [access.cePublicKey, access.observerPublicKey])
            validateGcpSiteAccess({ schemaVersion: 1, profile: 'site-ssh-sli', publicKey });
          return result(tool, {
            availability: 'campaign-access-prepared',
            cloudSubmission: false,
            mutationAttempted: false,
            initialAccess: { schemaVersion: 1, profile: 'site-ssh-sli', publicKey: access.cePublicKey },
            observer: {
              schemaVersion: 1,
              profile: 'original-ha-observer',
              publicKey: access.observerPublicKey,
              sshSourceCidr: params.sshSourceCidr,
            },
          });
        }
        if (['gcp_ce_plan', 'gcp_ce_apply'].includes(tool) && params.operation === 'deploy') {
          const intent = params.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.engine !== (params.engine ?? 'native') ||
            intent.operation !== 'deploy' ||
            (params.deploymentName !== undefined && params.deploymentName !== intent.deploymentName) ||
            (params.platformContext !== undefined && params.platformContext !== intent.platformContext)
          )
            throw new Error('Explicit deployment intent scope required');
          validateIntent(intent);
          assertGcpSiteAccessProfile(intent);
          if (tool === 'gcp_ce_plan' && params.approvedPlanHash)
            throw new Error('Planning tool cannot apply authorization');
          if (tool === 'gcp_ce_apply' && !params.approvedPlanHash)
            throw new Error('Exact reviewed deployment hash required');
          const platform = await getPlatform();
          const sources = createGcpDeploymentSources(platform, api);
          sources.contract = (signal) => contract(undefined, signal);
          sources.policy = policy;
          sources.preflight = (intent, signal) =>
            preflight(intent, createGcpPreflightPort(api, intent.project), signal);
          sources.funding = (intent, signal) => funding(api, intent.project, signal);
          if (intent.engine === 'terraform') {
            const runtime = await publicTerraformRuntime(platform, api, intent, signal);
            return await withTerraformSession(runtime.session, async () => {
              if (tool === 'gcp_ce_plan') {
                const plan = await planPublicTerraformDeployment(runtime, platform, intent, sources, signal);
                return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
              }
              const evidence = await applyPublicTerraformDeployment(
                runtime,
                platform,
                intent,
                params.approvedPlanHash,
                sources,
                signal,
                () => {
                  mutationAttempted = true;
                },
              );
              return result(
                tool,
                { availability: 'terraform-deployment', ...evidence, mutationAttempted },
                evidence.state === 'reconciliation-required',
              );
            });
          }
          if (tool === 'gcp_ce_apply') {
            const evidence = await applyGcpDeploymentReview(
              platform,
              api,
              intent,
              params.approvedPlanHash,
              sources,
              signal,
              () => {
                mutationAttempted = true;
              },
            );
            return result(tool, { availability: 'native-deployment', ...evidence, mutationAttempted });
          }
          const plan = await planGcpDeploymentReview(platform, api, intent, sources, signal);
          return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
        }
        if (tool === 'gcp_marketplace_agreement') {
          const intent = params.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.engine !== (params.engine ?? 'native')
          )
            throw new Error('Explicit Marketplace intent scope required');
          validateIntent(intent);
          if (!!params.agreement !== !!params.agreementDocument)
            throw new Error('Both agreement and document references required');
          const platform = await getPlatform();
          const store = await platform.storage({
            deploymentId: intent.deploymentName,
            provider: 'gcp',
            engine: intent.engine,
            account: intent.project,
            region: intent.region,
          });
          const port = createGcpMarketplacePort(
            api,
            intent,
            params.agreement && params.agreementDocument
              ? { agreement: params.agreement, agreementDocument: params.agreementDocument }
              : undefined,
            undefined,
            signal,
          );
          const release = await acquireProcessLock(join39(store.directory, '.gcp-deployment-lock'));
          try {
            if (params.enableMarketplaceApi) await enableGcpMarketplaceApi(api, intent.project, signal);
            if (intent.image.name.endsWith('-byol') && !params.agreement) {
              const currentFunding = await funding(api, intent.project, signal);
              const source = {
                query: createGcpPreflightPort(api, intent.project).query,
                document: fetchGcpByolDocument,
              };
              if (params.approvedPlanHash) {
                const authorization = await authorizeGcpByolTerms(
                  intent,
                  source,
                  currentFunding,
                  store,
                  params.approvedPlanHash,
                  signal,
                );
                return result(tool, { availability: 'byol-terms-authorized', authorization, mutationAttempted: false });
              }
              const plan = await planGcpByolTerms(intent, source, currentFunding, store, signal);
              return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
            }
            if (params.approvedPlanHash) {
              const receipt = await applyGcpMarketplaceAcceptance(port, store, params.approvedPlanHash, () => {
                mutationAttempted = true;
              });
              return result(tool, { availability: 'accepted', receipt, mutationAttempted });
            }
            const plan = await planGcpMarketplaceAcceptance(port, store);
            return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
          } finally {
            await release();
          }
        }
        if (
          (tool === 'gcp_ce_teardown' && params.deploymentName) ||
          (['gcp_ce_plan', 'gcp_ce_apply'].includes(tool) && params.operation === 'teardown')
        ) {
          if (tool === 'gcp_ce_plan' && params.approvedPlanHash)
            throw new Error('Planning tool cannot apply teardown authorization');
          const engine = params.engine ?? 'native';
          if (
            !params.region ||
            !params.deploymentName ||
            !/^[a-z][a-z0-9-]{0,62}$/.test(params.deploymentName) ||
            !params.platformContext ||
            !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(params.platformContext)
          )
            throw new Error('Explicit persisted teardown scope required');
          const platform = await getPlatform();
          const store = await platform.storage({
            deploymentId: params.deploymentName,
            provider: 'gcp',
            engine,
            account: params.project,
            region: params.region,
          });
          const saved = await store.read(
            engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
          );
          const intent = saved.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.deploymentName !== params.deploymentName ||
            intent.platformContext !== params.platformContext ||
            intent.engine !== engine
          )
            throw new Error('Persisted teardown intent differs');
          const boundary = await contract(undefined, signal);
          const receipt = await policy();
          if (engine === 'terraform') {
            if (!platform.gcpObservations) throw new Error('Scoped Terraform Platform observations unavailable');
            const observations = await platform.gcpObservations(
              {
                deploymentId: intent.deploymentName,
                provider: 'gcp',
                engine,
                account: intent.project,
                region: intent.region,
              },
              intent.platformContext,
              signal,
            );
            const observeTeardown = observations.teardown?.bind(observations);
            const readEnvironment = observations.terraformEnvironment?.bind(observations);
            if (!observeTeardown || !readEnvironment)
              throw new Error('Qualified Terraform teardown channels unavailable');
            const session = await terraformSession(platform, intent);
            return await withTerraformSession(session, async () => {
              const credentials = await readEnvironment();
              const environment = await googleTerraformEnvironment(
                session,
                api,
                intent,
                { ...process.env, ...credentials },
                signal,
              );
              const runtime = {
                store,
                session,
                api,
                observePlatform: observeTeardown,
                environment,
              };
              let storedInputs;
              try {
                storedInputs = await store.read('gcp-terraform-session-inputs.json');
              } catch (error) {
                if (error.code !== 'ENOENT') throw error;
              }
              if (
                storedInputs?.inputs?.configurationVersion === 2 ||
                storedInputs?.inputs?.configurationVersion === 3
              ) {
                if (params.approvedPlanHash) {
                  const evidence = await applyPublicTerraformTeardown(
                    runtime,
                    intent,
                    boundary,
                    receipt,
                    params.approvedPlanHash,
                    signal,
                    () => {
                      mutationAttempted = true;
                    },
                  );
                  return result(
                    tool,
                    { availability: 'terraform-teardown', ...evidence, mutationAttempted },
                    evidence.state === 'reconciliation-required',
                  );
                }
                if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed Terraform cleanup hash required');
                const plan = await planPublicTerraformTeardown(runtime, intent, boundary, receipt, signal);
                return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
              }
              if (params.approvedPlanHash) {
                const evidence = await applyGcpTerraformTeardown(
                  runtime,
                  intent,
                  boundary,
                  receipt,
                  params.approvedPlanHash,
                  signal,
                  () => {
                    mutationAttempted = true;
                  },
                );
                return result(tool, { availability: 'candidate-terraform-teardown', ...evidence, mutationAttempted });
              }
              if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed Terraform hash required');
              const plan = await planGcpTerraformTeardown(runtime, intent, boundary, receipt, signal);
              return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
            });
          }
          if (params.approvedPlanHash) {
            const evidence = await applyGcpDeploymentTeardown(
              platform,
              api,
              intent,
              params.approvedPlanHash,
              boundary,
              receipt,
              signal,
              () => {
                mutationAttempted = true;
              },
            );
            return result(tool, {
              availability: 'supported-native-teardown',
              ...evidence,
              mutationAttempted,
            });
          }
          if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed hash required');
          const plan = await planGcpDeploymentTeardown(platform, api, intent, boundary, receipt, signal);
          return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
        }
        if (tool === 'gcp_project_identity') {
          const raw = await execGcloudJson(
            api,
            ['projects', 'describe', params.project, `--project=${params.project}`],
            signal,
          );
          if (raw.projectId !== params.project || !/^\d+$/.test(raw.projectNumber ?? ''))
            throw new Error('Project identity mismatch');
          return result(tool, {
            project: raw.projectId,
            projectNumber: raw.projectNumber,
            lifecycleState: raw.lifecycleState,
          });
        }
        if (['gcp_compute_discover', 'gcp_ce_plan'].includes(tool)) {
          if (!params.region) throw new Error('Explicit region required');
          if (
            tool === 'gcp_ce_plan' &&
            (!params.intent ||
              params.intent.project !== params.project ||
              params.intent.region !== params.region ||
              params.intent.engine !== (params.engine ?? 'native'))
          )
            throw new Error('Intent scope/owning engine mismatch');
          if (tool === 'gcp_ce_plan') validateIntent(params.intent);
          const discovery = await discoverGcp(api, params.project, params.region, signal);
          if (tool === 'gcp_compute_discover') return result(tool, { discovery });
          const boundary = await contract(undefined, signal);
          const policyReceipt = await policy();
          const intent = params.intent;
          const profileSupported = supportsGcpLaunchPreflight(intent);
          const prerequisites = profileSupported
            ? await preflight(intent, createGcpPreflightPort(api, params.project), signal)
            : undefined;
          let fundingReceipt;
          try {
            fundingReceipt = await funding(api, intent.project, signal);
          } catch {
            signal?.throwIfAborted();
          }
          let byolAuthorization;
          if (fundingReceipt && intent.image.name.endsWith('-byol')) {
            try {
              const platform = await getPlatform();
              const store = await platform.storage({
                deploymentId: intent.deploymentName,
                provider: 'gcp',
                engine: intent.engine,
                account: intent.project,
                region: intent.region,
              });
              byolAuthorization = await assertGcpByolAuthorization(
                intent,
                { query: createGcpPreflightPort(api, intent.project).query, document: fetchGcpByolDocument },
                fundingReceipt,
                store,
                signal,
              );
            } catch {
              signal?.throwIfAborted();
            }
          }
          const plan = planGcpCe(
            intent,
            discovery,
            Date.now(),
            policyReceipt,
            prerequisites,
            fundingReceipt,
            byolAuthorization,
          );
          return result(tool, { availability: 'unavailable', boundary, plan });
        }
        if (['gcp_ce_inventory', 'gcp_ce_status', 'gcp_ce_diagnose'].includes(tool)) {
          if (!params.deploymentName || !/^[a-z][a-z0-9-]{0,62}$/.test(params.deploymentName))
            throw new Error('Exact deployment name required');
          if (['gcp_ce_status', 'gcp_ce_diagnose'].includes(tool) && params.platformContext) {
            if (!params.region || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(params.platformContext))
              throw new Error('Explicit region and persisted platform context required');
            const platform = await getPlatform();
            if (!platform.gcpObservations) throw new Error('Shared GCP observations unavailable');
            const owner = {
              deploymentId: params.deploymentName,
              provider: 'gcp',
              engine: params.engine ?? 'native',
              account: params.project,
              region: params.region,
            };
            const store = await platform.storage(owner);
            const saved = await store.read(
              owner.engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
            );
            if (
              !saved?.intent ||
              saved.platformContext !== params.platformContext ||
              saved.intent.platformContext !== params.platformContext ||
              saved.intent.engine !== owner.engine ||
              saved.intent.project !== params.project ||
              saved.intent.region !== params.region ||
              saved.intent.deploymentName !== params.deploymentName
            )
              throw new Error('Persisted deployment intent/context differs');
            const observations = await platform.gcpObservations(owner, params.platformContext, signal);
            const evidence = await observeGcpOwnedDeployment(
              store,
              saved.intent,
              (node, zone) => ({
                cloud: () =>
                  execGcloudJson(
                    api,
                    [
                      'compute',
                      'instances',
                      'describe',
                      node,
                      `--project=${params.project}`,
                      `--zone=${zone}`,
                      '--format=json(id,name,zone,status,networkInterfaces)',
                    ],
                    signal,
                  ),
                ...observations,
              }),
              signal,
            );
            return result(tool, { availability: 'read-only', evidence, mutationAttempted: false });
          }
          const raw = await execGcloudJson(api, inventoryArgs(params.project, params.deploymentName), signal);
          if (!Array.isArray(raw)) throw new Error('Malformed inventory');
          const instances = raw
            .filter((r) => r.labels?.['xcsh-deployment'] === params.deploymentName)
            .map((r) => ({
              id: r.id,
              name: r.name,
              zone: r.zone,
              status: r.status,
              ownership: 'candidate-label-only',
            }));
          return result(tool, {
            schemaVersion: 1,
            project: params.project,
            deploymentName: params.deploymentName,
            observedAt: new Date().toISOString(),
            instances,
            cloudProvisioning: 'observed',
            ...UNKNOWN,
            absence: 'not-established',
            owningEngine: 'not-established',
          });
        }
        const boundary = await contract(undefined, signal);
        return result(
          tool,
          {
            availability: 'unavailable',
            reason: boundary.reason,
            boundary,
            engine: params.engine ?? 'native',
            mutationAttempted: false,
            required: [
              'qualified GCP API/policy mappings',
              'shared Platform CE runtime',
              'owning-engine deployment ledger',
              ...(params.engine === 'terraform' ? ['shared Terraform GCP runner'] : []),
            ],
          },
          true,
        );
      } catch (error) {
        signal?.throwIfAborted();
        if (
          tool === 'gcp_ce_plan' &&
          params.qualification === 'initial-terraform-ha' &&
          !mutationAttempted &&
          error instanceof InitialGcpPlanUnavailable &&
          Object.hasOwn(INITIAL_GCP_PLAN_GUIDANCE, error.stage)
        )
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: error.code,
              stage: error.stage,
              engine: 'terraform',
              required: [...INITIAL_GCP_PLAN_GUIDANCE[error.stage]],
              executionSubmitted: false,
              mutationAttempted: false,
            },
            true,
          );
        if (!mutationAttempted && error instanceof GcpSiteAccessMappingUnavailable)
          return result(
            tool,
            {
              availability: 'unavailable',
              reason: 'gcp_site_access_mapping_unavailable',
              engine: params.engine ?? 'native',
              profile: 'site-ssh-sli',
              required: [
                'two-interface external-IP Terraform HA profile',
                'verified published XC Site admin key and SLI local-service mapping',
              ],
              mutationAttempted: false,
            },
            true,
          );
        const preparationFailure = error;
        const wireStage =
          error instanceof Error
            ? /^gcp_capture_access_preparation_unavailable:(runtime|ssh-clients|platform-service|storage|keys)$/.exec(
                error.message,
              )?.[1]
            : undefined;
        const preparationStage =
          preparationFailure?.code === 'gcp_capture_access_preparation_unavailable'
            ? preparationFailure.stage
            : wireStage;
        if (tool === 'gcp_ce_access_prepare' && GCP_CAPTURE_PREPARATION_STAGES.includes(preparationStage)) {
          const stage = preparationStage;
          const required =
            stage === 'runtime' || stage === 'ssh-clients'
              ? [
                  'xcsh plugin setup terraform',
                  stage === 'runtime'
                    ? 'verified original observer runtime'
                    : 'verified original SSH client installation',
                ]
              : stage === 'platform-service'
                ? [
                    'installed and enabled Platform CE service v2',
                    'xcsh plugin install platform',
                    'xcsh plugin setup platform',
                  ]
                : stage === 'storage'
                  ? ['owned private deployment storage for the exact original project, region and engine']
                  : ['original campaign key preparation; preserve partial keys and diagnose without recreation'];
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'gcp_capture_access_preparation_unavailable',
              stage,
              engine: 'terraform',
              required,
              cloudSubmission: false,
              mutationAttempted: false,
            },
            true,
          );
        }
        const gcloudErrorType = error instanceof GcloudExecError ? detectErrorType(error) : undefined;
        const gcloudReason =
          gcloudErrorType === 'auth_required'
            ? 'gcloud_authentication_required'
            : gcloudErrorType === 'session_expired'
              ? 'gcloud_session_expired'
              : gcloudErrorType === 'permission_denied'
                ? 'gcloud_permission_denied'
                : gcloudErrorType === 'not_found'
                  ? 'gcloud_resource_not_found'
                  : undefined;
        return result(
          tool,
          {
            availability: 'unavailable',
            reason: mutationAttempted
              ? tool === 'gcp_marketplace_agreement'
                ? 'consent_requires_reconciliation'
                : params.operation === 'deploy'
                  ? 'deployment_requires_reconciliation'
                  : 'teardown_requires_reconciliation'
              : error instanceof GcpTerraformSetupRequired
                ? 'terraform_setup_required'
                : error instanceof GcpMarketplaceUnavailable
                  ? error.reason
                  : (gcloudReason ?? 'validation_or_read_failed'),
            mutationAttempted,
            ...(error instanceof GcpTerraformSetupRequired
              ? {
                  engine: 'terraform',
                  required: TERRAFORM_PREREQUISITES,
                }
              : {}),
            ...(gcloudErrorType ? { errorType: gcloudErrorType } : {}),
            ...(!mutationAttempted && (gcloudErrorType === 'auth_required' || gcloudErrorType === 'session_expired')
              ? { required: ['xcsh plugin setup gcloud'] }
              : {}),
            ...(error instanceof GcpMarketplaceUnavailable ? gcpMarketplacePrerequisiteGuidance(error.reason) : {}),
          },
          true,
        );
      }
    },
  }));
}
var TERRAFORM_PREREQUISITES, UNKNOWN;
var init_gcp_ce = __esm(() => {
  init_process_lock();
  init_service2();
  init_installed_access_preparation();
  init_byol_terms();
  init_contract();
  init_corporate_funding();
  init_deployment_review();
  init_deployment_teardown();
  init_discovery();
  init_initial_plan_diagnostics();
  init_initial_qualification();
  init_initial_qualification_planner();
  init_initial_qualification_workflow();
  init_intent_input();
  init_marketplace_agreement();
  init_marketplace_port();
  init_owned_status();
  init_planner();
  init_policy();
  init_preflight();
  init_preflight_port();
  init_runtime_prerequisites();
  init_site_access();
  init_terraform_google_environment();
  init_terraform_public();
  init_terraform_public_runtime();
  init_terraform_public_teardown();
  init_terraform_session();
  init_terraform_teardown();
  init_types2();
  init_validation();
  init_exec();
  init_shared();
  TERRAFORM_PREREQUISITES = [
    'xcsh plugin install terraform',
    'xcsh plugin setup terraform',
    'shared Terraform GCP runner',
  ];
  UNKNOWN = {
    registration: 'unknown',
    physicalInterfaceIdentity: 'unknown',
    platformHealth: 'unknown',
    routing: 'unknown',
    applicationTraffic: 'unknown',
  };
});

// plugins/gcloud/src/presentation.ts
init_gcloud_exec_guard();
var record = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {});
var rows = (v) => Array.isArray(v) && v.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x));
var fields = (values, title) => ({
  kind: 'fields',
  title,
  values,
  previewFields: 'all',
});
var labels = new Map([
  ['projectId', 'Project ID'],
  ['projectNumber', 'Project number'],
  ['lifecycleState', 'Lifecycle state'],
  ['name', 'Name'],
  ['zone', 'Zone'],
  ['machineType', 'Machine type'],
  ['status', 'Status'],
  ['internalIp', 'Internal IP'],
  ['externalIp', 'External IP'],
  ['location', 'Location'],
  ['storageClass', 'Storage class'],
  ['created', 'Created'],
  ['ownership', 'Ownership evidence'],
]);
function argv(name, args) {
  switch (name) {
    case 'gcloud_config_list':
      return ['gcloud', ...jsonArgs(['config', 'list'])];
    case 'gcloud_projects_list':
      return ['gcloud', ...jsonArgs(listArgs('projects', args))];
    case 'gcloud_compute_instances_list':
      return ['gcloud', ...jsonArgs(listArgs('instances', args))];
    case 'gcloud_storage_buckets_list':
      return ['gcloud', ...jsonArgs(listArgs('buckets', args))];
    case 'gcloud_help':
      return ['gcloud', ...helpArgs(typeof args.command_path === 'string' ? args.command_path : undefined)];
    case 'gcloud_exec':
      return Array.isArray(args.args) && args.args.every((x) => typeof x === 'string')
        ? ['gcloud', ...buildGcloudArgs(args.args)]
        : undefined;
    case 'gcp_project_identity':
      return typeof args.project === 'string'
        ? ['gcloud', ...jsonArgs(['projects', 'describe', args.project, `--project=${args.project}`])]
        : undefined;
    case 'gcp_ce_inventory':
    case 'gcp_ce_status':
    case 'gcp_ce_diagnose':
      return typeof args.project === 'string' && typeof args.deploymentName === 'string'
        ? ['gcloud', ...jsonArgs(inventoryArgs(args.project, args.deploymentName))]
        : undefined;
  }
}
function presentTool(tool, p) {
  const prefix = (args) => {
    const command = argv(tool.name, args);
    const scope = Object.fromEntries(
      Object.entries(args).filter(([key]) =>
        ['project', 'region', 'zone', 'filter', 'limit', 'deploymentName', 'engine'].includes(key),
      ),
    );
    return [
      ...(command ? [p.command(command)] : []),
      fields(
        {
          ...scope,
          Coverage: 'Returned cloud data does not establish platform, interface, routing or application health.',
        },
        'Scope',
      ),
    ];
  };
  return p.withPresentation(tool, {
    call: (input, options) => ({
      sections: options.expanded ? p.data(record(input)) : prefix(record(input)),
    }),
    result: (result, options, input) => {
      const details = record(result.details),
        base = prefix(record(input));
      const texts = result.content
        .filter((b) => b.type === 'text')
        .map((b) => ({
          kind: 'code',
          title: result.isError ? 'Complete corrective guidance' : 'CLI evidence',
          text: b.text ?? '',
        }));
      if (result.isError) return { summary: 'Google Cloud operation failed', sections: [...base, ...texts] };
      const collection = {
        gcloud_projects_list: 'projects',
        gcloud_compute_instances_list: 'instances',
        gcloud_storage_buckets_list: 'buckets',
        gcp_ce_inventory: 'instances',
        gcp_ce_status: 'instances',
        gcp_ce_diagnose: 'instances',
      }[tool.name];
      if (collection && rows(details[collection])) {
        const items = details[collection],
          { [collection]: _items, ...metadata } = details;
        const keys = [...new Set(items.flatMap((row) => Object.keys(row)))];
        return {
          expandedEvidence: 'provided',
          sections: [
            ...base,
            fields({ 'Returned rows': items.length }, 'Results'),
            {
              ...p.table(
                items,
                keys.map((key) => ({ key, label: labels.get(key) ?? key })),
                collection,
              ),
              previewRows: 12,
            },
            ...(tool.name.startsWith('gcp_')
              ? [fields(metadata, 'Coverage and health boundaries')]
              : p.data(metadata, 'Coverage and metadata')),
          ],
          warnings: options.isPartial ? ['Partial result; execution has not completed.'] : [],
        };
      }
      if (tool.name === 'gcloud_config_list' && Object.keys(record(details.config)).length)
        return {
          expandedEvidence: 'provided',
          sections: [
            ...base,
            fields(record(details.config), 'Configuration identity'),
            ...p.data(
              Object.fromEntries(Object.entries(details).filter(([key]) => !['config', 'tool'].includes(key))),
              'Metadata',
            ),
          ],
        };
      if (
        tool.name === 'gcp_project_identity' &&
        typeof details.project === 'string' &&
        typeof details.projectNumber === 'string'
      )
        return { expandedEvidence: 'provided', sections: [...base, fields(details, 'Project identity')] };
      const discovery = record(details.discovery);
      if (
        tool.name === 'gcp_compute_discover' &&
        discovery.schemaVersion === 1 &&
        typeof discovery.project === 'string' &&
        rows(discovery.images) &&
        rows(discovery.machineTypes) &&
        rows(discovery.quotas) &&
        Array.isArray(discovery.enabledApis) &&
        Array.isArray(discovery.receipts) &&
        Object.keys(record(discovery.checks)).length
      ) {
        const summary = fields(
          {
            Project: discovery.project,
            Region: discovery.region,
            'Observed at': discovery.observedAt,
            'Billing enabled': discovery.billingEnabled,
            Images: discovery.images.length,
            'Machine types': discovery.machineTypes.length,
            'Enabled APIs': discovery.enabledApis.length,
            IAM: record(discovery.checks).iam,
            ...Object.fromEntries(Object.entries(record(discovery.checks)).filter(([key]) => key !== 'iam')),
          },
          'Compute readiness',
        );
        return {
          expandedEvidence: 'provided',
          sections: [
            ...base,
            ...(options.expanded
              ? p.data(details, 'Complete safe discovery evidence')
              : [
                  summary,
                  {
                    ...p.table(
                      discovery.machineTypes,
                      [
                        { key: 'name', label: 'Name' },
                        { key: 'zone', label: 'Zone' },
                        { key: 'guestCpus', label: 'vCPUs' },
                        { key: 'memoryMb', label: 'Memory (MB)' },
                      ],
                      'Machine types',
                    ),
                    previewRows: 12,
                  },
                  {
                    ...p.table(
                      discovery.quotas,
                      [
                        { key: 'metric', label: 'Quota metric' },
                        { key: 'limit', label: 'Limit (metric units)' },
                        { key: 'usage', label: 'Usage (metric units)' },
                      ],
                      'Quotas',
                    ),
                    previewRows: 12,
                  },
                ]),
          ],
          warnings: [
            'Discovery does not qualify IAM, organization policy, capacity, NIC limits or license acceptance.',
          ],
        };
      }
      const plan = record(details.plan);
      if (
        tool.name === 'gcp_ce_plan' &&
        plan.schemaVersion === 1 &&
        typeof plan.planHash === 'string' &&
        plan.executable === false &&
        Array.isArray(plan.actions) &&
        Array.isArray(plan.unavailable) &&
        Object.keys(record(plan.intent)).length
      ) {
        return {
          expandedEvidence: 'provided',
          sections: [
            ...base,
            ...(options.expanded
              ? p.data(details, 'Complete safe plan evidence')
              : [
                  fields(
                    {
                      'Plan hash': plan.planHash,
                      Executable: plan.executable,
                      Engine: plan.engine,
                      Approval: plan.approval,
                      'Disk (GiB)': record(plan.intent).diskGiB,
                      Prerequisites: plan.unavailable,
                      Availability: details.availability,
                    },
                    'Customer Edge readiness plan',
                  ),
                ]),
          ],
          warnings: ['Readiness plan is non-executable; no mutation or approval was attempted.'],
        };
      }
      if (tool.name === 'gcloud_exec' && typeof details.fullOutput === 'string') {
        try {
          return {
            expandedEvidence: 'provided',
            sections: [...base, ...p.data(JSON.parse(details.fullOutput), 'Complete CLI result')],
            warnings: details.modelPreviewTruncated
              ? ['Model preview was truncated; complete CLI output is available.']
              : [],
          };
        } catch {}
      }
      return { sections: [...base, ...texts] };
    },
  });
}

// plugins/gcloud/src/index.ts
init_shared();

// plugins/gcloud/src/ce/applied-cleanup-runtime.ts
init_evidence_json();
init_installed_runtime();
init_original_input_monitor();
init_service();
init_applied_source_teardown_origin();
init_discovery();
init_terraform_context();
init_validation();

import { createHash as createHash22 } from 'node:crypto';
import { dirname as dirname11, join as join31 } from 'node:path';

async function openGcpAppliedCleanupRuntime(input, signal) {
  const intent = structuredClone(input.intent),
    environment = { ...input.environment };
  const reference = structuredClone(input.reference),
    reviewReference = input.reviewReference && structuredClone(input.reviewReference);
  const { api, platform, execute } = input;
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  validateIntent(intent);
  if (intent.engine !== 'terraform' || intent.schemaVersion !== 2 || typeof execute !== 'function')
    throw new Error('Original applied GCP cleanup scope and compiled executor required');
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  const directory = input.executionDirectory,
    contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  if (!platform.gcpObservations) throw new Error('Normal Platform cleanup observations unavailable');
  const store = await platform.storage(owner);
  const checkStore = async () => {
    const current = await platform.storage(owner);
    if (
      store.directory !== dirname11(directory) ||
      fingerprint(store.owner) !== fingerprint(owner) ||
      current.directory !== dirname11(directory) ||
      fingerprint(current.owner) !== fingerprint(owner)
    )
      throw new Error('Original applied cleanup Platform storage differs');
    await current.verify();
    await store.verify();
  };
  await checkStore();
  const observations = await platform.gcpObservations(owner, intent.platformContext, signal);
  if (!observations.teardown || !observations.terraformEnvironment)
    throw new Error('Normal Platform cleanup observations and private environment unavailable');
  const readEnvironment = observations.terraformEnvironment.bind(observations),
    teardown = observations.teardown.bind(observations);
  const inputs = Object.fromEntries(
    await Promise.all(
      [
        join31(directory, 'deployment.json'),
        join31(directory, 'main.tf.json'),
        join31(directory, '.terraform.lock.hcl'),
        join31(store.directory, 'gcp-terraform-input-identity.json'),
      ].map(async (path, index) => [String(index), (await owned(path)).binding]),
    ),
  );
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    origin;
  let refusal;
  const close = () => {
    retired = true;
    origin?.close();
    monitor.close();
  };
  const guard = async () => {
    if (retired) throw new Error('Original applied cleanup runtime is retired');
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await checkStore();
      await monitor.assertOriginal();
      const selected = await readEnvironment();
      if (publicTerraformContextHash(intent, selected.XCSH_API_URL) !== contextHash || !selected.XCSH_API_TOKEN)
        throw new Error('Original applied cleanup selected context differs');
      Object.assign(environment, selected);
      await checkStore();
      await monitor.assertOriginal();
      if (retired) throw new Error('Original applied cleanup runtime retired during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await guard();
    const saved = await store.read('gcp-terraform-input-identity.json');
    if (
      fingerprint(saved.intent) !== fingerprint(intent) ||
      saved.intentFingerprint !== fingerprint(intent) ||
      saved.platformContext !== intent.platformContext
    )
      throw new Error('Original applied cleanup persisted intent differs');
    const manifest = decodeEvidenceObject((await owned(join31(directory, 'deployment.json'))).bytes);
    const configuration = (await owned(join31(directory, 'main.tf.json'))).bytes,
      providerLock = (await owned(join31(directory, '.terraform.lock.hcl'))).bytes;
    const hash = (bytes) => createHash22('sha256').update(bytes).digest('hex');
    if (
      manifest.stage !== undefined ||
      manifest.configurationSha256 !== hash(configuration) ||
      manifest.providerLockSha256 !== hash(providerLock)
    )
      throw new Error('Original applied cleanup deployment bytes differ');
    const { configurationSha256: _configuration, providerLockSha256: _lock, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: configuration.toString('utf8'),
      providerLock: providerLock.toString('utf8'),
    };
    const observePlatform = async (...args) => {
      await guard();
      return withFinalCheck(() => teardown(...args), guard, 'Original Platform cleanup observation changed');
    };
    origin = await resumeGcpAppliedSourceTeardownOrigin(
      {
        intent,
        executionDirectory: directory,
        reference,
        reviewReference,
        environment,
        api,
        observePlatform,
        assertIndependentClosure: async (readers) => {
          await guard();
          await assertIndependentClosure(readers);
          await guard();
        },
      },
      signal,
    );
    const original = origin;
    const verify = async () => {
      await guard();
      await readGcpAppliedSourceTeardownOrigin(original.origin, intent);
      await guard();
    };
    const service = createCeTerraformService(async () => platform, {
      assertApplyReady: verify,
      execute: async (invocation) => {
        await verify();
        if (
          invocation.env.XCSH_API_URL !== undefined &&
          publicTerraformContextHash(intent, invocation.env.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original applied cleanup invocation context differs');
        return withFinalCheck(
          () =>
            execute({
              ...invocation,
              env: {
                ...invocation.env,
                XCSH_API_URL: environment.XCSH_API_URL,
                XCSH_API_TOKEN: environment.XCSH_API_TOKEN,
              },
            }),
          verify,
          'Original applied cleanup execution or binding failed',
        );
      },
    });
    const session = await service.open(owner, deployment, true);
    const guardOperation =
      (name, operation) =>
      async (...args) => {
        await verify();
        if (['plan', 'planAction', 'reviseConfiguration'].includes(name))
          throw new Error('Original applied cleanup cannot prepare create or lifecycle actions');
        if (name === 'apply' || name === 'reconcileApplyFromEvidence') {
          const receipt = args[0];
          if (receipt?.operation !== 'destroy' || original.mode === 'completed-readonly')
            throw new Error('Original applied cleanup cannot replay creation or completed destruction');
        }
        return withFinalCheck(() => operation(...args), verify, 'Original applied cleanup session or binding failed');
      };
    const guardOptional = (name, operation) => operation && guardOperation(name, operation);
    const guardedSession = {
      readConfiguration: guardOperation('readConfiguration', session.readConfiguration),
      readPlannedResourceFields: guardOperation('readPlannedResourceFields', session.readPlannedResourceFields),
      readPlannedResourceIds: guardOperation('readPlannedResourceIds', session.readPlannedResourceIds),
      readOutputs: guardOperation('readOutputs', session.readOutputs),
      reviseConfiguration: guardOperation('reviseConfiguration', session.reviseConfiguration),
      reconcileApplyFromEvidence: guardOperation('reconcileApplyFromEvidence', session.reconcileApplyFromEvidence),
      planDestroy: guardOperation('planDestroy', session.planDestroy),
      planAction: guardOperation('planAction', session.planAction),
      plan: guardOperation('plan', session.plan),
      apply: guardOperation('apply', session.apply),
      assertApplyReady: guardOptional('assertApplyReady', session.assertApplyReady),
      googleAdcEnvironment: guardOptional('googleAdcEnvironment', session.googleAdcEnvironment),
      closeGoogleAdc: guardOptional('closeGoogleAdc', session.closeGoogleAdc),
      readStateIdentity: guardOptional('readStateIdentity', session.readStateIdentity),
      assertApplied: guardOptional('assertApplied', session.assertApplied),
      readConfigurationSha256: guardOptional('readConfigurationSha256', session.readConfigurationSha256),
      readAppliedResourceFields: guardOptional('readAppliedResourceFields', session.readAppliedResourceFields),
      readApplyAttemptResourceFields: guardOptional(
        'readApplyAttemptResourceFields',
        session.readApplyAttemptResourceFields,
      ),
      readNoChangeResourceFields: guardOptional('readNoChangeResourceFields', session.readNoChangeResourceFields),
      readPlannedStateResourceFields: guardOptional(
        'readPlannedStateResourceFields',
        session.readPlannedStateResourceFields,
      ),
      readCurrentResourcePlanReceipt: guardOptional(
        'readCurrentResourcePlanReceipt',
        session.readCurrentResourcePlanReceipt,
      ),
      readApplyCheckpoint: guardOptional('readApplyCheckpoint', session.readApplyCheckpoint),
    };
    await verify();
    const runtime = Object.freeze({
      store,
      session: Object.freeze(guardedSession),
      environment,
      api,
      observePlatform,
      appliedSourceTeardownOrigin: original.origin,
    });
    return Object.freeze({
      runtime,
      mode: original.mode,
      requiresNewReviewedPlan: original.requiresNewReviewedPlan,
      absent: original.absent,
      remaining: original.remaining,
      close,
    });
  } catch (error) {
    close();
    throw error;
  }
}

// plugins/gcloud/src/index.ts
init_applied_source_cleanup_durable();
init_applied_source_teardown_origin();
init_capture_cleanup_admission();

// plugins/gcloud/src/ce/capture-cleanup-cli.ts
init_evidence_json();
init_installed_runtime();
init_linux_clock();

import { randomUUID as randomUUID9 } from 'node:crypto';
import { constants as constants8 } from 'node:fs';
import {
  lstat as lstat18,
  mkdir as mkdir8,
  open as open8,
  realpath as realpath12,
  writeFile as writeFile7,
} from 'node:fs/promises';
import { dirname as dirname12, isAbsolute as isAbsolute13, join as join32, resolve as resolve11 } from 'node:path';

// plugins/terraform/src/pending-original-verification.ts
function sharePendingOriginalVerification(verify, assertAvailable) {
  if (typeof verify !== 'function' || typeof assertAvailable !== 'function')
    throw new Error('Original verification and availability guards required');
  const slots = {};
  let refused = false;
  let refusal;
  const latch = (error) => {
    if (!refused) {
      refused = true;
      refusal = error;
    }
    return refusal;
  };
  const check = () => {
    if (refused) throw refusal;
    try {
      assertAvailable();
    } catch (error) {
      throw latch(error);
    }
  };
  return async (verifyBytes = true) => {
    if (typeof verifyBytes !== 'boolean') throw new Error('Original verification mode required');
    check();
    const mode = verifyBytes ? 'full' : 'identity';
    let pending = slots[mode];
    if (!pending) {
      pending = Promise.resolve()
        .then(async () => {
          check();
          await verify(verifyBytes);
          check();
        })
        .catch((error) => {
          throw latch(error);
        });
      slots[mode] = pending;
      const current = pending;
      const clear = () => {
        if (slots[mode] === current) delete slots[mode];
      };
      pending.then(clear, clear);
    }
    await pending;
    check();
  };
}

// plugins/gcloud/src/ce/capture-cleanup-cli.ts
init_signal_free_executor();
init_bounded_cleanup_observations();
init_deployment_teardown();
init_terraform_public_ownership();
init_validation();
function gcpCaptureCleanupReadCommands(intent) {
  validateIntent(intent);
  if (intent.engine !== 'terraform') throw new Error('Original Terraform cleanup engine required');
  const scope = publicTerraformCloudScope(intent);
  const commands = scope.map((resource) => gcpTeardownResourceObservationArgs(resource));
  for (const resource of scope.filter((row) => row.kind === 'firewall')) {
    const name = resource.selfLink.split('/').at(-1);
    if (!name) throw new Error('Original cleanup firewall name required');
    commands.push(...gcpFirewallInsertObservationArgs(intent, name, resource.selfLink));
  }
  if (intent.schemaVersion === 2)
    commands.push(gcpObserverLiveObservationArgs(intent, 'disk'), gcpObserverLiveObservationArgs(intent, 'instance'));
  return Object.freeze(commands.map((args) => Object.freeze(args)));
}
async function readCleanupStderr(path) {
  const before = await lstat18(path, { bigint: true });
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.uid !== BigInt(process.getuid?.() ?? -1) ||
    before.nlink !== 1n ||
    (before.mode & 0o077n) !== 0n ||
    before.size > 1048576n ||
    (await realpath12(path)) !== path
  )
    throw new Error('Original bounded private cleanup output required');
  const file = await open8(path, constants8.O_RDONLY | constants8.O_NOFOLLOW);
  const same = (value) =>
    ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].every((key) => value[key] === before[key]);
  try {
    if (!same(await file.stat({ bigint: true }))) throw new Error('Original cleanup output replaced before read');
    const bytes = await file.readFile();
    if (
      BigInt(bytes.length) !== before.size ||
      !same(await file.stat({ bigint: true })) ||
      !same(await lstat18(path, { bigint: true }))
    )
      throw new Error('Original cleanup output changed during read');
    return bytes.toString('utf8');
  } finally {
    await file.close();
  }
}
function createGcpCaptureCleanupCli(options) {
  const readConcurrency = options.readConcurrency ?? 1;
  if (readConcurrency !== 1 && readConcurrency !== 3 && readConcurrency !== 6)
    throw new Error('Qualified cleanup read concurrency required');
  const intent = structuredClone(options.intent);
  const allowed = new Set(gcpCaptureCleanupReadCommands(intent).map((args) => JSON.stringify(args)));
  const { directory, diagnosticsDirectory } = options;
  const { account, configuration } = options;
  const environment = { ...options.environment };
  const alternatives = [
    'CLOUDSDK_AUTH_ACCESS_TOKEN',
    'CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE',
    'CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT',
  ];
  if (
    !isAbsolute13(directory) ||
    resolve11(directory) !== directory ||
    !isAbsolute13(diagnosticsDirectory) ||
    resolve11(diagnosticsDirectory) !== diagnosticsDirectory ||
    directory === diagnosticsDirectory ||
    diagnosticsDirectory === join32(directory, '.terraform-executor-lock') ||
    diagnosticsDirectory.startsWith(`${join32(directory, '.terraform-executor-lock')}/`) ||
    typeof account !== 'string' ||
    !account ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.@+-]{0,253}$/.test(account) ||
    account.startsWith('-') ||
    typeof configuration !== 'string' ||
    !/^[a-z][a-z0-9-]{0,127}$/.test(configuration) ||
    !environment.CLOUDSDK_CONFIG ||
    !isAbsolute13(environment.CLOUDSDK_CONFIG) ||
    resolve11(environment.CLOUDSDK_CONFIG) !== environment.CLOUDSDK_CONFIG ||
    alternatives.some((key) => environment[key] !== undefined) ||
    (environment.CLOUDSDK_CORE_ACCOUNT !== undefined && environment.CLOUDSDK_CORE_ACCOUNT !== account) ||
    (environment.CLOUDSDK_ACTIVE_CONFIG_NAME !== undefined &&
      environment.CLOUDSDK_ACTIVE_CONFIG_NAME !== configuration) ||
    (environment.CLOUDSDK_CORE_PROJECT !== undefined && environment.CLOUDSDK_CORE_PROJECT !== intent.project) ||
    typeof options.assertInputs !== 'function' ||
    (options.assertInputIdentity !== undefined && typeof options.assertInputIdentity !== 'function') ||
    typeof options.assertIndependentClosure !== 'function'
  )
    throw new Error('Original scoped cleanup CLI, private directories and credential guards required');
  Object.assign(environment, {
    CLOUDSDK_CORE_ACCOUNT: account,
    CLOUDSDK_ACTIVE_CONFIG_NAME: configuration,
    CLOUDSDK_CORE_PROJECT: intent.project,
    CLOUDSDK_CORE_DISABLE_PROMPTS: '1',
  });
  Object.freeze(environment);
  const python = Object.freeze({ ...options.python }),
    executable = Object.freeze({ ...options.gcloud });
  const assertInputs = options.assertInputs.bind(options),
    assertIndependentClosure = options.assertIndependentClosure.bind(options);
  const assertInputIdentity = options.assertInputIdentity?.bind(options);
  const start = linuxMonotonicMs(),
    deadline = start + 7200000;
  let active = 0,
    retired = false;
  const inspect = async (path) => {
    const value = await lstat18(path, { bigint: true });
    if (
      !value.isDirectory() ||
      value.isSymbolicLink() ||
      value.uid !== BigInt(process.getuid?.() ?? -1) ||
      (value.mode & 0o777n) !== 0o700n ||
      (await realpath12(path)) !== path
    )
      throw new Error('Original private cleanup observation directory required');
    return value;
  };
  const roots = Promise.all([inspect(directory), inspect(diagnosticsDirectory)]);
  roots.catch(() => {});
  const verify = async (verifyBytes = true) => {
    if (retired) throw new Error('Original cleanup observation transport retired');
    const originals = await roots;
    for (const [index, path] of [directory, diagnosticsDirectory].entries()) {
      const original = originals[index],
        current = await inspect(path);
      if (
        !original ||
        current.dev !== original.dev ||
        current.ino !== original.ino ||
        current.uid !== original.uid ||
        current.mode !== original.mode
      )
        throw new Error('Original cleanup observation directory identity changed');
    }
    await (verifyBytes ? assertInputs : (assertInputIdentity ?? assertInputs))();
    await assertIndependentClosure();
    await (assertInputIdentity ?? assertInputs)();
  };
  const guard = sharePendingOriginalVerification(verify, () => {
    if (retired) throw new Error('Original cleanup observation transport retired');
  });
  return bindCleanupObservationConcurrency(
    Object.freeze({
      exec: async (command, supplied, invocation = {}) => {
        const args = [...supplied],
          signal = invocation.signal;
        if (command !== 'gcloud' || !allowed.has(JSON.stringify(args)))
          throw new Error('Cleanup observation escaped exact original read-only argv');
        if (active >= readConcurrency || retired)
          throw new Error('Original cleanup observation transport active or retired');
        signal?.throwIfAborted();
        if (linuxMonotonicMs() >= deadline) throw new Error('Original cleanup observation budget exhausted');
        active++;
        try {
          await guard(false);
          const commandDirectory = join32(diagnosticsDirectory, randomUUID9());
          await mkdir8(commandDirectory, { mode: 448 });
          let capture;
          const execute = signalFreeTerraformExecutor({
            python,
            executable,
            originalStartMs: start,
            originalDeadlineMs: deadline,
            timeoutMs: 60000,
            startupTimeoutMs: 15000,
            maxOutputBytes: 1048576,
            assertOriginal: guard,
            ...(assertInputIdentity
              ? { assertOriginalIdentity: () => guard(false), assertFinalInputs: () => guard() }
              : {}),
            finalCapture: async (current) => {
              capture = current;
              await writeFile7(
                join32(commandDirectory, 'cleanup-observation-partial.private.json'),
                JSON.stringify(current),
                { flag: 'wx', mode: 256 },
              );
            },
          });
          const result = await execute({
            cwd: commandDirectory,
            args: [...args, `--account=${account}`, `--configuration=${configuration}`],
            env: environment,
            signal,
          });
          if (!capture) throw new Error('Original cleanup observation final capture missing');
          const completion = await owned(join32(dirname12(capture.stdoutPath), 'completion.private.json'), 1048576);
          const final = decodeEvidenceObject(completion.bytes);
          if (
            JSON.stringify(final.identity) !== JSON.stringify(capture.identity) ||
            final.originalDeadlineMs !== deadline ||
            final.originalGroupClosed !== true ||
            final.signalsSent !== false ||
            final.finalStartedMs !== capture.finalStartedMs ||
            final.finalDeadlineMs !== capture.finalDeadlineMs
          )
            throw new Error('Original cleanup observation completion binding differs');
          await writeFile7(
            join32(commandDirectory, 'cleanup-observation-final.private.json'),
            JSON.stringify({ ...final, completionInput: completion.binding }),
            { flag: 'wx', mode: 256 },
          );
          await guard(false);
          signal?.throwIfAborted();
          if (final.reason || final.captureClosed !== true)
            throw new Error(`Original cleanup observation incomplete: ${final.reason ?? 'capture-not-closed'}`);
          const stderr = await readCleanupStderr(capture.stderrPath);
          await guard(false);
          signal?.throwIfAborted();
          return { stdout: result.stdout, stderr, exitCode: result.code };
        } catch (error) {
          retired = true;
          throw error;
        } finally {
          active--;
        }
      },
    }),
    readConcurrency,
  );
}

// plugins/gcloud/src/index.ts
init_capture_cleanup_durable();
init_capture_cleanup_state();

// plugins/gcloud/src/ce/captured-cleanup-runtime.ts
init_evidence_json();
init_installed_runtime();
init_original_input_monitor();
init_service();
init_captured_teardown_origin();
init_discovery();
init_terraform_context();
init_validation();

import { createHash as createHash23 } from 'node:crypto';
import { dirname as dirname13, join as join33 } from 'node:path';

async function openGcpCapturedCleanupRuntime(input, signal) {
  const intent = structuredClone(input.intent),
    environment = { ...input.environment };
  const source = structuredClone(input.source),
    reference = structuredClone(input.reference),
    reviewReference = input.reviewReference && structuredClone(input.reviewReference);
  const { api, platform, execute } = input,
    assertIndependentClosure = input.assertIndependentClosure.bind(input);
  validateIntent(intent);
  if (intent.engine !== 'terraform' || intent.schemaVersion !== 2 || typeof execute !== 'function')
    throw new Error('Original captured GCP cleanup scope and compiled executor required');
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  const directory = input.executionDirectory;
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  if (!platform.gcpObservations) throw new Error('Normal Platform cleanup observations unavailable');
  const store = await platform.storage(owner);
  const checkStore = async () => {
    const current = await platform.storage(owner);
    if (
      store.directory !== dirname13(directory) ||
      fingerprint(store.owner) !== fingerprint(owner) ||
      current.directory !== dirname13(directory) ||
      fingerprint(current.owner) !== fingerprint(owner)
    )
      throw new Error('Original captured cleanup Platform storage differs');
    await current.verify();
    await store.verify();
  };
  await checkStore();
  const observations = await platform.gcpObservations(owner, intent.platformContext, signal);
  if (!observations.teardown || !observations.terraformEnvironment)
    throw new Error('Normal Platform cleanup observations and private environment unavailable');
  const readEnvironment = observations.terraformEnvironment.bind(observations),
    teardown = observations.teardown.bind(observations);
  const inputs = Object.fromEntries(
    await Promise.all(
      [
        join33(directory, 'deployment.json'),
        join33(directory, 'main.tf.json'),
        join33(directory, '.terraform.lock.hcl'),
        join33(store.directory, 'gcp-terraform-input-identity.json'),
      ].map(async (path, index) => [String(index), (await owned(path)).binding]),
    ),
  );
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    origin;
  const close = () => {
    retired = true;
    origin?.close();
    monitor.close();
  };
  const guard = async () => {
    if (retired) throw new Error('Original captured cleanup runtime is retired');
    signal?.throwIfAborted();
    await checkStore();
    await monitor.assertOriginal();
    const selected = await readEnvironment();
    if (publicTerraformContextHash(intent, selected.XCSH_API_URL) !== contextHash || !selected.XCSH_API_TOKEN)
      throw new Error('Original captured cleanup selected context differs');
    Object.assign(environment, selected);
    await monitor.assertOriginal();
    if (retired) throw new Error('Original captured cleanup runtime retired during inspection');
  };
  try {
    await guard();
    const saved = await store.read('gcp-terraform-input-identity.json');
    if (
      fingerprint(saved.intent) !== fingerprint(intent) ||
      saved.intentFingerprint !== fingerprint(intent) ||
      saved.platformContext !== intent.platformContext
    )
      throw new Error('Original captured cleanup persisted intent differs');
    const manifest = decodeEvidenceObject((await owned(join33(directory, 'deployment.json'))).bytes);
    const configuration = (await owned(join33(directory, 'main.tf.json'))).bytes,
      providerLock = (await owned(join33(directory, '.terraform.lock.hcl'))).bytes;
    const hash = (bytes) => createHash23('sha256').update(bytes).digest('hex');
    if (
      manifest.stage !== undefined ||
      manifest.configurationSha256 !== hash(configuration) ||
      manifest.providerLockSha256 !== hash(providerLock)
    )
      throw new Error('Original captured cleanup deployment bytes differ');
    const { configurationSha256: _configuration, providerLockSha256: _lock, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: configuration.toString('utf8'),
      providerLock: providerLock.toString('utf8'),
    };
    const observePlatform = async (...args) => {
      await guard();
      return withFinalCheck(() => teardown(...args), guard, 'Original Platform cleanup observation changed');
    };
    origin = await openGcpCapturedTeardownOrigin(
      {
        ...input,
        api,
        intent,
        environment,
        source,
        reference,
        reviewReference,
        observePlatform,
        assertIndependentClosure: async (readers) => {
          await guard();
          await assertIndependentClosure(readers);
          await guard();
        },
      },
      signal,
    );
    const original = origin;
    const verify = async () => {
      await guard();
      await readGcpCapturedTeardownOrigin(original, intent);
      await guard();
    };
    const service = createCeTerraformService(async () => platform, {
      captureCleanup: { ...original.recovery, assertIndependentClosure: verify },
      execute: async (invocation) => {
        await verify();
        if (
          invocation.env.XCSH_API_URL !== undefined &&
          publicTerraformContextHash(intent, invocation.env.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original captured cleanup invocation context differs');
        return withFinalCheck(
          () =>
            execute({
              ...invocation,
              env: {
                ...invocation.env,
                XCSH_API_URL: environment.XCSH_API_URL,
                XCSH_API_TOKEN: environment.XCSH_API_TOKEN,
              },
            }),
          verify,
          'Original captured cleanup execution or binding failed',
        );
      },
    });
    const session = await service.open(owner, deployment, true);
    await verify();
    const runtime = Object.freeze({
      store,
      session,
      environment,
      api,
      observePlatform,
      capturedTeardownOrigin: original,
    });
    return Object.freeze({ runtime, close });
  } catch (error) {
    close();
    throw error;
  }
}

// plugins/gcloud/src/index.ts
init_captured_teardown_origin();
init_initial_qualification_applied_cleanup();
init_terraform_public_teardown();
function sanitizeHintField(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.replace(/[^\x20-\x7E]/g, '').slice(0, maxLen);
}
function retryAfterMsFromHeaders(text, now = Date.now()) {
  const retryAfter = text.match(/(?:^|\r?\n)retry-after:\s*([^\r\n]+)/i)?.[1]?.trim();
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = text.match(/(?:^|\r?\n)x-ratelimit-reset:\s*(\d+)/i)?.[1];
  return reset ? Math.max(0, Number(reset) * 1000 - now) : undefined;
}
function gcloudInstallArgv(platform = process.platform) {
  if (platform === 'darwin') return ['brew', 'install', '--cask', 'google-cloud-sdk'];
  if (platform === 'win32') return ['winget', 'install', '--exact', '--id', 'Google.CloudSDK'];
  return ['sudo', 'apt-get', 'install', '--yes', 'google-cloud-cli'];
}
function withErrorType(tool) {
  const originalExecute = tool.execute.bind(tool);
  return {
    ...tool,
    execute: async (...args) => {
      try {
        return await originalExecute(...args);
      } catch (err) {
        const name = err?.name;
        if (name === 'AbortError' || name === 'ToolAbortError') throw err;
        return errorResult(renderError(err), { tool: tool.name, errorType: detectErrorType(err) });
      }
    },
  };
}
var factory = async (pi) => {
  const presentTool2 = (tool) => presentTool(tool, pi.presentation);
  pi.setLabel('GCloud');
  const integration = pi.integrations.register({
    id: 'gcloud',
    name: 'Google Cloud',
    plugin: 'gcloud',
    kind: 'network',
    dependencies: ['platform'],
    setup: {
      pluginDependencies: ['platform'],
      requiredEnvironment: [],
      profileFields: ['accounts'],
      steps: [
        {
          kind: 'install',
          argv: gcloudInstallArgv(),
          timeoutMs: 300000,
        },
        { kind: 'login', argv: ['gcloud', 'auth', 'login'], timeoutMs: 300000 },
      ],
      verification: [{ argv: ['gcloud', 'auth', 'list', '--filter=status:ACTIVE', '--format=json'], timeoutMs: 30000 }],
    },
    async probe() {
      const checker = process.platform === 'win32' ? 'where' : 'which';
      if (Bun.spawnSync([checker, 'gcloud']).exitCode !== 0) return { state: 'setup_required', reason: 'cli_missing' };
      const auth = Bun.spawnSync(['gcloud', 'auth', 'list', '--filter=status:ACTIVE', '--format=json']);
      if (auth.exitCode !== 0) {
        const rawError = new TextDecoder().decode(auth.stderr);
        if (/rate limit|too many requests|resource_exhausted|429/i.test(rawError))
          return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(rawError) };
        return { state: 'setup_required', reason: 'not_authenticated' };
      }
      try {
        const accounts = JSON.parse(new TextDecoder().decode(auth.stdout));
        const account = accounts[0]?.account;
        if (!account) return { state: 'setup_required', reason: 'not_authenticated' };
        const configResult = Bun.spawnSync(['gcloud', 'config', 'list', '--format=json']);
        if (configResult.exitCode !== 0) {
          const rawError = new TextDecoder().decode(configResult.stderr);
          if (/rate limit|too many requests|resource_exhausted|429/i.test(rawError))
            return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(rawError) };
          return { state: 'degraded', reason: 'invalid_response' };
        }
        const config = JSON.parse(new TextDecoder().decode(configResult.stdout));
        return {
          state: 'ready',
          value: {
            account,
            project: config.core?.project,
            region: config.compute?.region,
            zone: config.compute?.zone,
          },
        };
      } catch {
        return { state: 'error', reason: 'invalid_response' };
      }
    },
    profile(value) {
      const principalType = value.account.endsWith('.gserviceaccount.com') ? 'service' : 'user';
      return {
        facts: {
          accounts: [
            {
              provider: 'gcloud',
              identifier: value.account,
              principalType,
              accountId: value.project,
              username: value.account,
            },
          ],
        },
        observations: [],
      };
    },
  });
  let gcloudAvailable = false;
  try {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    gcloudAvailable = Bun.spawnSync([checker, 'gcloud']).exitCode === 0;
  } catch {}
  if (gcloudAvailable && typeof pi.registerTool === 'function') {
    await Promise.resolve().then(() => init_gcloud_config_list2());
    await Promise.resolve().then(() => init_gcloud_projects_list2());
    await Promise.resolve().then(() => init_gcloud_compute_instances_list2());
    await Promise.resolve().then(() => init_gcloud_storage_buckets_list2());
    await Promise.resolve().then(() => init_gcloud_exec2());
    await Promise.resolve().then(() => init_gcloud_help2());
    await Promise.resolve().then(() => init_gcp_ce());
    pi.registerTool(presentTool2(withErrorType(createGcloudConfigListTool(pi))));
    pi.registerTool(presentTool2(withErrorType(createGcloudProjectsListTool(pi))));
    pi.registerTool(presentTool2(withErrorType(createGcloudComputeInstancesListTool(pi))));
    pi.registerTool(presentTool2(withErrorType(createGcloudStorageBucketsListTool(pi))));
    pi.registerTool(presentTool2(withErrorType(createGcloudExecTool(pi))));
    pi.registerTool(presentTool2(withErrorType(createGcloudHelpTool(pi))));
    for (const tool of createGcpCeTools(pi)) pi.registerTool(presentTool2(withErrorType(tool)));
  }
  if (gcloudAvailable && typeof pi.on === 'function') {
    pi.on('before_agent_start', async () => {
      try {
        const snapshot = await integration.get();
        if (snapshot.state !== 'ready' || !snapshot.value) return;
        const config = snapshot.value;
        const lines = [
          config.project ? `Project: ${sanitizeHintField(config.project)}` : '',
          config.account ? `Account: ${sanitizeHintField(config.account)}` : '',
          config.region ? `Region: ${sanitizeHintField(config.region)}` : '',
          config.zone ? `Zone: ${sanitizeHintField(config.zone)}` : '',
        ]
          .filter(Boolean)
          .join(`
`);
        if (!lines) return;
        return {
          message: { customType: 'gcloud_hint', content: lines, display: false },
        };
      } catch {
        return;
      }
    });
  }
  if (typeof pi.on === 'function') {
    pi.on('session_start', async (_event, _ctx) => {
      if (!gcloudAvailable) {
        pi.logger.debug('GCloud: gcloud CLI not found');
      }
    });
  }
};
var src_default = factory;

export {
  createGcpCaptureCleanupCli,
  gcloudInstallArgv,
  openGcpAppliedCleanupRuntime,
  openGcpAppliedSourceTeardownOrigin,
  openGcpCaptureCleanupAdmission,
  openGcpCapturedCleanupRuntime,
  openGcpCapturedTeardownOrigin,
  openInitialGcpAppliedCleanupRuntime,
  persistGcpAppliedSourceCleanupOrigin,
  persistGcpAppliedSourceCleanupReview,
  persistGcpCaptureCleanupOrigin,
  persistGcpCaptureCleanupReview,
  readGcpAppliedSourceTeardownOrigin,
  readGcpCaptureCleanupStateCandidate,
  readGcpCapturedTeardownOrigin,
  readPublicTerraformCleanupOwnership,
  resumeGcpAppliedSourceTeardownOrigin,
  resumeGcpCaptureCleanupOrigin,
  resumeInitialGcpAppliedCleanupRuntime,
  retryAfterMsFromHeaders,
  src_default as default,
  withErrorType,
};
