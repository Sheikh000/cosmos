import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, Share, Text, TextInput, View } from 'react-native';
import { requireNativeModule } from 'expo';
import { HistoryReview } from './DirectLoans';
import type { Direct } from './directLedger';
import { ledger, type PersonBalance } from './ledger';
import { matchesFriend } from './FriendPicker';
import { useTheme } from './theme';

type Identity = { accountId: string; displayName: string; suffix: string };
type Match = Identity & { revision: string };
type Guest = {
  guestId: string; alias: string; lookupExpiresAt: string | null; accountId: string | null;
  review: (Identity & { reviewId: string }) | null;
};
type Page = { guests: Guest[]; next: string | null };
type Discovery = { verified: boolean; discoverable: boolean; blocked: string[] };
type Operation = 'lookup' | 'save' | 'guests' | 'number' | 'review' | 'status' | 'verify' | 'discovery' | 'block' | 'unblock';
const native = requireNativeModule<{
  pilotAccount(action: 'friends', fields: Record<string, string>): Promise<{ state: string; payload?: string }>;
}>('UpiCapture');

function number(value: string) {
  const digits = value.replace(/[\s()-]/g, '');
  return /^[6-9]\d{9}$/.test(digits) ? '+91' + digits : /^\+91[6-9]\d{9}$/.test(digits) ? digits : '';
}

function usePilot(ownerId: string) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const run = useCallback(async (task: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    Keyboard.dismiss();
    setMessage('');
    setBusy(true);
    try { await task(); }
    catch (err) {
      setMessage(err instanceof PilotError ? err.message : 'Could not finish. Refresh and try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);

  const call = useCallback(async <T,>(operation: Operation, fields: Record<string, string> = {}) => {
    const response = await native.pilotAccount('friends', { ...fields, operation, ownerId });
    if (response.state === 'ok' && response.payload) return JSON.parse(response.payload) as T;
    const errors: Record<string, string> = {
      offline: 'Connection unavailable. Check the network and retry.',
      expired: 'Session ended. Sign in from Settings.',
      limited: 'Too many requests. Try again in a minute.',
      stale: 'This match has changed. Refresh before continuing.',
      invalid: operation === 'verify' ? 'Invalid or expired challenge.' : 'Check the name and full mobile number.',
    };
    throw new PilotError(errors[response.state] ?? 'Could not complete the request.');
  }, [ownerId]);

  const { styles, colors } = useTheme();
  function button(label: string, press: () => void, primary = false) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy}
      accessibilityState={{ disabled: busy }} onPress={press}
      style={[styles.button, primary && styles.primary, busy && styles.disabled]}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>;
  }
  function field(label: string, value: string, change: (value: string) => void, secure = false) {
    return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.muted}
      value={value} onChangeText={change} editable={!busy} style={styles.input} autoCorrect={false}
      autoCapitalize="none" secureTextEntry={secure} maxLength={64} importantForAutofill="no" />;
  }
  const feedback = busy ? <Text accessibilityLiveRegion="polite" style={styles.small}>Checking Cosmos…</Text>
    : message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null;
  return { run, call, button, field, feedback, busy, setMessage };
}

class PilotError extends Error {}

export function PilotSearch({ ownerId, people, open, saved }: {
  ownerId: string; people: PersonBalance[]; open: (id: string) => void; saved: () => void;
}) {
  const { styles } = useTheme();
  const { run, call, button, field, feedback, setMessage } = usePilot(ownerId);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [alias, setAlias] = useState('');
  const [match, setMatch] = useState<Match | null>();
  const phone = number(query);
  const numeric = /^[+\d()\s-]+$/.test(query);
  const name = (numeric ? alias : query).trim();
  const local = query.trim() ? people.filter(person => matchesFriend(person, query) ||
    (!!phone && person.contactNumbers?.some(value => number(value) === phone))) : [];

  function search(value: string) {
    setShowAll(false);
    setQuery(value);
    setAlias('');
    setMatch(undefined);
    setMessage('');
  }

  async function pick() {
    const selected = await ledger.pickContact();
    if (!selected) return;
    await ledger.discardContact();
    search(selected.number);
    setAlias(selected.name);
  }

  return <>
    {field('Name or mobile number', query, search)}
    {button('Choose a number from contacts', () => void run(pick))}
    {local.slice(0, showAll ? local.length : 5).map(person => <View key={person.id}>
      {button(person.name + ' · On this phone · ' + person.id.slice(-6), () => open(person.id))}
    </View>)}
    {local.length > 5 && button(showAll ? 'Show fewer' : 'All matches (' + local.length + ')', () => setShowAll(!showAll))}
    {feedback}
    {query.trim() !== '' && <View style={styles.panel}>
      <Text style={styles.rowTitle}>Cosmos pilot</Text>
      <Text style={styles.small}>Use synthetic details only. Your local profile, payments and contact links stay on this device.</Text>
      {numeric && !phone && <Text style={styles.small}>Enter a ten-digit Indian mobile number or include +91.</Text>}
      {!!phone && <>
        <Text style={styles.small}>Checking sends this number to Cosmos. A search does not save it.</Text>
        {button('Check number on Cosmos', () => void run(async () => {
          setMatch(undefined);
          setMatch((await call<{ match: Match | null }>('lookup', { phone })).match);
        }))}
      </>}
      {match ? <>
        <Text style={styles.heading}>{match.displayName} · •••• {match.suffix}</Text>
        {button('Save verified member', () => void run(async () => {
          await call('save', { alias: match.displayName, accountId: match.accountId, revision: match.revision, phone });
          saved();
        }), true)}
      </> : (!numeric || match === null) && <>
        {match === null && <>
          <Text style={styles.body}>No available match. You can still save a private guest.</Text>
          {field('Guest name', alias, setAlias)}
          <Text style={styles.small}>Saving keeps a protected number lookup for 90 days. Only you can review a future match.</Text>
        </>}
        {!!name && button('Save private guest', () => void run(async () => {
          await call('save', { alias: name, ...(phone && { phone }) });
          saved();
        }), true)}
        {match === null && button('Invite to Cosmos', () => void run(async () => {
          await Share.share({ message: 'Join the Cosmos pilot. Choose Create account in Cosmos to request access.' });
        }))}
      </>}
    </View>}
  </>;
}

export function PilotFriends({ ownerId, direct }: { ownerId: string; direct: Direct }) {
  const { styles } = useTheme();
  const { run, call, button, field, feedback, busy } = usePilot(ownerId);
  const [expanded, setExpanded] = useState(false);
  const [profile, setProfile] = useState<Discovery>();
  const [page, setPage] = useState<Page>();
  const [selected, setSelected] = useState('');
  const [change, setChange] = useState('');
  const [verification, setVerification] = useState('');
  const [manage, setManage] = useState(false);
  const load = useCallback(async () => {
    const status = await call<Discovery>('status');
    const first = await call<Page>('guests');
    setPage(first);
    setProfile(status);
    setSelected('');
    setChange('');
  }, [call]);
  useEffect(() => { void run(load); }, [load, run]);

  function mutate(operation: Operation, fields: Record<string, string>) {
    void run(async () => {
      await call(operation, fields);
      setVerification('');
      await Promise.all([load(), direct.refresh()]);
    });
  }
  const pending = page?.guests.filter(g => g.review).length ?? 0;
  const guest = page?.guests.find(g => g.guestId === selected);
  const review = guest?.review;
  const target = guest?.accountId ?? review?.accountId;
  return <View style={styles.panel}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.optionRow}
      onPress={() => setExpanded(!expanded)}>
      <Text style={styles.rowTitle}>Cosmos friends</Text>
      <Text style={styles.accent}>{pending ? 'Review matches (' + pending + ')' : expanded ? 'Hide' : 'Manage'}</Text>
    </Pressable>
    {feedback}
    {expanded && <>
      <Text style={styles.small}>Earlier guest loans stay private unless you select them to share. New loans to members are shared.</Text>
      <View style={styles.wrap}>
        {button('Refresh', () => void run(async () => { await Promise.all([load(), direct.refresh()]); }))}
        {profile && button(profile.discoverable ? 'Discovery on' : 'Discovery off', () => {
          setManage(!manage); setVerification('');
        })}
      </View>
      {manage && profile && <View style={styles.shareCard}>
        {!profile.verified ? <>
          <Text style={styles.body}>Verify your pilot number using the separate challenge delivered to it. Verification leaves discovery off.</Text>
          {field('Verification challenge', verification, setVerification, true)}
          {button('Verify number', () => mutate('verify', { challenge: verification.trim() }))}
        </> : profile.discoverable ? <>
          <Text style={styles.body}>Members with your number can find you. Turning this off removes pending matches.</Text>
          {button('Turn off discovery', () => mutate('discovery', { enabled: 'false' }))}
        </> : <>
          <Text style={styles.body}>Let members who know your number see your display name and last four digits, including in guest reviews.</Text>
          {field('Your verified mobile number', verification, setVerification)}
          {button('Enable discovery', () => mutate('discovery', { enabled: 'true', phone: number(verification) }))}
        </>}
      </View>}
      {profile?.blocked.map(id => <View key={id}>
        {button('Unblock member · ' + id.slice(-6), () => mutate('unblock', { accountId: id }))}
      </View>)}
      {page && !page.guests.length && <Text style={styles.body}>Use Add friend to save a pilot member or a private guest.</Text>}
      {page?.guests.map(row => <View key={row.guestId} style={styles.field}>
        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ expanded: selected === row.guestId, disabled: busy }}
          style={styles.optionRow} onPress={() => { setSelected(selected === row.guestId ? '' : row.guestId); setChange(''); }}>
          <Text style={[styles.rowTitle, styles.grow]}>{row.alias} · {row.guestId.slice(-6)}</Text>
          <Text style={styles.accent}>{row.review ? 'Review match' : row.accountId ? 'Member' : 'Guest'}</Text>
        </Pressable>
        {guest?.guestId === row.guestId && <View style={styles.shareCard}>
          {review && <>
            <Text style={styles.heading}>{review.displayName} · •••• {review.suffix}</Text>
            <Text style={styles.small}>Is this the person you saved? Wrong person removes the lookup and keeps the guest.</Text>
            <HistoryReview key={review.reviewId} direct={direct} guestId={row.guestId} accountId={review.accountId}
              name={review.displayName} busy={busy} submit={fields => mutate('review', {
                guestId: row.guestId, reviewId: review.reviewId, decision: 'link', ...fields,
              })} />
            {button('Wrong person', () => mutate('review', { guestId: row.guestId, reviewId: review.reviewId, decision: 'wrong' }))}
            {button('Review later', () => setSelected(''))}
          </>}
          {!row.accountId && <>
            <Text style={styles.small}>{row.lookupExpiresAt ? 'Lookup expires ' + new Date(row.lookupExpiresAt).toLocaleDateString('en-IN') : 'No active number lookup'}. Saving a number starts a new 90-day lookup.</Text>
            {field('New synthetic mobile number', change, setChange)}
            {button('Save number', () => mutate('number', { guestId: row.guestId, phone: number(change) }))}
            {!!row.lookupExpiresAt && button('Remove number', () => mutate('number', { guestId: row.guestId }))}
          </>}
          {target && !profile?.blocked.includes(target) && button('Block member · ' + target.slice(-6), () => Alert.alert('Block this member?', 'This stops discovery in both directions and removes pending matches.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => mutate('block', { accountId: target }) },
          ]))}
        </View>}
      </View>)}
      {page?.next && button('More friends', () => void run(async () => {
        const next = await call<Page>('guests', { after: page.next! });
        setPage({ ...next, guests: [...page.guests, ...next.guests] });
      }))}
    </>}
  </View>;
}
