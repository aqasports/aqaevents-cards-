# AQA Swim (members app, React Native + Expo + TypeScript)

Mobile app (Android + iOS) for AQA swim club members: adult swimmers and parents of child swimmers.
Built from the same design kit as the coach app (`coach-mobile/`).

## Status

Phase 0: app shell, design kit, translations (fr, en, ar) and the AQA store early-access screen.
Progress, sign-in, push notifications, group requests, news and chat arrive in later phases.

## Rules this app follows

1. **No polling**: no `setInterval` or timers that call the server. Data refreshes on app foreground,
   pull-to-refresh or an incoming push notification.
2. **Trilingual with RTL**: every string lives in `src/i18n/translations.ts` with the same keys in
   fr, en and ar (checked by `src/__tests__/members-mobile-i18n.test.ts` at the repository root).
   Arabic switches the layout to right-to-left. Digits are always 0-9.
3. **Accessible by default**: 48dp touch targets, screen-reader labels and contrast-checked colours
   from `src/theme/tokens.ts`.

## Getting started

```bash
cd members-mobile
npm install
npx expo start
```

Before the first EAS build, link the app to its own Expo project with `eas init`.

## Building for Android and iOS (EAS Build)

```bash
eas build --profile preview --platform all
eas build --profile production --platform all
```
