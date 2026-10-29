import { lifecycleEvents, type Configuration, type NativeConfiguration, type NotificationMessage } from './contracts.js';

export const defaultMessages: Record<typeof lifecycleEvents[number], NotificationMessage> = {
  configured: { title: 'Konum takibi hazır', body: 'Takip ayarları kaydedildi.' },
  'permission-requested': { title: 'İzin isteniyor', body: 'Konum veya bildirim izni için sistem ekranını kontrol edin.' },
  'permission-changed': { title: 'İzin durumu güncellendi', body: 'İzin sonucu kaydedildi.' },
  starting: { title: 'Konum takibi başlıyor', body: 'Konum servisi başlatılıyor.' },
  started: { title: 'Konum takibi başladı', body: 'Arka planda konum takibi etkin.' },
  stopped: { title: 'Konum takibi durdu', body: 'Konum takibi sonlandırıldı.' },
  blocked: { title: 'Konum takibi bekliyor', body: 'Devam etmek için izinleri ve konum servislerini kontrol edin.' },
  error: { title: 'Konum takibi hatası', body: 'Konum servisi işlemi tamamlayamadı.' },
};
function bounded(value: number, min: number, max: number, name: string, integer = false): number {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new RangeError(`${name} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
  }
  return value;
}
function message(value: NotificationMessage): NotificationMessage {
  if (!value || typeof value.title !== 'string' || typeof value.body !== 'string' ||
      !value.title.trim() || !value.body.trim() || value.title.length > 120 || value.body.length > 500) {
    throw new TypeError('Notifications require a title (1–120) and body (1–500 characters)');
  }
  return { title: value.title, body: value.body };
}
export function normalizeConfiguration(input: Configuration = {}): NativeConfiguration {
  const accuracy = input.accuracy ?? 'balanced';
  if (accuracy !== 'balanced' && accuracy !== 'high') throw new TypeError('Invalid accuracy');
  const selected = input.notifications?.events ?? lifecycleEvents;
  if (!Array.isArray(selected) || selected.some(event => !lifecycleEvents.includes(event))) {
    throw new TypeError('Unknown lifecycle notification event');
  }
  const overrides = input.notifications?.messages ?? {};
  if (Object.keys(overrides).some(key => !lifecycleEvents.includes(key as typeof lifecycleEvents[number]))) {
    throw new TypeError('Unknown notification message event');
  }
  const messages = Object.fromEntries(lifecycleEvents.map(event => [event, message(overrides[event] ?? defaultMessages[event])])) as NativeConfiguration['notifications']['messages'];
  return {
    contractVersion: 1, accuracy,
    distanceFilter: bounded(input.distanceFilter ?? 25, 0, 10000, 'distanceFilter'),
    intervalMs: bounded(input.intervalMs ?? 10000, 1000, 86400000, 'intervalMs', true),
    maxLocations: bounded(input.maxLocations ?? 1000, 1, 100000, 'maxLocations', true),
    notifications: {
      events: [...new Set(selected)], messages,
      foreground: message(input.notifications?.foreground ?? { title: 'Konum takibi etkin', body: 'Uygulama arka planda konumunuzu kullanıyor.' }),
    },
  };
}
