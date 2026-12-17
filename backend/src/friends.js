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

  router.post('/lookup', async (req, res) => {
    const { ownerId } = res.locals;
    await limit('discovery', ownerId, 10);
    const id = lookup(secrets.phone, req.body.phone);
    const match = await db.collection('accounts').findOne({
      lookup: id, keyVersion: 1, verified: true, discoverable: true,
      status: 'active', _id: { $ne: ownerId },
    }, { projection: { displayName: 1 } });
    if (match) {
      const block = await db.collection('blocks').findOne({ $or: [
        { actor: ownerId, target: match._id }, { actor: match._id, target: ownerId },
      ] });
      if (!block) {
        return res.json({ match: {
          accountId: match._id, displayName: match.displayName, suffix: req.body.phone.slice(-4),
        } });
      }
    }
    res.json({ match: null });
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
    }, { projection: { expiresAt: 1 } }).toArray();
    const expiry = new Map(active.map(row => [row._id, row.expiresAt]));
    res.json({
      guests: page.map(row => ({
        guestId: row._id, alias: row.alias, lookupExpiresAt: expiry.get(row._id) ?? null,
      })),
      next: rows.length > 50 ? page.at(-1)._id : null,
    });
  });

  async function save(req, res) {
    const { ownerId } = res.locals;
    const creating = req.method === 'POST';
    const guestId = creating ? randomUUID() : req.params.guestId;
    const { phone } = req.body;
    const changes = {};
    if (creating || req.body.alias !== undefined) changes.alias = alias(req.body.alias);
    if (!changes.alias && phone === undefined) throw new Failure(400);
    await limit('guestChanges', ownerId, 10);
    const value = phone === undefined || phone === null ? null : lookup(secrets.phone, phone);
    const filter = { _id: guestId, ownerId };
    await transaction(db, async session => {
      const { user } = await authenticate(req, session);
      if (user._id !== ownerId) throw new Failure();
      const now = new Date();
      if (creating) {
        await guests.insertOne({ ...filter, ...changes, createdAt: now }, { session });
      } else {
        const result = await guests.updateOne(filter, {
          $set: { ...changes, updatedAt: now },
        }, { session });
        if (!result.matchedCount) throw new Failure(404);
      }
      // An alias edit alone never renews the phone lookup.
      if (value) {
        await numbers.replaceOne(filter, {
          ...filter, lookup: value, keyVersion: 1, expiresAt: new Date(now.getTime() + 90 * day),
        }, { session, upsert: true });
      } else if (phone === null) {
        await numbers.deleteOne(filter, { session });
      }
    });
    res.status(creating ? 201 : 200).json({ guestId });
  }

  router.post('/guests', save);
  router.patch('/guests/:guestId', save);
  return router;
}
