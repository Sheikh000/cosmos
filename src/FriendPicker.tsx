import { useState } from 'react';
import { SearchSheet } from './SearchSheet';
import { ContactButton } from './ContactActions';
import { Pressable, Text, View } from 'react-native';
import { Icon } from './icons';
import type { PersonBalance } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

export const namesOf = (person: PersonBalance) => [person.name, ...person.aliases.map(alias => alias.name)];
export const hasFullName = (person: PersonBalance, name: string) =>
  [person.fullName, ...person.aliases.map(alias => alias.fullName)].some(value => keyOf(value) === keyOf(name));
export const ownsId = (person: PersonBalance, id: string | null) =>
  person.id === id || person.aliases.some(alias => alias.id === id);
export function selectedId(people: PersonBalance[], label: string) {
  const person = people.find(item => ownsName(item, label));
  return person?.aliases.find(alias => keyOf(alias.name) === keyOf(label))?.id ?? person?.id;
}
export const matchesFriend = (person: PersonBalance, query: string) =>
  [person.nickname, person.fullName, ...(person.previousNames ?? []), ...(person.contactNumbers ?? []), ...person.aliases.map(alias => alias.fullName), ...namesOf(person)].some(label => keyOf(label).includes(keyOf(query)));
export const ownsName = (person: PersonBalance, name: string) =>
  namesOf(person).some(value => keyOf(value) === keyOf(name));

export function FriendChoices({ people, query = '', select, detail, selected }: {
  people: PersonBalance[]; query?: string; select: (person: PersonBalance) => void;
  detail?: (person: PersonBalance) => string; selected?: string;
}) {
  const { styles } = useTheme();
  const [open, setOpen] = useState(false);
  const sorted = [...people].sort((a, b) => (b.entries[0]?.time ?? 0) - (a.entries[0]?.time ?? 0));
  const filtered = sorted.filter(p => matchesFriend(p, query));
  const recent = filtered.slice(0, 3);
  if (!people.length) return null;
  return <View style={styles.wrap}>
    {recent.map(p => <Pressable key={p.id} accessibilityRole="button" accessibilityState={{ selected: selected === p.id }}
      style={({ pressed }) => [styles.chip, selected === p.id && styles.chipSelected, pressed && styles.pressed]} onPress={() => select(p)}>
      <Text style={styles.buttonText}>{p.name}</Text>
    </Pressable>)}
    {(people.length > 3 || !recent.length) && <Pressable accessibilityRole="button" style={styles.iconButton}
      onPress={() => setOpen(true)}><Text style={styles.accent}>View all ({people.length})</Text></Pressable>}
    {open && <SearchSheet items={sorted} title="Choose a friend" matches={matchesFriend} detail={detail ?? (p => p.nickname)}
      initial={filtered.length > 3 ? query : ''} close={() => setOpen(false)} select={person => { setOpen(false); select(person); }} />}
  </View>;
}

export function FriendPicker({ people, value, select, create }: {
  people: PersonBalance[]; value: string; select: (name: string, id?: string) => void; create: (name: string) => void;
}) {
  const { styles, colors } = useTheme();
  const name = value.trim().replace(/\s+/g, ' ');
  const existing = people.find(item => ownsName(item, name));
  const ambiguous = people.some(item => hasFullName(item, name));
  const choices = people.filter(item => !item.archived);
  if (existing) return <Text style={[styles.small, styles.accent]}>Linked to {existing.name}{existing.archived ? ' · Archived' : ''}</Text>;
  return <>
    {ambiguous && <Text style={styles.small}>Choose the correct profile below. Restore archived friends first.</Text>}
    <FriendChoices people={choices} query={name} select={p => select(p.name, p.id)} />
    <ContactButton selected={p => select(p.name, p.id)} />
    {!!name && !ambiguous && <Pressable accessibilityRole="button" style={styles.button} onPress={() => create(name)}>
      <Icon name="account-plus-outline" color={colors.accent} size={20} />
      <Text style={[styles.buttonText, styles.accent, styles.grow]}>Create friend “{name}”</Text>
    </Pressable>}
  </>;
}
