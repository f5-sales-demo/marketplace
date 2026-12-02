import { isEvidenceRfc3339 } from './evidence-rfc3339';

interface InsertInterval {
  readonly httpRequestStartedAt: number;
  readonly httpResponseFinishedAt: number;
}

/** Time correlation only. The caller separately binds the original POST,
 * operation ID, target link and VM incarnation. Async creation may finish
 * after the first HTTP response; operation logging may follow VM creation. */
export function assertGcpInsertCreationInterval(
  interval: InsertInterval,
  creationTimestamp: unknown,
  operation: Record<string, unknown>,
  observedFinishedAt: number,
): void {
  const start = interval.httpRequestStartedAt,
    finish = interval.httpResponseFinishedAt;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(finish) ||
    finish < start ||
    finish - start > 60000 ||
    !Number.isSafeInteger(observedFinishedAt) ||
    observedFinishedAt < finish ||
    !isEvidenceRfc3339(creationTimestamp) ||
    !isEvidenceRfc3339(operation.insertTime)
  )
    throw new Error('Original completed HTTP insert interval required');
  const created = Date.parse(creationTimestamp),
    inserted = Date.parse(operation.insertTime);
  if (created < start || created > observedFinishedAt || inserted < start || inserted > finish)
    throw new Error('Original VM creation and operation logging differ from the insert interval');
  if (operation.endTime !== undefined) {
    if (!isEvidenceRfc3339(operation.endTime)) throw new Error('Original insert completion timestamp required');
    const completed = Date.parse(operation.endTime);
    if (completed < inserted || completed > observedFinishedAt || created > completed)
      throw new Error('Original VM creation differs from the insert completion interval');
  }
}
