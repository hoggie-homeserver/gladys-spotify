# Spotify

This integration connects your Spotify account to Gladys and exposes Spotify
Connect devices as music players.

## Setup

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Create an app (or open an existing one).
3. In the app settings, add this Redirect URI exactly:

   `https://my.gladysassistant.com/redirect/oauth`

4. Copy the **Client ID** and **Client secret**.
5. In Gladys, open **Integrations -> Spotify -> Configuration**.
6. Paste the Client ID and Client secret, then click **Connect**.
7. Authorize the app in Spotify.
8. Open Spotify on a phone/computer/speaker, then use the **Discover** tab in
   Gladys to add the available Spotify Connect devices.

## Notes

- Playback control requires a Spotify Premium account.
- Spotify devices appear only when they are visible to Spotify Connect.
- The queue can be viewed, but jumping to a queue item is not supported by the
  Spotify Web API.
