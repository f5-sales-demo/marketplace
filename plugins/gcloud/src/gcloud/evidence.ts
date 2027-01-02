const hidden = '[redacted]';
const sensitiveName =
  /^(?:access[-_]?token(?:[-_]?file)?|refresh[-_]?token|id[-_]?token|identity[-_]?token|trace[-_]?token|client[-_]?secret|secret(?:[-_]?value)?|token|password|api[-_]?key|encryption[-_]?key|private[-_]?key(?:[-_]?data)?|service[-_]?account[-_]?key|credentials?|credential[-_]?file[-_]?override|authorization|startup[-_]?script(?:[-_]?url)?|user[-_]?data)$/i;
const sensitiveField = sensitiveName.source.slice(1, -1);
const assignment = new RegExp(
  String.raw`((?<![\w-])["']?${sensitiveField}["']?\s*[:=]\s*)(?:"(?:[^"\\\r\n]|\\.)*"|'[^'\r\n]*'|\[redacted\]|[^\s;,\]}]+)`,
  'gi',
);

function sensitiveFlag(arg: string | undefined) {
  return arg?.startsWith('--') && sensitiveName.test(arg.slice(2).split('=', 1)[0]);
}

function isTerminalControl(code: number) {
  return code <= 31 || (code >= 127 && code <= 159);
}

export function hasTerminalControls(text: string) {
  for (const character of text) {
    if (isTerminalControl(character.charCodeAt(0))) return true;
  }
  return false;
}

function stripTerminalControls(text: string) {
  let output = '';
  for (const character of Bun.stripANSI(text)) {
    if (!isTerminalControl(character.charCodeAt(0)) || character === '\t' || character === '\n' || character === '\r') {
      output += character;
    }
  }
  return output;
}

function safeText(text: string) {
  return stripTerminalControls(text)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, hidden)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${hidden}`)
    .replace(/([?&](?:x-goog-signature|x-goog-credential|sig)=)[^&#\s"'<>]+/gi, `$1${hidden}`)
    .replace(assignment, `$1${hidden}`);
}

function redactEchoes(text: string, values: readonly string[]) {
  return values.reduce((output, value) => (value ? output.replaceAll(value, hidden) : output), text);
}

function argvSecrets(argv: readonly string[]) {
  return argv.flatMap((arg, i) => {
    if (!sensitiveFlag(arg)) return [];
    const inline = arg.indexOf('=');
    const value = inline >= 0 ? arg.slice(inline + 1) : argv[i + 1];
    return value && (inline >= 0 || !value.startsWith('--')) ? [value] : [];
  });
}

export function safeArgv(argv: readonly string[]): string[] {
  return argv.map((arg, i) => {
    const prev = argv[i - 1];
    if (sensitiveFlag(prev) && !prev.includes('=') && !arg.startsWith('--')) return hidden;
    const eq = arg.indexOf('=');
    return sensitiveFlag(arg) && eq >= 0 ? `${arg.slice(0, eq)}=${hidden}` : safeText(arg);
  });
}

export function safeValue(value: unknown, values: readonly string[] = []): unknown {
  if (typeof value === 'string') return safeText(redactEchoes(value, values));
  if (Array.isArray(value)) return value.map((entry) => safeValue(entry, values));
  if (!value || typeof value !== 'object') return value;
  const fields = value as Record<string, unknown>;
  const label = fields.key ?? fields.name;
  return Object.fromEntries(
    Object.entries(fields).map(([key, entry]) => [
      safeText(redactEchoes(key, values)),
      (sensitiveName.test(key) || (key === 'value' && typeof label === 'string' && sensitiveName.test(label))) &&
      entry != null &&
      entry !== ''
        ? hidden
        : safeValue(entry, values),
    ]),
  );
}

export function safeOutput(text: string, argv: readonly string[] = []): string {
  const values = argvSecrets(argv);
  try {
    const raw: unknown = JSON.parse(text);
    const safe = safeValue(raw, values);
    return JSON.stringify(raw) === JSON.stringify(safe) ? text : JSON.stringify(safe, null, 2);
  } catch {
    return safeText(redactEchoes(text, values));
  }
}
