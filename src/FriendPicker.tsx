import { Pressable, Text, View } from 'react-native';
import { Icon } from './icons';
import type { PersonBalance } from './ledger';
import { keyOf } from './spending';
import { useTheme } from './theme';

export const namesOf = (person: PersonBalance) => [person.name, ...person.aliases.map(alias => alias.name)];
export const matchesFriend = (person: PersonBalance, query: string) =>
  [person.nickname, ...namesOf(person)].some(label => keyOf(label).includes(keyOf(query)));
export const ownsName = (person: PersonBalance, name: string) =>
  namesOf(person).some(value => keyOf(value) === keyOf(name));

export function FriendPicker({ people, value, select, create }: {
  people: PersonBalance[]; value: string; select: (name: string) => void; create: (name: string) => void;
}) {
  const { styles, colors } = useTheme();
  const name = value.trim().replace(/\s+/g, ' ');
  const existing = people.find(item => ownsName(item, name));
  const choices = people.filter(item => !item.archived && matchesFriend(item, name));
  if (existing) return <Text style={[styles.small, styles.accent]}>Linked to {existing.name}{existing.archived ? ' · Archived' : ''}</Text>;
  return <>
    {!!name && <Pressable accessibilityRole="button" style={styles.button} onPress={() => create(name)}>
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
