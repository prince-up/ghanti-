# Ghanti on your phone (Expo Go)

Uses Expo SDK 58. Needs Node.js 22.13 or newer and the Expo Go app on the phone.

First start the web app (`npm run dev` in the `web` folder) and leave it running. Then, in a second Terminal:

```
cd mobile
npm install
npm start
```

Keep the phone and the computer on the same Wi-Fi, then scan the QR code:

- **Android:** scan it from inside Expo Go.
- **iPhone:** first run `npx expo login` on the computer and sign in to Expo Go with the same account. Then scan it with the Camera app.

If the app says it cannot reach Ghanti, check that the web app is running and that the computer's firewall allows Node.js. `--tunnel` does not carry the web app, so use the same Wi-Fi, or put the web app online and start with its address:

```
EXPO_PUBLIC_GHANTI_URL=https://your-site.example npm start
```
