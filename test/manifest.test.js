import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const allFields = [...(manifest.config_schema ?? [])];

test('manifest version matches package and docker image tag', () => {
  assert.equal(manifest.version, pkg.version);
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('config schema has bilingual labels and no duplicate keys', () => {
  const keys = allFields.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const field of allFields) {
    assert.ok(field.label?.en, `${field.key} missing en label`);
    assert.ok(field.label?.fr, `${field.key} missing fr label`);
  }
});

test('section has no stored value fields', () => {
  const section = allFields.find((field) => field.type === 'section');
  assert.ok(section);
  assert.equal(section.required, undefined);
  assert.equal(section.default, undefined);
  assert.equal(section.placeholder, undefined);
  assert.ok(section.links?.[0]?.url.startsWith('https://'));
});
