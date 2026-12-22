import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createApp } from './src/app.js';

const gladys = new GladysIntegration();
const app = createApp(gladys);

gladys.onScanRequest(async () => {
  logger.info('Scan requested');
  await app.onScanRequest();
});

gladys.onPoll(async (device) => {
  logger.debug(`Poll requested for ${device.external_id}`);
  await app.onPoll(device);
});

gladys.onSetValue(async (device, feature, value) => {
  logger.info(`Set value ${feature.external_id}=${value}`);
  await app.onSetValue(device, feature, value);
});

gladys.onOAuthAuthorizeUrl((key, redirectUri) => app.onOAuthAuthorizeUrl(key, redirectUri));
gladys.onOAuthCallback((key, params) => app.onOAuthCallback(key, params));

gladys.onMusicBrowse((device, options) => app.browse(options.parentId, options));
gladys.onMusicSearch((device, options) => app.search(options.query, options));
gladys.onMusicPlay((device, media, mode) => app.play(device, media, mode));
gladys.onMusicQueueGet(() => app.queueGet());
gladys.onMusicQueuePlay((device, index) => app.queuePlay(device, index));

gladys.onConfigUpdated(async (newConfig) => {
  logger.info('Config updated');
  await app.onConfigUpdated(newConfig);
});

gladys.on('connected', async () => {
  try {
    await app.start();
  } catch (error) {
    logger.error('Spotify integration startup failed', error);
    await gladys
      .setConnectionStatus(false, {
        en: 'Startup failed, check logs.',
        fr: 'Le demarrage a echoue, consultez les logs.',
      })
      .catch(() => {});
  }
});

gladys.on('disconnected', () => {
  app.stop();
});

gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal}, shutting down`);
  app.stop();
});

logger.info('Starting Spotify integration...');
gladys.connect().catch((error) => {
  logger.error('Initial connection failed', error);
  process.exit(1);
});
