import {
  useProClient,
  usePolling,
  type CaseMaterials,
  type MaterialFulfilment,
  type MaterialItem,
  type MaterialShopOption,
  type PartOption,
  type ProJob,
  type SuggestedMaterial,
} from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText, QuantityStepper, readDeviceLocation } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, Divider, StatusPill, TextField, useTheme, type PillTone } from '@fixzeo/ui';
import { MapPin, Phone, Plus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';

import { formatWhen } from './ProShopHours';
import { Chip } from './ProShopStock';
type Say = (key: string, options?: Record<string, unknown>) => string;
type Mode = 'list' | 'adding' | 'shops';

const LIVE = ['accepted', 'en_route', 'arrived', 'started', 'work_done'];
const TONE: Partial<Record<MaterialItem['status'], PillTone>> = {
  ready: 'info',
  issued: 'info',
  partially_consumed: 'info',
  consumed: 'success',
  return_verified: 'success',
  disputed: 'danger',
};

/** Materials from a partner shop on a live job: ask, pick a shop, collect, report use, return the rest. */
export function JobMaterials({ job }: { job: ProJob }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [data, setData] = useState<CaseMaterials | null | undefined>(undefined);
  const [mode, setMode] = useState<Mode>('list');
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<PartOption[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [shops, setShops] = useState<MaterialShopOption[] | null>(null);
  // Shops this expert belongs to: marked in the list, because the server only allows them when no other shop can supply.
  const [ownIds, setOwnIds] = useState<string[]>([]);
  // A Direct Service has one flow: shops around the customer's address, ranked by price, distance and stock, and the
  // customer approves before anything is ordered. Inspection jobs keep ordering straight from a shop.
  const direct = job.jobType === 'quick_fix';
  const [sort, setSort] = useState<'best' | 'nearest' | 'cheapest'>(direct ? 'best' : 'nearest');
  const [fulfilment, setFulfilment] = useState<MaterialFulfilment>('pickup');
  const [sugQty, setSugQty] = useState<Record<string, number>>({});
  const [withClosed, setWithClosed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<SuggestedMaterial[]>([]);

  const load = useCallback(async () => {
    try {
      setData(await pro.caseMaterials(job.caseId));
      setSuggested(await pro.suggestedMaterials(job.jobId));
    } catch {
      // Keep what is on screen; the next refresh will try again.
    }
  }, [pro, job.caseId, job.jobId]);
  usePolling(load, 10_000, true);

  const live = LIVE.includes(job.status);
  const items = (data?.items ?? []).filter((i) => i.status !== 'cancelled');
  const waiting = items.filter((i) => i.status === 'requested');

  async function act(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(null);
    }
  }

  async function openAdding() {
    setError(null);
    setQty({});
    setMode('adding');
    if (!options) {
      try {
        setOptions(await pro.quoteParts(job.jobId));
      } catch (e) {
        setError(say(getBookingErrorMessageKey(e)));
      }
    }
  }

  async function openShops(by: 'best' | 'nearest' | 'cheapest' = sort, closed: boolean = withClosed) {
    setSort(by);
    setWithClosed(closed);
    setError(null);
    setShops(null);
    setMode('shops');
    const here = await readDeviceLocation();
    if (!here.ok) {
      setError(say('proMaterials.locateDenied'));
      setShops([]);
      return;
    }
    pro.myShops().then((mine) => setOwnIds(mine.map((m) => m.id)), () => undefined);
    try {
      setShops(
        await pro.shopsForMaterials({
          lat: here.where.lat,
          lng: here.where.lng,
          items: waiting.map((i) => ({ partId: i.partId, qty: i.qtyNeeded })),
          sort: by,
          includeClosed: closed,
          caseId: direct ? job.caseId : undefined,
        }),
      );
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
      setShops([]);
    }
  }

  // The waiting items this shop can supply and has not already declined or let time out.
  const itemsFor = (s: MaterialShopOption) => {
    const parts = new Set(s.lines.filter((l) => l.enough).map((l) => l.partId));
    return waiting.filter((i) => parts.has(i.partId) && !i.excludedShopIds.includes(s.shopId));
  };
  const coversSome = (s: MaterialShopOption) => itemsFor(s).length > 0 || !s.lines.some((l) => l.enough);

  const taken = new Set(items.map((i) => i.partId));
  const chosen = Object.entries(qty).filter(([, n]) => n > 0);

  if (data === undefined) return null;
  if (!live && items.length === 0) return null;

  return (
    <View style={{ gap: spacing.sm }}>
      <Divider dashed />
      <AppText variant="bodyStrong" accessibilityRole="header">
        {say('proMaterials.title')}
      </AppText>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}

      {mode === 'adding' ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption" tone="muted">
            {say('proMaterials.addHint')}
          </AppText>
          {!options ? <ActivityIndicator color={colors.primary} /> : null}
          {(options ?? [])
            .filter((p) => !taken.has(p.partId))
            .map((p) => {
              const name = getLocalizedText(p.name, language);
              const n = qty[p.partId] ?? 0;
              return (
                <View key={p.partId} style={[styles.row, { gap: spacing.md }]}>
                  <AppText style={{ flex: 1 }}>{name}</AppText>
                  {n > 0 ? (
                    <QuantityStepper quantity={n} name={name} onChange={(v) => setQty({ ...qty, [p.partId]: v })} />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={name}
                      onPress={() => setQty({ ...qty, [p.partId]: 1 })}
                      style={[styles.addDot, { backgroundColor: colors.primarySoft }]}
                    >
                      <Plus color={colors.primary} size={18} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          <Button
            label={say('proMaterials.send')}
            disabled={chosen.length === 0}
            loading={busy === 'add'}
            onPress={() =>
              void act('add', async () => {
                await pro.requestMaterials(job.jobId, chosen.map(([partId, n]) => ({ partId, qty: n })));
                setMode('list');
              })
            }
          />
          <Button variant="ghost" label={say('common.close')} onPress={() => setMode('list')} />
        </View>
      ) : null}

      {mode === 'shops' ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="bodyStrong">{say('proMaterials.shopsTitle')}</AppText>
          {direct ? (
            <AppText variant="caption" tone="muted">
              {say('proMaterials.nearCustomer')}
            </AppText>
          ) : null}
          <View style={[styles.row, { gap: spacing.sm }]}>
            {direct ? (
              <View style={{ flex: 1 }}>
                <Button variant={sort === 'best' ? 'primary' : 'secondary'} label={say('proMaterials.sortBest')} onPress={() => void openShops('best')} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button variant={sort === 'nearest' ? 'primary' : 'secondary'} label={say('proMaterials.sortNearest')} onPress={() => void openShops('nearest')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button variant={sort === 'cheapest' ? 'primary' : 'secondary'} label={say('proMaterials.sortCheapest')} onPress={() => void openShops('cheapest')} />
            </View>
          </View>
          <Chip label={say('proMaterials.showClosed')} on={withClosed} onPress={() => void openShops(sort, !withClosed)} />
          {!shops ? <ActivityIndicator color={colors.primary} /> : null}
          {shops && shops.length === 0 && !error ? <AppText tone="muted">{say('proMaterials.noShops')}</AppText> : null}
          {(shops ?? []).filter((s) => coversSome(s)).map((s) => (
            <View key={s.shopId} style={{ gap: 4, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
              <View style={[styles.rowBetween, { gap: spacing.sm }]}>
                <AppText variant="bodyStrong" style={{ flex: 1 }}>
                  {s.name}
                </AppText>
                {s.recommended ? <StatusPill tone="success" label={say('proMaterials.recommendedBadge')} /> : null}
                {ownIds.includes(s.shopId) ? <StatusPill tone="warning" label={say('proMaterials.ownShopBadge')} /> : null}
                <StatusPill
                  tone={s.openNow ? 'success' : 'neutral'}
                  label={s.openNow == null ? say('proMaterials.hoursUnknown') : s.openNow ? say('proMaterials.openNow') : say('proMaterials.closed')}
                />
              </View>
              {s.openNow && s.closesAt ? (
                <AppText variant="caption" tone="muted">
                  {say('proMaterials.closesAt', { time: formatWhen(s.closesAt) })}
                </AppText>
              ) : null}
              {s.openNow === false ? (
                <AppText variant="caption" tone="muted">
                  {s.nextOpen
                    ? say('proMaterials.opensAt', { when: formatWhen(s.nextOpen) })
                    : s.closedReason === 'manual'
                      ? say('proMaterials.closedManual')
                      : say('proMaterials.closed')}
                </AppText>
              ) : null}
              <View style={[styles.row, { gap: spacing.xs }]}>
                <MapPin color={colors.textMuted} size={14} />
                <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
                  {s.address} ·{' '}
                  {direct
                    ? `${say('proMaterials.fromHome', { km: (s.distanceM / 1000).toFixed(1) })}${s.distanceProM != null ? ` · ${say('proMaterials.fromYou', { km: (s.distanceProM / 1000).toFixed(1) })}` : ''}`
                    : say('proMaterials.away', { km: (s.distanceM / 1000).toFixed(1) })}
                  {s.delivers ? ` · ${say('proMaterials.delivers')}` : ''}
                </AppText>
              </View>
              {ownIds.includes(s.shopId) ? (
                <AppText variant="caption" tone="muted">
                  {say('proMaterials.ownShopNote')}
                </AppText>
              ) : null}
              <AppText variant="caption">
                {s.allCovered ? say('proMaterials.coversAll') : say('proMaterials.coversSome', { count: s.covered, total: s.lines.length })} ·{' '}
                {say('proMaterials.total', { amount: formatRupees(s.totalPaise) })}
              </AppText>
              {direct && s.fulfilmentOptions.includes('delivery') ? (
                <View style={[styles.row, { gap: spacing.sm }]}>
                  <Chip label={say('proMaterials.pickup')} on={fulfilment === 'pickup'} onPress={() => setFulfilment('pickup')} />
                  <Chip label={say('proMaterials.delivery')} on={fulfilment === 'delivery'} onPress={() => setFulfilment('delivery')} />
                </View>
              ) : null}
              {direct ? (
                <AppText variant="caption" tone="muted">
                  {say('proMaterials.proposeHint')}
                </AppText>
              ) : null}
              <View style={[styles.row, { gap: spacing.sm }]}>
                <View style={{ flex: 1 }}>
                  <Button
                    disabled={s.openNow === false}
                    label={say(direct ? 'proMaterials.propose' : 'proMaterials.orderHere')}
                    loading={busy === s.shopId}
                    onPress={() =>
                      void act(s.shopId, async () => {
                        const ids = itemsFor(s).map((i) => i.id);
                        if (direct) {
                          await pro.proposeMaterialShop(data!.requestId, s.shopId, ids, s.fulfilmentOptions.includes(fulfilment) ? fulfilment : 'pickup');
                        } else {
                          await pro.chooseMaterialShop(data!.requestId, s.shopId, ids);
                        }
                        setMode('list');
                      })
                    }
                  />
                </View>
                <Pressable accessibilityRole="link" accessibilityLabel={`${say('proMaterials.call')} ${s.name}`} onPress={() => void Linking.openURL(`tel:${s.phone}`)} style={[styles.row, { gap: spacing.xs }]}>
                  <Phone color={colors.primary} size={16} />
                  <AppText variant="label" tone="primary">
                    {say('proMaterials.call')}
                  </AppText>
                </Pressable>
              </View>
            </View>
          ))}
          <Button variant="ghost" label={say('common.close')} onPress={() => setMode('list')} />
        </View>
      ) : null}

      {mode === 'list' ? (
        <>
          {items.length === 0 ? <AppText tone="muted">{say('proMaterials.none')}</AppText> : null}
          {items.map((i) => (
            <ItemCard key={i.id} item={i} busy={busy} act={act} />
          ))}
          {live && suggested.length > 0 ? (
            <View style={{ gap: spacing.xs, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
              <AppText variant="bodyStrong">{say('proMaterials.suggestedTitle')}</AppText>
              {direct ? (
                <AppText variant="caption" tone="muted">
                  {say('proMaterials.suggestedHint')}
                </AppText>
              ) : null}
              {suggested.map((m) => {
                const label = getLocalizedText({ en: m.nameEn, hi: m.nameHi }, language);
                return direct ? (
                  <View key={m.partId} style={[styles.row, { gap: spacing.md }]}>
                    <AppText style={{ flex: 1 }}>{label}</AppText>
                    <QuantityStepper quantity={sugQty[m.partId] ?? m.qty} name={label} onChange={(v) => setSugQty({ ...sugQty, [m.partId]: v })} />
                  </View>
                ) : (
                  <AppText key={m.partId} tone="muted">
                    {label} × {m.qty}
                  </AppText>
                );
              })}
              <Button
                label={say('proMaterials.suggestedAdd')}
                loading={busy === 'suggested'}
                onPress={() =>
                  void act('suggested', async () => {
                    await pro.requestMaterials(job.jobId, suggested.map((m) => ({ partId: m.partId, qty: direct ? (sugQty[m.partId] ?? m.qty) : m.qty })));
                  })
                }
              />
            </View>
          ) : null}
          {waiting.length > 0 ? <Button label={say('proMaterials.chooseShop')} onPress={() => void openShops('nearest')} /> : null}
          {live ? (
            <Button variant="secondary" label={say('proMaterials.add')} icon={<Plus color={colors.primary} size={18} />} onPress={() => void openAdding()} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function ItemCard({ item, busy, act }: { item: MaterialItem; busy: string | null; act: (key: string, action: () => Promise<void>) => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const name = getLocalizedText({ en: item.nameEn, hi: item.nameHi }, language);
  const unit = say(`proShop.units.${item.unit}`);
  const [receivedEdit, setReceived] = useState<string | null>(null);
  const [usedEdit, setUsed] = useState<string | null>(null);
  const received = receivedEdit ?? String(item.qtyConfirmed);
  const used = usedEdit ?? String(item.qtyConsumed);
  const remaining = item.qtyIssued - item.qtyConsumed;
  const cancellable = ['requested', 'awaiting_shop', 'reserved', 'ready'].includes(item.status);

  return (
    <View style={{ gap: spacing.xs, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
      <View style={[styles.rowBetween, { gap: spacing.sm }]}>
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {name} × {item.qtyNeeded} {unit}
        </AppText>
        <StatusPill tone={TONE[item.status] ?? 'neutral'} label={say(`proMaterials.status.${item.status}`)} />
      </View>
      {item.extra && item.approvedQty == null ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.extra')}
        </AppText>
      ) : null}
      {item.status === 'awaiting_shop' ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.waiting')} · {item.shopName}
          {item.respondBy ? ` · ${say('proMaterials.respondBy', { time: new Date(item.respondBy).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}` : ''}
        </AppText>
      ) : null}
      {item.status === 'requested' && item.proposalPending ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.proposedWait', { shop: item.proposedShopName ?? '' })}
          {item.proposedTotalPaise != null ? ` · ${formatRupees(item.proposedTotalPaise)}` : ''}
        </AppText>
      ) : null}
      {item.status === 'requested' && item.shopDeclined && !item.proposalPending ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.shopDeclined')}
        </AppText>
      ) : null}
      {item.ownShop && item.status !== 'requested' ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.ownShopNote')}
        </AppText>
      ) : null}
      {item.status === 'reserved' ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.reserved', { qty: item.qtyConfirmed })} · {item.shopName}
          {item.reserveUntil ? ` · ${say('proMaterials.collectBy', { time: new Date(item.reserveUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}` : ''}
        </AppText>
      ) : null}
      {item.status === 'ready' ? (
        <View style={{ gap: spacing.xs }}>
          <AppText variant="caption">{say('proMaterials.readyAt', { shop: item.shopName ?? '' })}</AppText>
          {item.shopAddress ? (
            <AppText variant="caption" tone="muted">
              {item.shopAddress}
            </AppText>
          ) : null}
          <TextField label={say('proMaterials.receivedLabel')} value={received} onChangeText={(v) => setReceived(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
          <Button
           
            label={say('proMaterials.receivedBtn')}
            disabled={!(Number(received) > 0)}
            loading={busy === item.id}
            onPress={() => void act(item.id, () => pro.receiveMaterial(item.id, Number(received)))}
          />
        </View>
      ) : null}
      {item.status === 'issued' || item.status === 'partially_consumed' ? (
        <View style={{ gap: spacing.xs }}>
          <TextField label={`${say('proMaterials.usedSoFar')} (${unit})`} value={used} onChangeText={(v) => setUsed(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
          <View style={[styles.row, { gap: spacing.sm }]}>
            <View style={{ flex: 1 }}>
              <Button
               
                label={say('proMaterials.saveUse')}
                disabled={!(Number(used) > item.qtyConsumed && Number(used) <= item.qtyIssued)}
                loading={busy === item.id}
                onPress={() => void act(item.id, () => pro.reportMaterialUse(item.id, Number(used)))}
              />
            </View>
            {remaining > 0 ? (
              <View style={{ flex: 1 }}>
                <Button variant="secondary" label={say('proMaterials.returnRest', { qty: remaining })} loading={busy === `r${item.id}`} onPress={() => void act(`r${item.id}`, () => pro.returnMaterial(item.id))} />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      {item.status === 'return_requested' ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.returning', { qty: item.qtyReturnSent, shop: item.shopName ?? '' })}
        </AppText>
      ) : null}
      {item.status === 'consumed' || item.status === 'return_verified' ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.usedDone', { qty: item.qtyConsumed })}
          {item.issuePricePaise != null ? ` · ${formatRupees(Math.round(item.qtyConsumed * item.issuePricePaise))}` : ''}
        </AppText>
      ) : null}
      {item.status === 'disputed' ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.disputed')}
        </AppText>
      ) : null}
      {cancellable ? (
        <Button variant="ghost" label={say('proMaterials.cancel')} loading={busy === `c${item.id}`} onPress={() => void act(`c${item.id}`, () => pro.cancelMaterialItem(item.id))} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
