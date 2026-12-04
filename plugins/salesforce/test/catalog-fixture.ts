import { CommandCatalog } from '../src/sf/command-catalog';
import fixture from './fixtures/commands.json';
export const fixtureCatalog = () =>
  new CommandCatalog({
    executable: () => '/synthetic/sf',
    identity: async () => 'synthetic-identity',
    exec: async (_path, args) => ({
      stdout: JSON.stringify(
        args[0] === 'version'
          ? { cliVersion: '2.160.6' }
          : args[0] === 'plugins'
            ? [{ name: 'synthetic', version: '1.0.0' }]
            : fixture,
      ),
      exitCode: 0,
    }),
  });
