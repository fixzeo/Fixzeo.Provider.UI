import {
  usePolling,
  useProClient,
  type MaterialUnit,
  type MyShop,
  type PhotoFile,
  type ShopCatalogueItem,
  type ShopPartProposal,
  type ShopProduct,
  type ShopStockHistory,
} from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, TextField, Toggle, useTheme, type PillTone } from '@fixzeo/ui';
import { formatRupees, rupeesToPaise } from '@fixzeo/shared';
import { Camera, Check, Images, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';

import { pick } from './ProWorkshop';

export interface SpecRow {
  name: string;
  value: string;
}

type Say = (key: string, options?: Record<string, unknown>) => string;

const TRADES = ['electrical', 'plumbing', 'carpentry', 'waterproofing', 'cleaning', 'furniture_assembly', 'appliances'];
const UNITS: MaterialUnit[] = ['piece', 'metre', 'kg', 'litre', 'set', 'pair', 'box'];
const PROPOSAL_TONE: Record<ShopPartProposal['status'], PillTone> = { pending_review: 'neutral', active: 'success', rejected: 'danger', merged: 'info' };

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { colors, radius, spacing } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderRadius: radius.pill,
          paddingHorizontal: spacing.md,
          borderColor: on ? colors.primary : colors.border,
          backgroundColor: on ? colors.primary : pressed ? colors.primarySoft : colors.surface,
        },
      ]}
    >
      {on ? <Check color={colors.onPrimary} size={14} /> : null}
      <AppText variant="label" style={{ color: on ? colors.onPrimary : colors.text, fontSize: 13, lineHeight: 18 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** The filled name/value rows as the specifications object the server takes. */
export function specsFromRows(rows: SpecRow[]): Record<string, string> {
  return Object.fromEntries(rows.filter((r) => r.name.trim() && r.value.trim()).map((r) => [r.name.trim(), r.value.trim()]));
}

export function SpecsEditor({ rows, onChange }: { rows: SpecRow[]; onChange: (next: SpecRow[]) => void }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      {rows.map((r, i) => (
        <View key={i} style={[styles.row, { gap: spacing.sm }]}>
          <View style={{ flex: 1 }}>
            <TextField label={say('proMaterials.specName')} value={r.name} maxLength={40} onChangeText={(v) => onChange(rows.map((x, k) => (k === i ? { ...x, name: v } : x)))} />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label={say('proMaterials.specValue')} value={r.value} maxLength={60} onChangeText={(v) => onChange(rows.map((x, k) => (k === i ? { ...x, value: v } : x)))} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={say('common.close')} hitSlop={8} onPress={() => onChange(rows.filter((_, k) => k !== i))}>
            <X color={colors.textMuted} size={18} />
          </Pressable>
        </View>
      ))}
      {rows.length < 10 ? <Button variant="secondary" label={say('proMaterials.addSpec')} onPress={() => onChange([...rows, { name: '', value: '' }])} /> : null}
    </View>
  );
}

function ProductHistory({ history }: { history: ShopStockHistory }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="label">{say('proShop.historyPrices')}</AppText>
      {history.prices.length === 0 ? <AppText variant="caption" tone="muted">{say('proShop.historyEmpty')}</AppText> : null}
      {history.prices.map((p, i) => (
        <AppText key={`p${i}`} variant="caption" tone="muted">
          {new Date(p.at).toLocaleDateString()} · {p.oldPricePaise != null ? `${formatRupees(p.oldPricePaise)} → ` : ''}
          {formatRupees(p.newPricePaise)}
        </AppText>
      ))}
      <AppText variant="label" style={{ color: colors.text }}>
        {say('proShop.historyMoves')}
      </AppText>
      {history.moves.map((m, i) => (
        <AppText key={`m${i}`} variant="caption" tone="muted">
          {new Date(m.at).toLocaleDateString()} · {say(`proShop.moveKinds.${m.kind}`)} {m.stockDelta > 0 ? '+' : ''}
          {m.stockDelta || m.reservedDelta} → {m.stockAfter}
        </AppText>
      ))}
    </View>
  );
}

/** A shop's own products (brand, model, specifications, photos, price, stock) under the platform's material types. */
export function ShopStock({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { spacing } = useTheme();
  const live = shop.status === 'active';
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ShopProduct[] | null>(null);
  const [editing, setEditing] = useState<ShopProduct | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await pro.shopProducts(shop.id, query.trim() || undefined));
      setError(null);
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }, [pro, shop.id, query, say]);

  // Search as the person types, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  if (editing) {
    return (
      <ProductForm
        shop={shop}
        product={editing === 'new' ? null : editing}
        onDone={async () => {
          setEditing(null);
          await load();
        }}
      />
    );
  }

  // Sorted by material type so each type's products sit together.
  const sorted = [...(items ?? [])].sort((a, b) => a.partNameEn.localeCompare(b.partNameEn) || a.name.localeCompare(b.name));

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proMaterials.shop.productsTitle')}
        </AppText>
        <AppText tone="muted">{live ? say('proShop.stockBody') : say('proShop.stockNotLive')}</AppText>
      </View>
      <Button label={say('proMaterials.shop.productAdd')} disabled={!live} onPress={() => setEditing('new')} />
      <TextField label={say('proMaterials.shop.productSearch')} value={query} onChangeText={setQuery} />
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {!items ? (
        <ActivityIndicator />
      ) : sorted.length === 0 ? (
        <AppText tone="muted">{say('proMaterials.shop.productNone')}</AppText>
      ) : (
        sorted.map((p, i) => {
          const type = getLocalizedText({ en: p.partNameEn, hi: p.partNameHi }, language);
          const specs = Object.entries(p.specs).map(([k, v]) => `${k}: ${v}`).join(', ');
          return (
            <View key={p.id} style={{ gap: spacing.xs }}>
              {i === 0 || sorted[i - 1].partId !== p.partId ? (
                <AppText variant="label" tone="muted">
                  {type}
                </AppText>
              ) : null}
              <Card>
                <Pressable accessibilityRole="button" onPress={() => setEditing(p)} style={[styles.row, { gap: spacing.md }]}>
                  {p.photoPaths[0] ? <Image source={{ uri: pro.productPhotoUrl(p.photoPaths[0]) }} style={styles.thumb} accessibilityIgnoresInvertColors /> : null}
                  <View style={{ flex: 1 }}>
                    <AppText variant="bodyStrong">{p.name}</AppText>
                    {p.brand || p.model ? (
                      <AppText variant="caption" tone="muted">
                        {[p.brand, p.model].filter(Boolean).join(' · ')}
                      </AppText>
                    ) : null}
                    {specs ? (
                      <AppText variant="caption" tone="muted">
                        {specs}
                      </AppText>
                    ) : null}
                    <AppText variant="caption" tone="muted">
                      {formatRupees(p.pricePaise)} · {p.stockQty} {say(`proShop.units.${p.unit}`)}
                      {p.reservedQty > 0 ? ` · ${say('proMaterials.shop.productReserved', { qty: p.reservedQty })}` : ''}
                    </AppText>
                    {p.hiddenByStaff ? (
                      <AppText variant="caption" tone="danger">
                        {say('proMaterials.shop.productHidden')}
                      </AppText>
                    ) : null}
                  </View>
                  <StatusPill tone={p.isAvailable && !p.hiddenByStaff ? 'success' : 'neutral'} label={p.isAvailable ? say('proMaterials.shop.productAvailable') : '—'} />
                </Pressable>
              </Card>
            </View>
          );
        })
      )}
      <ProposePart shop={shop} />
    </View>
  );
}

function ProductForm({ shop, product, onDone }: { shop: MyShop; product: ShopProduct | null; onDone: () => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const locked = product?.hiddenByStaff ?? false;
  const [parts, setParts] = useState<ShopCatalogueItem[] | null>(null);
  const [partId, setPartId] = useState(product?.partId ?? '');
  const [typeQuery, setTypeQuery] = useState('');
  const [name, setName] = useState(product?.name ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [model, setModel] = useState(product?.model ?? '');
  const [specs, setSpecs] = useState<SpecRow[]>(Object.entries(product?.specs ?? {}).map(([k, v]) => ({ name: k, value: v })));
  const [description, setDescription] = useState(product?.description ?? '');
  const [price, setPrice] = useState(product ? String(product.pricePaise / 100) : '');
  const [qty, setQty] = useState(product ? String(product.stockQty) : '');
  const [available, setAvailable] = useState(product?.isAvailable ?? true);
  const [keep, setKeep] = useState<string[]>(product?.photoPaths ?? []);
  const [added, setAdded] = useState<PhotoFile[]>([]);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ShopStockHistory | null>(null);

  useEffect(() => {
    pro.shopCatalogue(shop.id).then(setParts, (e) => setError(say(getBookingErrorMessageKey(e))));
  }, [pro, shop.id, say]);

  const partName = (p: ShopCatalogueItem) => getLocalizedText({ en: p.nameEn, hi: p.nameHi }, language);
  const chosen = (parts ?? []).find((p) => p.partId === partId) ?? null;
  const shown = (parts ?? []).filter((p) => p.partId !== partId && partName(p).toLowerCase().includes(typeQuery.trim().toLowerCase())).slice(0, 12);
  const paise = rupeesToPaise(Number(price));
  const quantity = Number(qty);
  const ok = !locked && partId !== '' && name.trim().length > 0 && price !== '' && Number.isFinite(paise) && paise >= 1 && qty !== '' && Number.isFinite(quantity) && quantity >= 0;
  const photoCount = keep.length + added.length;

  async function addPhoto(source: 'camera' | 'library') {
    setDenied(false);
    const result = await pick(source);
    if (result === 'denied') return setDenied(true);
    if (result) setAdded([...added, result].slice(0, 4 - keep.length));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const id = await pro.saveShopProduct(shop.id, {
        id: product?.id,
        partId,
        name: name.trim(),
        brand: brand.trim() || undefined,
        model: model.trim() || undefined,
        specs: specsFromRows(specs),
        description: description.trim() || undefined,
        pricePaise: paise,
        stockQty: quantity,
        available,
      });
      const photosChanged = added.length > 0 || keep.length !== (product?.photoPaths.length ?? 0);
      if (photosChanged) await pro.setShopProductPhotos(shop.id, id, keep, added);
      await onDone();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
      setBusy(false);
    }
  }

  async function remove() {
    if (!product) return;
    setBusy(true);
    setError(null);
    try {
      await pro.removeShopProduct(shop.id, product.id);
      await onDone();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.md }}>
      <AppText variant="heading" accessibilityRole="header">
        {product ? say('proMaterials.shop.productEdit') : say('proMaterials.shop.productAdd')}
      </AppText>
      {locked ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.shop.productHidden')}
        </AppText>
      ) : null}
      <AppText variant="label" tone="muted">
        {say('proMaterials.shop.productType')}
      </AppText>
      {!parts ? <ActivityIndicator /> : null}
      {chosen ? <Chip label={partName(chosen)} on onPress={() => (product ? undefined : setPartId(''))} /> : null}
      {!product || !chosen ? (
        <>
          <TextField label={say('proShop.stockSearch')} value={typeQuery} onChangeText={setTypeQuery} />
          <View style={[styles.wrap, { gap: spacing.sm }]}>
            {shown.map((p) => (
              <Chip key={p.partId} label={partName(p)} on={false} onPress={() => setPartId(p.partId)} />
            ))}
          </View>
        </>
      ) : null}
      <TextField label={say('proMaterials.shop.productName')} value={name} onChangeText={setName} maxLength={120} />
      <TextField label={say('proMaterials.shop.productBrand')} value={brand} onChangeText={setBrand} maxLength={60} />
      <TextField label={say('proMaterials.shop.productModel')} value={model} onChangeText={setModel} maxLength={60} />
      <AppText variant="label" tone="muted">
        {say('proMaterials.shop.productSpecs')}
      </AppText>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.shop.productSpecsHint')}
      </AppText>
      <SpecsEditor rows={specs} onChange={setSpecs} />
      <TextField label={say('proMaterials.shop.productDesc')} value={description} onChangeText={setDescription} multiline maxLength={500} />
      <View style={[styles.row, { gap: spacing.md }]}>
        <View style={{ flex: 1 }}>
          <TextField label={say('proMaterials.shop.productPrice')} value={price} onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label={`${say('proMaterials.shop.productStock')}${chosen ? ` (${say(`proShop.units.${chosen.unit}`)})` : ''}`} value={qty} onChangeText={(v) => setQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
        </View>
      </View>
      {product && product.reservedQty > 0 ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.shop.productReserved', { qty: product.reservedQty })}
        </AppText>
      ) : null}
      <View style={[styles.rowBetween, { gap: spacing.md }]}>
        <AppText style={{ flex: 1 }}>{say('proMaterials.shop.productAvailable')}</AppText>
        <Toggle value={available} onChange={setAvailable} accessibilityLabel={say('proMaterials.shop.productAvailable')} />
      </View>
      <AppText variant="label" tone="muted">
        {say('proMaterials.shop.productPhotos')}
      </AppText>
      <View style={[styles.wrap, { gap: spacing.sm }]}>
        {keep.map((path) => (
          <View key={path}>
            <Image source={{ uri: pro.productPhotoUrl(path) }} style={[styles.photo, { borderRadius: radius.md, backgroundColor: colors.surfaceRaised }]} accessibilityIgnoresInvertColors />
            <Pressable accessibilityRole="button" accessibilityLabel={say('common.close')} hitSlop={8} onPress={() => setKeep(keep.filter((k) => k !== path))} style={[styles.remove, { backgroundColor: colors.overlay }]}>
              <X color={colors.onInk} size={14} />
            </Pressable>
          </View>
        ))}
        {added.map((p, i) => (
          <View key={p.uri}>
            <Image source={{ uri: p.uri }} style={[styles.photo, { borderRadius: radius.md, backgroundColor: colors.surfaceRaised }]} accessibilityIgnoresInvertColors />
            <Pressable accessibilityRole="button" accessibilityLabel={say('common.close')} hitSlop={8} onPress={() => setAdded(added.filter((_, k) => k !== i))} style={[styles.remove, { backgroundColor: colors.overlay }]}>
              <X color={colors.onInk} size={14} />
            </Pressable>
          </View>
        ))}
      </View>
      {photoCount < 4 ? (
        <View style={[styles.row, { gap: spacing.sm }]}>
          {Platform.OS !== 'web' ? (
            <View style={{ flex: 1 }}>
              <Button variant="secondary" label={say('proMaterials.shop.productAddPhoto')} icon={<Camera color={colors.primary} size={18} />} onPress={() => void addPhoto('camera')} />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Button variant="secondary" label={say('proMaterials.shop.productAddPhoto')} icon={<Images color={colors.primary} size={18} />} onPress={() => void addPhoto('library')} />
          </View>
        </View>
      ) : null}
      {denied ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {say('bookings.photos.denied')}
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <Button label={say('proMaterials.shop.productSave')} disabled={!ok} loading={busy} onPress={() => void save()} />
      {product ? (
        <View style={[styles.row, { gap: spacing.sm }]}>
          <View style={{ flex: 1 }}>
            <Button variant="ghost" label={say('proShop.stockHistory')} disabled={busy} onPress={() => void pro.shopProductHistory(shop.id, product.id).then(setHistory, (e) => setError(say(getBookingErrorMessageKey(e))))} />
          </View>
          <View style={{ flex: 1 }}>
            <Button variant="ghost" label={say('proMaterials.shop.productRemove')} disabled={busy || locked} onPress={() => void remove()} />
          </View>
        </View>
      ) : null}
      {history ? <ProductHistory history={history} /> : null}
      <Button variant="ghost" label={say('common.close')} disabled={busy} onPress={() => void onDone()} />
    </View>
  );
}

function ProposePart({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [name, setName] = useState('');
  const [trade, setTrade] = useState('electrical');
  const [unit, setUnit] = useState<MaterialUnit>('piece');
  const [list, setList] = useState<ShopPartProposal[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await pro.shopProposals(shop.id));
    } catch {
      // The list is secondary: keep the last one if a refresh fails.
    }
  }, [pro, shop.id]);
  usePolling(load, 30_000, true);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await pro.proposePart(shop.id, { name: name.trim(), trade, unit });
      setName('');
      setSent(true);
      await load();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <AppText variant="heading">{say('proShop.proposeTitle')}</AppText>
      <AppText variant="caption" tone="muted">
        {say('proShop.proposeBody')}
      </AppText>
      <TextField label={say('proShop.proposeName')} value={name} onChangeText={(v) => { setSent(false); setName(v); }} maxLength={80} />
      <AppText variant="label" tone="muted">
        {say('proShop.proposeTrade')}
      </AppText>
      <View style={[styles.wrap, { gap: spacing.sm }]}>
        {TRADES.map((c) => (
          <Chip key={c} label={say(`trades.${c}`)} on={trade === c} onPress={() => setTrade(c)} />
        ))}
      </View>
      <AppText variant="label" tone="muted">
        {say('proShop.proposeUnit')}
      </AppText>
      <View style={[styles.wrap, { gap: spacing.sm }]}>
        {UNITS.map((u) => (
          <Chip key={u} label={say(`proShop.units.${u}`)} on={unit === u} onPress={() => setUnit(u)} />
        ))}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <Button label={sent ? say('proShop.proposeSent') : say('proShop.proposeSend')} disabled={name.trim().length < 2} loading={busy} onPress={() => void send()} />
      {list.length ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="label">{say('proShop.proposalsTitle')}</AppText>
          {list.map((p) => (
            <View key={p.partId} style={[styles.rowBetween, { gap: spacing.md }]}>
              <View style={{ flex: 1 }}>
                <AppText>{p.name}</AppText>
                {p.status === 'merged' && p.mergedIntoName ? (
                  <AppText variant="caption" tone="muted">
                    {say('proShop.propStatus.merged')} {p.mergedIntoName}
                  </AppText>
                ) : null}
                {p.note ? (
                  <AppText variant="caption" tone="muted">
                    {p.note}
                  </AppText>
                ) : null}
              </View>
              <StatusPill tone={PROPOSAL_TONE[p.status]} label={p.status === 'merged' ? say('proShop.propStatus.merged') : say(`proShop.propStatus.${p.status}`)} />
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  photo: { width: 84, height: 84 },
  remove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, minHeight: 40 },
});
