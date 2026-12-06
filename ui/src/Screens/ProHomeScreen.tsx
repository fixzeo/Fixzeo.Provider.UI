import { useAuth, useProClient, usePolling, type JobOffer, type JobStatus, type ProJob, type ProProfile } from '@fixzeo/api-client';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees, MATCHING, splitLabour, type Trade } from '@fixzeo/shared';
import { AppText, Button, ProWaitingArt, TextField, useTheme } from '@fixzeo/ui';
import { Check, Clock, LogOut, MapPin, Navigation, Power, Zap } from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BOOKABLE_TRADES } from '../Booking/BookingDraft';
import { formatSlotTime, getLocalizedText } from '../Booking/BookingFormatters';
import { TradeIcon } from '../Booking/BookingComponents';
import { getBookingErrorMessageKey } from '../Errors/ErrorMessageKeys';

const ACTIVE_JOB_STATUSES: JobStatus[] = ['accepted', 'en_route', 'arrived', 'started'];
type ActiveJobStatus = 'accepted' | 'en_route' | 'arrived' | 'started';

/** Pro home: apply, wait for review, or go online and take jobs. */
export function ProHomeScreen() {
  const pro = useProClient();
  const { colors } = useTheme();
  const [profile, setProfile] = useState<ProProfile | null | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setProfile(await pro.getProfile());
    } catch (e) {
      setError(e);
    }
  }, [pro]);
  useEffect(() => {
    void load();
  }, [load]);

  let body: React.ReactNode;
  if (profile === undefined && !error) body = <ActivityIndicator color={colors.primary} style={{ marginTop: 80 }} />;
  else if (error) body = <ErrorBlock error={error} onRetry={load} />;
  else if (!profile) body = <ApplyView onDone={load} />;
  else if (profile.status !== 'active') body = <ReviewView />;
  else body = <ActiveView profile={profile} onChange={setProfile} />;

  return <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>{body}</SafeAreaView>;
}

function ErrorBlock({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  return (
    <View style={{ padding: spacing.xl, gap: spacing.lg, marginTop: 60 }}>
      <AppText tone="muted" align="center">
        {t(getBookingErrorMessageKey(error))}
      </AppText>
      <Button variant="secondary" label={t('common.retry')} onPress={onRetry} />
    </View>
  );
}

function SignOutButton({ onDark = false }: { onDark?: boolean }) {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('home.signOut')} onPress={() => void signOut()} hitSlop={10} style={{ padding: 6 }}>
      <LogOut color={onDark ? colors.onPrimary : colors.textMuted} size={22} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Not a pro yet: choose trades and apply
// ---------------------------------------------------------------------------
function ApplyView({ onDone }: { onDone: () => void }) {
  const pro = useProClient();
  const { account } = useAuth();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (trade: Trade) => setTrades((ts) => (ts.includes(trade) ? ts.filter((x) => x !== trade) : [...ts, trade]));

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      await pro.apply(account?.fullName ?? '', trades);
      onDone();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.xl }}>
        <View style={[styles.rowBetween]}>
          <View />
          <SignOutButton />
        </View>
        <Animated.View entering={FadeInDown.duration(400)} style={{ alignItems: 'center', gap: spacing.md }}>
          <ProWaitingArt width={180} />
          <AppText variant="title" align="center" accessibilityRole="header">
            {t('pro.applyTitle')}
          </AppText>
          <AppText tone="muted" align="center">
            {t('pro.applyBody')}
          </AppText>
        </Animated.View>
        <View style={[styles.wrap, { gap: spacing.md }]}>
          {BOOKABLE_TRADES.map((trade) => {
            const selected = trades.includes(trade);
            return (
              <Pressable
                key={trade}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                onPress={() => toggle(trade)}
                style={[
                  styles.tradeTile,
                  {
                    gap: spacing.sm,
                    padding: spacing.lg,
                    borderRadius: radius.lg,
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.primarySoft : colors.surface,
                  },
                ]}
              >
                <TradeIcon trade={trade} size={48} filled={selected} />
                <AppText variant="bodyStrong" align="center">
                  {t(`trades.${trade}`)}
                </AppText>
                {selected ? (
                  <View style={[styles.check, { backgroundColor: colors.primary }]}>
                    <Check color={colors.onPrimary} size={14} strokeWidth={3} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={{ padding: spacing.xl, gap: spacing.sm }}>
        {error ? (
          <AppText variant="caption" tone="danger" align="center">
            {error}
          </AppText>
        ) : null}
        <Button size="large" label={t('pro.applyCta')} disabled={!trades.length} loading={busy} onPress={apply} />
      </View>
    </View>
  );
}

function ReviewView() {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  return (
    <View style={{ padding: spacing.xl, gap: spacing.lg }}>
      <View style={styles.rowBetween}>
        <View />
        <SignOutButton />
      </View>
      <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing['2xl'] }}>
        <ProWaitingArt width={200} />
        <AppText variant="title" align="center" accessibilityRole="header">
          {t('pro.reviewTitle')}
        </AppText>
        <AppText tone="muted" align="center">
          {t('pro.reviewBody')}
        </AppText>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Active pro: online toggle, live alerts, current job
// ---------------------------------------------------------------------------
function ActiveView({ profile, onChange }: { profile: ProProfile; onChange: (p: ProProfile) => void }) {
  const pro = useProClient();
  const { account } = useAuth();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [offers, setOffers] = useState<JobOffer[]>([]);
  const [jobs, setJobs] = useState<ProJob[] | null>(null);

  const refreshJobs = useCallback(async () => setJobs(await pro.jobs()), [pro]);
  usePolling(refreshJobs, 5000, true);
  const current = jobs?.find((j) => ACTIVE_JOB_STATUSES.includes(j.status)) ?? null;
  usePolling(async () => setOffers(await pro.offers()), 3000, profile.isOnline && !current);

  async function toggleOnline() {
    setToggling(true);
    setToggleError(null);
    try {
      await pro.setOnline(!profile.isOnline);
      onChange({ ...profile, isOnline: !profile.isOnline });
      if (profile.isOnline) setOffers([]);
    } catch (error) {
      setToggleError(t(getBookingErrorMessageKey(error)));
    } finally {
      setToggling(false);
    }
  }

  const online = profile.isOnline;
  const name = account?.fullName?.split(' ')[0] ?? '';

  return (
    <View style={styles.root}>
      {/* Header with the online switch */}
      <View style={[styles.header, { backgroundColor: online ? colors.primary : colors.surface, borderColor: colors.border, padding: spacing.lg, gap: spacing.md }]}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <AppText variant="heading" tone={online ? 'onPrimary' : 'default'}>
              {name ? t('home.greetingName', { name }) : t('home.pro.greeting')}
            </AppText>
            <AppText variant="caption" tone={online ? 'onPrimary' : 'muted'}>
              {t('pro.levelBadge', { level: profile.level })} · {profile.trades.map((tr) => t(`trades.${tr}`)).join(', ')}
            </AppText>
          </View>
          <SignOutButton onDark={online} />
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: online }}
          accessibilityLabel={online ? t('pro.goOffline') : t('pro.goOnline')}
          disabled={toggling}
          onPress={toggleOnline}
          style={[
            styles.switch,
            { borderRadius: radius.pill, backgroundColor: online ? colors.primaryPressed : colors.surfaceRaised, borderColor: online ? colors.onPrimary : colors.border },
          ]}
        >
          <View style={[styles.knob, { backgroundColor: online ? colors.success : colors.textFaint, alignSelf: online ? 'flex-end' : 'flex-start' }]}>
            {toggling ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Power color={colors.onPrimary} size={20} />}
          </View>
          <AppText variant="bodyStrong" tone={online ? 'onPrimary' : 'default'} style={[StyleSheet.absoluteFill, styles.switchText]}>
            {online ? t('pro.online') : t('pro.goOnline')}
          </AppText>
        </Pressable>
        {toggleError ? (
          <AppText variant="caption" tone={online ? 'onPrimary' : 'danger'} align="center" accessibilityLiveRegion="polite">
            {toggleError}
          </AppText>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
        {current ? (
          <CurrentJob job={current} onChanged={refreshJobs} />
        ) : online && offers.length ? (
          offers.map((o) => (
            <OfferCard
              key={o.jobId}
              offer={o}
              onGone={() => setOffers((os) => os.filter((x) => x.jobId !== o.jobId))}
              onAccepted={refreshJobs}
            />
          ))
        ) : (
          <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing['2xl'], opacity: online ? 1 : 0.6 }}>
            <ProWaitingArt width={200} />
            <AppText variant="heading" align="center">
              {online ? t('pro.online') : t('pro.offline')}
            </AppText>
            <AppText tone="muted" align="center">
              {online ? t('pro.onlineBody') : t('pro.offlineBody')}
            </AppText>
            {online ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** A job alert: accept within the matching window (MATCHING.acceptWindowSeconds) or it goes to the next expert. */
function OfferCard({ offer, onGone, onAccepted }: { offer: JobOffer; onGone: () => void; onAccepted: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [seconds, setSeconds] = useState(() => secondsUntil(offer.expiresAt));
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const removeExpiredOffer = useEffectEvent(onGone);
  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = secondsUntil(offer.expiresAt);
      setSeconds(remaining);
      if (remaining === 0) {
        clearInterval(timer);
        removeExpiredOffer();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [offer.expiresAt]);

  const earning = offer.estimatePaise != null ? splitLabour(offer.estimatePaise).pro : null;

  async function act(kind: 'accept' | 'decline') {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'accept') {
        await pro.accept(offer.jobId);
        await onAccepted();
      } else {
        await pro.decline(offer.jobId);
      }
      onGone();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
      setBusy(null);
    }
  }

  const pct = Math.min(1, seconds / MATCHING.acceptWindowSeconds);

  return (
    <Animated.View
      entering={FadeInUp.springify()}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: radius.lg, overflow: 'hidden' }]}
    >
      <View style={{ height: 6, backgroundColor: colors.primarySoft }}>
        <View style={{ height: 6, width: `${pct * 100}%`, backgroundColor: seconds <= 10 ? colors.danger : colors.accent }} />
      </View>
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={[styles.row, { gap: spacing.sm }]}>
            <Zap color={colors.accent} size={18} fill={colors.accent} />
            <AppText variant="bodyStrong">{t('pro.newJob')}</AppText>
          </View>
          <View style={[styles.row, { gap: 4, backgroundColor: seconds <= 10 ? colors.dangerSoft : colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }]}>
            <Clock color={seconds <= 10 ? colors.danger : colors.text} size={14} />
            <AppText variant="caption" style={{ fontWeight: '700' }} accessibilityLiveRegion="polite">
              {t('pro.secondsLeft', { seconds })}
            </AppText>
          </View>
        </View>

        <View style={[styles.row, { gap: spacing.md }]}>
          <TradeIcon trade={offer.trade} size={48} filled />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="heading">{t(`trades.${offer.trade}`)}</AppText>
            {offer.items.map((i, k) => (
              <AppText key={k} tone="muted">
                {getLocalizedText(i.name, language)}
                {i.quantity > 1 ? ` × ${i.quantity}` : ''}
              </AppText>
            ))}
          </View>
        </View>

        <View style={{ gap: spacing.xs }}>
          <View style={[styles.row, { gap: spacing.sm }]}>
            <MapPin color={colors.primary} size={16} />
            <AppText style={{ flex: 1 }}>{offer.area}</AppText>
          </View>
          <View style={[styles.row, { gap: spacing.sm }]}>
            <Clock color={colors.primary} size={16} />
            <AppText>{offer.requestedNow || !offer.slotStart ? t('pro.whenNow') : formatSlotTime(offer.slotStart, t)}</AppText>
          </View>
        </View>

        {earning != null ? (
          <View style={{ backgroundColor: colors.successSoft, borderRadius: radius.md, padding: spacing.md }}>
            <AppText variant="heading" style={{ color: colors.success }}>
              {t('pro.earning', { amount: formatRupees(earning) })}
            </AppText>
          </View>
        ) : null}

        {error ? (
          <AppText variant="caption" tone="danger" align="center">
            {error}
          </AppText>
        ) : null}
        <View style={[styles.row, { gap: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Button variant="secondary" label={t('pro.decline')} loading={busy === 'decline'} disabled={!!busy} onPress={() => act('decline')} />
          </View>
          <View style={{ flex: 2 }}>
            <Button label={t('pro.accept')} loading={busy === 'accept'} disabled={!!busy} onPress={() => act('accept')} />
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

/** The accepted job: address, then on the way → arrived → start (code) → done. */
function CurrentJob({ job, onChanged }: { job: ProJob; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function advance(to: 'en_route' | 'arrived' | 'started' | 'work_done') {
    setBusy(true);
    setError(null);
    try {
      await pro.advance(job.jobId, to, to === 'started' ? code : undefined);
      setCode('');
      await onChanged();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  const earning = job.estimatePaise != null ? splitLabour(job.estimatePaise).pro : null;

  return (
    <Animated.View entering={FadeInDown} style={{ gap: spacing.lg }}>
      <AppText variant="label" tone="muted" style={{ textTransform: 'uppercase' }}>
        {t('pro.currentJob')} · {t(`live.steps.${job.status as ActiveJobStatus}`)}
      </AppText>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md }]}>
        <View style={[styles.row, { gap: spacing.md }]}>
          <TradeIcon trade={job.trade} size={48} filled />
          <View style={{ flex: 1 }}>
            <AppText variant="heading">{t(`trades.${job.trade}`)}</AppText>
            <AppText tone="muted">{t('pro.customer', { name: job.customerName })}</AppText>
          </View>
        </View>
        {job.items.map((i, k) => (
          <AppText key={k}>
            • {getLocalizedText(i.name, language)}
            {i.quantity > 1 ? ` × ${i.quantity}` : ''}
          </AppText>
        ))}
        {job.description ? <AppText tone="muted">“{job.description}”</AppText> : null}
        <View style={[styles.row, { gap: spacing.sm, alignItems: 'flex-start' }]}>
          <MapPin color={colors.primary} size={18} />
          <AppText style={{ flex: 1 }}>{job.address}</AppText>
        </View>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Clock color={colors.primary} size={18} />
          <AppText>{job.requestedNow || !job.slotStart ? t('pro.whenNow') : formatSlotTime(job.slotStart, t)}</AppText>
        </View>
        {earning != null ? (
          <AppText variant="bodyStrong" style={{ color: colors.success }}>
            {t('pro.earning', { amount: formatRupees(earning) })}
          </AppText>
        ) : null}
      </View>

      {error ? (
        <AppText variant="caption" tone="danger" align="center">
          {error}
        </AppText>
      ) : null}

      {job.status === 'accepted' ? (
        <Button size="large" label={t('pro.startOnWay')} icon={<Navigation color={colors.onPrimary} size={20} />} loading={busy} onPress={() => advance('en_route')} />
      ) : null}
      {job.status === 'en_route' ? (
        <Button size="large" label={t('pro.arrived')} icon={<MapPin color={colors.onPrimary} size={20} />} loading={busy} onPress={() => advance('arrived')} />
      ) : null}
      {job.status === 'arrived' ? (
        <View style={{ gap: spacing.md }}>
          <TextField
            label={t('pro.enterCode')}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
          />
          <Button size="large" label={t('pro.startWork')} disabled={code.length !== 4} loading={busy} onPress={() => advance('started')} />
        </View>
      ) : null}
      {job.status === 'started' ? (
        <Button size="large" label={t('pro.workDone')} icon={<Check color={colors.onPrimary} size={20} />} loading={busy} onPress={() => advance('work_done')} />
      ) : null}
    </Animated.View>
  );
}

function secondsUntil(isoTime: string) {
  return Math.max(0, Math.round((Date.parse(isoTime) - Date.now()) / 1000));
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  tradeTile: { flexBasis: '46%', flexGrow: 1, alignItems: 'center', borderWidth: 1.5 },
  check: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  header: { borderBottomWidth: 1 },
  card: { borderWidth: 1.5 },
  switch: { height: 56, borderWidth: 1.5, padding: 4, justifyContent: 'center' },
  knob: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  switchText: { textAlign: 'center', textAlignVertical: 'center', lineHeight: 56, zIndex: 0 },
});
