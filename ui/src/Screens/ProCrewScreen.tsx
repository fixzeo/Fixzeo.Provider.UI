import { useAuth, useProClient, type CrewRequestForMe, type CrewRequestKind, type MyCrew, type ProJob, type TeamMate } from '@fixzeo/api-client';
import { formatSlotTime, getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees, splitLabour } from '@fixzeo/shared';
import { AppText, Button, TextField, useTheme } from '@fixzeo/ui';
import { ArrowLeft, Clock, MapPin, UserPlus, Users } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ConfirmRow } from '../Components/ConfirmRow';

/** A round face photo, or the first letter of the name when there is no photo. */
export function Face({ uri, name, size = 44 }: { uri: string | null; name: string; size?: number }) {
  const { colors } = useTheme();
  if (uri) {
    return <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceRaised }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
      <AppText variant="heading" tone="primary">
        {name.trim().charAt(0).toUpperCase()}
      </AppText>
    </View>
  );
}

function useCrew() {
  const pro = useProClient();
  const { t } = useTranslation();
  const [crew, setCrew] = useState<MyCrew | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      setCrew(await pro.myCrew());
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    }
  }, [pro, t]);
  // First load: the error is still empty, so only the result is set (load() clears it on refresh).
  useEffect(() => {
    let active = true;
    pro.myCrew().then(
      (c) => active && setCrew(c),
      (e: unknown) => active && setError(t(getBookingErrorMessageKey(e))),
    );
    return () => {
      active = false;
    };
  }, [pro, t]);
  return { crew, error, load };
}

/** Run an action with a busy flag and a translated error. */
function useAction() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, setError, run };
}

/**
 * "My team": start a team, answer invites and requests, or (as leader) invite and manage members.
 * Every member is a registered, verified Fixzeo expert. Kept to one action per card and big
 * buttons, for workers who read little.
 */
export function ProCrewScreen({ onBack }: { onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const { crew, error, load } = useCrew();

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('pro.crew.back')} onPress={onBack} hitSlop={12} style={{ padding: 4 }}>
          <ArrowLeft color={colors.text} size={24} />
        </Pressable>
        <AppText variant="title" accessibilityRole="header">
          {t('pro.crew.title')}
        </AppText>
      </View>

      {error ? (
        <View style={{ gap: spacing.md }}>
          <AppText tone="danger" align="center">
            {error}
          </AppText>
          <Button variant="secondary" label={t('common.retry')} onPress={() => void load()} />
        </View>
      ) : !crew ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : (
        <>
          {crew.invitesForMe.length ? <InvitesForMe crew={crew} onChanged={load} /> : null}
          <RequestsForMe requests={crew.requestsForMe} onChanged={load} />
          {crew.led ? (
            <LeaderView crew={crew} onChanged={load} />
          ) : crew.memberOf ? (
            <Card>
              <View style={[styles.row, { gap: spacing.sm }]}>
                <Users color={colors.primary} size={22} />
                <AppText variant="heading" style={{ flex: 1 }}>
                  {t('pro.crew.memberOf', { crew: crew.memberOf.name })}
                </AppText>
              </View>
              <AppText tone="muted">{t('pro.crew.memberOfBody', { leader: crew.memberOf.leaderName })}</AppText>
              <AppText variant="label">{t('pro.crew.mates')}</AppText>
              {crew.mates.map((m) => (
                <View key={m.proId} style={[styles.row, { gap: spacing.md }]}>
                  <Face uri={m.photoUrl} name={m.name} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="bodyStrong">{m.name}</AppText>
                    <StatusPill
                      label={m.isLeader ? t('pro.crew.leader') : m.busy ? t('pro.crew.busy') : m.verified ? t('pro.crew.verified') : t('pro.crew.notVerified')}
                      tone={m.isLeader ? 'wait' : m.busy ? 'wait' : m.verified ? 'good' : 'muted'}
                    />
                  </View>
                </View>
              ))}
              <LeaveButton crewName={crew.memberOf.name} onLeave={async () => {
                await pro.leaveCrew();
                await load();
              }} />
            </Card>
          ) : (
            <StartCrew onCreated={load} />
          )}
          {crew.jobsOut.length ? (
            <Card>
              <AppText variant="heading">{t('pro.crew.jobsOut')}</AppText>
              {crew.jobsOut.map((j) => (
                <View key={j.jobId} style={[styles.row, { gap: spacing.sm }]}>
                  <AppText style={{ flex: 1 }}>
                    {t(`trades.${j.trade}`)} · {j.memberName}
                  </AppText>
                  <StatusPill label={t(`live.steps.${j.status as 'accepted'}`)} tone="wait" />
                </View>
              ))}
            </Card>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const { colors, spacing, radius, shadows } = useTheme();
  return (
    <Animated.View
      entering={FadeInDown.duration(300)}
      style={{ gap: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, boxShadow: shadows.card }}
    >
      {children}
    </Animated.View>
  );
}

function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
      {error}
    </AppText>
  );
}

function LeaveButton({ crewName, onLeave }: { crewName: string; onLeave: () => Promise<void> }) {
  const { t } = useTranslation();
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <ErrorText error={error} />
      {asking ? (
        <ConfirmRow
          text={t('pro.crew.leaveConfirm', { crew: crewName })}
          yes={t('pro.crew.leaveYes')}
          busy={busy === 'leave'}
          onYes={() => void run('leave', onLeave)}
          onNo={() => setAsking(false)}
        />
      ) : (
        <Button variant="secondary" label={t('pro.crew.leave')} onPress={() => setAsking(true)} />
      )}
    </>
  );
}

function StartCrew({ onCreated }: { onCreated: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Card>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Users color={colors.primary} size={24} />
        <AppText variant="heading" style={{ flex: 1 }}>
          {t('pro.crew.startTitle')}
        </AppText>
      </View>
      <AppText tone="muted">{t('pro.crew.startBody')}</AppText>
      <TextField label={t('pro.crew.nameLabel')} placeholder={t('pro.crew.namePlaceholder')} value={name} onChangeText={setName} maxLength={60} />
      <ErrorText error={error} />
      <Button
        size="large"
        label={t('pro.crew.create')}
        disabled={name.trim().length < 2}
        loading={busy === 'create'}
        onPress={() =>
          void run('create', async () => {
            await pro.createCrew(name.trim());
            await onCreated();
          })
        }
      />
    </Card>
  );
}

function InvitesForMe({ crew, onChanged }: { crew: MyCrew; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const { busy, error, run } = useAction();
  return (
    <Card>
      <AppText variant="heading">{t('pro.crew.invitesTitle')}</AppText>
      {crew.invitesForMe.map((i) => (
        <View key={i.id} style={{ gap: spacing.sm }}>
          <AppText>{t('pro.crew.inviteFrom', { leader: i.leaderName, crew: i.crewName })}</AppText>
          <View style={[styles.row, { gap: spacing.sm }]}>
            <View style={{ flex: 1 }}>
              <Button
                variant="secondary"
                label={t('pro.crew.decline')}
                disabled={!!busy}
                loading={busy === `no-${i.id}`}
                onPress={() => void run(`no-${i.id}`, async () => {
                  await pro.respondInvite(i.id, false);
                  await onChanged();
                })}
              />
            </View>
            <View style={{ flex: 2 }}>
              <Button
                label={t('pro.crew.join')}
                disabled={!!busy}
                loading={busy === `yes-${i.id}`}
                onPress={() => void run(`yes-${i.id}`, async () => {
                  await pro.respondInvite(i.id, true);
                  await onChanged();
                })}
              />
            </View>
          </View>
        </View>
      ))}
      <ErrorText error={error} />
    </Card>
  );
}

function StatusPill({ label, tone }: { label: string; tone: 'good' | 'wait' | 'bad' | 'muted' }) {
  const { colors, radius } = useTheme();
  const c = {
    good: { bg: colors.successSoft, fg: colors.success },
    wait: { bg: colors.primarySoft, fg: colors.primaryText },
    bad: { bg: colors.dangerSoft, fg: colors.danger },
    muted: { bg: colors.surfaceRaised, fg: colors.textMuted },
  }[tone];
  return (
    <View style={{ backgroundColor: c.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <AppText variant="label" style={{ color: c.fg }}>
        {label}
      </AppText>
    </View>
  );
}

function LeaderView({ crew, onChanged }: { crew: MyCrew; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const led = crew.led!;
  const [phone, setPhone] = useState('');
  const { busy, error, run } = useAction();
  // Removing a member can't be undone (they would need a new invite), so it asks first.
  const [removing, setRemoving] = useState<string | null>(null);
  const phoneDigits = phone.replace(/\D/g, '').length;

  return (
    <>
      <View style={{ backgroundColor: colors.primary, borderRadius: 16, padding: spacing.lg, gap: 4 }}>
        <AppText variant="title" style={{ color: colors.onPrimary }}>
          {led.name}
        </AppText>
        <AppText style={{ color: colors.onInkMuted }}>
          {t('pro.crew.memberCount', { count: led.members.length })}
        </AppText>
      </View>
      <ErrorText error={error} />

      <Card>
        <AppText variant="heading">{t('pro.crew.members')}</AppText>
        <AppText variant="caption" tone="muted">
          {t('pro.crew.membersHelp')}
        </AppText>
        {led.members.length === 0 ? <AppText tone="muted">{t('pro.crew.noMembers')}</AppText> : null}
        {led.members.map((m) =>
          removing === m.proId ? (
            <ConfirmRow
              key={m.proId}
              text={t('pro.crew.removeConfirm', { name: m.name })}
              yes={t('pro.crew.removeYes')}
              busy={busy === `rm-${m.proId}`}
              onYes={() =>
                void run(`rm-${m.proId}`, async () => {
                  await pro.removeMember(m.proId);
                  setRemoving(null);
                  await onChanged();
                })
              }
              onNo={() => setRemoving(null)}
            />
          ) : (
          <View key={m.proId} style={[styles.row, { gap: spacing.md }]}>
            <Face uri={m.photoUrl} name={m.name} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{m.name}</AppText>
              <StatusPill
                label={m.busy ? t('pro.crew.busy') : m.verified ? t('pro.crew.verified') : t('pro.crew.notVerified')}
                tone={m.busy ? 'wait' : m.verified ? 'good' : 'muted'}
              />
            </View>
            <Button variant="ghost" label={t('pro.crew.remove')} disabled={!!busy} onPress={() => setRemoving(m.proId)} />
          </View>
          ),
        )}
        {led.invites.map((i) => (
          <View key={i.id} style={[styles.row, { gap: spacing.md }]}>
            <AppText tone="muted" style={{ flex: 1 }}>
              {t('pro.crew.invited', { last4: i.phoneLast4 })}
            </AppText>
            <Button
              variant="ghost"
              label={t('pro.crew.cancelInvite')}
              disabled={!!busy}
              onPress={() => void run(`inv-${i.id}`, async () => {
                await pro.cancelInvite(i.id);
                await onChanged();
              })}
            />
          </View>
        ))}
        <TextField label={t('pro.crew.invitePhone')} value={phone} onChangeText={(v) => setPhone(v.replace(/[^0-9+ ]/g, '').slice(0, 16))} keyboardType="phone-pad"
          error={phoneDigits > 0 && phoneDigits < 10 ? t('pro.crew.phoneShort') : undefined}
        />
        <Button
          variant="secondary"
          label={t('pro.crew.invite')}
          disabled={phoneDigits < 10}
          loading={busy === 'invite'}
          onPress={() => void run('invite', async () => {
            await pro.inviteMember(phone);
            setPhone('');
            await onChanged();
          })}
        />
      </Card>

    </>
  );
}

/** Requests from teammates waiting for this pro: come along, or take the job. Area only until he accepts. */
export function RequestsForMe({ requests, onChanged }: { requests: CrewRequestForMe[]; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const { busy, error, run } = useAction();
  if (!requests.length) return null;
  return (
    <Card>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Users color={colors.primary} size={22} />
        <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
          {t('pro.crew.requests.title')}
        </AppText>
      </View>
      {requests.map((r) => (
        <View key={r.id} style={{ gap: spacing.sm, borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing.md }}>
          <AppText variant="bodyStrong">
            {r.kind === 'join' ? t('pro.crew.requests.join', { leader: r.fromName }) : t('pro.crew.requests.transfer', { leader: r.fromName })}
          </AppText>
          <AppText variant="title">{t(`trades.${r.trade}`)}</AppText>
          {r.items.map((i, k) => (
            <AppText key={k} tone="muted">
              {getLocalizedText(i.name, language)}
              {i.quantity > 1 ? ` × ${i.quantity}` : ''}
            </AppText>
          ))}
          <View style={[styles.row, styles.wrap, { gap: spacing.lg }]}>
            <View style={[styles.row, { gap: spacing.xs }]}>
              <MapPin color={colors.primary} size={16} />
              <AppText variant="bodyStrong">{r.area}</AppText>
            </View>
            <View style={[styles.row, { gap: spacing.xs }]}>
              <Clock color={colors.primary} size={16} />
              <AppText variant="bodyStrong">{r.requestedNow || !r.slotStart ? t('pro.whenNow') : formatSlotTime(r.slotStart, t)}</AppText>
            </View>
          </View>
          <View style={{ backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.sm }}>
            <AppText variant="bodyStrong" tone="primary">
              {r.kind === 'transfer' && r.estimatePaise != null
                ? t('pro.crew.requests.earn', { amount: formatRupees(splitLabour(r.estimatePaise).pro) })
                : t('pro.crew.requests.paidByLeader', { leader: r.fromName })}
            </AppText>
          </View>
          <View style={[styles.row, { gap: spacing.sm }]}>
            <View style={{ flex: 1 }}>
              <Button
                variant="secondary"
                label={t('pro.crew.requests.decline')}
                disabled={!!busy}
                loading={busy === `no-${r.id}`}
                onPress={() => void run(`no-${r.id}`, async () => {
                  await pro.answerRequest(r.id, false);
                  await onChanged();
                })}
              />
            </View>
            <View style={{ flex: 2 }}>
              <Button
                label={t('pro.crew.requests.accept')}
                disabled={!!busy}
                loading={busy === `yes-${r.id}`}
                onPress={() => void run(`yes-${r.id}`, async () => {
                  await pro.answerRequest(r.id, true);
                  await onChanged();
                })}
              />
            </View>
          </View>
        </View>
      ))}
      <ErrorText error={error} />
    </Card>
  );
}

/**
 * On a job this pro holds, for anyone in a team: who is coming along, who has been asked, and the
 * two team actions: take a teammate along (up to 3) or give the job to one teammate (only before
 * setting off, and not for a job a teammate gave him). Every teammate must say yes in their own app.
 */
export function TeamOnJob({ job, onChanged }: { job: ProJob; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [choosing, setChoosing] = useState<CrewRequestKind | null>(null);
  const [members, setMembers] = useState<TeamMate[] | null>(null);
  const { busy, error, run } = useAction();

  // Opening the list clears the old one (see open), then the current teammates load.
  const open = (kind: CrewRequestKind) => {
    setMembers(null);
    setChoosing(kind);
  };
  useEffect(() => {
    if (!choosing) return;
    pro.myCrew().then(
      (c) => setMembers(c.mates),
      () => setMembers([]),
    );
  }, [choosing, pro]);

  const pendingJoins = job.requests.filter((r) => r.status === 'pending' && r.kind === 'join').length;
  const canJoin = job.partners.length + pendingJoins < 3;
  const canTransfer = job.status === 'accepted' && job.canGive;
  const box = { gap: spacing.sm, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md };

  async function ask(member: TeamMate, kind: CrewRequestKind) {
    const ok = await run(member.proId, async () => {
      await pro.askMember(job.jobId, member.proId, kind);
      await onChanged();
    });
    if (ok) setChoosing(null);
  }

  if (choosing) {
    const taken = new Set([...job.partners.map((p) => p.proId), ...job.requests.filter((r) => r.status === 'pending').map((r) => r.proId)]);
    const usable = (m: TeamMate) => m.verified && !m.busy && !taken.has(m.proId) && m.trades.includes(job.trade);
    return (
      <View style={box}>
        <AppText variant="heading">{choosing === 'join' ? t('pro.crew.job.chooseJoin') : t('pro.crew.job.chooseTransfer')}</AppText>
        <AppText variant="caption" tone="muted">
          {choosing === 'join' ? t('pro.crew.job.helpJoin') : t('pro.crew.job.helpTransfer')}
        </AppText>
        {!members ? <ActivityIndicator color={colors.primary} /> : null}
        {members && !members.some(usable) ? <AppText tone="muted">{t('pro.crew.job.noneFree')}</AppText> : null}
        {members && !members.some(usable) && choosing === 'transfer' && job.partners.some((p) => members.some((m) => m.proId === p.proId)) ? (
          <AppText variant="bodyStrong">{t('pro.crew.job.noneFreeTransferHint')}</AppText>
        ) : null}
        {members?.map((m) => {
          const enabled = usable(m);
          const note = m.busy
            ? t('pro.crew.busy')
            : !m.verified
              ? t('pro.crew.notVerified')
              : !m.trades.includes(job.trade)
                ? t('book.errors.wrong_trade')
                : taken.has(m.proId)
                  ? t('book.errors.already_on_job')
                  : t('pro.crew.verified');
          return (
            <Pressable
              key={m.proId}
              accessibilityRole="button"
              accessibilityLabel={`${m.name}, ${note}`}
              accessibilityState={{ disabled: !enabled || !!busy, busy: busy === m.proId }}
              disabled={!enabled || !!busy}
              onPress={() => void ask(m, choosing)}
              style={({ pressed }) => [
                styles.row,
                {
                  gap: spacing.md,
                  padding: spacing.md,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.primarySoft : colors.surface,
                  opacity: enabled ? 1 : 0.45,
                },
              ]}
            >
              <Face uri={m.photoUrl} name={m.name} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong">{m.isLeader ? `${m.name} · ${t('pro.crew.leader')}` : m.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {note}
                </AppText>
              </View>
              {busy === m.proId ? <ActivityIndicator color={colors.primary} /> : null}
            </Pressable>
          );
        })}
        <ErrorText error={error} />
        <Button variant="ghost" label={t('pro.crew.job.close')} onPress={() => setChoosing(null)} />
      </View>
    );
  }

  return (
    <View style={box}>
      {job.partners.length ? (
        <>
          <AppText variant="label">{t('pro.crew.job.partners')}</AppText>
          {job.partners.map((p) => (
            <View key={p.proId} style={[styles.row, { gap: spacing.md }]}>
              <Face uri={p.photoUrl} name={p.name} size={36} />
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {p.name}
              </AppText>
              <Button
                variant="ghost"
                label={t('pro.crew.job.remove')}
                disabled={!!busy}
                loading={busy === `off-${p.proId}`}
                onPress={() => void run(`off-${p.proId}`, async () => {
                  await pro.partnerOff(job.jobId, p.proId);
                  await onChanged();
                })}
              />
            </View>
          ))}
        </>
      ) : null}
      {job.requests.map((r) => (
        <View key={r.id} style={[styles.row, { gap: spacing.sm }]}>
          {r.status === 'pending' ? <ActivityIndicator color={colors.primary} size="small" /> : null}
          <AppText tone={r.status === 'declined' ? 'danger' : undefined} style={{ flex: 1 }}>
            {r.status === 'declined'
              ? t('pro.crew.job.declined', { name: r.name })
              : r.kind === 'join'
                ? t('pro.crew.job.waitingJoin', { name: r.name })
                : t('pro.crew.job.waitingTransfer', { name: r.name })}
          </AppText>
          {r.status === 'pending' ? (
            <Button
              variant="ghost"
              label={t('pro.crew.job.cancel')}
              disabled={!!busy}
              loading={busy === `cancel-${r.id}`}
              onPress={() => void run(`cancel-${r.id}`, async () => {
                await pro.cancelRequest(r.id);
                await onChanged();
              })}
            />
          ) : null}
        </View>
      ))}
      <ErrorText error={error} />
      {canJoin ? (
        <Button variant="secondary" label={t('pro.crew.job.takeAlong')} icon={<UserPlus color={colors.primary} size={20} />} onPress={() => open('join')} />
      ) : null}
      {canTransfer ? <Button variant="ghost" label={t('pro.crew.job.giveJob')} onPress={() => open('transfer')} /> : null}
    </View>
  );
}

/**
 * A job this pro goes along on: address and time, read only. The job's expert does the steps and
 * has the customer's code; this pro can still say "Can't go".
 */
export function PartnerJob({ job, onChanged, onDark }: { job: ProJob; onChanged: () => Promise<void>; onDark: boolean }) {
  const pro = useProClient();
  const { session } = useAuth();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  return (
    <Animated.View entering={FadeInDown} style={{ gap: spacing.md }}>
      <AppText variant="heading" accessibilityRole="header" style={{ color: onDark ? colors.onInk : colors.text }}>
        {job.status === 'accepted' ? t('pro.bookedJob') : t('pro.currentJob')}
      </AppText>
      <View style={{ backgroundColor: onDark ? colors.background : colors.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md }}>
        <View style={[styles.row, { gap: spacing.sm, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: spacing.md }]}>
          <Users color={colors.primary} size={22} />
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {t('pro.crew.job.goingWith', { name: job.leadName })}
          </AppText>
        </View>
        <AppText variant="label" tone="muted">
          {t(`live.steps.${job.status as 'accepted'}`)}
        </AppText>
        <View style={{ gap: 2 }}>
          <AppText variant="title">{t(`trades.${job.trade}`)}</AppText>
          <AppText tone="muted">{t('pro.customer', { name: job.customerName })}</AppText>
        </View>
        {job.items.map((i, k) => (
          <AppText key={k}>
            {getLocalizedText(i.name, language)}
            {i.quantity > 1 ? ` × ${i.quantity}` : ''}
          </AppText>
        ))}
        <View style={[styles.row, { gap: spacing.sm, alignItems: 'flex-start' }]}>
          <MapPin color={colors.primary} size={18} />
          <AppText style={{ flex: 1 }}>{job.address}</AppText>
        </View>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Clock color={colors.primary} size={18} />
          <AppText>{job.requestedNow || !job.slotStart ? t('pro.whenNow') : formatSlotTime(job.slotStart, t)}</AppText>
        </View>
        <AppText variant="caption" tone="muted">
          {t('pro.crew.job.partnerHelp', { name: job.leadName })}
        </AppText>
        <ErrorText error={error} />
        {job.status !== 'started' && session && asking ? (
          <ConfirmRow
            text={t('pro.crew.job.cantGoPartnerConfirm', { name: job.leadName })}
            yes={t('pro.crew.job.cantGoYes')}
            busy={busy === 'off'}
            onYes={() =>
              void run('off', async () => {
                await pro.partnerOff(job.jobId, session.userId);
                await onChanged();
              })
            }
            onNo={() => setAsking(false)}
          />
        ) : job.status !== 'started' && session ? (
          <Button variant="secondary" label={t('pro.crew.job.cantGo')} onPress={() => setAsking(true)} />
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
