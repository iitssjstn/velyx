import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { buildCloudApp } from './app.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const app = await buildCloudApp(config, db);
app.prune();
setInterval(() => app.prune(), 60 * 60 * 1000).unref();
void app.ceoMonitor();
setInterval(() => void app.ceoMonitor(), 5 * 60 * 1000).unref();
// Servers get a minute after a restart to report in before silent ones are looked at.
setTimeout(() => void app.sweepDirectDns(), 60_000).unref();
setInterval(() => void app.sweepDirectDns(), 60 * 60 * 1000).unref();
await app.listen({ port: config.port, host: config.host });
console.log(`Vidalune account service on http://${config.host}:${config.port} (${config.publicUrl})`);
// Where mail goes: the Control Center's settings first, else the environment's.
console.log(app.mailStatus());

// Stops within a few seconds (Docker breaks it off after ten): an update of this service is only a
// short gap. The tunnels go first; whoever is still downloading something is cut off.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // Connections kept open for a next request: closed as soon as their last answer is out.
    setInterval(() => app.server.closeIdleConnections(), 50).unref();
    setTimeout(() => app.server.closeAllConnections(), 2000).unref();
    void app.close().finally(() => {
      db.$client.close();
      process.exit(0);
    });
  });
}
