export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (argv: readonly string[], timeoutMs?: number) => Promise<CommandResult>;

export type EngineKind = 'podman' | 'docker';

export interface HostDetection {
  engine?: EngineKind;
  /** argv prefix for compose, for example ["podman", "compose"]. */
  compose?: readonly string[];
  /** Version text for the engine and the compose provider, for the reviewed plan. */
  engineVersion?: string;
  composeVersion?: string;
  rootless?: boolean;
  /** Human-readable problems, in the order they were found. */
  missing: string[];
  notes: string[];
  /** True when a missing Compose provider can be installed from the distribution. */
  composeInstallable: boolean;
  tools: { curl: boolean; python3: boolean; bash: boolean; tar: boolean; sha256sum: boolean };
}

function firstLine(result: CommandResult): string | undefined {
  const line = `${result.stdout}\n${result.stderr}`.split('\n').find((entry) => entry.trim().length > 0);
  return line?.trim();
}

const COMPOSE_INSTALL_ARGV = ['sudo', '-n', 'apt-get', 'install', '-y', 'docker-compose-v2'] as const;

export function composeInstallCommand(): readonly string[] {
  return COMPOSE_INSTALL_ARGV;
}

async function available(run: CommandRunner, argv: readonly string[], timeoutMs = 15_000): Promise<boolean> {
  try {
    return (await run(argv, timeoutMs)).code === 0;
  } catch {
    return false;
  }
}

/**
 * Detect the container engine and the Compose provider independently: one host may have a
 * working engine and no Compose, and the reviewed plan must say which is which.
 */
export async function detectHost(run: CommandRunner): Promise<HostDetection> {
  const missing: string[] = [];
  const notes: string[] = [];
  const tools = {
    curl: await available(run, ['curl', '--version']),
    python3: await available(run, ['python3', '--version']),
    bash: await available(run, ['bash', '--version']),
    tar: await available(run, ['tar', '--version']),
    sha256sum: await available(run, ['sha256sum', '--version']),
  };
  for (const [name, present] of Object.entries(tools)) {
    if (!present) missing.push(`${name} is not on PATH`);
  }

  const detection: HostDetection = { missing, notes, composeInstallable: false, tools };

  const podmanVersion = await run(['podman', '--version'], 15_000).catch(() => undefined);
  if (podmanVersion?.code === 0) {
    detection.engine = 'podman';
    detection.engineVersion = firstLine(podmanVersion);
    const rootless = await run(['podman', 'info', '--format', '{{.Host.Security.Rootless}}'], 20_000).catch(
      () => undefined,
    );
    detection.rootless = rootless?.code === 0 && rootless.stdout.trim() === 'true';
    if (!detection.rootless) {
      notes.push('Podman is installed without rootless mode; ARTEX must not run containers as root.');
    }
  } else {
    const dockerVersion = await run(['docker', '--version'], 15_000).catch(() => undefined);
    if (dockerVersion?.code === 0) {
      detection.engine = 'docker';
      detection.engineVersion = firstLine(dockerVersion);
      notes.push('Podman is absent, so Docker is used.');
    } else {
      missing.push('no container engine: install rootless Podman (or Docker)');
    }
  }

  if (detection.engine === 'podman') {
    const compose = await run(['podman', 'compose', 'version'], 20_000).catch(() => undefined);
    if (compose?.code === 0) {
      detection.compose = ['podman', 'compose'];
      detection.composeVersion = firstLine(compose)
        ?.replace(/^>{3,}.*$/gm, '')
        .trim();
    } else {
      const legacy = await run(['podman-compose', '--version'], 15_000).catch(() => undefined);
      if (legacy?.code === 0) {
        detection.compose = ['podman-compose'];
        detection.composeVersion = firstLine(legacy);
      }
    }
  } else if (detection.engine === 'docker') {
    const compose = await run(['docker', 'compose', 'version'], 20_000).catch(() => undefined);
    if (compose?.code === 0) {
      detection.compose = ['docker', 'compose'];
      detection.composeVersion = firstLine(compose);
    } else {
      const legacy = await run(['docker-compose', '--version'], 15_000).catch(() => undefined);
      if (legacy?.code === 0) {
        detection.compose = ['docker-compose'];
        detection.composeVersion = firstLine(legacy);
      }
    }
  }

  if (!detection.compose) {
    missing.push('no Compose provider: install docker-compose-v2 (distribution package) or podman-compose');
    const sudo = await available(run, ['sudo', '-n', 'true'], 10_000);
    const packageAvailable = await available(run, ['apt-cache', 'show', 'docker-compose-v2'], 20_000);
    detection.composeInstallable = sudo && packageAvailable;
    if (detection.composeInstallable) {
      notes.push(`The reviewed plan installs the distribution helper: ${COMPOSE_INSTALL_ARGV.join(' ')}`);
    }
  }

  return detection;
}
