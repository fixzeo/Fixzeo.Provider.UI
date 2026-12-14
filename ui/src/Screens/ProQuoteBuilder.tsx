import { useProClient, type ProJob, type QuoteOption } from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText, QuantityStepper } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, TextField, useTheme } from '@fixzeo/ui';
import { Plus, Search, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

interface Line {
  quantity: number;
  /** What the pro typed, in rupees (after-inspection work only; quick fixes are fixed price). */
  priceText: string;
}

/**
 * The pro's quote for an inspection visit: pick services from the trade's catalogue, set the price of
 * after-inspection work inside the allowed range, add a note, send. The server checks every line again.
 */
export function ProQuoteBuilder({ job, onSent, onBack }: { job: ProJob; onSent: () => Promise<void>; onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [options, setOptions] = useState<QuoteOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lines, setLines] = useState<Record<string, Line>>(() =>
    Object.fromEntries(
      (job.quote?.items ?? []).map((i) => [i.serviceId, { quantity: i.quantity, priceText: String(Math.round(i.unitPricePaise / 100)) }]),
    ),
  );
  const [note, setNote] = useState(job.quote?.note ?? '');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped by "Retry" to load the price list again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    pro.quoteOptions(job.jobId).then(
      (o) => alive && setOptions(o),
      (e: unknown) => alive && setLoadError(t(getBookingErrorMessageKey(e))),
    );
    return () => {
      alive = false;
    };
  }, [pro, job.jobId, t, attempt]);

  const byId = useMemo(() => new Map((options ?? []).map((o) => [o.serviceId, o])), [options]);
  const priceOf = (o: QuoteOption, line: Line) => (o.minPaise === o.maxPaise ? o.minPaise : Math.round(Number(line.priceText) * 100));
  const priceOk = (o: QuoteOption, line: Line) =>
    o.minPaise === o.maxPaise || (/^\d{1,7}$/.test(line.priceText) && priceOf(o, line) >= o.minPaise && priceOf(o, line) <= o.maxPaise);

  const chosen = Object.entries(lines).flatMap(([id, line]) => {
    const o = byId.get(id);
    return o ? [{ o, line }] : [];
  });
  const total = chosen.reduce((sum, { o, line }) => sum + priceOf(o, line) * line.quantity, 0);
  const pricesOk = chosen.every(({ o, line }) => priceOk(o, line));
  const allValid = chosen.length > 0 && pricesOk;

  const q = query.trim().toLowerCase();
  const available = (options ?? []).filter(
    (o) => !lines[o.serviceId] && (!q || `${o.name.en} ${o.name.hi} ${o.category?.en ?? ''}`.toLowerCase().includes(q)),
  );
  const groups = [
    { title: t('pro.quote.afterInspection'), items: available.filter((o) => o.jobType === 'after_inspection') },
    { title: t('pro.quote.fixedPrice'), items: available.filter((o) => o.jobType !== 'after_inspection') },
  ].filter((g) => g.items.length);

  const add = (o: QuoteOption) => setLines((ls) => ({ ...ls, [o.serviceId]: { quantity: 1, priceText: String(Math.round(o.minPaise / 100)) } }));
  const update = (id: string, patch: Partial<Line>) => setLines((ls) => ({ ...ls, [id]: { ...ls[id]!, ...patch } }));
  const remove = (id: string) =>
    setLines((ls) => {
      const next = { ...ls };
      delete next[id];
      return next;
    });

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await pro.submitQuote(
        job.jobId,
        chosen.map(({ o, line }) => ({ serviceId: o.serviceId, quantity: line.quantity, unitPricePaise: priceOf(o, line) })),
        note.trim() || null,
      );
      await onSent();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <View style={{ gap: spacing.md }}>
        <AppText tone="danger">{loadError}</AppText>
        <Button
          label={t('common.retry')}
          onPress={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}
        />
        <Button variant="secondary" label={t('pro.quote.back')} onPress={onBack} />
      </View>
    );
  }
  if (!options) return <ActivityIndicator color={colors.primary} />;

  return (
    <View style={{ gap: spacing.md }}>
      <AppText variant="heading" accessibilityRole="header">
        {t('pro.quote.title')}
      </AppText>

      {/* Lines on the quote */}
      {chosen.length === 0 ? <AppText tone="muted">{t('pro.quote.empty')}</AppText> : null}
      {chosen.map(({ o, line }) => {
        const name = getLocalizedText(o.name, language);
        const fixed = o.minPaise === o.maxPaise;
        const ok = priceOk(o, line);
        return (
          <View key={o.serviceId} style={{ gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.background }}>
            <View style={[styles.row, { gap: spacing.sm }]}>
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {name}
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('pro.quote.remove')} ${name}`} hitSlop={13} onPress={() => remove(o.serviceId)}>
                <X color={colors.textMuted} size={18} />
              </Pressable>
            </View>
            <View style={[styles.row, { gap: spacing.md }]}>
              <View style={{ flex: 1 }}>
                {fixed ? (
                  <AppText variant="number">{formatRupees(o.minPaise)}</AppText>
                ) : (
                  <TextField
                    label={t('pro.quote.priceLabel')}
                    value={line.priceText}
                    onChangeText={(v) => update(o.serviceId, { priceText: v.replace(/\D/g, '').slice(0, 7) })}
                    keyboardType="number-pad"
                    helper={t('pro.quote.range', { min: formatRupees(o.minPaise), max: formatRupees(o.maxPaise) })}
                    error={ok ? null : t('book.errors.price_out_of_range')}
                  />
                )}
              </View>
              <QuantityStepper quantity={line.quantity} name={name} onChange={(n) => (n <= 0 ? remove(o.serviceId) : update(o.serviceId, { quantity: n }))} />
            </View>
          </View>
        );
      })}

      {/* Catalogue to add from */}
      <TextField label={t('pro.quote.search')} value={query} onChangeText={setQuery} prefix={<Search color={colors.textMuted} size={18} />} />
      {groups.map((g) => (
        <View key={g.title} style={{ gap: spacing.xs }}>
          <AppText variant="label" tone="muted">
            {g.title}
          </AppText>
          {g.items.map((o) => (
            <Pressable
              key={o.serviceId}
              accessibilityRole="button"
              accessibilityLabel={`${t('pro.quote.add')} ${getLocalizedText(o.name, language)}`}
              onPress={() => add(o)}
              style={({ pressed }) => [styles.row, { gap: spacing.md, paddingVertical: spacing.sm, opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={{ flex: 1 }}>
                <AppText>{getLocalizedText(o.name, language)}</AppText>
                <AppText variant="caption" tone="muted">
                  {o.minPaise === o.maxPaise ? formatRupees(o.minPaise) : t('pro.quote.range', { min: formatRupees(o.minPaise), max: formatRupees(o.maxPaise) })}
                </AppText>
              </View>
              <View style={[styles.addDot, { backgroundColor: colors.primarySoft }]}>
                <Plus color={colors.primary} size={18} />
              </View>
            </Pressable>
          ))}
        </View>
      ))}

      {/* Note, total and Send come after the list, so the pro adds services first and sends at the end. */}
      <TextField label={t('pro.quote.noteLabel')} value={note} onChangeText={setNote} maxLength={500} multiline />

      <View style={[styles.rowBetween, { backgroundColor: colors.surfaceRaised, borderRadius: radius.md, padding: spacing.md }]}>
        <AppText variant="bodyStrong">{t('pro.quote.total')}</AppText>
        {/* A line with a wrong price has no total yet; showing a smaller sum would look like a mistake. */}
        <AppText variant="number">{pricesOk ? formatRupees(total) : '–'}</AppText>
      </View>
      {!pricesOk ? (
        <AppText variant="caption" tone="danger" align="center">
          {t('pro.quote.fixPrice')}
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <Button size="large" label={t('pro.quote.send')} disabled={!allValid} loading={busy} onPress={send} />
      <Button variant="ghost" label={t('pro.quote.back')} onPress={onBack} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
