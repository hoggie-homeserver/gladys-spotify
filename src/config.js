export const DEFAULT_CONFIG = {
  client_id: '',
  client_secret: '',
};

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * @param {Record<string, unknown>} raw
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    ...source,
    client_id: text(source.client_id),
    client_secret: typeof source.client_secret === 'string' ? source.client_secret.trim() : '',
  };
}

export function hasCredentials(config) {
  return Boolean(config.client_id && config.client_secret);
}

export function isConnected(config) {
  return Boolean(config.spotify_refresh_token);
}
