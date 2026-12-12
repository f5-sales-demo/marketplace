/** Safe structural guidance; semantic and supported-profile validation remains authoritative. */
export const GCP_CE_REQUIRED_INTENT_FIELDS = [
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
] as const;

type Requirement = 'required' | 'object' | 'array' | 'nonempty-array';
export interface GcpCeIntentInputIssue {
  field: string;
  requirement: Requirement;
}
const MAXIMUM_ISSUES = 64;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Report known field paths only, never caller-controlled keys, values or validator messages. */
export function inspectGcpCeIntentInput(value: unknown) {
  const issues: GcpCeIntentInputIssue[] = [];
  let truncated = false;
  const issue = (field: string, requirement: Requirement) => {
    if (issues.length === MAXIMUM_ISSUES) truncated = true;
    else issues.push({ field, requirement });
  };
  const object = (item: unknown, path: string, fields: readonly string[]) => {
    if (item === undefined || item === null) {
      issue(path, 'required');
      return;
    }
    if (!record(item)) {
      issue(path, 'object');
      return;
    }
    for (const field of fields)
      if (item[field] === undefined || item[field] === null) issue(`${path}.${field}`, 'required');
    return item;
  };
  const array = (items: unknown, path: string, visit: (item: unknown, path: string) => void) => {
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
          ...(record(root.image) && root.image.publisherSupport !== undefined
            ? ['publisherSupport']
            : ['architecture']),
        ],
      ],
      ['egress', ['mode']],
      ['ingress', ['profile']],
      ['routing', ['profile', 'destinationCidrs']],
    ] as const)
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
