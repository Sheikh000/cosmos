# Cosmos

Cosmos is an Android-only UPI expense ledger. SMS parsing, rules and private device ledger records stay on the device. The two build modes use separate Android package IDs and separate databases.

## Optional debug pilot

A fresh debug install offers **Sign in**, **Create account** and **Continue offline**. Existing ledgers open Home. Use **Settings → Pilot → Cosmos account** to join later. Only member accounts can sign in on Android. The owner manages pilot requests in a [separate web dashboard](backend/README.md#web-administration). Use synthetic details only. Release builds remain offline.

Signed-in debug users can save private pilot identities in **Friends → Add friend** and manage discovery or review matches under **Cosmos friends**. See the [synthetic pilot walkthrough](backend/README.md#friends-pilot). The private device ledger stays separate.

In the signed-in debug pilot, open **+** to record money lent or borrowed. Choose **Record on this phone only** for a local entry. A Cosmos member loan is visible to both accounts. A Cosmos guest loan syncs to your account only. Linking a guest shares only the earlier loans you select. Check the resulting balance before confirming. Open **Friends** to view history or retry pending loans. Sync before signing out, which discards pending entries on this device.

## Home and adding payments

Swipe horizontally on the spending card or use the month arrows. Tap the spending total for Insights. **Set monthly budget** saves a limit for just the selected month. The progress bar uses personal spending, including your portion of shared bills. Tap the budget again to edit or remove it.

The eye button masks displayed amounts across tabs and hides budget controls. Editing existing amounts requires showing them again. This is a display preference. Text you enter, notes and exports may still contain amounts. Privacy and monthly limits are saved locally for each app variant and are separate from CSV data.

Tap **+** for expense, income, lending, borrowing, split bills, settlement, transfers or pasted SMS. **Split bill** starts with the full amount and requires participants. **Settle up** lists outstanding balances and opens a prefilled repayment for review.

## Build for a phone

Use Node.js, Java 17, Android SDK 36, and the Android NDK requested by Expo's generated project.

```sh
npm ci
COSMOS_SMS=1 npm run prebuild:android -- --clean
cd android
COSMOS_SMS=1 NODE_ENV=production ./gradlew :app:assembleRelease
```

The APK is generated at `android/app/build/outputs/apk/release/app-release.apk`. Expo's default release configuration uses a development signing key. Use it for private testing. Configure your own release signing before distributing to others outside the test group.

To build the manual entry and paste version, run the same commands without `COSMOS_SMS=1`. Regenerate with `--clean` when switching modes. Release APKs bundle JavaScript and work without Metro or an internet connection.

## Develop over USB

Enable USB debugging on the phone, unlock it, and accept the computer's debugging prompt. `adb devices -l` should list the phone as `device`. Then run from the project root:

```sh
COSMOS_SMS=1 npm run prebuild:android
yarn android
```

Select your phone when Expo prompts. The debug build runs the native SMS module and loads JavaScript from Metro. If Metro is already running locally, run `adb reverse tcp:8081 tcp:8081` and open **Cosmos** on the phone. Both variants use this name. The SMS build has **Settings → SMS & Automation**. Keep Metro running during development. JavaScript edits reload through Metro, and Kotlin or manifest changes require a rebuild. A development session uses the USB connection for Metro. The release APK continues to bundle JavaScript and declares no internet permission.

If Linux detects the phone over USB but ADB lists no device, restart the SDK's ADB server with `adb kill-server` followed by `ADB_LIBUSB=1 adb start-server`, then check `adb devices -l` again.

## Test on-device

1. Install the SMS build on your Android 12+ phone. Tap the gear, then turn on **SMS & Automation → Automatic SMS capture**. The installer and phone must allow Android's restricted SMS permissions. Use **SMS permissions** to manage Android access.
2. Send a small UPI payment, open Home, and check the amount, date, payee, and reference. Try one payment when Cosmos is in the background.
3. In **Settings → SMS & Automation → Sync transactions**, select the month and choose **Sync now**. Grant history access, deselect unwanted alerts and import the selection. Skipped alerts remain eligible for later scans. Check the last sync time and count. Turn automatic capture off and repeat the sync to verify that manual sync works independently and skips duplicates.
4. Use the center **+** to record a transaction with a payee, amount, category, and optional notes. Use **+ → Money taken** to record a loan you received separately from spending. **Settings → Custom transaction types → Add custom type** creates a reusable label with an existing accounting treatment. Under **Notes and more**, turn on **Remember payee category** to save a rule. Check **Settings → Payee rules** to change or remove it. Verify that existing payments keep their categories.
5. Test a missed alert with **+ → Paste payment message → Read message**. Correct the fields if needed. Eligible new formats can be remembered. A month scan can try the saved format on past messages.

## Friends list

Tap **Direct balance & loans** for **Money given**, **Money taken**, the all-time breakdown and separate group totals. Use **Filters** beside search to change the list or sort order. Search includes settled friends in the All view. Use the centre **+** or open a friend’s profile to record lending or borrowing.

## Phone contacts and friend selection

Open **Friends → Add friend → Choose from contacts** and select a phone number. Review the selection, then create a friend or link an existing one. Use **Create manually** for someone outside your contacts. For an existing profile, open **Link contact**. Changing or unlinking the contact preserves the friend ID, balance, group memberships and payment history. If the contact or number is already linked, review the existing profile. Merging profiles is a separate, confirmed action.

On a linked profile, **Enable automatic name updates** requests Android Contacts access. Cosmos checks saved links locally when you open or return to the app, skipping open entry forms. Without permission it keeps the saved name. A missing contact or changed number leaves the last known name in place. Use **Change contact** to pick a replacement. Cosmos does not write to your phone contacts or import the address book.

Search by name, nickname or linked number. Short suggestions prioritise recent direct activity. Tap **View all** for a longer list. Contact selection keeps your entered amount. A unique Indian mobile number or linked UPI ID can suggest a profile when reviewing a payment. Review the person and amount before saving.

## Friends, edits, and CSV

Open **Friends → Add friend** to save someone before recording a payment. Choose **Split with friends** on a new expense or **Split expense** on a completed payment. Select friends, then tap **Continue**. Choose equal shares or enter a custom amount per friend. Equal splits distribute any remaining paise starting with your share. The transaction keeps the full bank amount, spending totals include your share, and Friends shows how much each friend needs to pay. In Friends, use **Money given** for a loan you gave or **Money taken** for a loan you received. On a person's page, **Settle up** starts with the net amount due. Enter a smaller amount for a partial repayment. A completed bank transaction can also be marked as a repayment from its details.

Use **Linked accounts → Merge friends** on the profile you want to keep. A merge groups histories by friend ID. Unlinking restores the separate profile, including accounts linked under it. Repayments recorded after merging remain with the profile used to record them. **Move transactions** reassigns selected loans, repayments or shares without moving money between banks. If a name matches an existing profile, choose **Create separate friend** to keep two balances. A nickname or short ID distinguishes the two in pickers. Legacy transactions already combined under a single name stay together until you move them.

Open a friend to search loans, shared expenses and repayments. The balance under each amount includes all activity through that transaction, even when filtering. **Edit profile** lets you change a name, add a searchable nickname, archive or restore a friend. Renaming keeps the same ID and history. Add an old payment name as a linked account if you want future matches. Archived balances remain in totals.

**Set reminder** shows a due date in Friends until settled or cleared. **Add to calendar** opens an editable event at 10 AM local time. Save it and choose alerts in your calendar. Calendar events are independent of Cosmos. **Share balance** previews a message before opening WhatsApp or the system share sheet.

Open an eligible completed UPI payment to review a suggested friend, or use **Match a friend**. Suggestions use saved identifiers, linked UPI IDs, exact names and previous shared bills. Repayments require a sufficient balance in the correct direction. Review the proposed loan, repayment or split before saving. **Remember match** saves a suggestion only. Remove it in **Linked accounts**. CSV exports include profiles, reminders and remembered matches.

Home shows **Uncategorized UPI** for completed, uncategorized expenses and income from SMS or pasted messages in the selected month.

Open a transaction to read its payment details and shares. Choose **Edit details** to change its amount, date, name, or tags, or to delete it. The latest edit or deletion can be undone from the temporary confirmation above the bottom navigation. Deleted entries are omitted from the ledger and CSV, and SMS re-scans remember which alerts were already seen.

Home shows expenses for the selected month and all outstanding amounts to collect or pay. Tap **People · All time** to see the amounts by person.

Use **Settings → Your data** to export all months or to import a Cosmos CSV through Android's local file picker. Import previews new entries, duplicates, and unreadable rows before applying changes. It adds entries without replacing the existing ledger and includes loans, repayments, categories, and notes. For an edited CSV, keep the original column headings and ISO dates (YYYY-MM-DD). Older Cosmos CSVs with Date, Amount INR and Direction remain importable, including one-friend splits. Keep the friend and match rows, Friend ID, Share IDs and Parent ID columns together when editing an export. Share IDs follow the order of shares. Existing local profiles and saved matches take precedence. New IDs stay separate even when names match. Older rows with ambiguous or missing friend references are skipped and counted in the preview. Learned formats and category rules stay on the device. To retain all app data, install updates over the same variant signed with the same key. Uninstalling or clearing app storage erases the local ledger.

## Monthly expenses and recently deleted

Open a completed, unshared expense with a payee and choose **⋮ → Remind me monthly**. The first due date is one month after that payment. Short months use the last available day. Home shows a shortcut when a payment is due. See all reminders in **Settings → Monthly reminders**.

Choose an existing payment or confirm a new expense dated today. Suggestions include unshared expenses of the same amount within seven days of the due date or paid today. Check the payee before linking. Skipping or stopping a reminder leaves recorded payments unchanged. Automatic SMS capture works independently.

**Settings → Recently deleted** offers 30 days to restore transactions deleted since the upgrade. Permanent deletion closes recovery immediately. Cosmos retains payment records for duplicate protection. Older deletions and undone additions do not enter recovery.

## Offline Groups

Open **Friends → Groups → New group**. You’re included automatically. Select existing friends or type a new name and tap **Add**. Open the member balances in a group to add more people. All records stay on your device. Members receive no messages or updates.

In an open group, tap the **centre +** for a group expense. Choose one payer, enter the bill and select who participated. The payer can be left out of the split. Equal splits allocate spare paise in member order, starting with you if you participated. For custom amounts, enter a positive amount for every selected person, including yourself if selected. The shares must add up to the bill.

If the payment is already in Cosmos, choose **Use an existing payment** to link an eligible unsplit payment from the month selected on Home. This also works for settlements involving you. A manually recorded group bill and a separate SMS payment are independent until linked. If you added the bill manually by mistake, expand the latest addition, undo it and record it again using the existing payment. Undo keeps the original bank record. A reversed linked payment is excluded from group totals.

Only your share counts toward spending, even when someone else paid. For a ₹900 dinner split equally among three, each share is ₹300. If you paid, the other two each need to pay you ₹300. Home and Insights include group balances, while friend profiles separate direct and group activity. Bills entirely between other members stay in the group history.

Tap a debt to record a full or partial settlement. This records a payment already made. Opposing debts between the same two people offset within that group. Cosmos does not redirect payments through other members. Expand a history item to see individual shares. Only the most recently added group record can be undone.

Both encrypted backups and CSV include groups. CSV keeps original transactions and group activity on separate rows. **Group amount INR** is the full bill or settlement. A linked payment also appears as the original transaction. Avoid adding those two columns together. Keep the group, friend and payment IDs, portions in paise, and row order intact when importing. Existing group IDs retain their local name and can gain new members. Known event IDs are skipped. Older CSV files still import.

## Offline backup and restore

In **Settings → Your data → Backup and restore**, choose **Create backup**. Confirm a password of at least 10 characters and save the encrypted `.cosmos` file with Android’s local file picker. Keep a copy outside the app and keep the password separately. Cosmos cannot reset it.

The backup includes groups, group members, expenses, settlements, the complete ledger, original and edited values, deleted records used for duplicate protection, friends and linked accounts, reminders, matches, categories, custom types, rules, learned payment formats, budgets, theme and amount visibility. Android permissions, calendar events and temporary undo actions stay outside the backup. The current format supports up to 16 MiB of unencrypted ledger data and requires the same Cosmos variant. This release accepts database versions 9 through 12. Version 12 adds monthly reminders and deletion recovery deadlines. Earlier backups restore without those features’ data. Phone contact lookup keys and selected numbers are excluded from CSV and backups. Saved profile names and existing payment details remain in exports. Restore clears device-specific contact links, so relink them afterwards. Restoring a version 9 backup replaces current groups with an empty group list.

Choose **Restore backup**, enter the password and select the file. Check the date and transaction counts before confirming. Restoring replaces all current records and preferences, including changes since that backup. Save a fresh backup first if you might need those changes. If a payment arrives during preview, preview the file again. Use CSV import to add entries while keeping the current ledger.

In **Activity → More filters → Person**, type a name and select a profile to include its linked accounts and split shares. Leave the name as text to search payees and senders too.

## Usability checks on Android

- In **Settings → Theme**, try Light and Dark, restart Cosmos, and check the selection persists. Choose System and switch the phone theme.
- Enable TalkBack. Move through the tabs, open a split transaction, and check that the amount and personal share are announced. Use **Insights → Explore days** to navigate the chart without tapping a point.
- Increase font size and display size. Check the Activity and People filters, Settings rows, and save buttons with the keyboard open.
- Enable Android's reduced motion and high contrast options. Check tab changes, month selection, the total after an edit, and Settings disclosures.
- Change a transaction and press Back. Try **Keep editing**, then **Discard**. Confirm a deletion and use **Undo** to restore it.
- On the manual build, check that SMS permission and inbox import controls are absent.

## Checks

Run `npm run typecheck` and `npm run lint` for the React Native UI. The Kotlin smoke fixture in `tests/ParserSmoke.kt` can be compiled alongside `UpiParser.kt` and run on the JVM. It covers synthetic bank variants, failed alerts, reversals, and nonpayment messages. Test captures on the actual phone before relying on any bank's coverage.
