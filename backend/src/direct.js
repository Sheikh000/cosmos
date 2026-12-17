import { randomUUID } from 'node:crypto';
import { Failure } from './security.js';
import { transaction } from './identity.js';

const guestSpace = id => 'guest:' + id;
const pairSpace = (a, b) => [a, b].sort().join(':');
const member = { role: 'member', status: 'active' };
const isId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

function total(values) {
  const result = values.reduce((sum, value) => sum + BigInt(value), 0n);
  if (!Number.isSafeInteger(Number(result))) throw new Failure(400);
  return Number(result);
}

async function pair(db, session, actor, peer) {
  if (actor === peer) throw new Failure(400);
  // Serialize concurrent suspension, block and posting decisions on the participating accounts.
  for (const id of [actor, peer].sort()) {
    const result = await db.collection('accounts').updateOne({ _id: id, ...member },
      { $inc: { directRevision: 1 } }, { session });
    if (!result.matchedCount) throw new Failure(403);
  }
  if (await db.collection('blocks').findOne({ $or: [
    { actor, target: peer }, { actor: peer, target: actor },
  ] }, { session })) throw new Failure(403);
  return { _id: pairSpace(actor, peer), members: [actor, peer].sort() };
}

async function advance(db, session, space, lender, amount) {
  const result = await db.collection('directSpaces').findOneAndUpdate({ _id: space._id }, {
    $setOnInsert: { members: space.members, ...(space.guestId && { guestId: space.guestId }) },
    $inc: { revision: 1, balance: lender === space.members[0] ? amount : -amount },
  }, { upsert: true, returnDocument: 'after', session });
  if (!Number.isSafeInteger(result.balance)) throw new Failure(400);
  return result.revision;
}

async function post(db, session, actor, body) {
  const { operationId, targetId, kind, direction, amountPaise, time } = body;
  if (!isId(operationId) || !isId(targetId) || !['guest', 'member'].includes(kind) ||
      !['lent', 'owed'].includes(direction) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 ||
      !Number.isSafeInteger(time) || time <= 0 || time > Date.now() + 86400000) throw new Failure(400);
  const commands = db.collection('directCommands');
  const request = { targetId, kind, direction, amountPaise, time };
  const prior = await commands.findOne({ actor, operationId }, { session });
  if (prior) {
    if (Object.keys(request).some(key => prior.request[key] !== request[key])) throw new Failure(409);
    return prior.receipt;
  }
  let space;
  if (kind === 'guest') {
    // A queued guest write stays private even if the profile has since been linked.
    const slot = await db.collection('guestSlots').updateOne({ _id: targetId, ownerId: actor },
      { $inc: { loanRevision: 1 } }, { session });
    if (!slot.matchedCount) throw new Failure(404);
    space = { _id: guestSpace(targetId), members: [actor], guestId: targetId };
  } else {
    const saved = await db.collection('guestSlots').findOne({ ownerId: actor, accountId: targetId }, { session });
    if (!saved && !await db.collection('directSpaces').findOne({
      _id: pairSpace(actor, targetId), members: actor,
    }, { session })) throw new Failure(403);
    space = await pair(db, session, actor, targetId);
  }
  const [lender, borrower] = direction === 'lent' ? [actor, targetId] : [targetId, actor];
  const revision = await advance(db, session, space, lender, amountPaise);
  const eventId = randomUUID();
  await db.collection('directEvents').insertOne({
    _id: eventId, actor, spaceId: space._id, revision, lender, borrower, amountPaise, time,
  }, { session });
  const receipt = { eventId, revision };
  await commands.insertOne({ actor, operationId, request, receipt }, { session });
  return receipt;
}

// Called inside the same transaction that validates and consumes the identity review.
export async function grantHistory(db, session, actor, guestId, candidate, body) {
  const { eventIds = [], revision = 0, sharedRevision = 0, reviewId } = body;
  if (!Array.isArray(eventIds) || eventIds.some(id => !isId(id)) ||
      new Set(eventIds).size !== eventIds.length || !Number.isSafeInteger(revision)) throw new Failure(400);
  const spaceId = guestSpace(guestId);
  const source = await db.collection('directSpaces').findOne({ _id: spaceId, members: actor }, { session });
  if ((source?.revision ?? 0) !== revision) throw new Failure(409);
  if (eventIds.length) {
    const target = await pair(db, session, actor, candidate);
    const destination = await db.collection('directSpaces').findOne({ _id: target._id }, { session });
    if ((destination?.revision ?? 0) !== sharedRevision) throw new Failure(409);
    const events = db.collection('directEvents');
    const selected = await events.find({ spaceId, actor, _id: { $in: eventIds } }, { session }).toArray();
    if (selected.length !== eventIds.length) throw new Failure(409);
    const delta = total(selected.map(e => e.lender === actor ? e.amountPaise : -e.amountPaise));
    const next = await advance(db, session, target, actor, delta);
    await advance(db, session, source, actor, -delta);
    for (const event of selected) {
      await events.updateOne({ _id: event._id, spaceId }, { $set: {
        spaceId: target._id, revision: next,
        lender: event.lender === actor ? actor : candidate,
        borrower: event.borrower === actor ? actor : candidate,
      } }, { session });
    }
  }
  await db.collection('historyGrants').insertOne({
    _id: reviewId, actor, guestId, candidate, eventIds, revision, sharedRevision, at: new Date(),
  }, { session });
}

async function sync(db, session, actor, cursors) {
  const spaces = await db.collection('directSpaces').find({ members: actor }, { session }).toArray();
  const slots = await db.collection('guestSlots').find({ ownerId: actor }, { session }).toArray();
  const targets = new Map();
  for (const slot of slots) {
    const id = slot.accountId ?? slot._id;
    targets.set(id, { id, kind: slot.accountId ? 'member' : 'guest', name: slot.alias });
  }
  const peers = new Set([...targets.values()].filter(t => t.kind === 'member').map(t => t.id));
  for (const space of spaces) {
    if (!space.guestId) peers.add(space.members.find(id => id !== actor));
  }
  const users = await db.collection('accounts').find({ _id: { $in: [...peers] }, role: 'member' },
    { projection: { displayName: 1, status: 1 }, session }).toArray();
  const restricted = await db.collection('blocks').find({ $or: [{ actor }, { target: actor }] }, { session }).toArray();
  const muted = await db.collection('directMutes').find({ actor }, { session }).toArray();
  for (const u of users) {
    targets.set(u._id, { id: u._id, kind: 'member', name: u.displayName,
      unavailable: u.status !== 'active' || restricted.some(b => b.actor === u._id || b.target === u._id),
      muted: muted.some(m => m.target === u._id) });
  }
  const changes = [];
  for (const space of spaces) {
    if (cursors?.[space._id] === space.revision) continue;
    const id = space.guestId ?? space.members.find(value => value !== actor);
    const events = await db.collection('directEvents').find({ spaceId: space._id }, { session })
      .sort({ time: -1, _id: 1 }).toArray();
    changes.push({
      spaceId: space._id, revision: space.revision, targetId: id,
      name: space.guestId ? slots.find(s => s._id === id)?.alias : targets.get(id)?.name,
      kind: space.guestId ? 'guest' : 'member',
      balance: space.members[0] === actor ? space.balance : -space.balance,
      events: events.map(e => ({ eventId: e._id, time: e.time, amountPaise: e.amountPaise,
        direction: e.lender === actor ? 'lent' : 'owed', mine: e.actor === actor })),
    });
  }
  return { targets: [...targets.values()], changes, spaceIds: spaces.map(s => s._id) };
}

export function direct(db, router, authenticate, limit) {
  function endpoint(handler) {
    return async (req, res) => {
      const result = await transaction(db, async session => {
        const { user } = await authenticate(req, session);
        if (user._id !== res.locals.ownerId) throw new Failure();
        return handler(db, session, user._id, req.body);
      });
      res.json(result);
    };
  }
  router.post('/loans', endpoint(post));
  router.post('/sync', endpoint((db, session, actor, body) => sync(db, session, actor, body.cursors)));
  router.post('/safety', async (req, res, next) => {
    await limit('directSafety', res.locals.ownerId, 10);
    next();
  }, endpoint(async (db, session, actor, { target, action, eventId }) => {
    if (!isId(target) || actor === target || !['mute', 'unmute', 'report'].includes(action)) throw new Failure(400);
    const spaceId = pairSpace(actor, target);
    if (!await db.collection('directSpaces').findOne({ _id: spaceId, members: actor }, { session })) throw new Failure(403);
    if (action === 'report') {
      if (!isId(eventId) || !await db.collection('directEvents').findOne({
        _id: eventId, actor: target, spaceId,
      }, { session })) throw new Failure(400);
      await db.collection('directReports').updateOne({ actor, target, eventId },
        { $setOnInsert: { at: new Date() } }, { session, upsert: true });
    } else if (action === 'mute') {
      await db.collection('directMutes').updateOne({ actor, target },
        { $setOnInsert: { at: new Date() } }, { session, upsert: true });
    } else await db.collection('directMutes').deleteOne({ actor, target }, { session });
    return { success: true };
  }));
}
