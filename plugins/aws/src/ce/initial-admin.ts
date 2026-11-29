import {
  ceInitialAdminSettings,
  normalizeCeAdminSshPublicKey as normalizeAwsAdminSshPublicKey,
} from '../../../platform/src/ce/initial-admin';
import type { AwsCeIntent } from './types';

export { normalizeAwsAdminSshPublicKey };

export function awsInitialAdminSettings(intent: AwsCeIntent): Record<string, unknown> {
  return ceInitialAdminSettings(intent.adminSshPublicKey);
}

export function assertAwsAdminPrebootDevices(intent: AwsCeIntent): void {
  if (intent.adminSshPublicKey === undefined) return;
  normalizeAwsAdminSshPublicKey(intent.adminSshPublicKey);
  const devices = intent.interfaces.map((iface) => iface.guestDevice);
  const intendedNodes = Array.from({ length: intent.topology.nodeCount }, (_, index) => index + 1);
  const sites = intent.topology.sites ?? [{ name: intent.siteName, nodeIndexes: intendedNodes }];
  const siteNodes = sites.flatMap((site) => site.nodeIndexes);
  const independentMesh =
    sites.length === intendedNodes.length &&
    sites.every((site) => site.nodeIndexes.length === 1) &&
    siteNodes.length === intendedNodes.length &&
    [...siteNodes].sort((left, right) => left - right).join(',') === intendedNodes.join(',');
  // An unconfigured DHCP Mesh reservation installs the public key and
  // network-scoped service policy independently of guest-interface names.
  // Configured, static and HA interfaces still require complete identities.
  if (
    devices.every((device) => device === undefined) &&
    independentMesh &&
    intent.interfaces.length > 0 &&
    intent.interfaces.every((iface) => ['slo', 'sli'].includes(iface.role) && iface.addressing.mode === 'dhcp')
  )
    return;
  if (
    devices.some((device) => typeof device !== 'string' || !device.length) ||
    new Set(devices).size !== devices.length
  )
    throw new Error('Complete distinct guest device identities are required for preboot administrator configuration');
}
