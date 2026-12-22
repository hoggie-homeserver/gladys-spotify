import crypto from 'node:crypto';
import { logger, MUSIC_PLAYBACK_STATE } from '@gladysassistant/integration-sdk';
import { normalizeConfig, hasCredentials, isConnected } from './config.js';
import {
  buildAuthorizeUrl,
  clearTokensPatch,
  exchangeCodeForTokens,
  getAccessToken,
  isInvalidGrant,
  spotifyApi,
  tokensToConfigPatch,
} from './spotify/oauth.js';
import {
  buildSpotifyDevice,
  buildExternalIds,
  mapGladysRepeatToSpotify,
  pickImageUrl,
  spotifyDeviceIdFromExternalId,
  toNowPlaying,
} from './devices.js';
import { ACTIVE_POLL_MS } from './spotify/constants.js';
import { spotifyUriType } from './spotify/client.js';

const OAUTH_KEY = 'spotify_account';

export function createApp(gladys, options = {}) {
  let config = normalizeConfig(options.initialConfig || {});
  let pollTimer = null;
  let polling = false;
  const pendingStates = new Map();
  const knownDevices = new Map(); // spotifyDeviceId -> { id, name, ... }
  const nowPlayingByDevice = new Map(); // spotifyDeviceId -> snapshot

  const getConfig = () => config;
  const setConfig = (next) => {
    config = normalizeConfig(next);
  };

  const state = { getConfig, setConfig, refreshPromise: null };

  function logWarn(message, meta) {
    logger.warn(meta ? `${message} ${JSON.stringify(meta)}` : message);
  }

  async function setDisconnected(message) {
    await gladys.setConnectionStatus(false, message);
  }

  async function setConnected(message) {
    await gladys.setConnectionStatus(true, message);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function ensurePolling() {
    if (pollTimer) {
      return;
    }
    pollTimer = setInterval(() => {
      refreshPlayback().catch((error) => {
        logWarn('Spotify playback refresh failed', {
          message: error.message,
          status: error.status,
        });
      });
    }, ACTIVE_POLL_MS);
    if (typeof pollTimer.unref === 'function') {
      pollTimer.unref();
    }
  }

  async function saveTokens(tokens) {
    const patch = tokensToConfigPatch(tokens, config);
    await gladys.setConfig(patch);
    setConfig({ ...config, ...patch });
  }

  async function handleAuthError(error) {
    if (isInvalidGrant(error)) {
      const patch = clearTokensPatch();
      await gladys.setConfig(patch);
      setConfig({ ...config, ...patch });
      await setDisconnected({
        en: 'Spotify connection expired. Reconnect your account.',
        fr: 'La connexion Spotify a expire. Reconnectez votre compte.',
      });
      return true;
    }
    if (error && error.status === 401 && !config.spotify_refresh_token) {
      await setDisconnected({
        en: 'Spotify is not connected.',
        fr: "Spotify n'est pas connecte.",
      });
      return true;
    }
    return false;
  }

  async function api(path, options) {
    try {
      return await spotifyApi(gladys, state, path, options);
    } catch (error) {
      const handled = await handleAuthError(error);
      if (handled) {
        throw error;
      }
      throw error;
    }
  }

  async function refreshDevices() {
    const result = await api('/me/player/devices');
    const devices = Array.isArray(result?.devices) ? result.devices : [];
    knownDevices.clear();
    devices.forEach((device) => {
      if (device && device.id) {
        knownDevices.set(device.id, device);
      }
    });
    return devices;
  }

  async function publishDevices() {
    const devices = await refreshDevices();
    const discovered = devices.map((device) => buildSpotifyDevice(gladys, device));
    await gladys.publishDiscoveredDevices(discovered);
    return discovered;
  }

  async function publishNowPlayingForDevice(spotifyDeviceId, nowPlaying) {
    const ids = buildExternalIds(gladys, spotifyDeviceId);
    await gladys.publishNowPlaying(ids.device, nowPlaying);
    nowPlayingByDevice.set(spotifyDeviceId, nowPlaying);
  }

  async function refreshPlayback() {
    if (polling || !isConnected(config)) {
      return;
    }
    polling = true;
    try {
      await getAccessToken(gladys, state);
      const playback = await api('/me/player', { query: { additional_types: 'track' } });
      // Keep device list fresh enough (Spotify devices come and go).
      if (knownDevices.size === 0) {
        await refreshDevices().catch(() => {});
      }

      const activeId = playback?.device?.id;
      if (activeId && playback.device) {
        knownDevices.set(activeId, { ...(knownDevices.get(activeId) || {}), ...playback.device });
      }

      if (activeId) {
        await publishNowPlayingForDevice(activeId, toNowPlaying(playback));
      }

      for (const [deviceId, device] of knownDevices.entries()) {
        if (deviceId === activeId) {
          continue;
        }
        const previous = nowPlayingByDevice.get(deviceId);
        if (previous && previous.playback_state === MUSIC_PLAYBACK_STATE.IDLE && !previous.title) {
          continue;
        }
        await publishNowPlayingForDevice(deviceId, {
          playback_state: MUSIC_PLAYBACK_STATE.IDLE,
          title: '',
          artist: '',
          album: '',
          artwork_url: null,
          position: 0,
          duration: previous?.duration || 0,
          shuffle: playback?.shuffle_state ? 1 : 0,
          repeat: previous?.repeat ?? 0,
          ...(device.volume_percent !== undefined ? { volume: device.volume_percent } : {}),
        });
      }
    } catch (error) {
      await handleAuthError(error);
      logWarn('Playback refresh error', { message: error.message, status: error.status });
    } finally {
      polling = false;
    }
  }

  async function onSetValue(device, feature, value) {
    if (!isConnected(config)) {
      throw new Error('Spotify is not connected');
    }
    const spotifyDeviceId = spotifyDeviceIdFromExternalId(gladys, device.external_id);
    if (!spotifyDeviceId) {
      throw new Error(`Unknown Spotify device: ${device.external_id}`);
    }

    const type = feature.type;
    switch (type) {
      case 'play':
        await api('/me/player/play', { method: 'PUT', query: { device_id: spotifyDeviceId } });
        break;
      case 'pause':
        await api('/me/player/pause', { method: 'PUT', query: { device_id: spotifyDeviceId } });
        break;
      case 'next':
        await api('/me/player/next', { method: 'POST', query: { device_id: spotifyDeviceId } });
        break;
      case 'previous':
        await api('/me/player/previous', { method: 'POST', query: { device_id: spotifyDeviceId } });
        break;
      case 'volume':
        await api('/me/player/volume', {
          method: 'PUT',
          query: {
            volume_percent: Math.max(0, Math.min(100, Math.round(Number(value)))),
            device_id: spotifyDeviceId,
          },
        });
        break;
      case 'playback_state':
        if (Number(value) === MUSIC_PLAYBACK_STATE.PLAYING) {
          await api('/me/player/play', { method: 'PUT', query: { device_id: spotifyDeviceId } });
        } else {
          await api('/me/player/pause', { method: 'PUT', query: { device_id: spotifyDeviceId } });
        }
        break;
      case 'position':
        await api('/me/player/seek', {
          method: 'PUT',
          query: {
            position_ms: Math.max(0, Math.round(Number(value) * 1000)),
            device_id: spotifyDeviceId,
          },
        });
        break;
      case 'shuffle':
        await api('/me/player/shuffle', {
          method: 'PUT',
          query: { state: Boolean(Number(value)), device_id: spotifyDeviceId },
        });
        break;
      case 'repeat':
        await api('/me/player/repeat', {
          method: 'PUT',
          query: { state: mapGladysRepeatToSpotify(value), device_id: spotifyDeviceId },
        });
        break;
      default:
        throw new Error(`Unsupported Spotify feature: ${type}`);
    }

    // Refresh soon after command.
    setTimeout(() => {
      refreshPlayback().catch(() => {});
    }, 500);
  }

  function requireCredentials() {
    if (!hasCredentials(config)) {
      throw new Error('Spotify client_id and client_secret are required');
    }
  }

  async function onOAuthAuthorizeUrl(key, redirectUri) {
    if (key !== OAUTH_KEY) {
      throw new Error(`Unknown OAuth key: ${key}`);
    }
    requireCredentials();
    const state = crypto.randomUUID();
    pendingStates.set(key, state);
    return buildAuthorizeUrl(config, redirectUri, state);
  }

  async function onOAuthCallback(key, { code, state, redirectUri }) {
    if (key !== OAUTH_KEY) {
      throw new Error(`Unknown OAuth key: ${key}`);
    }
    requireCredentials();
    const expectedState = pendingStates.get(key);
    if (!expectedState || state !== expectedState) {
      throw new Error('Invalid OAuth state');
    }
    pendingStates.delete(key);

    const tokens = await exchangeCodeForTokens(config, { code, redirectUri });
    await saveTokens(tokens);

    // Best effort profile fetch.
    try {
      const me = await api('/me');
      const patch = {
        spotify_user_id: me?.id || '',
        spotify_user_name: me?.display_name || me?.id || '',
      };
      await gladys.setConfig(patch);
      setConfig({ ...config, ...patch });
    } catch (error) {
      logWarn('Spotify profile fetch failed after OAuth', { message: error.message });
    }

    await setConnected({
      en: 'Connected to Spotify.',
      fr: 'Connecte a Spotify.',
    });
    ensurePolling();
    await refreshDevices().catch(() => {});
    await refreshPlayback().catch(() => {});
  }

  function mapTrack(item) {
    if (!item || !item.id) {
      return null;
    }
    return {
      id: item.uri || `spotify:track:${item.id}`,
      type: 'track',
      title: item.name || 'Unknown track',
      subtitle: (item.artists || [])
        .map((artist) => artist.name)
        .filter(Boolean)
        .join(', '),
      duration: Math.max(0, Math.round((item.duration_ms || 0) / 1000)),
      artwork_key: pickImageUrl(item.album?.images)
        ? gladys.artworkKey(pickImageUrl(item.album.images))
        : undefined,
      browsable: false,
      playable: true,
    };
  }

  function mapAlbum(item) {
    if (!item || !item.id) {
      return null;
    }
    return {
      id: item.uri || `spotify:album:${item.id}`,
      type: 'album',
      title: item.name || 'Unknown album',
      subtitle: (item.artists || [])
        .map((artist) => artist.name)
        .filter(Boolean)
        .join(', '),
      artwork_key: pickImageUrl(item.images)
        ? gladys.artworkKey(pickImageUrl(item.images))
        : undefined,
      browsable: true,
      playable: true,
    };
  }

  function mapArtist(item) {
    if (!item || !item.id) {
      return null;
    }
    return {
      id: item.uri || `spotify:artist:${item.id}`,
      type: 'artist',
      title: item.name || 'Unknown artist',
      subtitle: item.genres?.slice(0, 2).join(', ') || undefined,
      artwork_key: pickImageUrl(item.images)
        ? gladys.artworkKey(pickImageUrl(item.images))
        : undefined,
      browsable: true,
      playable: true,
    };
  }

  function mapPlaylist(item) {
    if (!item || !item.id) {
      return null;
    }
    return {
      id: item.uri || `spotify:playlist:${item.id}`,
      type: 'playlist',
      title: item.name || 'Unknown playlist',
      subtitle: item.owner?.display_name || item.owner?.id || undefined,
      artwork_key: pickImageUrl(item.images)
        ? gladys.artworkKey(pickImageUrl(item.images))
        : undefined,
      browsable: true,
      playable: true,
    };
  }

  async function browseRoot() {
    return {
      items: [
        {
          id: 'root:playlists',
          type: 'folder',
          title: 'Playlists',
          browsable: true,
          playable: false,
        },
        {
          id: 'root:tracks',
          type: 'folder',
          title: 'Liked songs',
          browsable: true,
          playable: false,
        },
        {
          id: 'root:albums',
          type: 'folder',
          title: 'Saved albums',
          browsable: true,
          playable: false,
        },
        {
          id: 'root:artists',
          type: 'folder',
          title: 'Followed artists',
          browsable: true,
          playable: false,
        },
        {
          id: 'root:recent',
          type: 'folder',
          title: 'Recently played',
          browsable: true,
          playable: false,
        },
      ],
      total: 5,
    };
  }

  async function browse(parentId, { offset = 0, limit = 50 } = {}) {
    if (!isConnected(config)) {
      throw new Error('Spotify is not connected');
    }
    if (!parentId) {
      return browseRoot();
    }
    if (parentId === 'root:playlists') {
      const data = await api('/me/playlists', { query: { limit, offset } });
      return { items: (data.items || []).map(mapPlaylist).filter(Boolean), total: data.total ?? 0 };
    }
    if (parentId === 'root:tracks') {
      const data = await api('/me/tracks', { query: { limit, offset } });
      return {
        items: (data.items || []).map((entry) => mapTrack(entry.track)).filter(Boolean),
        total: data.total ?? 0,
      };
    }
    if (parentId === 'root:albums') {
      const data = await api('/me/albums', { query: { limit, offset } });
      return {
        items: (data.items || []).map((entry) => mapAlbum(entry.album)).filter(Boolean),
        total: data.total ?? 0,
      };
    }
    if (parentId === 'root:artists') {
      const data = await api('/me/following', { query: { type: 'artist', limit } });
      const artists = data?.artists?.items || [];
      return {
        items: artists.map(mapArtist).filter(Boolean),
        total: data?.artists?.total ?? artists.length,
      };
    }
    if (parentId === 'root:recent') {
      const data = await api('/me/player/recently-played', { query: { limit } });
      const items = (data.items || []).map((entry) => mapTrack(entry.track)).filter(Boolean);
      return { items, total: items.length };
    }

    const type = spotifyUriType(parentId);
    const id = String(parentId).split(':').pop();
    if (type === 'playlist') {
      const data = await api(`/playlists/${encodeURIComponent(id)}/items`, {
        query: { limit, offset },
      });
      return {
        items: (data.items || [])
          .map((entry) => mapTrack(entry.item || entry.track))
          .filter(Boolean),
        total: data.total ?? 0,
      };
    }
    if (type === 'album') {
      const album = await api(`/albums/${encodeURIComponent(id)}`);
      const data = await api(`/albums/${encodeURIComponent(id)}/tracks`, {
        query: { limit, offset },
      });
      const artwork = pickImageUrl(album?.images);
      return {
        items: (data.items || [])
          .map((track) => ({
            ...mapTrack({
              ...track,
              album: album || track.album || { images: album?.images || [] },
            }),
            artwork_key: artwork ? gladys.artworkKey(artwork) : undefined,
          }))
          .filter(Boolean),
        total: data.total ?? 0,
      };
    }
    if (type === 'artist') {
      const data = await api(`/artists/${encodeURIComponent(id)}/albums`, {
        query: { include_groups: 'album,single', limit, offset },
      });
      return { items: (data.items || []).map(mapAlbum).filter(Boolean), total: data.total ?? 0 };
    }

    throw new Error(`Unsupported browse id: ${parentId}`);
  }

  async function search(query, { type = null, limit = 20 } = {}) {
    if (!isConnected(config)) {
      throw new Error('Spotify is not connected');
    }
    const typeMap = {
      track: 'track',
      album: 'album',
      artist: 'artist',
      playlist: 'playlist',
    };
    const types = type ? [typeMap[type]].filter(Boolean) : ['track', 'album', 'artist', 'playlist'];
    if (types.length === 0) {
      return { items: [] };
    }
    const data = await api('/search', { query: { q: query, type: types.join(','), limit } });
    const items = [];
    (data.tracks?.items || []).forEach((item) => items.push(mapTrack(item)));
    (data.albums?.items || []).forEach((item) => items.push(mapAlbum(item)));
    (data.artists?.items || []).forEach((item) => items.push(mapArtist(item)));
    (data.playlists?.items || []).forEach((item) => items.push(mapPlaylist(item)));
    return { items: items.filter(Boolean).slice(0, limit) };
  }

  async function play(device, media) {
    if (!isConnected(config)) {
      throw new Error('Spotify is not connected');
    }
    const spotifyDeviceId = spotifyDeviceIdFromExternalId(gladys, device.external_id);
    if (!spotifyDeviceId) {
      throw new Error(`Unknown Spotify device: ${device.external_id}`);
    }
    const type = media.type || spotifyUriType(media.id);
    const body = type === 'track' ? { uris: [media.id] } : { context_uri: media.id };
    await api('/me/player/play', { method: 'PUT', query: { device_id: spotifyDeviceId }, body });
    setTimeout(() => {
      refreshPlayback().catch(() => {});
    }, 500);
  }

  async function queueGet() {
    if (!isConnected(config)) {
      throw new Error('Spotify is not connected');
    }
    const data = await api('/me/player/queue');
    const items = [];
    if (data?.currently_playing) {
      const mapped = mapTrack(data.currently_playing);
      if (mapped) {
        items.push(mapped);
      }
    }
    (data?.queue || []).forEach((item) => {
      const mapped = mapTrack(item);
      if (mapped) {
        items.push(mapped);
      }
    });
    return {
      items,
      currentIndex: data?.currently_playing ? 0 : null,
      total: items.length,
    };
  }

  async function queuePlay() {
    throw new Error('Spotify Web API does not support jumping to a queue item');
  }

  async function onScanRequest() {
    if (!isConnected(config)) {
      logger.warn('Spotify scan requested but account is not connected');
      await gladys.publishDiscoveredDevices([]);
      return;
    }
    await publishDevices();
  }

  async function onPoll() {
    await refreshPlayback();
  }

  async function start() {
    config = normalizeConfig(await gladys.getConfig());
    if (isConnected(config)) {
      await setConnected({
        en: 'Connected to Spotify.',
        fr: 'Connecte a Spotify.',
      });
      ensurePolling();
      await refreshDevices().catch((error) =>
        logWarn('Initial Spotify device refresh failed', { message: error.message }),
      );
      await refreshPlayback().catch((error) =>
        logWarn('Initial Spotify playback refresh failed', { message: error.message }),
      );
    } else {
      await setDisconnected({
        en: 'Connect your Spotify account in the configuration screen.',
        fr: 'Connectez votre compte Spotify dans l ecran de configuration.',
      });
    }
  }

  async function onConfigUpdated(newConfig) {
    setConfig(newConfig);
    if (isConnected(config)) {
      await setConnected({ en: 'Connected to Spotify.', fr: 'Connecte a Spotify.' });
      ensurePolling();
    } else {
      await setDisconnected({
        en: 'Connect your Spotify account in the configuration screen.',
        fr: 'Connectez votre compte Spotify dans l ecran de configuration.',
      });
      stopPolling();
    }
  }

  function stop() {
    stopPolling();
  }

  return {
    start,
    stop,
    onScanRequest,
    onPoll,
    onSetValue,
    onConfigUpdated,
    onOAuthAuthorizeUrl,
    onOAuthCallback,
    browse,
    search,
    play,
    queueGet,
    queuePlay,
    // exposed for tests
    _state: state,
    _getConfig: getConfig,
  };
}
