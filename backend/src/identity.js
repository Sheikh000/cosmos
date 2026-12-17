import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { Failure, digest, token } from './security.js';

export function database(uri) {
  if (!/^mongodb(?:\+srv)?:\/\/[^/?]+\/[^/?]+(?:\?|$)/.test(uri ?? '')) {
    throw new Error('Include a database name in MONGODB_URI.');
  }
  return new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 5000 });
}

export const day = 86400000;
export const transaction = (db, fn) =>
  db.client.withSession(session => session.withTransaction(() => fn(session)));

export async function prepare(db) {
  await db.collection('accounts').createIndex({ keyVersion: 1, lookup: 1 }, { unique: true });
  for (const name of ['accounts', 'invites']) {
    await db.collection(name).createIndex({ role: 1 }, {
      unique: true, partialFilterExpression: { role: 'owner' },
    });
  }
  for (const name of ['invites', 'sessions', 'limits', 'adminSessions', 'accessRequests', 'phoneChallenges']) {
    await db.collection(name).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  await db.collection('accessRequests').createIndex({ keyVersion: 1, lookup: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ access: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ refresh: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ accountId: 1 });
  await db.collection('blocks').createIndex({ actor: 1, target: 1 }, { unique: true });
  await db.collection('guestSlots').createIndex({ ownerId: 1, _id: 1 });
  await db.collection('guestSlots').createIndex({ ownerId: 1, accountId: 1 });
  await db.collection('guestLookups').createIndex({ 'review.accountId': 1 }, { sparse: true });
  await db.collection('guestLookups').createIndex({ keyVersion: 1, lookup: 1 });
  await db.collection('guestLookups').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('directSpaces').createIndex({ members: 1 });
  await db.collection('directCommands').createIndex({ actor: 1, operationId: 1 }, { unique: true });
  await db.collection('directEvents').createIndex({ spaceId: 1, time: -1 });
  await db.collection('directReports').createIndex({ actor: 1, target: 1, eventId: 1 }, { unique: true });
  await db.collection('directMutes').createIndex({ actor: 1, target: 1 }, { unique: true });
  await db.collection('historyGrants').createIndex({ actor: 1, guestId: 1 });
  await db.collection('audit').createIndex({ actor: 1, at: -1 });
}

export async function invite(db, session, lookup, role, actor) {
  const accounts = db.collection('accounts');
  if (await accounts.findOne({ lookup }, { session }) ||
      (role === 'owner' && await accounts.findOne({ role }, { session }))) throw new Failure(409);
  const inviteToken = token();
  const expiresAt = new Date(Date.now() + day);
  const inviteId = randomUUID();
  // Reissue invalidates the previous token. A member invite cannot replace an owner invite.
  await db.collection('invites').replaceOne({ _id: lookup, role }, {
    _id: lookup, role, inviteId, keyVersion: 1, digest: digest(inviteToken), expiresAt,
  }, { session, upsert: true });
  await db.collection('audit').insertOne({
    actor, action: 'invite', inviteId, role, at: new Date(),
  }, { session });
  return { inviteId, inviteToken, expiresAt };
}

export async function redeem(db, session, filter, password, displayName, lastStep = -1) {
  const accountId = randomUUID();
  const invites = db.collection('invites');
  const accounts = db.collection('accounts');
  const record = await invites.findOneAndDelete({
    ...filter, expiresAt: { $gt: new Date() },
  }, { session });
  if (!record) throw new Failure();
  await accounts.insertOne({
    _id: accountId, lookup: record._id, keyVersion: 1, password, displayName: displayName.trim(),
    role: record.role, status: 'active', verified: false, discoverable: false,
    lastStep, createdAt: new Date(),
  }, { session });
  await db.collection('audit').insertOne({
    actor: accountId, action: 'activate', inviteId: record.inviteId, at: new Date(),
  }, { session });
  return accountId;
}
