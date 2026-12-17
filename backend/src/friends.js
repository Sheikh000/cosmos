import { direct } from './direct.js';
import { discovery } from './discovery.js';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { day, transaction } from './identity.js';
import { Failure, lookup } from './security.js';

function alias(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 ||
      /[\p{Cc}@]|(?:\D*\d){10}/u.test(value)) throw new Failure(400);
  return value.trim();
}

export function friends(db, secrets, authenticate, limit) {
  const router = express.Router();
  const guests = db.collection('guestSlots');
  const numbers = db.collection('guestLookups');

  router.use(async (req, res, next) => {
    const { user } = await authenticate(req);
    res.locals.ownerId = user._id;
    next();
  });

  direct(db, router, authenticate, limit);
  const phoneLookup = phone => lookup(secrets.phone, phone);
  const { onSave, eligible, reviews } = discovery(db, router, authenticate, limit, phoneLookup);

  router.post('/lookup', async (req, res) => {
    const { ownerId } = res.locals;
    await limit('discovery', ownerId, 10);
    const match = await eligible(ownerId, { lookup: phoneLookup(req.body.phone), keyVersion: 1 });
    res.json({ match: match ? {
      accountId: match._id, displayName: match.displayName, suffix: req.body.phone.slice(-4),
      revision: match.verificationRevision,
    } : null });
  });

  router.get('/guests', async (req, res) => {
    const { ownerId } = res.locals;
    const filter = { ownerId };
    if (req.query.after !== undefined) {
      if (typeof req.query.after !== 'string' || req.query.after.length !== 36) throw new Failure(400);
      filter._id = { $gt: req.query.after };
    }
    const rows = await guests.find(filter).sort({ _id: 1 }).limit(51).toArray();
    const page = rows.slice(0, 50);
    const active = await numbers.find({
      ownerId, _id: { $in: page.map(row => row._id) }, expiresAt: { $gt: new Date() },
    }).toArray();
    const pending = await reviews(ownerId, active);
    const expiry = new Map(active.map(row => [row._id, row.expiresAt]));
    res.json({
      guests: page.map(row => ({
        guestId: row._id, alias: row.alias, accountId: row.accountId ?? null,
        review: pending.get(row._id) ?? null, lookupExpiresAt: expiry.get(row._id) ?? null,
      })),
      next: rows.length > 50 ? page.at(-1)._id : null,
    });
  });

  async function save(req, res) {
    const { ownerId } = res.locals;
    const creating = !req.params.guestId;
    const guestId = creating ? randomUUID() : req.params.guestId;
    const { phone, accountId, revision } = req.body;
    if (accountId !== undefined && (!creating || typeof accountId !== 'string' ||
        typeof revision !== 'string' || !phone)) throw new Failure(400);
    const changes = {};
    if (creating || req.body.alias !== undefined) changes.alias = alias(req.body.alias);
    if (!changes.alias && phone === undefined) throw new Failure(400);
    await limit('guestChanges', ownerId, 10);
    const value = phone === undefined || phone === null ? null : lookup(secrets.phone, phone);
    const filter = { _id: guestId, ownerId };
    const existing = await transaction(db, async session => {
      const { user } = await authenticate(req, session);
      if (user._id !== ownerId) throw new Failure();
      const now = new Date();
      if (accountId !== undefined) {
        const candidate = await eligible(ownerId, { _id: accountId, verificationRevision: revision,
          lookup: value, keyVersion: 1 }, session);
        if (!candidate) throw new Failure(409);
        // Serialize duplicate saves and recheck current discovery while binding the selected ID.
        const current = await db.collection('accounts').updateOne({
          _id: accountId, status: 'active', discoverable: true, verified: true, verificationRevision: revision,
        }, { $inc: { matchRevision: 1 } }, { session });
        if (!current.matchedCount) throw new Failure(409);
        const saved = await guests.findOne({ ownerId, accountId }, { session, projection: { _id: 1 } });
        if (saved) return saved._id;
        await guests.insertOne({ ...filter, alias: candidate.displayName, accountId, createdAt: now }, { session });
        return;
      }
      if (creating) {
        await guests.insertOne({ ...filter, ...changes, createdAt: now }, { session });
      } else {
        const result = await guests.updateOne({ ...filter, accountId: { $exists: false } }, {
          $set: { ...changes, updatedAt: now },
        }, { session });
        if (!result.matchedCount) throw new Failure(404);
      }
      // An alias edit alone never renews the phone lookup.
      if (value) {
        const row = { ...filter, lookup: value, keyVersion: 1, expiresAt: new Date(now.getTime() + 90 * day) };
        await numbers.replaceOne(filter, row, { session, upsert: true });
        await onSave(row, session);
      } else if (phone === null) {
        await numbers.deleteOne(filter, { session });
      }
    });
    res.status(creating && !existing ? 201 : 200).json({ guestId: existing ?? guestId });
  }

  router.post('/guests', save);
  router.patch('/guests/:guestId', save);
  router.post('/guests/:guestId/number', save);
  return router;
}
