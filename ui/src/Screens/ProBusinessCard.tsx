import { useProClient, usePolling, type MyShop, type ShopStatus } from '@fixzeo/api-client';
import { useTranslation } from '@fixzeo/i18n';
import { AppText, StatusPill, useTheme, type PillTone } from '@fixzeo/ui';
import { ChevronRight, Store } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CountBadge, totalOf, useNotifications } from './ProNotifications';

type Say = (key: string, options?: Record<string, unknown>) => string;

export const SHOP_STATUS_TONE: Record<ShopStatus, PillTone> = { applied: 'neutral', verifying: 'info', active: 'success', paused: 'danger', rejected: 'danger' };

/** The status label key: a business that has been sent for review reads "verifying". */
export const shopStatusKey = (s: MyShop) => (s.submittedAt && s.status === 'applied' ? 'verifying' : s.status);

/** 'parts' (material shop), 'workshop' (repair workshop) or 'both' (older shops that staff set up as both). */
export const shopKind = (s: MyShop): 'parts' | 'workshop' | 'both' =>
  s.abilities.includes('parts') && s.abilities.includes('workshop') ? 'both' : s.abilities.includes('workshop') ? 'workshop' : 'parts';

/** A clear way into "Business & Shop" from the personal home: what is on the account, and its status. */
export function BusinessCard({ onPress }: { onPress: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing, radius, shadows } = useTheme();
  const [shops, setShops] = useState<MyShop[] | null>(null);
  // Requests waiting for the shop to answer plus repairs under way: what needs the owner's attention.
  const { counts } = useNotifications();
  const waiting = (id: string) => (counts.shopOrders[id] ?? 0) + (counts.shopRepairs[id] ?? 0);
  const waitingAll = totalOf(counts.shopOrders) + totalOf(counts.shopRepairs);

  const load = useCallback(async () => {
    try {
      setShops(await pro.myShops());
    } catch {
      // The card is only a shortcut: if the list cannot load, it still opens the full screen.
      setShops((current) => current ?? []);
    }
  }, [pro]);
  usePolling(load, 60_000, true);

  const list = shops ?? [];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('proShop.entry')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { gap: spacing.md, backgroundColor: pressed ? colors.primarySoft : colors.surface, borderRadius: radius.lg, padding: spacing.md, boxShadow: shadows.card },
      ]}
    >
      <View style={[styles.tile, { backgroundColor: colors.night }]}>
        <Store color={colors.onInk} size={22} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <AppText variant="bodyStrong">{say('proShop.entry')}</AppText>
          <CountBadge n={waitingAll} />
        </View>
        {list.length === 0 ? (
          <AppText variant="caption" tone="muted">
            {say('proShop.hub.homeNone')}
          </AppText>
        ) : (
          list.slice(0, 3).map((s) => (
            <View key={s.id} style={[styles.row, { gap: spacing.sm }]}>
              <AppText variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                {s.name}
              </AppText>
              <CountBadge n={waiting(s.id)} />
              <StatusPill tone={SHOP_STATUS_TONE[s.status]} label={say(`proShop.status.${shopStatusKey(s)}`)} />
            </View>
          ))
        )}
      </View>
      <ChevronRight color={colors.textMuted} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  tile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
