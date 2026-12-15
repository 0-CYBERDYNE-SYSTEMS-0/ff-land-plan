import { createFarmFriendServer } from './app';
import { startNdviScheduler } from './ndvi';

const app = createFarmFriendServer();
const base = await app.listen(Number(process.env.FF_SERVER_PORT || 8787), process.env.FF_SERVER_HOST || '127.0.0.1');
console.log('FarmFriend listening at', base);
const scheduler = startNdviScheduler({ store: app.store });
async function shutdown() {
  scheduler.stop();
  await app.close();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
