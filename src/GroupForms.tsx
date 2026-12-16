import { useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { ContactButton } from './ContactActions';
import { SearchSheet } from './SearchSheet';
import { FriendChoices, matchesFriend, ownsId } from './FriendPicker';
import { dateKey, type Entry, type ExpenseGroup, type GroupDebt, type GroupDraft, type PersonBalance } from './ledger';
import { groupName, groupShares, parseGroupAmount } from './groupMath';
import { keyOf } from './spending';
import { useTheme } from './theme';

interface FormProps {
  save: (draft: GroupDraft) => void; busy: boolean; onFocus: () => void; dirty: () => void;
}

function Choice({ label, active, press }: { label: string; active: boolean; press: () => void }) {
  const { styles } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={press}
    style={({ pressed }) => [styles.chip, active && styles.chipSelected, pressed && styles.pressed]}>
    <Text style={[styles.buttonText, active && styles.accent]}>{active ? '✓ ' : ''}{label}</Text>
  </Pressable>;
}

function Submit({ label, disabled, press }: { label: string; disabled: boolean; press: () => void }) {
  const { styles } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={press}
    style={({ pressed }) => [styles.button, styles.primary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.buttonText, styles.primaryText]}>{label}</Text>
  </Pressable>;
}

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value];
}

export function GroupMembers({ group, people, save, busy, onFocus, dirty }: FormProps & {
  group?: ExpenseGroup; people: PersonBalance[];
}) {
  const { styles, colors } = useTheme();
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [newNames, setNewNames] = useState<string[]>([]);
  const name = query.trim().replace(/\s+/g, ' ');
  const available = people.filter(person => !person.archived && !group?.members.some(m => ownsId(person, m.id)));
  const choices = available.filter(person => !members.includes(person.id));
  const suggestions = choices.filter(person => matchesFriend(person, query));
  function include(p: { id: string }) {
    const person = people.find(item => item.id === p.id);
    if (members.includes(p.id) || group?.members.some(m => m.id === p.id || (person && ownsId(person, m.id)))) return;
    dirty(); setMembers([...members, p.id]); setQuery('');
  }
  const exists = people.some(p => keyOf(p.fullName) === keyOf(name)) || newNames.some(n => keyOf(n) === keyOf(name));
  return <>
    {group ? <Text style={styles.heading}>{group.name}</Text> : <>
      <Text style={styles.rowTitle}>Group name</Text>
      <TextInput accessibilityLabel="Group name" placeholder="Goa trip" placeholderTextColor={colors.muted} style={styles.input}
        onFocus={onFocus} maxLength={80} value={title} onChangeText={value => { dirty(); setTitle(value); }} />
    </>}
    <Text style={styles.rowTitle}>{group ? 'New members' : 'Members · You’re included'}</Text>
    {(members.length + newNames.length > 0) && <View style={styles.wrap}>
      {members.map(id => <Choice key={id} label={people.find(p => p.id === id)?.name ?? 'Unavailable'} active press={() => setMembers(toggle(members, id))} />)}
      {newNames.map(n => <Choice key={n} label={n} active press={() => setNewNames(toggle(newNames, n))} />)}
    </View>}
    <TextInput accessibilityLabel="Find or add friends" placeholder="Find or add friends" style={styles.input} maxLength={100}
      placeholderTextColor={colors.muted} onFocus={onFocus} value={query} onChangeText={setQuery} />
    <FriendChoices people={choices} query={query} select={include} />
    <ContactButton selected={include} />
    <View style={styles.wrap}>
      {!!name && !exists && <Choice label={'Add “' + name + '” as a friend'} active={false}
        press={() => { dirty(); setNewNames([...newNames, name]); setQuery(''); }} />}
    </View>
    {!!name && exists && !suggestions.length && <Text style={styles.small}>Already added or archived. Manage separate profiles in Friends.</Text>}
    <Submit label={group ? 'Add members' : 'Create group'} disabled={busy || (!group && !title.trim()) || !members.length && !newNames.length}
      press={() => save({ action: group ? 'members' : 'create', groupId: group?.id ?? '', title, members, newNames })} />
  </>;
}

export function GroupPayment({ group, debt, entries, save, busy, onFocus, dirty }: FormProps & {
  group: ExpenseGroup; debt?: GroupDebt; entries: Entry[];
}) {
  const { styles, colors, money } = useTheme();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(debt ? String(debt.paise / 100) : '');
  const [memberPicker, setMemberPicker] = useState<'payer' | 'participant'>();
  const [payer, setPayer] = useState(debt?.from ?? 'me');
  const [date, setDate] = useState(dateKey(Date.now()));
  const [ids, setIds] = useState(group.members.map(m => m.id));
  const [custom, setCustom] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [link, setLink] = useState<Entry>();
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const total = parseGroupAmount(amount);
  const parts = groupShares(total, group.members.filter(m => ids.includes(m.id)).map(m => m.id), custom ? values : undefined);
  const left = total - parts.reduce((sum, p) => sum + p.paise, 0);
  const invalid = !total || (debt ? total > debt.paise : !title.trim() || !parts.length || !!left || parts.some(p => !p.paise));
  const name = (id: string) => groupName(group, id);
  const candidates = entries.filter(e => !e.groupId && !e.splitPaise && e.status === 'posted' && e.kind === 'payment' &&
    !e.reversed && !e.review && (payer === 'me' ? e.direction === 'debit' && e.classification === 'expense' :
      debt?.to === 'me' && e.direction === 'credit' && e.classification === 'income') && (!debt || e.amountPaise <= debt.paise));
  const possibleMatch = !link && total && candidates.some(e => e.amountPaise === total && dateKey(e.time) === date);
  const matches = candidates.filter(e => keyOf([e.merchant, e.reference, e.amountPaise / 100].join(' ')).includes(keyOf(query)));
  function selectPayer(id: string) {
    if (id !== payer) { dirty(); setPayer(id); setLink(undefined); setChoosing(false); }
  }
  function submit() {
    save({ action: debt ? 'settle' : 'expense', groupId: group.id, title, amount: amount.trim(), payer, date,
      ...(link ? { entryId: link.id } : {}), ...(debt ? { recipient: debt.to } :
        { shares: parts.map(p => ({ friendId: p.id, amount: String(p.paise / 100) })) }) });
  }
  return <>
    <Text style={styles.accent}>{group.name}</Text>
    {debt ? <View style={styles.panel}>
      <Text style={styles.heading}>{name(debt.from)} {debt.from === 'me' ? 'pay' : 'pays'} {debt.to === 'me' ? 'you' : name(debt.to)}</Text>
      <Text style={styles.body}>Outstanding · {money(debt.paise)}</Text>
      <Text style={styles.small}>Record a payment already made. Cosmos won’t send money.</Text>
    </View> : <>
      <TextInput accessibilityLabel="Expense description" style={styles.input} placeholder="What was it for?" maxLength={100}
        placeholderTextColor={colors.muted} value={title} onFocus={onFocus} onChangeText={v => { dirty(); setTitle(v); }} />
      <Text style={styles.rowTitle}>Paid by</Text>
      {group.members.length > 4 ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => setMemberPicker('payer')}>
        <Text style={styles.accent}>{name(payer)} · Change payer</Text>
      </Pressable> : <View style={styles.wrap}>{group.members.map(member => <Choice key={member.id} label={member.name} active={payer === member.id}
        press={() => selectPayer(member.id)} />)}</View>}
    </>}
    {!!candidates.length && !link && <Pressable accessibilityRole="button" accessibilityState={{ expanded: choosing }}
      style={styles.button} onPress={() => setChoosing(!choosing)}>
      <Text style={styles.accent}>{choosing ? 'Enter manually' : 'Use an existing payment'}</Text>
    </Pressable>}
    {!!possibleMatch && !choosing && <Text style={styles.small}>There’s a payment for this amount on the same date. Link it above if it’s the same payment.</Text>}
    {choosing && <>
      <Text style={styles.small}>Payments from the month selected on Home. Linking keeps the original payment and avoids counting it twice.</Text>
      <TextInput accessibilityLabel="Find a payment" style={styles.input} value={query} onChangeText={setQuery}
        placeholder="Name, amount or reference" placeholderTextColor={colors.muted} onFocus={onFocus} />
      {!matches.length && <Text style={styles.small}>No matching payments.</Text>}
      {matches.slice(0, 10).map(e => <Pressable key={e.id} accessibilityRole="button" style={styles.optionRow} onPress={() => {
        dirty(); setLink(e); setAmount(String(e.amountPaise / 100)); setDate(dateKey(e.time)); setChoosing(false);
        if (!title) setTitle((e.merchant || 'Group expense').slice(0, 100));
      }}><View style={styles.grow}><Text style={styles.rowTitle}>{e.merchant || 'Payment'}</Text>
        <Text style={styles.small}>{dateKey(e.time)} {e.reference}</Text></View><Text style={styles.amount}>{money(e.amountPaise)}</Text></Pressable>)}
    </>}
    {link ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => setLink(undefined)}>
      <Text style={styles.accent}>{link.merchant || 'Payment'} · {date} · Unlink</Text>
    </Pressable> : <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
      Keyboard.dismiss();
      DateTimePickerAndroid.open({ mode: 'date', value: new Date(date + 'T12:00:00'), maximumDate: new Date(),
        onValueChange: (_, day) => { dirty(); setDate([day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-')); } });
    }}><Text style={styles.buttonText}>Date · {date}</Text></Pressable>}
    <Text style={styles.rowTitle}>{debt ? 'Amount paid (₹)' : 'Full bill (₹)'}</Text>
    <TextInput accessibilityLabel="Amount in rupees" style={[styles.input, styles.balanceAmount]} value={amount} editable={!link}
      onFocus={onFocus} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.muted} onChangeText={v => { dirty(); setAmount(v); }} />
    {!!amount && !total && <Text style={styles.error}>Enter a positive amount with up to two decimal places.</Text>}
    {debt ? <Text style={total > debt.paise ? styles.error : styles.body} accessibilityLiveRegion="polite">
      {total > debt.paise ? 'Amount exceeds the balance.' : 'Remaining · ' + money(debt.paise - total)}
    </Text> : <>
      <Text style={styles.rowTitle}>Split between</Text>
      {group.members.length > 4 ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => setMemberPicker('participant')}>
        <Text style={styles.accent}>{ids.length} of {group.members.length} selected · Change</Text>
      </Pressable> : <View style={styles.wrap}>{group.members.map(member => <Choice key={member.id} label={member.name} active={ids.includes(member.id)}
        press={() => { dirty(); setIds(toggle(ids, member.id)); }} />)}</View>}
      {memberPicker && <SearchSheet items={group.members} title={memberPicker === 'payer' ? 'Choose payer' : 'Choose participants'}
        detail={m => (memberPicker === 'payer' ? payer === m.id : ids.includes(m.id)) ? 'Selected' : ''}
        close={() => setMemberPicker(undefined)} select={m => {
          if (memberPicker === 'payer') { selectPayer(m.id); setMemberPicker(undefined); }
          else { dirty(); setIds(toggle(ids, m.id)); }
        }} />}
      <View style={styles.wrap}>{[false, true].map(mode => <Choice key={String(mode)} label={mode ? 'Custom amounts' : 'Equally'}
        active={custom === mode} press={() => { dirty(); setCustom(mode); }} />)}</View>
      <View style={styles.panel}>
        {parts.map(part => <View key={part.id} style={styles.split}>
          <Text style={[styles.rowTitle, styles.grow]}>{name(part.id)}</Text>
          {custom ? <TextInput accessibilityLabel={name(part.id) + ' share in rupees'} keyboardType="decimal-pad"
            style={[styles.input, { width: '48%' }]} value={values[part.id] ?? ''} placeholder="₹0" placeholderTextColor={colors.muted}
            onFocus={onFocus} onChangeText={v => { dirty(); setValues({ ...values, [part.id]: v }); }} /> :
            <Text style={styles.amount}>{money(part.paise)}</Text>}
        </View>)}
        <Text accessibilityLiveRegion="polite" style={styles.accent}>{!parts.length ? 'Select a participant.' :
          left ? money(Math.abs(left)) + (left > 0 ? ' left to assign' : ' over the bill') :
          parts.some(p => !p.paise) ? 'Each selected member needs a positive share.' :
          'Your share · ' + money(parts.find(p => p.id === 'me')?.paise ?? 0)}</Text>
      </View>
    </>}
    <Submit label={debt ? 'Record settlement' : 'Save group expense'} disabled={busy || invalid || choosing} press={submit} />
  </>;
}
