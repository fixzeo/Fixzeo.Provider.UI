import { useProClient, usePolling, type MyShop, type ShopLedger } from '@fixzeo/api-client';
import { getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Card, StatusPill, useTheme, type PillTone } from '@fixzeo/ui';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;

const TONE: Record<string, PillTone> = { pending: 'neutral', processing: 'info', paid: 'success', failed: 'danger', cancelled: 'neutral' };

/** What Fixzeo owes the shop for materials used. A record of the ledger: it says nothing about when money is paid. */
export function ShopMoney({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [ledger, setLedger] = useState<ShopLedger | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLedger(await pro.shopLedger(shop.id));
      setError(null);
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }, [pro, shop.id, say]);
  usePolling(load, 30_000, true);

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proMaterials.shop.ledgerTitle')}
        </AppText>
        <AppText tone="muted">{say('proMaterials.shop.ledgerBody')}</AppText>
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {!ledger ? <ActivityIndicator /> : null}
      {ledger ? (
        <>
          <Card>
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <AppText variant="bodyStrong">{say('proMaterials.shop.owed')}</AppText>
              <AppText variant="heading">{formatRupees(ledger.unsettledPaise)}</AppText>
            </View>
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <AppText tone="muted">{say('proMaterials.shop.paidTotal')}</AppText>
              <AppText tone="muted">{formatRupees(ledger.settledPaise)}</AppText>
            </View>
            <AppText variant="caption" tone="muted">
              {ledger.frequency === 'unset' ? say('proMaterials.shop.freqUnset') : say('proMaterials.shop.freq', { value: ledger.frequency })}
            </AppText>
          </Card>

          {ledger.settlements.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              <AppText variant="bodyStrong">{say('proMaterials.shop.settlements')}</AppText>
              {ledger.settlements.map((s) => (
                <Card key={s.id}>
                  <View style={[styles.rowBetween, { gap: spacing.md }]}>
                    <AppText variant="bodyStrong">{formatRupees(s.amountPaise)}</AppText>
                    <StatusPill tone={TONE[s.status] ?? 'neutral'} label={say(`proMaterials.shop.settleStatus.${s.status}`)} />
                  </View>
                  <AppText variant="caption" tone="muted">
                    {new Date(s.paidAt ?? s.createdAt).toLocaleDateString()}
                    {s.reference ? ` · ${say('proMaterials.shop.ref', { ref: s.reference })}` : ''}
                  </AppText>
                </Card>
              ))}
            </View>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <AppText variant="bodyStrong">{say('proMaterials.shop.entries')}</AppText>
            {ledger.entries.length === 0 ? <AppText tone="muted">{say('proMaterials.shop.noEntries')}</AppText> : null}
            {ledger.entries.map((e) => (
              <View key={e.id} style={[styles.rowBetween, { gap: spacing.md }]}>
                <View style={{ flex: 1 }}>
                  <AppText>{say(`proMaterials.shop.kind.${e.kind}`)}</AppText>
                  <AppText variant="caption" tone="muted">
                    {e.item ? `${e.item} · ` : ''}
                    {new Date(e.createdAt).toLocaleDateString()}
                  </AppText>
                </View>
                <AppText tone={e.amountPaise < 0 ? 'muted' : undefined}>{`${e.amountPaise < 0 ? '−' : ''}${formatRupees(Math.abs(e.amountPaise))}`}</AppText>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
