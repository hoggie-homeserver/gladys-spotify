# Gladys Spotify integration

External Gladys Assistant integration for Spotify Connect, built with
`@gladysassistant/integration-sdk`.

## Features

- OAuth2 connection to a Spotify account (Gladys-managed redirect URI)
- One Gladys music device per Spotify Connect device
- Playback controls: play/pause, next/previous, seek, volume, shuffle, repeat
- Now playing metadata and artwork
- Queue display
- Browse playlists, saved tracks/albums, followed artists, recently played
- Search tracks, albums, artists and playlists

## Requirements

- Gladys >= 5.3.0
- A Spotify Premium account for playback control
- A Spotify Developer app with redirect URI:
  `https://my.gladysassistant.com/redirect/oauth`

## Configuration

1. Create an app at https://developer.spotify.com/dashboard.
2. Add the redirect URI `https://my.gladysassistant.com/redirect/oauth`.
3. In Gladys, set the Client ID and Client secret.
4. Click **Connect** and authorize the app.
5. Start Spotify on a device, then refresh discovery in Gladys.

## Development

```bash
npm install
npm test
npm run lint
npm run format:check
```

## Docker

```bash
docker build -t ghcr.io/hoggie-homeserver/gladys-spotify:1.0.0 .
```
