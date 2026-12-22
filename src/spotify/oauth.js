import {
  SPOTIFY_ACCOUNTS_URL,
  SPOTIFY_API_URL,
  SPOTIFY_SCOPES,
  TOKEN_REFRESH_EARLY_MS,
} from './constants.js';
import { SpotifyApiError, spotifyRequest } from './client.js';

const now = () => Date.now();

const basicAuth = (clientId, clientSecret) =>
  Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

async function tokenRequest(config, body) {
  const response = await fetch(`${SPOTIFY_ACCOUNTS_URL}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth(config.client_id, config.client_secret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload.error_description || payload.error || `Spotify token error (${response.status})`;
    throw new SpotifyApiError(message, { status: response.status, body: payload });
  }
  return payload;
}

export function buildAuthorizeUrl(config, redirectUri, state) {
  const params = new URLSearchParams({
    client_id: config.client_id,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES,
    state,
    show_dialog: 'false',
  });
  return `${SPOTIFY_ACCOUNTS_URL}/authorize?${params.toString()}`;
}

export async function exchangeCodeForTokens(config, { code, redirectUri }) {
  return tokenRequest(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
}

export async function refreshAccessToken(config) {
  return tokenRequest(config, {
    grant_type: 'refresh_token',
    refresh_token: config.spotify_refresh_token,
  });
}

export function tokensToConfigPatch(tokens, existing = {}) {
  const patch = {
    spotify_access_token: tokens.access_token,
    spotify_expires_at: now() + Math.max(30, Number(tokens.expires_in || 3600) - 60) * 1000,
  };
  if (tokens.refresh_token) {
    patch.spotify_refresh_token = tokens.refresh_token;
  } else if (existing.spotify_refresh_token) {
    patch.spotify_refresh_token = existing.spotify_refresh_token;
  }
  if (tokens.scope) {
    patch.spotify_scope = tokens.scope;
  }
  return patch;
}

export function hasUsableAccessToken(config) {
  return Boolean(config.spotify_access_token && Number(config.spotify_expires_at) > now() + 5000);
}

export function shouldRefreshToken(config) {
  if (!config.spotify_refresh_token) {
    return false;
  }
  if (!config.spotify_access_token) {
    return true;
  }
  return Number(config.spotify_expires_at || 0) <= now() + TOKEN_REFRESH_EARLY_MS;
}

export function clearTokensPatch() {
  return {
    spotify_access_token: '',
    spotify_refresh_token: '',
    spotify_expires_at: 0,
    spotify_scope: '',
    spotify_user_id: '',
    spotify_user_name: '',
  };
}

export function isInvalidGrant(error) {
  const body = error && error.body;
  const code = body && (body.error || body.error_description);
  return (
    error &&
    error.status === 400 &&
    (code === 'invalid_grant' || String(code).includes('invalid_grant'))
  );
}

export async function getAccessToken(gladys, state) {
  const config = state.getConfig();
  if (hasUsableAccessToken(config) && !shouldRefreshToken(config)) {
    return config.spotify_access_token;
  }
  if (!config.spotify_refresh_token) {
    throw new SpotifyApiError('Spotify account is not connected', { status: 401 });
  }
  if (!state.refreshPromise) {
    state.refreshPromise = (async () => {
      const tokens = await refreshAccessToken(state.getConfig());
      const patch = tokensToConfigPatch(tokens, state.getConfig());
      await gladys.setConfig(patch);
      state.setConfig({ ...state.getConfig(), ...patch });
      return patch.spotify_access_token;
    })().finally(() => {
      state.refreshPromise = null;
    });
  }
  return state.refreshPromise;
}

export async function spotifyApi(gladys, state, path, options = {}) {
  const accessToken = await getAccessToken(gladys, state);
  try {
    return await spotifyRequest(path, { ...options, accessToken, baseUrl: SPOTIFY_API_URL });
  } catch (error) {
    if (error && error.status === 401 && state.getConfig().spotify_refresh_token) {
      // Force one refresh and retry once.
      state.setConfig({ ...state.getConfig(), spotify_access_token: '', spotify_expires_at: 0 });
      const newToken = await getAccessToken(gladys, state);
      return spotifyRequest(path, { ...options, accessToken: newToken, baseUrl: SPOTIFY_API_URL });
    }
    throw error;
  }
}
