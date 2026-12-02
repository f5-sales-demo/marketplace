import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
if (!python) throw new Error('Qualified Python prerequisite required');
const bootstrap = 'aac3ade3f7d90fbf63e3ea0c46120a0cfbd159e1e503dde04721979507a1548b';
const terraform = '1adb12a74e822f9e41db5716c1b07e361bd488aaf984d5bb6b315ec07b2b7525';
function select(script: string, functionName: string, providerRole: string, provider: string, tf = terraform) {
  const code =
    'import importlib.util,json,sys\ns=importlib.util.spec_from_file_location("reader",sys.argv[1]);m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m)\nprint(json.dumps(getattr(m,sys.argv[2])(json.loads(sys.argv[3]))))';
  return Bun.spawnSync([
    python,
    '-I',
    '-B',
    '-c',
    code,
    resolve(import.meta.dir, '../scripts', script),
    functionName,
    JSON.stringify({
      bootstrap: { sha256: bootstrap },
      terraform: { sha256: tf },
      [providerRole]: { sha256: provider },
    }),
  ]);
}
test('Python creation reader admits the same current XC executable as TypeScript', () => {
  const result = select(
    'xcsh_creation_reader.py',
    'select_xcsh_pins',
    'xcsh',
    '40a1455cd0a228fe9316081f5d7731006b909c4daf8d4252a1c4ef2f75ec9f64',
  );
  expect(result.exitCode).toBe(0);
});
test('Python creation reader rejects superseded XC executables', () => {
  for (const hash of [
    '6b824230418d6acfda3b44c7e8def6dee3cfc03f25ca3f0766b6d5cf528c661d',
    '542d99d1905fe03fadce8a889390751b3ad1531f367ef678cf03d97204ef7cc1',
    'b4ac1a7018662b26143f592b4404560f86c99299b099c9289e92a3443223dfcc',
  ])
    expect(select('xcsh_creation_reader.py', 'select_xcsh_pins', 'xcsh', hash).exitCode).not.toBe(0);
});
test('Python Google reader admits only the current executable tuple', () => {
  expect(
    select(
      'gcp_provider_reader.py',
      'select_provider_pins',
      'provider',
      '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0',
    ).exitCode,
  ).toBe(0);
  expect(
    select(
      'gcp_provider_reader.py',
      'select_provider_pins',
      'provider',
      '1c620693bca3fe61c3b8ce8d313f3c6dc35648f2246784e5d92fe3d22e0dfd9f',
      '00a240950f88f51a03ad90975f1647737e40ddcd5df30a703fd840aa07dccced',
    ).exitCode,
  ).not.toBe(0);
});
