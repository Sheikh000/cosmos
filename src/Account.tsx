import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Image, Keyboard, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { requireNativeModule } from 'expo';
import mark from '../assets/cosmos-mark.png';
import { useTheme } from './theme';

type Action = 'request' | 'restore' | 'login' | 'activate' | 'logout';
type Result = { state: 'active'; displayName: string; accountId: string }
  | { state: 'offline'; accountId?: string }
  | { state: 'requested' | 'signedOut' | 'activated' | 'localLogout' | 'expired' | 'limited' | 'invalid' | 'storage' | 'disabled' };

const native = requireNativeModule<{
  needsWelcome(): boolean;
  finishWelcome(): void;
  pilotAccount(action: Action, fields: Record<string, string>): Promise<Result>;
}>('UpiCapture');

export const needsWelcome = () => __DEV__ && (native.needsWelcome?.() ?? false);
export const finishWelcome = () => native.finishWelcome();
export type Account = ReturnType<typeof useAccount>;

export function useAccount() {
  const [result, setResult] = useState<Result>({ state: 'signedOut' });
  const [busy, setBusy] = useState(__DEV__);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const run = useCallback(async (action: Action, fields: Record<string, string> = {}) => {
    if (!__DEV__ || pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const next = await native.pilotAccount(action, fields);
      if (next.state === 'invalid' || next.state === 'limited' || next.state === 'offline') {
        setMessage(next.state === 'limited' ? 'Too many attempts. Try again in a minute.'
          : next.state === 'offline' ? 'Cannot reach Cosmos. Check the USB connection and local server, then try again.'
          : action === 'request' ? 'Check the mobile number and use a name without contact details.'
          : action === 'activate' ? 'Check your invitation and number. The invitation may have expired.'
          : 'Check your number and passphrase.');
        if (action === 'restore') setResult(next);
      } else {
        setResult(next);
      }
      return next.state;
    } catch {
      setResult({ state: 'storage' });
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }, []);

  useEffect(() => {
    if (!__DEV__) return;
    void run('restore');
  }, [run]);

  useEffect(() => {
    if (!['active', 'offline', 'limited'].includes(result.state)) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void run('restore');
    });
    return () => subscription.remove();
  }, [run, result.state]);

  const label = result.state === 'active' ? result.displayName
    : busy ? 'Checking account…'
    : result.state === 'offline' ? 'Connection unavailable'
    : result.state === 'storage' ? 'Secure session unavailable'
    : result.state === 'limited' ? 'Try again in a minute'
    : result.state === 'expired' ? 'Session expired'
    : 'Sign in or create account';
  return { result, busy, message, setMessage, label, run };
}

type Mode = 'welcome' | 'login' | 'request' | 'activate' | 'waiting';

export function Welcome({ account, finish }: { account: Account; finish: () => void }) {
  const { styles } = useTheme();
  const scroll = useRef<ScrollView>(null);
  return <ScrollView ref={scroll} keyboardShouldPersistTaps="handled"
    contentContainerStyle={[styles.page, styles.welcome]}>
    <AccountPanel account={account} finish={finish} onSubmit={() => scroll.current?.scrollTo({ y: 0, animated: false })} />
  </ScrollView>;
}

export function AccountPanel({ account, onSubmit, finish }: {
  account: Account; onSubmit: () => void; finish?: () => void;
}) {
  const { styles, colors } = useTheme();
  const { result, busy, message, setMessage, run } = account;
  const [mode, setMode] = useState<Mode>(finish ? 'welcome' : 'login');
  const [phone, setPhone] = useState('+91');
  const [passphrase, setPassphrase] = useState('');
  const [invite, setInvite] = useState('');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState('');
  const state = result.state;

  const navigate = useCallback((next: Mode) => {
    Keyboard.dismiss();
    onSubmit();
    setPassphrase('');
    setConfirm('');
    setInvite('');
    setMessage('');
    setMode(next);
  }, [onSubmit, setMessage]);

  useEffect(() => {
    if (!finish || mode === 'welcome') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) navigate('welcome');
      return true;
    });
    return () => back.remove();
  }, [finish, mode, busy, navigate]);

  async function submit() {
    Keyboard.dismiss();
    onSubmit();
    const number = phone.replace(/[\s-]/g, '');
    if (!/^\+91[6-9]\d{9}$/.test(number)) return setMessage('Enter +91 and a ten-digit mobile number.');
    if (mode !== 'login' && !name.trim()) return setMessage('Enter a display name.');
    if (mode === 'request') {
      const status = await run('request', { phone: number, displayName: name.trim() });
      if (status === 'requested') navigate('waiting');
      return;
    }
    if (mode === 'activate' && !/^[\w-]{43}$/.test(invite.trim())) {
      return setMessage('Enter the full invitation token.');
    }
    if (passphrase.length < 12) return setMessage('Use at least 12 characters for your passphrase.');
    if (mode === 'activate' && passphrase !== confirm) return setMessage('The passphrases do not match.');
    const status = mode === 'activate'
      ? await run('activate', { phone: number, passphrase, displayName: name.trim(), inviteToken: invite.trim() })
      : await run('login', { phone: number, passphrase });
    if (status === 'active' || status === 'activated') {
      navigate('login');
      setName('');
      if (status === 'active') {
        setPhone('+91');
        finish?.();
      }
    }
  }

  function signOut() {
    Alert.alert('Sign out?', 'Any unsent Cosmos loans and cached shared history will be removed from this device. Your private ledger stays here.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => void run('logout') },
    ]);
  }

  function button(label: string, press: () => void, primary = false) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: busy }}
      disabled={busy} onPress={press} style={[styles.button, primary && styles.primary, busy && styles.disabled]}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>;
  }

  function field(label: string, value: string, change: (value: string) => void, secure = false) {
    return <View key={label} style={styles.field}>
      <Text style={styles.small}>{label}</Text>
      <TextInput accessibilityLabel={label} style={styles.input} value={value}
        onChangeText={change} editable={!busy} secureTextEntry={secure} autoCorrect={false}
        autoCapitalize="none" importantForAutofill="no" autoComplete="off"
        maxLength={change === setName ? 64 : 256} selectionColor={colors.accent}
        keyboardType={change === setPhone ? 'phone-pad' : 'default'} />
    </View>;
  }

  if (mode === 'welcome' && finish) return <>
    <Image source={mark} style={styles.welcomeMark} accessible={false} />
    <Text accessibilityRole="header" style={styles.welcomeTitle}>Welcome to Cosmos</Text>
    <Text style={styles.body}>Track your spending privately on this phone. You can join the pilot now or sign in later from Settings.</Text>
    {button('Sign in', () => navigate('login'), true)}
    {button('Create account', () => navigate('request'))}
    {button('Continue offline', finish)}
    <Text style={styles.small}>Personal payments and SMS stay on this device. Cosmos loans sync separately.</Text>
  </>;

  const title = { login: 'Sign in', request: 'Create account', activate: 'Activate account', waiting: 'Request received', welcome: 'Welcome' }[mode];
  return <>
    {busy && <Text accessibilityLiveRegion="polite" style={styles.body}>Checking account…</Text>}
    {!!message && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{message}</Text>}
    {state === 'active' ? <>
      <Text style={styles.rowTitle}>{result.displayName}</Text>
      {button('Refresh account', () => void run('restore'))}
      {button('Sign out', signOut)}
    </> : state === 'storage' || state === 'offline' || state === 'limited' || state === 'invalid' ? <>
      {state === 'storage' && <Text style={styles.error}>Cannot access the secure session. Check that the latest debug build is installed.</Text>}
      {button('Retry connection', () => void run('restore'), true)}
      {button('Sign out on this device', signOut)}
    </> : <>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.heading}>{title}</Text>
      {state === 'activated' && mode === 'login' && <Text accessibilityLiveRegion="polite" style={styles.accent}>Account activated. Sign in with your new passphrase.</Text>}
      {state === 'expired' && <Text style={styles.body}>Your session ended. Sign in again.</Text>}
      {state === 'localLogout' && <Text style={styles.body}>Signed out on this device. Server logout could not be confirmed.</Text>}
      {mode === 'waiting' ? <Text style={styles.body}>If approved, you’ll receive a one-time invitation privately. You can continue offline and enter it later in Settings → Cosmos account.</Text> : <>
        <Text style={styles.small}>{mode === 'request'
          ? 'Use synthetic details only. Requesting access sends your display name and number for review. Cosmos keeps your name, a protected number lookup and its last four digits for up to seven days.'
          : 'Use synthetic pilot details only. Private payments and SMS stay on this device.'}</Text>
        {field('Mobile number (+91)', phone, setPhone)}
        {mode !== 'login' && field('Display name', name, setName)}
        {mode === 'activate' && field('Invitation token', invite, setInvite, true)}
        {mode !== 'request' && field(mode === 'activate' ? 'New passphrase (12+ characters)' : 'Passphrase', passphrase, setPassphrase, true)}
        {mode === 'activate' && field('Confirm passphrase', confirm, setConfirm, true)}
        {button(mode === 'request' ? 'Request access' : title, () => void submit(), true)}
      </>}
      {mode !== 'activate' && button('Use an invitation', () => navigate('activate'))}
      {mode === 'login' && !finish && button('Create account', () => navigate('request'))}
      {mode !== 'login' && button('Back to sign in', () => navigate('login'))}
    </>}
    {finish && button('Continue offline', finish)}
  </>;
}
