import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import page from './page';

const INK = '#14175e';
const BUS = '#ffc21a';
const HOST = 'https://ghanti.local/';
const SOURCE = { html: page, baseUrl: HOST };
const TABS = [
  { id: 'home', label: 'Home', hash: '#home' },
  { id: 'school', label: 'School app', hash: '#school-principal' },
  { id: 'panel', label: 'Owner panel', hash: '#panel' },
];

function Ghanti() {
  const web = useRef(null);
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('home');

  const go = useCallback((hash) => {
    web.current?.injectJavaScript(`window.ghantiGo && window.ghantiGo(${JSON.stringify(hash)}); true;`);
  }, []);

  // Android back button: return to Home first, then leave the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'home') return false;
      go('#home');
      return true;
    });
    return () => sub.remove();
  }, [tab, go]);

  return (
    <View style={[styles.app, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <WebView
        ref={web}
        style={styles.web}
        source={SOURCE}
        originWhitelist={['*']}
        domStorageEnabled
        bounces={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        onMessage={(e) => setTab(e.nativeEvent.data)}
        onContentProcessDidTerminate={() => web.current?.reload()}
        onShouldStartLoadWithRequest={(r) => {
          if (r.url.startsWith(HOST) || r.url.startsWith('about:') || r.url.startsWith('data:')) return true;
          Linking.openURL(r.url).catch(() => {});
          return false;
        }}
      />
      <View style={[styles.bar, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable
            key={t.id}
            style={[styles.tab, tab === t.id && styles.tabOn]}
            onPress={() => go(t.hash)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
          >
            <Text style={[styles.label, tab === t.id && styles.labelOn]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Ghanti />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: INK },
  web: { flex: 1, backgroundColor: BUS },
  bar: { flexDirection: 'row', backgroundColor: INK },
  tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', borderTopWidth: 4, borderTopColor: 'transparent' },
  tabOn: { borderTopColor: BUS },
  label: { color: '#fff', fontSize: 15, fontWeight: '600' },
  labelOn: { color: BUS, fontWeight: '800' },
});
