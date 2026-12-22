export const SPOTIFY_ACCOUNTS_URL = 'https://accounts.spotify.com';
export const SPOTIFY_API_URL = 'https://api.spotify.com/v1';

export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-follow-read',
  'user-read-recently-played',
].join(' ');

export const TOKEN_REFRESH_EARLY_MS = 60 * 1000;
export const DEFAULT_POLL_MS = 15000;
export const ACTIVE_POLL_MS = 10000;
export const IDLE_POLL_MS = 30000;
