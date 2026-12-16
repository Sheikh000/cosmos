# Cosmos

Cosmos is an Android-only UPI expense ledger. All parsing, rules, and records are stored and processed on the device. The two build modes use separate Android package IDs and separate databases.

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

Select your phone when Expo prompts. The debug build runs the native SMS module and loads JavaScript from Metro. If Metro is already running locally, run `adb reverse tcp:8081 tcp:8081` and open **Cosmos SMS** on the phone. Keep Metro running during development. JavaScript edits reload through Metro, and Kotlin or manifest changes require a rebuild. A development session uses the USB connection for Metro. The release APK continues to bundle JavaScript and declares no internet permission.

If Linux detects the phone over USB but ADB lists no device, restart the SDK's ADB server with `adb kill-server` followed by `ADB_LIBUSB=1 adb start-server`, then check `adb devices -l` again.

## Test on-device

1. Install the SMS build on your Android 12+ phone. Tap the gear, then open **Automation → Automatic SMS capture → Enable capture**. The installer and phone must allow Android's restricted SMS permissions.
2. Send a small UPI payment, open Home, and check the amount, date, payee, and reference. Try one payment when Cosmos is in the background.
3. In **Settings → Import past messages**, select the month and choose **Preview messages**. Grant SMS history access, review the scan, and apply it. Check the same month a second time to verify that replay does not add a duplicate.
4. Use the center **+** to record a transaction with a payee, amount, category, and optional notes. Use **I owe money** in Friends to log an amount owed separately from spending. **Settings → Custom transaction types → Add custom type** creates a reusable label with an existing accounting treatment. Under **Notes and more**, turn on **Remember payee category** to save a rule. Check **Settings → Payee rules** to change or remove it. Verify that existing payments keep their categories.
5. Test a missed alert with **+ → Paste payment message → Read message**. Correct the fields if needed. Eligible new formats can be remembered. A month scan can try the saved format on past messages.

## Friends, edits, and CSV

Open **Friends → Add friend** to save someone before recording a payment. Choose **Split with friends** on a new expense or **Split expense** on a completed payment. Select friends, then tap **Continue**. Choose equal shares or enter a custom amount per friend. Equal splits distribute any remaining paise starting with your share. The transaction keeps the full bank amount, spending totals include your share, and Friends shows how much each friend owes. Use **I lent money** when someone owes you or **I owe money** when you owe them. On a person's page, **Settle up** starts with the net amount due. Enter a smaller amount for a partial repayment. A completed bank transaction can also be marked as a repayment from its details.

Use **Linked accounts → Merge friends** on the profile you want to keep. A merge groups histories by friend ID. Unlinking restores the separate profile, including accounts linked under it. Repayments recorded after merging remain with the profile used to record them. **Move transactions** reassigns selected loans, repayments or shares without moving money between banks. If a name matches an existing profile, choose **Create separate friend** to keep two balances. A nickname or short ID distinguishes the two in pickers. Legacy transactions already combined under a single name stay together until you move them.

Open a friend to search loans, shared expenses and repayments. The balance under each amount includes all activity through that transaction, even when filtering. **Edit profile** lets you change a name, add a searchable nickname, archive or restore a friend. Renaming keeps the same ID and history. Add an old payment name as a linked account if you want future matches. Archived balances remain in totals.

**Set reminder** shows a due date in Friends until settled or cleared. **Add to calendar** opens an editable event at 10 AM local time. Save it and choose alerts in your calendar. Calendar events are independent of Cosmos. **Share balance** previews a message before opening WhatsApp or the system share sheet.

Open an eligible completed UPI payment to review a suggested friend, or use **Match a friend**. Suggestions use saved identifiers, linked UPI IDs, exact names and previous shared bills. Repayments require a sufficient balance in the correct direction. Review the proposed loan, repayment or split before saving. **Remember match** saves a suggestion only. Remove it in **Linked accounts**. CSV exports include profiles, reminders and remembered matches.

Home shows **Uncategorized UPI** for completed, uncategorized expenses and income from SMS or pasted messages in the selected month.

Open a transaction to read its payment details and shares. Choose **Edit details** to change its amount, date, name, or tags, or to delete it. The latest edit or deletion can be undone from the temporary confirmation above the bottom navigation. Deleted entries are omitted from the ledger and CSV, and SMS re-scans remember which alerts were already seen.

Home shows expenses for the selected month and all outstanding amounts to collect or pay. Tap **People · All time** to see the amounts by person.

Use **Settings → Your data** to export all months or to import a Cosmos CSV through Android's local file picker. Import previews new entries, duplicates, and unreadable rows before applying changes. It adds entries without replacing the existing ledger and includes loans, repayments, categories, and notes. For an edited CSV, keep the original column headings and ISO dates (YYYY-MM-DD). Older Cosmos CSVs with Date, Amount INR and Direction remain importable, including one-friend splits. Keep the friend and match rows, Friend ID, Share IDs and Parent ID columns together when editing an export. Share IDs follow the order of shares. Existing local profiles and saved matches take precedence. New IDs stay separate even when names match. Older rows with ambiguous or missing friend references are skipped and counted in the preview. Learned formats and category rules stay on the device. To retain all app data, install updates over the same variant signed with the same key. Uninstalling or clearing app storage erases the local ledger.

## Usability checks on Android

- In **Settings → Theme**, try Light and Dark, restart Cosmos, and check the selection persists. Choose System and switch the phone theme.
- Enable TalkBack. Move through the tabs, open a split transaction, and check that the amount and personal share are announced. Use **Insights → Explore days** to navigate the chart without tapping a point.
- Increase font size and display size. Check the Activity and People filters, Settings rows, and save buttons with the keyboard open.
- Enable Android's reduced motion and high contrast options. Check tab changes, month selection, the total after an edit, and Settings disclosures.
- Change a transaction and press Back. Try **Keep editing**, then **Discard**. Confirm a deletion and use **Undo** to restore it.
- On the manual build, check that SMS permission and inbox import controls are absent.

## Checks

Run `npm run typecheck` and `npm run lint` for the React Native UI. The Kotlin smoke fixture in `tests/ParserSmoke.kt` can be compiled alongside `UpiParser.kt` and run on the JVM. It covers synthetic bank variants, failed alerts, reversals, and nonpayment messages. Test captures on the actual phone before relying on any bank's coverage.
