import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

const INK = '#14175e';
const BUS = '#ffc21a';

// Online: set EXPO_PUBLIC_GHANTI_URL to the address of your site.
// At home: the web app runs on the same computer as Expo, so its address is worked out from there.
const computer = Constants.expoConfig?.hostUri?.split(':')[0];
const SERVER = (process.env.EXPO_PUBLIC_GHANTI_URL || (computer ? `http://${computer}:3000` : '')).replace(/\/+$/, '');

function Ghanti() {
  const web = useRef(null);
  const canGoBack = useRef(false);
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(!SERVER);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    async function handleMessage(event) {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg?.type === 'print' && msg.html) {
        const { uri } = await Print.printToFileAsync({ html: msg.html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: msg.title || 'Evidyalaya PDF', UTI: 'com.adobe.pdf' });
        } else {
          await Print.printAsync({ html: msg.html });
        }
      }
    } catch {}
  }

  return () => sub.remove();
  }, []);

  async function handleMessage(event) {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg?.type === 'print' && msg.html) {
        const { uri } = await Print.printToFileAsync({ html: msg.html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: msg.title || 'Evidyalaya PDF', UTI: 'com.adobe.pdf' });
        } else {
          await Print.printAsync({ html: msg.html });
        }
      }
    } catch {}
  }

  return (
    <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar style="light" />
      {failed ? (
        <View style={styles.off}>
          <Text style={styles.title}>Cannot reach Evidyalaya</Text>
          <Text style={styles.text}>
            {SERVER
              ? `Start the web app on your computer (npm run dev in the web folder) and keep both on the same Wi-Fi. Tried ${SERVER}`
              : 'Set EXPO_PUBLIC_GHANTI_URL to the address of your site.'}
          </Text>
          {SERVER ? (
            <Pressable style={styles.button} onPress={() => setFailed(false)} accessibilityRole="button">
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <WebView
          ref={web}
          style={styles.web}
          source={{ uri: `${SERVER}/#app` }}
          // Lets the page know it is inside the phone app and supports native PDF print/share.
          onMessage={handleMessage}
          allowsBackForwardNavigationGestures
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
          onNavigationStateChange={(n) => (canGoBack.current = n.canGoBack)}
          onError={() => setFailed(true)}
          onContentProcessDidTerminate={() => web.current?.reload()}
          onShouldStartLoadWithRequest={(r) => {
            if (r.url === SERVER || r.url.startsWith(`${SERVER}/`) || r.url.startsWith('about:')) return true;
            Linking.openURL(r.url).catch(() => {});
            return false;
          }}
        />
      )}
    </View>
  );
}

export default function App() {
  async function handleMessage(event) {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg?.type === 'print' && msg.html) {
        const { uri } = await Print.printToFileAsync({ html: msg.html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: msg.title || 'Evidyalaya PDF', UTI: 'com.adobe.pdf' });
        } else {
          await Print.printAsync({ html: msg.html });
        }
      }
    } catch {}
  }

  return (
    <SafeAreaProvider>
      <Ghanti />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: INK },
  web: { flex: 1, backgroundColor: BUS },
  off: { flex: 1, backgroundColor: BUS, padding: 28, justifyContent: 'center' },
  title: { color: INK, fontSize: 30, fontWeight: '800' },
  text: { color: INK, fontSize: 17, lineHeight: 25, marginTop: 12 },
  button: { backgroundColor: INK, minHeight: 50, marginTop: 24, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
});
