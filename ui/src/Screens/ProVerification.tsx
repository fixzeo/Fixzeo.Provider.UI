import { useProClient, type IdDocument, type PhotoFile, type VerificationCheck, type VerificationCheckType } from '@fixzeo/api-client';
import { ChoiceChip, getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { AppText, Button, TextField, useTheme } from '@fixzeo/ui';
import { BadgeCheck, Camera, Check, IdCard, ShieldCheck, Wrench } from 'lucide-react-native';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

const DOCUMENTS: IdDocument[] = ['aadhaar', 'pan', 'driving_licence', 'voter_id', 'passport'];

const ICONS: Record<VerificationCheckType, typeof IdCard> = {
  identity: IdCard,
  selfie: Camera,
  background: ShieldCheck,
  skill: Wrench,
};

type SelfieResult = { photo: PhotoFile } | 'denied' | null;

/** Front camera, square crop. The picker loads only here, so the customer app never runs it. */
async function takeSelfie(): Promise<SelfieResult> {
  const picker = await import('expo-image-picker');
  const permission = await picker.requestCameraPermissionsAsync();
  if (!permission.granted) return 'denied';
  const result = await picker.launchCameraAsync({
    cameraType: picker.CameraType.front,
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { photo: { uri: asset.uri, mimeType: asset.mimeType ?? null } } : null;
}

/** Applied pro: the four checks to pass before staff can approve them, and the two they send themselves. */
export function ProVerification({ header }: { header: ReactNode }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing, radius, shadows } = useTheme();
  const [checks, setChecks] = useState<VerificationCheck[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      setChecks(await pro.verification());
    } catch (e) {
      setLoadError(t(getBookingErrorMessageKey(e)));
    }
  }, [pro, t]);
  // First load: the error is still empty, so only the result is set (load() clears it on retry).
  useEffect(() => {
    let active = true;
    pro.verification().then(
      (c) => active && setChecks(c),
      (e: unknown) => active && setLoadError(t(getBookingErrorMessageKey(e))),
    );
    return () => {
      active = false;
    };
  }, [pro, t]);

  const passed = checks?.filter((c) => c.status === 'passed').length ?? 0;

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}>
      <View style={styles.rowBetween}>
        <View />
        {header}
      </View>
      <Animated.View
        entering={FadeInDown.duration(400)}
        style={{ gap: spacing.sm, backgroundColor: colors.primary, borderRadius: radius.xl, padding: spacing.xl }}
      >
        <View style={[styles.row, { gap: spacing.sm }]}>
          <BadgeCheck color={colors.onPrimary} size={26} />
          <AppText variant="title" accessibilityRole="header" style={{ color: colors.onPrimary, flexShrink: 1 }}>
            {t('pro.verify.title')}
          </AppText>
        </View>
        <AppText style={{ color: colors.onInkMuted }}>{t('pro.verify.body')}</AppText>
        {checks ? (
          <View style={{ gap: spacing.xs, marginTop: spacing.xs }}>
            <View style={[styles.track, { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.pill }]}>
              <View style={{ width: `${(passed / checks.length) * 100}%`, height: '100%', backgroundColor: colors.onPrimary, borderRadius: radius.pill }} />
            </View>
            <AppText variant="label" style={{ color: colors.onPrimary }}>
              {passed} / {checks.length}
            </AppText>
          </View>
        ) : null}
      </Animated.View>

      {loadError ? (
        <View style={{ gap: spacing.md }}>
          <AppText tone="danger" align="center">
            {loadError}
          </AppText>
          <Button variant="secondary" label={t('common.retry')} onPress={() => void load()} />
        </View>
      ) : !checks ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : (
        <>
          {passed === checks.length ? (
            <View style={[styles.row, { gap: spacing.sm, backgroundColor: colors.successSoft, borderRadius: radius.lg, padding: spacing.lg }]}>
              <Check color={colors.success} size={22} />
              <AppText variant="bodyStrong" style={{ color: colors.success, flexShrink: 1 }}>
                {t('pro.verify.allDone')}
              </AppText>
            </View>
          ) : null}
          {checks.map((c) => (
            <View
              key={c.check}
              style={{ gap: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, boxShadow: shadows.card }}
            >
              <CheckHeader check={c} />
              {c.status === 'failed' && c.note ? (
                <AppText variant="caption" tone="danger">
                  {t('pro.verify.failedNote', { note: c.note })}
                </AppText>
              ) : null}
              {c.check === 'identity' && c.status !== 'passed' ? <IdentityForm check={c} onSent={load} /> : null}
              {c.check === 'selfie' && c.status !== 'passed' ? <SelfieAction check={c} onSent={load} /> : null}
              {(c.check === 'background' || c.check === 'skill') && c.status !== 'passed' ? (
                <AppText variant="caption" tone="muted">
                  {t('pro.verify.byTeam')}
                </AppText>
              ) : null}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function CheckHeader({ check }: { check: VerificationCheck }) {
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const Icon = ICONS[check.check];
  const chip = {
    not_started: { bg: colors.surfaceRaised, fg: colors.textMuted },
    submitted: { bg: colors.primarySoft, fg: colors.primaryText },
    passed: { bg: colors.successSoft, fg: colors.success },
    failed: { bg: colors.dangerSoft, fg: colors.danger },
  }[check.status];
  return (
    <View style={[styles.row, { gap: spacing.md, alignItems: 'flex-start' }]}>
      <View style={[styles.icon, { backgroundColor: colors.primarySoft, borderRadius: radius.md }]}>
        <Icon color={colors.primary} size={22} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={[styles.rowBetween, { gap: spacing.sm }]}>
          <AppText variant="heading" style={{ flexShrink: 1 }}>
            {t(`pro.verify.checks.${check.check}.title`)}
          </AppText>
          <View style={{ backgroundColor: chip.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2 }}>
            <AppText variant="label" style={{ color: chip.fg }}>
              {t(`pro.verify.status.${check.status}`)}
            </AppText>
          </View>
        </View>
        <AppText variant="caption" tone="muted">
          {t(`pro.verify.checks.${check.check}.body`)}
        </AppText>
        {check.check === 'identity' && check.idDocument && check.idLast4 ? (
          <AppText variant="label">{t('pro.verify.idSent', { doc: t(`pro.verify.docs.${check.idDocument}`), last4: check.idLast4 })}</AppText>
        ) : null}
      </View>
    </View>
  );
}

function IdentityForm({ check, onSent }: { check: VerificationCheck; onSent: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState<IdDocument | null>(check.idDocument);
  const [last4, setLast4] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button
        variant={check.status === 'not_started' || check.status === 'failed' ? 'primary' : 'secondary'}
        label={check.status === 'not_started' ? t('pro.verify.idCta') : t('pro.verify.idEdit')}
        onPress={() => setOpen(true)}
      />
    );
  }

  async function send() {
    // Every missing piece at once, so one tap of Send shows all that is left to fill in.
    const missing = [
      !doc ? t('book.errors.invalid_document') : null,
      !/^[0-9A-Z]{4}$/.test(last4) ? t('book.errors.invalid_last4') : null,
      !consent ? t('book.errors.consent_required') : null,
    ].filter((m): m is string => !!m);
    if (missing.length || !doc) return setError(missing.join('\n'));
    setBusy(true);
    setError(null);
    try {
      await pro.submitIdentity(doc, last4, consent);
      setOpen(false);
      setLast4('');
      setConsent(false);
      await onSent();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.md }}>
      <AppText variant="label" tone="muted">
        {t('pro.verify.idType')}
      </AppText>
      <View style={[styles.wrap, { gap: spacing.sm }]} accessibilityRole="radiogroup">
        {DOCUMENTS.map((d) => (
          <ChoiceChip key={d} label={t(`pro.verify.docs.${d}`)} selected={doc === d} onPress={() => {
              setDoc(d);
              setError(null);
            }}
          />
        ))}
      </View>
      <TextField
        label={t('pro.verify.last4Label')}
        helper={t('pro.verify.last4Help')}
        value={last4}
        onChangeText={(v) => {
          setLast4(v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 4));
          setError(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={4}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: consent }}
        onPress={() => {
          setConsent((c) => !c);
          setError(null);
        }}
        style={[styles.row, { gap: spacing.sm, alignItems: 'flex-start' }]}
      >
        <View
          style={[
            styles.box,
            { borderRadius: radius.sm, borderColor: consent ? colors.primary : colors.border, backgroundColor: consent ? colors.primary : colors.surface },
          ]}
        >
          {consent ? <Check color={colors.onPrimary} size={14} strokeWidth={3} /> : null}
        </View>
        <AppText variant="caption" style={{ flex: 1 }}>
          {t('pro.verify.consent')}
        </AppText>
      </Pressable>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
      <View style={[styles.row, { gap: spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={t('pro.verify.cancel')} disabled={busy} onPress={() => setOpen(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('pro.verify.send')} loading={busy} onPress={() => void send()} />
        </View>
      </View>
    </View>
  );
}

function SelfieAction({ check, onSent }: { check: VerificationCheck; onSent: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function take() {
    setError(null);
    try {
      const result = await takeSelfie();
      if (result === 'denied') return setError(t('pro.verify.cameraDenied'));
      if (!result) return;
      setBusy(true);
      await pro.submitSelfie(result.photo);
      await onSent();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <Button
        variant={check.status === 'submitted' ? 'secondary' : 'primary'}
        label={check.status === 'not_started' ? t('pro.verify.selfieCta') : t('pro.verify.selfieRetake')}
        loading={busy}
        onPress={() => void take()}
      />
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  track: { height: 8, overflow: 'hidden' },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  box: { width: 22, height: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
});
