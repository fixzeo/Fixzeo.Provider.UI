import { useProClient, usePolling, type AppNotification, type NotificationCounts } from '@fixzeo/api-client';
import { useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, useTheme } from '@fixzeo/ui';
import Constants from 'expo-constants';
import { ArrowLeft, Bell } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;

const NO_COUNTS: NotificationCounts = { unread: 0, offers: 0, shopOrders: {}, shopRepairs: {} };

interface NotificationsValue {
  counts: NotificationCounts;
  refresh: () => Promise<void>;
  openInbox: () => void;
}

const NotificationsContext = createContext<NotificationsValue>({ counts: NO_COUNTS, refresh: async () => undefined, openInbox: () => undefined });

/** Unread count, pending offers, and per-business pending orders and repairs, for every screen under the pro home. */
export const useNotifications = () => useContext(NotificationsContext);

/** The sum of a per-shop count map (shop orders or repairs). */
export const totalOf = (byShop: Record<string, number>) => Object.values(byShop).reduce((a, b) => a + b, 0);

/**
 * Keeps the counts fresh: when a new notification arrives (realtime), and every 20 seconds as a safety net (the
 * same call also lets shop requests that were never answered go back to the expert). Push is set up separately.
 */
export function NotificationsProvider({ openInbox, children }: { openInbox: () => void; children: React.ReactNode }) {
  const pro = useProClient();
  const [counts, setCounts] = useState<NotificationCounts>(NO_COUNTS);

  const refresh = useCallback(async () => {
    try {
      setCounts(await pro.notificationCounts());
    } catch {
      // The badges are a convenience: if a refresh fails, the last numbers stay and the next one tries again.
    }
  }, [pro]);
  usePolling(refresh, 20_000, true);
  useEffect(() => pro.onNotification(() => void refresh()), [pro, refresh]);
  useEffect(() => {
    void registerForPush((token, platform) => pro.registerPushToken(token, platform));
  }, [pro]);

  const value = useMemo(() => ({ counts, refresh, openInbox }), [counts, refresh, openInbox]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

/**
 * Asks for permission and gives this phone's Expo push token to the server. It does nothing on the web, without
 * an Expo project id in the app config, or when the person says no. Whether a push then arrives depends on the
 * Expo and FCM/APNs credentials and the send-push function being set up; this only registers the phone.
 */
async function registerForPush(save: (token: string, platform: 'ios' | 'android') => Promise<void>) {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  const projectId = extra?.eas?.projectId;
  if (!projectId) return;
  try {
    const Notifications = await import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'Fixzeo', importance: Notifications.AndroidImportance.MAX });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await save(data, Platform.OS);
  } catch {
    // Push is optional: the inbox, badges and live updates work without it, so a failure here stays quiet.
  }
}

/** The bell in the header: opens the inbox, with the unread count. */
export function BellButton({ onDark = false }: { onDark?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { counts, openInbox } = useNotifications();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('notif.title')} onPress={openInbox} hitSlop={10} style={{ padding: 6 }}>
      <Bell color={onDark ? colors.onPrimary : colors.textMuted} size={22} />
      {counts.unread > 0 ? (
        <View style={[styles.dot, { backgroundColor: colors.danger }]}>
          <AppText variant="caption" style={{ color: colors.onPrimary, fontSize: 10, lineHeight: 12 }}>
            {counts.unread > 9 ? '9+' : counts.unread}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** A small round count for a tab, chip or button. Renders nothing for zero. */
export function CountBadge({ n }: { n: number }) {
  const { colors } = useTheme();
  if (n <= 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: colors.danger }]}>
      <AppText variant="caption" style={{ color: colors.onPrimary, fontSize: 11, lineHeight: 14 }}>
        {n > 99 ? '99+' : n}
      </AppText>
    </View>
  );
}

function textFor(n: AppNotification, say: Say): string {
  const p = n.params;
  const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
  switch (n.kind) {
    case 'job_offer':
      return say('notif.jobOffer');
    case 'material_order':
      return say('notif.materialOrder', { shop: str('shop_name') });
    case 'material_update':
      return say(`notif.materialUpdate.${str('result')}`, { shop: str('shop_name') });
    case 'repair_update':
      return say(`notif.repairUpdate.${str('status')}`);
    case 'business_status':
      return say(`notif.businessStatus.${str('status')}`, { name: str('name') });
    case 'material_approval':
      return say(str('source') === 'local' ? 'notif.materialApproval.local' : 'notif.materialApproval.partner');
    case 'material_decision':
      if (str('result') !== 'approved') return say('notif.materialDecision.declined');
      return say(str('source') === 'local' ? 'notif.materialDecision.approvedLocal' : 'notif.materialDecision.approved');
  }
}

/** The inbox: newest first, unread ones marked, a button to mark everything read. */
export function NotificationsScreen({ onBack }: { onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  const { refresh } = useNotifications();
  const [items, setItems] = useState<AppNotification[] | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await pro.notifications(50));
    } catch {
      setItems((current) => current ?? []);
    }
  }, [pro]);
  usePolling(load, 30_000, true);
  useEffect(() => pro.onNotification(() => void load()), [pro, load]);

  async function markAll() {
    await pro.markNotificationsRead();
    await Promise.all([load(), refresh()]);
  }
  async function open(n: AppNotification) {
    if (n.read) return;
    await pro.markNotificationsRead([n.id]);
    await Promise.all([load(), refresh()]);
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
        <View style={[styles.row, { gap: spacing.md }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={onBack} hitSlop={10}>
            <ArrowLeft color={colors.text} size={24} />
          </Pressable>
          <AppText variant="title" accessibilityRole="header" style={{ flex: 1 }}>
            {say('notif.title')}
          </AppText>
        </View>
        {items && items.some((n) => !n.read) ? <Button variant="secondary" label={say('notif.markAll')} onPress={() => void markAll()} /> : null}
        {!items ? <ActivityIndicator color={colors.primary} /> : null}
        {items && items.length === 0 ? <AppText tone="muted">{say('notif.empty')}</AppText> : null}
        {(items ?? []).map((n) => (
          <Pressable key={n.id} accessibilityRole="button" onPress={() => void open(n)}>
            <Card>
              <View style={[styles.row, { gap: spacing.md }]}>
                {!n.read ? <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} /> : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant={n.read ? 'body' : 'bodyStrong'}>{textFor(n, say)}</AppText>
                  <AppText variant="caption" tone="muted">
                    {new Date(n.createdAt).toLocaleString()}
                  </AppText>
                </View>
              </View>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  dot: { position: 'absolute', top: 0, right: 0, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  unreadDot: { width: 10, height: 10, borderRadius: 5 },
});
