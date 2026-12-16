import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import BottomSheet, { BottomSheetBackdrop, BottomSheetFlatList, BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './icons';
import { useTheme } from './theme';
import { keyOf } from './spending';

export function SearchSheet<T extends { id: string; name: string }>({ items, title, select, close, matches, detail, initial = '', empty }: {
  items: T[]; title: string; select: (row: T) => void; close: () => void;
  matches?: (row: T, query: string) => boolean; detail?: (row: T) => string; initial?: string; empty?: string;
}) {
  const { styles, colors, reduceMotion, screenReader } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState(initial);
  const rows = items.filter(item => matches ? matches(item, query) : keyOf(item.name).includes(keyOf(query)));
  return <Modal transparent onRequestClose={close} animationType="none">
    <GestureHandlerRootView style={styles.grow}>
      <BottomSheet index={0} snapPoints={['88%']} enableDynamicSizing={false} enablePanDownToClose onClose={close}
        animateOnMount={!reduceMotion && !screenReader} android_keyboardInputMode="adjustResize"
        backgroundStyle={{ backgroundColor: colors.surface }} handleIndicatorStyle={{ backgroundColor: colors.muted }}
        backdropComponent={props => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />}>
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close list" style={styles.iconButton} onPress={close}>
            <Icon name="close" color={colors.text} size={22} />
          </Pressable>
        </View>
        <BottomSheetTextInput accessibilityLabel="Search list" value={query} onChangeText={setQuery} placeholder="Search"
          placeholderTextColor={colors.muted} style={[styles.input, { marginHorizontal: 16 }]} />
        <BottomSheetFlatList<T> data={rows} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 24 }]}
          ListEmptyComponent={<Text style={styles.body}>{query ? 'No matches. Try another search.' : empty ?? 'No friends available.'}</Text>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => select(item)}
            style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
            <Text style={[styles.rowTitle, styles.grow]}>{item.name}</Text>
            {!!detail?.(item) && <Text style={styles.small}>{detail(item)}</Text>}
            <Icon name="chevron-right" size={19} color={colors.muted} />
          </Pressable>} />
      </BottomSheet>
    </GestureHandlerRootView>
  </Modal>;
}
