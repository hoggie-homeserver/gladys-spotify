import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
  MUSIC_PLAYBACK_STATE,
  MUSIC_REPEAT_MODE,
} from '@gladysassistant/integration-sdk';

export const SPOTIFY_DEVICE_TYPE = 'spotify';
export const SPOTIFY_DEVICE_PARAM = 'SPOTIFY_DEVICE_ID';

const MUSIC = DEVICE_FEATURE_CATEGORIES.MUSIC;
const TYPES = DEVICE_FEATURE_TYPES.MUSIC;

export function buildExternalIds(gladys, spotifyDeviceId) {
  return gladys.externalIds(SPOTIFY_DEVICE_TYPE, spotifyDeviceId);
}

export function spotifyDeviceIdFromExternalId(gladys, externalId) {
  const prefix = `ext:${gladys.selector}:${SPOTIFY_DEVICE_TYPE}:`;
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  return externalId.slice(prefix.length) || null;
}

const command = (type, min = 0, max = 1) => ({
  category: MUSIC,
  type,
  read_only: false,
  has_feedback: false,
  keep_history: false,
  min,
  max,
});

const stateText = (type) => ({
  category: MUSIC,
  type,
  read_only: true,
  has_feedback: false,
  keep_history: false,
  min: 0,
  max: 0,
});

export function buildSpotifyDevice(gladys, spotifyDevice) {
  const ids = buildExternalIds(gladys, spotifyDevice.id);
  const features = [
    { ...command(TYPES.PLAY), name: 'Play', external_id: ids.feature(TYPES.PLAY) },
    { ...command(TYPES.PAUSE), name: 'Pause', external_id: ids.feature(TYPES.PAUSE) },
    { ...command(TYPES.PREVIOUS), name: 'Previous', external_id: ids.feature(TYPES.PREVIOUS) },
    { ...command(TYPES.NEXT), name: 'Next', external_id: ids.feature(TYPES.NEXT) },
    {
      category: MUSIC,
      type: TYPES.VOLUME,
      name: 'Volume',
      read_only: false,
      has_feedback: true,
      keep_history: false,
      min: 0,
      max: 100,
      unit: DEVICE_FEATURE_UNITS.PERCENT,
      external_id: ids.feature(TYPES.VOLUME),
    },
    {
      category: MUSIC,
      type: TYPES.PLAYBACK_STATE,
      name: 'Playback state',
      read_only: false,
      has_feedback: true,
      keep_history: false,
      min: MUSIC_PLAYBACK_STATE.PAUSED,
      max: MUSIC_PLAYBACK_STATE.IDLE,
      external_id: ids.feature(TYPES.PLAYBACK_STATE),
    },
    { ...stateText(TYPES.TITLE), name: 'Title', external_id: ids.feature(TYPES.TITLE) },
    { ...stateText(TYPES.ARTIST), name: 'Artist', external_id: ids.feature(TYPES.ARTIST) },
    { ...stateText(TYPES.ALBUM), name: 'Album', external_id: ids.feature(TYPES.ALBUM) },
    { ...stateText(TYPES.ARTWORK), name: 'Artwork', external_id: ids.feature(TYPES.ARTWORK) },
    {
      category: MUSIC,
      type: TYPES.DURATION,
      name: 'Duration',
      read_only: true,
      has_feedback: false,
      keep_history: false,
      min: 0,
      max: 86400,
      unit: DEVICE_FEATURE_UNITS.SECONDS,
      external_id: ids.feature(TYPES.DURATION),
    },
    {
      category: MUSIC,
      type: TYPES.POSITION,
      name: 'Position',
      read_only: false,
      has_feedback: true,
      keep_history: false,
      min: 0,
      max: 86400,
      unit: DEVICE_FEATURE_UNITS.SECONDS,
      external_id: ids.feature(TYPES.POSITION),
    },
    {
      category: MUSIC,
      type: TYPES.SHUFFLE,
      name: 'Shuffle',
      read_only: false,
      has_feedback: true,
      keep_history: false,
      min: 0,
      max: 1,
      external_id: ids.feature(TYPES.SHUFFLE),
    },
    {
      category: MUSIC,
      type: TYPES.REPEAT,
      name: 'Repeat',
      read_only: false,
      has_feedback: true,
      keep_history: false,
      min: MUSIC_REPEAT_MODE.OFF,
      max: MUSIC_REPEAT_MODE.ONE,
      external_id: ids.feature(TYPES.REPEAT),
    },
  ].filter((feature) => {
    if (feature.type === TYPES.VOLUME) {
      return spotifyDevice.supports_volume !== false;
    }
    return true;
  });

  return {
    name: spotifyDevice.name || 'Spotify device',
    external_id: ids.device,
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    params: [{ name: SPOTIFY_DEVICE_PARAM, value: spotifyDevice.id }],
    features,
  };
}

export function mapSpotifyRepeatToGladys(value) {
  switch (value) {
    case 'track':
      return MUSIC_REPEAT_MODE.ONE;
    case 'context':
      return MUSIC_REPEAT_MODE.ALL;
    case 'off':
    default:
      return MUSIC_REPEAT_MODE.OFF;
  }
}

export function mapGladysRepeatToSpotify(value) {
  switch (Number(value)) {
    case MUSIC_REPEAT_MODE.ONE:
      return 'track';
    case MUSIC_REPEAT_MODE.ALL:
      return 'context';
    case MUSIC_REPEAT_MODE.OFF:
    default:
      return 'off';
  }
}

export function pickImageUrl(images = []) {
  if (!Array.isArray(images) || images.length === 0) {
    return null;
  }
  // Prefer medium image (usually 300px) to keep payload small.
  const sorted = [...images].sort(
    (a, b) => Math.abs((a.width || 0) - 300) - Math.abs((b.width || 0) - 300),
  );
  return sorted[0]?.url || images[0]?.url || null;
}

export function toNowPlaying(playback) {
  if (!playback || !playback.item) {
    return {
      playback_state: MUSIC_PLAYBACK_STATE.IDLE,
      title: '',
      artist: '',
      album: '',
      artwork_url: null,
      duration: 0,
      position: 0,
      shuffle: playback?.shuffle_state ? 1 : 0,
      repeat: mapSpotifyRepeatToGladys(playback?.repeat_state),
      ...(playback?.device?.volume_percent !== undefined
        ? { volume: playback.device.volume_percent }
        : {}),
    };
  }

  const item = playback.item;
  const isTrack = item.type === 'track';
  const title = item.name || '';
  const artist = isTrack
    ? (item.artists || [])
        .map((a) => a.name)
        .filter(Boolean)
        .join(', ')
    : (item.show && item.show.publisher) || '';
  const album = isTrack
    ? (item.album && item.album.name) || ''
    : (item.show && item.show.name) || '';
  const images = isTrack ? item.album?.images : item.images || item.show?.images;
  const duration = Math.max(0, Math.round((item.duration_ms || 0) / 1000));

  return {
    playback_state: playback.is_playing
      ? MUSIC_PLAYBACK_STATE.PLAYING
      : MUSIC_PLAYBACK_STATE.PAUSED,
    title,
    artist,
    album,
    artwork_url: pickImageUrl(images),
    duration,
    position: Math.max(0, Math.round((playback.progress_ms || 0) / 1000)),
    shuffle: playback.shuffle_state ? 1 : 0,
    repeat: mapSpotifyRepeatToGladys(playback.repeat_state),
    ...(playback.device?.volume_percent !== undefined
      ? { volume: playback.device.volume_percent }
      : {}),
  };
}
