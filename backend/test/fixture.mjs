// Runs only against a temporary local replica set. Never read deployment credentials.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { MongoClient } from 'mongodb';
import { auth } from '../src/auth.js';
import { prepare } from '../src/identity.js';
import { digest, Failure, lookup, token } from '../src/security.js';
/* global fetch */

export async function fixture(t) {
  const client = new MongoClient('mongodb://127.0.0.1:27843/?replicaSet=cosmosTest', { serverSelectionTimeoutMS: 5000 });
  t.after(() => client.close());
  const db = client.db('pilot_' + randomUUID().replaceAll('-', ''));
  await prepare(db);
  const keys = { phone: randomBytes(32), totp: randomBytes(20) };
  const app = express();
  app.use(auth(db, keys));
  app.use((err, req, res, next) => err instanceof Failure ? res.sendStatus(err.status) : next(err));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function user(phone, role = 'member') {
    const id = randomUUID();
    const access = token();
    const expiresAt = new Date(Date.now() + 60000);
    await db.collection('accounts').insertOne({ _id: id, role, keyVersion: 1, lookup: lookup(keys.phone, phone),
      status: 'active', displayName: 'Pilot', verified: false, discoverable: false, lastStep: -1 });
    if (role === 'owner') {
      await db.collection('adminSessions').insertOne({ _id: digest(access), actor: id, expiresAt });
    } else {
      await db.collection('sessions').insertOne({ accountId: id, access: digest(access), refresh: digest(token()),
        accessExpiresAt: expiresAt, expiresAt });
    }
    async function call(path, body, status = 200) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
        method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, status, path + ' returned ' + response.status);
      if (response.ok) return response.json();
    }
    return { id, call };
  }
  return { db, user, keys };
}
