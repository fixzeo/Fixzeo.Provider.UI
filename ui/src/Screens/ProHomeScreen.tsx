import { BookingError, useAuth, useProClient, usePolling, type JobOffer, type JobStatus, type MyCrew, type ProJob, type ProProfile, type ProStatus } from '@fixzeo/api-client';
import {
  BOOKABLE_TRADES,
  formatSlotTime,
  getBookingErrorMessageKey,
  getLocalizedText,
  SosButton,
  TradeIcon,
  useShareLocation,
} from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees, MATCHING, splitLabour, type Trade } from '@fixzeo/shared';
import { AppText, Button, Card, Divider, InfoRow, ProgressSteps, ProWaitingArt, StatusPill, TextField, Toggle, useTheme, type PillTone } from '@fixzeo/ui';
import { Check, Clock, LogOut, MapPin, Navigation, Store, UserRound, Users, Wallet, Wrench, X, Zap } from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { LanguageButton } from '../Components/LanguageButton';
import { ConfirmRow } from '../Components/ConfirmRow';
import { PartnerJob, ProCrewScreen, RequestsForMe, TeamOnJob } from './ProCrewScreen';
import { ProAppliancesScreen } from './ProAppliancesScreen';
import { BusinessCard } from './ProBusinessCard';
import { BellButton, NotificationsProvider, NotificationsScreen, totalOf, useNotifications } from './ProNotifications';
import { ProShopScreen } from './ProShopScreen';
import { CollectCashCard, ProEarningsScreen } from './ProEarningsScreen';
import { ProExtensionForm } from './ProExtensionForm';
import { JobExtras } from './ProJobExtras';
import { ProQuoteBuilder } from './ProQuoteBuilder';
import { ProVerification } from './ProVerification';
import { ProWorkshop } from './ProWorkshop';

const ACTIVE_JOB_STATUSES: JobStatus[] = ['accepted', 'en_route', 'arrived', 'started'];
type ActiveJobStatus = 'accepted' | 'en_route' | 'arrived' | 'started';
const JOB_PILL_TONE: Record<ActiveJobStatus, PillTone> = { accepted: 'neutral', en_route: 'info', arrived: 'info', started: 'success' };

/** Pro home: apply, wait for review, or go online and take jobs. */
export function ProHomeScreen() {
  const pro = useProClient();
  const { colors, spacing } = useTheme();
  const [profile, setProfile] = useState<ProProfile | null | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  // The shop owner's screens are open to anyone who signs in here, whether or not he is an expert.
  const [showShop, setShowShop] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  // "Open appliance repair" on a workshop page returns home straight into the appliance screen.
  const [startAppliances, setStartAppliances] = useState(false);
  const openShop = () => {
    setStartAppliances(false);
    setShowShop(true);
  };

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
  if (showInbox) body = <NotificationsScreen onBack={() => setShowInbox(false)} />;
  else if (showShop)
    body = (
      <ProShopScreen
        onBack={() => setShowShop(false)}
        canRepair={profile?.status === 'active'}
        onAppliances={() => {
          setStartAppliances(true);
          setShowShop(false);
        }}
      />
    );
  else if (profile === undefined && !error) body = <ActivityIndicator color={colors.primary} style={{ marginTop: spacing['3xl'] }} />;
  else if (error) body = <ErrorBlock error={error} onRetry={load} />;
  else if (!profile) body = <ApplyView onDone={load} onShop={openShop} />;
  else if (profile.status === 'applied' || profile.status === 'verifying' || profile.status === 'training')
    body = <WithBusiness onShop={openShop}><ProVerification header={<HeaderActions />} /></WithBusiness>;
  else if (profile.status !== 'active') body = <WithBusiness onShop={openShop}><ReviewView status={profile.status} /></WithBusiness>;
  else body = <ActiveView profile={profile} onChange={setProfile} onShop={openShop} startAppliances={startAppliances} />;

  // An active pro's home has a navy header, so the status bar area matches it.
  const navyTop = !showInbox && !showShop && !!profile && profile.status === 'active';
  return (
    <NotificationsProvider openInbox={() => setShowInbox(true)}>
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: navyTop ? colors.night : colors.background }]}>
        {body}
      </SafeAreaView>
    </NotificationsProvider>
  );
}

/** A personal profile that is still being reviewed (or was not approved) can still add a business to the account. */
function WithBusiness({ onShop, children }: { onShop: () => void; children: React.ReactNode }) {
  const { colors, spacing } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{children}</View>
      <View style={{ padding: spacing.lg, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
        <BusinessCard onPress={onShop} />
      </View>
    </View>
  );
}

function ErrorBlock({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  return (
    <View style={{ padding: spacing.xl, gap: spacing.lg, marginTop: spacing['2xl'] }}>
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
          style={[styles.row, { gap: spacing.xs, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.danger }]}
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
      <BellButton onDark={onDark} />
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
function ApplyView({ onDone, onShop }: { onDone: () => void; onShop: () => void }) {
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
                    borderWidth: selected ? 2 : 0,
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.accentSoft : pressed ? colors.background : colors.surface,
                    boxShadow: selected ? shadows.raised : shadows.card,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <TradeIcon trade={trade} size={56} round navy />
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
        <Button variant="warm" size="large" label={t('pro.applyCta')} disabled={!trades.length} loading={busy} onPress={apply} />
        <Button variant="ghost" label={t('proShop.ownMine')} onPress={onShop} />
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
function ActiveView({
  profile,
  onChange,
  onShop,
  startAppliances,
}: {
  profile: ProProfile;
  onChange: (p: ProProfile) => void;
  onShop: () => void;
  startAppliances: boolean;
}) {
  const pro = useProClient();
  const { account } = useAuth();
  const { t } = useTranslation();
  const { colors, spacing, radius, shadows } = useTheme();
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [offers, setOffers] = useState<JobOffer[]>([]);
  const [jobs, setJobs] = useState<ProJob[] | null>(null);
  const [showCrew, setShowCrew] = useState(false);
  const [showEarnings, setShowEarnings] = useState(false);
  const [showAppliances, setShowAppliances] = useState(startAppliances);
  // Material requests waiting for a shop to answer, and repairs under way at a workshop: a dot on the business button.
  const { counts } = useNotifications();
  const pendingBusiness = totalOf(counts.shopOrders) + totalOf(counts.shopRepairs);
  // Right after "Work done": the cash to take from the customer.
  const [collect, setCollect] = useState<{ jobId: string; totalPaise: number } | null>(null);
  const [crew, setCrew] = useState<MyCrew | null>(null);
  // A short note at the top: an alert someone else took, or the job just finished.
  const [notice, setNotice] = useState<{ text: string; tone: 'good' | 'info' } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Until the first list arrives the screen shows a spinner (or the error), never "no jobs".
  const [jobsError, setJobsError] = useState<unknown>(null);
  const refreshJobs = useCallback(async () => {
    try {
      setJobs(await pro.jobs());
      setJobsError(null);
    } catch (e) {
      setJobsError(e);
      throw e;
    }
  }, [pro]);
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
  const showJob = (j: ProJob) =>
    j.role === 'partner' ? (
      <PartnerJob key={j.jobId} job={j} onChanged={refreshJobs} />
    ) : (
      <CurrentJob
        key={j.jobId}
        job={j}
        onChanged={refreshJobs}
        onFinished={(earning, jobId, billPaise) => {
          setCollect(billPaise > 0 ? { jobId, totalPaise: billPaise } : null);
          setNotice({ tone: 'good', text: earning != null ? t('pro.doneNote', { amount: formatRupees(earning) }) : t('pro.doneNoteNoPay') });
        }}
      />
    );

  if (showCrew) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ProCrewScreen onBack={() => setShowCrew(false)} />
      </View>
    );
  }
  if (showAppliances) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ProAppliancesScreen onBack={() => setShowAppliances(false)} />
      </View>
    );
  }
  if (showEarnings) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ProEarningsScreen onBack={() => setShowEarnings(false)} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* The header scrolls with the jobs, so a job in progress gets the whole screen. */}
      <ScrollView contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
        <View
          style={{
            backgroundColor: colors.night,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.md,
            paddingBottom: spacing.xl,
            gap: spacing.lg,
            borderBottomLeftRadius: radius.xl,
            borderBottomRightRadius: radius.xl,
          }}
        >
          <View style={[styles.rowBetween, { gap: spacing.sm }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="caption" style={{ color: colors.onInkMuted }} numberOfLines={1}>
                {t('pro.levelBadge', { level: profile.level })} · {profile.trades.map((tr) => t(`trades.${tr}`)).join(', ')}
              </AppText>
              <AppText variant="title" accessibilityRole="header" style={{ color: colors.onInk }} numberOfLines={1}>
                {name ? t('home.greetingName', { name }) : t('home.pro.greeting')}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('pro.earn.open')}
              onPress={() => setShowEarnings(true)}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: pressed ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.12)' }]}
            >
              <Wallet color={colors.onInk} size={20} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('proAppliances.entry')}
              onPress={() => setShowAppliances(true)}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: pressed ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.12)' }]}
            >
              <Wrench color={colors.onInk} size={20} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('proShop.entry')}
              onPress={onShop}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: pressed ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.12)' }]}
            >
              <Store color={colors.onInk} size={20} />
              {pendingBusiness > 0 ? <View style={[styles.badge, { backgroundColor: colors.warm, borderColor: colors.night }]} /> : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={teamInvite ? t('pro.crew.inviteBanner', { crew: teamInvite }) : t('pro.crew.open')}
              onPress={() => setShowCrew(true)}
              style={({ pressed }) => [styles.roundButton, { backgroundColor: pressed ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.12)' }]}
            >
              <Users color={colors.onInk} size={20} />
              {teamInvite ? <View style={[styles.badge, { backgroundColor: colors.warm, borderColor: colors.night }]} /> : null}
            </Pressable>
            <HeaderActions onDark />
          </View>
          {teamInvite ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('pro.crew.inviteBanner', { crew: teamInvite })}
              onPress={() => setShowCrew(true)}
              style={[styles.row, { gap: spacing.sm, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.warm }]}
            >
              <Users color={colors.onWarm} size={18} />
              <AppText variant="bodyStrong" style={{ flex: 1, color: colors.onWarm }}>
                {t('pro.crew.inviteBanner', { crew: teamInvite })}
              </AppText>
            </Pressable>
          ) : null}
          <View
            style={[
              styles.row,
              {
                gap: spacing.md,
                borderRadius: radius.lg,
                paddingLeft: spacing.lg,
                paddingRight: spacing.sm,
                paddingVertical: spacing.sm,
                borderWidth: 1,
                backgroundColor: online ? 'rgba(31,138,76,0.18)' : 'rgba(255,255,255,0.06)',
                borderColor: online ? 'rgba(31,138,76,0.45)' : 'rgba(255,255,255,0.12)',
              },
            ]}
          >
            <View style={[styles.dot, { backgroundColor: online ? colors.success : colors.onInkMuted }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong" style={{ color: colors.onInk }}>
                {online ? t('pro.online') : t('pro.offline')}
              </AppText>
              <AppText variant="caption" style={{ color: colors.onInkMuted }}>
                {online ? t('pro.onlineBody') : t('pro.offlineBody')}
              </AppText>
            </View>
            <Toggle
              value={online}
              onChange={() => void toggleOnline()}
              busy={toggling}
              accessibilityLabel={online ? t('pro.goOffline') : t('pro.goOnline')}
            />
          </View>
          {toggleError ? (
            <AppText variant="caption" style={{ color: colors.dangerSoft }} align="center" accessibilityLiveRegion="polite">
              {toggleError}
            </AppText>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.lg }}>
          {notice ? (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[
                styles.row,
                { gap: spacing.sm, borderRadius: radius.lg, padding: spacing.md, backgroundColor: notice.tone === 'good' ? colors.successSoft : colors.surface, boxShadow: shadows.card },
              ]}
            >
              {notice.tone === 'good' ? <Check color={colors.success} size={20} /> : <Clock color={colors.textMuted} size={20} />}
              <AppText variant="bodyStrong" style={{ flex: 1, color: notice.tone === 'good' ? colors.success : colors.text }}>
                {notice.text}
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => setNotice(null)} hitSlop={12}>
                <X color={colors.textMuted} size={18} />
              </Pressable>
            </View>
          ) : null}
          <BusinessCard onPress={onShop} />
          {collect ? (
            <CollectCashCard
              jobId={collect.jobId}
              totalPaise={collect.totalPaise}
              onLater={() => setCollect(null)}
              onDone={(receipt) => {
                setCollect(null);
                setNotice({ tone: 'good', text: t('pro.cash.recorded', { amount: formatRupees(receipt.proPaise) }) });
              }}
            />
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
          {jobs === null ? (
            jobsError ? (
              <ErrorBlock error={jobsError} onRetry={() => void refreshJobs().catch(() => undefined)} />
            ) : (
              <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
            )
          ) : live ? null : online && offers.length ? (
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
            <Card style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
              <ProWaitingArt width={180} />
              {online ? (
                <>
                  <AppText variant="heading" align="center">
                    {t('pro.waitingTitle')}
                  </AppText>
                  <ActivityIndicator color={colors.primary} />
                </>
              ) : (
                <>
                  {/* The online card above already says "Go online to get job alerts near you." */}
                  <View style={{ alignSelf: 'stretch' }}>
                    <Button variant="warm" size="large" label={t('pro.goOnline')} loading={toggling} onPress={() => void toggleOnline()} />
                  </View>
                </>
              )}
            </Card>
          )}
        </View>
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
  // Slot offers stay open for minutes: show m:ss then, plain seconds in the last minute.
  const long = seconds >= 60;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return (
    <View
      accessible
      accessibilityLabel={long ? t('pro.minutesLeft', { minutes: mins, seconds: secs }) : t('pro.secondsLeft', { seconds })}
      // Announce at a few points only, not every half second.
      accessibilityLiveRegion={seconds === 30 || seconds === 10 || seconds === 5 ? 'polite' : 'none'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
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
      <AppText variant="number" style={[{ color: urgent ? colors.danger : colors.text }, long && { fontSize: 15 }]}>
        {long ? `${mins}:${String(secs).padStart(2, '0')}` : seconds}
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
  // The ring empties over the offer's own window: 45 s for "now" jobs, longer for slot bookings.
  const [windowSeconds] = useState(() => Math.max(MATCHING.acceptWindowSeconds, secondsUntil(offer.expiresAt)));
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

  // The priority fee the customer added goes to the expert in full, on top of the 80% share of labour.
  const earning = offer.estimatePaise != null ? splitLabour(offer.estimatePaise).pro + offer.priorityPaise : null;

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
    <Animated.View entering={FadeInUp.springify()}>
      <Card lifted>
        <View style={[styles.rowBetween, { gap: spacing.md }]}>
          <StatusPill tone="warning" label={t('pro.newJob')} />
          <CountdownRing seconds={seconds} fraction={Math.min(1, seconds / windowSeconds)} />
        </View>

        <View style={{ gap: 2 }}>
          <AppText variant="heading">{t(`trades.${offer.trade}`)}</AppText>
          {offer.items.map((i, k) => (
            <AppText key={k} tone="muted">
              {getLocalizedText(i.name, language)}
              {i.quantity > 1 ? ` × ${i.quantity}` : ''}
            </AppText>
          ))}
          {offer.appliances.length ? (
            <AppText tone="muted">{t('proAppliances.jobFor', { names: offer.appliances.map((a) => getLocalizedText(a, language)).join(', ') })}</AppText>
          ) : null}
        </View>

        <View style={{ gap: spacing.sm }}>
          <InfoRow strong icon={<MapPin color={colors.textMuted} size={18} />}>
            {offer.area}
          </InfoRow>
          <InfoRow strong icon={<Clock color={colors.textMuted} size={18} />}>
            {offer.requestedNow || !offer.slotStart ? t('pro.whenNow') : formatSlotTime(offer.slotStart, t)}
          </InfoRow>
        </View>

        {offer.priorityPaise > 0 ? (
          <View style={[styles.row, { gap: spacing.sm, backgroundColor: colors.successSoft, borderRadius: radius.md, padding: spacing.md }]}>
            <Zap color={colors.success} size={18} />
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {t('priority.proExtra', { amount: formatRupees(offer.priorityPaise) })}
            </AppText>
          </View>
        ) : null}

        {earning != null ? (
          <>
            <Divider dashed />
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <AppText tone="muted">{t('pro.earnLabel')}</AppText>
              <AppText variant="display" tone="success" style={{ fontVariant: ['tabular-nums'] }}>
                {formatRupees(earning)}
              </AppText>
            </View>
          </>
        ) : null}

        {error ? (
          <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
        <View style={[styles.row, { gap: spacing.md }]}>
          <View style={styles.fill}>
            <Button variant="secondary" size="large" label={t('pro.decline')} loading={busy === 'decline'} disabled={!!busy} onPress={() => act('decline')} />
          </View>
          <View style={{ flex: 2 }}>
            <Button variant="warm" size="large" label={t('pro.accept')} loading={busy === 'accept'} disabled={!!busy} onPress={() => act('accept')} />
          </View>
        </View>
      </Card>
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
  onFinished,
}: {
  job: ProJob;
  onChanged: () => Promise<void>;
  /** After "Work done" (or an advice-only visit): what the pro earns, if known, and the bill to collect in cash. */
  onFinished: (earningPaise: number | null, jobId: string, billPaise: number) => void;
}) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius, shadows } = useTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [extending, setExtending] = useState(false);
  // The pro keeps every rupee of the parts; the 80% share applies to labour only.
  const partsBilled = ['approved', 'in_progress', 'completed'].includes(job.caseStatus) ? (job.quote?.partsTotalPaise ?? 0) : 0;
  const earning = job.estimatePaise != null ? splitLabour(Math.max(0, job.estimatePaise - partsBilled)).pro + partsBilled + job.priorityPaise : null;
  // What the customer pays in cash: the bill plus the priority fee they added.
  const billTotal = job.estimatePaise != null ? job.estimatePaise + job.priorityPaise : 0;
  const inspection = job.jobType === 'diagnose_and_fix';
  // A Direct Service is one visit at a fixed price: there is no "another day" for it, whatever the reason.
  const canExtend = job.jobType !== 'quick_fix' && job.extension?.status !== 'pending';
  // An appliance out at a workshop is finished by handing it back, not by "work done".
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const canFinish = job.status === 'started' && (!inspection || job.caseStatus === 'approved') && !workshopOpen;
  // Direct Service: the work cannot be marked done while a material is unsettled (the server refuses it too).
  const [unresolved, setUnresolved] = useState(0);
  const watchMaterials = job.jobType === 'quick_fix' && job.status === 'started';
  useEffect(() => {
    if (!watchMaterials) return;
    let live = true;
    const read = () =>
      pro.caseMaterials(job.caseId).then(
        (m) => live && setUnresolved(m?.unresolved ?? 0),
        () => undefined,
      );
    void read();
    const timer = setInterval(() => void read(), 10_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [pro, job.caseId, watchMaterials]);
  const materialsBlock = watchMaterials && unresolved > 0;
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
      if (to === 'work_done') onFinished(earning, job.jobId, billTotal);
      await onChanged();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  if (extending) {
    return (
      <Animated.View entering={FadeInDown} style={{ backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, boxShadow: shadows.card }}>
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
      <Animated.View entering={FadeInDown} style={{ backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, boxShadow: shadows.card }}>
        <ProQuoteBuilder
          job={job}
          onBack={() => setQuoting(false)}
          onSent={async (advice) => {
            setQuoting(false);
            // Advice only ends the visit: the visit fee is the bill to collect.
            if (advice) onFinished(null, job.jobId, billTotal);
            await onChanged();
          }}
        />
      </Animated.View>
    );
  }

  const onTheMove = job.status === 'en_route' || job.status === 'arrived' || job.status === 'started';
  return (
    <Animated.View entering={FadeInDown} style={{ gap: spacing.sm }}>
      <AppText variant="label" tone="muted" accessibilityRole="header" style={styles.sectionLabel}>
        {job.status === 'accepted' ? t('pro.bookedJob') : t('pro.currentJob')}
      </AppText>
      <Card>
        <View style={[styles.rowBetween, { gap: spacing.sm, alignItems: 'flex-start' }]}>
          <View style={[styles.wrap, { gap: spacing.sm, flex: 1, alignItems: 'center' }]}>
            <StatusPill tone={JOB_PILL_TONE[job.status as ActiveJobStatus]} label={t(`live.steps.${job.status as ActiveJobStatus}`)} />
            {job.visitNo > 1 ? (
              <AppText variant="label" tone="primary">
                {t('pro.extend.day', { n: job.visitNo })}
              </AppText>
            ) : null}
          </View>
          {/* SOS at the top of the card, so it is on screen in an emergency without scrolling. */}
          {onTheMove ? <SosButton compact onRaise={(where) => pro.raiseSos(job.jobId, where)} /> : null}
        </View>
        {/* Where the job is: accepted, on the way, arrived, started, done. The pill above says it in words. */}
        <ProgressSteps total={ACTIVE_JOB_STATUSES.length + 1} done={ACTIVE_JOB_STATUSES.indexOf(job.status) + 1} />
        <View style={{ gap: 2 }}>
          <AppText variant="heading">{t(`trades.${job.trade}`)}</AppText>
          {job.items.map((i, k) => (
            <AppText key={k} tone="muted">
              {getLocalizedText(i.name, language)}
              {i.quantity > 1 ? ` × ${i.quantity}` : ''}
            </AppText>
          ))}
        </View>
        {job.appliances.length ? (
          <View style={{ gap: spacing.sm }}>
            {job.appliances.map((a) => (
              <View key={a.type} style={{ backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
                <AppText variant="bodyStrong">
                  {[getLocalizedText(a.name, language), a.brand, a.ageYears != null ? t('appliances.years', { count: a.ageYears }) : null].filter(Boolean).join(' · ')}
                </AppText>
                <AppText tone="muted">“{a.problem}”</AppText>
              </View>
            ))}
          </View>
        ) : job.description ? (
          <View style={{ backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
            <AppText tone="muted">“{job.description}”</AppText>
          </View>
        ) : null}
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
        <JobExtras job={job} onChanged={onChanged} />
        <View style={{ gap: spacing.sm }}>
          <InfoRow icon={<UserRound color={colors.textMuted} size={18} />}>{t('pro.customer', { name: job.customerName })}</InfoRow>
          <InfoRow icon={<MapPin color={colors.textMuted} size={18} />}>{job.address}</InfoRow>
          <InfoRow icon={<Clock color={colors.textMuted} size={18} />}>
            {job.requestedNow || !job.slotStart ? t('pro.whenNow') : formatSlotTime(job.slotStart, t)}
          </InfoRow>
        </View>
        {earning != null ? (
          <>
            <Divider dashed />
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <AppText tone="muted">{t('pro.earnLabel')}</AppText>
              <AppText variant="title" tone="success" style={{ fontVariant: ['tabular-nums'] }}>
                {formatRupees(earning)}
              </AppText>
            </View>
          </>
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
                danger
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
          <View style={{ backgroundColor: colors.successSoft, borderRadius: radius.md, padding: spacing.md }}>
            <AppText variant="bodyStrong" style={{ color: colors.success }}>
              {t('pro.quote.approved', { total: formatRupees(job.quote.totalPaise) })}
            </AppText>
          </View>
        ) : null}
        {job.trade === 'appliances' && job.status === 'started' ? (
          <ProWorkshop
            job={job}
            onLive={setWorkshopOpen}
            onDelivered={() => {
              onFinished(earning, job.jobId, billTotal);
              void onChanged();
            }}
          />
        ) : null}
        {canFinish && ask === 'done' ? (
          <ConfirmRow text={t('pro.workDoneConfirm')} yes={t('pro.workDoneYes')} busy={busy} onYes={() => void advance('work_done')} onNo={() => setAsk(null)} />
        ) : canFinish ? (
          <Button size="large" label={t('pro.workDone')} icon={<Check color={colors.onPrimary} size={20} />} disabled={materialsBlock} onPress={() => setAsk('done')} />
        ) : null}
        {canFinish && materialsBlock ? (
          <AppText variant="caption" tone="danger" align="center" accessibilityLiveRegion="polite">
            {(t as unknown as (k: string) => string)('proMaterials.workBlocked')}
          </AppText>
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
        {canFinish && (canExtend || (inspection && job.caseStatus === 'approved')) ? (
          <View style={{ gap: spacing.sm }}>
            {canExtend ? <Button variant="secondary" label={t('pro.extend.open')} onPress={() => setExtending(true)} /> : null}
            {inspection && job.caseStatus === 'approved' ? <Button variant="secondary" label={t('pro.quote.edit')} onPress={() => setQuoting(true)} /> : null}
          </View>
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
        {job.canAsk ? <TeamOnJob job={job} onChanged={onChanged} /> : null}
      </Card>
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
  fill: { flex: 1 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 8, right: 8, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sectionLabel: { textTransform: 'uppercase', letterSpacing: 0.6 },
});
