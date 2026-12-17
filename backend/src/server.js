import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import { log, error } from 'node:console';
import express from 'express';
import { auth } from './auth.js';
import { database, prepare } from './identity.js';
import { Failure, keys } from './security.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const uri = process.env.MONGODB_URI?.trim();
if (!Number.isInteger(port) || port < 1 || port > 65535 || !uri) {
  error('Set MONGODB_URI and a valid PORT (1–65535).');
  process.exit(1);
}

let client, secrets;
try {
  secrets = keys(process.env);
  client = database(uri);
  await prepare(client.db());
} catch {
  error('Check auth secrets, MongoDB URI, network and index permissions.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.disable('etag');
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Share one in-flight probe across concurrent readiness requests.
let probe;
app.get('/ready', async (_req, res) => {
  try {
    probe ??= client.db().command({ ping: 1 }, { timeoutMS: 3000 })
      .finally(() => { probe = undefined; });
    await probe;
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

app.use('/admin', (_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  next();
}, express.static(fileURLToPath(new URL('../admin/', import.meta.url)), { cacheControl: false }));

app.use('/v1', auth(client.db(), secrets));
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  let status = 503;
  if (err instanceof Failure) status = err.status;
  else if (err.code === 11000) status = 409;
  else if ([400, 413, 415].includes(err.status)) status = err.status;
  res.status(status).json({ error: status === 503 ? 'Service unavailable' : 'Request rejected' });
});
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

const server = app.listen(port, host, (err) => {
  if (err) {
    error('Unable to listen on the configured host and port.');
    process.exit(1);
  }
  log(`Cosmos API listening on port ${port}`);
});

function shutdown() {
  if (!server.listening) return;
  server.close(async () => {
    try {
      await client.close();
    } catch {
      error('Unable to close the database connection.');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
