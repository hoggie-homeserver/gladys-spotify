import { SPOTIFY_API_URL } from './constants.js';

export class SpotifyApiError extends Error {
  constructor(message, { status, body, retryAfter } = {}) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}

const toQuery = (query = {}) => {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') {
      return;
    }
    params.set(key, String(value));
  });
  const text = params.toString();
  return text ? `?${text}` : '';
};

export async function spotifyRequest(
  path,
  {
    method = 'GET',
    query,
    body,
    accessToken,
    baseUrl = SPOTIFY_API_URL,
    headers = {},
    expectJson = true,
  } = {},
) {
  const url = `${baseUrl}${path}${toQuery(query)}`;
  const response = await fetch(url, {
    method,
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson
    ? await response.json().catch(() => null)
    : await response.text().catch(() => '');

  if (!response.ok) {
    const message =
      (payload &&
        payload.error &&
        (payload.error.message || payload.error_description || payload.error)) ||
      `Spotify API error (${response.status})`;
    const error = new SpotifyApiError(message, {
      status: response.status,
      body: payload,
      retryAfter: response.headers.get('retry-after'),
    });
    throw error;
  }

  if (!expectJson) {
    return payload;
  }
  if (isJson) {
    return payload;
  }
  return payload;
}

export function spotifyUriType(uri) {
  if (typeof uri !== 'string') {
    return null;
  }
  const parts = uri.split(':');
  if (parts.length < 3 || parts[0] !== 'spotify') {
    return null;
  }
  return parts[1];
}
