import { createHash } from 'node:crypto';
import { type GcloudExecApi, parseGcloudJsonOutput } from '../gcloud/exec';
import { basename } from '../gcloud/formatters';
import { ZONE_PATTERN } from '../gcloud/types';
import type { GcpPreflightPort } from './preflight';
import { createGcpPreflightPort } from './preflight-port';
import { privateGcpReadFailure } from './private-read-failure';
import {
  GCP_PUBLISHER_IMAGE_CONTRACT,
  type GcpPublisherImageContract,
  verifyGcpPublisherImageSupport,
} from './publisher-image-support';
import { GCP_CE_IMAGE_PROJECT, type GcpCeDiscovery, type GcpCeImage, type GcpCeReceipt } from './types';
import { validateImage, validateScope } from './validation';

export function fingerprint(value: unknown): string {
  const stable = (item: unknown): unknown =>
    Array.isArray(item)
      ? item.map(stable)
      : item && typeof item === 'object'
        ? Object.fromEntries(
            Object.entries(item)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, stable(v)]),
          )
        : item;
  return `sha256:${createHash('sha256')
    .update(JSON.stringify(stable(value)))
    .digest('hex')}`;
}
export function selectF5Images(
  rows: GcpCeImage[],
  publisherProfile: GcpPublisherImageContract = GCP_PUBLISHER_IMAGE_CONTRACT,
): GcpCeImage[] {
  if (!Array.isArray(rows)) throw new Error('Malformed image inventory');
  return rows
    .flatMap((image) => {
      try {
        // Unspecified publisher metadata does not establish x86 image identity.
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
export async function discoverGcp(
  api: GcloudExecApi,
  project: string,
  region: string,
  signal?: AbortSignal,
  publisherPortFactory: (api: GcloudExecApi, project: string) => GcpPreflightPort = createGcpPreflightPort,
  publisherProfile: GcpPublisherImageContract = GCP_PUBLISHER_IMAGE_CONTRACT,
): Promise<GcpCeDiscovery> {
  validateScope(project, region);
  const receipts: GcpCeReceipt[] = [];
  async function query<T>(args: string[]): Promise<T> {
    if (signal?.aborted) throw new Error('Discovery cancelled');
    const scopedArgs = [...args, `--billing-project=${project}`];
    const output = await api.exec('gcloud', scopedArgs, { signal });
    if (output.exitCode !== 0)
      throw privateGcpReadFailure('GCP discovery query failed', args.slice(0, 2).join('-'), output);
    const value = parseGcloudJsonOutput<T>(output.stdout);
    receipts.push({
      source: 'gcloud',
      argv: scopedArgs,
      observedAt: new Date().toISOString(),
      sha256: fingerprint(value),
    });
    return value;
  }
  // gcloud automatically consumes list pagination. Do not add --limit; standard
  // public OS images must be excluded even when an explicit project is supplied.
  const rows = await query<Array<GcpCeImage & { creationTimestamp?: string }>>([
    'compute',
    'images',
    'list',
    `--project=${GCP_CE_IMAGE_PROJECT}`,
    '--no-standard-images',
    '--filter=name~^f5xc-ce',
    '--format=json(id,name,selfLink,status,licenses,architecture,creationTimestamp)',
  ]);
  if (!Array.isArray(rows)) throw new Error('Malformed image inventory');
  const imageSupportUnavailable: NonNullable<GcpCeDiscovery['imageSupportUnavailable']> = [];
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
  const selected: GcpCeImage[] = [];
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
      const raw = (await port.query(
        image.selfLink.replace('https://www.googleapis.com', ''),
        undefined,
        signal,
      )) as Record<string, unknown>;
      if (
        !port.publisherSupport ||
        ['id', 'name', 'selfLink', 'status', 'licenses'].some(
          (key) => fingerprint(raw[key]) !== fingerprint(image[key as keyof typeof image]),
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
  const billing = await query<{ billingEnabled?: boolean }>([
    'billing',
    'projects',
    'describe',
    project,
    `--project=${project}`,
    '--format=json(billingEnabled)',
  ]);
  const services = await query<Array<{ config?: { name?: string } }>>([
    'services',
    'list',
    '--enabled',
    `--project=${project}`,
    '--format=json(config.name)',
  ]);
  const cloudRegion = await query<{ quotas?: GcpCeDiscovery['quotas']; zones?: string[] }>([
    'compute',
    'regions',
    'describe',
    region,
    `--project=${project}`,
    '--format=json(quotas,zones)',
  ]);
  if (!Array.isArray(cloudRegion.zones) || !Array.isArray(cloudRegion.quotas)) {
    throw new Error('Incomplete region discovery response');
  }
  const zones = [...new Set(cloudRegion.zones.map(basename))].sort();
  if (!zones.length || !zones.every((zone) => ZONE_PATTERN.test(zone) && zone.startsWith(`${region}-`))) {
    throw new Error('Region discovery returned an invalid zone');
  }
  const machines = await query<Array<{ name: string; zone: string; guestCpus: number; memoryMb: number }>>([
    'compute',
    'machine-types',
    'list',
    `--project=${project}`,
    `--zones=${zones.join(',')}`,
    '--format=json(name,zone,guestCpus,memoryMb)',
  ]);
  if (!Array.isArray(services) || !Array.isArray(machines)) throw new Error('Incomplete discovery response');
  return {
    schemaVersion: 1,
    project,
    region,
    observedAt: new Date().toISOString(),
    receipts,
    images,
    ...(imageSupportUnavailable.length ? { imageSupportUnavailable } : {}),
    machineTypes: machines
      .map((m) => ({
        name: m.name,
        zone: basename(m.zone),
        guestCpus: m.guestCpus,
        memoryMb: m.memoryMb,
      }))
      .filter((machine) => zones.includes(machine.zone)),
    billingEnabled: typeof billing.billingEnabled === 'boolean' ? billing.billingEnabled : null,
    enabledApis: services.flatMap((s) => (s.config?.name ? [s.config.name] : [])),
    quotas: cloudRegion.quotas.map(({ metric, limit, usage }) => ({ metric, limit, usage })),
    checks: {
      iam: 'unknown',
      organizationPolicy: 'unknown',
      zoneCapacity: 'unknown',
      machineNicLimit: 'unknown',
      licenseAcceptance: 'unknown',
    },
  };
}
