// A receipt is written before the first mutation and holds the prior state of
// every object the remediation touches. It is what makes rollback a restore
// rather than a guess.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { SuiteKey } from './catalog/v2';
import type { SuiteVerdict } from './verify';
import type { XcObject } from './xc';

/** A suite's outcome in a run, with the label that produced the evidence. */
export type SuiteOutcome = SuiteVerdict & { evidence?: 'traffic' | 'telemetry' | 'autonomous' | 'none' };

export type ResourceKind =
  | 'http_loadbalancers'
  | 'app_firewalls'
  | 'malicious_user_mitigations'
  | 'api_definitions'
  | 'swagger_objects';

export interface TouchedObject {
  resource: ResourceKind;
  name: string;
  namespace: string;
  /** API path used to read and write it. */
  path: string;
  existedBefore: boolean;
  uid?: string;
  priorSpec?: Record<string, unknown>;
  priorMetadata?: Record<string, unknown>;
}

export interface Receipt {
  version: 1;
  runId: string;
  createdAt: string;
  namespace: string;
  target: string;
  host: string;
  loadBalancer: {
    name: string;
    uid?: string;
    path: string;
    priorSpec: Record<string, unknown>;
    priorMetadata: Record<string, unknown>;
  };
  objects: TouchedObject[];
  suites: SuiteKey[];
  before: SuiteOutcome[];
}

export function defaultReceiptRoot(): string {
  return join(homedir(), '.xcsh', 'state', 'artex', 'receipts');
}

export class ReceiptStore {
  constructor(private readonly root: string = defaultReceiptRoot()) {}

  get path(): string {
    return this.root;
  }

  file(runId: string): string {
    return join(this.root, `${runId}.json`);
  }

  /** Persist a receipt. Called before any mutation so a crash still leaves one. */
  save(receipt: Receipt): string {
    mkdirSync(this.root, { recursive: true });
    const file = this.file(receipt.runId);
    writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
    return file;
  }

  load(runId: string): Receipt {
    const id = runId.trim();
    const file = this.file(id);
    if (!existsSync(file))
      throw new Error(`no receipt for run ${id} under ${this.root}; nothing was recorded to restore`);
    return JSON.parse(readFileSync(file, 'utf8')) as Receipt;
  }

  has(runId: string): boolean {
    return existsSync(this.file(runId.trim()));
  }
}

/** Capture what an object looked like before it was changed. */
export function touched(
  resource: ResourceKind,
  path: string,
  namespace: string,
  name: string,
  before?: XcObject,
): TouchedObject {
  const uid = typeof before?.system_metadata?.uid === 'string' ? before.system_metadata.uid : undefined;
  return {
    resource,
    name,
    namespace,
    path,
    existedBefore: Boolean(before),
    ...(uid ? { uid } : {}),
    ...(before?.spec ? { priorSpec: before.spec } : {}),
    ...(before?.metadata ? { priorMetadata: before.metadata } : {}),
  };
}
