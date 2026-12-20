import { useProClient, type PartOption, type ProJob, type ShopSuggestion } from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText, QuantityStepper } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, Divider, StatusPill, useTheme } from '@fixzeo/ui';
import { MapPin, Phone, Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';

import { JobMaterials } from './ProJobMaterials';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';

/** City traffic on a two-wheeler: about 20 km/h, so one minute is about 333 m. */
const M_PER_MIN = 333;

/**
 * What a pro wants to know before setting off: the customer's photos, which parts to bring (the customer
 * sees the list), and partner shops on the way to pick up a part he does not carry.
 */
export function JobExtras({ job, onChanged }: { job: ProJob; onChanged: () => Promise<void> }) {
  const live = ['accepted', 'en_route', 'arrived', 'started'].includes(job.status);
  const beforeArrival = job.status === 'accepted' || job.status === 'en_route';
  // A Direct Service has one material flow (JobMaterials): suggested from the service, confirmed by the expert after
  // looking at the problem, approved by the customer. "Bringing" and "Nearby shops" belong to inspection jobs only.
  const inspection = job.jobType !== 'quick_fix';
  return (
    <View style={{ gap: 12 }}>
      <Photos job={job} />
      {live && inspection ? <Bringing job={job} onChanged={onChanged} /> : null}
      {beforeArrival && inspection ? <NearbyShops job={job} /> : null}
      <JobMaterials job={job} />
    </View>
  );
}

function Photos({ job }: { job: ProJob }) {
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  if (!job.photos.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label" tone="muted">
        {t('pro.photos.title')}
      </AppText>
      <View style={[styles.wrap, { gap: spacing.sm }]}>
        {job.photos.map((p) => (
          <View key={p.url} style={{ gap: 2 }}>
            <Image source={{ uri: p.url }} style={{ width: 104, height: 104, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors />
            <AppText variant="caption" tone="muted">
              {p.kind === 'problem' ? t('pro.photos.problem') : t('pro.photos.sticker')}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

function Bringing({ job, onChanged }: { job: ProJob; onChanged: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<PartOption[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function open() {
    setError(null);
    setSaved(false);
    setQty(Object.fromEntries(job.bringing.map((b) => [b.partId, b.quantity])));
    setEditing(true);
    if (!options) {
      try {
        setOptions(await pro.quoteParts(job.jobId));
      } catch (e) {
        setError(t(getBookingErrorMessageKey(e)));
      }
    }
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await pro.setBringing(
        job.jobId,
        Object.entries(qty).map(([partId, quantity]) => ({ partId, quantity })),
      );
      await onChanged();
      setEditing(false);
      setSaved(true);
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }
  const set = (id: string, n: number) =>
    setQty((q) => {
      const next = { ...q };
      if (n <= 0) delete next[id];
      else next[id] = n;
      return next;
    });

  return (
    <View style={{ gap: spacing.sm, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
      <AppText variant="bodyStrong">{t('pro.bring.title')}</AppText>
      {!editing ? (
        <>
          {job.bringing.length ? (
            job.bringing.map((b) => (
              <View key={b.partId} style={[styles.rowBetween, { gap: spacing.md }]}>
                <AppText style={{ flex: 1 }}>
                  {getLocalizedText(b.name, language)}
                  {b.quantity > 1 ? ` × ${b.quantity}` : ''}
                </AppText>
                {b.pricePaise != null ? <AppText tone="muted">{formatRupees(b.pricePaise * b.quantity)}</AppText> : null}
              </View>
            ))
          ) : (
            <AppText tone="muted">{t('pro.bring.none')}</AppText>
          )}
          {saved ? (
            <AppText variant="caption" tone="success" accessibilityLiveRegion="polite">
              {t('pro.bring.saved')}
            </AppText>
          ) : null}
          <Button variant="secondary" label={job.bringing.length ? t('pro.bring.edit') : t('pro.bring.add')} icon={<Plus color={colors.primary} size={18} />} onPress={() => void open()} />
        </>
      ) : (
        <>
          <AppText variant="caption" tone="muted">
            {t('pro.bring.hint')}
          </AppText>
          {(options ?? []).map((p) => {
            const name = getLocalizedText(p.name, language);
            const n = qty[p.partId] ?? 0;
            return (
              <View key={p.partId} style={[styles.row, { gap: spacing.md }]}>
                <View style={{ flex: 1 }}>
                  <AppText>{name}</AppText>
                  <AppText variant="caption" tone="muted">
                    {formatRupees(p.pricePaise)}
                  </AppText>
                </View>
                {n > 0 ? (
                  <QuantityStepper quantity={n} name={name} onChange={(v) => set(p.partId, v)} />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t('pro.quote.addPart')} ${name}`}
                    onPress={() => set(p.partId, 1)}
                    style={[styles.addDot, { backgroundColor: colors.primarySoft }]}
                  >
                    <Plus color={colors.primary} size={18} />
                  </Pressable>
                )}
              </View>
            );
          })}
          {error ? (
            <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </AppText>
          ) : null}
          <Button label={t('pro.bring.save')} loading={busy} onPress={() => void save()} />
          <Button variant="ghost" label={t('common.close')} disabled={busy} onPress={() => setEditing(false)} />
        </>
      )}
    </View>
  );
}

function NearbyShops({ job }: { job: ProJob }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { colors, spacing, radius } = useTheme();
  const [shops, setShops] = useState<ShopSuggestion[] | null>(null);

  useEffect(() => {
    let alive = true;
    pro.nearbyShops(job.jobId).then(
      (s) => alive && setShops(s),
      () => alive && setShops([]),
    );
    return () => {
      alive = false;
    };
  }, [pro, job.jobId, job.status]);

  if (!shops) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <Divider dashed />
      <AppText variant="bodyStrong">{t('pro.shops.title')}</AppText>
      <AppText variant="caption" tone="muted">
        {t('pro.shops.hint')}
      </AppText>
      {shops.length === 0 ? <AppText tone="muted">{t('pro.shops.none')}</AppText> : null}
      {shops.map((s) => (
        <View key={s.id} style={{ gap: 4, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
          <View style={[styles.rowBetween, { gap: spacing.sm }]}>
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {s.name}
            </AppText>
            <StatusPill label={t('pro.shops.detour', { min: Math.max(1, Math.round(s.detourM / M_PER_MIN)) })} tone={s.detourM < 1000 ? 'success' : 'neutral'} />
          </View>
          <View style={[styles.row, { gap: spacing.xs }]}>
            <MapPin color={colors.textMuted} size={14} />
            <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
              {s.address} · {t('pro.shops.dist', { km: (s.distanceM / 1000).toFixed(1) })}
              {s.hours ? ` · ${s.hours}` : ''}
            </AppText>
          </View>
          <View style={[styles.row, { gap: spacing.sm }]}>
            {s.abilities.includes('workshop') ? <StatusPill label={t('pro.shops.workshop')} tone="info" /> : null}
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${t('pro.shops.call')} ${s.name}`}
              onPress={() => void Linking.openURL(`tel:${s.phone}`)}
              style={[styles.row, { gap: spacing.xs, marginLeft: 'auto' }]}
            >
              <Phone color={colors.primary} size={16} />
              <AppText variant="label" tone="primary">
                {t('pro.shops.call')}
              </AppText>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  addDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
