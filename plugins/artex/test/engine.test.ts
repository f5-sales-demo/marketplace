import { expect, test } from 'bun:test';
import { type CommandResult, type CommandRunner, detectHost } from '../src/setup/engine';

function runner(table: Record<string, Partial<CommandResult> | null>): CommandRunner {
  return async (argv) => {
    const key = argv.join(' ');
    const entry = table[key];
    if (entry === undefined) return { code: 127, stdout: '', stderr: `${key}: not found` };
    if (entry === null) return { code: 1, stdout: '', stderr: '' };
    return { code: entry.code ?? 0, stdout: entry.stdout ?? '', stderr: entry.stderr ?? '' };
  };
}

const tools = {
  'curl --version': { stdout: 'curl 8.5.0' },
  'python3 --version': { stdout: 'Python 3.12.3' },
  'bash --version': { stdout: 'GNU bash 5.2' },
  'tar --version': { stdout: 'tar 1.35' },
};

test('rootless Podman with a Compose provider is the preferred host', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'podman --version': { stdout: 'podman version 4.9.3' },
      'podman info --format {{.Host.Security.Rootless}}': { stdout: 'true\n' },
      'podman compose version': { stderr: 'Docker Compose version v2.3.3\n' },
    }),
  );
  expect(detection.engine).toBe('podman');
  expect(detection.rootless).toBe(true);
  expect(detection.compose).toEqual(['podman', 'compose']);
  expect(detection.composeVersion).toContain('Docker Compose version');
  expect(detection.missing).toEqual([]);
});

test('a rootful Podman is reported, not silently accepted', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'podman --version': { stdout: 'podman version 4.9.3' },
      'podman info --format {{.Host.Security.Rootless}}': { stdout: 'false\n' },
      'podman compose version': { stdout: 'Docker Compose version v2.24.6' },
    }),
  );
  expect(detection.engine).toBe('podman');
  expect(detection.rootless).toBe(false);
  expect(detection.notes.join(' ')).toContain('rootless');
});

test('Docker is used only when Podman is absent, and says so', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'docker --version': { stdout: 'Docker version 27.0.0' },
      'docker compose version': { stdout: 'Docker Compose version v2.29.0' },
    }),
  );
  expect(detection.engine).toBe('docker');
  expect(detection.compose).toEqual(['docker', 'compose']);
  expect(detection.notes.join(' ')).toContain('Podman is absent');
});

test('a missing Compose provider is independent of a working engine', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'podman --version': { stdout: 'podman version 4.9.3' },
      'podman info --format {{.Host.Security.Rootless}}': { stdout: 'true\n' },
      'sudo -n true': { code: 0 },
      'apt-cache show docker-compose-v2': { stdout: 'Package: docker-compose-v2' },
    }),
  );
  expect(detection.engine).toBe('podman');
  expect(detection.compose).toBeUndefined();
  expect(detection.missing.join(' ')).toContain('no Compose provider');
  expect(detection.composeInstallable).toBe(true);
  expect(detection.composeInstall).toEqual(['sudo', '-n', 'apt-get', 'install', '-y', 'docker-compose-v2']);
  expect(detection.notes.join(' ')).toContain('apt-get install -y docker-compose-v2');
});

test('macOS installs the Compose provider with Homebrew', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'podman --version': { stdout: 'podman version 5.2.0' },
      'podman info --format {{.Host.Security.Rootless}}': { stdout: 'true\n' },
      'brew --version': { stdout: 'Homebrew 4.3.0' },
    }),
  );
  expect(detection.composeInstall).toEqual(['brew', 'install', 'docker-compose']);
  expect(detection.missing.join(' ')).toContain('no Compose provider');
});

test('without passwordless sudo the Compose gap is not called installable', async () => {
  const detection = await detectHost(
    runner({
      ...tools,
      'podman --version': { stdout: 'podman version 4.9.3' },
      'podman info --format {{.Host.Security.Rootless}}': { stdout: 'true\n' },
      'apt-cache show docker-compose-v2': { stdout: 'Package: docker-compose-v2' },
    }),
  );
  expect(detection.composeInstallable).toBe(false);
  expect(detection.missing.join(' ')).toContain('no Compose provider');
});

test('an absent engine and absent tools are each named', async () => {
  const detection = await detectHost(runner({}));
  expect(detection.engine).toBeUndefined();
  expect(detection.missing).toContain('no container engine: install rootless Podman (or Docker)');
  for (const tool of ['curl', 'python3', 'bash', 'tar']) {
    expect(detection.missing.join(' ')).toContain(`${tool} is not on PATH`);
  }
});
