// Runs only against a temporary local replica set. Never read deployment credentials.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { MongoClient } from 'mongodb';
import { auth } from '../src/auth.js';
import { prepare } from '../src/identity.js';
import { digest, Failure, lookup, token } from '../src/security.js';
/* global fetch */

test('private guest review, challenge, consent, expiry, correction and blocks', async t => {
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
  const phone = '+919000000002';
  const a = await user('+919000000001');
  const b = await user(phone);
  const owner = await user('+919000000003', 'owner');
  const save = () => a.call('friends/guests', { alias: 'Same', phone }, 201);
  const list = async () => (await a.call('friends/guests')).guests;
  const find = async () => (await a.call('friends/lookup', { phone })).match;
  const first = await save();
  const second = await save();
  assert.notEqual(first.guestId, second.guestId);
  assert.equal(await find(), null);
  await b.call('friends/guests/' + first.guestId + '/number', { phone: null }, 404);
  await b.call('friends/discovery', { enabled: true, phone }, 400);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac('sha1', keys.totp).update(counter).digest();
  const code = String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
  const challenge = await owner.call('admin/challenge', { accountId: b.id, phone, code });
  await a.call('friends/verify', challenge, 400);
  await b.call('friends/verify', challenge);
  await b.call('friends/verify', challenge, 400);
  assert.equal(await find(), null);
  const consent = { enabled: true, phone };
  await b.call('friends/discovery', consent);
  const numbers = db.collection('guestLookups');
  assert.equal(await numbers.countDocuments({ 'review.accountId': b.id }), 2);
  assert.equal((await b.call('friends/guests')).guests.length, 0);
  const before = await list();
  await b.call('friends/discovery', consent);
  assert.deepEqual(await list(), before);
  const match = await find();
  assert.equal(match.accountId, b.id);
  const member = { phone, accountId: match.accountId, revision: match.revision, alias: 'Pilot' };
  const direct = await a.call('friends/guests', member, 201);
  assert.deepEqual(await a.call('friends/guests', member), direct);
  await a.call('friends/guests', { ...member, revision: randomUUID() }, 409);
  const third = await save();
  const review = (await list()).find(row => row.guestId === third.guestId).review;
  const link = { ...third, reviewId: review.reviewId, decision: 'link' };
  await b.call('friends/review', link, 409);
  await b.call('friends/discovery', { enabled: false });
  assert.equal(await find(), null);
  await a.call('friends/review', link, 409);
  await b.call('friends/discovery', consent);
  const rows = await list();
  await a.call('friends/review', { ...link, reviewId: rows.find(x => x.guestId === third.guestId).review.reviewId });
  assert.equal((await list()).find(x => x.guestId === third.guestId).accountId, b.id);
  await a.call('friends/guests/' + first.guestId + '/number', { phone: '+919000000005' });
  assert.equal((await list()).find(x => x.guestId === first.guestId).review, null);
  await numbers.updateOne({ _id: second.guestId }, { $set: { expiresAt: new Date(0) } });
  assert.equal((await list()).find(x => x.guestId === second.guestId).review, null);
  await save();
  await b.call('friends/block', { accountId: a.id });
  assert.equal(await find(), null);
  assert.ok((await list()).every(x => !x.review));
  assert.deepEqual((await b.call('friends/discovery')).blocked, [a.id]);
  await b.call('friends/unblock', { accountId: a.id });
  assert.equal((await find()).accountId, b.id);
  const pending = (await list()).find(row => row.review);
  await a.call('friends/review', { guestId: pending.guestId, reviewId: pending.review.reviewId, decision: 'wrong' });
  assert.equal(await numbers.countDocuments({ _id: pending.guestId }), 0);
  assert.ok(!JSON.stringify(await numbers.find().toArray()).includes(phone));
});
