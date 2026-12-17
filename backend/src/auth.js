import { administration } from './admin.js';
import { friends } from './friends.js';
import { createHmac } from 'node:crypto';
import express from 'express';
import { Failure, credential, digest, lookup, token } from './security.js';
import { day, redeem, transaction } from './identity.js';

function issue() {
  const accessToken = token();
  const refreshToken = token();
  const accessExpiresAt = new Date(Date.now() + 15 * 60000);
  return {
    response: { accessToken, refreshToken, accessExpiresAt },
    stored: { access: digest(accessToken), refresh: digest(refreshToken), accessExpiresAt },
  };
}

export function auth(db, secrets) {
  const router = express.Router();
  const accounts = db.collection('accounts');
  const sessions = db.collection('sessions');

  async function limit(scope, value, max) {
    const window = 60000;
    const bucket = Math.floor(Date.now() / window);
    const id = createHmac('sha256', secrets.phone)
      .update(`limit:${scope}:${value}:${bucket}`).digest('hex');
    const result = await db.collection('limits').findOneAndUpdate({ _id: id }, {
      $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * window) },
    }, { upsert: true, returnDocument: 'after' });
    if (result.count > max) throw new Failure(429);
  }

  router.use(async (req, res, next) => {
    await limit('ip', req.ip, 60);
    next();
  });
  router.use(express.json({ limit: '4kb', inflate: false }));
  router.use((req, res, next) => {
    req.body ??= {};
    if (Array.isArray(req.body)) throw new Failure(400);
    next();
  });

  router.post('/activate', async (req, res) => {
    const { phone, inviteToken, passphrase, displayName } = req.body;
    const id = lookup(secrets.phone, phone);
    await limit('activate', id, 5);
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 64) {
      throw new Failure(400);
    }
    const filter = { _id: id, digest: digest(inviteToken), keyVersion: 1, role: 'member' };
    const invites = db.collection('invites');
    if (!await invites.findOne({ ...filter, expiresAt: { $gt: new Date() } })) throw new Failure();
    const password = await credential(passphrase);
    const accountId = await transaction(db, session =>
      redeem(db, session, filter, password, displayName));
    res.status(201).json({ accountId });
  });

  router.post('/login', async (req, res) => {
    const id = lookup(secrets.phone, req.body.phone);
    await limit('login', id, 5);
    const account = await accounts.findOne({ lookup: id, keyVersion: 1 });
    // Unknown accounts incur the same password derivation cost.
    await credential(req.body.passphrase, account?.password);
    if (account?.status !== 'active' || account.role !== 'member') throw new Failure();
    const pair = issue();
    await transaction(db, async session => {
      // Serialize login with owner suspension and revocation.
      const result = await accounts.updateOne({
        _id: account._id, role: 'member', status: 'active', 'password.hash': account.password.hash,
      }, { $set: { lastLogin: new Date() } }, { session });
      if (!result.matchedCount) throw new Failure();
      await sessions.insertOne({
        accountId: account._id, ...pair.stored, expiresAt: new Date(Date.now() + 30 * day),
      }, { session });
    });
    res.json(pair.response);
  });

  router.post('/refresh', async (req, res) => {
    const pair = issue();
    await transaction(db, async session => {
      const record = await sessions.findOneAndUpdate({
        refresh: digest(req.body.refreshToken), expiresAt: { $gt: new Date() },
      }, { $set: pair.stored }, { session });
      if (!record || !await accounts.findOne({
        _id: record.accountId, status: 'active', role: 'member',
      }, { session, projection: { _id: 1 } })) throw new Failure();
    });
    res.json(pair.response);
  });

  async function authenticate(req, session) {
    const bearer = /^Bearer ([\w-]{43})$/.exec(req.get('authorization') ?? '');
    const now = new Date();
    const record = await sessions.findOne({
      access: digest(bearer?.[1]), accessExpiresAt: { $gt: now }, expiresAt: { $gt: now },
    }, { session });
    if (!record) throw new Failure();
    const user = await accounts.findOne({ _id: record.accountId, role: 'member', status: 'active' },
      { session, projection: { displayName: 1, role: 1 } });
    if (!user) throw new Failure();
    return { user, record };
  }

  router.get('/me', async (req, res) => {
    const { user } = await authenticate(req);
    res.json({ accountId: user._id, displayName: user.displayName, role: user.role });
  });

  router.post('/logout', async (req, res) => {
    if (req.body.refreshToken !== undefined) {
      // A device may need to revoke its session after the access token expires.
      await sessions.deleteOne({ refresh: digest(req.body.refreshToken) });
    } else {
      const { record } = await authenticate(req);
      await sessions.deleteOne({ _id: record._id });
    }
    res.sendStatus(204);
  });

  router.use(administration(db, secrets, limit));
  router.use('/friends', friends(db, secrets, authenticate, limit));
  return router;
}
