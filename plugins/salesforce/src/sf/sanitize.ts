const secretKey =
  /^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|password|authorization|sfdxAuthUrl|authUrl|session[-_]?id|private[-_]?key|cookie|set-cookie|security[-_]?token|api[-_]?key|session[-_]?key)$/i;

/** Sanitize at the transport boundary, before errors, evidence or presentation exist. */
export function sanitize<T>(input: T): T {
  if (typeof input === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      /* Plain CLI output. */
    }
    if (parsed && typeof parsed === 'object') return JSON.stringify(sanitize(parsed)) as T;
    return input
      .replace(/force:\/\/[^\s"'<>]+/gi, '[REDACTED AUTH URL]')
      .replace(
        /(["']?(?:access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|password|session[-_]?id|security[-_]?token|api[-_]?key|session[-_]?key)["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&,;}]+)/gi,
        '$1"[REDACTED]"',
      )
      .replace(/(bearer\s+)[^\s"',;]+/gi, '$1[REDACTED]')
      .replace(
        /((?:authorization|cookie|set-cookie|security[-_]?token|api[-_]?key|session[-_]?key)\s*:\s*)[^\r\n]+/gi,
        '$1[REDACTED]',
      )
      .replace(
        /((?:access[ _-]?token|refresh[ _-]?token|id[ _-]?token|client[ _-]?secret|password|session[ _-]?id)\s*[=:|│]\s*)[^\s|│]+/gi,
        '$1[REDACTED]',
      )
      .replace(
        /((?:access[-_]?token|refresh[-_]?token|client[-_]?secret|password|session[-_]?id)\s*[=:]\s*)[^\s&,;"']+/gi,
        '$1[REDACTED]',
      )
      .replace(/([?&](?:access_token|refresh_token|token|code|client_secret)=)[^&#\s]+/gi, '$1[REDACTED]') as T;
  }
  if (Array.isArray(input)) return input.map(sanitize) as T;
  if (input && typeof input === 'object') {
    return Object.fromEntries(
      Object.entries(input).map(([key, value]) => [key, secretKey.test(key) ? '[REDACTED]' : sanitize(value)]),
    ) as T;
  }
  return input;
}

const redacted = '[REDACTED]';

export function salesforceArgvEvidence(argv: readonly string[]) {
  const secrets = new Set<string>();
  const args = [...argv];
  let withheld = false;
  function secret(value: string | undefined, header: boolean) {
    withheld = true;
    if (!value) return;
    secrets.add(value);
    if (header) {
      const separator = value.indexOf(':');
      if (separator >= 0) {
        const content = value.slice(separator + 1).trim();
        if (content) secrets.add(content);
        const token = /^(?:Bearer|Basic)\s+(.+)$/i.exec(content)?.[1];
        if (token) secrets.add(token);
      }
    }
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const equal = arg.indexOf('=');
    const flag = arg.slice(0, equal < 0 ? undefined : equal);
    const header = flag === '--header' || /^-[a-z]*[hH]$/i.test(flag);
    if ((flag.startsWith('--') && (header || secretKey.test(flag.slice(2)))) || header) {
      if (equal >= 0) {
        secret(arg.slice(equal + 1), header);
        args[i] = `${flag}=${redacted}`;
      } else if (i + 1 < argv.length) {
        secret(argv[i + 1], header);
        args[++i] = redacted;
      }
      continue;
    }
    const shortHeader = arg.match(/^(-[iS]*[hH])=?(.+)$/);
    if (shortHeader?.[2].includes(':')) {
      secret(shortHeader[2], true);
      args[i] = `${shortHeader[1]}${redacted}`;
      continue;
    }
    args[i] = sanitize(arg);
    withheld ||= args[i] !== arg;
  }
  return { args, secrets: [...secrets], withheld };
}

export function redactSalesforceEchoes<T>(value: T, argv: readonly string[]): T {
  const { secrets } = salesforceArgvEvidence(argv);
  const redact = (text: string) =>
    sanitize(
      secrets.reduce(
        (safe, value) => safe.replaceAll(JSON.stringify(value).slice(1, -1), redacted).replaceAll(value, redacted),
        text,
      ),
    );
  if (typeof value === 'string') return redact(value) as T;
  if (value && typeof value === 'object' && 'stdout' in value && 'stderr' in value)
    return { ...value, stdout: redact(String(value.stdout)), stderr: redact(String(value.stderr)) };
  return sanitize(value);
}
