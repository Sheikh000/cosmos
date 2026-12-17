import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, AppState, BackHandler, Keyboard, Linking, Modal, PermissionsAndroid, Pressable, ScrollView,
  StatusBar, Switch, Text, TextInput, View,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  classifications, countsAsSpending, dateKey, ledger,
  type Category, type Classification, type Coverage, type CsvPreview, type Direction, type GroupDebt, type GroupDraft, type Entry, type EntryDetails, type Payment, type PersonBalance, type Scan, type Snapshot,
} from './ledger';
import { TransactionRow } from './TransactionRow';
import { Groups, GroupDetails } from './Groups';
import { GroupPayment, GroupMembers } from './GroupForms';
import { equalShare, groupBalance } from './groupMath';
import { AddMenu } from './AddMenu';
import { Transition } from './Transition';
import { Welcome, needsWelcome, finishWelcome, useAccount, type Account } from './Account';
import { DirectBalances, DirectLoanForm } from './DirectLoans';
import { useDirect } from './directLedger';
import { PilotSearch, PilotFriends } from './PilotFriends';
import { Settings } from './Settings';
import { DeletedList, MonthlyList, SmsReview } from './ReviewLists';
import { ContactButton, ContactContext, useContacts } from './ContactActions';
import { FriendChoices, FriendPicker, hasFullName, ownsId, selectedId } from './FriendPicker';
import { People, PersonDetails } from './People';
import { ChoosePeople, ReviewShares, type Participant } from './SplitExpense';
import { balanceBeforeRepayment, keyOf } from './spending';
import { Activity } from './Activity';
import { defaults, type Filters } from './activityFilters';
import { PaymentSuggestions, type PaymentAction } from './PaymentSuggestions';
import { TransactionSummary } from './TransactionSummary';
import { QuickEntry } from './QuickEntry';
import { Home } from './Home';
import { MonthPicker } from './MonthPicker';
import Insights from './Insights';
import { categoryIcon, categoryIcons, Icon, type IconName } from './icons';

import { Backup } from './Backup';
import { ThemeContext, useAppTheme } from './theme';
import { Navigation, TopBar, type Tab } from './Navigation';

type Sheet = 'direct' | 'summary' | 'split' | 'friend' | 'manual' | 'paste' | 'details' | 'person' | 'repayment' | 'categories' | 'types' | 'scan' | 'csv' | 'backup' | 'restore' | 'newGroup' | 'members' | 'groupExpense' | 'groupSettlement' | 'monthly' | 'deleted' | null;

const typeIcons: Record<Classification, IconName> = {
  expense: 'arrow-top-right',
  income: 'arrow-bottom-left',
  lent: 'hand-coin-outline',
  owed: 'account-clock-outline',
  transfer: 'swap-horizontal',
};

const emptyDetails: EntryDetails = {
  classification: 'expense', customTypeId: null, categoryId: null,
  purpose: '', notes: '', tags: '', remember: false,
};

const emptySnapshot: Snapshot = { monthly: [], recovery: [], groups: [], entries: [], categories: [], types: [], people: [], patterns: [], rules: [] };
const amountPattern = /^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?$/;
const swatchNames = ['Terracotta', 'Blue', 'Green', 'Ochre', 'Rose', 'Teal', 'Purple', 'Grey'];
const swatches = ['#D98358', '#5279AE', '#648660', '#A27A49', '#A06684', '#548D83', '#806EB0', '#74847B'];

function leaveDraft(changed: boolean, leave: () => void) {
  if (!changed) { leave(); return; }
  Alert.alert('Discard changes?', 'Your unsaved changes will be lost.', [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: leave },
  ]);
}

export default function App() {
  const theme = useAppTheme();
  const [welcome, setWelcome] = useState(needsWelcome);
  const account = useAccount();
  if (welcome) return (
    <ThemeContext.Provider value={theme}>
      <SafeAreaProvider>
        <SafeAreaView style={theme.styles.root}>
          <StatusBar barStyle={theme.night ? 'light-content' : 'dark-content'} />
          <Welcome account={account} finish={() => { finishWelcome(); setWelcome(false); }} />
        </SafeAreaView>
      </SafeAreaProvider>
    </ThemeContext.Provider>
  );
  return <LedgerApp theme={theme} account={account} />;
}

function LedgerApp({ theme, account }: { theme: ReturnType<typeof useAppTheme>; account: Account }) {
  const { night, colors, styles, reduceMotion, screenReader, money: formatMoney, hidden } = theme;
  const [adding, setAdding] = useState(false);
  const [splitBill, setSplitBill] = useState(false);
  function revealForEdit(action: () => void) {
    if (!hidden) { action(); return; }
    Alert.alert('Show amounts to continue?', 'This form displays payment amounts. You can hide them again with the eye icon.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Show amounts', onPress: () => { theme.togglePrivacy(); action(); } },
    ]);
  }
  const [tab, setTab] = useState<Tab>('Home');
  const previousTab = useRef<Tab>('Home');
  useEffect(() => {
    if (tab !== 'Settings') return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab(previousTab.current);
      return true;
    });
    return () => handler.remove();
  }, [tab]);
  const [month, setMonth] = useState(dateKey(Date.now()).slice(0, 7));
  const [data, setData] = useState<Snapshot>(emptySnapshot);
  const [loadedMonth, setLoadedMonth] = useState<string>();
  const [coverage, setCoverage] = useState<Coverage>({
    smsBuild: false, contacts: false, receive: false, read: false, capture: false, lastSync: null,
  });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [groupId, setGroupId] = useState('');
  const [focusEvent, setFocusEvent] = useState<string>();
  const [groupDebt, setGroupDebt] = useState<GroupDebt>();
  const groupDirty = useRef(false);
  const groups = data.groups ?? [];
  const group = groups.find(item => item.id === groupId);
  const inGroup = tab === 'Friends' && groupsOpen && !!group;
  const groupTotals = groupBalance(groups.flatMap(item => item.debts));
  function openGroup(id: string, focus?: string) {
    setTab('Friends');
    setGroupsOpen(true);
    setGroupId(id);
    setFocusEvent(focus);
  }
  useEffect(() => {
    if (!inGroup || sheet || adding) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setGroupId(''); return true; });
    return () => back.remove();
  }, [inGroup, sheet, adding]);
  const [activityFilters, setActivityFilters] = useState<Filters>(defaults);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const requestSequence = useRef(0);
  const [error, setError] = useState('');
  const [navHeight, setNavHeight] = useState(70);
  const [picker, setPicker] = useState<'type' | 'category' | null>(null);
  const [manualFriend, setManualFriend] = useState(false);
  const [chosenFriendId, setChosenFriendId] = useState<string>();
  const [friendNickname, setFriendNickname] = useState('');
  const direct = useDirect(account);
  const pilotId = account.result.state === 'active' ? account.result.accountId : '';
  const [friendName, setFriendName] = useState('');
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [equalSplit, setEqualSplit] = useState(true);
  const splitStart = useRef<{ origin: 'manual' | 'details' | 'summary'; participants: typeof participants; equal: boolean } | null>(null);
  const [reviewSplit, setReviewSplit] = useState(false);
  const splitting = participants.length > 0;
  const [personId, setPersonId] = useState('');
  const repaymentStart = useRef({ amount: '', date: '', friendId: '', notes: '' });
  const [repaymentId, setRepaymentId] = useState('');
  const [repaymentEntry, setRepaymentEntry] = useState<Entry>();
  const [repaymentNotes, setRepaymentNotes] = useState('');
  const [paste, setPaste] = useState('');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<Direction>('debit');
  const [paymentStatus, setPaymentStatus] = useState<Payment['status']>('posted');
  const [assignedFriend, setAssignedFriend] = useState('');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(dateKey(Date.now()));
  const [parseInfo, setParseInfo] = useState('');
  const [canLearn, setCanLearn] = useState(false);
  const [learn, setLearn] = useState(false);
  const [details, setDetails] = useState<EntryDetails>(emptyDetails);
  const summaryFromPerson = useRef(false);
  const [selectedEntry, setSelectedEntry] = useState<Entry>();
  const [typeName, setTypeName] = useState('');
  const [typeBase, setTypeBase] = useState<Classification>('owed');
  const [extraFields, setExtraFields] = useState(false);
  const [addingType, setAddingType] = useState(false);
  const pageScroll = useRef<ScrollView>(null);
  const formScroll = useRef<ScrollView>(null);
  const formOffset = useRef(0);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [iconQuery, setIconQuery] = useState('');
  const [categoryDraft, setCategoryDraft] = useState<Category | null>(null);
  const [scan, setScan] = useState<Scan>();
  const [csv, setCsv] = useState<CsvPreview>();

  const draftOpen = useRef(false);
  useEffect(() => { draftOpen.current = !!sheet && sheet !== 'person'; }, [sheet]);
  const { reloadPreferences } = theme;
  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    try {
      const [snapshot, permissions] = await Promise.all([ledger.snapshot(month), ledger.coverage()]);
      if (requestSequence.current !== sequence) return;
      reloadPreferences();
      setData(snapshot);
      setLoadedMonth(month);
      setCoverage(permissions);
      setError('');
    } catch {
      if (requestSequence.current === sequence) setError('Could not load your ledger. Try reopening the app.');
    }
  }, [month, reloadPreferences]);

  useEffect(() => {
    const sequence = requestSequence;
    async function resume() {
      void refresh();
      if (!draftOpen.current) {
        try { if (await ledger.refreshContacts()) await refresh(); }
        catch { /* Keep the saved name if the contacts provider is unavailable. */ }
      }
    }
    void resume();
    const changes = ledger.addListener('onLedgerChange', () => { void refresh(); });
    const visibility = AppState.addEventListener('change', phase => {
      if (phase === 'active') void resume();
    });
    return () => {
      sequence.current++;
      changes.remove();
      visibility.remove();
    };
  }, [refresh]);

  const revealFocusedField = useCallback(() => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput();
      const scroll = formScroll.current;
      const viewport = scroll?.getNativeScrollRef();
      if (!input || !scroll || !viewport) return;
      input.measureInWindow((_x, inputTop, _width, inputHeight) => {
        viewport.measureInWindow((_left, top, _viewportWidth, height) => {
          if (!Keyboard.isVisible() || TextInput.State.currentlyFocusedInput() !== input) return;
          const visibleBottom = Math.min(top + height, Keyboard.metrics()?.screenY ?? Infinity);
          const hiddenHeight = inputTop + inputHeight + 20 - visibleBottom;
          if (hiddenHeight > 0) scroll.scrollTo({ y: formOffset.current + hiddenHeight, animated: !reduceMotion });
        });
      });
    }, 80);
  }, [reduceMotion]);

  useEffect(() => {
    formOffset.current = 0;
    if (!sheet) return;
    const shown = Keyboard.addListener('keyboardDidShow', revealFocusedField);
    return () => {
      shown.remove();
      if (focusTimer.current) clearTimeout(focusTimer.current);
    };
  }, [sheet, reviewSplit, addingType, revealFocusedField]);

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (cause) {
      Alert.alert('Could not finish', cause instanceof Error ? cause.message : 'Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const [undoTimeout, setUndoTimeout] = useState(9000);
  useEffect(() => {
    void AccessibilityInfo.getRecommendedTimeoutMillis(9000).then(setUndoTimeout).catch(() => {});
  }, []);

  function showNotice(text: string, undo?: string) {
    if (screenReader) AccessibilityInfo.announceForAccessibility(text + (undo ? ' Undo available.' : ''));
    Toast.show({ type: 'ledger', text1: text, position: 'bottom', bottomOffset: navHeight + 10,
      autoHide: !screenReader || !undo, visibilityTime: undo ? undoTimeout : 4500, props: { undo } });
  }

  const initialDraft = useRef({ name: '', date: '', type: 'expense' as Classification });

  function confirmDiscard(next: () => void) {
    const initial = initialDraft.current;
    const changed = sheet === 'paste' ? paste || amount || merchant || date !== initial.date :
      amount || merchant !== initial.name || date !== initial.date || splitting || details.categoryId !== null ||
      details.classification !== initial.type || details.customTypeId !== null || details.notes || details.tags ||
      details.purpose || (addingType && typeName);
    leaveDraft(!!changed, next);
  }

  function openManual(classification: Classification = 'expense', name = '', shared = false) {
    setChosenFriendId(selectedId(people, name));
    setSplitBill(shared);
    initialDraft.current = { name, date: dateKey(Date.now()), type: classification };
    setExtraFields(false);
    setParticipants([]);
    setEqualSplit(true);
    setAmount('');
    setDirection(classification === 'income' ? 'credit' : 'debit');
    setMerchant(name);
    setDate(dateKey(Date.now()));
    setDetails({ ...emptyDetails, classification });
    setAddingType(false);
    setSheet('manual');
  }

  function openPaste() {
    initialDraft.current.date = dateKey(Date.now());
    setPaste('');
    setAmount('');
    setDirection('debit');
    setPaymentStatus('posted');
    setMerchant('');
    setDate(dateKey(Date.now()));
    setParseInfo('');
    setCanLearn(false);
    setLearn(false);
    setSheet('paste');
  }

  function closeSheet() {
    if (sheet === 'scan') setScan(undefined);
    Keyboard.dismiss();
    setPicker(null);
    setSheet(null);
    setSelectedEntry(undefined);
  }

  async function previewPaste() {
    const [payment, eligible] = await Promise.all([ledger.previewPaste(paste), ledger.canLearn(paste)]);
    setCanLearn(eligible);
    setLearn(false);
    if (payment) {
      setAmount(String(payment.amountPaise / 100));
      setDirection(payment.direction);
      setPaymentStatus(payment.status);
      setMerchant(payment.merchant ?? '');
      setDate(dateKey(payment.time));
      setParseInfo([
        payment.status === 'posted' ? 'Check the details before saving.' : `The alert is ${payment.status}.`,
        payment.timeBasis === 'received' ? 'Payment date unavailable. Check the date.' : '',
        [payment.bank, payment.account && `••${payment.account}`, payment.reference].filter(Boolean).join(' · '),
      ].filter(Boolean).join('\n'));
    } else {
      setParseInfo('This format could not be read. Fill in the details below.');
    }
  }

  function validateAmountAndDate() {
    const trimmedAmount = amount.trim();
    if (!amountPattern.test(trimmedAmount) || Number(trimmedAmount.replaceAll(',', '')) <= 0) {
      Alert.alert('Check the amount', 'Enter a positive rupee amount with up to two decimal places.');
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      Alert.alert('Check the date', 'Use YYYY-MM-DD.');
      return null;
    }
    return { amount: trimmedAmount, date: date.trim() };
  }

  async function savePaste() {
    const values = validateAmountAndDate();
    if (!values) return;
    await ledger.savePaste(paste, values.amount, direction, merchant, values.date, paymentStatus, learn);
    setMonth(date.trim().slice(0, 7));
    closeSheet();
    showNotice(learn ? 'Saved. You can sync a month to look for this format.' : 'Saved to your ledger.');
    await refresh();
  }

  async function saveManual() {
    const values = validateAmountAndDate();
    if (!values) return;
    const shares = validatedShares();
    if (!shares) return;
    await ledger.saveManual({ ...values, merchant, friendId: chosenFriendId ?? selectedId(people, merchant), direction, details, shares });
    setMonth(values.date.slice(0, 7));
    closeSheet();
    showNotice(splitting ? `Split saved · Your share ${formatMoney(myShare)}` : details.classification === 'owed' ? 'Money taken recorded.' : 'Transaction added.');
    await refresh();
  }

  async function requestSms(permission: 'receive' | 'read') {
    const history = permission === 'read';
    const result = await PermissionsAndroid.request(
      history ? PermissionsAndroid.PERMISSIONS.READ_SMS : PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
      {
        title: history ? 'Read SMS for a month sync' : 'Capture new payment SMS',
        message: history
          ? 'Cosmos reads inbox messages locally to find UPI alerts in the month you choose.'
          : 'Cosmos reads new SMS locally to save UPI alerts automatically.',
        buttonPositive: 'Continue',
        buttonNegative: 'Cancel',
      },
    );
    await refresh();
    if (result !== PermissionsAndroid.RESULTS.GRANTED) {
      Alert.alert('SMS access unavailable', 'Check app permissions in Android Settings. Some installers restrict SMS access.', [
        { text: 'Cancel' }, { text: 'Open settings', onPress: () => { void Linking.openSettings(); } },
      ]);
    }
    return result === PermissionsAndroid.RESULTS.GRANTED;
  }

  async function previewMonth() {
    if (!coverage.read && !await requestSms('read')) return;
    setScan(await ledger.previewMonth(month));
    setSheet('scan');
  }

  async function previewCsv() {
    const preview = await ledger.previewCsv();
    if (!preview) return;
    setCsv(preview);
    setSheet('csv');
  }

  async function applyCsv(preview: CsvPreview) {
    const result = await ledger.importCsv(preview.token);
    closeSheet();
    showNotice(`Imported ${result.added} transactions, ${result.profiles} friends and ${result.matches} matches. ` +
      (result.groups || result.events ? `${result.groups} groups updated, ${result.events} group records added. ` : '') +
      `${result.duplicates} duplicates skipped.`);
    await refresh();
  }

  function openRepayment(entry?: Entry, chosen?: PersonBalance, flow: Direction = 'credit') {
    const friend = entry?.kind === 'repayment'
      ? people.find(item => ownsId(item, entry.personId))
      : chosen;
    const initial = {
      friendId: friend?.id ?? '',
      amount: entry ? String(entry.amountPaise / 100) : String((friend?.[flow === 'credit' ? 'receivable' : 'payable'] ?? 0) / 100),
      date: dateKey(entry?.time ?? Date.now()), notes: entry?.notes ?? '',
    };
    repaymentStart.current = initial;
    setRepaymentEntry(entry);
    setRepaymentId(initial.friendId);
    setDirection(entry?.direction ?? flow);
    setAmount(initial.amount);
    setDate(initial.date);
    setRepaymentNotes(initial.notes);
    setSheet('repayment');
  }

  function edit(entry: Entry, destination: 'details' | 'split' = 'details') {
    if (entry.kind === 'repayment') {
      openRepayment(entry);
      return;
    }
    setExtraFields(Boolean(entry.purpose || entry.tags || entry.notes));
    const saved = entry.shares.map(share => ({ friendId: share.friendId, name: share.name, amount: String(share.paise / 100) }));
    setParticipants(saved);
    setEqualSplit(!saved.length);
    setSelectedEntry(entry);
    setAmount(String(entry.amountPaise / 100));
    setDate(dateKey(entry.time));
    setMerchant(entry.merchant ?? '');
    setChosenFriendId(entry.personId ?? undefined);
    setAssignedFriend(entry.personName ?? entry.merchant ?? '');
    setDirection(entry.direction);
    setDetails({
      classification: entry.classification, customTypeId: entry.customTypeId ?? null,
      categoryId: entry.categoryId, purpose: entry.purpose, tags: entry.tags, notes: entry.notes,
      remember: false,
    });
    setAddingType(false);
    if (destination === 'split') {
      splitStart.current = { origin: 'summary', participants: saved, equal: false };
      setReviewSplit(false);
    }
    setSheet(destination);
  }

  function reviewPayment(entry: Entry, action: PaymentAction, friend: PersonBalance) {
    const { name } = friend;
    if (action === 'repayment') {
      openRepayment(entry, friend);
    } else if (action === 'split') {
      edit(entry, 'split');
      setParticipants([{ friendId: friend.id, name, amount: '' }]);
      setEqualSplit(true);
    } else {
      edit(entry);
      setChosenFriendId(friend.id);
      setAssignedFriend(name);
      setDetails(previous => ({ ...previous, classification: 'lent', customTypeId: null }));
    }
  }

  async function saveEdit(entry: Entry) {
    const values = validateAmountAndDate();
    if (!values) return;
    const shares = validatedShares();
    if (!shares) return;
    const token = await ledger.editEntry(entry.id, { ...values, merchant, friendName: assignedFriend, friendId: chosenFriendId ?? selectedId(people, assignedFriend), direction, details, shares });
    closeSheet();
    showNotice(splitting ? `Split saved · Your share ${formatMoney(myShare)}` : 'Transaction updated.', token);
    await refresh();
  }

  async function saveRepayment() {
    const values = validateAmountAndDate();
    if (!values) return;
    if (!selectedPerson) return;
    const token = await ledger.saveRepayment({
      friendId: selectedPerson.id,
      ...values, entryId: repaymentEntry?.id ?? null, direction, notes: repaymentNotes,
    });
    closeSheet();
    showNotice(repaymentEntry?.kind === 'repayment' ? 'Repayment updated.' : 'Repayment recorded.', token);
    await refresh();
  }

  function removeEntry(entry: Entry) {
    const name = entry.personName || entry.merchant || entry.purpose || 'Payment';
    Alert.alert('Delete transaction?', name + ' · ' + formatMoney(entry.amountPaise), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void run(async () => {
        const token = await ledger.deleteEntry(entry.id);
        closeSheet();
        showNotice('Deleted. Recover in Settings for 30 days.', token);
        await refresh();
      }); } },
    ]);
  }

  const entries = loadedMonth === month ? data.entries : [];
  const today = dateKey(Date.now());
  const dueCount = data.monthly.filter(item => item.due <= today).length;
  const people = data.people ?? [];
  const lentBalance = people.reduce((total, item) => total + Math.max(0, item.receivable), 0);
  const owedBalance = people.reduce((total, item) => total + Math.max(0, item.payable), 0);
  const person = people.find(item => item.id === personId);
  const selectedPerson = sheet === 'repayment' && repaymentId
    ? people.find(item => item.id === repaymentId) : undefined;
  const linkedPayment = repaymentEntry && repaymentEntry.kind !== 'repayment';
  const appliedBefore = repaymentEntry?.kind === 'repayment' &&
    repaymentStart.current.friendId === repaymentId ? repaymentEntry.amountPaise : 0;
  const before = selectedPerson ? balanceBeforeRepayment(selectedPerson, repaymentEntry) : 0;
  const available = Math.max(appliedBefore, direction === 'credit' ? before : -before);
  const repaymentPaise = sheet === 'repayment' ? Math.round(Number(amount.replaceAll(',', '')) * 100) : 0;
  const after = before + (direction === 'credit' ? -repaymentPaise : repaymentPaise);
  const repaymentError = sheet !== 'repayment' || !amount.trim() ? '' :
    !amountPattern.test(amount.trim()) || !Number.isSafeInteger(repaymentPaise) || repaymentPaise <= 0
    ? 'Enter a positive amount with up to two decimal places.' : selectedPerson && repaymentPaise > available
      ? 'The repayment exceeds the outstanding balance.' : '';

  const currentEntry = selectedEntry && (entries.find(item => item.id === selectedEntry.id)
    ?? people.flatMap(item => item.entries).find(item => item.id === selectedEntry.id)
    ?? selectedEntry);
  const reminderEntry = sheet === 'summary' && currentEntry && countsAsSpending(currentEntry) &&
    !currentEntry.groupId && !currentEntry.splitPaise && currentEntry.merchant ? currentEntry : undefined;

  function reminderOptions(entry: Entry) {
    const exists = data.monthly.some(plan => plan.seed === entry.id ||
      (plan.name.toLowerCase() === entry.merchant?.toLowerCase() && plan.paise === entry.amountPaise));
    Alert.alert('Monthly reminder', exists
      ? 'A reminder is already set for this expense.'
      : 'Home will remind you each month, starting one month after this payment. Nothing is recorded automatically.', [
      { text: 'Cancel', style: 'cancel' },
      exists ? { text: 'View reminders', onPress: () => setSheet('monthly') } :
        { text: 'Remind me monthly', onPress: () => { void run(async () => {
          await ledger.startMonthly(entry.id);
          await refresh();
          setSheet('monthly');
        }); } },
    ], { cancelable: true });
  }

  // A contact choice can rename an existing participant or disambiguate two equal names.
  useEffect(() => {
    if (!sheet || !data.people.length) return;
    const labels = new Map<string, string>();
    for (const profile of data.people) {
      labels.set(profile.id, profile.name);
      for (const alias of profile.aliases) labels.set(alias.id, alias.name);
    }
    const label = chosenFriendId && labels.get(chosenFriendId);
    if (label && sheet === 'manual' && (details.classification === 'lent' || details.classification === 'owed')) setMerchant(label);
    if (label && sheet === 'details') setAssignedFriend(label);
    if (sheet === 'split' || sheet === 'details' || sheet === 'manual') {
      setParticipants(current => {
        let changed = false;
        const next = current.map(row => {
          const name = row.friendId && labels.get(row.friendId);
          if (!name || name === row.name) return row;
          changed = true;
          return { ...row, name };
        });
        return changed ? next : current;
      });
    }
  }, [data.people, chosenFriendId, sheet, details.classification]);
  const customTypes = data.types ?? [];
  const reviewCount = entries.filter(item => item.review).length;
  const findCategory = (id: number | null) => data.categories.find(category => category.id === id);

  function saveGroup(draft: GroupDraft) {
    void run(async () => {
      const id = await ledger.saveGroup(draft);
      groupDirty.current = false;
      closeSheet();
      await refresh();
      openGroup(id);
      showNotice({ create: 'Group created.', members: 'Members added.', expense: 'Group expense saved.',
        settle: 'Settlement recorded.', remove: 'Last addition undone.' }[draft.action]);
    });
  }

  function openSummary(entry: Entry) {
    if (entry.groupId) { closeSheet(); openGroup(entry.groupId, entry.groupEventId); return; }
    Keyboard.dismiss();
    summaryFromPerson.current = sheet === 'person';
    setSelectedEntry(entry);
    setSheet('summary');
  }

  function button(label: string, onPress: () => void, primary = false, disabled = false, icon?: IconName, accessibilityLabel = label) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled, busy: primary && busy }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed, disabled && styles.disabled]}>
        {primary && busy ? <ActivityIndicator size="small" color={colors.accentText} /> : icon && <Icon name={icon} size={20} color={primary ? colors.accentText : colors.accent} />}
        {!!label && <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>}
      </Pressable>
    );
  }

  function friendPicker(editing = false) {
    const select = (name: string, id?: string) => {
      setChosenFriendId(id);
      if (editing) setAssignedFriend(name);
      else setMerchant(name);
      setDetails({ ...details, remember: false });
    };
    return <FriendPicker people={people} value={editing ? assignedFriend : merchant} select={select} create={name => {
      void run(async () => {
        select(await ledger.addFriend(name, '', false));
        await refresh();
      });
    }} />;
  }

  function chip(label: string, selected: boolean, onPress: () => void, key = label, icon?: IconName) {
    return (
      <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
        style={[styles.chip, selected && styles.chipSelected]}>
        {icon && <Icon name={icon} size={18} color={selected ? colors.accent : colors.muted} />}
        <Text style={[styles.small, selected && styles.accent]}>{label}</Text>
      </Pressable>
    );
  }

  function field(label: string, value: string, change: (value: string) => void, options: { multiline?: boolean; numeric?: boolean; placeholder?: string } = {}) {
    return (
      <View style={styles.field}>
        <Text style={styles.buttonText}>{label}</Text>
        <TextInput accessibilityLabel={label} value={value} onChangeText={change}
          placeholder={options.placeholder} placeholderTextColor={colors.muted} multiline={options.multiline}
          onFocus={() => { if (sheet && Keyboard.isVisible()) revealFocusedField(); }}
          keyboardType={options.numeric ? 'decimal-pad' : 'default'}
          style={[styles.input, options.multiline && styles.multiline]} />
      </View>
    );
  }

  function rows(items: Entry[]) {
    const recent = tab === 'Home';
    const today = dateKey(Date.now());
    const shortDate = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
    return items.map((entry, i) => <TransactionRow key={entry.id} item={entry} category={findCategory(entry.categoryId)}
      when={recent ? (dateKey(entry.time) === today ? 'Today' : shortDate.format(entry.time)) : dateKey(entry.time)}
      types={customTypes} first={!recent || i === 0} last={!recent || i === items.length - 1} onOpen={openSummary} />);
  }

  function emptyState(icon: IconName, title: string, hint: string) {
    return <View style={styles.emptyState}>
      <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}><Icon name={icon} size={22} color={colors.accent} /></View>
      <Text style={styles.rowTitle}>{title}</Text><Text style={styles.small}>{hint}</Text>
    </View>;
  }

  function openTypeEditor() {
    Keyboard.dismiss();
    setTypeName('');
    setTypeBase('owed');
    setAddingType(true);
  }

  function chooseType(classification: Classification, customTypeId: number | null = null) {
    if (splitting && classification !== 'expense') {
      Alert.alert('This expense is shared', 'Remove the split before changing its type.');
      return;
    }
    if (classification !== 'expense') setSplitBill(false);
    setAddingType(false);
    setDetails({ ...details, classification, customTypeId, remember: false });
    if (classification !== 'transfer') setDirection(classification === 'income' ? 'credit' : 'debit');
  }

  function customTypeEditor(selectOnSave: boolean) {
    return (
      <View style={styles.panel}>
        {field('Type name', typeName, setTypeName, { placeholder: 'e.g. Split with friends' })}
        <Text style={styles.rowTitle}>Count as</Text>
        <View style={styles.wrap}>
          {Object.entries(classifications).map(([value, label]) =>
            chip(label, typeBase === value, () => setTypeBase(value as Classification), value, typeIcons[value as Classification]))}
        </View>
        <View style={styles.wrap}>
          {button('Cancel', () => leaveDraft(!!typeName.trim() || typeBase !== 'owed', () => setAddingType(false)))}
          {button('Save type', () => { void run(async () => {
            const id = await ledger.saveType(typeName, typeBase);
            if (selectOnSave) chooseType(typeBase, id);
            setAddingType(false);
            Keyboard.dismiss();
            await refresh();
          }); }, true, busy || !typeName.trim(), 'check')}
        </View>
      </View>
    );
  }

  function selectField(label: string, value: string, icon: IconName, onPress: () => void) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label + ', ' + value}
      onPress={onPress} style={[styles.input, styles.split]}>
      <View style={[styles.iconLabel, styles.grow]}><Icon name={icon} color={colors.muted} size={20} />
        <View style={styles.grow}><Text style={styles.small}>{label}</Text><Text style={styles.rowTitle}>{value}</Text></View>
      </View><Icon name="chevron-down" size={20} color={colors.muted} />
    </Pressable>;
  }

  function dateField() {
    const value = new Date(date + 'T12:00:00');
    const label = value.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return selectField('Date', date === dateKey(Date.now()) ? 'Today · ' + label : label, 'calendar-outline', () => {
      Keyboard.dismiss();
      DateTimePickerAndroid.open({ value, mode: 'date', onValueChange: (_event, selected) => {
        setDate([selected.getFullYear(), String(selected.getMonth() + 1).padStart(2, '0'),
          String(selected.getDate()).padStart(2, '0')].join('-'));
      } });
    });
  }

  function openPicker(target: 'category' | 'type') {
    Keyboard.dismiss();
    setPicker(target);
  }

  function typePicker() {
    const title = customTypes.find(type => type.id === details.customTypeId)?.name ?? classifications[details.classification];
    return <>
        {selectField('Transaction type', title, typeIcons[details.classification], () => openPicker('type'))}
        {details.classification === 'transfer' && <Text style={styles.small}>Use Transfer when you move money between your own accounts. It stays out of spending and income.</Text>}
      </>;
  }

  function detailFields(canRemember: boolean) {
    return (
      <>
        {sheet !== 'manual' && selectField('Category', findCategory(details.categoryId)?.name ?? 'Uncategorized',
          categoryIcon(findCategory(details.categoryId)?.icon), () => openPicker('category'))}
        {button(extraFields ? 'Hide optional details' : 'Notes and more', () => setExtraFields(!extraFields), false, false, extraFields ? 'chevron-up' : 'chevron-down')}
        {(sheet !== 'manual' || extraFields) && canRemember && details.categoryId !== null && (
          <View style={[styles.split, styles.panel]}>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>Remember payee category</Text>
              <Text style={styles.small}>Apply this category to future matching payments.</Text>
            </View>
            <Switch accessibilityLabel="Remember payee category" value={details.remember}
              onValueChange={remember => setDetails({ ...details, remember })}
              trackColor={{ false: colors.line, true: colors.accent }} />
          </View>
        )}
        {extraFields && <>
        {field('Purpose', details.purpose, purpose => setDetails({ ...details, purpose }), { placeholder: 'e.g. Dinner with friends' })}
        {field('Tags', details.tags, tags => setDetails({ ...details, tags }), { placeholder: 'e.g. travel, shared' })}
        {field('Notes', details.notes, notes => setDetails({ ...details, notes }), { multiline: true })}
        </>}
      </>
    );
  }

  const iconChoices = categoryIcons.filter(([label, icon]) => (label + ' ' + icon).toLowerCase().includes(iconQuery.trim().toLowerCase()));

  const billPaise = Math.round(Number(amount.replaceAll(',', '')) * 100);
  const shares = participants.map((p, index) => ({
    friendId: p.friendId ?? selectedId(people, p.name), name: p.name.trim(),
    amount: equalSplit ? String(equalShare(billPaise, participants.length + 1, index + 1) / 100) : p.amount,
  }));
  const myShare = billPaise - shares.reduce((sum, share) => sum + Math.round(Number(share.amount) * 100), 0);

  const tooMuch = splitting && myShare <= 0;
  const splitError = tooMuch ? (myShare < 0
    ? `Reduce the friends’ shares by at least ${formatMoney(1 - myShare)} to leave a share for yourself.`
    : 'Leave at least ₹0.01 for yourself.') : '';
  const duplicateFriends = new Set(shares.map(s => s.friendId ?? 'name:' + keyOf(s.name))).size !== shares.length;
  const invalidShares = shares.some(s => !s.name || !/^\d+(?:\.\d{1,2})?$/.test(s.amount) || Number(s.amount) <= 0);

  const validSplit = !invalidShares && !duplicateFriends && !tooMuch;

  function validatedShares() {
    if (!validSplit) {
      Alert.alert('Check the split', splitError || (duplicateFriends ? 'Choose each friend once.' : 'Give each friend a name and a positive share.'));
      return null;
    }
    return shares;
  }

  function applySplit() {
    if (!validatedShares()) return;
    if (splitStart.current?.origin === 'summary' && currentEntry) {
      void run(() => saveEdit(currentEntry));
    } else {
      Keyboard.dismiss();
      setSheet(splitStart.current?.origin ?? 'details');
    }
  }

  function splitButton(origin: 'manual' | 'details') {
    const open = () => {
      if (!validateAmountAndDate()) return;
      splitStart.current = { origin, participants, equal: equalSplit };
      setReviewSplit(false);
      if (!splitting) setEqualSplit(true);
      Keyboard.dismiss();
      setSheet('split');
    };
    const primary = origin === 'manual' && splitBill && !splitting;
    return <>
      {button(splitting ? 'Edit split' : 'Split with friends', open, primary, busy || (primary && !amount.trim()), 'account-multiple-outline')}
      {splitting && (validSplit && Number.isSafeInteger(myShare) && myShare > 0 ?
        <Text style={styles.small}>Your expense {formatMoney(myShare)} · To receive {formatMoney(billPaise - myShare)}</Text> :
        <Text style={styles.error}>Check the total and each person’s share before saving.</Text>)}
    </>;
  }

  function leaveEdit(entry: Entry, leave: () => void) {
    const changed = amount !== String(entry.amountPaise / 100) || date !== dateKey(entry.time) ||
      assignedFriend !== (entry.personName ?? entry.merchant ?? '') ||
      merchant !== (entry.merchant ?? '') || direction !== entry.direction ||
      details.classification !== entry.classification || details.customTypeId !== entry.customTypeId ||
      details.categoryId !== entry.categoryId || details.remember || details.purpose !== entry.purpose ||
      details.tags !== entry.tags || details.notes !== entry.notes || (addingType && !!typeName) ||
      shares.length !== entry.shares.length || shares.some((share, i) =>
        share.name !== entry.shares[i].name || Math.round(Number(share.amount) * 100) !== entry.shares[i].paise);
    leaveDraft(changed, leave);
  }

  function goBack() {
    if (sheet === 'newGroup' || sheet === 'members' || sheet === 'groupExpense' || sheet === 'groupSettlement') {
      leaveDraft(groupDirty.current, () => { groupDirty.current = false; closeSheet(); });
      return;
    }
    if (sheet === 'restore') void ledger.discardBackup();
    if (picker) { setPicker(null); return; }
    if (sheet === 'categories' && categoryDraft) {
      const saved = findCategory(categoryDraft.id);
      const changed = categoryDraft.name !== (saved?.name ?? '') || categoryDraft.icon !== (saved?.icon ?? 'shape-outline') ||
        categoryDraft.color !== (saved?.color ?? swatches[0]);
      leaveDraft(changed, () => { Keyboard.dismiss(); setCategoryDraft(null); });
      return;
    }
    if ((sheet === 'types' || sheet === 'manual' || sheet === 'details') && addingType) {
      leaveDraft(!!typeName.trim() || typeBase !== 'owed', () => { Keyboard.dismiss(); setAddingType(false); });
      return;
    }
    if (sheet === 'friend' && manualFriend && !friendName && !friendNickname) { setManualFriend(false); return; }
    if (sheet === 'friend') { leaveDraft(!!friendName.trim() || !!friendNickname.trim(), closeSheet); return; }
    if (sheet === 'direct') { leaveDraft(!!amount, closeSheet); return; }
    if (sheet === 'manual' || sheet === 'paste') {
      confirmDiscard(() => {
        if (sheet === 'manual' && initialDraft.current.name && person) { Keyboard.dismiss(); setSheet('person'); }
        else closeSheet();
      });
      return;
    }
    if (sheet === 'repayment') {
      const initial = repaymentStart.current;
      const leave = () => {
        Keyboard.dismiss();
        if (repaymentEntry) setSheet('summary');
        else if (person) setSheet('person');
        else closeSheet();
      };
      leaveDraft(amount !== initial.amount || date !== initial.date || repaymentId !== initial.friendId ||
        repaymentNotes !== initial.notes, leave);
      return;
    }
    if (sheet === 'split' && splitStart.current) {
      if (reviewSplit) { Keyboard.dismiss(); setReviewSplit(false); return; }
      const initial = splitStart.current;
      const changed = participants.length !== initial.participants.length || participants.some((row, i) =>
        row.name !== initial.participants[i].name || (!equalSplit && row.amount !== initial.participants[i].amount)) ||
        (splitting && equalSplit !== initial.equal);
      leaveDraft(changed, () => {
        setParticipants(initial.participants);
        setEqualSplit(initial.equal);
        Keyboard.dismiss();
        setSheet(initial.origin);
      });
    } else if (sheet === 'details' && selectedEntry) {
      leaveEdit(selectedEntry, () => { Keyboard.dismiss(); setSheet('summary'); });
    } else if (sheet === 'summary' && summaryFromPerson.current && person) {
      setSheet('person');
    } else closeSheet();
  }

  function splitEditor() {
    return <>
      <View style={styles.split}>
        <Text style={styles.small}>{reviewSplit ? '2 of 2' : '1 of 2'} · {merchant || 'Payment'}</Text>
        <Text style={styles.amount}>{formatMoney(billPaise)}</Text>
      </View>
      {reviewSplit ? <ReviewShares equal={equalSplit} shares={shares} total={billPaise} mine={myShare}
        valid={validSplit} onFocus={revealFocusedField} setEqual={value => {
          if (!value && equalSplit && participants.every(row => !row.amount)) setParticipants(shares);
          setEqualSplit(value);
        }} changeAmount={(index, value) => setParticipants(list =>
          list.map((row, i) => i === index ? { ...row, amount: value } : row))} /> :
        <ChoosePeople people={people} participants={participants} onChange={setParticipants} onFocus={revealFocusedField} />}
    </>;
  }

  function sheetBody(): ReactNode {
    const form = { save: saveGroup, busy, onFocus: revealFocusedField, dirty: () => { groupDirty.current = true; } };
    if (sheet === 'newGroup' || sheet === 'members') return <GroupMembers {...form} people={people}
      group={sheet === 'members' ? group : undefined} />;
    if ((sheet === 'groupExpense' || sheet === 'groupSettlement') && group) return <GroupPayment {...form}
      group={group} entries={entries} debt={sheet === 'groupSettlement' ? groupDebt : undefined} />;
    if (sheet === 'backup' || sheet === 'restore') return <Backup restore={sheet === 'restore'} busy={busy}
      run={run} onFocus={revealFocusedField} finish={async restored => {
        if (restored) {
          Toast.hide();
          setActivityFilters(defaults);
          setGroupId('');
          setGroupsOpen(false);
          setScan(undefined);
          setCsv(undefined);
          setData(emptySnapshot);
          setLoadedMonth(undefined);
          reloadPreferences();
          await refresh();
        }
        closeSheet();
        showNotice(restored ? 'Backup restored.' : 'Encrypted backup saved.');
      }} />;
    if (sheet === 'split') return splitEditor();
    if (sheet === 'summary' && currentEntry) return (
      <TransactionSummary entry={currentEntry} data={data} busy={busy} edit={() => revealForEdit(() => edit(currentEntry))}
        split={() => revealForEdit(() => edit(currentEntry, 'split'))}>
        <PaymentSuggestions key={currentEntry.id} entry={currentEntry} people={people} busy={busy}
          review={(action, friend) => revealForEdit(() => reviewPayment(currentEntry, action, friend))}
          remember={change => { void run(async () => {
            await ledger.manageFriend(change);
            await refresh();
          }); }} />
      </TransactionSummary>
    );
    if (sheet === 'direct') {
      if (!direct.owner) return <Text style={styles.body}>Sign in again to access Cosmos loans.</Text>;
      return <DirectLoanForm key={direct.owner} direct={direct} amount={amount} setAmount={setAmount}
        direction={initialDraft.current.type === 'lent' ? 'lent' : 'owed'}
        local={() => setSheet('manual')} saved={() => {
          closeSheet(); setTab('Friends'); setGroupsOpen(false); showNotice('Loan saved. Check sync status in Friends.');
        }} />;
    }
    if (sheet === 'friend') {
      if (!manualFriend) return <>
        {!!pilotId && <PilotSearch key={pilotId} ownerId={pilotId} people={people}
          open={id => { setPersonId(id); setSheet('person'); }}
          saved={() => { closeSheet(); void direct.refresh(); showNotice('Saved to Cosmos friends.'); }} />}
        {!!pilotId && <Text style={styles.rowTitle}>On this phone only</Text>}
        <ContactButton primary={!pilotId} />
        {button('Create manually', () => setManualFriend(true), false, busy, 'account-plus-outline')}
        <Text style={styles.small}>Choose a saved phone number or enter a name for someone outside your contacts.</Text>
      </>;
      const matches = people.filter(item => hasFullName(item, friendName));
      const similar = people.filter(item => {
        const compact = (value: string) => keyOf(value).replace(/[\s._-]+/g, '');
        return compact(friendName).length > 1 && !matches.includes(item) &&
          [item.fullName, item.nickname, ...item.aliases.map(alias => alias.fullName)].some(value => compact(value) === compact(friendName));
      });
      const separate = matches.length > 0;
      return <>
        {field('Friend’s name', friendName, setFriendName)}
        {field('Nickname (optional)', friendNickname, setFriendNickname)}
        {!!(matches.length || similar.length) && <View style={styles.panel}>
          <Text style={styles.rowTitle}>Possible duplicates</Text>
          <Text style={styles.small}>Open an existing profile or save a separate friend with a different balance.</Text>
          {[...matches, ...similar].map(item => chip(item.name + (item.archived ? ' · Archived' : ''), false, () => {
            setPersonId(item.id);
            setSheet('person');
          }, item.id))}
        </View>}
        {button(separate ? 'Create separate friend' : 'Save friend', () => { void run(async () => {
          const saved = await ledger.addFriend(friendName, friendNickname, separate);
          closeSheet();
          showNotice(saved + ' saved.');
          await refresh();
        }); }, true, busy || !friendName.trim(), 'account-plus-outline')}
      </>;
    }
    if ((sheet === 'manual' || sheet === 'details') && addingType) return customTypeEditor(true);
    if (sheet === 'manual' && (initialDraft.current.type === 'lent' || initialDraft.current.type === 'owed')) {
      const lending = details.classification === 'lent';
      return <>
        <Text style={styles.body}>{lending ? 'You’ll get this money back.' : 'You’ll pay this money back.'} Your spending stays the same.</Text>
        <Text style={styles.rowTitle}>Amount (₹)</Text>
        <TextInput accessibilityLabel="Amount in rupees" autoFocus={!screenReader} keyboardType="decimal-pad" style={[styles.input, styles.balanceAmount]}
          placeholder="0" placeholderTextColor={colors.muted} value={amount} onChangeText={setAmount} onFocus={revealFocusedField} />
        {field(lending ? 'Given to' : 'Taken from', merchant, value => { setChosenFriendId(undefined); setMerchant(value); setDetails({ ...details, remember: false }); },
          { placeholder: 'Choose or enter a name' })}
        {friendPicker()}
        {dateField()}
        {extraFields && selectField('Category', findCategory(details.categoryId)?.name ?? 'Uncategorized',
          categoryIcon(findCategory(details.categoryId)?.icon), () => openPicker('category'))}
        {detailFields(lending && !!merchant.trim())}
      </>;
    }
    if (sheet === 'manual') return (
      <>
        <QuickEntry month={month} entries={entries} categories={data.categories} friendPicker={friendPicker()}
          details={details} merchant={merchant} amount={amount} onAmount={setAmount} onFocus={revealFocusedField}
          customLabel={customTypes.find(type => type.id === details.customTypeId)?.name}
          onMerchant={value => { setChosenFriendId(undefined); setMerchant(value); setDetails({ ...details, remember: false }); }}
          onCategory={categoryId => setDetails({ ...details, categoryId, remember: false })}
          onPicker={openPicker} onType={chooseType} typeOptions={<>
            {details.classification === 'owed' && <Text style={styles.small}>This amount stays out of spending.</Text>}
            {details.classification === 'transfer' && <>
              <Text style={styles.small}>Move money between your accounts without affecting income or spending.</Text>
              <View style={styles.wrap}>
                {chip('Paid', direction === 'debit', () => setDirection('debit'), 'paid', 'arrow-top-right')}
                {chip('Received', direction === 'credit', () => setDirection('credit'), 'received', 'arrow-bottom-left')}
              </View>
            </>}
          </>} />
        {splitBill && !splitting && <Text style={styles.small}>Enter the full bill, then choose who shared it.</Text>}
        {details.classification === 'expense' && (!splitBill || splitting) && splitButton('manual')}
        {dateField()}
        {detailFields(Boolean(merchant.trim()) && details.classification !== 'owed')}
      </>
    );
    if (sheet === 'paste') return (
      <>
        {field('Payment message', paste, value => {
          setPaste(value); setCanLearn(false); setLearn(false); setParseInfo('');
        }, { multiline: true, placeholder: 'Paste the UPI alert here' })}
        {button('Read message', () => { void run(previewPaste); }, false, busy || !paste.trim(), 'text-search')}
        {!!parseInfo && <Text style={styles.small}>{parseInfo}</Text>}
        <View style={styles.wrap}>
          {chip('Paid', direction === 'debit', () => setDirection('debit'))}
          {chip('Received', direction === 'credit', () => setDirection('credit'))}
        </View>
        {field('Amount (₹)', amount, setAmount, { numeric: true })}
        <Text style={styles.rowTitle}>Payment status</Text>
        <View style={styles.wrap}>
          {(['posted', 'pending', 'failed'] as const).map(status =>
            chip(status === 'posted' ? 'Completed' : status === 'pending' ? 'Pending' : 'Failed',
              paymentStatus === status, () => setPaymentStatus(status)))}
        </View>
        {field('Payee or sender', merchant, setMerchant)}
        {dateField()}
        {canLearn && chip('Remember this format', learn, () => setLearn(!learn))}
        {button('Save transaction', () => { void run(savePaste); }, true, busy || !paste.trim(), 'check')}
      </>
    );
    if (sheet === 'details' && currentEntry) return (
      <>
        {field('Name or payee', merchant, value => { setMerchant(value); setDetails({ ...details, remember: false }); })}
        {(details.classification === 'lent' || details.classification === 'owed') &&
          <>{field('Friend', assignedFriend, value => { setChosenFriendId(undefined); setAssignedFriend(value); }, { placeholder: 'Search or add a friend' })}
            {friendPicker(true)}</>}
        {field('Amount (₹)', amount, setAmount, { numeric: true })}
        {dateField()}
        {!!(currentEntry.bank || currentEntry.account || currentEntry.reference) &&
          <Text style={styles.small}>{[currentEntry.bank, currentEntry.account && `••${currentEntry.account}`, currentEntry.reference].filter(Boolean).join(' · ')}</Text>}
        {currentEntry.review && <Text style={styles.small}>This reversal needs a matching payment reference before it changes your totals.</Text>}
        {details.classification === 'expense' && direction === 'debit' && (countsAsSpending(currentEntry) || splitting) && splitButton('details')}
        {typePicker()}
        {currentEntry.kind === 'payment' && details.classification === 'transfer' && <View style={styles.wrap}>
          {chip('Paid', direction === 'debit', () => setDirection('debit'), 'paid', 'arrow-top-right')}
          {chip('Received', direction === 'credit', () => setDirection('credit'), 'received', 'arrow-bottom-left')}
        </View>}
        {detailFields(Boolean(merchant.trim()) && currentEntry.kind === 'payment')}
        {!splitting && !currentEntry.splitPaise && people.some(item => (currentEntry.direction === 'credit' ? item.receivable : item.payable) >= currentEntry.amountPaise) && currentEntry.kind === 'payment' && currentEntry.status === 'posted' &&
          !currentEntry.reversed && !currentEntry.review &&
          button(currentEntry.direction === 'credit' ? 'Mark as repayment received' : 'Mark as repayment made', () => leaveEdit(currentEntry, () => openRepayment(currentEntry)), false, busy, 'cash-check')}
        {button('Delete transaction', () => removeEntry(currentEntry), false, busy, 'trash-can-outline')}
      </>
    );
    if (sheet === 'person') return person && (
      <PersonDetails key={person.id} person={person} people={people} groups={groups}
        openGroup={id => { closeSheet(); openGroup(id); }}
        manage={change => { void run(async () => {
          await ledger.manageFriend(change);
          await refresh();
          if (change.action === 'reminder') return;
          closeSheet();
          showNotice({ profile: 'Profile saved.', archive: 'Friend archived.', restore: 'Friend restored.',
            remember: 'Payment match saved.', forget: 'Payment match removed.', move: 'Transactions moved.',
            link: 'Account linked.', unlink: 'Account unlinked.', merge: 'Friends merged. Unlink in Linked accounts to undo.',
          }[change.action]);
        }); }} record={openManual} open={openSummary}
        repay={flow => revealForEdit(() => openRepayment(undefined, person, flow))} />
    );
    if (sheet === 'repayment') {
      const matching = people.filter(item => {
        const net = balanceBeforeRepayment(item, repaymentEntry);
        const balance = direction === 'credit' ? net : -net;
        return item === selectedPerson || (linkedPayment ? balance >= repaymentEntry.amountPaise : balance > 0);
      });
      return (
        <>
          <View style={styles.panel}>
            <Text style={styles.rowTitle}>{direction === 'credit' ? 'Repayment received from' : 'Paid back to'}</Text>
            {!repaymentEntry && selectedPerson ? <Text style={styles.heading}>{selectedPerson.name}</Text> :
              <>
                {!!selectedPerson && <Text style={styles.rowTitle}>{selectedPerson.name}</Text>}
                <FriendChoices people={matching} selected={selectedPerson?.id} select={p => setRepaymentId(p.id)} />
              </>}
            {!matching.length && <Text style={styles.body}>No eligible balance for this payment.</Text>}
            {selectedPerson && <View style={styles.split}>
              <Text style={styles.small}>{before === 0 ? 'Settled before payment' : before > 0 ? 'To receive before payment' : 'To pay before payment'}</Text>
              <Text style={styles.balanceAmount}>{formatMoney(Math.abs(before))}</Text>
            </View>}
          </View>
          {linkedPayment ? <Text style={styles.heroAmount}>{formatMoney(repaymentEntry.amountPaise)}</Text> : <>
            <View style={styles.split}>
              <Text style={styles.rowTitle}>Amount (₹)</Text>
              {available > 0 && <Pressable accessibilityRole="button" style={styles.iconButton}
                onPress={() => { setAmount(String(available / 100)); Keyboard.dismiss(); }}>
                <Text style={[styles.buttonText, styles.accent]}>Use full balance</Text>
              </Pressable>}
            </View>
            <TextInput accessibilityLabel="Repayment amount in rupees" placeholder="0" placeholderTextColor={colors.muted}
              style={[styles.input, styles.balanceAmount]} keyboardType="decimal-pad" value={amount}
              onChangeText={setAmount} onFocus={revealFocusedField} selectTextOnFocus />
            {dateField()}
          </>}
          {field('Notes (optional)', repaymentNotes, setRepaymentNotes, { multiline: true })}
          {repaymentEntry?.kind === 'repayment' && <>
            {button('Remove repayment link', () => { void run(async () => {
              const token = await ledger.unmarkRepayment(repaymentEntry.id);
              closeSheet();
              showNotice('Repayment link removed.', token);
              await refresh();
            }); }, false, busy, 'link-variant-off')}
            {button('Delete transaction', () => removeEntry(repaymentEntry), false, busy, 'trash-can-outline')}
          </>}
        </>
      );
    }
    if (sheet === 'types') return (
      <>
        {!addingType && customTypes.map(type => (
          <View key={type.id} style={[styles.split, styles.panel]}>
            <View style={styles.iconLabel}>
              <Icon name={typeIcons[type.classification]} size={22} color={colors.accent} />
              <Text style={styles.rowTitle}>{type.name}</Text>
            </View>
            <Text style={styles.small}>{classifications[type.classification]}</Text>
          </View>
        ))}
        {addingType ? customTypeEditor(false) : button('Add custom type', openTypeEditor, true, false, 'plus')}
      </>
    );
    if (sheet === 'categories' && categoryDraft) return (
      <>
        {field('Category name', categoryDraft.name, name => setCategoryDraft({ ...categoryDraft, name }))}
        <View style={styles.wrap}>
          {swatches.map((color, index) => (
            <Pressable key={color} accessibilityRole="button" accessibilityLabel={swatchNames[index]}
              accessibilityState={{ selected: categoryDraft.color === color }} onPress={() => setCategoryDraft({ ...categoryDraft, color })}
              style={[styles.swatch, { backgroundColor: color, borderColor: categoryDraft.color === color ? colors.text : color }]}>
              {categoryDraft.color === color && <Icon name="check" size={22} color="#FFFFFF" />}
            </Pressable>
          ))}
        </View>
        {field('Find a category icon', iconQuery, setIconQuery, { placeholder: 'e.g. Dining, taxi, sports' })}
        <Text accessibilityLiveRegion="polite" style={styles.small}>Selected · {categoryIcons.find(([, icon]) => icon === categoryDraft.icon)?.[0] ?? 'General'}</Text>
        {!iconChoices.length && <Text style={styles.small}>No matching icons. Try another word.</Text>}
        <View style={styles.wrap}>
          {iconChoices.map(([label, icon]) => (
            <Pressable key={icon} accessibilityRole="button" accessibilityLabel={label + ' icon'}
              accessibilityState={{ selected: categoryDraft.icon === icon }}
              onPress={() => setCategoryDraft({ ...categoryDraft, icon })}
              style={[styles.iconOption, categoryDraft.icon === icon && styles.chipSelected]}>
              <Icon name={icon} size={24} color={colors.accent} />
            </Pressable>
          ))}
        </View>
        {button('Save category', () => { void run(async () => {
          await ledger.saveCategory(categoryDraft.id, categoryDraft.name, categoryDraft.color, categoryDraft.icon);
          setCategoryDraft(null);
          await refresh();
        }); }, true, busy || !categoryDraft.name.trim(), 'check')}
        {categoryDraft.id !== 0 && button('Delete category', () => {
          Alert.alert('Delete category?', 'Its transactions will become uncategorized and its saved payee rules will be removed.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => { void run(async () => {
              await ledger.deleteCategory(categoryDraft.id);
              setCategoryDraft(null);
              await refresh();
            }); } },
          ]);
        })}
      </>
    );
    if (sheet === 'categories') return (
      <>
        {data.categories.map(category => (
          <View key={category.id} style={styles.split}>
            <View style={styles.wrap}>
              <View style={[styles.categoryBadge, { backgroundColor: category.color + '28' }]}>
                <Icon name={categoryIcon(category.icon)} size={22} color={colors.accent} />
              </View>
              <Text style={styles.rowTitle}>{category.name}</Text>
            </View>
            {button('Edit', () => { setIconQuery(''); setCategoryDraft(category); }, false, false, 'pencil-outline', 'Edit ' + category.name)}
          </View>
        ))}
        {button('Add category', () => { setIconQuery(''); setCategoryDraft({ id: 0, name: '', color: swatches[0], icon: 'shape-outline' }); }, false, false, 'plus')}
      </>
    );
    if (sheet === 'csv' && csv) return (
      <>
        <View style={styles.hero}>
          <Text style={styles.heroAmount}>{csv.added}</Text>
          <Text style={styles.heroLabel}>New entries ready to import</Text>
        </View>
        <View style={styles.panel}>
          {(csv.groups > 0 || csv.events > 0) && <Text style={styles.body}>{csv.groups} new or updated groups · {csv.events} group expenses and settlements</Text>}
          <Text style={styles.body}>{csv.profiles} new friend or account records · {csv.matches} new UPI matches</Text>
          {csv.ambiguous > 0 && <Text style={styles.error}>{csv.ambiguous} rows will be skipped because a friend is missing or ambiguous.</Text>}
          <Text style={styles.body}>{csv.duplicates} {csv.duplicates === 1 ? 'duplicate' : 'duplicates'} will be skipped.</Text>
          {csv.invalid > 0 && <Text style={styles.body}>{csv.invalid} {csv.invalid === 1 ? 'row could' : 'rows could'} not be read and will be skipped.</Text>}
          {csv.inferred > 0 && <Text style={styles.body}>Some custom types in this older CSV will use the expense or income treatment.</Text>}
        </View>
        {button('Import CSV', () => { void run(() => applyCsv(csv)); }, true, busy || csv.added + csv.profiles + csv.matches + csv.groups + csv.events === 0, 'database-import-outline')}
      </>
    );
    return null;
  }

  function pickerBody() {
    const onlyOwed = sheet === 'details' && currentEntry?.kind === 'obligation';
    const options: { key: string; label: string; icon: IconName; selected: boolean; pick: () => void }[] = [];
    if (picker === 'category') {
      for (const category of [null, ...data.categories]) {
        const id = category?.id ?? null;
        options.push({ key: String(id), label: category?.name ?? 'Uncategorized', icon: categoryIcon(category?.icon),
          selected: details.categoryId === id, pick: () => setDetails({ ...details, categoryId: id, remember: false }) });
      }
    } else {
      for (const [key, label] of Object.entries(classifications)) {
        const base = key as Classification;
        if (!onlyOwed || base === 'owed') options.push({ key, label, icon: typeIcons[base],
          selected: details.customTypeId === null && details.classification === base, pick: () => chooseType(base) });
      }
      for (const type of customTypes) {
        if (!onlyOwed || type.classification === 'owed') options.push({ key: String(type.id), label: type.name,
          icon: typeIcons[type.classification], selected: type.id === details.customTypeId,
          pick: () => chooseType(type.classification, type.id) });
      }
      if (!onlyOwed) options.push({ key: 'new', label: 'Create custom type', icon: 'plus', selected: false, pick: openTypeEditor });
    }
    return <BottomSheet index={0} snapPoints={['55%', '90%']} animateOnMount={!reduceMotion && !screenReader} enableDynamicSizing={false} enablePanDownToClose
      onClose={() => setPicker(null)} backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.muted }}
      backdropComponent={props => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />}>
      <BottomSheetScrollView contentContainerStyle={styles.sheetContent}>
        <View style={styles.split}><Text accessibilityRole="header" style={styles.heading}>{picker === 'category' ? 'Category' : 'Transaction type'}</Text>
          {button('', () => setPicker(null), false, false, 'close', 'Close choices')}</View>
        {options.map(option => <Pressable key={option.key} accessibilityRole="button" accessibilityState={{ selected: option.selected }}
          style={[styles.optionRow, { minHeight: 56 }, option.selected && { backgroundColor: colors.soft }]}
          onPress={() => { setPicker(null); option.pick(); }}>
          <Icon name={option.icon} size={21} color={colors.accent} /><Text style={[styles.rowTitle, styles.grow]}>{option.label}</Text>
          {option.selected && <Icon name="check" size={22} color={colors.accent} />}
        </Pressable>)}
      </BottomSheetScrollView>
    </BottomSheet>;
  }

  const showBack = (sheet === 'friend' && manualFriend) || (sheet === 'categories' && !!categoryDraft) || ((sheet === 'types' || sheet === 'manual') && addingType) || sheet === 'split' || sheet === 'details' || sheet === 'repayment' ||
    (sheet === 'summary' && summaryFromPerson.current) || (sheet === 'manual' && !!initialDraft.current.name);
  const titles: Record<NonNullable<Sheet>, string> = {
    direct: classifications[initialDraft.current.type],
    summary: 'Transaction details',
    split: reviewSplit ? 'Review shares' : 'Choose people',
    friend: 'Add friend',
    manual: splitBill ? 'Split bill' : initialDraft.current.type === 'expense' ? 'Add transaction' : classifications[initialDraft.current.type],
    paste: 'Paste payment message',
    details: 'Edit transaction',
    person: person?.name ?? 'Friend',
    repayment: linkedPayment ? 'Link repayment' : repaymentEntry ? 'Edit repayment' : 'Record repayment',
    categories: categoryDraft ? (categoryDraft.id ? 'Edit category' : 'Add category') : 'Categories',
    types: 'Custom transaction types',
    newGroup: 'New group', members: 'Add members', groupExpense: 'Group expense', groupSettlement: 'Settle up',
    backup: 'Create backup',
    restore: 'Restore backup',
    csv: 'CSV import preview',
    scan: 'Review SMS payments', deleted: 'Recently deleted', monthly: 'Monthly reminders',
  };
  const contacts = useContacts({ people, busy, run, refresh, allowed: coverage.contacts,
    open: id => { setPersonId(id); setSheet('person'); } });
  const editingType = addingType && (sheet === 'manual' || sheet === 'details' || sheet === 'types');
  const sheetTitle = editingType ? 'Add transaction type' : sheet ? titles[sheet] : '';

  return (
    <ThemeContext.Provider value={theme}>
    <ContactContext.Provider value={contacts.actions}>
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle={night ? 'light-content' : 'dark-content'} />
        <TopBar tab={tab} onSettings={() => { previousTab.current = tab; setTab('Settings'); }}
          onBack={() => setTab(previousTab.current)} />
        <Transition key={tab} fill>
        {inGroup && group ? <GroupDetails key={group.id + (focusEvent ?? '')} group={group} focus={focusEvent}
          back={() => setGroupId('')} addMembers={() => setSheet('members')}
          settle={debt => revealForEdit(() => { setGroupDebt(debt); setSheet('groupSettlement'); })}
          remove={event => { if (!busy) saveGroup({ action: 'remove', groupId: group.id, eventId: event.id }); }} /> :
        tab === 'Activity' ? (
          <Activity data={data} month={month} onMonth={setMonth} filters={activityFilters} onChange={setActivityFilters}
            loading={loadedMonth !== month} error={error} retry={() => { void refresh(); }} onOpen={openSummary} />
        ) : (
        <ScrollView key={tab} ref={pageScroll} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {tab === 'Insights' && <MonthPicker month={month} onChange={setMonth} />}
          {loadedMonth !== month && tab !== 'Settings' && tab !== 'Friends' ? (error ? button('Retry', () => { void refresh(); }) : <ActivityIndicator color={colors.accent} accessibilityLabel="Loading transactions" />) : <>
          {tab === 'Home' && __DEV__ && ['offline', 'expired', 'storage'].includes(account.result.state) && (
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
              if (account.result.state === 'offline') void account.run('restore');
              else { previousTab.current = 'Home'; setTab('Settings'); }
            }}>
              <Text style={styles.buttonText}>{account.result.state === 'offline'
                ? 'Account offline · Retry connection'
                : account.result.state === 'expired' ? 'Session expired · Sign in from Settings'
                : 'Check your account in Settings'}</Text>
            </Pressable>
          )}
          {tab === 'Home' && (
            <Home key={month} month={month} entries={entries} people={people} receive={lentBalance + groupTotals.receive} pay={owedBalance + groupTotals.pay}
              reviews={reviewCount} onMonth={setMonth} onPeople={() => { setGroupId(''); setGroupsOpen(!lentBalance && !owedBalance && !!groups.length); setTab('Friends'); }} onInsights={() => setTab('Insights')}
              dueReminder={dueCount > 0 && month === today.slice(0, 7) && button(dueCount === 1 ? '1 monthly expense due' : dueCount + ' monthly expenses due',
                () => setSheet('monthly'), false, busy, 'repeat')}
              onActivity={type => { setActivityFilters({ ...defaults, type }); setTab('Activity'); }}>
              {entries.length ? <View style={styles.recentList}>{rows(entries.slice(0, 5))}</View> :
                emptyState('receipt-text-outline', 'No transactions this month', 'Tap + and choose Expense to record a payment.')}
            </Home>
          )}
          {tab === 'Friends' && <>
            <View style={styles.split}>
              {['Friends', 'Groups'].map((label, i) => <Pressable key={label} accessibilityRole="tab"
                accessibilityState={{ selected: groupsOpen === !!i }} onPress={() => { setGroupsOpen(!!i); setGroupId(''); }}
                style={({ pressed }) => [styles.button, styles.grow, groupsOpen === !!i && styles.chipSelected, pressed && styles.pressed]}>
                <Text style={[styles.buttonText, groupsOpen === !!i && styles.accent]}>{label}</Text>
              </Pressable>)}
            </View>
            {!groupsOpen && !!direct.owner && <DirectBalances key={direct.owner} direct={direct} />}
            {!groupsOpen && !!pilotId && sheet !== 'friend' && <PilotFriends key={pilotId} ownerId={pilotId} direct={direct} />}
            {groupsOpen ? <Groups groups={groups} create={() => setSheet('newGroup')} open={openGroup} /> :
              <People signedIn={!!pilotId} people={people} groups={groups} receive={lentBalance} pay={owedBalance} record={openManual}
                groupTotals={groupTotals} showGroups={() => setGroupsOpen(true)}
                open={id => { setPersonId(id); setSheet('person'); }}
                add={() => { setManualFriend(false); setFriendName(''); setFriendNickname(''); setSheet('friend'); }} />}
          </>}
          {tab === 'Insights' && <Insights key={month} month={month} entries={entries} categories={data.categories}
            people={people} groupTotals={groupTotals} styles={styles} colors={colors} renderPayments={rows}
            openPerson={id => { setPersonId(id); setSheet('person'); }} />}
          </>}
          {tab === 'Settings' && (
            <Settings account={account} onAccountSubmit={() => pageScroll.current?.scrollTo({ y: 0, animated: false })}
              data={data} coverage={coverage} busy={busy} month={month} onMonth={setMonth}
              onMonthly={() => setSheet('monthly')} onDeleted={() => setSheet('deleted')}
              onSmsPermissions={() => { void run(() => Linking.openSettings()); }}
              onCapture={enabled => { void run(async () => {
                if (enabled && !coverage.receive && !await requestSms('receive')) return;
                await ledger.setSmsCapture(enabled);
                await refresh();
              }); }}
              onScan={() => { void run(previewMonth); }}
              onPattern={(anchor, enabled) => { void run(async () => {
                await ledger.setPattern(anchor, enabled);
                await refresh();
              }); }}
              onCategories={() => { setCategoryDraft(null); setSheet('categories'); }}
              onTypes={() => { setAddingType(false); setSheet('types'); }}
              onRule={(rule, categoryId) => { void run(async () => {
                await ledger.updateRule(rule.key, rule.direction, categoryId);
                await refresh();
                showNotice(categoryId === null ? 'Payee rule removed.' : 'Payee rule updated.');
              }); }}
              onBackup={restore => setSheet(restore ? 'restore' : 'backup')}
              onExport={() => { void run(async () => {
                const count = await ledger.exportCsv();
                if (count !== null) showNotice('CSV saved with ' + count + (count === 1 ? ' entry.' : ' entries.'));
              }); }}
              onImport={() => { void run(previewCsv); }} />
          )}
        </ScrollView>
        )}
        </Transition>
        <Navigation tab={tab} onSelect={next => { setGroupId(''); setTab(next); }}
          onAdd={() => inGroup ? revealForEdit(() => setSheet('groupExpense')) : setAdding(true)} onHeight={setNavHeight} />
        {adding && <AddMenu people={people} groups={groups} openGroup={id => { setAdding(false); openGroup(id); }} close={() => setAdding(false)}
          choose={action => {
            setAdding(false);
            if (action === 'paste') openPaste();
            else if (action === 'split') openManual('expense', '', true);
            else if (direct.owner && (action === 'lent' || action === 'owed')) revealForEdit(() => {
              openManual(action);
              setSheet('direct');
            });
            else openManual(action);
          }}
          repay={friend => revealForEdit(() => {
            setAdding(false);
            setPersonId(friend.id);
            openRepayment(undefined, friend, friend.receivable ? 'credit' : 'debit');
          })} />}
        <Toast animationConfig={{ type: 'timing', duration: reduceMotion ? 0 : 180 }} config={{ ledger: ({ text1, props }) => <View style={[styles.notice, styles.split]}>
          <Text accessibilityLiveRegion={screenReader ? 'none' : 'polite'} style={[styles.rowTitle, styles.grow]}>{hidden && text1?.includes('₹') ? 'Changes saved.' : text1}</Text>
          {props.undo && button('Undo', () => { void run(async () => {
            await ledger.undo(props.undo);
            showNotice('Change undone.');
            await refresh();
          }); }, false, busy, 'undo-variant')}
          {button('', () => Toast.hide(), false, false, 'close', 'Dismiss')}
        </View> }} />
        <Modal visible={sheet !== null} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => { if (!busy) goBack(); }}>
          <GestureHandlerRootView style={styles.grow}><SafeAreaProvider>
            <SafeAreaView style={styles.root}>
              <View style={styles.grow} importantForAccessibility={picker ? 'no-hide-descendants' : 'auto'}>
              <View style={styles.sheetHeader}>
                <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.heading, styles.grow]}>{sheetTitle}</Text>
                {reminderEntry && button('', () => reminderOptions(reminderEntry), false, busy, 'dots-vertical', 'More options for monthly reminders')}
                {button('', goBack, false, busy, showBack ? 'arrow-left' : 'close', showBack ? 'Back' : 'Close')}
              </View>
              {sheet === 'scan' && scan ? <SmsReview key={scan.token} scan={scan} busy={busy} apply={selected => { void run(async () => {
                const imported = await ledger.importMonth(scan.token, selected);
                closeSheet();
                showNotice(imported === 1 ? '1 transaction added.' : `Sync complete · ${imported} transactions added.`);
                await refresh();
              }); }} /> : sheet === 'monthly' ? <MonthlyList rows={data.monthly} busy={busy} run={run} refresh={refresh} />
                : sheet === 'deleted' ? <DeletedList rows={data.recovery} busy={busy} run={run} refresh={refresh} />
                : <ScrollView key={editingType ? 'create-type' : sheet === 'categories' && categoryDraft ? 'category-editor' : sheet === 'split' && reviewSplit ? 'review-shares' : sheet} ref={formScroll} style={styles.grow}
                onScroll={event => { formOffset.current = event.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={16} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
                contentContainerStyle={styles.sheetContent}>
                <Transition key={sheetTitle}><View style={{ gap: 16 }}>{sheetBody()}</View></Transition>
              </ScrollView>}
              {sheet === 'manual' && !addingType && <View style={styles.formActions}>
                {splitBill && !splitting ? splitButton('manual') : button(details.classification === 'owed' ? 'Save money taken' : details.classification === 'lent' ? 'Save money given' :
                  details.classification === 'expense' ? 'Save expense' : details.classification === 'income' ? 'Save income' : 'Save transaction',
                  () => { void run(saveManual); }, true, busy || addingType || !merchant.trim() || !amount.trim(), 'check')}
              </View>}
              {sheet === 'details' && !addingType && currentEntry && <View style={styles.formActions}>
                {button('Save changes', () => { void run(() => saveEdit(currentEntry)); }, true, busy || addingType, 'check')}
              </View>}
              {sheet === 'repayment' && <View style={styles.formActions}>
                {!!repaymentError && <Text accessibilityLiveRegion="polite" style={styles.error}>{repaymentError}</Text>}
                {selectedPerson && !repaymentError && !!amount.trim() &&
                  <View style={styles.split} accessibilityLiveRegion="polite">
                    <Text style={styles.small}>{after === 0 ? 'Settled after saving' : after > 0 ? 'To receive after saving' : 'To pay after saving'}</Text>
                    <Text style={[styles.balanceAmount, styles.accent, { flexShrink: 1 }]}>{formatMoney(Math.abs(after))}</Text>
                  </View>}
                {button(linkedPayment ? 'Link repayment' : 'Save repayment', () => { void run(saveRepayment); },
                  true, busy || !selectedPerson || !amount.trim() || !!repaymentError, 'check')}
              </View>}
              {sheet === 'split' && <View style={styles.formActions}>
                {reviewSplit ? <>
                  {!validSplit && <Text accessibilityLiveRegion="polite" style={styles.error}>
                    {splitError || (duplicateFriends ? 'Choose each friend once.' : 'Enter a positive share for everyone with up to two decimal places.')}
                  </Text>}
                  {button('Confirm split', applySplit, true, busy || !validSplit, 'check')}
                </> : !splitting && !!splitStart.current?.participants.length ?
                  button('Remove split', () => Alert.alert('Remove this split?', 'The full payment will count as your expense.', [
                    { text: 'Cancel', style: 'cancel' }, { text: 'Remove split', onPress: applySplit },
                  ]), false, busy, 'account-minus-outline') :
                  button('Continue', () => { Keyboard.dismiss(); setReviewSplit(true); }, true, busy || !splitting, 'arrow-right')}
              </View>}
              </View>
              {picker && pickerBody()}
            </SafeAreaView>
          </SafeAreaProvider></GestureHandlerRootView>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
    {contacts.review}
    </ContactContext.Provider>
    </ThemeContext.Provider>
  );
}
