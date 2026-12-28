import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { assertOriginalGcpObserverCampaignKeyContext } from './gcp-observer-campaign-key';
import { buildGcpObserverClockCommand } from './gcp-observer-clock';
import { assertOriginalGcpObserverHostTrustContext } from './gcp-observer-host-trust-reader';
import { readOriginalGcpSshClientProfile } from './gcp-ssh-client-profile';
import {
  assertOriginalApplyCallback,
  assertOriginalApplyLifetime,
  type OriginalApplyCallbackContext,
} from './installed-apply-controller';
import { readOwnedInstalledInput } from './installed-runtime';
import { monitorOriginalInputs } from './original-input-monitor';
import { sharePendingOriginalRead } from './original-input-pair';

export interface OriginalGcpObserverSshCommand {
  readonly schemaVersion: 1;
  readonly kind: 'original-gcp-observer-ssh-probe-reference';
}
interface CommandView {
  readonly callback: OriginalApplyCallbackContext;
  readonly executable: { readonly path: string; readonly sha256: string };
  readonly python: { readonly path: string; readonly sha256: string };
  readonly args: readonly string[];
  readonly challenge: string;
  readonly instanceId: string;
}
async function readSshSources(trust: unknown, key: unknown, clients: unknown, callback: OriginalApplyCallbackContext) {
  const [host, campaign, profile] = await Promise.allSettled([
    assertOriginalGcpObserverHostTrustContext(trust, callback),
    assertOriginalGcpObserverCampaignKeyContext(key, callback),
    readOriginalGcpSshClientProfile(clients),
  ]);
  if (host.status === 'rejected') throw host.reason;
  if (campaign.status === 'rejected') throw campaign.reason;
  if (profile.status === 'rejected') throw profile.reason;
  return { trust: host.value, key: campaign.value, profile: profile.value };
}
type CommandSources = Readonly<{
  command: Readonly<CommandView>;
  host: Awaited<ReturnType<typeof assertOriginalGcpObserverHostTrustContext>>;
  key: Awaited<ReturnType<typeof assertOriginalGcpObserverCampaignKeyContext>>;
}>;
const origins = new WeakMap<
  OriginalGcpObserverSshCommand,
  {
    readonly view: Readonly<CommandView>;
    readonly trust: unknown;
    readonly key: unknown;
    read(): Promise<CommandSources>;
    identity(): Promise<void>;
    inputs(): Promise<void>;
    close(): void;
  }
>();
export async function readOriginalGcpObserverSshCommand(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin) throw new Error('Original observer SSH command required');
  return (await origin.read()).command;
}
/** Read the host and key verified by the exact command owned by this access view. */
export async function readOriginalGcpObserverSshCommandSources(
  value: unknown,
  trust: unknown,
  key: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin || origin.view.callback !== callback || origin.trust !== trust || origin.key !== key)
    throw new Error('Original observer SSH command, host trust, key and callback required');
  return origin.read();
}
/** Bound metadata for constructing a local capture lease. */
export async function inspectOriginalGcpObserverSshCommand(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin) throw new Error('Original observer SSH command required');
  await origin.identity();
  return origin.view;
}
export async function assertOriginalGcpObserverSshCommandIdentity(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin) throw new Error('Original observer SSH command required');
  await origin.identity();
}
export function closeOriginalGcpObserverSshCommand(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin) throw new Error('Original observer SSH command required');
  origin.close();
}
export async function assertOriginalGcpObserverSshCommandInputs(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverSshCommand) : undefined;
  if (!origin) throw new Error('Original observer SSH command required');
  await origin.inputs();
}
/** Fixed, nonce-bound observer proof only. No caller target, username, remote
 * command, authentication fallback, agent, proxy or forwarding is accepted. */
export async function openOriginalGcpObserverSshCommand(
  trust: unknown,
  key: unknown,
  clients: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const { trust: originalTrust, key: originalKey, profile } = await readSshSources(trust, key, clients, callback);
  const python = callback.original.inputs.python;
  if (!python || originalTrust.instanceId !== originalKey.instanceId)
    throw new Error('Original observer host/key/Python join required');
  // OpenSSH configuration paths have token expansion semantics. This shipped
  // mapping admits literal canonical installation paths only.
  for (const path of [originalTrust.knownHosts.path, originalKey.key.path, profile.files.ssh.path])
    if (!/^\/[A-Za-z0-9_./-]+$/.test(path)) throw new Error('Literal original SSH input path required');
  const root = join(callback.original.executionDirectory, `gcp-observer-ssh-${randomUUID()}`);
  await mkdir(root, { mode: 0o700 });
  const configPath = join(root, 'ssh_config.private');
  if (!/^\/[A-Za-z0-9_./-]+$/.test(configPath)) throw new Error('Literal original SSH configuration path required');
  const configFile = await open(configPath, 'wx', 0o400);
  try {
    await configFile.writeFile('# xcsh original observer SSH configuration\n');
    await configFile.sync();
  } finally {
    await configFile.close();
  }
  const config = (await readOwnedInstalledInput(configPath)).binding;
  const monitor = await monitorOriginalInputs({
    config,
    key: originalKey.key,
    hosts: originalTrust.knownHosts,
    ssh: profile.files.ssh,
    python,
  });
  const challenge = `XCSH_OBSERVER_PROBE_${randomBytes(32).toString('hex')}_${originalTrust.instanceId}`;
  const remote = buildGcpObserverClockCommand(challenge, originalTrust.instanceId);
  const options = [
    'BatchMode=yes',
    'IdentitiesOnly=yes',
    'IdentityAgent=none',
    'AddKeysToAgent=no',
    'ForwardAgent=no',
    'ForwardX11=no',
    'ClearAllForwardings=yes',
    'PasswordAuthentication=no',
    'KbdInteractiveAuthentication=no',
    'PreferredAuthentications=publickey',
    'PubkeyAuthentication=yes',
    'HostbasedAuthentication=no',
    'GSSAPIAuthentication=no',
    'StrictHostKeyChecking=yes',
    `UserKnownHostsFile=${originalTrust.knownHosts.path}`,
    'GlobalKnownHostsFile=/dev/null',
    'HostKeyAlgorithms=ssh-ed25519',
    'UpdateHostKeys=no',
    'VerifyHostKeyDNS=no',
    'ControlMaster=no',
    'ControlPath=none',
    'ControlPersist=no',
    'ProxyCommand=none',
    'ProxyJump=none',
    'PermitLocalCommand=no',
    'LocalCommand=none',
    'ConnectionAttempts=1',
    'ConnectTimeout=15',
    'ServerAliveInterval=15',
    'ServerAliveCountMax=1',
    'RequestTTY=no',
    'LogLevel=ERROR',
  ];
  const args = Object.freeze([
    '-4',
    '-T',
    '-F',
    configPath,
    '-p',
    '22',
    '-l',
    'ubuntu',
    '-i',
    originalKey.key.path,
    ...options.flatMap((option) => ['-o', option]),
    '--',
    originalTrust.address,
    remote,
  ]);
  const executable = Object.freeze({ path: profile.files.ssh.path, sha256: profile.files.ssh.sha256 });
  const view: Readonly<CommandView> = Object.freeze({
    callback,
    executable,
    python,
    args,
    challenge,
    instanceId: originalTrust.instanceId,
  });
  let retired = false;
  const identity = async () => {
    if (retired) throw new Error('Original observer SSH command retired');
    try {
      if (callback.phase === 'after') await assertOriginalApplyCallback(callback);
      else await assertOriginalApplyLifetime(callback);
      await monitor.assertOriginalIdentity();
    } catch (error) {
      retired = true;
      monitor.close();
      throw error;
    }
  };
  const readCurrent = sharePendingOriginalRead(async (): Promise<CommandSources> => {
    await identity();
    try {
      await monitor.assertOriginal();
      const {
        trust: currentTrust,
        key: currentKey,
        profile: currentProfile,
      } = await readSshSources(trust, key, clients, callback);
      if (
        JSON.stringify(currentTrust) !== JSON.stringify(originalTrust) ||
        JSON.stringify(currentKey) !== JSON.stringify(originalKey) ||
        currentProfile.files.ssh.path !== executable.path ||
        currentProfile.files.ssh.sha256 !== executable.sha256
      )
        throw new Error('Original observer SSH trust/key/client binding changed');
      await monitor.assertOriginal();
      await identity();
      return Object.freeze({ command: view, host: currentTrust, key: currentKey });
    } catch (error) {
      retired = true;
      monitor.close();
      throw error;
    }
  });
  const read = async (): Promise<CommandSources> => {
    if (retired) throw new Error('Original observer SSH command retired');
    const current = await readCurrent();
    if (retired) throw new Error('Original observer SSH command retired');
    return current;
  };
  const inputs = async () => {
    await identity();
    try {
      await monitor.assertOriginal();
      await identity();
    } catch (error) {
      retired = true;
      monitor.close();
      throw error;
    }
  };
  // The original sources were read before constructing the command. Seal
  // the local inputs here; native command admission still rereads the sources.
  await inputs();
  const reference: OriginalGcpObserverSshCommand = Object.freeze({
    schemaVersion: 1,
    kind: 'original-gcp-observer-ssh-probe-reference',
  });
  origins.set(reference, {
    view,
    trust,
    key,
    read,
    identity,
    inputs,
    close() {
      if (!retired) {
        retired = true;
        monitor.close();
      }
    },
  });
  return reference;
}
