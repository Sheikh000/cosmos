import { createContext, useContext, useState } from 'react';
import { Alert, Keyboard, Linking, Modal, PermissionsAndroid, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ledger, type ContactPreview, type FriendIdentity, type PersonBalance } from './ledger';
import { Icon } from './icons';
import { useTheme } from './theme';
import { keyOf } from './spending';
import { SearchSheet } from './SearchSheet';

interface Request {
  owner?: PersonBalance;
  selected?: (person: FriendIdentity) => void;
}
interface Actions {
  choose: (request: Request) => void;
  unlink: (person: PersonBalance) => void;
  allow: () => void;
  allowed: boolean;
  busy: boolean;
}
export const ContactContext = createContext<Actions | null>(null);

export function ContactButton({ owner, selected, primary }: Request & { primary?: boolean }) {
  const { styles, colors } = useTheme();
  const actions = useContext(ContactContext)!;
  const title = owner ? owner.contactNumber ? 'Change contact' : 'Link contact' : 'Choose from contacts';
  return <Pressable accessibilityRole="button" disabled={actions.busy} onPress={() => actions.choose({ owner, selected })}
    style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed]}>
    <Icon name="account-box-outline" color={primary ? colors.accentText : colors.accent} size={20} />
    <Text style={[styles.buttonText, primary ? styles.primaryText : styles.accent]}>{title}</Text>
  </Pressable>;
}

export function ContactControls({ person }: { person: PersonBalance }) {
  const { styles } = useTheme();
  const actions = useContext(ContactContext)!;
  return <>
    {!!person.contactNumber && <>
      <Text style={styles.small}>{person.contactNumber} · {person.contactMissing ? 'Contact unavailable. Relink to update.' :
        actions.allowed ? 'Name updates from Contacts' : 'Using saved name'}</Text>
      {!actions.allowed && <Pressable accessibilityRole="button" style={styles.button} disabled={actions.busy} onPress={actions.allow}>
        <Text style={styles.accent}>Enable automatic name updates</Text>
      </Pressable>}
    </>}
    <View style={styles.wrap}>
      <ContactButton owner={person} />
      {!!person.contactNumber && <Pressable accessibilityRole="button" disabled={actions.busy} style={styles.button}
        onPress={() => actions.unlink(person)}><Text style={styles.buttonText}>Unlink contact</Text></Pressable>}
    </View>
  </>;
}

interface Review extends Request { phone: ContactPreview }

export function useContacts({ people, busy, run, refresh, allowed, open }: {
  people: PersonBalance[]; busy: boolean; run: (task: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>; allowed: boolean; open: (id: string) => void;
}) {
  const [review, setReview] = useState<Review>();
  function allow() {
    void run(async () => {
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
        title: 'Keep linked names up to date?',
        message: 'Android grants access to contacts. Cosmos looks up only linked numbers on this phone. You can continue with saved names instead.',
        buttonPositive: 'Continue', buttonNegative: 'Keep saved names',
      });
      if (result === 'granted') { await ledger.refreshContacts(); await refresh(); }
      else if (result === 'never_ask_again') Alert.alert('Contact access is off', 'Enable Contacts in Android settings to refresh saved names.', [
        { text: 'Cancel' }, { text: 'Open settings', onPress: () => { void Linking.openSettings(); } },
      ]);
    });
  }
  function choose(request: Request) {
    Keyboard.dismiss();
    void run(async () => {
      const phone = await ledger.pickContact().catch(() => {
        Alert.alert('Could not open this contact', 'Try a contact with a saved phone number or create a friend manually.');
        return null;
      });
      if (phone) setReview({ phone, ...request });
    });
  }
  function unlink(person: PersonBalance) {
    Alert.alert('Unlink contact?', 'Keep the current name, balances and history. The phone contact stays unchanged.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Unlink', onPress: () => { void run(async () => {
        await ledger.unlinkContact(person.id);
        await refresh();
      }); } },
    ]);
  }
  function cancel() {
    setReview(undefined);
    void ledger.discardContact();
  }
  function confirm(id: string, reuse?: PersonBalance) {
    if (!review) return;
    void run(async () => {
      try {
        const saved = reuse ?? await ledger.linkContact(review.phone.token, id);
        if (reuse) await ledger.discardContact();
        await refresh();
        if (review.selected) review.selected(saved);
        else open(saved.id);
      } finally { setReview(undefined); }
    });
  }
  return { actions: { choose, unlink, allow, allowed, busy }, review: review &&
    <ContactReview review={review} people={people} busy={busy} confirm={confirm} cancel={cancel} /> };
}

function ContactReview({ review, people, busy, confirm, cancel }: {
  review: Review; people: PersonBalance[]; busy: boolean;
  confirm: (id: string, reuse?: PersonBalance) => void; cancel: () => void;
}) {
  const { styles, reduceMotion } = useTheme();
  const { phone, owner } = review;
  const existing = people.find(p => p.id === phone.existing);
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState(owner);
  const candidates = people.filter(p => !p.contactNumber && !p.archived);
  const similar = candidates.filter(p => keyOf(p.fullName) === keyOf(phone.name));
  const conflict = existing && existing.id !== owner?.id;
  function action(label: string, press: () => void, primary = false) {
    return <Pressable accessibilityRole="button" disabled={busy} onPress={press}
      style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed]}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>;
  }
  return <Modal animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => { if (!busy) cancel(); }}>
    <SafeAreaProvider><SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.heading} accessibilityRole="header">Confirm contact</Text>
        <View style={styles.panel}><Text style={styles.heading}>{phone.name}</Text><Text style={styles.body}>{phone.number}</Text></View>
        {conflict ? <>
          <Text style={styles.body}>Already linked to {existing.name}.{owner ? ' To combine histories, open that profile and use Linked accounts → Merge friends.' : ''}</Text>
          {existing.archived && <Text style={styles.small}>Restore this profile in Friends before using it.</Text>}
          {(!existing.archived || !review.selected) && action(review.selected ? 'Use ' + existing.name : 'Open ' + existing.name,
            () => confirm(existing.id, existing), true)}
        </> : target ? <>
          <Text style={styles.body}>Use this contact’s name for {target.name}? Balances, groups and payment history stay with the same profile.</Text>
          {action(target.contactNumber ? 'Update link' : 'Link contact', () => confirm(target.id), true)}
          {!owner && action('Choose another profile', () => setTarget(undefined))}
        </> : <>
          {!!similar.length && <Text style={styles.body}>A friend already has this name. Choose their profile to keep its history.</Text>}
          {similar.slice(0, 3).map(p => <View key={p.id}>{action('Link to ' + p.name, () => setTarget(p))}</View>)}
          {!!candidates.length && action('Link to an existing friend', () => setChoosing(true))}
          {action(similar.length ? 'Create separate friend' : 'Create friend', () => confirm(''), !similar.length)}
        </>}
        <Text style={styles.small}>Only this selection is saved on this phone. No payment is recorded. Automatic name updates require Contacts access.</Text>
        {action('Cancel', cancel)}
      </ScrollView>
      {choosing && <SearchSheet items={candidates} title="Link to a friend" close={() => setChoosing(false)}
        select={p => { setTarget(p); setChoosing(false); }} />}
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}
