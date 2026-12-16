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
  [person.nickname, person.fullName, ...person.aliases.map(alias => alias.fullName), ...namesOf(person)].some(label => keyOf(label).includes(keyOf(query)));
export const ownsName = (person: PersonBalance, name: string) =>
  namesOf(person).some(value => keyOf(value) === keyOf(name));

export function FriendPicker({ people, value, select, create }: {
  people: PersonBalance[]; value: string; select: (name: string) => void; create: (name: string) => void;
}) {
  const { styles, colors } = useTheme();
  const name = value.trim().replace(/\s+/g, ' ');
  const existing = people.find(item => ownsName(item, name));
  const ambiguous = people.some(item => hasFullName(item, name));
  const choices = people.filter(item => !item.archived && matchesFriend(item, name));
  if (existing) return <Text style={[styles.small, styles.accent]}>Linked to {existing.name}{existing.archived ? ' · Archived' : ''}</Text>;
  return <>
    {ambiguous && <Text style={styles.small}>Choose the correct profile below. Restore archived friends first.</Text>}
    {!!name && !ambiguous && <Pressable accessibilityRole="button" style={styles.button} onPress={() => create(name)}>
      <Icon name="account-plus-outline" color={colors.accent} size={20} />
      <Text style={[styles.buttonText, styles.accent, styles.grow]}>Create friend “{name}”</Text>
    </Pressable>}
    <View style={styles.wrap}>
      {choices.slice(0, 6).map(item => <Pressable key={item.id} accessibilityRole="button"
        style={styles.chip} onPress={() => select(item.name)}>
        <Text style={styles.body}>{item.name}</Text>
      </Pressable>)}
    </View>
  </>;
}
