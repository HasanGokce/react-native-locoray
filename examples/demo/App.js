import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { getTracker } from '@hasangokce/react-native-locoray';
import { controls } from './model.cjs';

const labels = { unconfigured: 'Kurulum bekleniyor', stopped: 'Takip durdu', starting: 'Takip başlıyor', tracking: 'Takip etkin', blocked: 'Takip bekliyor' };
const permissionLabel = value => ({ granted: 'İzin verildi', denied: 'İzin yok', notDetermined: 'Henüz sorulmadı' }[value] ?? 'Kontrol ediliyor');
function Action({ title, onPress, disabled, primary = false }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, primary && styles.primary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{title}</Text>
  </Pressable>;
}
export default function App() {
  const native = useRef(null);
  const alive = useRef(true);
  const pending = useRef(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState({ status: 'unconfigured', permissions: {}, locations: [], history: [] });
  const refresh = useCallback(async () => {
    if (!native.current) return;
    const tracker = native.current;
    const state = await tracker.getState();
    const permissions = await tracker.getPermissions();
    const locations = await tracker.getLocations(10);
    const history = await tracker.getHistory(12);
    if (alive.current) setSnapshot({ ...state, permissions, locations, history });
  }, []);
  const run = useCallback(async action => {
    if (pending.current || !native.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await action(native.current); await refresh(); }
    catch (failure) { if (alive.current) setError(String(failure.message ?? failure)); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }, [refresh]);
  useEffect(() => {
    alive.current = true;
    let lifecycle, location;
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') refresh().catch(failure => { if (alive.current) setError(failure.message); });
    });
    (async () => {
      try {
        const tracker = getTracker(); native.current = tracker;
        lifecycle = tracker.onLifecycle(() => refresh().catch(() => {}));
        location = tracker.onLocation(() => refresh().catch(() => {}));
        const state = await tracker.getState();
        // Opening the demo never starts a tracking session without a button press.
        if (state.status === 'unconfigured') await tracker.configure({ maxLocations: 1000, distanceFilter: 25 });
        await refresh();
      } catch (failure) {
        console.warn('[Locoray demo setup]', String(failure.message ?? failure));
        if (alive.current) setError(String(failure.message ?? failure));
      }
      finally { if (alive.current) setBusy(false); }
    })();
    return () => { alive.current = false; lifecycle?.remove(); location?.remove(); resume.remove(); };
  }, [refresh]);
  const available = controls(snapshot, busy);
  const ready = !busy && snapshot.status !== 'unconfigured';
  return <View style={styles.screen}>
    <StatusBar barStyle="light-content" />
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.heading}><Text style={styles.wordmark}>LOCORAY</Text><Text style={styles.byline}>BY YONOLABS · EXPERIMENTAL ALPHA</Text></View>
      <Text style={styles.title}>Konumun sende.{ '\n' }Kontrol de sende.</Text>
      <Text style={styles.intro}>Bu demo konumları yalnızca bu cihazda kaydeder. Sunucuya göndermez. Takibi istediğin zaman durdurabilir ve kayıtları silebilirsin.</Text>
      <View style={styles.card}>
        <View style={styles.statusRow}><View style={[styles.dot, snapshot.status === 'tracking' && styles.activeDot]} /><Text accessibilityLiveRegion="polite" style={styles.state}>{labels[snapshot.status] ?? snapshot.status}</Text></View>
        <Text style={styles.muted}>{busy ? 'İşlem sürüyor…' : 'Native servis durumu'}</Text>
        <View style={styles.actions}>
          <Action title="Takibi başlat" primary disabled={!available.start} onPress={() => run(tracker => tracker.start())} />
          <Action title="Takibi durdur" disabled={!available.stop} onPress={() => run(tracker => tracker.stop())} />
        </View>
      </View>
      {!!error && <View accessibilityRole="alert" style={styles.error}><Text style={styles.errorText}>{error}</Text><Text style={styles.muted}>Bu uygulama özel native build gerektirir; Expo Go ile çalışmaz.</Text></View>}
      <Text style={styles.section}>1 / İZİNLER</Text>
      <View style={styles.card}>
        <Text style={styles.rowLabel}>Bildirimler · {permissionLabel(snapshot.permissions.notifications)}</Text>
        <Text style={styles.muted}>Kurulum ve takip olayları native bildirim olarak gelir. İlk izin verilmeden önce oluşan olaylar geçmişte saklanır.</Text>
        <Action title="Bildirim izni iste" disabled={!ready} onPress={() => run(tracker => tracker.requestPermission('notifications'))} />
        <Text style={styles.rowLabel}>Konum · {permissionLabel(snapshot.permissions.location)}</Text>
        <Action title="Konum izni iste" disabled={!ready} onPress={() => run(tracker => tracker.requestPermission('location'))} />
        <Text style={styles.rowLabel}>Her zaman konum · {permissionLabel(snapshot.permissions.backgroundLocation)}</Text>
        <Text style={styles.muted}>Arka plan erişimini ayrı bir adımda değerlendir. Sistem izin ekranı veya uygulama ayarları açılabilir.</Text>
        <Action title="Arka plan konum izni iste" disabled={!ready || snapshot.permissions.location !== 'granted'} onPress={() => run(tracker => tracker.requestPermission('backgroundLocation'))} />
        <Action title="Uygulama ayarlarını aç" disabled={busy} onPress={() => Linking.openSettings()} />
      </View>
      <Text style={styles.section}>2 / CİHAZDAKİ KAYITLAR</Text>
      <View style={styles.card}>
        <Text style={styles.rowLabel}>Son {snapshot.locations.length} konum · en fazla 1.000 kayıt</Text>
        {snapshot.locations.length === 0 && <Text style={styles.muted}>Henüz konum yok. İzin verip takibi başlat; GPS için kısa süre beklemek gerekebilir.</Text>}
        {snapshot.locations.map(point => <View key={point.id} style={styles.entry}>
          <Text style={styles.coordinates}>{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</Text>
          <Text style={styles.muted}>±{Math.round(point.accuracy)} m · {new Date(point.timestamp).toLocaleTimeString()}</Text>
        </View>)}
        <Action title="Yenile" disabled={!ready} onPress={() => run(async () => {})} />
        <Action title="Cihazdaki konum kayıtlarını sil" disabled={!ready} onPress={() => run(tracker => tracker.clearLocations())} />
      </View>
      <Text style={styles.section}>3 / OLAY GEÇMİŞİ</Text>
      <View style={styles.card}>
        {snapshot.history.map(event => <View key={event.id} style={styles.entry}>
          <Text style={styles.event}>{event.type}</Text><Text style={styles.muted}>{event.code} · {new Date(event.timestamp).toLocaleTimeString()}</Text>
        </View>)}
        {snapshot.history.length === 0 && <Text style={styles.muted}>Olay geçmişi burada görünecek.</Text>}
      </View>
      <Text style={styles.footer}>{Platform.OS === 'android' ? 'Android takip bildiriminin Durdur aksiyonu uygulama arka plandayken de native çalışır.' : 'iOS yerel bildirimleri kullanır; Android tarzı kalıcı servis kartı yoktur.'} Zorla kapatma veya işletim sistemi sonlandırması sonrası çalışma garantisi yoktur. Demo test amaçlıdır.</Text>
      <Action title="Kaynak kodu ve dokümantasyon" onPress={() => Linking.openURL('https://github.com/HasanGokce/react-native-locoray')} />
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0c1118' }, content: { padding: 22, paddingTop: 64, paddingBottom: 48 },
  heading: { marginBottom: 28 }, wordmark: { fontSize: 22, fontWeight: '900', letterSpacing: 4, color: '#b6f09c' }, byline: { color: '#8e9ba8', fontSize: 10, letterSpacing: 2, marginTop: 8 },
  title: { color: '#f1f4f6', fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -1 }, intro: { color: '#a9b6c3', fontSize: 15, lineHeight: 23, marginVertical: 20 },
  card: { backgroundColor: '#151e29', borderWidth: 1, borderColor: '#263242', padding: 18, borderRadius: 18, gap: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#8795a4' }, activeDot: { backgroundColor: '#b6f09c' }, state: { color: '#fff', fontSize: 21, fontWeight: '700' },
  actions: { gap: 10, marginTop: 8 }, button: { padding: 15, borderWidth: 1, borderColor: '#465366', borderRadius: 11, alignItems: 'center' }, primary: { backgroundColor: '#b6f09c', borderColor: '#b6f09c' }, buttonText: { color: '#dce6ef', fontWeight: '600', fontSize: 14 }, primaryText: { color: '#14200e' }, disabled: { opacity: 0.35 }, pressed: { opacity: 0.7 },
  section: { color: '#a9bbcc', fontSize: 11, letterSpacing: 2, marginTop: 30, marginBottom: 14, fontWeight: '700' }, rowLabel: { color: '#edf2f5', fontWeight: '600', fontSize: 15 }, muted: { color: '#a0afbd', fontSize: 12, lineHeight: 18 },
  error: { backgroundColor: '#3b2026', padding: 16, borderRadius: 12, gap: 8, marginTop: 16 }, errorText: { color: '#ffc8c8', fontSize: 13 }, entry: { borderTopWidth: 1, borderColor: '#293543', paddingTop: 10, gap: 5 }, coordinates: { color: '#b6f09c', fontSize: 16, fontVariant: ['tabular-nums'] }, event: { color: '#e9eff4', fontSize: 14 }, footer: { color: '#8e9ba8', fontSize: 12, lineHeight: 20, marginVertical: 24 },
});
