import { useProClient, usePolling, type ApplianceType, type MyShop, type ShopRepair } from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, useTheme, type PillTone } from '@fixzeo/ui';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;

const TONE: Record<string, PillTone> = {
  approved: 'neutral',
  picked_up: 'info',
  at_shop: 'info',
  diagnosed: 'info',
  repairing: 'info',
  ready: 'success',
  delivered: 'success',
  cancelled: 'danger',
};

/**
 * The repairs sent to this workshop. The owner and staff can follow each one; the expert on the job is
 * the one who records pickup, steps and delivery, so nothing here changes a repair. No customer details are shown.
 */
export function ShopRepairs({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { spacing } = useTheme();
  const [open, setOpen] = useState(true);
  const [repairs, setRepairs] = useState<ShopRepair[] | null>(null);
  const [catalogue, setCatalogue] = useState<ApplianceType[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRepairs(await pro.shopRepairs(shop.id, open));
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }, [pro, shop.id, open, say]);
  usePolling(load, 15_000, true);
  useEffect(() => {
    pro.applianceSetup().then((setup) => setCatalogue(setup.catalogue), () => undefined);
  }, [pro]);

  const nameOf = (code: string) => {
    const a = catalogue.find((c) => c.code === code);
    return a ? getLocalizedText(a.name, language) : code;
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proShop.repairs.title')}
        </AppText>
        <AppText tone="muted">{say('proShop.repairs.readOnly')}</AppText>
      </View>
      <Button
        variant="secondary"
        label={open ? say('proShop.repairs.past') : say('proShop.repairs.title')}
        onPress={() => {
          setRepairs(null);
          setOpen(!open);
        }}
      />
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {!repairs && !error ? <ActivityIndicator /> : null}
      {repairs && repairs.length === 0 ? <AppText tone="muted">{say('proShop.repairs.empty')}</AppText> : null}
      {(repairs ?? []).map((r) => (
        <Card key={r.orderId}>
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {r.appliances.map(nameOf).join(', ') || '-'}
            </AppText>
            <StatusPill tone={TONE[r.status] ?? 'neutral'} label={say(`proShop.repairs.status.${r.status}`)} />
          </View>
          <AppText variant="caption" tone="muted">
            {say('proShop.repairs.expert', { name: r.proName })}
          </AppText>
          {r.dueAt && open ? (
            <AppText variant="caption" tone="muted">
              {say('proShop.repairs.due', { when: new Date(r.dueAt).toLocaleString() })}
            </AppText>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
