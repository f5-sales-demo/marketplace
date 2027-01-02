const hidden = '[redacted]';
const sensitiveNames =
  '(?:aws[-_]?)?(?:access[-_]?(?:key(?:[-_]?id)?|token)|secret[-_]?(?:access[-_]?key|key|value|string|binary)|session[-_]?token|security[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|client[-_]?token|auth(?:orization)?[-_]?token|password(?:[-_]?data)?|private[-_]?key(?:[-_]?material)?|authorization|token|secret|key[-_]?material|user[-_]?data|x[-_]?amz[-_]?(?:credential|security[-_]?token|signature))';
const sensitiveName = new RegExp(`^${sensitiveNames}$`, 'i');
const assignment = new RegExp(
  `("(?:${sensitiveNames})"\\s*:\\s*|\\b(?:${sensitiveNames})\\b\\s*[=:]\\s*)(?:"(?:\\\\.|[^"\\r\\n])*"|'[^'\\r\\n]*'|[^\\s,;}&]+)`,
  'gi',
);

export function sanitizeAwsText(text: string): string {
  return (
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: remove terminal controls from provider evidence
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/g, '')
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, hidden)
      .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, hidden)
      .replace(/\bAWS4-HMAC-SHA256[ \t]+[^\r\n'"}]+/gi, hidden)
      .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, hidden)
      .replace(assignment, (_match, prefix: string) =>
        prefix.startsWith('"') ? `${prefix}"${hidden}"` : `${prefix}${hidden}`,
      )
  );
}

export function sanitizeAwsValue(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeAwsText(value);
  if (Array.isArray(value)) return value.map(sanitizeAwsValue);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const label = record.Key ?? record.Name ?? record.ParameterKey;
    const sensitivePair = typeof label === 'string' && sensitiveName.test(label);
    return Object.fromEntries(
      Object.entries(record).map(([key, entry]) => [
        sanitizeAwsText(key),
        (sensitiveName.test(key) || (sensitivePair && ['Value', 'ParameterValue'].includes(key))) &&
        entry != null &&
        entry !== ''
          ? hidden
          : sanitizeAwsValue(entry),
      ]),
    );
  }
  return value;
}

export function sanitizeAwsOutput(output: string, secretArgs: readonly string[] = []): string {
  // Redact exact argv echoes even when a value was JSON escaped in the response.
  const scrubEchoes = (text: string) =>
    secretArgs.reduce(
      (value, secret) =>
        secret ? value.replaceAll(JSON.stringify(secret).slice(1, -1), hidden).replaceAll(secret, hidden) : value,
      text,
    );
  const filtered = scrubEchoes(output);
  try {
    const parsed: unknown = JSON.parse(filtered);
    const safe = sanitizeAwsValue(parsed);
    return JSON.stringify(safe) === JSON.stringify(parsed) ? filtered : JSON.stringify(safe, null, 2);
  } catch {
    return sanitizeAwsText(filtered);
  }
}

export function awsArgvEvidence(argv: readonly string[]) {
  const values: string[] = [];
  let redactValue = false;
  const command = argv.map((arg) => {
    if (redactValue) {
      redactValue = false;
      values.push(arg);
      return hidden;
    }
    const separator = arg.indexOf('=');
    const flag = separator < 0 ? arg : arg.slice(0, separator);
    if (flag.startsWith('--') && sensitiveName.test(flag.slice(2))) {
      if (separator < 0) {
        redactValue = true;
        return flag;
      }
      values.push(arg.slice(separator + 1));
      return `${flag}=${hidden}`;
    }
    return sanitizeAwsOutput(arg);
  });
  return { command, values };
}
