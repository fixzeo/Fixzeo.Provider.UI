import { useProClient, usePolling, type JobBill, type PaymentReceipt, type ProEarnings } from '@fixzeo/api-client';
import { getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, Card, Divider, StatusPill, useTheme } from '@fixzeo/ui';
import { ArrowLeft, Star } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

/**
 * Right after "Work done": take the cash from the customer, then say so here. The server works out the
 * bill and the pro's share; if the pro taps "Later", the job waits under "Waiting for cash" in Earnings.
 */
export function CollectCashCard({
  jobId,
  totalPaise,
  onDone,
  onLater,
}: {
  jobId: string;
  totalPaise: number;
  onDone: (receipt: PaymentReceipt) => void;
  onLater: () => void;
}) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the server will record, not a sum worked out here: labour, priority fee and the materials actually used.
  const [bill, setBill] = useState<JobBill | null>(null);
  useEffect(() => {
    let live = true;
    pro.jobBill(jobId).then(
      (b) => live && setBill(b),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [pro, jobId]);
  const amount = bill && bill.status === 'due' ? bill.totalPaise : totalPaise;
  const materialsOpen = (bill?.openMaterials ?? 0) > 0;

  async function received() {
    setBusy(true);
    setError(null);
    try {
      onDone(await pro.collectCash(jobId));
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
      setBusy(false);
    }
  }

  return (
    <Card>
      <AppText variant="title" accessibilityRole="header">
        {t('pro.cash.title', { amount: formatRupees(amount) })}
      </AppText>
      {bill && bill.status === 'due' && (bill.materialsPaise > 0 || bill.priorityPaise > 0) ? (
        <AppText variant="caption" tone="muted">
          {t('pro.cash.breakdown', { labour: formatRupees(bill.labourPaise + bill.partsPaise), priority: formatRupees(bill.priorityPaise), materials: formatRupees(bill.materialsPaise) })}
        </AppText>
      ) : null}
      {bill && bill.materialsPaise > 0 ? (
        <AppText variant="caption" tone="muted">
          {t('pro.cash.materials', { amount: formatRupees(bill.materialsPaise) })}
        </AppText>
      ) : null}
      {bill && bill.localMaterialsPaise > 0 ? (
        <AppText variant="caption" tone="muted">
          {t('pro.cash.localMaterials', { amount: formatRupees(bill.localMaterialsPaise) })}
        </AppText>
      ) : null}
      {materialsOpen ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {t('pro.cash.open')}
        </AppText>
      ) : null}
      <AppText tone="muted">{t('pro.cash.body')}</AppText>
      {error ? (
        <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        <Button size="large" label={t('pro.cash.done')} loading={busy} disabled={materialsOpen} onPress={() => void received()} />
        <Button variant="ghost" label={t('pro.cash.later')} disabled={busy} onPress={onLater} />
      </View>
    </Card>
  );
}

/** What the pro earned, what Fixzeo's cash share is, finished jobs still to collect, and the rating. */
export function ProEarningsScreen({ onBack }: { onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const [data, setData] = useState<ProEarnings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collecting, setCollecting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await pro.earnings());
      setError(null);
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    }
  }, [pro, t]);
  usePolling(load, 10_000, true);

  async function collect(jobId: string) {
    setCollecting(jobId);
    try {
      await pro.collectCash(jobId);
      await load();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setCollecting(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('pro.crew.back')} onPress={onBack} hitSlop={12} style={{ padding: 4 }}>
          <ArrowLeft color={colors.text} size={24} />
        </Pressable>
        <AppText variant="title" accessibilityRole="header">
          {t('pro.earn.title')}
        </AppText>
      </View>

      {error && !data ? (
        <View style={{ gap: spacing.md }}>
          <AppText tone="danger" align="center">
            {error}
          </AppText>
          <Button variant="secondary" label={t('common.retry')} onPress={() => void load()} />
        </View>
      ) : !data ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : (
        <>
          <Card>
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <View style={{ gap: 2, flex: 1 }}>
                <AppText variant="label" tone="muted">
                  {t('pro.earn.week')}
                </AppText>
                <AppText variant="number" tone="success" style={{ fontSize: 28, lineHeight: 34 }}>
                  {formatRupees(data.weekPaise)}
                </AppText>
              </View>
              <View style={{ gap: 2, flex: 1 }}>
                <AppText variant="label" tone="muted">
                  {t('pro.earn.total')}
                </AppText>
                <AppText variant="number" style={{ fontSize: 28, lineHeight: 34 }}>
                  {formatRupees(data.totalPaise)}
                </AppText>
              </View>
            </View>
            <AppText tone="muted">{t('pro.earn.jobs', { count: data.jobsPaid })}</AppText>
            <Divider dashed />
            <View style={[styles.row, { gap: spacing.sm }]}>
              <Star color={colors.warm} fill={data.ratingAvg != null ? colors.warm : 'transparent'} size={20} />
              <AppText variant="bodyStrong">{t('pro.earn.rating')}</AppText>
              <AppText style={{ flex: 1, textAlign: 'right' }} tone={data.ratingAvg != null ? 'default' : 'muted'}>
                {data.ratingAvg != null ? t('live.ratingLine', { avg: data.ratingAvg.toFixed(1), count: data.ratingCount }) : t('pro.earn.noRating')}
              </AppText>
            </View>
          </Card>

          {data.cashToSettlePaise > 0 ? (
            <Card>
              <View style={[styles.rowBetween, { gap: spacing.md }]}>
                <AppText variant="bodyStrong" style={{ flex: 1 }}>
                  {t('pro.earn.settle')}
                </AppText>
                <AppText variant="number" style={{ fontSize: 20, lineHeight: 26 }}>
                  {formatRupees(data.cashToSettlePaise)}
                </AppText>
              </View>
              <AppText variant="caption" tone="muted">
                {t('pro.earn.settleHint')}
              </AppText>
            </Card>
          ) : null}

          {data.unpaid.length ? (
            <Card>
              <AppText variant="heading" accessibilityRole="header">
                {t('pro.earn.unpaid')}
              </AppText>
              <AppText variant="caption" tone="muted">
                {t('pro.earn.unpaidHint')}
              </AppText>
              {data.unpaid.map((u) => (
                <View key={u.jobId} style={{ gap: spacing.sm }}>
                  <View style={[styles.rowBetween, { gap: spacing.md }]}>
                    <View style={{ flex: 1 }}>
                      <AppText variant="bodyStrong" numberOfLines={2}>
                        {u.title}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {t(`trades.${u.trade}`)} · {shortDate(u.doneAt)}
                      </AppText>
                    </View>
                    <AppText variant="number">{formatRupees(u.totalPaise)}</AppText>
                  </View>
                  <Button variant="secondary" label={t('pro.cash.done')} loading={collecting === u.jobId} disabled={!!collecting} onPress={() => void collect(u.jobId)} />
                </View>
              ))}
            </Card>
          ) : null}

          <Card>
            <AppText variant="heading" accessibilityRole="header">
              {t('pro.earn.recent')}
            </AppText>
            {data.recent.length === 0 ? <AppText tone="muted">{t('pro.earn.empty')}</AppText> : null}
            {data.recent.map((r) => (
              <View key={`${r.jobId}-${r.at}`} style={[styles.rowBetween, { gap: spacing.md }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="bodyStrong" numberOfLines={2}>
                    {r.title}
                  </AppText>
                  <View style={[styles.row, { gap: spacing.sm }]}>
                    <AppText variant="caption" tone="muted">
                      {t(`trades.${r.trade}`)} · {shortDate(r.at)}
                    </AppText>
                    <StatusPill label={r.method === 'cash' ? 'Cash' : 'Online'} tone="neutral" />
                  </View>
                  {r.partsPaise > 0 ? (
                    <AppText variant="caption" tone="muted">
                      {t('pro.earn.withParts', { amount: formatRupees(r.partsPaise) })}
                    </AppText>
                  ) : null}
                  {r.materialsPaise > 0 ? (
                    <AppText variant="caption" tone="muted">
                      {t('pro.earn.withMaterials', { amount: formatRupees(r.materialsPaise) })}
                    </AppText>
                  ) : null}
                </View>
                <AppText variant="number" tone="success">
                  {formatRupees(r.proPaise)}
                </AppText>
              </View>
            ))}
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
