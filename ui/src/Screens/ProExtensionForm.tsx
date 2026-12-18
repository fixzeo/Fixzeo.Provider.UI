import { EXTENSION_REASONS, useProClient, type ExtensionReason, type ProJob } from '@fixzeo/api-client';
import { ChoiceChip as Chip, formatRelativeDay, getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { formatSlotHours, getBookableSlotDays } from '@fixzeo/shared';
import { AppText, Button, TextField, useTheme } from '@fixzeo/ui';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/** The next visit can be booked up to this many calendar days ahead (same rule as the server). */
const DAYS_AHEAD = 7;
const NOTE_MIN = 3;

/**
 * "Needs another day": the pro says why, what is done and what is left, and picks a slot for the
 * next visit. The customer approves it in their app; until then the pro keeps working as normal.
 */
export function ProExtensionForm({ job, onSent, onBack }: { job: ProJob; onSent: () => Promise<void>; onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const days = useMemo(() => getBookableSlotDays().filter((d) => d.offset <= DAYS_AHEAD), []);
  // A fixed-price quick fix may ask for one more day only to wait for a part (the server checks the same).
  const quickFix = job.jobType === 'quick_fix';
  const reasons = quickFix ? EXTENSION_REASONS.filter((r) => r === 'waiting_for_material') : EXTENSION_REASONS;
  const [reason, setReason] = useState<ExtensionReason | null>(quickFix ? 'waiting_for_material' : null);
  const [done, setDone] = useState('');
  const [left, setLeft] = useState(job.handover?.left ?? '');
  const [date, setDate] = useState(() => (days.find((d) => d.offset >= 1) ?? days[0])?.date ?? '');
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const day = days.find((d) => d.date === date);
  const ready = !!reason && done.trim().length >= NOTE_MIN && left.trim().length >= NOTE_MIN && !!slot;
  // Name the first thing still missing, instead of a grey button with no reason.
  const missing = !reason
    ? t('pro.extend.needReason')
    : done.trim().length < NOTE_MIN
      ? t('pro.extend.needDone')
      : left.trim().length < NOTE_MIN
        ? t('pro.extend.needLeft')
        : !slot
          ? t('pro.extend.needSlot')
          : null;

  async function send() {
    if (!ready || busy || !reason || !slot) return;
    setBusy(true);
    setError(null);
    try {
      await pro.requestExtension(job.jobId, { reason, done: done.trim(), left: left.trim(), slotStart: slot });
      await onSent();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="title" accessibilityRole="header">
          {t('pro.extend.title')}
        </AppText>
        <AppText tone="muted">{t('pro.extend.body')}</AppText>
        {quickFix ? <AppText tone="muted">{t('pro.extend.quickFixHint')}</AppText> : null}
      </View>

      <View style={{ gap: spacing.sm }}>
        <AppText variant="label" tone="muted">
          {t('pro.extend.reason')}
        </AppText>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {reasons.map((r) => (
            <View key={r} style={{ marginRight: spacing.sm, marginBottom: spacing.sm }}>
              <Chip label={t(`extension.reasons.${r}`)} selected={reason === r} onPress={() => setReason(r)} />
            </View>
          ))}
        </View>
      </View>

      <TextField label={t('pro.extend.done')} placeholder={t('pro.extend.donePlaceholder')} value={done} onChangeText={setDone} maxLength={500} multiline />
      <TextField label={t('pro.extend.left')} placeholder={t('pro.extend.leftPlaceholder')} value={left} onChangeText={setLeft} maxLength={500} multiline />

      <View style={{ gap: spacing.sm }}>
        <AppText variant="label" tone="muted">
          {t('pro.extend.when')}
        </AppText>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {days.map((d) => (
            <View key={d.date} style={{ marginRight: spacing.sm, marginBottom: spacing.sm }}>
              <Chip
                label={formatRelativeDay(d.date, t)}
                selected={d.date === date}
                disabled={!d.slots.some((s) => s.available)}
                onPress={() => {
                  setDate(d.date);
                  setSlot(null);
                }}
              />
            </View>
          ))}
        </View>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {(day?.slots ?? []).map((s) => (
            <View key={s.start} style={{ marginRight: spacing.sm, marginBottom: spacing.sm }}>
              <Chip label={formatSlotHours(s.startHour)} selected={slot === s.start} disabled={!s.available} onPress={() => setSlot(s.start)} />
            </View>
          ))}
        </View>
      </View>

      <AppText variant="caption" tone="muted">
        {t('pro.extend.priceNote')}
      </AppText>
      {error ? (
        <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {missing ? (
        <AppText variant="caption" tone="muted" align="center" accessibilityLiveRegion="polite">
          {missing}
        </AppText>
      ) : null}
      <Button size="large" label={t('pro.extend.send')} disabled={!ready} loading={busy} onPress={send} />
      <Button variant="ghost" label={t('pro.extend.back')} onPress={onBack} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
