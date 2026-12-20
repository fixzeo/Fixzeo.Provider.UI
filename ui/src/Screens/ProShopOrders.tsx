import { useProClient, usePolling, type MyShop, type ShopOrder, type ShopOrderItem } from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { formatRupees } from '@fixzeo/shared';
import { AppText, Button, Card, StatusPill, TextField, Toggle, useTheme, type PillTone } from '@fixzeo/ui';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;

const TONE: Partial<Record<ShopOrderItem['status'], PillTone>> = {
  ready: 'info',
  issued: 'info',
  partially_consumed: 'info',
  consumed: 'success',
  return_verified: 'success',
  disputed: 'danger',
};

/** Orders experts have sent to this shop: confirm what can be supplied, hand it over, take returns. */
export function ShopOrders({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [open, setOpen] = useState(true);
  const [orders, setOrders] = useState<ShopOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOrders(await pro.shopOrders(shop.id, open));
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }, [pro, shop.id, open, say]);
  usePolling(load, 10_000, true);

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

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proMaterials.shop.title')}
        </AppText>
        <AppText tone="muted">{say('proMaterials.shop.intro')}</AppText>
      </View>
      <Button
        variant="secondary"
        label={open ? say('proMaterials.shop.showClosed') : say('proMaterials.shop.showOpen')}
        onPress={() => {
          setOrders(null);
          setOpen(!open);
        }}
      />
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      {!orders ? <ActivityIndicator /> : null}
      {orders && orders.length === 0 ? <AppText tone="muted">{open ? say('proMaterials.shop.none') : say('proMaterials.shop.noneClosed')}</AppText> : null}
      {(orders ?? []).map((o) => (
        <Card key={o.orderId}>
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {say('proMaterials.shop.from', { name: o.proName })}
            </AppText>
            <AppText variant="caption" tone="muted">
              {new Date(o.createdAt).toLocaleDateString()}
            </AppText>
          </View>
          {o.items
            .filter((i) => i.status !== 'cancelled')
            .map((i) => (
              <OrderItem key={i.id} item={i} busy={busy} act={act} />
            ))}
          {o.items.some((i) => i.status === 'awaiting_shop' && !i.approvalNeeded) ? (
            <View style={[styles.row, { gap: spacing.sm }]}>
              <View style={{ flex: 1 }}>
                <Button label={say('proMaterials.shop.acceptAll')} loading={busy === `a${o.orderId}`} onPress={() => void act(`a${o.orderId}`, () => pro.acceptOrder(o.orderId))} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="secondary" label={say('proMaterials.shop.rejectAll')} loading={busy === `x${o.orderId}`} onPress={() => void act(`x${o.orderId}`, () => pro.rejectOrder(o.orderId))} />
              </View>
            </View>
          ) : null}
          {o.items.some((i) => i.status === 'reserved') ? (
            <Button label={say('proMaterials.shop.markReady')} loading={busy === o.orderId} onPress={() => void act(o.orderId, () => pro.markOrderReady(o.orderId))} />
          ) : null}
        </Card>
      ))}
    </View>
  );
}

function OrderItem({ item, busy, act }: { item: ShopOrderItem; busy: string | null; act: (key: string, action: () => Promise<void>) => Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const name = getLocalizedText({ en: item.nameEn, hi: item.nameHi }, language);
  const unit = say(`proShop.units.${item.unit}`);
  const [confirmEdit, setConfirmQty] = useState<string | null>(null);
  const confirmQty = confirmEdit ?? String(item.qtyNeeded);
  const [handEdit, setHandQty] = useState<string | null>(null);
  const [backEdit, setBackQty] = useState<string | null>(null);
  const handQty = handEdit ?? String(item.qtyConfirmed);
  const backQty = backEdit ?? String(item.qtyReturnSent);
  const [good, setGood] = useState(true);

  return (
    <View style={{ gap: spacing.xs, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md }}>
      <View style={[styles.rowBetween, { gap: spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">
            {name} × {item.qtyNeeded} {unit}
          </AppText>
          {item.productName ? (
            <View style={[styles.row, { gap: spacing.sm }]}>
              {item.photo ? <Image source={{ uri: pro.productPhotoUrl(item.photo) }} style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.surfaceRaised }} accessibilityIgnoresInvertColors /> : null}
              <AppText variant="caption" style={{ flex: 1 }}>
                {say('proMaterials.shop.orderProduct', { name: [item.productName, item.brand, item.model].filter(Boolean).join(' · ') })}
              </AppText>
            </View>
          ) : null}
          {item.needNote ? (
            <AppText variant="caption" tone="muted">
              {item.needNote}
            </AppText>
          ) : null}
          {item.unitPricePaise != null ? (
            <AppText variant="caption" tone="muted">
              {say('proMaterials.shop.unitPrice', { amount: formatRupees(item.unitPricePaise) })}
            </AppText>
          ) : null}
        </View>
        <StatusPill tone={TONE[item.status] ?? 'neutral'} label={say(`proMaterials.status.${item.status}`)} />
      </View>

      {item.status === 'awaiting_shop' && item.respondBy ? (
        <AppText variant="caption" tone="muted">
          {say('proMaterials.respondBy', { time: new Date(item.respondBy).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}
        </AppText>
      ) : null}
      {item.status === 'awaiting_shop' ? (
        item.approvalNeeded ? (
          <AppText variant="caption" tone="muted">
            {say('proMaterials.shop.needsApproval')}
          </AppText>
        ) : (
          <View style={{ gap: spacing.xs }}>
            <TextField label={`${say('proMaterials.shop.confirmQty')} (${unit})`} value={confirmQty} onChangeText={(v) => setConfirmQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
            <View style={[styles.row, { gap: spacing.sm }]}>
              <View style={{ flex: 1 }}>
                <Button label={say('proMaterials.shop.confirm')} disabled={!(Number(confirmQty) > 0)} loading={busy === item.id} onPress={() => void act(item.id, () => pro.confirmMaterialItem(item.id, Number(confirmQty)))} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="secondary" label={say('proMaterials.shop.decline')} loading={busy === `d${item.id}`} onPress={() => void act(`d${item.id}`, () => pro.declineMaterialItem(item.id))} />
              </View>
            </View>
          </View>
        )
      ) : null}

      {item.status === 'reserved' ? (
        <View style={[styles.row, { gap: spacing.sm }]}>
          <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
            {say('proMaterials.reserved', { qty: item.qtyConfirmed })}
          </AppText>
          <Button variant="ghost" label={say('proMaterials.shop.decline')} loading={busy === `d${item.id}`} onPress={() => void act(`d${item.id}`, () => pro.declineMaterialItem(item.id))} />
        </View>
      ) : null}

      {item.status === 'ready' ? (
        item.qtyHanded != null ? (
          <AppText variant="caption" tone="muted">
            {say('proMaterials.shop.handed', { qty: item.qtyHanded })} · {say('proMaterials.shop.waitingExpert')}
          </AppText>
        ) : (
          <View style={{ gap: spacing.xs }}>
            <TextField label={`${say('proMaterials.shop.handQty')} (${unit})`} value={handQty} onChangeText={(v) => setHandQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
            <Button label={say('proMaterials.shop.hand')} disabled={!(Number(handQty) > 0)} loading={busy === item.id} onPress={() => void act(item.id, () => pro.handOverMaterial(item.id, Number(handQty)))} />
          </View>
        )
      ) : null}

      {item.status === 'return_requested' ? (
        <View style={{ gap: spacing.xs }}>
          <TextField label={`${say('proMaterials.shop.returnQty')} (${unit})`} value={backQty} onChangeText={(v) => setBackQty(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText style={{ flex: 1 }}>{say('proMaterials.shop.returnOk')}</AppText>
            <Toggle value={good} onChange={setGood} accessibilityLabel={say('proMaterials.shop.returnOk')} />
          </View>
          <Button label={say('proMaterials.shop.receiveReturn')} disabled={backQty === '' || Number(backQty) < 0} loading={busy === item.id} onPress={() => void act(item.id, () => pro.receiveMaterialReturn(item.id, Number(backQty), good))} />
        </View>
      ) : null}

      {item.status === 'disputed' ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.disputed')}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
