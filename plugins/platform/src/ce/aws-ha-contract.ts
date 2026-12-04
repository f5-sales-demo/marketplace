import { PublicCeError } from './security';

/** Separate three-node qualifications; the observed single-node PUT contract stays unchanged. */
export type AwsHaOperation = 'creation' | 'replacement' | 'lifecycle';
type Json = Record<string, unknown>;
function object(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
}
export function awsHaOperationForIntent(operation: string): AwsHaOperation {
  return operation === 'deploy' ? 'creation' : operation === 'replace-node' ? 'replacement' : 'lifecycle';
}
/** Data reaches this gate only through the checksum-bound immutable published contract. */
export function requireAwsHaOperationContract(provider: Json, operation: AwsHaOperation): void {
  if (!['creation', 'replacement', 'lifecycle'].includes(operation))
    throw new PublicCeError('AWS HA operation is unsupported');
  const single = object(provider.node_configuration);
  const invariants = object(single.invariants);
  if (
    single.availability !== 'evidence_backed' ||
    invariants.ha !== 'disabled' ||
    invariants.node_count !== 1 ||
    invariants.interface_count !== 2
  )
    throw new PublicCeError('The single-node AWS rebuild contract must remain unchanged; it cannot qualify HA');
  const entry = object(object(provider.ha_operations)[operation]);
  const scope = object(entry.scope),
    qualification = object(entry.qualification);
  if (
    entry.availability !== 'evidence_backed' ||
    entry.operation !== operation ||
    scope.site_count !== 1 ||
    scope.node_count !== 3 ||
    scope.interface_count !== 6 ||
    JSON.stringify(scope.interface_roles) !== JSON.stringify(['slo', 'sli']) ||
    scope.interface_role_cardinality !== 'exactly_one_each_per_node' ||
    qualification.status !== 'qualified' ||
    qualification.profile !== `aws-ha-${operation}` ||
    !/^[a-f0-9]{40}$/.test(String(qualification.source_commit ?? '')) ||
    !/^[a-f0-9]{64}$/.test(String(qualification.evidence_receipt_sha256 ?? ''))
  )
    throw new PublicCeError(`Published AWS HA ${operation} qualification is unavailable`);
}
