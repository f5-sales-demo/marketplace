const hidden = '[redacted]';
const sensitiveName =
  /^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|secret(?:[-_]?value)?|password|admin[-_]?password|account[-_]?key|primary[-_]?key|secondary[-_]?key|connection[-_]?string|private[-_]?key|authorization|sas[-_]?token)$/i;

export function sanitizeAzureText(text: string): string {
  return (
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: remove terminal control sequences from CLI evidence
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/g, '')
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, hidden)
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${hidden}`)
      .replace(/([?&]sig=)[^&#\s"'<>]+/gi, `$1${hidden}`)
      .replace(
        /\b((?:access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|admin[-_]?password|password|account[-_]?key|primary[-_]?key|secondary[-_]?key|private[-_]?key|sas[-_]?token)\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^;\s,]+)(?=\s|$|[;,])/gi,
        `$1${hidden}`,
      )
  );
}

export function sanitizeAzureValue(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeAzureText(value);
  if (Array.isArray(value)) return value.map(sanitizeAzureValue);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        sanitizeAzureText(key),
        sensitiveName.test(key) && entry != null && entry !== '' ? hidden : sanitizeAzureValue(entry),
      ]),
    );
  return value;
}

export function sanitizeAzureOutput(output: string): string {
  try {
    const parsed = JSON.parse(output);
    const safe = sanitizeAzureValue(parsed);
    return JSON.stringify(safe) === JSON.stringify(parsed) ? output : JSON.stringify(safe, null, 2);
  } catch {
    return sanitizeAzureText(output);
  }
}

export function sanitizeAzureArgv(argv: string[]): string[] {
  return argv.map((arg, index) => {
    const [flag, value] = arg.split('=', 2);
    if (flag.startsWith('--') && sensitiveName.test(flag.slice(2)) && value !== undefined) return `${flag}=${hidden}`;
    const previous = argv[index - 1];
    if (previous?.startsWith('--') && sensitiveName.test(previous.slice(2))) return hidden;
    return sanitizeAzureText(arg);
  });
}
