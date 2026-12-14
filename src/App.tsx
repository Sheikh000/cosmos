import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Alert, AppState, Image, Keyboard, Linking, Modal, PermissionsAndroid, Pressable, ScrollView,
  StatusBar, StyleSheet, Switch, Text, TextInput, View, useColorScheme,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  classifications, countsAsSpending, dateKey, formatMoney, ledger, monthLabel, moveMonth,
  type Category, type Classification, type Coverage, type CsvPreview, type Direction, type Entry, type EntryDetails, type Payment, type PersonBalance, type Scan, type Snapshot,
} from './ledger';
import Insights from './Insights';
import { categoryIcon, categoryIcons, Icon, type IconName } from './icons';

const light = {
  bg: '#F7F7F2', surface: '#FFFFFF', text: '#172622', muted: '#53645F',
  accent: '#006B5B', accentText: '#FFFFFF', line: '#DFE7DF', soft: '#E7F1E8', danger: '#A23535',
};
const dark: typeof light = {
  bg: '#141B19', surface: '#192724', text: '#EFF5F0', muted: '#B5C6BF',
  accent: '#8BD2AD', accentText: '#10251A', line: '#37453C', soft: '#2A3B31', danger: '#F39494',
};

const tabs = ['Home', 'Transactions', 'People', 'Insights', 'Settings'] as const;
type Tab = typeof tabs[number];
type Sheet = 'summary' | 'split' | 'friend' | 'manual' | 'paste' | 'details' | 'person' | 'repayment' | 'categories' | 'types' | 'scan' | 'csv' | null;

const tabIcons: Record<Tab, IconName> = {
  Home: 'home-variant-outline',
  Transactions: 'swap-vertical',
  People: 'account-group-outline',
  Insights: 'chart-donut-variant',
  Settings: 'cog-outline',
};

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

const emptySnapshot: Snapshot = { entries: [], categories: [], types: [], people: [], patterns: [] };
const swatches = ['#D98358', '#5279AE', '#648660', '#A27A49', '#A06684', '#548D83', '#806EB0', '#74847B'];

export default function App() {
  const night = useColorScheme() === 'dark';
  const colors = night ? dark : light;
  const styles = makeStyles(colors);
  const [tab, setTab] = useState<Tab>('Home');
  const [month, setMonth] = useState(dateKey(Date.now()).slice(0, 7));
  const [data, setData] = useState<Snapshot>(emptySnapshot);
  const [loadedMonth, setLoadedMonth] = useState<string>();
  const [coverage, setCoverage] = useState<Coverage>({ smsBuild: false, receive: false, read: false });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Classification | 'all' | 'review'>('all');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const requestSequence = useRef(0);
  const [error, setError] = useState('');
  const [navHeight, setNavHeight] = useState(70);
  const [picker, setPicker] = useState<'type' | 'category' | null>(null);
  const [friendName, setFriendName] = useState('');
  const [participants, setParticipants] = useState<{ id: number; name: string; amount: string }[]>([]);
  const [equalSplit, setEqualSplit] = useState(true);
  const splitStart = useRef<{ origin: 'manual' | 'details' | 'summary'; participants: typeof participants; equal: boolean } | null>(null);
  const nextParticipant = useRef(0);
  const splitting = participants.length > 0;
  const [personName, setPersonName] = useState('');
  const [repaymentName, setRepaymentName] = useState('');
  const [repaymentEntry, setRepaymentEntry] = useState<Entry>();
  const [repaymentNotes, setRepaymentNotes] = useState('');
  const [paste, setPaste] = useState('');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<Direction>('debit');
  const [paymentStatus, setPaymentStatus] = useState<Payment['status']>('posted');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(dateKey(Date.now()));
  const [parseInfo, setParseInfo] = useState('');
  const [canLearn, setCanLearn] = useState(false);
  const [learn, setLearn] = useState(false);
  const [details, setDetails] = useState<EntryDetails>(emptyDetails);
  const summaryFromPerson = useRef(false);
  const [editingId, setEditingId] = useState<number>();
  const [typeName, setTypeName] = useState('');
  const [typeBase, setTypeBase] = useState<Classification>('owed');
  const [extraFields, setExtraFields] = useState(false);
  const [addingType, setAddingType] = useState(false);
  const formScroll = useRef<ScrollView>(null);
  const formOffset = useRef(0);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [iconQuery, setIconQuery] = useState('');
  const [categoryDraft, setCategoryDraft] = useState<Category | null>(null);
  const [scan, setScan] = useState<Scan>();
  const [csv, setCsv] = useState<CsvPreview>();

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    try {
      const [snapshot, permissions] = await Promise.all([ledger.snapshot(month), ledger.coverage()]);
      if (requestSequence.current !== sequence) return;
      setData(snapshot);
      setLoadedMonth(month);
      setCoverage(permissions);
      setError('');
    } catch {
      if (requestSequence.current === sequence) setError('Could not load your ledger. Try reopening the app.');
    }
  }, [month]);

  useEffect(() => {
    void refresh();
    const changes = ledger.addListener('onLedgerChange', () => { void refresh(); });
    const visibility = AppState.addEventListener('change', phase => {
      if (phase === 'active') void refresh();
    });
    return () => {
      requestSequence.current++;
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
          if (hiddenHeight > 0) scroll.scrollTo({ y: formOffset.current + hiddenHeight, animated: true });
        });
      });
    }, 80);
  }, []);

  useEffect(() => {
    formOffset.current = 0;
    if (!sheet) return;
    const shown = Keyboard.addListener('keyboardDidShow', revealFocusedField);
    return () => {
      shown.remove();
      if (focusTimer.current) clearTimeout(focusTimer.current);
    };
  }, [sheet, revealFocusedField]);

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

  function showNotice(text: string, undo?: string) {
    Toast.show({ type: 'ledger', text1: text, position: 'bottom', bottomOffset: navHeight + 10,
      visibilityTime: undo ? 9000 : 3500, props: { undo } });
  }

  function openManual(classification: Classification = 'expense', name = '') {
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
    Keyboard.dismiss();
    setPicker(null);
    setSheet(null);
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
    if (!/^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?$/.test(trimmedAmount) || Number(trimmedAmount.replaceAll(',', '')) <= 0) {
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
    await ledger.saveManual({ ...values, merchant, direction, details, shares });
    setMonth(values.date.slice(0, 7));
    closeSheet();
    showNotice(splitting ? `Split saved · Your share ${formatMoney(myShare)}` : details.classification === 'owed' ? 'Amount owed recorded.' : 'Transaction added.');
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
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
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
    showNotice(`${result.added} ${result.added === 1 ? 'entry' : 'entries'} imported. ${result.duplicates} ${result.duplicates === 1 ? 'duplicate' : 'duplicates'} skipped.`);
    await refresh();
  }

  function openRepayment(entry?: Entry, name = '', flow: Direction = 'credit') {
    setRepaymentEntry(entry);
    setRepaymentName(entry?.personName ?? name);
    setDirection(entry?.direction ?? flow);
    setAmount(entry ? String(entry.amountPaise / 100) : '');
    setDate(dateKey(entry?.time ?? Date.now()));
    setRepaymentNotes(entry?.notes ?? '');
    setSheet('repayment');
  }

  function edit(entry: Entry, destination: 'details' | 'split' = 'details') {
    if (entry.kind === 'repayment') {
      openRepayment(entry);
      return;
    }
    setExtraFields(Boolean(entry.purpose || entry.tags || entry.notes));
    const saved = entry.shares.map(share => ({ id: ++nextParticipant.current, name: share.name, amount: String(share.paise / 100) }));
    setParticipants(saved);
    setEqualSplit(false);
    setEditingId(entry.id);
    setAmount(String(entry.amountPaise / 100));
    setDate(dateKey(entry.time));
    setMerchant(entry.merchant ?? '');
    setDirection(entry.direction);
    setDetails({
      classification: entry.classification, customTypeId: entry.customTypeId ?? null,
      categoryId: entry.categoryId, purpose: entry.purpose, tags: entry.tags, notes: entry.notes,
      remember: false,
    });
    setAddingType(false);
    if (destination === 'split') {
      splitStart.current = { origin: 'summary', participants: saved, equal: false };
      if (!saved.length) { setEqualSplit(true); addParticipant(); }
    }
    setSheet(destination);
  }

  async function saveEdit(entry: Entry) {
    const values = validateAmountAndDate();
    if (!values) return;
    const shares = validatedShares();
    if (!shares) return;
    const token = await ledger.editEntry(entry.id, { ...values, merchant, direction, details, shares });
    closeSheet();
    showNotice(splitting ? `Split saved · Your share ${formatMoney(myShare)}` : 'Transaction updated.', token);
    await refresh();
  }

  async function saveRepayment() {
    const values = validateAmountAndDate();
    if (!values) return;
    const token = await ledger.saveRepayment({
      ...values, entryId: repaymentEntry?.id ?? null, name: repaymentName, direction, notes: repaymentNotes,
    });
    closeSheet();
    showNotice('Repayment recorded.', token);
    await refresh();
  }

  function removeEntry(entry: Entry) {
    void run(async () => {
      const token = await ledger.deleteEntry(entry.id);
      closeSheet();
      showNotice('Transaction deleted.', token);
      await refresh();
    });
  }

  const entries = loadedMonth === month ? data.entries : [];
  const people = data.people ?? [];
  const lentBalance = people.reduce((total, item) => total + Math.max(0, item.receivable), 0);
  const owedBalance = people.reduce((total, item) => total + Math.max(0, item.payable), 0);
  const person = people.find(item => item.name === personName);
  const currentEntry = entries.find(item => item.id === editingId)
    ?? people.flatMap(item => item.entries).find(item => item.id === editingId);
  const customTypes = data.types ?? [];
  const entryType = (entry: Entry) => {
    if (entry.kind === 'repayment') return entry.direction === 'credit' ? 'They paid me' : 'I paid them';
    return customTypes.find(type => type.id === entry.customTypeId)?.name ?? classifications[entry.classification];
  };
  const spending = entries.filter(countsAsSpending);
  const total = spending.reduce((sum, item) => sum + item.amountPaise - item.splitPaise, 0);
  const reviewCount = entries.filter(item => item.review).length;
  const findCategory = (id: number | null) => data.categories.find(category => category.id === id);
  const visible = entries.filter(entry => {
    if (filter === 'review' && !entry.review) return false;
    if (filter !== 'all' && filter !== 'review' && entry.classification !== filter) return false;
    const haystack = [entry.merchant, entry.purpose, entry.tags, entry.notes, entry.bank, entry.reference, ...entry.shares.map(share => share.name), entry.personName, findCategory(entry.categoryId)?.name, entryType(entry)];
    return haystack.some(value => (value ?? '').toLowerCase().includes(query.trim().toLowerCase()));
  });

  function button(label: string, onPress: () => void, primary = false, disabled = false, icon?: IconName, accessibilityLabel = label) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed, disabled && styles.disabled]}>
        {icon && <Icon name={icon} size={20} color={primary ? colors.accentText : colors.accent} />}
        {!!label && <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>}
      </Pressable>
    );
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

  function rows(items: Entry[], groupByDay = false) {
    return items.map((entry, i) => {
      const category = findCategory(entry.categoryId);
      const share = entry.splitPaise;
      const meta = [
        groupByDay ? null : dateKey(entry.time), category?.name, entry.kind === 'refund' || entry.kind === 'reversal' ? entry.kind : entryType(entry),
        entry.review ? 'Needs review' : entry.reversed ? 'Reversed' : entry.status !== 'posted' ? entry.status : null,
      ].filter(Boolean).join(' · ');
      return (
        <View key={entry.id}>
          {groupByDay && (!i || dateKey(entry.time) !== dateKey(items[i - 1].time)) &&
            <Text style={styles.dayLabel}>{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'long' }).format(entry.time)}</Text>}
          <View style={styles.entry}>
          <Pressable onPress={() => { summaryFromPerson.current = sheet === 'person'; setEditingId(entry.id); setSheet('summary'); }} style={({ pressed }) => [styles.entryMain, pressed && styles.pressed]} accessibilityRole="button">
            <View style={[styles.categoryBadge, { backgroundColor: category ? category.color + '28' : colors.soft }]}>
              <Icon name={category ? categoryIcon(category.icon) : typeIcons[entry.classification]} size={21} color={colors.accent} />
            </View>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{entry.personName || entry.merchant || entry.purpose || 'UPI payment'}</Text>
              <Text style={styles.small}>{meta}</Text>
              {share > 0 && <Text style={styles.small}>Your share {formatMoney(entry.amountPaise - share)} · {entry.shares.length === 1 ? entry.shares[0].name : entry.shares.length + ' friends'}</Text>}
            </View>
            <Text style={[styles.amount, entry.direction === 'credit' && styles.accent]}>{entry.kind === 'obligation' ? '' : entry.direction === 'credit' ? '+' : '−'}{formatMoney(entry.amountPaise)}</Text>
          </Pressable>
          </View>
        </View>
      );
    });
  }

  function emptyState(icon: IconName, title: string, hint: string) {
    return <View style={styles.emptyState}>
      <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}><Icon name={icon} size={22} color={colors.accent} /></View>
      <Text style={styles.rowTitle}>{title}</Text><Text style={styles.small}>{hint}</Text>
    </View>;
  }

  function monthPicker() {
    return (
      <View style={styles.monthBar}>
        <View style={styles.iconLabel}><Icon name="calendar-month-outline" size={19} color={colors.muted} />
          <Text style={styles.month}>{monthLabel(month)}</Text></View>
        <View style={styles.iconLabel}>
          {button('', () => setMonth(moveMonth(month, -1)), false, false, 'chevron-left', 'Previous month')}
          {button('', () => setMonth(moveMonth(month, 1)), false, month >= dateKey(Date.now()).slice(0, 7), 'chevron-right', 'Next month')}
        </View>
      </View>
    );
  }

  function openTypeEditor() {
    setTypeName('');
    setTypeBase('owed');
    setAddingType(true);
  }

  function chooseType(classification: Classification, customTypeId: number | null = null) {
    if (splitting && classification !== 'expense') {
      Alert.alert('This expense is shared', 'Remove the split before changing its type.');
      return;
    }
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
          {button('Cancel', () => setAddingType(false))}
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
    return selectField('Date', label, 'calendar-outline', () => {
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
        {addingType && customTypeEditor(true)}
      </>;
  }

  function detailFields(canRemember: boolean) {
    return (
      <>
        {selectField('Category', findCategory(details.categoryId)?.name ?? 'Uncategorized',
          categoryIcon(findCategory(details.categoryId)?.icon), () => openPicker('category'))}
        {canRemember && details.categoryId !== null && (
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
        {button(extraFields ? 'Hide notes and tags' : 'Purpose, notes and tags', () => setExtraFields(!extraFields), false, false, extraFields ? 'chevron-up' : 'chevron-down')}
        {extraFields && <>
        {field('Purpose', details.purpose, purpose => setDetails({ ...details, purpose }), { placeholder: 'e.g. Dinner with friends' })}
        {field('Tags', details.tags, tags => setDetails({ ...details, tags }), { placeholder: 'e.g. travel, shared' })}
        {field('Notes', details.notes, notes => setDetails({ ...details, notes }), { multiline: true })}
        </>}
      </>
    );
  }

  function balanceLines(item: PersonBalance) {
    return (
      <View>
        {item.receivable > 0 && <Text style={styles.body}>They owe you {formatMoney(item.receivable)}</Text>}
        {item.payable > 0 && <Text style={styles.body}>You owe {formatMoney(item.payable)}</Text>}
        {item.receivable < 0 && <Text style={styles.body}>They overpaid {formatMoney(-item.receivable)}</Text>}
        {item.payable < 0 && <Text style={styles.body}>You overpaid {formatMoney(-item.payable)}</Text>}
        {item.receivable === 0 && item.payable === 0 && <Text style={styles.small}>{item.entries.length ? 'Settled up' : 'No shared activity yet'}</Text>}
      </View>
    );
  }

  const iconChoices = categoryIcons.filter(([label, icon]) => (label + ' ' + icon).toLowerCase().includes(iconQuery.trim().toLowerCase()));

  const billPaise = Math.round(Number(amount.replaceAll(',', '')) * 100);
  const perPerson = Math.floor(billPaise / (participants.length + 1));
  const remainder = billPaise % (participants.length + 1);
  const shares = participants.map((p, index) => ({
    name: p.name.trim(),
    amount: equalSplit ? String((perPerson + (index + 1 < remainder ? 1 : 0)) / 100) : p.amount,
  }));
  const myShare = billPaise - shares.reduce((sum, share) => sum + Math.round(Number(share.amount) * 100), 0);

  const tooMuch = splitting && myShare <= 0;
  const splitError = tooMuch ? (myShare < 0
    ? `Reduce the friends’ shares by at least ${formatMoney(1 - myShare)} to leave a share for yourself.`
    : 'Leave at least ₹0.01 for yourself.') : '';
  const duplicateFriends = new Set(shares.map(s => s.name.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase())).size !== shares.length;
  const invalidShares = shares.some(s => !s.name || !/^\d+(?:\.\d{1,2})?$/.test(s.amount) || Number(s.amount) <= 0);

  function validatedShares() {
    if (invalidShares || duplicateFriends || tooMuch) {
      Alert.alert('Check the split', splitError || (duplicateFriends ? 'Choose each friend once.' : 'Give each friend a name and a positive share.'));
      return null;
    }
    return shares;
  }

  function addParticipant() {
    const id = ++nextParticipant.current;
    setParticipants(list => [...list, { id, name: '', amount: '' }]);
  }

  function splitButton(origin: 'manual' | 'details') {
    return button(splitting ? 'Edit split' : 'Split expense', () => {
      if (!(billPaise > 0)) { Alert.alert('Enter the payment amount first'); return; }
      splitStart.current = { origin, participants, equal: equalSplit };
      if (!splitting) { setEqualSplit(true); addParticipant(); }
      Keyboard.dismiss();
      setSheet('split');
    }, false, busy, 'account-multiple-outline');
  }

  function goBack() {
    if (picker) { setPicker(null); return; }
    if (sheet === 'split' && splitStart.current) {
      const initial = splitStart.current;
      setParticipants(initial.participants);
      setEqualSplit(initial.equal);
      Keyboard.dismiss();
      setSheet(initial.origin);
    } else if (sheet === 'details') {
      Keyboard.dismiss();
      setSheet('summary');
    } else if (sheet === 'summary' && summaryFromPerson.current && person) {
      setSheet('person');
    } else closeSheet();
  }

  function splitEditor() {
    return <View style={styles.panel}>
      <View style={styles.split}><Text style={styles.rowTitle}>{merchant || 'Payment total'}</Text>
        <Text style={styles.amount}>{formatMoney(billPaise)}</Text></View>
      <View style={styles.wrap}>
        {chip('Equally', equalSplit, () => setEqualSplit(true))}
        {chip('Custom amounts', !equalSplit, () => {
          if (equalSplit) setParticipants(participants.map((p, i) => ({ ...p, amount: shares[i].amount })));
          setEqualSplit(false);
        })}
      </View>
      {participants.map((p, i) => {
        const change = (values: Partial<typeof p>) => setParticipants(list => list.map(row => row.id === p.id ? { ...row, ...values } : row));
        const choices = people.filter(item => item.name.toLowerCase().includes(p.name.trim().toLowerCase()) &&
          !participants.some(row => row.name.trim().toLowerCase() === item.name.toLowerCase())).slice(0, 5);
        return <View key={p.id} style={styles.shareCard}>
          <View style={styles.split}>
            <Text style={styles.rowTitle}>Friend {i + 1}</Text>
            {button('', () => setParticipants(list => list.filter(row => row.id !== p.id)), false, false, 'close', 'Remove friend ' + (i + 1))}
          </View>
          {field('Name', p.name, name => change({ name }), { placeholder: 'Choose or enter a name' })}
          {!!choices.length && <View style={styles.wrap}>{choices.map(item => chip(item.name, false, () => change({ name: item.name })))}</View>}
          {equalSplit ? <Text style={styles.body}>Their share · {formatMoney(Number(shares[i].amount) * 100 || 0)}</Text>
            : field('Their share (₹)', p.amount, amount => change({ amount }), { numeric: true })}
        </View>;
      })}
      {button('Add another friend', addParticipant, false, false, 'account-plus-outline')}
    </View>;
  }

  function sheetBody(): ReactNode {
    if (sheet === 'split') return splitEditor();
    if (sheet === 'summary' && currentEntry) {
      const entry = currentEntry;
      const status = entry.reversed ? 'Reversed' : entry.review ? 'Needs review' : entry.status === 'posted' ? 'Completed' : entry.status;
      const label = entry.kind === 'obligation' ? 'Amount owed' : entry.status !== 'posted' || entry.reversed ? 'Payment amount' :
        entry.direction === 'credit' ? 'Received' : 'Paid';
      return <>
        <View style={styles.panel}>
          <Text style={styles.heading}>{entry.merchant || entry.personName || entry.purpose || 'UPI payment'}</Text>
          <Text style={styles.small}>{new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(entry.time)} · {entryType(entry)} · {status}</Text>
          <Text style={styles.body}>{label}</Text><Text style={styles.heroAmount}>{formatMoney(entry.amountPaise)}</Text>
          {entry.categoryId !== null && <Text style={styles.small}>{findCategory(entry.categoryId)?.name}</Text>}
        </View>
        {entry.splitPaise > 0 && <View style={styles.panel}>
          <View style={styles.split}><Text style={styles.rowTitle}>Your share</Text>
            <Text style={styles.balanceAmount}>{formatMoney(entry.amountPaise - entry.splitPaise)}</Text></View>
          {entry.shares.map(share => <View key={share.name} style={styles.split}>
            <Text style={styles.body}>{share.name}’s share</Text><Text style={styles.amount}>{formatMoney(share.paise)}</Text>
          </View>)}
        </View>}
        {countsAsSpending(entry) && button(entry.splitPaise ? 'Edit split' : 'Split expense', () => edit(entry, 'split'), true, busy, 'account-multiple-outline')}
        {button('Edit details', () => edit(entry), !countsAsSpending(entry), busy, 'pencil-outline')}
        {!!(entry.bank || entry.account || entry.reference || entry.purpose || entry.notes || entry.tags) &&
          <View style={styles.panel}>
            {[entry.bank, entry.account && 'Account ending ' + entry.account, entry.reference && 'Reference ' + entry.reference,
              entry.purpose, entry.tags, entry.notes].filter(Boolean).map((line, i) => <Text key={i} selectable style={styles.body}>{line}</Text>)}
          </View>}
      </>;
    }
    if (sheet === 'friend') return <>
      {field('Friend’s name', friendName, setFriendName)}
      {button('Save friend', () => { void run(async () => {
        await ledger.addFriend(friendName);
        closeSheet();
        showNotice('Friend saved.');
        await refresh();
      }); }, true, busy || !friendName.trim(), 'account-plus-outline')}
    </>;
    if (sheet === 'manual') return (
      <>
        {button('Paste payment message', openPaste, false, false, 'clipboard-text-outline')}
        {typePicker()}
        {details.classification === 'owed' && <Text style={styles.small}>Record an amount you owe without counting it as spending.</Text>}
        {details.classification === 'transfer' && <View style={styles.wrap}>
          {chip('Paid', direction === 'debit', () => setDirection('debit'), 'paid', 'arrow-top-right')}
          {chip('Received', direction === 'credit', () => setDirection('credit'), 'received', 'arrow-bottom-left')}
        </View>}
        {field(details.classification === 'owed' ? 'Who do you owe?' : 'Name or payee', merchant, value => {
          setMerchant(value);
          setDetails({ ...details, remember: false });
        }, { placeholder: details.classification === 'lent' || details.classification === 'owed' ? 'Person or business' : 'e.g. Corner Café' })}
        {(details.classification === 'lent' || details.classification === 'owed') && people.length > 0 &&
          <View style={styles.wrap}>{people.map(item => chip(item.name, item.name === merchant, () => setMerchant(item.name)))}</View>}
        {field('Amount (₹)', amount, setAmount, { numeric: true })}
        {dateField()}
        {details.classification === 'expense' && splitButton('manual')}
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
        {field('Name or payee', merchant, setMerchant)}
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
          button(currentEntry.direction === 'credit' ? 'Link to money they owed you' : 'Link to money you owed', () => openRepayment(currentEntry), false, busy, 'cash-check')}
        {button('Delete transaction', () => removeEntry(currentEntry), false, busy, 'trash-can-outline')}
      </>
    );
    if (sheet === 'person') return person && (
      <>
        <View style={[styles.hero, styles.split]}>{balanceLines(person)}</View>
        <View style={styles.wrap}>
          {person.receivable > 0 && button('They paid me', () => openRepayment(undefined, person.name, 'credit'), true, false, 'arrow-bottom-left')}
          {person.payable > 0 && button('I paid them', () => openRepayment(undefined, person.name, 'debit'), true, false, 'arrow-top-right')}
          {button('Add loan', () => openManual('lent', person.name), false, false, 'plus')}
          {button('Record debt', () => openManual('owed', person.name), false, false, 'plus')}
        </View>
        <Text style={styles.heading}>Activity</Text>
        {rows(person.entries)}
      </>
    );
    if (sheet === 'repayment') {
      const matching = people.filter(item => item.name === repaymentName ||
        (direction === 'credit' ? item.receivable > 0 : item.payable > 0));
      const selected = people.find(item => item.name === repaymentName);
      const existingAmount = repaymentEntry?.kind === 'repayment' && repaymentEntry.personName === repaymentName
        ? repaymentEntry.amountPaise : 0;
      const available = selected && (direction === 'credit' ? selected.receivable : selected.payable) + existingAmount;
      const markExisting = repaymentEntry && repaymentEntry.kind !== 'repayment';
      return (
        <>
          <Text style={styles.rowTitle}>{direction === 'credit' ? 'They paid me' : 'I paid them'}</Text>
          <Text style={styles.body}>Record money already paid back to reduce the outstanding balance.</Text>
          <View style={styles.wrap}>
            {matching.map(item => chip(item.name, item.name === repaymentName,
              () => setRepaymentName(item.name), item.name, 'account-outline'))}
          </View>
          {!matching.length && <Text style={styles.body}>No one has an outstanding balance in this direction.</Text>}
          {available !== undefined && <Text style={styles.small}>Outstanding · {formatMoney(Math.max(available, 0))}</Text>}
          {markExisting ? <Text style={styles.heroAmount}>{formatMoney(repaymentEntry.amountPaise)}</Text> : <>
            {field('Amount (₹)', amount, setAmount, { numeric: true })}
            {available !== undefined && available > 0 &&
              button('Use full balance', () => setAmount(String(available / 100)), false, false, 'check-all')}
            {dateField()}
          </>}
          {field('Notes', repaymentNotes, setRepaymentNotes, { multiline: true })}
          {button('Save repayment', () => { void run(saveRepayment); }, true, busy || !repaymentName || !amount.trim(), 'check')}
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
        {customTypes.map(type => (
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
        {button('All categories', () => { Keyboard.dismiss(); setCategoryDraft(null); }, false, false, 'arrow-left')}
        {field('Category name', categoryDraft.name, name => setCategoryDraft({ ...categoryDraft, name }))}
        <View style={styles.wrap}>
          {swatches.map((color, index) => (
            <Pressable key={color} accessibilityRole="button" accessibilityLabel={`Category color ${index + 1}`}
              accessibilityState={{ selected: categoryDraft.color === color }} onPress={() => setCategoryDraft({ ...categoryDraft, color })}
              style={[styles.swatch, { backgroundColor: color, borderColor: categoryDraft.color === color ? colors.text : color }]} />
          ))}
        </View>
        {field('Find a category icon', iconQuery, setIconQuery, { placeholder: 'e.g. Dining, taxi, sports' })}
        <Text style={styles.small}>Selected · {categoryIcons.find(([, icon]) => icon === categoryDraft.icon)?.[0] ?? 'General'}</Text>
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
            {button('Edit', () => { setIconQuery(''); setCategoryDraft(category); }, false, false, 'pencil-outline')}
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
          <Text style={styles.body}>{csv.duplicates} {csv.duplicates === 1 ? 'duplicate' : 'duplicates'} will be skipped.</Text>
          {csv.invalid > 0 && <Text style={styles.body}>{csv.invalid} {csv.invalid === 1 ? 'row could' : 'rows could'} not be read and will be skipped.</Text>}
          {csv.inferred > 0 && <Text style={styles.body}>Some custom types in this older CSV will use the expense or income treatment.</Text>}
        </View>
        {button('Import entries', () => { void run(() => applyCsv(csv)); }, true, busy || csv.added === 0, 'database-import-outline')}
      </>
    );
    if (sheet === 'scan' && scan) return (
      <>
        <Text style={styles.heroAmount}>{scan.newCount}</Text>
        <Text style={styles.rowTitle}>New transactions estimated</Text>
        <Text style={styles.body}>{scan.checked} SMS checked in {monthLabel(month)}. {scan.matched} payment alerts matched.</Text>
        {scan.unparsed > 0 && <Text style={styles.body}>{scan.unparsed} possible UPI alerts could not be read. You can paste one to recover it.</Text>}
        {button('Apply scan', () => { void run(async () => {
          const imported = await ledger.importMonth(scan.token);
          setSheet(null);
          showNotice(imported === 1 ? '1 transaction added.' : `${imported} transactions added.`);
          await refresh();
        }); }, true, busy || scan.matched === 0)}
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
    return <BottomSheet index={0} snapPoints={['60%']} enableDynamicSizing={false} enablePanDownToClose
      onClose={() => setPicker(null)} backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.muted }}
      backdropComponent={props => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />}>
      <BottomSheetScrollView contentContainerStyle={styles.sheetContent}>
        <View style={styles.split}><Text accessibilityRole="header" style={styles.heading}>{picker === 'category' ? 'Category' : 'Transaction type'}</Text>
          {button('', () => setPicker(null), false, false, 'close', 'Close choices')}</View>
        {options.map(option => <Pressable key={option.key} accessibilityRole="button" accessibilityState={{ selected: option.selected }}
          style={[styles.optionRow, option.selected && { backgroundColor: colors.soft }]}
          onPress={() => { setPicker(null); option.pick(); }}>
          <Icon name={option.icon} size={21} color={colors.accent} /><Text style={[styles.rowTitle, styles.grow]}>{option.label}</Text>
          {option.selected && <Icon name="check" size={22} color={colors.accent} />}
        </Pressable>)}
      </BottomSheetScrollView>
    </BottomSheet>;
  }

  const sheetTitle = sheet === 'summary' ? 'Transaction details' : sheet === 'split' ? 'Split expense' : sheet === 'friend' ? 'Add friend' : sheet === 'manual' ? 'Add transaction' : sheet === 'paste' ? 'Paste payment message' :
    sheet === 'details' ? 'Edit transaction' : sheet === 'person' ? personName : sheet === 'repayment' ? 'Record repayment' : sheet === 'categories' ? 'Categories' :
    sheet === 'types' ? 'Custom transaction types' : sheet === 'csv' ? 'CSV import preview' : 'Month sync preview';

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle={night ? 'light-content' : 'dark-content'} />
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('../assets/cosmos-mark.png')} style={styles.brandMark} accessibilityIgnoresInvertColors />
            <Text style={styles.wordmark}>Cosmos</Text>
          </View>
          {button('Add entry', () => openManual(), true, false, 'plus')}
        </View>
        <ScrollView key={tab} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Text accessibilityRole="header" style={styles.pageTitle}>{tab === 'Home' ? 'Overview' : tab}</Text>
          {(tab === 'Insights' || tab === 'Transactions') && monthPicker()}
          {loadedMonth !== month && tab !== 'Settings' && tab !== 'People' ? (error ? button('Retry', () => { void refresh(); }) : <ActivityIndicator color={colors.accent} accessibilityLabel="Loading transactions" />) : <>
          {tab === 'Home' && (
            <>
              <View style={styles.spendingCard}>
                {monthPicker()}
                <Text style={styles.cardLabel}>Your spending</Text>
                <Text style={styles.spendingAmount}>{formatMoney(total)}</Text>
                <Text style={styles.small}>{spending.length} {spending.length === 1 ? 'expense' : 'expenses'}</Text>
              </View>
              <Pressable onPress={() => setTab('People')} accessibilityRole="button" style={[styles.panel, styles.homeBalances]}>
                <View style={styles.split}>
                  <Text style={styles.rowTitle}>People balances</Text>
                  <View style={styles.iconLabel}>
                    <Text style={styles.small}>All time</Text>
                    <Icon name="chevron-right" size={23} color={colors.accent} />
                  </View>
                </View>
                <View style={styles.split}>
                  <View style={styles.grow}>
                    <Text style={styles.small}>To collect</Text>
                    <Text style={styles.balanceAmount}>{formatMoney(lentBalance)}</Text>
                  </View>
                  <View style={styles.grow}>
                    <Text style={styles.small}>To pay</Text>
                    <Text style={styles.balanceAmount}>{formatMoney(owedBalance)}</Text>
                  </View>
                </View>
              </Pressable>
              <View style={styles.split}>
                <Text style={styles.heading}>Recent transactions</Text>
                {entries.length > 0 && button('See all', () => {
                  setQuery(''); setFilter('all'); setTab('Transactions');
                }, false, false, 'arrow-right')}
              </View>
              {entries.length ? rows(entries.slice(0, 5)) : emptyState('receipt-text-outline', 'No transactions this month', 'Add an entry or paste a payment alert to start your ledger.')}
              <View style={styles.wrap}>
                {coverage.smsBuild && button(busy ? 'Scanning…' : 'Sync this month', () => { void run(previewMonth); }, false, busy, 'sync')}
                {button('Paste alert', openPaste, false, false, 'clipboard-text-outline')}
              </View>
              {reviewCount > 0 && button(`Needs review · ${reviewCount}`, () => {
                setQuery(''); setFilter('review'); setTab('Transactions');
              }, false, false, 'alert-circle-outline')}
            </>
          )}
          {tab === 'Transactions' && (
            <>
              {field('Search transactions', query, setQuery, { placeholder: 'Payee, friend, tag or reference' })}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filterRail}>
                {chip('All types', filter === 'all', () => setFilter('all'))}
                {Object.entries(classifications).map(([key, title]) => chip(title, filter === key, () => setFilter(key as Classification), key, typeIcons[key as Classification]))}
                {reviewCount > 0 && chip('Needs review', filter === 'review', () => setFilter('review'))}
              </ScrollView>
              {visible.length ? rows(visible, true) : emptyState('magnify', 'No matching transactions', 'Try another month, search term or filter.')}
            </>
          )}
          {tab === 'People' && (
            <>
              <View style={styles.split}>
                <Text style={styles.heading}>Friends & balances</Text>
                {button('Add friend', () => { setFriendName(''); setSheet('friend'); }, false, busy, 'account-plus-outline')}
              </View>
              <View style={styles.wrap}>
                {button('Add loan', () => openManual('lent'), true, false, 'hand-coin-outline')}
                {button('Record debt', () => openManual('owed'), false, false, 'account-clock-outline')}
              </View>
              {!people.length && emptyState('account-group-outline', 'Your friends list is empty', 'Add a friend here or choose Split with friends on an expense.')}
              {people.map(item => (
                <Pressable key={item.name} accessibilityRole="button" style={[styles.panel, styles.split]}
                  onPress={() => { setPersonName(item.name); setSheet('person'); }}>
                  <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}><Text style={styles.accent}>{item.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()}</Text></View>
                  <View style={styles.grow}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    {balanceLines(item)}
                  </View>
                  <Icon name="chevron-right" size={22} color={colors.accent} />
                </Pressable>
              ))}
            </>
          )}
          {tab === 'Insights' && <Insights key={month} month={month} entries={entries} categories={data.categories}
            people={people} styles={styles} colors={colors} renderPayments={rows}
            openPerson={name => { setPersonName(name); setSheet('person'); }} />}
          </>}
          {tab === 'Settings' && (
            <>
              <Text style={styles.heading}>Capture</Text>
              <View style={styles.panel}>
                <Text style={styles.rowTitle}>Live SMS capture</Text>
                <Text style={styles.body}>{coverage.receive ? 'Enabled. New UPI alerts can be saved automatically.' :
                  coverage.smsBuild ? 'Allow SMS receipt to capture new UPI alerts.' : 'This build uses manual entry and pasted alerts.'}</Text>
                {coverage.smsBuild && (coverage.receive ? button('Manage permissions', () => { void Linking.openSettings(); })
                  : button('Enable live capture', () => { void run(async () => { await requestSms('receive'); }); }, true, busy))}
              </View>
              {coverage.smsBuild && <View style={styles.panel}>
                <Text style={styles.rowTitle}>Month sync</Text>
                <Text style={styles.body}>Read payment SMS for {monthLabel(month)}. Review the scan before applying it.</Text>
                {monthPicker()}
                {button(busy ? 'Scanning…' : 'Preview SMS scan', () => { void run(previewMonth); }, false, busy)}
              </View>}
              <Text style={styles.heading}>Organization</Text>
              {button('Manage categories', () => { setCategoryDraft(null); setSheet('categories'); }, false, false, 'shape-outline')}
              {button('Custom transaction types', () => { setAddingType(false); setSheet('types'); }, false, false, 'format-list-bulleted-type')}
              {!!data.patterns.length && <><Text style={styles.heading}>Learned formats</Text>
                {data.patterns.map(pattern => chip(`${pattern.anchor} · ${pattern.enabled ? 'On' : 'Off'}`, pattern.enabled,
                  () => { void run(async () => { await ledger.setPattern(pattern.anchor, !pattern.enabled); await refresh(); }); }))}
              </>}
              <View style={styles.panel}>
                <Text style={styles.rowTitle}>Ledger files</Text>
                <Text style={styles.small}>Export transactions from all months, or import a Cosmos CSV from this or an older version.</Text>
                <View style={styles.wrap}>
                  {button('Export CSV', () => { void run(async () => {
                    const count = await ledger.exportCsv();
                    if (count !== null) showNotice(`CSV saved with ${count} ${count === 1 ? 'entry' : 'entries'}.`);
                  }); }, false, busy, 'file-delimited-outline')}
                  {button('Import CSV', () => { void run(previewCsv); }, false, busy, 'database-import-outline')}
                </View>
              </View>
              <Text style={styles.small}>Stored on this phone. Uninstalling Cosmos removes its ledger.</Text>
            </>
          )}
        </ScrollView>
        <View style={styles.navigation} accessibilityRole="tablist" onLayout={event => setNavHeight(event.nativeEvent.layout.height)}>
          {tabs.map(item => (
            <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === tab }}
              onPress={() => setTab(item)} style={[styles.navButton, item === tab && styles.navActive]}>
              <Icon name={tabIcons[item]} size={23} color={item === tab ? colors.accent : colors.muted} />
              <Text style={[styles.navText, item === tab && styles.accent]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        <Toast config={{ ledger: ({ text1, props }) => <View style={[styles.notice, styles.split]}>
          <Text accessibilityLiveRegion="polite" style={[styles.rowTitle, styles.grow]}>{text1}</Text>
          {props.undo && button('Undo', () => { void run(async () => {
            await ledger.undo(props.undo);
            showNotice('Change undone.');
            await refresh();
          }); }, false, busy, 'undo-variant')}
          {button('', () => Toast.hide(), false, false, 'close', 'Dismiss')}
        </View> }} />
        <Modal visible={sheet !== null} animationType="slide" onRequestClose={() => { if (!busy) goBack(); }}>
          <GestureHandlerRootView style={styles.grow}><SafeAreaProvider>
            <SafeAreaView style={styles.root}>
              <View style={styles.grow} importantForAccessibility={picker ? 'no-hide-descendants' : 'auto'}>
              <View style={styles.sheetHeader}>
                <Text style={styles.heading}>{sheetTitle}</Text>
                {button('', goBack, false, busy, sheet === 'split' || sheet === 'details' ? 'arrow-left' : 'close', sheet === 'split' || sheet === 'details' ? 'Back' : 'Close')}
              </View>
              <ScrollView key={sheet === 'categories' && categoryDraft ? 'category-editor' : sheet} ref={formScroll} style={styles.grow}
                onScroll={event => { formOffset.current = event.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={16} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
                contentContainerStyle={styles.sheetContent}>
                {sheetBody()}
              </ScrollView>
              {sheet === 'manual' && <View style={styles.formActions}>
                {button(details.classification === 'owed' ? 'Save amount owed' : 'Save transaction',
          () => { void run(saveManual); }, true, busy || !merchant.trim() || !amount.trim(), 'check')}
              </View>}
              {sheet === 'details' && currentEntry && <View style={styles.formActions}>
                {button('Save changes', () => { void run(() => saveEdit(currentEntry)); }, true, busy, 'check')}
              </View>}
              {sheet === 'split' && <View style={styles.formActions}>
                {(!!splitError || duplicateFriends) && <Text accessibilityLiveRegion="polite" style={styles.error}>{splitError || 'Choose each friend once.'}</Text>}
                <View style={styles.split}><View style={styles.grow}><Text style={styles.small}>Your share</Text>
                  <Text style={styles.balanceAmount}>{Number.isFinite(myShare) ? formatMoney(myShare) : '—'}</Text></View>
                  {button(splitStart.current?.origin === 'summary' ? (splitting ? 'Save split' : 'Remove split') : 'Apply split', () => {
                    if (!validatedShares()) return;
                    if (splitStart.current?.origin === 'summary' && currentEntry) void run(() => saveEdit(currentEntry));
                    else { Keyboard.dismiss(); setSheet(splitStart.current?.origin ?? 'details'); }
                  }, true, busy || invalidShares || duplicateFriends || tooMuch, 'check')}
                </View>
              </View>}
              </View>
              {picker && pickerBody()}
            </SafeAreaView>
          </SafeAreaProvider></GestureHandlerRootView>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function makeStyles(c: typeof light) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    grow: { flex: 1 },
    header: { backgroundColor: c.surface, borderBottomColor: c.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8 },
    brand: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    brandMark: { width: 40, height: 40 },
    wordmark: { color: c.text, fontSize: 25, fontWeight: '800', letterSpacing: -0.7 },
    page: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 30, gap: 12 },
    pageTitle: { color: c.text, fontSize: 30, fontWeight: '700', letterSpacing: -1 },
    filterRail: { alignItems: 'center', gap: 8 },
    dayLabel: { color: c.muted, fontWeight: '600', fontSize: 13, paddingTop: 6, paddingBottom: 8 },
    emptyState: { padding: 20, borderRadius: 18, gap: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
    spendingCard: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, padding: 18, borderRadius: 20, gap: 6 },
    cardLabel: { marginTop: 10, color: c.muted, fontSize: 16, fontWeight: '600' },
    spendingAmount: { color: c.text, fontSize: 44, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
    heading: { color: c.text, fontSize: 21, fontWeight: '700', flexShrink: 1 },
    month: { color: c.text, fontSize: 16, fontWeight: '600', flexShrink: 1 },
    body: { color: c.muted, fontSize: 16, lineHeight: 23 },
    small: { color: c.muted, fontSize: 14, lineHeight: 19, flexShrink: 1 },
    hero: { backgroundColor: c.soft, padding: 22, borderRadius: 24, gap: 4 },
    heroLabel: { color: c.accent, fontSize: 15, fontWeight: '600' },
    homeBalances: { borderWidth: 1, borderColor: c.line, gap: 10 },
    balanceAmount: { color: c.text, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
    heroAmount: { color: c.text, fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
    amount: { color: c.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'], flexShrink: 1 },
    rowTitle: { color: c.text, fontSize: 16, fontWeight: '600', flexShrink: 1 },
    monthBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', flexShrink: 1 },
    split: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    entry: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line },
    entryMain: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10, minHeight: 64 },
    categoryBadge: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    shareCard: { padding: 12, gap: 8, backgroundColor: c.bg, borderRadius: 14 },
    panel: { padding: 16, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 12 },
    button: { flexDirection: 'row', gap: 7, minHeight: 48, minWidth: 48, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    buttonText: { color: c.text, fontSize: 15, fontWeight: '600' },
    primary: { backgroundColor: c.accent, borderColor: c.accent },
    primaryText: { color: c.accentText },
    accent: { color: c.accent, fontWeight: '700' },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.45 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    chipSelected: { backgroundColor: c.soft, borderColor: c.accent },
    navigation: { flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface, padding: 6, gap: 3 },
    navButton: { flex: 1, minHeight: 57, gap: 3, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
    navActive: { backgroundColor: c.soft },
    navText: { color: c.muted, fontSize: 11, textAlign: 'center' },
    barRow: { gap: 7, minHeight: 48 },
    bar: { height: 8, borderRadius: 6, backgroundColor: c.line, overflow: 'hidden' },
    barFill: { height: 8, borderRadius: 6 },
    notice: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, elevation: 5, width: '94%', padding: 12, borderRadius: 14 },
    optionRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12, paddingHorizontal: 12, borderRadius: 12 },
    error: { color: c.danger, fontSize: 15 },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 16 },
    formActions: { paddingHorizontal: 18, paddingVertical: 8, gap: 8, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    sheetContent: { padding: 18, paddingTop: 4, paddingBottom: 36, gap: 14 },
    field: { gap: 6 },
    input: { color: c.text, fontSize: 16, borderWidth: 1, borderColor: c.line, borderRadius: 12, backgroundColor: c.surface, padding: 12, minHeight: 48 },
    multiline: { minHeight: 84, textAlignVertical: 'top' },
    iconOption: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
    swatch: { width: 48, height: 48, borderRadius: 24, borderWidth: 4 },
  });
}

export type InsightStyles = ReturnType<typeof makeStyles>;
export type InsightColors = typeof light;
