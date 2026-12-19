import {
  usePolling,
  useProClient,
  type MaterialUnit,
  type MyShop,
  type ShopCatalogueItem,
  type ShopPartProposal,
  type ShopStockHistory,
} from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, TextField, Toggle, useTheme, type PillTone } from '@fixzeo/ui';
import { Check } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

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

function rupees(paise: number): string {
  const value = paise / 100;
  return `₹${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

/** A shop's price and stock for the platform catalogue, plus requests to add a material. */
export function ShopStock({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { spacing } = useTheme();
  const live = shop.status === 'active';
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ShopCatalogueItem[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await pro.shopCatalogue(shop.id, query.trim() || undefined));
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

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proShop.stockTitle')}
        </AppText>
        <AppText tone="muted">{live ? say('proShop.stockBody') : say('proShop.stockNotLive')}</AppText>
      </View>
      <TextField label={say('proShop.stockSearch')} value={query} onChangeText={setQuery} />
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {!items ? (
        <ActivityIndicator />
      ) : items.length === 0 ? (
        <AppText tone="muted">{say('proShop.stockNoParts')}</AppText>
      ) : (
        items.map((p) => (
          <StockRow
            key={p.partId}
            shopId={shop.id}
            item={p}
            live={live}
            name={getLocalizedText({ en: p.nameEn, hi: p.nameHi }, language)}
            open={openId === p.partId}
            onToggle={() => setOpenId(openId === p.partId ? null : p.partId)}
            onChanged={load}
          />
        ))
      )}
      <ProposePart shop={shop} />
    </View>
  );
}

function StockRow({
  shopId,
  item,
  live,
  name,
  open,
  onToggle,
  onChanged,
}: {
  shopId: string;
  item: ShopCatalogueItem;
  live: boolean;
  name: string;
  open: boolean;
  onToggle: () => void;
  onChanged: () => Promise<void>;
}) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  const [price, setPrice] = useState(item.pricePaise != null ? String(item.pricePaise / 100) : '');
  const [qty, setQty] = useState(item.stockQty != null ? String(item.stockQty) : '');
  const [brand, setBrand] = useState(item.brand ?? '');
  const [available, setAvailable] = useState(item.isAvailable ?? true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ShopStockHistory | null>(null);

  const paise = Math.round(Number(price) * 100);
  const quantity = Number(qty);
  const ok = live && price !== '' && qty !== '' && Number.isFinite(paise) && paise >= 1 && Number.isFinite(quantity) && quantity >= 0;

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle}>
        <View style={[styles.rowBetween, { gap: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">{name}</AppText>
            <AppText variant="caption" tone="muted">
              {item.stocked
                ? `${rupees(item.pricePaise ?? 0)} · ${item.stockQty} ${say(`proShop.units.${item.unit}`)}${item.isAvailable ? '' : ' · —'}`
                : say('proShop.stockNone')}
            </AppText>
          </View>
          {item.stocked ? <StatusPill tone={item.isAvailable ? 'success' : 'neutral'} label={say('proShop.stockInList')} /> : null}
        </View>
      </Pressable>
      {open ? (
        <View style={{ gap: spacing.md }}>
          {item.stocked && item.reservedQty ? (
            <AppText variant="caption" tone="muted">
              {say('proShop.stockReserved', { count: item.reservedQty })}
            </AppText>
          ) : null}
          <View style={[styles.row, { gap: spacing.md }]}>
            <View style={{ flex: 1 }}>
              <TextField label={say('proShop.stockPrice')} value={price} onChangeText={(v) => { setSaved(false); setPrice(v.replace(/[^0-9.]/g, '')); }} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <TextField label={`${say('proShop.stockQty')} (${say(`proShop.units.${item.unit}`)})`} value={qty} onChangeText={(v) => { setSaved(false); setQty(v.replace(/[^0-9.]/g, '')); }} keyboardType="decimal-pad" />
            </View>
          </View>
          <TextField label={say('proShop.stockBrand')} value={brand} onChangeText={(v) => { setSaved(false); setBrand(v); }} maxLength={60} />
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText style={{ flex: 1 }}>{say('proShop.stockAvailable')}</AppText>
            <Toggle value={available} onChange={(v) => { setSaved(false); setAvailable(v); }} accessibilityLabel={say('proShop.stockAvailable')} />
          </View>
          {error ? (
            <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </AppText>
          ) : null}
          <Button
            label={saved ? say('proShop.stockSaved') : say('proShop.stockSave')}
            disabled={!ok}
            loading={busy}
            onPress={() =>
              void act(async () => {
                await pro.setShopStock(shopId, { partId: item.partId, pricePaise: paise, stockQty: quantity, available, brand: brand.trim() || undefined });
                setSaved(true);
              })
            }
          />
          {item.stocked ? (
            <View style={[styles.row, { gap: spacing.sm }]}>
              <View style={{ flex: 1 }}>
                <Button variant="ghost" label={say('proShop.stockHistory')} onPress={() => void act(async () => setHistory(await pro.shopStockHistory(shopId, item.partId)))} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="ghost" label={say('proShop.stockRemove')} disabled={busy || !live} onPress={() => void act(() => pro.removeShopStock(shopId, item.partId))} />
              </View>
            </View>
          ) : null}
          {history ? (
            <View style={{ gap: spacing.xs }}>
              <AppText variant="label">{say('proShop.historyPrices')}</AppText>
              {history.prices.length === 0 ? <AppText variant="caption" tone="muted">{say('proShop.historyEmpty')}</AppText> : null}
              {history.prices.map((p, i) => (
                <AppText key={`p${i}`} variant="caption" tone="muted">
                  {new Date(p.at).toLocaleDateString()} · {p.oldPricePaise != null ? `${rupees(p.oldPricePaise)} → ` : ''}
                  {rupees(p.newPricePaise)}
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
          ) : null}
        </View>
      ) : null}
    </Card>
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
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, minHeight: 40 },
});
