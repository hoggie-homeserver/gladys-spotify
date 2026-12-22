import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeConfig, hasCredentials, isConnected } from '../src/config.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('manifest has expected Spotify identity', () => {
  assert.equal(manifest.type, 'device');
  assert.equal(manifest.name, 'Spotify');
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.docker_image, `ghcr.io/hoggie-homeserver/gladys-spotify:${pkg.version}`);
  assert.equal(manifest.gladys_version, '>=5.3.0');
  assert.deepEqual(manifest.categories, ['multimedia']);
  assert.deepEqual(manifest.transports, ['cloud']);
});

test('manifest declares music capabilities and oauth config', () => {
  assert.deepEqual(manifest.music, { browse: true, search: true, queue: true, append: false });
  const keys = manifest.config_schema.map((field) => field.key);
  assert.deepEqual(keys, ['intro', 'client_id', 'client_secret', 'spotify_account']);
  const oauth = manifest.config_schema.find((field) => field.key === 'spotify_account');
  assert.equal(oauth.type, 'oauth2');
  const secret = manifest.config_schema.find((field) => field.key === 'client_secret');
  assert.equal(secret.type, 'secret');
});

test('normalizeConfig trims credentials', () => {
  const config = normalizeConfig({ client_id: ' abc ', client_secret: ' def ' });
  assert.equal(config.client_id, 'abc');
  assert.equal(config.client_secret, 'def');
  assert.equal(hasCredentials(config), true);
  assert.equal(isConnected(config), false);
});
