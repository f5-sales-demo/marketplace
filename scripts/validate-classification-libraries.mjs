import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../', import.meta.url);
const { plugins } = JSON.parse(await readFile(new URL('.xcsh-plugin/marketplace.json', root), 'utf8'));
const identity = /^[a-z0-9][a-z0-9_:-]{0,95}$/;
const text = (value) =>
  typeof value === 'string' &&
  value.trim() &&
  value.length <= 240 &&
  [...value].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);

for (const plugin of plugins) {
  const directory = new URL(`${plugin.source}/`, root);
  const check = (condition, message) => {
    if (!condition) throw new Error(`${plugin.name}: ${message}`);
  };
  const data = await readFile(new URL('.xcsh-plugin/classifications.json', directory), 'utf8');
  check(Buffer.byteLength(data) <= 32 * 1024, 'classification library is too large');
  const library = JSON.parse(data);
  check(
    object(library) &&
      Object.keys(library).length === 2 &&
      library.version === 1 &&
      Array.isArray(library.entries) &&
      library.entries.length > 0 &&
      library.entries.length <= 32,
    'invalid library',
  );
  const ids = new Set();
  for (const entry of library.entries) {
    check(
      object(entry) &&
        Object.keys(entry).length === 4 &&
        typeof entry.id === 'string' &&
        identity.test(entry.id) &&
        !ids.has(entry.id) &&
        text(entry.intent) &&
        Array.isArray(entry.examples) &&
        entry.examples.length > 0 &&
        entry.examples.length <= 8 &&
        entry.examples.every(text),
      'invalid classification entry',
    );
    ids.add(entry.id);
    if (entry.restricted === true) {
      check(!Object.hasOwn(entry, 'capability'), 'restricted entries cannot reference capabilities');
      continue;
    }
    check(plugin.name !== 'artex', 'restricted fixture cannot declare an executable capability');
    const ref = entry.capability;
    check(
      object(ref) && Object.keys(ref).length === 2 && typeof ref.name === 'string' && identity.test(ref.name),
      'invalid capability reference',
    );
    if (ref.kind === 'integration') {
      check(plugin.lifecycle.integrations.includes(ref.name), `unknown integration ${ref.name}`);
    } else if (ref.kind === 'command') {
      const commands = await readdir(new URL('commands/', directory), { recursive: true });
      check(
        commands.some((file) => path.basename(file) === `${ref.name}.md`),
        `unknown command ${ref.name}`,
      );
    } else if (ref.kind === 'tool') {
      const files = await readdir(new URL('src/', directory), { recursive: true });
      const code = await Promise.all(
        files.filter((file) => file.endsWith('.ts')).map((file) => readFile(new URL(`src/${file}`, directory), 'utf8')),
      );
      check(
        code.some((source) => source.includes(`name: '${ref.name}'`) || source.includes(`name: "${ref.name}"`)),
        `unknown tool ${ref.name}`,
      );
    } else if (ref.kind === 'skill') {
      const skills = await readdir(new URL('skills/', directory), { recursive: true });
      check(
        skills.some((file) => path.basename(file) === 'SKILL.md' && path.basename(path.dirname(file)) === ref.name),
        `unknown skill ${ref.name}`,
      );
    } else {
      check(false, `unrecognized reference kind ${ref.kind}`);
    }
  }
}

process.stdout.write(`Validated classification libraries for ${plugins.length} catalog plugins\n`);
