import { randomUUID } from 'node:crypto';
import express from 'express';
import { day, invite, transaction } from './identity.js';
import { Failure, credential, digest, lookup, token, verifyCode } from './security.js';

export function administration(db, secrets, limit) {
  const router = express.Router();
  const accounts = db.collection('accounts');
  const sessions = db.collection('adminSessions');
  const requests = db.collection('accessRequests');
  const audit = db.collection('audit');

  router.post('/access-requests', async (req, res) => {
    const { displayName, phone } = req.body;
    const id = lookup(secrets.phone, phone);
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 64 ||
        /[\p{Cc}@]|(?:\D*\d){10}/u.test(displayName)) throw new Failure(400);
    await limit('request', id, 3);
    await limit('request-ip', req.ip, 10);
    const now = new Date();
    const key = { lookup: id, keyVersion: 1 };
    // Never reveal registration or pending invitation status to an unauthenticated caller.
    if (!await accounts.findOne(key, { projection: { _id: 1 } }) &&
        !await db.collection('invites').findOne({ _id: id, expiresAt: { $gt: now } })) {
      await requests.deleteOne({ ...key, expiresAt: { $lte: now } });
      await requests.updateOne(key, { $setOnInsert: {
        _id: randomUUID(), displayName: displayName.trim(), suffix: phone.slice(-4),
        createdAt: now, expiresAt: new Date(now.getTime() + 7 * day),
      } }, { upsert: true });
    }
    res.status(202).json({ received: true });
  });

  async function consumeCode(actor, code, session) {
    const step = verifyCode(secrets.totp, code);
    const result = await accounts.updateOne({
      _id: actor, role: 'owner', status: 'active', lastStep: { $lt: step },
    }, { $set: { lastStep: step } }, { session });
    if (!result.matchedCount) throw new Failure(403);
  }

  router.post('/admin/login', async (req, res) => {
    const id = lookup(secrets.phone, req.body.phone);
    await limit('owner-login', id, 5);
    const user = await accounts.findOne({ lookup: id, keyVersion: 1, role: 'owner', status: 'active' });
    await credential(req.body.passphrase, user?.password);
    if (!user) throw new Failure();
    const accessToken = token();
    const expiresAt = new Date(Date.now() + 15 * 60000);
    try {
      await transaction(db, async session => {
        await consumeCode(user._id, req.body.code, session);
        await sessions.insertOne({ _id: digest(accessToken), actor: user._id, expiresAt }, { session });
        await audit.insertOne({ actor: user._id, action: 'admin-login', at: new Date() }, { session });
      });
    } catch (err) {
      if (err instanceof Failure) throw new Failure();
      throw err;
    }
    res.json({ accessToken, expiresAt });
  });

  async function owner(req, session) {
    const bearer = /^Bearer ([\w-]{43})$/.exec(req.get('authorization') ?? '');
    const record = await sessions.findOne({
      _id: digest(bearer?.[1]), expiresAt: { $gt: new Date() },
    }, { session });
    if (!record || !await accounts.findOne({
      _id: record.actor, status: 'active', role: 'owner',
    }, { session, projection: { _id: 1 } })) throw new Failure();
    return record;
  }

  router.post('/admin/logout', async (req, res) => {
    const record = await owner(req);
    await sessions.deleteOne({ _id: record._id });
    res.sendStatus(204);
  });

  router.get('/admin/overview', async (req, res) => {
    await owner(req);
    const pending = await requests.find({ expiresAt: { $gt: new Date() } }, {
      projection: { displayName: 1, suffix: 1, createdAt: 1 },
    }).sort({ createdAt: 1 }).limit(100).toArray();
    const members = await accounts.find({ role: 'member' }, {
      projection: { displayName: 1, status: 1, verified: 1, createdAt: 1 },
    }).sort({ createdAt: -1 }).limit(100).toArray();
    const events = await audit.find({}, {
      projection: { _id: 0, action: 1, at: 1, actor: 1, accountId: 1, requestId: 1, inviteId: 1 },
    }).sort({ at: -1 }).limit(30).toArray();
    res.json({ pending, members, events });
  });

  function change(action) {
    return async (req, res) => {
      const { actor } = await owner(req);
      await limit('admin', actor, 5);
      const result = await transaction(db, async session => {
        await owner(req, session);
        await consumeCode(actor, req.body.code, session);
        return action(req.body, session, actor);
      });
      res.json(result);
    };
  }

  router.post('/admin/invites', change(async ({ phone }, session, actor) => {
    const id = lookup(secrets.phone, phone);
    const result = await invite(db, session, id, 'member', actor);
    await requests.deleteOne({ lookup: id, keyVersion: 1 }, { session });
    return result;
  }));

  for (const action of ['approve', 'decline']) {
    router.post('/admin/' + action, change(async ({ requestId, phone }, session, actor) => {
      if (typeof requestId !== 'string') throw new Failure(400);
      const record = await requests.findOneAndDelete({
        _id: requestId, expiresAt: { $gt: new Date() }, keyVersion: 1,
      }, { session });
      if (!record) throw new Failure(404);
      await audit.insertOne({ actor, action, requestId, at: new Date() }, { session });
      if (action === 'decline') return { success: true };
      if (lookup(secrets.phone, phone) !== record.lookup) throw new Failure(400);
      return invite(db, session, record.lookup, 'member', actor);
    }));
  }

  router.post('/admin/challenge', change(async ({ accountId, phone }, session, actor) => {
    if (typeof accountId !== 'string') throw new Failure(400);
    const id = lookup(secrets.phone, phone);
    const member = await accounts.findOne({
      _id: accountId, role: 'member', status: 'active', verified: false, lookup: id, keyVersion: 1,
    }, { session, projection: { _id: 1 } });
    if (!member) throw new Failure(400);
    const challenge = token();
    const expiresAt = new Date(Date.now() + 10 * 60000);
    await db.collection('phoneChallenges').replaceOne({ _id: accountId }, {
      _id: accountId, lookup: id, keyVersion: 1, digest: digest(challenge), expiresAt,
    }, { upsert: true, session });
    await audit.insertOne({ actor, action: 'issue-challenge', accountId, at: new Date() }, { session });
    return { challenge, expiresAt };
  }));

  for (const action of ['suspend', 'revoke']) {
    router.post('/admin/' + action, change(async ({ accountId }, session, actor) => {
      if (typeof accountId !== 'string') throw new Failure(400);
      const changes = { lastRevocation: new Date() };
      if (action === 'suspend') changes.status = 'suspended';
      const result = await accounts.updateOne({ _id: accountId, role: 'member' },
        { $set: changes }, { session });
      if (!result.matchedCount) throw new Failure(404);
      if (action === 'suspend') {
        await db.collection('guestLookups').updateMany({ 'review.accountId': accountId },
          { $unset: { review: '' } }, { session });
        await db.collection('phoneChallenges').deleteOne({ _id: accountId }, { session });
      }
      await db.collection('sessions').deleteMany({ accountId }, { session });
      await audit.insertOne({ actor, action, accountId, at: new Date() }, { session });
      return { success: true };
    }));
  }
  return router;
}
