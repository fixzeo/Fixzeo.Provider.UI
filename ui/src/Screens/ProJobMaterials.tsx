import {
  useProClient,
  usePolling,
  type CaseMaterials,
  type MaterialFulfilment,
  type MaterialItem,
  type MaterialNeed,
  type MaterialOptionLine,
  type MaterialProduct,
  type MaterialShopOption,
  type PhotoFile,
  type PartOption,
  type ProJob,
  type SuggestedMaterial,
} from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText, QuantityStepper, readDeviceLocation } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees, rupeesToPaise } from '@fixzeo/shared';
import { AppText, Button, Divider, StatusPill, TextField, useTheme, type PillTone } from '@fixzeo/ui';
import { MapPin, Phone, Plus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, View } from 'react-native';

import { formatWhen } from './ProShopHours';
import { Chip, SpecsEditor, specsFromRows, type SpecRow } from './ProShopStock';
import { pick } from './ProWorkshop';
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
  approved_local: 'info',
};

/** What the expert says he needs for one line: all optional. */
interface NeedDraft {
  brand: string;
  model: string;
  note: string;
  specs: SpecRow[];
}
const EMPTY_NEED: NeedDraft = { brand: '', model: '', note: '', specs: [] };

/** The pieces of a need that are filled in, as the API takes them. */
function needOf(d: NeedDraft | undefined): Pick<MaterialNeed, 'brand' | 'model' | 'specs' | 'note'> {
  if (!d) return {};
  const specs = specsFromRows(d.specs);
  return {
    brand: d.brand.trim() || undefined,
    model: d.model.trim() || undefined,
    note: d.note.trim() || undefined,
    specs: Object.keys(specs).length ? specs : undefined,
  };
}

const specText = (specs: Record<string, string>) =>
  Object.entries(specs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');

/** The statuses where an approved line can be topped up. */
const TOP_UP = ['awaiting_shop', 'reserved', 'ready', 'issued', 'partially_consumed', 'approved_local'];

/** The product a shop would supply for a line: the expert's pick, else the best match. */
function productFor(line: MaterialOptionLine, pickId: string | undefined): MaterialProduct | null {
  return line.products.find((p) => p.inventoryId === (pickId ?? line.inventoryId)) ?? line.products[0] ?? null;
}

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
  // What the expert states about each line he asks for, and which product he picked per shop line.
  const [needs, setNeeds] = useState<Record<string, NeedDraft>>({});
  const [needOpen, setNeedOpen] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [noSupply, setNoSupply] = useState<string | null>(null);
  const [noSupplyReason, setNoSupplyReason] = useState('');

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
    setNeeds({});
    setNeedOpen(null);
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
    setPicks({});
    setConfirmed({});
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
          items: waiting.map((i) => ({ partId: i.partId, qty: i.qtyNeeded, itemId: direct ? i.id : undefined })),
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
  // A Direct Service only offers lines the shop has a matching product for.
  const itemsFor = (s: MaterialShopOption) => {
    const parts = new Set(
      s.lines
        .filter((l) => {
          if (!direct) return l.enough;
          const p = productFor(l, picks[`${s.shopId}:${l.partId}`]);
          return p != null && p.enough;
        })
        .map((l) => l.partId),
    );
    return waiting.filter((i) => parts.has(i.partId) && !i.excludedShopIds.includes(s.shopId));
  };
  const coversSome = (s: MaterialShopOption) => itemsFor(s).length > 0 || (!direct && !s.lines.some((l) => l.enough));
  // The expert must say he checked it when the shop does not state something he asked for.
  const needsCheck = (s: MaterialShopOption) =>
    direct &&
    (s.needsConfirmation ||
      itemsFor(s).some((i) => {
        const l = s.lines.find((x) => x.partId === i.partId);
        return l != null && productFor(l, picks[`${s.shopId}:${l.partId}`])?.match === 'unconfirmed';
      }));
  const shownShops = (shops ?? []).filter((s) => coversSome(s)).sort((a, b) => (direct ? Number(b.suitable) - Number(a.suitable) : 0));
  const unresolved = direct ? (data?.unresolved ?? 0) : 0;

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
                <View key={p.partId} style={{ gap: spacing.sm }}>
                <View style={[styles.row, { gap: spacing.md }]}>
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
                {direct && n > 0 ? (
                  needOpen === p.partId ? (
                    <NeedForm draft={needs[p.partId] ?? EMPTY_NEED} onChange={(d) => setNeeds({ ...needs, [p.partId]: d })} />
                  ) : (
                    <Button variant="ghost" label={say('proMaterials.needTitle')} onPress={() => setNeedOpen(p.partId)} />
                  )
                ) : null}
                </View>
              );
            })}
          <Button
            label={say('proMaterials.send')}
            disabled={chosen.length === 0}
            loading={busy === 'add'}
            onPress={() =>
              void act('add', async () => {
                await pro.requestMaterials(job.jobId, chosen.map(([partId, n]) => ({ partId, qty: n, ...(direct ? needOf(needs[partId]) : {}) })));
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
          {direct && shops && shops.length > 0 && shownShops.length === 0 ? <AppText tone="muted">{say('proMaterials.noMatch')}</AppText> : null}
          {shownShops.map((s) => (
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
              {direct
                ? s.lines
                    .filter((l) => l.products.length > 0 && waiting.some((i) => i.partId === l.partId))
                    .map((l) => {
                      const key = `${s.shopId}:${l.partId}`;
                      const chosenProduct = productFor(l, picks[key]);
                      if (!chosenProduct) return null;
                      return (
                        <View key={l.partId} style={{ gap: spacing.xs }}>
                          <View style={[styles.row, { gap: spacing.sm }]}>
                            {chosenProduct.photo ? <Image source={{ uri: pro.productPhotoUrl(chosenProduct.photo) }} style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors /> : null}
                            <View style={{ flex: 1 }}>
                              <AppText variant="bodyStrong">{chosenProduct.name}</AppText>
                              <AppText variant="caption" tone="muted">
                                {[chosenProduct.brand, chosenProduct.model].filter(Boolean).join(' · ')}
                                {Object.keys(chosenProduct.specs).length ? ` · ${specText(chosenProduct.specs)}` : ''}
                              </AppText>
                              <AppText variant="caption">{formatRupees(chosenProduct.pricePaise)}</AppText>
                            </View>
                          </View>
                          <StatusPill
                            tone={chosenProduct.match === 'exact' ? 'success' : chosenProduct.match === 'alternative' ? 'info' : 'warning'}
                            label={say(chosenProduct.match === 'exact' ? 'proMaterials.matchExact' : chosenProduct.match === 'alternative' ? 'proMaterials.matchAlternative' : 'proMaterials.matchUnconfirmed')}
                          />
                          {l.products.length > 1 ? (
                            <View style={{ gap: spacing.xs }}>
                              <AppText variant="caption" tone="muted">
                                {say('proMaterials.pickProduct')}
                              </AppText>
                              <View style={[styles.row, { gap: spacing.sm, flexWrap: 'wrap' }]}>
                                {l.products.map((p) => (
                                  <Chip key={p.inventoryId} label={`${p.name} · ${formatRupees(p.pricePaise)}`} on={p.inventoryId === chosenProduct.inventoryId} onPress={() => setPicks({ ...picks, [key]: p.inventoryId })} />
                                ))}
                              </View>
                            </View>
                          ) : null}
                        </View>
                      );
                    })
                : null}
              {needsCheck(s) ? (
                noSupply === s.shopId ? (
                  <View style={{ gap: spacing.sm }}>
                    <TextField label={say('proMaterials.cannotSupplyReason')} value={noSupplyReason} onChangeText={setNoSupplyReason} maxLength={200} />
                    <Button
                      variant="secondary"
                      label={say('proMaterials.cannotSupplySend')}
                      disabled={noSupplyReason.trim().length < 3}
                      loading={busy === `ns${s.shopId}`}
                      onPress={() =>
                        void act(`ns${s.shopId}`, async () => {
                          for (const i of itemsFor(s)) await pro.reportShopCannotSupply(i.id, s.shopId, noSupplyReason.trim());
                          setNoSupply(null);
                          setNoSupplyReason('');
                          setMode('list');
                        })
                      }
                    />
                  </View>
                ) : (
                  <Button variant="ghost" label={say('proMaterials.cannotSupply')} onPress={() => setNoSupply(s.shopId)} />
                )
              ) : null}
              {needsCheck(s) ? <Chip label={say('proMaterials.confirmProduct')} on={confirmed[s.shopId] === true} onPress={() => setConfirmed({ ...confirmed, [s.shopId]: !confirmed[s.shopId] })} /> : null}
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
                    disabled={s.openNow === false || (needsCheck(s) && !confirmed[s.shopId])}
                    label={say(direct ? 'proMaterials.propose' : 'proMaterials.orderHere')}
                    loading={busy === s.shopId}
                    onPress={() =>
                      void act(s.shopId, async () => {
                        const ids = itemsFor(s).map((i) => i.id);
                        if (direct) {
                          const chosenPicks = ids.flatMap((id) => {
                            const item = waiting.find((w) => w.id === id);
                            const line = s.lines.find((l) => l.partId === item?.partId);
                            const product = line ? productFor(line, picks[`${s.shopId}:${line.partId}`]) : null;
                            return product ? [{ itemId: id, inventoryId: product.inventoryId }] : [];
                          });
                          await pro.proposeMaterialShop(data!.requestId, s.shopId, ids, s.fulfilmentOptions.includes(fulfilment) ? fulfilment : 'pickup', {
                            picks: chosenPicks,
                            confirm: needsCheck(s) ? true : undefined,
                          });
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
          {unresolved > 0 && live ? (
            <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
              {say('proMaterials.workBlocked')}
            </AppText>
          ) : null}
          {items.map((i) => (
            <ItemCard key={i.id} item={i} busy={busy} act={act} caseId={job.caseId} direct={direct} live={live} localAllowed={data?.localAllowed === true} />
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
          {direct && live && (unresolved > 0 || data?.blockedByStaff) ? <NoOption jobId={job.jobId} blockedByStaff={data?.blockedByStaff === true} act={act} busy={busy} /> : null}
          {live ? (
            <Button variant="secondary" label={say('proMaterials.add')} icon={<Plus color={colors.primary} size={18} />} onPress={() => void openAdding()} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function NeedForm({ draft, onChange }: { draft: NeedDraft; onChange: (next: NeedDraft) => void }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <TextField label={say('proMaterials.needBrand')} value={draft.brand} onChangeText={(v) => onChange({ ...draft, brand: v })} maxLength={60} />
      <TextField label={say('proMaterials.needModel')} value={draft.model} onChangeText={(v) => onChange({ ...draft, model: v })} maxLength={60} />
      <AppText variant="label" tone="muted">
        {say('proMaterials.needSpecs')}
      </AppText>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.needSpecsHint')}
      </AppText>
      <SpecsEditor rows={draft.specs} onChange={(specs) => onChange({ ...draft, specs })} />
      <TextField label={say('proMaterials.needNote')} value={draft.note} onChangeText={(v) => onChange({ ...draft, note: v })} maxLength={200} />
    </View>
  );
}

/** Direct Service: buy a line at a local shop that is not a Fixzeo partner. The customer approves before anything is bought. */
function LocalForm({ item, act, busy }: { item: MaterialItem; act: (key: string, action: () => Promise<void>) => Promise<void>; busy: string | null }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [shopName, setShopName] = useState('');
  const [area, setArea] = useState('');
  const [product, setProduct] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [specs, setSpecs] = useState<SpecRow[]>([]);
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const paise = rupeesToPaise(Number(price));
  const ok = shopName.trim().length >= 2 && product.trim().length >= 2 && price !== '' && Number.isFinite(paise) && paise >= 1;
  const filled = specsFromRows(specs);
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong">{say('proMaterials.localTitle')}</AppText>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.localWhen')}
      </AppText>
      <TextField label={say('proMaterials.localShopName')} value={shopName} onChangeText={setShopName} maxLength={80} />
      <TextField label={say('proMaterials.localArea')} value={area} onChangeText={setArea} maxLength={80} />
      <TextField label={say('proMaterials.localProduct')} value={product} onChangeText={setProduct} maxLength={80} />
      <TextField label={say('proMaterials.localBrand')} value={brand} onChangeText={setBrand} maxLength={60} />
      <TextField label={say('proMaterials.localModel')} value={model} onChangeText={setModel} maxLength={60} />
      <SpecsEditor rows={specs} onChange={setSpecs} />
      <TextField label={say('proMaterials.localPrice')} value={price} onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
      <TextField label={say('proMaterials.localReason')} value={reason} onChangeText={setReason} maxLength={200} />
      <Button
        label={say('proMaterials.localSend')}
        disabled={!ok}
        loading={busy === `l${item.id}`}
        onPress={() =>
          void act(`l${item.id}`, () =>
            pro.proposeLocalMaterial(item.id, {
              shopName: shopName.trim(),
              shopArea: area.trim() || undefined,
              product: product.trim(),
              brand: brand.trim() || undefined,
              model: model.trim() || undefined,
              specs: Object.keys(filled).length ? filled : undefined,
              unitPricePaise: paise,
              reason: reason.trim() || undefined,
            }),
          )
        }
      />
    </View>
  );
}

/** After buying at the local shop: the receipt photo, what it says was paid, and how many were bought. */
function PurchaseForm({ item, caseId, act, busy }: { item: MaterialItem; caseId: string; act: (key: string, action: () => Promise<void>) => Promise<void>; busy: string | null }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing, radius } = useTheme();
  const [receipt, setReceipt] = useState<PhotoFile | null>(null);
  const [denied, setDenied] = useState(false);
  const [amount, setAmount] = useState('');
  const [qty, setQty] = useState(String(item.approvedQty ?? item.qtyNeeded));
  const paise = rupeesToPaise(Number(amount));
  const bought = Number(qty);
  const ok = receipt != null && amount !== '' && Number.isFinite(paise) && paise >= 1 && bought > 0 && bought <= (item.approvedQty ?? item.qtyNeeded);

  async function choose(source: 'camera' | 'library') {
    setDenied(false);
    const result = await pick(source);
    if (result === 'denied') return setDenied(true);
    if (result) setReceipt(result);
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong">{say('proMaterials.receiptTitle')}</AppText>
      {receipt ? <Image source={{ uri: receipt.uri }} style={{ width: 120, height: 120, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors /> : null}
      <View style={[styles.row, { gap: spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={say('proMaterials.receiptPick')} onPress={() => void choose('library')} />
        </View>
      </View>
      {denied ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {say('bookings.photos.denied')}
        </AppText>
      ) : null}
      <TextField label={say('proMaterials.receiptAmount')} value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
      <TextField label={say('proMaterials.receiptQty')} value={qty} onChangeText={(v) => setQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
      <AppText variant="caption" tone="muted">
        {say('proMaterials.receiptNeeded')}
      </AppText>
      <Button
        label={say('proMaterials.receiptSave')}
        disabled={!ok}
        loading={busy === `p${item.id}`}
        onPress={() => receipt && void act(`p${item.id}`, () => pro.recordLocalPurchase({ caseId, itemId: item.id, receipt, receiptAmountPaise: paise, qty: bought }))}
      />
    </View>
  );
}

/** Ask the customer to approve more of an approved material (a new line, proposed and approved like any other). */
function MoreControl({ item, act, busy }: { item: MaterialItem; act: (key: string, action: () => Promise<void>) => Promise<void>; busy: string | null }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState('1');
  if (!open) return <Button variant="ghost" label={say('proMaterials.moreTitle')} onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.moreBody')}
      </AppText>
      <TextField label={say('proMaterials.moreQty')} value={qty} onChangeText={(v) => setQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
      <Button
        label={say('proMaterials.moreSend')}
        disabled={!(Number(qty) > 0)}
        loading={busy === `m${item.id}`}
        onPress={() =>
          void act(`m${item.id}`, async () => {
            await pro.requestMoreMaterial(item.id, Number(qty));
            setOpen(false);
          })
        }
      />
    </View>
  );
}

/** Nobody can supply a material the customer accepts: Fixzeo staff take over. Nobody is charged. */
function NoOption({ jobId, blockedByStaff, act, busy }: { jobId: string; blockedByStaff: boolean; act: (key: string, action: () => Promise<void>) => Promise<void>; busy: string | null }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (blockedByStaff) {
    return (
      <View style={{ gap: spacing.xs }}>
        <AppText variant="caption" tone="muted">
          {say('proMaterials.noOptionSent')}
        </AppText>
        <AppText variant="caption" tone="muted">
          {say('proMaterials.staffReview')}
        </AppText>
      </View>
    );
  }
  if (!open) return <Button variant="ghost" label={say('proMaterials.noOptionTitle')} onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.noOptionBody')}
      </AppText>
      <TextField label={say('proMaterials.noOptionReason')} value={reason} onChangeText={setReason} maxLength={300} multiline />
      <Button
        label={say('proMaterials.noOptionSend')}
        disabled={reason.trim().length < 3}
        loading={busy === 'noOption'}
        onPress={() =>
          void act('noOption', async () => {
            await pro.reportNoMaterialOption(jobId, reason.trim());
            setOpen(false);
          })
        }
      />
    </View>
  );
}

function ItemCard({
  item,
  busy,
  act,
  caseId,
  direct,
  live,
  localAllowed,
}: {
  item: MaterialItem;
  busy: string | null;
  act: (key: string, action: () => Promise<void>) => Promise<void>;
  caseId: string;
  direct: boolean;
  live: boolean;
  localAllowed: boolean;
}) {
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
  // The server refuses to remove a line the customer declined.
  const cancellable = ['requested', 'awaiting_shop', 'reserved', 'ready'].includes(item.status) && !item.blocked;
  const local = item.source === 'local';
  const localPending = local && item.status === 'requested' && (item.proposalPending || item.proposedUnitPricePaise != null) && !item.blocked;
  const [localOpen, setLocalOpen] = useState(false);
  const needLine = [item.needBrand, item.needModel, Object.keys(item.needSpecs).length ? specText(item.needSpecs) : null, item.needNote].filter(Boolean).join(' · ');
  const productLine = [item.productName, item.productBrand, item.productModel].filter(Boolean).join(' · ');

  return (
    <View style={{ gap: spacing.xs, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
      <View style={[styles.rowBetween, { gap: spacing.sm }]}>
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {name} × {item.qtyNeeded} {unit}
        </AppText>
        <StatusPill tone={TONE[item.status] ?? 'neutral'} label={say(`proMaterials.status.${item.status}`)} />
      </View>
      {local ? (
        <StatusPill tone="warning" label={say('proMaterials.localLabel')} />
      ) : null}
      {needLine ? (
        <AppText variant="caption" tone="muted">
          {needLine}
        </AppText>
      ) : null}
      {productLine && !local ? (
        <View style={[styles.row, { gap: spacing.sm }]}>
          {item.productPhoto ? <Image source={{ uri: pro.productPhotoUrl(item.productPhoto) }} style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors /> : null}
          <AppText variant="caption" style={{ flex: 1 }}>
            {productLine}
            {Object.keys(item.productSpecs).length ? ` · ${specText(item.productSpecs)}` : ''}
          </AppText>
        </View>
      ) : null}
      {local && item.localProduct ? (
        <AppText variant="caption">
          {item.localProduct} · {item.localShopName}
          {item.localShopArea ? `, ${item.localShopArea}` : ''}
        </AppText>
      ) : null}
      {item.blocked && item.status === 'requested' ? (
        <View style={{ gap: 2 }}>
          <AppText variant="caption" tone="danger">
            {say('proMaterials.declinedTitle')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {say('proMaterials.declinedBody')}
          </AppText>
        </View>
      ) : null}
      {localPending ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.localWait')}
          {item.proposedUnitPricePaise != null ? ` · ${formatRupees(item.proposedUnitPricePaise)}` : ''}
        </AppText>
      ) : null}
      {item.status === 'approved_local' ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption">
            {say('proMaterials.localApproved', {
              qty: item.approvedQty ?? item.qtyNeeded,
              shop: item.localShopName ?? '',
              amount: item.approvedUnitPricePaise != null ? formatRupees(item.approvedUnitPricePaise) : '',
            })}
          </AppText>
          {live ? <PurchaseForm item={item} caseId={caseId} act={act} busy={busy} /> : null}
        </View>
      ) : null}
      {local && ['issued', 'partially_consumed', 'consumed'].includes(item.status) ? (
        <View style={{ gap: 2 }}>
          {item.issuePricePaise != null ? (
            <AppText variant="caption" tone="muted">
              {say('proMaterials.localCharged', { amount: formatRupees(item.issuePricePaise) })}
            </AppText>
          ) : null}
          <AppText variant="caption" tone="muted">
            {say('proMaterials.localYours')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {say('proMaterials.localUnused')}
          </AppText>
        </View>
      ) : null}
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
      {item.status === 'requested' && item.proposalPending && !local ? (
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
            {remaining > 0 && !local ? (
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
          {say(local ? 'proMaterials.localDisputed' : 'proMaterials.disputed')}
        </AppText>
      ) : null}
      {direct && live && localAllowed && item.status === 'requested' && !item.proposalPending && !localPending ? (
        localOpen ? <LocalForm item={item} act={act} busy={busy} /> : (
          <View style={{ gap: 2 }}>
            <AppText variant="caption" tone="muted">
              {say('proMaterials.noRegistered')}
            </AppText>
            <Button variant="secondary" label={say('proMaterials.localTitle')} onPress={() => setLocalOpen(true)} />
          </View>
        )
      ) : null}
      {direct && live && TOP_UP.includes(item.status) ? <MoreControl item={item} act={act} busy={busy} /> : null}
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
