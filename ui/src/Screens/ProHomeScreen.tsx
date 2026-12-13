import { BookingError, useAuth, useProClient, usePolling, type JobOffer, type JobStatus, type MyCrew, type ProJob, type ProProfile, type ProStatus } from '@fixzeo/api-client';
import {
  BOOKABLE_TRADES,
  formatSlotTime,
  getBookingErrorMessageKey,
  getLocalizedText,
  SosButton,
  TicketStatus,
  TradeIcon,
  useShareLocation,
} from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees, MATCHING, splitLabour, type Trade } from '@fixzeo/shared';
import { AppText, Button, ProWaitingArt, TextField, useTheme } from '@fixzeo/ui';
import { Check, Clock, LogOut, MapPin, Navigation, Power, Users, X } from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { LanguageButton } from '../Components/LanguageButton';
import { ConfirmRow } from '../Components/ConfirmRow';
import { PartnerJob, ProCrewScreen, RequestsForMe, TeamOnJob } from './ProCrewScreen';
import { ProExtensionForm } from './ProExtensionForm';
import { ProQuoteBuilder } from './ProQuoteBuilder';
import { ProVerification } from './ProVerification';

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
  // First load: the error is still empty, so only the result is set (load() clears it on retry).
  useEffect(() => {
    let active = true;
    pro.getProfile().then(
      (p) => active && setProfile(p),
      (e: unknown) => active && setError(e),
    );
    return () => {
      active = false;
    };
  }, [pro]);

  let body: React.ReactNode;
  if (profile === undefined && !error) body = <ActivityIndicator color={colors.primary} style={{ marginTop: 80 }} />;
  else if (error) body = <ErrorBlock error={error} onRetry={load} />;
  else if (!profile) body = <ApplyView onDone={load} />;
  else if (profile.status === 'applied' || profile.status === 'verifying' || profile.status === 'training')
    body = <ProVerification header={<HeaderActions />} />;
  else if (profile.status !== 'active') body = <ReviewView status={profile.status} />;
  else body = <ActiveView profile={profile} onChange={setProfile} />;

  const dark = !!profile && profile.status === 'active' && profile.isOnline;
  return <SafeAreaView style={[styles.root, { backgroundColor: dark ? colors.night : colors.background }]}>{body}</SafeAreaView>;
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

/** Language (the pro app has no Account tab) and sign out. */
function HeaderActions({ onDark = false }: { onDark?: boolean }) {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  // Sign out asks once first: the icon sits next to the language button and is easy to hit by mistake.
  const [asking, setAsking] = useState(false);
  const fg = onDark ? colors.onPrimary : colors.textMuted;
  if (asking) {
    return (
      <View style={[styles.row, { gap: spacing.xs }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('pro.signOutYes')}
          onPress={() => void signOut()}
          style={[styles.row, { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.danger }]}
        >
          <LogOut color={colors.onPrimary} size={16} />
          <AppText variant="label" style={{ color: colors.onPrimary }}>
            {t('pro.signOutYes')}
          </AppText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={() => setAsking(false)} hitSlop={10} style={{ padding: 6 }}>
          <X color={fg} size={20} />
        </Pressable>
      </View>
    );
  }
  return (
    <View style={[styles.row, { gap: spacing.sm }]}>
      <LanguageButton onDark={onDark} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('home.signOut')} onPress={() => setAsking(true)} hitSlop={10} style={{ padding: 6 }}>
        <LogOut color={fg} size={22} />
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Not a pro yet: choose trades and apply
// ---------------------------------------------------------------------------
function ApplyView({ onDone }: { onDone: () => void }) {
  const pro = useProClient();
  const { account } = useAuth();
  const { t } = useTranslation();
  const { colors, spacing, radius, shadows } = useTheme();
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
          <HeaderActions />
        </View>
        <Animated.View
          entering={FadeInDown.duration(400)}
          style={{ alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl }}
        >
          <ProWaitingArt width={160} />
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
                style={({ pressed }) => [
                  styles.tradeTile,
                  {
                    gap: spacing.sm,
                    padding: spacing.lg,
                    borderRadius: radius.lg,
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.accentSoft : pressed ? colors.background : colors.surface,
                    boxShadow: selected ? shadows.raised : shadows.card,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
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
      <View style={{ padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
        {error ? (
          <AppText variant="caption" tone="danger" align="center">
            {error}
          </AppText>
        ) : null}
        <AppText variant="caption" tone="muted" align="center">
          {trades.length ? t('pro.applyNext') : t('pro.applyPick')}
        </AppText>
        <Button size="large" label={t('pro.applyCta')} disabled={!trades.length} loading={busy} onPress={apply} />
      </View>
    </View>
  );
}

/** Copy for each non-active status; applied, verifying and training all read as "under review". */
const STATUS_COPY = {
  paused: ['pro.pausedTitle', 'pro.pausedBody'],
  suspended: ['pro.suspendedTitle', 'pro.suspendedBody'],
  rejected: ['pro.rejectedTitle', 'pro.rejectedBody'],
} as const;

function ReviewView({ status }: { status: ProStatus }) {
  const { t } = useTranslation();
  const [titleKey, bodyKey] = status === 'paused' || status === 'suspended' || status === 'rejected' ? STATUS_COPY[status] : (['pro.reviewTitle', 'pro.reviewBody'] as const);
  const { colors, spacing, radius, shadows } = useTheme();
  return (
    <View style={{ padding: spacing.xl, gap: spacing.lg }}>
      <View style={styles.rowBetween}>
        <View />
        <HeaderActions />
      </View>
      <Animated.View
        entering={FadeInDown.duration(400)}
        style={{
          alignItems: 'center',
          gap: spacing.md,
          marginTop: spacing.xl,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.xl,
          padding: spacing.xl,
          boxShadow: shadows.card,
        }}
      >
        <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, alignSelf: 'stretch', alignItems: 'center' }}>
          <ProWaitingArt width={180} />
        </View>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Clock color={colors.primary} size={22} />
          <AppText variant="title" align="center" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {t(titleKey)}
          </AppText>
        </View>
        <AppText tone="muted" align="center">
          {t(bodyKey)}
        </AppText>
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Active pro: online toggle, live alerts, current job. The screen turns dark while online.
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
  const [showCrew, setShowCrew] = useState(false);
  const [crew, setCrew] = useState<MyCrew | null>(null);
  // A short note at the top: an alert someone else took, or the job just finished.
  const [notice, setNotice] = useState<{ text: string; tone: 'good' | 'info' } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  const refreshJobs = useCallback(async () => setJobs(await pro.jobs()), [pro]);
  usePolling(refreshJobs, 5000, !showCrew);
  // Team invites, and requests from a team leader to come along or take a job.
  const refreshCrew = useCallback(async () => setCrew(await pro.myCrew()), [pro]);
  usePolling(refreshCrew, 10_000, !showCrew);
  const teamInvite = crew?.invitesForMe[0]?.crewName ?? null;
  // A job on the move comes first; booked jobs waiting for their time (a later day of a multi-day
  // job, or a slot tomorrow) follow, and new offers can still come in until the pro sets off.
  const open = (jobs ?? []).filter((j) => ACTIVE_JOB_STATUSES.includes(j.status));
  const live = open.find((j) => j.status !== 'accepted') ?? null;
  const waiting = open.filter((j) => j !== live);
  usePolling(async () => setOffers(await pro.offers()), 3000, profile.isOnline && !live);
  // While online and free, share position (about once a minute) so nearby jobs reach this pro.
  useShareLocation(profile.isOnline && !live, pro.pingLocation, 60_000, 100);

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
  const fg = online ? colors.onInk : colors.text;
  const fgMuted = online ? colors.onInkMuted : colors.textMuted;
  const showJob = (j: ProJob) =>
    j.role === 'partner' ? (
      <PartnerJob key={j.jobId} job={j} onChanged={refreshJobs} onDark={online} />
    ) : (
      <CurrentJob
        key={j.jobId}
        job={j}
        onChanged={refreshJobs}
        onDark={online}
        onFinished={(earning) =>
          setNotice({ tone: 'good', text: earning != null ? t('pro.doneNote', { amount: formatRupees(earning) }) : t('pro.doneNoteNoPay') })
        }
      />
    );

  if (showCrew) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ProCrewScreen onBack={() => setShowCrew(false)} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: online ? colors.night : colors.background }]}>
      {/* The header scrolls with the jobs, so a job in progress gets the whole screen. */}
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <AppText variant="title" accessibilityRole="header" style={{ color: fg }}>
              {name ? t('home.greetingName', { name }) : t('home.pro.greeting')}
            </AppText>
            <AppText variant="caption" style={{ color: fgMuted }}>
              {t('pro.levelBadge', { level: profile.level })}, {profile.trades.map((tr) => t(`trades.${tr}`)).join(', ')}
            </AppText>
          </View>
          <HeaderActions onDark={online} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={teamInvite ? t('pro.crew.inviteBanner', { crew: teamInvite }) : t('pro.crew.open')}
          onPress={() => setShowCrew(true)}
          style={[styles.row, { gap: spacing.sm, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: online ? 'rgba(255,255,255,0.12)' : colors.primarySoft }]}
        >
          <Users color={online ? colors.onInk : colors.primary} size={18} />
          <AppText variant="label" style={{ color: online ? colors.onInk : colors.primaryText }}>
            {teamInvite ? t('pro.crew.inviteBanner', { crew: teamInvite }) : t('pro.crew.open')}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: online }}
          accessibilityLabel={online ? t('pro.goOffline') : t('pro.goOnline')}
          disabled={toggling}
          onPress={toggleOnline}
          style={[styles.switch, { borderRadius: radius.pill, backgroundColor: online ? colors.accent : colors.surfaceRaised }]}
        >
          <View style={[styles.knob, { backgroundColor: online ? colors.night : colors.primary, alignSelf: online ? 'flex-end' : 'flex-start' }]}>
            {toggling ? (
              <ActivityIndicator color={online ? colors.onInk : colors.onPrimary} size="small" />
            ) : (
              <Power color={online ? colors.onInk : colors.onPrimary} size={20} />
            )}
          </View>
          <AppText variant="bodyStrong" style={[StyleSheet.absoluteFill, styles.switchText, { color: online ? colors.night : colors.text }]}>
            {online ? t('pro.online') : t('pro.goOnline')}
          </AppText>
        </Pressable>
        {toggleError ? (
          <AppText variant="caption" style={{ color: online ? colors.onInk : colors.danger }} align="center" accessibilityLiveRegion="polite">
            {toggleError}
          </AppText>
        ) : null}
        {notice ? (
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.row, { gap: spacing.sm, borderRadius: radius.lg, padding: spacing.md, backgroundColor: notice.tone === 'good' ? colors.successSoft : colors.surfaceRaised }]}
          >
            {notice.tone === 'good' ? <Check color={colors.success} size={20} /> : <Clock color={colors.textMuted} size={20} />}
            <AppText variant="bodyStrong" style={{ flex: 1, color: notice.tone === 'good' ? colors.success : colors.text }}>
              {notice.text}
            </AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => setNotice(null)} hitSlop={10}>
              <X color={colors.textMuted} size={18} />
            </Pressable>
          </View>
        ) : null}
        {crew?.requestsForMe.length ? (
          <RequestsForMe
            requests={crew.requestsForMe}
            onChanged={async () => {
              await Promise.all([refreshCrew(), refreshJobs()]);
            }}
          />
        ) : null}
        {live ? showJob(live) : null}
        {waiting.map(showJob)}
        {live ? null : online && offers.length ? (
          offers.map((o) => (
            <OfferCard
              key={o.jobId}
              offer={o}
              onGone={() => setOffers((os) => os.filter((x) => x.jobId !== o.jobId))}
              onTaken={() => setNotice({ tone: 'info', text: t('book.errors.offer_taken') })}
              onAccepted={refreshJobs}
            />
          ))
        ) : waiting.length ? null : (
          <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing.xl }}>
            <ProWaitingArt width={200} />
            <AppText variant="title" align="center" style={{ color: fg }}>
              {online ? t('pro.waitingTitle') : t('pro.offline')}
            </AppText>
            <AppText align="center" style={{ color: fgMuted }}>
              {online ? t('pro.onlineBody') : t('pro.offlineBody')}
            </AppText>
            {online ? <ActivityIndicator color={colors.accent} /> : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** Round countdown: the ring empties as the accept window runs out. */
function CountdownRing({ seconds, fraction }: { seconds: number; fraction: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const size = 56;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const urgent = seconds <= 10;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={t('pro.secondsLeft', { seconds })} accessibilityLiveRegion="polite">
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.primarySoft} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={urgent ? colors.danger : colors.primary}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - fraction)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <AppText variant="number" style={{ color: urgent ? colors.danger : colors.text }}>
        {seconds}
      </AppText>
    </View>
  );
}

/** A job alert: accept within the matching window (MATCHING.acceptWindowSeconds) or it goes to the next expert. */
function OfferCard({ offer, onGone, onTaken, onAccepted }: { offer: JobOffer; onGone: () => void; onTaken: () => void; onAccepted: () => Promise<void> }) {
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
      // Someone else was quicker: the alert goes, with a note saying why.
      if (e instanceof BookingError && e.code === 'offer_taken') {
        onTaken();
        onGone();
        return;
      }
      setError(t(getBookingErrorMessageKey(e)));
      setBusy(null);
    }
  }

  return (
    <Animated.View
      entering={FadeInUp.springify()}
      style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md }}
    >
      <View style={styles.rowBetween}>
        <TicketStatus onLight>{t('pro.newJob')}</TicketStatus>
        <CountdownRing seconds={seconds} fraction={Math.min(1, seconds / MATCHING.acceptWindowSeconds)} />
      </View>

      <View style={{ gap: 2 }}>
        <AppText variant="title">{t(`trades.${offer.trade}`)}</AppText>
        {offer.items.map((i, k) => (
          <AppText key={k} tone="muted">
            {getLocalizedText(i.name, language)}
            {i.quantity > 1 ? ` × ${i.quantity}` : ''}
          </AppText>
        ))}
      </View>

      <View style={[styles.row, styles.wrap, { gap: spacing.lg }]}>
        <View style={[styles.row, { gap: spacing.xs }]}>
          <MapPin color={colors.primary} size={16} />
          <AppText variant="bodyStrong">{offer.area}</AppText>
        </View>
        <View style={[styles.row, { gap: spacing.xs }]}>
          <Clock color={colors.primary} size={16} />
          <AppText variant="bodyStrong">{offer.requestedNow || !offer.slotStart ? t('pro.whenNow') : formatSlotTime(offer.slotStart, t)}</AppText>
        </View>
      </View>

      {earning != null ? (
        <AppText variant="display" style={{ color: colors.primary, fontVariant: ['tabular-nums'] }}>
          {t('pro.earning', { amount: formatRupees(earning) })}
        </AppText>
      ) : null}

      {error ? (
        <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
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
    </Animated.View>
  );
}

/**
 * The accepted job: address, then on the way, arrived, start (with the code), done.
 * An inspection visit adds a step after starting: send a quote, wait for the customer's approval,
 * then do the work and mark it done.
 */
function CurrentJob({
  job,
  onChanged,
  onDark,
  onFinished,
}: {
  job: ProJob;
  onChanged: () => Promise<void>;
  onDark: boolean;
  /** After "Work done": what the pro earns for the job, if known. */
  onFinished: (earningPaise: number | null) => void;
}) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [extending, setExtending] = useState(false);
  const earning = job.estimatePaise != null ? splitLabour(job.estimatePaise).pro : null;
  const inspection = job.jobType === 'diagnose_and_fix';
  const canFinish = job.status === 'started' && (!inspection || job.caseStatus === 'approved');
  // The customer sees the expert on a map while they are on the way, while this screen is open.
  const sharing = useShareLocation(job.status === 'en_route', pro.pingLocation);
  const [returning, setReturning] = useState(false);
  // "Can't go" and "Work done" can't be undone, so each asks once.
  const [ask, setAsk] = useState<'return' | 'done' | null>(null);

  /** A member who was given this job by the leader can't go: it goes back to the leader. */
  async function handBack() {
    setReturning(true);
    setError(null);
    try {
      await pro.returnJob(job.jobId);
      setAsk(null);
      await onChanged();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setReturning(false);
    }
  }

  async function advance(to: 'en_route' | 'arrived' | 'started' | 'work_done') {
    setBusy(true);
    setError(null);
    try {
      await pro.advance(job.jobId, to, to === 'started' ? code : undefined);
      setCode('');
      setAsk(null);
      if (to === 'work_done') onFinished(earning);
      await onChanged();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  if (extending) {
    return (
      <Animated.View entering={FadeInDown} style={{ backgroundColor: onDark ? colors.background : colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg }}>
        <ProExtensionForm
          job={job}
          onBack={() => setExtending(false)}
          onSent={async () => {
            setExtending(false);
            await onChanged();
          }}
        />
      </Animated.View>
    );
  }

  if (quoting) {
    return (
      <Animated.View entering={FadeInDown} style={{ backgroundColor: onDark ? colors.background : colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg }}>
        <ProQuoteBuilder
          job={job}
          onBack={() => setQuoting(false)}
          onSent={async () => {
            setQuoting(false);
            await onChanged();
          }}
        />
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeInDown} style={{ gap: spacing.md }}>
      <AppText variant="heading" accessibilityRole="header" style={{ color: onDark ? colors.onInk : colors.text }}>
        {job.status === 'accepted' ? t('pro.bookedJob') : t('pro.currentJob')}
      </AppText>
      <View style={{ backgroundColor: onDark ? colors.background : colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md }}>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <TicketStatus onLight>{t(`live.steps.${job.status as ActiveJobStatus}`)}</TicketStatus>
          {job.visitNo > 1 ? (
            <AppText variant="label" tone="primary">
              {t('pro.extend.day', { n: job.visitNo })}
            </AppText>
          ) : null}
        </View>
        {/* SOS first, so it is on screen in an emergency without scrolling. */}
        {job.status === 'en_route' || job.status === 'arrived' || job.status === 'started' ? (
          <SosButton onRaise={(where) => pro.raiseSos(job.jobId, where)} />
        ) : null}
        <View style={{ gap: 2 }}>
          <AppText variant="title">{t(`trades.${job.trade}`)}</AppText>
          <AppText tone="muted">{t('pro.customer', { name: job.customerName })}</AppText>
        </View>
        {job.items.length ? (
          <View style={{ gap: 2 }}>
            {job.items.map((i, k) => (
              <AppText key={k}>
                {getLocalizedText(i.name, language)}
                {i.quantity > 1 ? ` × ${i.quantity}` : ''}
              </AppText>
            ))}
          </View>
        ) : null}
        {job.description ? <AppText tone="muted">“{job.description}”</AppText> : null}
        {job.visitNo > 1 && job.handover ? (
          <View style={{ gap: 2, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md }}>
            <AppText variant="label">{t('pro.extend.doneSoFar')}</AppText>
            <AppText>{job.handover.done}</AppText>
            <AppText variant="label" style={{ marginTop: spacing.xs }}>
              {t('pro.extend.leftToDo')}
            </AppText>
            <AppText>{job.handover.left}</AppText>
          </View>
        ) : null}
        <View style={[styles.row, { gap: spacing.sm, alignItems: 'flex-start' }]}>
          <MapPin color={colors.primary} size={18} />
          <AppText style={{ flex: 1 }}>{job.address}</AppText>
        </View>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Clock color={colors.primary} size={18} />
          <AppText>{job.requestedNow || !job.slotStart ? t('pro.whenNow') : formatSlotTime(job.slotStart, t)}</AppText>
        </View>
        {earning != null ? (
          <AppText variant="heading" tone="primary" style={{ fontVariant: ['tabular-nums'] }}>
            {t('pro.earning', { amount: formatRupees(earning) })}
          </AppText>
        ) : null}

        {error ? (
          <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}

        {job.sentBy ? (
          <View style={{ gap: spacing.sm, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md }}>
            <AppText variant="bodyStrong">{t('pro.crew.job.sentBy', { leader: job.sentBy.giverName, crew: job.sentBy.crewName })}</AppText>
            {job.status === 'accepted' && ask === 'return' ? (
              <ConfirmRow
                text={t('pro.crew.job.cantGoConfirm', { leader: job.sentBy.giverName })}
                yes={t('pro.crew.job.cantGoYes')}
                busy={returning}
                onYes={() => void handBack()}
                onNo={() => setAsk(null)}
              />
            ) : job.status === 'accepted' ? (
              <Button variant="secondary" label={t('pro.crew.job.cantGo')} onPress={() => setAsk('return')} />
            ) : null}
          </View>
        ) : null}
        {job.canAsk ? <TeamOnJob job={job} onChanged={onChanged} /> : null}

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
              outlined
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              maxLength={4}
            />
            <Button size="large" label={t('pro.startWork')} disabled={code.length !== 4} loading={busy} onPress={() => advance('started')} />
          </View>
        ) : null}
        {job.status === 'started' && inspection && job.caseStatus === 'inspected' ? (
          <View style={{ gap: spacing.md }}>
            <AppText tone="muted">{t('pro.quote.inspectHint')}</AppText>
            <Button size="large" label={t('pro.quote.make')} onPress={() => setQuoting(true)} />
          </View>
        ) : null}
        {job.status === 'started' && inspection && job.caseStatus === 'quoted' && job.quote ? (
          <View style={{ gap: spacing.md }}>
            <AppText variant="bodyStrong">{t('pro.quote.waiting', { total: formatRupees(job.quote.totalPaise) })}</AppText>
            <ActivityIndicator color={colors.primary} />
            <Button variant="secondary" label={t('pro.quote.edit')} onPress={() => setQuoting(true)} />
          </View>
        ) : null}
        {job.status === 'started' && inspection && job.caseStatus === 'approved' && job.quote ? (
          <AppText variant="bodyStrong" style={{ color: colors.success }}>
            {t('pro.quote.approved', { total: formatRupees(job.quote.totalPaise) })}
          </AppText>
        ) : null}
        {canFinish && ask === 'done' ? (
          <ConfirmRow text={t('pro.workDoneConfirm')} yes={t('pro.workDoneYes')} busy={busy} onYes={() => void advance('work_done')} onNo={() => setAsk(null)} />
        ) : canFinish ? (
          <Button size="large" label={t('pro.workDone')} icon={<Check color={colors.onPrimary} size={20} />} onPress={() => setAsk('done')} />
        ) : null}
        {canFinish && job.extension?.status === 'pending' ? (
          <View style={{ gap: spacing.xs }}>
            <AppText variant="bodyStrong" align="center">
              {t('pro.extend.waiting', { when: formatSlotTime(job.extension.slotStart, t) })}
            </AppText>
            <Button variant="ghost" label={t('pro.extend.change')} onPress={() => setExtending(true)} />
          </View>
        ) : null}
        {canFinish && job.extension?.status === 'declined' ? (
          <AppText variant="caption" tone="danger" align="center">
            {t('pro.extend.declined')}
          </AppText>
        ) : null}
        {canFinish && job.extension?.status !== 'pending' ? (
          <Button variant="secondary" label={t('pro.extend.open')} onPress={() => setExtending(true)} />
        ) : null}
        {job.status === 'started' && inspection && job.caseStatus === 'approved' ? (
          <Button variant="ghost" label={t('pro.quote.edit')} onPress={() => setQuoting(true)} />
        ) : null}
        {sharing === 'sharing' ? (
          <AppText variant="caption" tone="muted" align="center">
            {t('pro.sharingLocation')}
          </AppText>
        ) : null}
        {sharing === 'failing' ? (
          <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
            {t('pro.locationNotSent')}
          </AppText>
        ) : null}
        {sharing === 'denied' ? (
          <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
            {t('pro.locationOff')}
          </AppText>
        ) : null}
      </View>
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
  tradeTile: { flexBasis: '46%', flexGrow: 1, alignItems: 'center', minHeight: 128, justifyContent: 'center' },
  check: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  switch: { height: 60, padding: 5, justifyContent: 'center' },
  knob: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  switchText: { textAlign: 'center', textAlignVertical: 'center', lineHeight: 60, zIndex: 0 },
});
