import { useProClient, usePolling, type PhotoFile, type ProJob, type WorkshopOrder, type WorkshopShopOption } from '@fixzeo/api-client';
import { getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, TextField, useTheme } from '@fixzeo/ui';
import { Camera, Images, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, Platform, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;
type Next = 'at_shop' | 'diagnosed' | 'repairing' | 'ready';

/** What the expert does next at each stage, and what it needs: the label, the minimum photos, and the hint. */
const NEXT: Record<string, { to: Next; label: string; min: number; hint: string | null }> = {
  picked_up: { to: 'at_shop', label: 'workshop.proAtShop', min: 2, hint: 'workshop.proAtShopHint' },
  at_shop: { to: 'diagnosed', label: 'workshop.proDiagnosed', min: 0, hint: null },
  diagnosed: { to: 'repairing', label: 'workshop.proRepairing', min: 0, hint: null },
  repairing: { to: 'ready', label: 'workshop.proReady', min: 1, hint: 'workshop.proReadyHint' },
};

type Picked = PhotoFile | 'denied' | null;

/** The picker loads only when it is used. Camera on a phone, the file chooser on the web. */
async function pick(source: 'camera' | 'library'): Promise<Picked> {
  const picker = await import('expo-image-picker');
  if (source === 'camera') {
    const permission = await picker.requestCameraPermissionsAsync();
    if (!permission.granted) return 'denied';
  }
  const options = { mediaTypes: ['images' as const], quality: 0.6, allowsEditing: false };
  const result = source === 'camera' ? await picker.launchCameraAsync(options) : await picker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, mimeType: asset.mimeType ?? null } : null;
}

/** Up to 4 photos for one step: pick, see them, remove one. */
function Photos({ photos, onChange, min, hint }: { photos: PhotoFile[]; onChange: (next: PhotoFile[]) => void; min: number; hint: string | null }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing, radius } = useTheme();
  const [denied, setDenied] = useState(false);

  async function add(source: 'camera' | 'library') {
    setDenied(false);
    const result = await pick(source);
    if (result === 'denied') return setDenied(true);
    if (result) onChange([...photos, result].slice(0, 4));
  }

  return (
    <View style={{ gap: spacing.sm }}>
      {hint ? (
        <AppText variant="caption" tone="muted">
          {say(hint, { count: min })}
        </AppText>
      ) : null}
      {photos.length ? (
        <View style={[styles.wrap, { gap: spacing.sm }]}>
          {photos.map((p, i) => (
            <View key={p.uri}>
              <Image source={{ uri: p.uri }} style={{ width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('common.close')}
                hitSlop={8}
                onPress={() => onChange(photos.filter((_, k) => k !== i))}
                style={[styles.remove, { backgroundColor: colors.overlay }]}
              >
                <X color={colors.onInk} size={14} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {photos.length < 4 ? (
        <View style={[styles.row, { gap: spacing.sm }]}>
          {Platform.OS !== 'web' ? (
            <View style={{ flex: 1 }}>
              <Button variant="secondary" label={say('workshop.proAddPhoto')} icon={<Camera color={colors.primary} size={18} />} onPress={() => void add('camera')} />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Button variant="secondary" label={say('workshop.proAddPhoto')} icon={<Images color={colors.primary} size={18} />} onPress={() => void add('library')} />
          </View>
        </View>
      ) : null}
      {denied ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {say('bookings.photos.denied')}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * The appliance workshop on an expert's job: propose a shop, pick the appliance up with the customer's code,
 * record each stage at the shop with photos, and hand it back with the delivery code. While an order is open
 * the normal "work done" is hidden (the server refuses it too); delivery finishes the job.
 */
export function ProWorkshop({
  job,
  onLive,
  onDelivered,
}: {
  job: ProJob;
  /** True while an order is open, so the job card hides "work done". */
  onLive: (open: boolean) => void;
  /** The appliance was handed back: the job is done and cash can be collected. */
  onDelivered: () => void;
}) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing, radius } = useTheme();
  const [order, setOrder] = useState<WorkshopOrder | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [shops, setShops] = useState<WorkshopShopOption[] | null>(null);
  const [shopId, setShopId] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [days, setDays] = useState('3');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PhotoFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const next = await pro.workshop(job.caseId);
    setOrder(next);
    setLoaded(true);
  }, [pro, job.caseId]);
  usePolling(load, 6000, true);

  const open = !!order && order.status !== 'delivered';
  useEffect(() => onLive(open), [open, onLive]);

  async function startProposal() {
    setError(null);
    setProposing(true);
    try {
      const list = await pro.workshopShops(job.jobId);
      setShops(list);
      setShopId(list[0]?.id ?? null);
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setCode('');
      setNote('');
      setPhotos([]);
      await load();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return null;
  const noteField = <TextField label={say('workshop.proNote')} value={note} onChangeText={setNote} maxLength={200} />;

  // Nothing proposed yet: offer the workshop once the customer has approved the quote.
  if (!order) {
    if (job.status !== 'started' || job.caseStatus !== 'approved') return null;
    if (!proposing) return <Button variant="secondary" label={say('workshop.proTitle')} onPress={() => void startProposal()} />;
    const shop = shops?.find((s) => s.id === shopId) ?? null;
    const rupees = Number(value);
    const valid = !!shop && Number.isFinite(rupees) && rupees > 0 && Number(days) >= 1 && Number(days) <= 14;
    return (
      <View style={{ gap: spacing.md, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
        <AppText variant="bodyStrong">{say('workshop.proTitle')}</AppText>
        <AppText tone="muted">{say('workshop.proIntro')}</AppText>
        {shops && !shops.length ? (
          <AppText tone="danger">{say('workshop.proNoShop')}</AppText>
        ) : (
          <>
            {(shops ?? []).map((s) => (
              <Pressable
                key={s.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: s.id === shopId }}
                onPress={() => setShopId(s.id)}
                style={{ borderWidth: 1, borderRadius: radius.md, padding: spacing.md, borderColor: s.id === shopId ? colors.primary : colors.border, backgroundColor: s.id === shopId ? colors.primarySoft : colors.surface }}
              >
                <AppText variant="bodyStrong">{s.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {s.address}
                </AppText>
              </Pressable>
            ))}
            {shop ? (
              <AppText variant="caption" tone="muted">
                {say('workshop.proCap', { cap: formatRupees(shop.valueCapPaise) })}
              </AppText>
            ) : null}
            <TextField label={say('workshop.proValue')} value={value} onChangeText={(v) => setValue(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
            <TextField label={say('workshop.proDays')} value={days} onChangeText={(v) => setDays(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" maxLength={2} />
            <Button
              label={say('workshop.proSend')}
              disabled={!valid}
              loading={busy}
              onPress={() => void run(async () => {
                await pro.proposeWorkshop(job.jobId, shop!.id, rupees * 100, Number(days));
                setProposing(false);
              })}
            />
          </>
        )}
        <Button variant="ghost" label={say('common.cancel')} onPress={() => setProposing(false)} />
        {error ? (
          <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
      </View>
    );
  }

  const next = NEXT[order.status];
  return (
    <View style={{ gap: spacing.md, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
      <AppText variant="bodyStrong">{say('workshop.title')}</AppText>
      <AppText tone="muted">
        {order.shop.name}, {order.shop.address}
      </AppText>

      {order.status === 'proposed' ? <AppText>{say('workshop.proWaiting', { shop: order.shop.name })}</AppText> : null}

      {order.status === 'approved' ? (
        <View style={{ gap: spacing.md }}>
          <AppText>{say('workshop.proPickupOpen')}</AppText>
          <TextField label={say('workshop.proCodeLabel')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} />
          <Photos photos={photos} onChange={setPhotos} min={2} hint="workshop.proPhotosHint" />
          {noteField}
          <Button
            label={say('workshop.proPickup')}
            disabled={code.length !== 4 || photos.length < 2}
            loading={busy}
            onPress={() => void run(() => pro.workshopPickup(order, code, photos, note.trim() || null))}
          />
        </View>
      ) : null}

      {next ? (
        <View style={{ gap: spacing.md }}>
          <Photos photos={photos} onChange={setPhotos} min={next.min} hint={next.hint} />
          {noteField}
          <Button
            label={say(next.label)}
            disabled={photos.length < next.min}
            loading={busy}
            onPress={() => void run(() => pro.workshopStage(order, next.to, photos, note.trim() || null))}
          />
        </View>
      ) : null}

      {order.status === 'ready' ? (
        <View style={{ gap: spacing.md }}>
          <TextField label={say('workshop.proDeliverCode')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} />
          <Photos photos={photos} onChange={setPhotos} min={1} hint="workshop.proDeliverHint" />
          {noteField}
          <Button
            label={say('workshop.proDeliver')}
            disabled={code.length !== 4 || photos.length < 1}
            loading={busy}
            onPress={() => void run(async () => {
              await pro.workshopDeliver(order, code, photos, note.trim() || null);
              onDelivered();
            })}
          />
          <AppText variant="caption" tone="muted">
            {say('workshop.proBillAfter')}
          </AppText>
        </View>
      ) : null}

      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  remove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
