import process from 'node:process';
import { error, log } from 'node:console';
import { terminal } from './terminal.js';
import { credential, digest, keys, lookup, verifyCode } from './security.js';
import { database, invite, prepare, redeem, transaction } from './identity.js';

async function promptOwner(secrets) {
  return terminal(async (input, secret) => {
    const id = lookup(secrets.phone, await input.question('Synthetic owner number (+91…): '));
    const displayName = (await input.question('Pilot display name: ')).trim();
    if (!displayName || displayName.length > 64) throw new Error('Invalid display name');
    const passphrase = await secret('Passphrase (12+ characters): ');
    if (passphrase !== await secret('Confirm passphrase: ')) throw new Error('Mismatch');
    const password = await credential(passphrase);
    const step = verifyCode(secrets.totp, await secret('Authenticator code: '));
    return { id, displayName, password, step };
  });
}

let client;
try {
  const secrets = keys(process.env);
  client = database(process.env.MONGODB_URI);
  const db = client.db();
  await prepare(db);
  if (await db.collection('accounts').findOne({ role: 'owner' }, { projection: { _id: 1 } })) {
    error('An owner already exists. No account was changed.');
    process.exitCode = 1;
  } else {
    const { id, displayName, password, step } = await promptOwner(secrets);
    await transaction(db, async session => {
      const result = await invite(db, session, id, 'owner', 'bootstrap');
      const filter = { _id: id, digest: digest(result.inviteToken), keyVersion: 1, role: 'owner' };
      await redeem(db, session, filter, password, displayName, step);
    });
    log('Owner activated. Open /admin/ and sign in with a fresh authenticator code.');
  }
} catch {
  error('Owner setup failed. Check the terminal, number, name, passphrase, authenticator code and database access.');
  process.exitCode = 1;
} finally {
  await client?.close();
}
