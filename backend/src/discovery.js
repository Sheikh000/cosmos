import { grantHistory } from './direct.js';
import { randomUUID } from 'node:crypto';
import { Failure, digest } from './security.js';
import { transaction } from './identity.js';

export function discovery(db, router, authenticate, limit, phoneLookup) {
  const accounts = db.collection('accounts');
  const numbers = db.collection('guestLookups');
  const guests = db.collection('guestSlots');
  const blocks = db.collection('blocks');
  const active = { role: 'member', status: 'active' };
  const visible = { ...active, verified: true, discoverable: true };
  const projection = { displayName: 1, lookup: 1, keyVersion: 1, verificationRevision: 1, suffix: 1 };

  async function blocked(a, b, session) {
    return blocks.findOne({ $or: [{ actor: a, target: b }, { actor: b, target: a }] }, { session });
  }

  async function eligible(ownerId, filter, session) {
    const account = await accounts.findOne({ ...visible, ...filter }, { session, projection });
    if (!account || account._id === ownerId || await blocked(ownerId, account._id, session)) return null;
    return account;
  }

  // A review lives on the expiring lookup. Replacing or deleting it invalidates the review.
  async function match(row, candidate, session) {
    if (!candidate || candidate._id === row.ownerId || row.expiresAt <= new Date() ||
        await blocked(row.ownerId, candidate._id, session)) return;
    if (row.review?.accountId === candidate._id && row.review.revision === candidate.verificationRevision) return;
    const review = { id: randomUUID(), accountId: candidate._id, revision: candidate.verificationRevision };
    await numbers.updateOne({ _id: row._id, ownerId: row.ownerId, lookup: row.lookup,
      keyVersion: row.keyVersion, expiresAt: { $gt: new Date() } }, { $set: { review } }, { session });
  }

  async function onSave(row, session) {
    // Serialize concurrent opt-in and guest saves on the matching account.
    const candidate = await accounts.findOneAndUpdate({
      ...active, lookup: row.lookup, keyVersion: row.keyVersion,
    }, { $inc: { matchRevision: 1 } }, { session, projection: { ...projection, verified: 1, discoverable: 1 } });
    if (candidate?.verified && candidate.discoverable) await match(row, candidate, session);
  }

  function write(action) {
    return async (req, res) => {
      const ownerId = res.locals.ownerId;
      await limit('identity', ownerId, 10);
      const result = await transaction(db, async session => {
        const { user } = await authenticate(req, session);
        if (user._id !== ownerId) throw new Failure();
        return action(ownerId, req.body, session);
      });
      res.json(result);
    };
  }

  router.get('/discovery', async (_req, res) => {
    const user = await accounts.findOne({ ...active, _id: res.locals.ownerId },
      { projection: { verified: 1, discoverable: 1 } });
    if (!user) throw new Failure();
    const list = await blocks.find({ actor: res.locals.ownerId }, { projection: { target: 1 } }).toArray();
    res.json({ verified: !!user.verified, discoverable: !!user.discoverable, blocked: list.map(b => b.target) });
  });

  router.post('/verify', write(async (ownerId, { challenge }, session) => {
    if (typeof challenge !== 'string' || !/^[\w-]{43}$/.test(challenge)) throw new Failure(400);
    const record = await db.collection('phoneChallenges').findOneAndDelete({
      _id: ownerId, digest: digest(challenge), expiresAt: { $gt: new Date() },
    }, { session });
    if (!record) throw new Failure(400);
    const result = await accounts.updateOne({ ...active, _id: ownerId, verified: false,
      lookup: record.lookup, keyVersion: record.keyVersion }, { $set: {
      verified: true, discoverable: false, verificationRevision: randomUUID(),
      verificationMethod: 'pilot-challenge', verifiedAt: new Date(),
    } }, { session });
    if (!result.matchedCount) throw new Failure(409);
    return { verified: true, discoverable: false };
  }));

  router.post('/discovery', write(async (ownerId, { enabled, phone }, session) => {
    if (typeof enabled !== 'boolean') throw new Failure(400);
    const filter = { ...active, _id: ownerId, verified: true };
    const changes = { discoverable: enabled };
    if (enabled) {
      filter.lookup = phoneLookup(phone);
      filter.keyVersion = 1;
      changes.suffix = phone.slice(-4);
    }
    const user = await accounts.findOneAndUpdate(filter, { $set: changes },
      { session, projection, returnDocument: 'after' });
    if (!user) throw new Failure(400);
    if (enabled) {
      const rows = numbers.find({ lookup: user.lookup, keyVersion: user.keyVersion,
        expiresAt: { $gt: new Date() } }, { session });
      for await (const row of rows) await match(row, user, session);
    } else {
      await numbers.updateMany({ 'review.accountId': ownerId }, { $unset: { review: '' } }, { session });
    }
    return { verified: true, discoverable: enabled };
  }));

  router.post('/block', write(async (ownerId, { accountId }, session) => {
    if (typeof accountId !== 'string' || accountId === ownerId) throw new Failure(400);
    await accounts.updateOne({ _id: ownerId }, { $inc: { directRevision: 1 } }, { session });
    const pair = { actor: ownerId, target: accountId };
    await blocks.updateOne(pair, { $setOnInsert: { at: new Date() } }, { session, upsert: true });
    await numbers.updateMany({ $or: [
      { ownerId, 'review.accountId': accountId }, { ownerId: accountId, 'review.accountId': ownerId },
    ] }, { $unset: { review: '' } }, { session });
    return { success: true };
  }));

  router.post('/unblock', write(async (ownerId, { accountId }, session) => {
    if (typeof accountId !== 'string') throw new Failure(400);
    const result = await blocks.deleteOne({ actor: ownerId, target: accountId }, { session });
    if (!result.deletedCount) throw new Failure(404);
    for (const [actor, target] of [[ownerId, accountId], [accountId, ownerId]]) {
      const candidate = await accounts.findOne({ ...visible, _id: target }, { session, projection });
      if (!candidate) continue;
      const rows = numbers.find({ ownerId: actor, lookup: candidate.lookup,
        keyVersion: candidate.keyVersion, expiresAt: { $gt: new Date() } }, { session });
      for await (const row of rows) await match(row, candidate, session);
    }
    return { success: true };
  }));

  router.post('/review', write(async (ownerId, body, session) => {
    const { guestId, reviewId, decision } = body;
    if (typeof guestId !== 'string' || typeof reviewId !== 'string' ||
        !['link', 'wrong'].includes(decision)) throw new Failure(400);
    const prior = await db.collection('historyGrants').findOne({ _id: reviewId, actor: ownerId, guestId }, { session });
    if (prior) {
      if (decision !== 'link' || (body.revision ?? 0) !== prior.revision ||
          (body.sharedRevision ?? 0) !== prior.sharedRevision ||
          JSON.stringify(body.eventIds ?? []) !== JSON.stringify(prior.eventIds)) throw new Failure(409);
      return { success: true };
    }
    const filter = { _id: guestId, ownerId };
    const row = await numbers.findOne({ ...filter, 'review.id': reviewId,
      expiresAt: { $gt: new Date() } }, { session });
    if (!row) throw new Failure(409);
    const candidate = await eligible(ownerId, { _id: row.review.accountId, lookup: row.lookup,
      keyVersion: row.keyVersion, verificationRevision: row.review.revision }, session);
    if (!candidate) throw new Failure(409);
    if (decision === 'link') {
      await grantHistory(db, session, ownerId, guestId, candidate._id, body);
      const result = await guests.updateOne({ ...filter, accountId: { $exists: false } },
        { $set: { accountId: candidate._id, linkedAt: new Date() } }, { session });
      if (!result.matchedCount) throw new Failure(409);
    }
    await numbers.deleteOne(filter, { session });
    return { success: true };
  }));

  async function reviews(ownerId, rows) {
    const valid = rows.filter(row => row.review && row.expiresAt > new Date());
    if (!valid.length) return new Map();
    const ids = valid.map(row => row.review.accountId);
    const candidates = await accounts.find({ ...visible, _id: { $in: ids } }, { projection }).toArray();
    const restricted = await blocks.find({ $or: [
      { actor: ownerId, target: { $in: ids } }, { actor: { $in: ids }, target: ownerId },
    ] }).toArray();
    const out = new Map();
    for (const row of valid) {
      const user = candidates.find(c => c._id === row.review.accountId && c.lookup === row.lookup &&
        c.keyVersion === row.keyVersion && c.verificationRevision === row.review.revision);
      if (user && !restricted.some(b => b.actor === user._id || b.target === user._id)) {
        out.set(row._id, { reviewId: row.review.id, accountId: user._id,
          displayName: user.displayName, suffix: user.suffix });
      }
    }
    return out;
  }

  return { onSave, eligible, reviews };
}
