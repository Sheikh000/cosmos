/* global document, window, navigator, fetch, FormData, AbortSignal */
const byId = id => document.getElementById(id);
const tabs = document.querySelectorAll('[data-view]');
const titles = { pending: 'Pending requests', members: 'Pilot members', events: 'Recent actions' };
const empty = { pending: 'No requests waiting for review.', members: 'No members have activated yet.', events: 'No actions recorded yet.' };
const verbs = { challenge: 'Issue challenge', invites: 'Invite member', decline: 'Decline', approve: 'Approve', revoke: 'Revoke sessions', suspend: 'Suspend' };
const date = value => new Date(value).toLocaleString();
let access = '';
let timeout;
let view = 'pending';
let data;
let selection;

function clear(message = '') {
  window.clearTimeout(timeout);
  access = '';
  data = selection = undefined;
  byId('action').close();
  byId('issued').close();
  byId('token').value = '';
  byId('confirm').reset();
  byId('login').reset();
  byId('rows').replaceChildren();
  byId('entry').hidden = false;
  byId('dashboard').hidden = byId('logout').hidden = true;
  byId('notice').textContent = message;
}

async function api(path, body) {
  const session = access;
  const response = await fetch('/v1/admin/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: 'Bearer ' + session }) },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (session !== access) throw new Error('Session changed. Sign in again.');
  if (response.status === 401 && session) clear();
  if (!response.ok) {
    const errors = {
      400: 'Check the number and request details.',
      401: session ? 'Session ended. Sign in again.' : 'Check your owner credentials and use a fresh code.',
      403: 'Enter a fresh authenticator code.',
      404: 'This record is no longer available. Refresh the list.',
      409: 'This number or account is already in use.',
      429: 'Too many attempts. Wait a minute and try again.',
    };
    throw new Error(errors[response.status] || 'Service unavailable. Please retry.');
  }
  if (response.status !== 204) return response.json();
}

function element(tag, text, style) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (style) node.className = style;
  return node;
}

function choose(action, row) {
  selection = { action, row };
  const form = byId('confirm');
  form.reset();
  const phone = ['invites', 'approve', 'challenge'].includes(action);
  form.elements.phone.required = phone;
  form.elements.phone.disabled = byId('phoneLabel').hidden = !phone;
  byId('problem').textContent = '';
  byId('actionTitle').textContent = byId('submit').textContent = verbs[action];
  const details = {
    challenge: 'Confirm the enrolled number. Send this separate challenge only through a channel controlled by that number. Use synthetic pilot identities only.',
    invites: 'An existing invitation for this number will be replaced.',
    approve: 'Confirm the number privately before issuing a one-time token.',
    decline: 'This removes the pending request.',
    revoke: 'The member will need to sign in again on every device.',
    suspend: 'This ends every session and blocks future sign-in.',
  };
  byId('detail').textContent = (row ? row.displayName + ' · ' + (row.suffix ? '•••• ' + row.suffix : row._id) + '. ' : '') + details[action];
  byId('action').showModal();
}

function render() {
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
  const rows = byId('rows');
  rows.replaceChildren();
  byId('title').textContent = titles[view];
  if (!data) return;
  if (!data[view].length) rows.append(element('p', empty[view]));
  for (const row of data[view]) {
    const item = element('div', '', 'row');
    const info = element('div', '');
    const actions = element('div', '', 'actions');
    const add = (key, style) => {
      const button = element('button', verbs[key], style);
      button.onclick = () => choose(key, row);
      actions.append(button);
    };
    if (view === 'events') {
      info.append(element('strong', row.action.replaceAll('-', ' ')),
        element('div', [date(row.at), 'Actor ' + row.actor, row.accountId || row.requestId || row.inviteId].filter(Boolean).join(' · '), 'meta'));
    } else {
      info.append(element('strong', row.displayName));
      if (view === 'pending') {
        info.append(element('div', '•••• ' + row.suffix + ' · ' + date(row.createdAt), 'meta'));
        add('decline'); add('approve', 'primary');
      } else {
        info.append(element('div', row.status + ' · ' + row._id, 'meta'));
        if (row.status === 'active') {
          if (!row.verified) add('challenge');
          add('revoke'); add('suspend', 'danger');
        }
      }
    }
    item.append(info, actions);
    rows.append(item);
  }
}

async function refresh() {
  byId('notice').textContent = '';
  byId('reload').disabled = true;
  byId('health').textContent = 'Checking service…';
  try {
    data = await api('overview');
    byId('health').textContent = 'API and database connected · ' + new Date().toLocaleTimeString();
    render();
  } catch (err) {
    byId('notice').textContent = err.message;
    byId('health').textContent = 'Refresh failed';
    data = undefined;
    render();
  } finally {
    byId('reload').disabled = false;
  }
}

byId('login').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const result = await api('login', Object.fromEntries(new FormData(form)));
    access = result.accessToken;
    timeout = window.setTimeout(() => clear('Session ended. Sign in again.'), 15 * 60000);
    byId('entry').hidden = true;
    byId('dashboard').hidden = byId('logout').hidden = false;
    await refresh();
  } catch (err) {
    byId('notice').textContent = err.message;
  } finally {
    form.elements.passphrase.value = form.elements.code.value = '';
    button.disabled = false;
  }
};

byId('confirm').onsubmit = async event => {
  event.preventDefault();
  const { action, row } = selection;
  const body = Object.fromEntries(new FormData(event.currentTarget));
  if (row) body[row.suffix ? 'requestId' : 'accountId'] = row._id;
  byId('submit').disabled = byId('cancel').disabled = true;
  try {
    const result = await api(action, body);
    byId('action').close();
    if (result.inviteToken || result.challenge) {
      byId('issuedTitle').textContent = result.challenge ? 'Verification challenge' : 'Invitation created';
      byId('delivery').textContent = result.challenge
        ? 'Send this only to the enrolled number through an independent channel. It expires in 10 minutes. Never send it back through the access request.'
        : 'Copy this one-time token now. Deliver it privately to the intended member. It expires in 24 hours.';
      byId('token').value = result.challenge || result.inviteToken;
      byId('copy').textContent = 'Copy token';
      byId('issued').showModal();
    }
    await refresh();
  } catch (err) {
    byId('problem').textContent = err.message;
  } finally {
    byId('confirm').elements.code.value = '';
    byId('submit').disabled = byId('cancel').disabled = false;
  }
};

for (const tab of tabs) tab.onclick = () => { view = tab.dataset.view; render(); };
byId('action').oncancel = event => { if (byId('submit').disabled) event.preventDefault(); };
byId('action').onclose = () => byId('confirm').reset();
byId('invite').onclick = () => choose('invites');
byId('reload').onclick = refresh;
byId('cancel').onclick = () => byId('action').close();
byId('close').onclick = () => byId('issued').close();
byId('issued').onclose = () => { byId('token').value = ''; };
byId('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(byId('token').value);
    byId('copy').textContent = 'Copied';
  } catch {
    byId('token').select();
    byId('copy').textContent = 'Copy manually';
  }
};
byId('logout').onclick = async () => {
  byId('logout').disabled = true;
  try {
    await api('logout', {});
    clear();
  } catch {
    clear('Signed out locally. Server revocation could not be confirmed.');
  } finally {
    byId('logout').disabled = false;
  }
};
window.addEventListener('pagehide', () => clear());
