import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createInstalledReaderInputRetention,
  installedCreateReaderReferenceName,
} from '../src/installed-reader-input-retention';
import { persistOriginalReaderGroupSet } from '../src/original-reader-group-closure';
import { closedCreateReaderFixture } from './closed-gcp-create-reader-fixtures';
export async function closedReaderGroupFixture(deferRetention = false) {
  const f = await closedCreateReaderFixture();
  const initial = await f.retention.readReference();
  await rm(initial.binding.path);
  await rm(join(f.store.directory, installedCreateReaderReferenceName(f.receipt)));
  const readers = await persistOriginalReaderGroupSet({
    store: f.store,
    owner: f.owner,
    requiredSources: ['factory-preparation'],
    sources: [{ name: 'factory-preparation', attemptCount: 0, witnesses: [] }],
  });
  const retention = createInstalledReaderInputRetention({
    store: f.store,
    owner: f.owner,
    executionDirectory: f.directory,
    readInputs: async () => readers,
    createReceipt: () => f.receipt,
    executionGroups: () => [],
  });
  if (!deferRetention) await retention.retain();
  return { ...f, retention, readers };
}
