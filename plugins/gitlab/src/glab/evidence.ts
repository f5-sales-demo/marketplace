const hidden = '[redacted]';
const sensitiveName =
  /^(?:(?:private|access|refresh|id|auth|job|oauth|gitlab(?:[-_]?access)?)[-_]?token|token|client[-_]?secret|secret(?:[-_]?value)?|password|private[-_]?key|access[-_]?key|authorization|cookie|set[-_]?cookie)$/i;
const credentialAssignment =
  /\b((?:private[-_]?token|access[-_]?token|refresh[-_]?token|id[-_]?token|auth[-_]?token|job[-_]?token|oauth[-_]?token|gitlab[-_]?(?:access[-_]?)?token|token|client[-_]?secret|secret[-_]?value|secret|password|private[-_]?key|access[-_]?key)["']?\s*[:=]\s*)(\[redacted\]|"[^"\r\n]*"|'[^'\r\n]*'|[^,\s;&}\]"']+)/gi;

function redactKnownValues(text: string, secrets: readonly string[]): string {
  for (const secret of secrets) {
    if (secret && secret !== hidden) text = text.replaceAll(secret, hidden);
  }
  return text;
}

export function sanitizeGlabText(text: string, secrets: readonly string[] = []): string {
  return (
    redactKnownValues(text, secrets)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: remove terminal control sequences from CLI evidence
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/g, '')
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, hidden)
      .replace(/(\b(?:authorization|(?:(?:set-)?cookie))\s*:\s*)[^\r\n]+/gi, `$1${hidden}`)
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${hidden}`)
      .replace(credentialAssignment, (_match, prefix: string, value: string) => {
        const quote = value.startsWith('"') || value.startsWith("'") ? value[0] : '';
        return prefix + quote + hidden + quote;
      })
      .replace(/\b(?:glpat|gloas|glrt|gldt|glcbt|glptt|glft|glsoat|glimt)-[a-zA-Z0-9_-]{8,}/g, hidden)
      .replace(/(\bhttps?:\/\/)[^@\s/"']+:[^@\s/"']+@/gi, `$1${hidden}@`)
  );
}

export function sanitizeGlabValue(value: unknown, secrets: readonly string[] = []): unknown {
  if (typeof value === 'string') return sanitizeGlabText(value, secrets);
  if (Array.isArray(value)) return value.map((entry) => sanitizeGlabValue(entry, secrets));
  if (value && typeof value === 'object') {
    const data = value as Record<string, unknown>;
    const secretRecord = typeof data.variable_type === 'string' && typeof data.key === 'string';
    return Object.fromEntries(
      Object.entries(data).map(([key, entry]) => [
        sanitizeGlabText(key, secrets),
        (sensitiveName.test(key) || (secretRecord && key === 'value')) && entry != null && entry !== ''
          ? hidden
          : sanitizeGlabValue(entry, secrets),
      ]),
    );
  }
  return value;
}

export function sanitizeGlabOutput(output: string, secrets: readonly string[] = []): string {
  try {
    const decoded: unknown = JSON.parse(output);
    const safe = sanitizeGlabValue(decoded, secrets);
    return JSON.stringify(decoded) === JSON.stringify(safe) ? output : JSON.stringify(safe, null, 2);
  } catch {
    return sanitizeGlabText(output, secrets);
  }
}

function secretValue(arg: string): string | undefined {
  const match = arg.match(/^([^:=]+)[:=]\s*([\s\S]+)$/);
  if (!match || !sensitiveName.test(match[1].trim())) return;
  return match[2].replace(/^(?:Bearer|Basic)\s+/i, '');
}

function secretOption(flag: string): boolean {
  return flag.startsWith('--') && sensitiveName.test(flag.slice(2));
}

export function glabArgvEvidence(args: readonly string[]): { safe: string[]; secrets: string[] } {
  const safe: string[] = [];
  const secrets: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const equal = arg.indexOf('=');
    const flag = equal === -1 ? arg : arg.slice(0, equal);
    if (secretOption(flag)) {
      if (equal !== -1) {
        secrets.push(arg.slice(equal + 1));
        safe.push(`${flag}=${hidden}`);
      } else {
        safe.push(flag);
        if (index + 1 < args.length) {
          secrets.push(args[++index]);
          safe.push(hidden);
        }
      }
      continue;
    }

    const option = arg.match(/^((?:--(?:header|field|raw-field|form)=)|(?:-i*[fFH]=?))([\s\S]+)$/);
    const value = option?.[2] ?? arg;
    const credential = secretValue(value);
    if (credential) secrets.push(credential);
    safe.push((option?.[1] ?? '') + sanitizeGlabText(value));
  }
  return { safe, secrets };
}
