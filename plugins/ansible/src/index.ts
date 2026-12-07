import { spawn } from 'node:child_process';
import { access, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Args = Record<string, unknown>;
type Section =
  | { kind: 'fields'; values: Record<string, string | number> }
  | { kind: 'table'; columns: { key: string; label: string }[]; rows: Record<string, string>[] };
type View = { summary: string; sections: Section[]; warnings?: string[] };
type Result = {
  content: { type: 'text'; text: string }[];
  details: { view: View; data: Args };
  isError?: boolean;
};
type Context = { cwd: string; ui: { notify(message: string, type?: 'error' | 'info'): void } };
type StopReason = 'canceled' | 'timed out' | 'output limit exceeded';

interface Host {
  host: { findExecutable(name: string): string | undefined };
  on(event: 'session_shutdown', handler: () => void): void;
  registerCommand(
    name: string,
    command: { description: string; handler: (args: string, context: Context) => void },
  ): void;
  registerTool(tool: {
    name: string;
    label: string;
    description: string;
    parameters: unknown;
    execute: (
      id: string,
      args: Args,
      signal: AbortSignal | undefined,
      update: unknown,
      context: Context,
    ) => Promise<Result>;
    presentation: { result: (result: Result) => View };
  }): void;
  sendMessage(message: { customType: string; content: string; display: true; presentation: View }): void;
}

const guide = 'https://f5-sales-demo.github.io/ansible/en/quickstart/';
const repository = 'https://github.com/f5-sales-demo/ansible';
const script = fileURLToPath(new URL('./runner.py', import.meta.url));
const defaultTimeout = 1800;
const playbookProperties = {
  playbook: { type: 'string', description: 'Path to a trusted local playbook' },
  inventory: { type: 'string', description: 'Path to the inventory file or directory' },
  project: { type: 'string', description: 'Controller working directory, defaulting to the playbook directory' },
  timeoutSeconds: { type: 'integer', minimum: 1, maximum: defaultTimeout },
};
const playbookRequired = ['playbook', 'inventory'];
const actions = {
  guide: {
    description: 'Show the public F5 Distributed Cloud Ansible guide and examples.',
    properties: {},
    required: [],
  },
  status: {
    description: 'Verify the Ansible controller environment and report versions.',
    properties: {},
    required: [],
  },
  doc: {
    description: 'Look up module options with ansible-doc.',
    properties: { module: { type: 'string', description: 'Module name, such as ansible.builtin.uri' } },
    required: ['module'],
  },
  validate: {
    description: 'Validate the selected Ansible playbook syntax.',
    properties: playbookProperties,
    required: playbookRequired,
  },
  check: {
    description: 'Run the selected trusted playbook in Ansible check mode.',
    properties: playbookProperties,
    required: playbookRequired,
  },
  run: {
    description: 'Run the selected trusted playbook against its inventory when requested by the operator.',
    properties: playbookProperties,
    required: playbookRequired,
  },
  cancel: { description: 'Request cancellation of the current Ansible action.', properties: {}, required: [] },
} as const;
type Action = keyof typeof actions;

function runProcess(python: string, args: string[], cwd: string, signal: AbortSignal, timeout: number) {
  type ProcessResult = { code: number | null; stdout: string; stopped?: StopReason };
  if (signal.aborted) return Promise.resolve<ProcessResult>({ code: null, stdout: '', stopped: 'canceled' });
  return new Promise<ProcessResult>((done, fail) => {
    const child = spawn(python, [script, ...args], {
      cwd,
      env: { ...process.env, PATH: `${dirname(python)}:${process.env.PATH ?? ''}` },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const output: Buffer[] = [];
    let size = 0;
    let stopped: StopReason | undefined;
    let kill: ReturnType<typeof setTimeout> | undefined;
    function stop(reason: StopReason) {
      if (stopped || child.exitCode !== null) return;
      stopped = reason;
      child.kill('SIGTERM');
      kill = setTimeout(() => child.kill('SIGKILL'), 15000);
      kill.unref();
    }

    const abort = () => stop('canceled');
    const timer = setTimeout(() => stop('timed out'), timeout * 1000);
    timer.unref();
    signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= 4 * 1024 * 1024) output.push(chunk);
      else stop('output limit exceeded');
    });
    child.once('error', () => fail(new Error('Could not start the Ansible controller Python.')));
    child.once('close', (code) => {
      clearTimeout(timer);
      clearTimeout(kill);
      signal.removeEventListener('abort', abort);
      done({ code, stdout: Buffer.concat(output).toString('utf8'), stopped });
    });
  });
}

function outcome(summary: string, data: Args = {}, sections: Section[] = [], isError = false): Result {
  return {
    content: [{ type: 'text', text: JSON.stringify({ summary, ...data }, null, 2) }],
    details: { data, view: { summary, sections } },
    isError,
  };
}

function fields(values: Record<string, string | number>): Section {
  return { kind: 'fields', values };
}

async function selectedPath(cwd: string, value: unknown, name: string, kind?: 'file' | 'directory') {
  if (typeof value !== 'string' || !value.trim() || /\p{Cc}/u.test(value)) {
    throw new Error(`${name} must be a path.`);
  }
  const path = resolve(cwd, value);
  const info = await stat(path).catch(() => undefined);
  if (
    !(kind === 'file'
      ? info?.isFile()
      : kind === 'directory'
        ? info?.isDirectory()
        : info?.isFile() || info?.isDirectory())
  ) {
    throw new Error(`${name} does not identify a ${kind ?? 'file or directory'}.`);
  }
  return path;
}

async function controller(pi: Host) {
  if (process.platform !== 'linux') {
    throw new Error('Ansible execution is qualified on Ubuntu. Use /ansible guide for controller setup.');
  }
  const names = ['ansible-playbook', 'ansible-doc', 'ansible-runner'];
  const paths = await Promise.all(
    names.map(async (name) => {
      const path = pi.host.findExecutable(name);
      if (!path) throw new Error(`${name} is missing from PATH. Activate the Ansible controller environment.`);
      return realpath(path);
    }),
  );
  const bin = dirname(paths[2]);
  const python = join(bin, 'python3');
  if (
    paths.some((path) => dirname(path) !== bin) ||
    !(await access(python).then(
      () => true,
      () => false,
    ))
  ) {
    throw new Error('Activate one Python environment containing ansible-core and ansible-runner.');
  }
  return python;
}

async function execute(pi: Host, action: Exclude<Action, 'cancel'>, args: Args, cwd: string, signal: AbortSignal) {
  if (action === 'guide') {
    return outcome('F5 Distributed Cloud Ansible', { guide, repository }, [
      fields({ 'English quickstart': guide, 'Examples and generator': repository }),
    ]);
  }
  const python = await controller(pi);
  if (action === 'status' || action === 'doc') {
    if (
      action === 'doc' &&
      (typeof args.module !== 'string' || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(args.module))
    ) {
      throw new Error('module must be a valid Ansible module name.');
    }
    const command = action === 'doc' ? ['doc', String(args.module)] : ['status'];
    const result = await runProcess(python, command, cwd, signal, 30);
    if (result.stopped) return outcome(`Ansible ${action} ${result.stopped}`, { status: result.stopped }, [], true);
    if (result.code !== 0) {
      throw new Error(
        action === 'status' ? 'Ansible controller readiness failed.' : 'Module documentation was unavailable.',
      );
    }
    const data = JSON.parse(result.stdout);
    if (action === 'status') {
      return outcome('Ansible controller ready', data, [fields(data)]);
    }
    const documentation = data[args.module as string];
    if (!documentation?.doc) throw new Error('Module documentation was unavailable.');
    const options = Object.entries(documentation.doc.options ?? {}).map(([name, value]) => {
      const option = value as { type?: string; required?: boolean; description?: string[] };
      return {
        name,
        type: option.type ?? '',
        required: option.required ? 'yes' : '',
        description: Array.isArray(option.description)
          ? option.description.join(' ')
          : String(option.description ?? ''),
      };
    });
    return outcome(
      documentation.doc.short_description ?? String(args.module),
      {
        module: args.module,
        documentation,
      },
      [
        fields({ Module: String(args.module) }),
        {
          kind: 'table',
          columns: [
            { key: 'name', label: 'Option' },
            { key: 'type', label: 'Type' },
            { key: 'required', label: 'Required' },
            { key: 'description', label: 'Description' },
          ],
          rows: options,
        },
      ],
    );
  }

  const timeout = args.timeoutSeconds ?? defaultTimeout;
  if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > defaultTimeout) {
    throw new Error(`timeoutSeconds must be an integer from 1 to ${defaultTimeout}.`);
  }
  const [playbook, inventory] = await Promise.all([
    selectedPath(cwd, args.playbook, 'Playbook', 'file'),
    selectedPath(cwd, args.inventory, 'Inventory'),
  ]);
  const project =
    args.project === undefined ? dirname(playbook) : await selectedPath(cwd, args.project, 'Project', 'directory');
  const result = await runProcess(python, [action, playbook, inventory], project, signal, timeout);
  const report = result.code === 0 && result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
  const status = result.stopped ?? report?.status ?? 'startup failed';
  const recap = report?.recap ?? {};
  const failedTasks = report?.failedTasks ?? [];
  const sections: Section[] = [
    fields({
      Action: action,
      Project: project,
      Playbook: playbook,
      Inventory: inventory,
      'Exit code': report?.exitCode ?? 'Unavailable',
      ...recap,
    }),
  ];
  if (failedTasks.length) {
    sections.push({
      kind: 'table',
      columns: [
        { key: 'task', label: 'Failed task' },
        { key: 'host', label: 'Target' },
      ],
      rows: failedTasks,
    });
  }
  const changes = typeof recap.changed === 'number' ? ` · changed=${recap.changed}` : '';
  const response = outcome(
    `Ansible ${action}: ${status}${changes}`,
    {
      ...report,
      status,
      action,
      project,
      playbook,
      inventory,
      recap,
      failedTasks,
    },
    sections,
    status !== 'passed',
  );
  const warnings = [];
  if (report?.omittedFailures) warnings.push(`${report.omittedFailures} additional failed task events omitted.`);
  if (status === 'canceled' || status === 'timed out') warnings.push('Check the target for completed changes.');
  if (warnings.length) response.details.view.warnings = warnings;
  return response;
}

export default function ansible(pi: Host) {
  let active: AbortController | undefined;
  async function perform(action: Action, args: Args, cwd: string, outerSignal?: AbortSignal) {
    const { properties, required } = actions[action];
    if (
      Object.keys(args).some((key) => !Object.hasOwn(properties, key)) ||
      required.some((key) => !Object.hasOwn(args, key))
    ) {
      return outcome(`Invalid arguments for Ansible ${action}.`, {}, [], true);
    }
    if (action === 'cancel') {
      if (!active) return outcome('No Ansible action is running.');
      active.abort();
      return outcome('Requested Ansible cancellation.');
    }
    if (action === 'guide') return execute(pi, action, args, cwd, new AbortController().signal);
    if (active) return outcome('An Ansible action is running. Use /ansible cancel.', {}, [], true);
    const operation = new AbortController();
    active = operation;
    const signal = outerSignal ? AbortSignal.any([operation.signal, outerSignal]) : operation.signal;
    try {
      return await execute(pi, action, args, cwd, signal);
    } catch (error) {
      const summary = signal.aborted
        ? 'Ansible action canceled'
        : error instanceof Error
          ? error.message
          : 'Ansible action failed.';
      return outcome(summary, {}, [], true);
    } finally {
      active = undefined;
    }
  }

  for (const action of Object.keys(actions) as Action[]) {
    const { description, properties, required } = actions[action];
    pi.registerTool({
      name: `ansible_${action}`,
      label: `Ansible ${action}`,
      description,
      parameters: { type: 'object', properties, required, additionalProperties: false },
      execute: (_id, args, signal, _update, context) => perform(action, args, context.cwd, signal),
      presentation: { result: (result) => result.details.view },
    });
  }

  pi.registerCommand('ansible', {
    description: 'Ansible guide, status, doc, validate, check, run, or cancel',
    handler(input, context) {
      const [name] = input.trim().split(/\s+/, 1);
      const action = name || 'status';
      if (!Object.hasOwn(actions, action)) {
        context.ui.notify('Unknown Ansible action.', 'error');
        return;
      }
      let args: Args;
      try {
        const parsed = JSON.parse(input.trim().slice(name.length).trim() || '{}');
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error();
        args = parsed;
      } catch {
        context.ui.notify('Supply arguments as a JSON object.', 'error');
        return;
      }
      void perform(action as Action, args, context.cwd).then((result) => {
        pi.sendMessage({
          customType: 'ansible',
          content: result.content[0].text,
          display: true,
          presentation: result.details.view,
        });
      });
    },
  });
  pi.on('session_shutdown', () => active?.abort());
}
