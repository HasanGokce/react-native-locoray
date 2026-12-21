import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Button, FlatList, SafeAreaView, StyleSheet, Text, View } from 'react-native';

import { clear, read } from './src/log';
import { summarize, type LogRow, type Summary } from './src/summary.cjs';
import { isStarted, start, stop, type ProofProfile } from './src/tracking';

const VISIBLE_ROWS = 50;
const ALL_ROWS = 5000;
const minutes = (ms: number | null) => (ms === null ? '-' : (ms / 60000).toFixed(1));
const clock = (ts: number) => new Date(ts).toTimeString().slice(0, 8);
const line = (row: LogRow) => `${clock(row.ts)} ${row.source} ${row.appState} ${row.detail}`;

export default function App() {
  const [tracking, setTracking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<ProofProfile>('default');
  const [reason, setReason] = useState<string | null>(null);
  const [rows, setRows] = useState<LogRow[]>([]);
  const [summary, setSummary] = useState<Summary>(() => summarize([], Date.now()));

  const refresh = useCallback(async () => {
    const all = read(ALL_ROWS);
    setRows(all.slice(0, VISIBLE_ROWS));
    setSummary(summarize(all, Date.now()));
    setTracking(await isStarted());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 5000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh]);

  const toggle = async () => {
    setBusy(true);
    setReason(null);
    try {
      if (tracking) {
        await stop();
      } else {
        const result = await start(profile);
        if (!result.ok) setReason(result.reason);
      }
    } catch (error) {
      setReason(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const exportLog = async () => {
    const file = new File(Paths.cache, `locoray-proof-${Date.now()}.txt`);
    file.write(read(ALL_ROWS).reverse().map((row) => `${new Date(row.ts).toISOString()} ${row.source} ${row.appState} ${row.detail}`).join('\n'));
    await Sharing.shareAsync(file.uri, { mimeType: 'text/plain' });
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <Text style={styles.title}>Locoray proof</Text>
      <Text testID="status">{tracking ? 'Tracking is ON' : 'Tracking is OFF'}</Text>
      {reason ? <Text testID="reason" style={styles.reason}>Not started: {reason}</Text> : null}
      <View style={styles.buttons}>
        <Button title={tracking ? 'Stop' : 'Start'} onPress={toggle} disabled={busy} />
        <Button title="Clear" onPress={() => { clear(); void refresh(); }} />
        <Button title="Export" onPress={exportLog} />
      </View>
      <Button
        title={`Profile: ${profile} (tap to change)`}
        onPress={() => setProfile(profile === 'default' ? 'lowPower' : 'default')}
        disabled={tracking || busy}
      />
      <View style={styles.summary}>
        <Text>Rows: {summary.total}</Text>
        <Text>Positions: {summary.bySource.position ?? 0}</Text>
        <Text>Woken without UI: {summary.headless}</Text>
        <Text>Longest position gap (min): {minutes(summary.longestPositionGapMs)}</Text>
        <Text>Last position (min ago): {minutes(summary.lastPositionAgoMs)}</Text>
      </View>
      <FlatList data={rows} keyExtractor={(row, index) => `${row.ts}-${index}`} renderItem={({ item }) => <Text style={styles.row}>{line(item)}</Text>} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, paddingTop: 48, gap: 8 },
  title: { fontSize: 20, fontWeight: '600' },
  reason: { fontWeight: '600' },
  buttons: { flexDirection: 'row', gap: 12 },
  summary: { gap: 2, paddingVertical: 8 },
  row: { fontFamily: 'Courier', fontSize: 11 },
});
