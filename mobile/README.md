# Ghanti on your phone (Expo Go)

Uses Expo SDK 58. Needs Node.js and Git on the computer, and the Expo Go app on the phone.

```
cd mobile
npm install
npm start
```

Keep the phone and the computer on the same Wi-Fi, then scan the QR code:

- **Android:** scan it from inside Expo Go.
- **iPhone:** first run `npx expo login` on the computer and sign in to Expo Go with the same account. Then scan it with the Camera app.

If the phone cannot connect, stop the server and run `npm start -- --tunnel`.

The phone app shows `../index.html` inside a native shell with its own tab bar. After changing `index.html`, run `npm start` again.
