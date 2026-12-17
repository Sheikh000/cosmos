import process from 'node:process';
import { log, error } from 'node:console';
/* global fetch, AbortSignal */
import { terminal } from './terminal.js';

const port = Number(process.env.PORT ?? 3000);
async function request(path, body, access) {
  const response = await fetch(`http://127.0.0.1:${port}/v1/${path}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      ...(access && { Authorization: 'Bearer ' + access }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    error(`Request failed (HTTP ${response.status}).`);
    throw new Error();
  }
  if (response.status !== 204) return response.json();
}

try {
  await terminal(async (input, secret) => {
    if (process.argv[2] === 'activate') {
      const phone = await input.question('Invited synthetic number (+91…): ');
      const inviteToken = await secret('Private invitation token: ');
      const displayName = await input.question('Pilot display name: ');
      const passphrase = await secret('New passphrase (12+ characters): ');
      if (passphrase !== await secret('Confirm passphrase: ')) {
        error('Passphrases did not match.');
        process.exitCode = 1;
        return;
      }
      await request('activate', { phone, inviteToken, displayName, passphrase });
      log('Pilot member activated.');
      return;
    }
    if (process.argv[2] !== 'invite') throw new Error();
    const phone = await input.question('Synthetic owner number (+91…): ');
    const passphrase = await secret('Owner passphrase: ');
    const loginCode = await secret('Owner authenticator code: ');
    const { accessToken } = await request('admin/login', { phone, passphrase, code: loginCode });
    try {
      const member = await input.question('Second synthetic number (+91…): ');
      const code = await secret('Fresh owner authenticator code: ');
      const result = await request('admin/invites', { phone: member, code }, accessToken);
      log('Private one-time token (expires in 24 hours):', result.inviteToken);
    } finally {
      try {
        await request('admin/logout', {}, accessToken);
      } catch {
        error('Could not confirm logout. The session may still be active.');
        process.exitCode = 1;
      }
    }
  });
} catch {
  error('Check the local API, terminal and credentials. Use a fresh code for each invitation.');
  process.exitCode = 1;
}
