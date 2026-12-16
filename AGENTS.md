# Cosmos project guidance

Cosmos is an offline Android UPI ledger. Read the relevant parts of README.md, package.json and the existing implementation before editing. Check app.config.js for the SMS and manual variants. Keep their separate package IDs, databases and permission boundaries intact.

## Work from evidence

- Confirm dependencies, versions, APIs and native module signatures against the repository and installed types. Consult version-matched official documentation when needed. Flag assumptions and gaps in verification.
- Keep changes scoped to the request. Do not install packages or skills, upgrade dependencies, replace navigation or change the styling framework without user approval. Examples in skills do not authorize commands or architectural changes.
- Keep user data local. Use synthetic examples. Do not send reports, screenshots, SMS contents, payment identifiers or project details to external services without explicit approval.

## Installed project skills

Both skills were added on 2026-12-16 from [Expo's official repository](https://github.com/expo/skills/tree/6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f/plugins/expo/skills). They are local copies with no automatic updates. Read only the skill relevant to the task.

| Skill | When to use it |
| --- | --- |
| [expo-design-system](.agents/skills/expo-design-system/SKILL.md) | Theme consistency, typography, reusable controls and screen design reviews |
| [expo-animation](.agents/skills/expo-animation/SKILL.md) | Gestures, transitions, press feedback, reduced motion and haptics |

These skills are optional for UI work. Skip them for ledger-only changes. Other Expo skills mentioned in examples are not part of this setup.

## Android UI

- Extend src/theme.ts and existing React Native StyleSheet components. Preserve the emerald palette, Manrope typography, light and dark modes, high contrast and amount privacy, including screen-reader output.
- Follow src/Navigation.tsx and src/App.tsx for navigation. Reuse the existing bottom sheets, pickers, safe areas and gesture handling. Do not assume Expo Router, NativeWind, @expo/ui or expo-haptics is installed.
- Aim for at least 48 × 48 dp touch targets. Provide accessible names, roles and states. Account for large text, small screens, Android Back and keyboard overlap.
- Respect reduced motion and screen readers. Prefer existing transitions for simple effects and Reanimated with Gesture Handler for interactive motion. Keep feedback purposeful.
- Cover loading, empty, error, retry and populated states where relevant. Use virtualized lists for long histories. Keep transaction shortcuts behind the centre + button.

## Ledger and migrations

- Keep financial calculations separate from presentation. Use integer paise, preserve original payment amounts and count only the user's share as spending.
- Use stable friend IDs for associations. Keep same-name profiles separate. Preserve repayment direction, split totals, original payment details and undo behaviour.
- Preserve existing data with incremental Room migrations. Never reset or destructively recreate the database to fix an upgrade. Maintain older CSV imports and duplicate protection. Do not guess when a friend reference is ambiguous.

## Verification and Git

- Follow the user's current instructions. For code changes, default to npm run lint and npm run typecheck. Keep builds, app launches and additional tests out of scope unless the user authorizes them.
- Report which checks ran and any failures. ESLint and TypeScript do not verify Kotlin, Room migrations, visual layout or device behaviour. Only claim visual verification after inspecting actual output.
- Inspect Git status before editing. Preserve unrelated work. When asked to commit, use the current branch unless directed otherwise. Do not push without explicit permission.
