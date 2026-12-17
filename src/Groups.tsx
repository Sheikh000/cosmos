import { useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { Icon } from './icons';
import type { ExpenseGroup, GroupDebt, GroupEvent } from './ledger';
import { groupBalance, groupName } from './groupMath';
import { useTheme } from './theme';

const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

export function Groups({ groups, create, open }: {
  groups: ExpenseGroup[]; create: () => void; open: (id: string) => void;
}) {
  const { styles, colors, money } = useTheme();
  return <>
    <View style={styles.split}>
      <Text accessibilityRole="header" style={styles.heading}>Your groups</Text>
      <Pressable accessibilityRole="button" style={[styles.iconButton, styles.iconLabel]} onPress={create}>
        <Icon name="plus" size={20} color={colors.accent} /><Text style={[styles.buttonText, styles.accent]}>New group</Text>
      </Pressable>
    </View>
    {!groups.length ? <View style={styles.emptyState}>
      <Text style={styles.rowTitle}>Sharing a trip or a flat?</Text>
      <Text style={styles.body}>Create a group to split bills with the same people. Everything stays on this phone.</Text>
    </View> : <View style={styles.recentList}>{groups.map((group, index) => {
      const { receive, pay } = groupBalance(group.debts);
      return <Pressable key={group.id} accessibilityRole="button" onPress={() => open(group.id)}
        style={({ pressed }) => [styles.entryMain, index > 0 && styles.recentDivider, pressed && styles.pressed]}>
        <View style={[styles.categoryBadge, { backgroundColor: colors.soft }]}><Icon name="account-group-outline" size={23} color={colors.accent} /></View>
        <View style={styles.grow}>
          <Text style={styles.rowTitle}>{group.name}</Text>
          <Text style={styles.small}>{group.members.length} members · Spent {money(group.total)}</Text>
          {!!receive && <Text style={styles.accent}>To receive {money(receive)}</Text>}
          {!!pay && <Text style={[styles.small, { color: colors.warning }]}>To pay {money(pay)}</Text>}
          {!pay && !receive && <Text style={styles.small}>You’re settled up</Text>}
        </View>
        <Icon name="chevron-right" size={22} color={colors.muted} />
      </Pressable>;
    })}</View>}
  </>;
}

export function GroupDetails({ group, back, settle, addMembers, remove, focus }: {
  group: ExpenseGroup; back: () => void; settle: (debt: GroupDebt) => void; addMembers: () => void;
  remove: (event: GroupEvent) => void; focus?: string;
}) {
  const { styles, colors, money } = useTheme();
  const [members, setMembers] = useState(false);
  const [expanded, setExpanded] = useState(focus);
  const name = (id: string) => groupName(group, id);
  const ordered = [...group.events].sort((a, b) => b.time - a.time);
  const focused = ordered.find(item => item.id === focus);
  const activity = focused ? [focused, ...ordered.filter(item => item !== focused)] : ordered;
  function eventRow(item: GroupEvent) {
    const open = expanded === item.id;
    const payment = item.recipient ? name(item.payer) + ' paid ' + (item.recipient === 'me' ? 'you' : name(item.recipient)) : name(item.payer) + ' paid';
    return <View style={styles.panel}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? undefined : item.id)}
        style={({ pressed }) => [styles.split, { minHeight: 48 }, pressed && styles.pressed]}>
        <View style={styles.grow}>
          <Text style={styles.rowTitle}>{item.title}</Text>
          <Text style={styles.small}>{payment} · {date.format(item.time)}</Text>
          {item.reversed && <Text style={styles.error}>Reversed · excluded</Text>}
        </View>
        <Text style={styles.amount}>{money(item.paise)}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open && <>
        {item.linked && <Text style={styles.small}>{['Linked payment', item.originalName, item.bank, item.reference].filter(Boolean).join(' · ')}</Text>}
        {Object.entries(item.shares).map(([id, value]) => <View key={id} style={styles.split}>
          <Text style={[styles.body, styles.grow]}>{name(id)}</Text><Text style={styles.amount}>{money(value)}</Text>
        </View>)}
        {group.events[0]?.id === item.id && <Pressable accessibilityRole="button" style={styles.button}
          onPress={() => Alert.alert('Undo the last addition?', item.linked ? 'The original payment stays in your ledger.' :
            'This removes the record and recalculates group balances.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Undo', style: 'destructive', onPress: () => remove(item) },
          ])}><Text style={styles.error}>Undo last addition</Text></Pressable>}
      </>}
    </View>;
  }
  return <FlatList contentContainerStyle={styles.page} data={activity} keyExtractor={item => item.id}
    renderItem={({ item }) => eventRow(item)} ListHeaderComponent={<View style={{ gap: 14 }}>
      <Pressable accessibilityRole="button" onPress={back} style={[styles.iconButton, styles.iconLabel, { alignSelf: 'flex-start' }]}>
        <Icon name="arrow-left" color={colors.accent} size={20} /><Text style={styles.accent}>Groups</Text>
      </Pressable>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.heading}>{group.name}</Text>
        <Text style={styles.small}>Total group spending</Text>
        <Text style={styles.spendingAmount} numberOfLines={1} adjustsFontSizeToFit>{money(group.total)}</Text>
        <View style={styles.split}><Text style={styles.body}>Your share</Text><Text style={styles.amount}>{money(group.mine)}</Text></View>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: members }} style={[styles.split, styles.recentDivider, { minHeight: 48 }]}
          onPress={() => setMembers(!members)}>
          <Text style={styles.accent}>{group.members.length} members · Net balances</Text>
          <Icon name={members ? 'chevron-up' : 'chevron-down'} color={colors.accent} size={20} />
        </Pressable>
        {members && <>
          {group.members.map(member => {
            const { net, pay, receive } = groupBalance(group.debts, member.id);
            return <View key={member.id} style={styles.split}>
              <Text style={[styles.body, styles.grow]}>{member.name}</Text>
              <Text style={styles.amount}>{!pay && !receive ? 'Settled' : net === 0 ? 'Net ' + money(0) :
                (net > 0 ? 'To receive ' : 'To pay ') + money(Math.abs(net))}</Text>
            </View>;
          })}
          <Pressable accessibilityRole="button" style={styles.button} onPress={addMembers}><Text style={styles.accent}>Add members</Text></Pressable>
        </>}
      </View>
      <Text style={styles.small}>Tap the centre + to add a group expense.</Text>
      {!!group.debts.length && <View style={styles.recentList}>
        {group.debts.map((debt, i) => <Pressable key={debt.from + ':' + debt.to} accessibilityRole="button" onPress={() => settle(debt)}
          style={({ pressed }) => [styles.entryMain, i > 0 && styles.recentDivider, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{name(debt.from)} {debt.from === 'me' ? 'need to pay' : 'needs to pay'} {debt.to === 'me' ? 'you' : name(debt.to)}</Text>
            <Text style={styles.amount}>{money(debt.paise)}</Text>
          </View><Text style={styles.accent}>Settle up</Text>
        </Pressable>)}
      </View>}
      <Text style={styles.heading} accessibilityRole="header">{focused ? 'Selected entry and history' : 'History'}</Text>
    </View>} ListEmptyComponent={<Text style={styles.body}>No expenses yet.</Text>} />;
}
