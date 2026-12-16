import { Image, Pressable, Text, View } from 'react-native';
import mark from '../assets/cosmos-mark.png';
import { Icon, type IconName } from './icons';
import { useTheme } from './theme';

const items = ['Home', 'Activity', 'Add', 'Friends', 'Insights'] as const;
export type Tab = Exclude<typeof items[number], 'Add'> | 'Settings';
const icons: Record<Exclude<Tab, 'Settings'>, IconName> = {
  Home: 'home-variant-outline', Activity: 'swap-vertical',
  Friends: 'account-group-outline', Insights: 'chart-line',
};

export function TopBar({ tab, onSettings, onBack }: {
  tab: Tab; onSettings: () => void; onBack: () => void;
}) {
  const { styles, colors, hidden, togglePrivacy } = useTheme();
  return <View style={styles.header}>
    <View style={styles.brand}>
      {tab === 'Home' && <Image source={mark} style={styles.brandMark} accessible={false} />}
      {tab === 'Settings' && <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}
        style={styles.iconButton}><Icon name="arrow-left" size={24} color={colors.text} /></Pressable>}
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={tab === 'Home' ? styles.wordmark : styles.pageTitle}>
        {tab === 'Home' ? 'Cosmos' : tab}
      </Text>
    </View>
    {tab !== 'Settings' && <View style={styles.iconLabel}>
      <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}
        style={styles.iconButton} onPress={togglePrivacy}>
        <Icon name={hidden ? 'eye-off-outline' : 'eye-outline'} size={23} color={colors.text} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings}
        style={({ pressed }) => [styles.iconButton, pressed && styles.navActive]}>
        <Icon name="cog-outline" size={24} color={colors.text} />
      </Pressable>
    </View>}
  </View>;
}

export function Navigation({ tab, onSelect, onAdd, onHeight }: {
  tab: Tab; onSelect: (tab: Tab) => void; onAdd: () => void; onHeight: (height: number) => void;
}) {
  const { styles, colors } = useTheme();
  return <View style={styles.navigation} onLayout={event => onHeight(event.nativeEvent.layout.height)}>
    {items.map(item => item === 'Add' ?
      <Pressable key={item} accessibilityRole="button" accessibilityLabel="Add transaction" onPress={onAdd}
        style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}>
        <Icon name="plus" size={30} color={colors.accentText} />
      </Pressable> :
      <Pressable key={item} accessibilityRole="tab" accessibilityLabel={item} accessibilityState={{ selected: item === tab }}
        onPress={() => onSelect(item)} style={({ pressed }) => [styles.navButton, item === tab && styles.navActive, pressed && styles.pressed]}>
        <Icon name={icons[item]} size={23} color={item === tab ? colors.accent : colors.muted} />
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.navText, item === tab && styles.accent]}>{item}</Text>
      </Pressable>)}
  </View>;
}
