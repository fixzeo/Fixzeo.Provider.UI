import {
  useProClient,
  usePolling,
  type ApplianceType,
  type MyShop,
  type ShopAbility,
  type ShopCategory,
  type ShopDetailsInput,
  type ShopDocumentKind,
} from '@fixzeo/api-client';
import { describePlace, getBookingErrorMessageKey, getLocalizedText, readDeviceLocation } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, TextField, Toggle, useTheme } from '@fixzeo/ui';
import { ArrowLeft, ChevronRight, MapPin, Plus, Store, Wrench } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { SHOP_STATUS_TONE, shopKind, shopStatusKey } from './ProBusinessCard';
import { ShopHours } from './ProShopHours';
import { ShopMoney } from './ProShopMoney';
import { ShopOrders } from './ProShopOrders';
import { useNotifications } from './ProNotifications';
import { ShopRepairs } from './ProShopRepairs';
import { Chip, ShopStock } from './ProShopStock';
import { pick } from './ProWorkshop';

type Say = (key: string, options?: Record<string, unknown>) => string;

const CATEGORIES: ShopCategory[] = ['electrical', 'plumbing', 'carpentry', 'appliances', 'hardware', 'other'];
const DOC_KINDS: ShopDocumentKind[] = ['id_proof', 'address_proof', 'shopfront', 'licence', 'gst', 'bank_proof'];
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * "Business & Shop": the businesses on this personal account (material shops and appliance repair workshops), each with
 * its status, and the way to add one. A row of chips at the top switches between personal work and each business.
 */
export function ProShopScreen({ onBack, canRepair, onAppliances }: { onBack: () => void; canRepair: boolean; onAppliances: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  const [shops, setShops] = useState<MyShop[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null = the hub, 'new-parts' / 'new-workshop' = a registration form, a shop id = that business.
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { counts } = useNotifications();
  const waiting = (id: string) => (counts.shopOrders[id] ?? 0) + (counts.shopRepairs[id] ?? 0);

  const load = useCallback(async () => {
    try {
      setShops(await pro.myShops());
      setError(null);
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    }
  }, [pro, t]);
  usePolling(load, 15_000, true);

  const current = open && !open.startsWith('new-') ? shops?.find((s) => s.id === open) : null;
  // A rejected business does not count: it can be registered again once it is fixed.
  const live = (shops ?? []).filter((s) => s.status !== 'rejected');
  const has = (kind: 'parts' | 'workshop') => live.some((s) => shopKind(s) === kind || shopKind(s) === 'both');
  const full = live.length >= 3;
  const options = (['parts', 'workshop'] as const).filter((k) => adding || !has(k));

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }} keyboardShouldPersistTaps="handled">
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('proShop.back')}
          onPress={() => (open ? setOpen(null) : onBack())}
          hitSlop={12}
          style={{ padding: 4 }}
        >
          <ArrowLeft color={colors.text} size={24} />
        </Pressable>
        <AppText variant="title" accessibilityRole="header">
          {say('proShop.title')}
        </AppText>
      </View>

      {shops && shops.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          <Chip label={say('proShop.hub.personal')} on={false} onPress={onBack} />
          {shops.map((s) => (
            <Chip key={s.id} label={waiting(s.id) > 0 ? `${s.name} (${waiting(s.id)})` : s.name} on={open === s.id} onPress={() => setOpen(s.id)} />
          ))}
        </ScrollView>
      ) : null}

      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}

      {!shops ? (
        error ? (
          <Button variant="secondary" label={say('common.retry')} onPress={() => void load()} />
        ) : (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
        )
      ) : open === 'new-parts' || open === 'new-workshop' ? (
        <ShopForm
          kind={open === 'new-parts' ? 'parts' : 'workshop'}
          onSaved={async (id) => {
            await load();
            setAdding(false);
            setOpen(id);
          }}
        />
      ) : current ? (
        <ShopPage shop={current} reload={load} canRepair={canRepair} onAppliances={onAppliances} />
      ) : (
        <>
          <AppText tone="muted">{say('proShop.hubIntro')}</AppText>

          {shops.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              <AppText variant="bodyStrong">{say('proShop.hub.yours')}</AppText>
              {shops.map((s) => (
                <BusinessRow key={s.id} shop={s} onPress={() => setOpen(s.id)} />
              ))}
            </View>
          ) : null}

          {full ? (
            <AppText variant="caption" tone="muted">
              {say('proShop.hub.full')}
            </AppText>
          ) : (
            <View style={{ gap: spacing.sm }}>
              {options.map((k) => (
                <RegisterCard key={k} kind={k} onPress={() => setOpen(`new-${k}`)} />
              ))}
              {!adding && options.length === 0 ? <Button variant="ghost" label={say('proShop.hub.addAnother')} onPress={() => setAdding(true)} /> : null}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

function KindIcon({ kind, size = 22, color }: { kind: 'parts' | 'workshop' | 'both'; size?: number; color: string }) {
  return kind === 'workshop' ? <Wrench color={color} size={size} /> : <Store color={color} size={size} />;
}

/** One business on the account: its type, name and where it stands. */
function BusinessRow({ shop, onPress }: { shop: MyShop; onPress: () => void }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  const kind = shopKind(shop);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${shop.name}, ${say(`proShop.hub.type${kind === 'both' ? 'Both' : kind === 'parts' ? 'Parts' : 'Workshop'}`)}`} onPress={onPress}>
      <Card>
        <View style={[styles.row, { gap: spacing.md }]}>
          <View style={[styles.tile, { backgroundColor: colors.night }]}>
            <KindIcon kind={kind} color={colors.onInk} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {shop.name}
            </AppText>
            <AppText variant="caption" tone="muted">
              {say(`proShop.hub.type${kind === 'both' ? 'Both' : kind === 'parts' ? 'Parts' : 'Workshop'}`)}
            </AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {shop.address}
            </AppText>
          </View>
          <View style={{ alignItems: 'flex-end', gap: spacing.xs }}>
            <StatusPill tone={SHOP_STATUS_TONE[shop.status]} label={say(`proShop.status.${shopStatusKey(shop)}`)} />
            <ChevronRight color={colors.textMuted} size={18} />
          </View>
        </View>
      </Card>
    </Pressable>
  );
}

/** Add a business of one type to the account. */
function RegisterCard({ kind, onPress }: { kind: 'parts' | 'workshop'; onPress: () => void }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing } = useTheme();
  const key = kind === 'parts' ? 'regParts' : 'regWorkshop';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={say(`proShop.hub.${key}`)} onPress={onPress}>
      <Card>
        <View style={[styles.row, { gap: spacing.md }]}>
          <View style={[styles.tile, { backgroundColor: colors.primarySoft }]}>
            <KindIcon kind={kind} color={colors.primary} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{say(`proShop.hub.${key}`)}</AppText>
            <AppText variant="caption" tone="muted">
              {say(`proShop.hub.${key}Body`)}
            </AppText>
          </View>
          <Plus color={colors.primary} size={22} />
        </View>
      </Card>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// The form: used to register a shop and to edit one
// ---------------------------------------------------------------------------
function ShopForm({ shop, kind, onSaved }: { shop?: MyShop; kind?: ShopAbility; onSaved: (id: string) => void | Promise<void> }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { language } = useLanguage();
  const { colors, spacing } = useTheme();
  // A shop that is live may only change its day-to-day details.
  const locked = shop?.status === 'active';
  const first = shop?.schedule[0];

  const [name, setName] = useState(shop?.name ?? '');
  const [ownerName, setOwnerName] = useState(shop?.ownerName ?? '');
  const [phone, setPhone] = useState(shop?.phone ?? '');
  const [email, setEmail] = useState(shop?.email ?? '');
  const [address, setAddress] = useState(shop?.address ?? '');
  const [pincode, setPincode] = useState(shop?.pincode ?? '');
  const [where, setWhere] = useState<{ lat: number; lng: number } | null>(shop ? { lat: shop.lat, lng: shop.lng } : null);
  const [gst, setGst] = useState(shop?.gstNo ?? '');
  // A business has one type, chosen when it is registered; an older shop that is both keeps both.
  const abilities: ShopAbility[] = shop?.abilities ?? [kind ?? 'parts'];
  const sellsParts = abilities.includes('parts');
  const isWorkshop = abilities.includes('workshop');
  const [categories, setCategories] = useState<ShopCategory[]>(shop?.categories ?? []);
  const [appliances, setAppliances] = useState<string[]>(shop?.appliances ?? []);
  const [km, setKm] = useState(String((shop?.serviceRadiusM ?? 5000) / 1000));
  const [delivers, setDelivers] = useState(shop?.delivers ?? false);
  const [opens, setOpens] = useState(first?.opens ?? '09:00');
  const [closes, setCloses] = useState(first?.closes ?? '20:00');
  const [holder, setHolder] = useState(shop?.payoutHolder ?? '');
  const [upi, setUpi] = useState(shop?.payoutUpi ?? '');
  const [ifsc, setIfsc] = useState(shop?.payoutIfsc ?? '');
  const [last4, setLast4] = useState(shop?.payoutAccountLast4 ?? '');
  const [catalogue, setCatalogue] = useState<ApplianceType[]>([]);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!isWorkshop || catalogue.length) return;
    pro.applianceSetup().then((s) => setCatalogue(s.catalogue), () => undefined);
  }, [isWorkshop, catalogue.length, pro]);

  const toggle = <T,>(list: T[], set: (next: T[]) => void, item: T) => {
    setSaved(false);
    set(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  async function locate() {
    setLocating(true);
    setError(null);
    try {
      const result = await readDeviceLocation();
      if (!result.ok) {
        setError(say('proShop.locateDenied'));
        return;
      }
      setWhere({ lat: result.where.lat, lng: result.where.lng });
      // Fill the pincode from the map position when we can.
      const place = await describePlace(result.where).catch(() => null);
      if (place?.pincode && !pincode) setPincode(place.pincode);
      if (place?.area && !address) setAddress(place.area);
    } finally {
      setLocating(false);
    }
  }

  const radiusM = Math.round(Number(km) * 1000);
  const timesOk = TIME.test(opens) && TIME.test(closes) && closes > opens;
  // The coverage radius and delivery matter to a material shop only.
  const radiusOk = !sellsParts || (radiusM >= 500 && radiusM <= 50_000);
  const baseOk =
    !!name.trim() &&
    /^[6-9][0-9]{9}$/.test(phone) &&
    address.trim().length >= 5 &&
    /^[1-9][0-9]{5}$/.test(pincode) &&
    !!where &&
    (!isWorkshop || appliances.length > 0);
  const ok = locked ? /^[6-9][0-9]{9}$/.test(phone) && timesOk && radiusOk : baseOk && timesOk && radiusOk;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const day = { opens, closes };
      const common: ShopDetailsInput = {
        phone: phone.trim(),
        email: email.trim(),
        ...(sellsParts ? { serviceRadiusM: radiusM, delivers } : {}),
        schedule: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ...day })),
      };
      if (shop && locked) {
        await pro.updateShop(shop.id, common);
        setSaved(true);
        await onSaved(shop.id);
        return;
      }
      const full: ShopDetailsInput = {
        ...common,
        name: name.trim(),
        ownerName: ownerName.trim(),
        address: address.trim(),
        pincode: pincode.trim(),
        lat: where!.lat,
        lng: where!.lng,
        abilities,
        categories,
        appliances: isWorkshop ? appliances : [],
        gstNo: gst.trim(),
        payoutHolder: holder.trim(),
        payoutUpi: upi.trim(),
        payoutIfsc: ifsc.trim(),
        payoutAccountLast4: last4.trim(),
      };
      let id = shop?.id;
      if (shop) await pro.updateShop(shop.id, full);
      else
        id = await pro.registerShop(
          full as ShopDetailsInput & Required<Pick<ShopDetailsInput, 'name' | 'phone' | 'address' | 'pincode' | 'lat' | 'lng' | 'abilities'>>,
        );
      setSaved(true);
      await onSaved(id!);
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.lg }}>
      {!shop ? (
        <AppText variant="heading" accessibilityRole="header">
          {say(isWorkshop ? 'proShop.hub.newWorkshop' : 'proShop.hub.newParts')}
        </AppText>
      ) : null}
      {locked ? <AppText tone="muted">{say('proShop.lockedBody')}</AppText> : null}
      <Card>
        {!locked ? (
          <>
            <TextField label={say('proShop.name')} value={name} onChangeText={setName} maxLength={80} />
            <TextField label={say('proShop.owner')} value={ownerName} onChangeText={setOwnerName} maxLength={80} />
          </>
        ) : null}
        <TextField label={say('proShop.phone')} value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" />
        <TextField label={say('proShop.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        {!locked ? (
          <>
            <TextField label={say('proShop.address')} value={address} onChangeText={setAddress} multiline maxLength={300} />
            <TextField label={say('proShop.pincode')} value={pincode} onChangeText={(v) => setPincode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
            <Button
              variant="secondary"
              label={where ? say('proShop.located') : say('proShop.locate')}
              icon={<MapPin color={colors.primary} size={18} />}
              loading={locating}
              onPress={() => void locate()}
            />
            <TextField label={say('proShop.gst')} value={gst} onChangeText={(v) => setGst(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
          </>
        ) : null}
      </Card>

      {!locked && (sellsParts || isWorkshop) ? (
        <Card>
          <AppText variant="heading">{say(isWorkshop && !sellsParts ? 'proShop.hub.appliancesTitle' : 'proShop.sells')}</AppText>
          {sellsParts ? (
            <>
              <AppText variant="label" tone="muted">
                {say('proShop.categories')}
              </AppText>
              <View style={[styles.wrap, { gap: spacing.sm }]}>
                {CATEGORIES.map((c) => (
                  <Chip key={c} label={say(`proShop.cat.${c}`)} on={categories.includes(c)} onPress={() => toggle(categories, setCategories, c)} />
                ))}
              </View>
            </>
          ) : null}
          {isWorkshop && catalogue.length ? (
            <View style={[styles.wrap, { gap: spacing.sm }]}>
              {catalogue.map((a) => (
                <Chip key={a.code} label={getLocalizedText(a.name, language)} on={appliances.includes(a.code)} onPress={() => toggle(appliances, setAppliances, a.code)} />
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      <Card>
        {sellsParts ? (
          <>
            <TextField label={say('proShop.radius')} value={km} onChangeText={setKm} keyboardType="decimal-pad" />
            <View style={[styles.rowBetween, { gap: spacing.md }]}>
              <AppText style={{ flex: 1 }}>{say('proShop.delivers')}</AppText>
              <Toggle value={delivers} onChange={(v) => { setSaved(false); setDelivers(v); }} accessibilityLabel={say('proShop.delivers')} />
            </View>
          </>
        ) : null}
        <View style={[styles.row, { gap: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <TextField label={say('proShop.opens')} value={opens} onChangeText={setOpens} maxLength={5} />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label={say('proShop.closes')} value={closes} onChangeText={setCloses} maxLength={5} />
          </View>
        </View>
        {!timesOk ? (
          <AppText variant="caption" tone="danger">
            {say('proShop.opens')} / {say('proShop.closes')}
          </AppText>
        ) : null}
      </Card>

      {!locked ? (
        <Card>
          <AppText variant="heading">{say('proShop.payout')}</AppText>
          <AppText variant="caption" tone="muted">
            {say('proShop.payoutBody')}
          </AppText>
          <TextField label={say('proShop.payoutHolder')} value={holder} onChangeText={setHolder} maxLength={80} />
          <TextField label={say('proShop.payoutUpi')} value={upi} onChangeText={setUpi} autoCapitalize="none" maxLength={80} />
          <TextField label={say('proShop.payoutIfsc')} value={ifsc} onChangeText={(v) => setIfsc(v.toUpperCase())} autoCapitalize="characters" maxLength={11} />
          <TextField label={say('proShop.payoutLast4')} value={last4} onChangeText={(v) => setLast4(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" />
        </Card>
      ) : null}

      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <Button label={saved ? say('proShop.saved') : shop ? say('proShop.save') : say('proShop.create')} disabled={!ok} loading={busy} onPress={() => void save()} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// One shop: its status, details, documents and the experts who want to work with it
// ---------------------------------------------------------------------------
function ShopPage({ shop, reload, canRepair, onAppliances }: { shop: MyShop; reload: () => Promise<void>; canRepair: boolean; onAppliances: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { colors, spacing, radius } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [section, setSection] = useState<'stock' | 'orders' | 'hours' | 'money' | 'repairs' | null>(null);
  const { counts } = useNotifications();
  const newOrders = counts.shopOrders[shop.id] ?? 0;
  const openRepairs = counts.shopRepairs[shop.id] ?? 0;
  const sent = !!shop.submittedAt;
  const owner = shop.role === 'owner';
  const kind = shopKind(shop);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(null);
    }
  }

  async function addDoc(kind: ShopDocumentKind, source: 'camera' | 'library') {
    const result = await pick(source);
    if (result === 'denied' || !result) return;
    await run(`doc-${kind}`, () => pro.addShopDocument(shop.id, kind, result));
  }

  const statusKey = sent && shop.status === 'applied' ? 'verifying' : shop.status;
  const bodyKey = shop.status === 'active' ? 'liveBody' : shop.status === 'paused' || shop.status === 'rejected' ? 'pausedBody' : sent ? 'reviewBody' : null;

  return (
    <View style={{ gap: spacing.lg }}>
      <Card>
        <View style={[styles.rowBetween, { gap: spacing.md }]}>
          <AppText variant="heading" style={{ flex: 1 }}>
            {shop.name}
          </AppText>
          <StatusPill tone={SHOP_STATUS_TONE[shop.status]} label={say(`proShop.status.${statusKey}`)} />
        </View>
        <AppText variant="caption" tone="muted">
          {say(`proShop.hub.type${kind === 'both' ? 'Both' : kind === 'parts' ? 'Parts' : 'Workshop'}`)}
        </AppText>
        <AppText tone="muted">{shop.address}</AppText>
        {bodyKey ? <AppText variant="caption">{say(`proShop.${bodyKey}`)}</AppText> : null}
        {shop.note ? (
          <AppText variant="caption" tone="danger">
            {shop.note}
          </AppText>
        ) : null}
      </Card>

      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}

      {shop.status === 'active' ? (
        section ? (
          <Button variant="secondary" label={say('proShop.back')} onPress={() => setSection(null)} />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {kind !== 'workshop' ? (
              <Button
                label={newOrders > 0 ? `${say('proMaterials.shop.entry')} · ${say('proShop.pending', { count: newOrders })}` : say('proMaterials.shop.entry')}
                onPress={() => setSection('orders')}
              />
            ) : null}
            {kind !== 'parts' ? (
              <Button
                variant="secondary"
                label={openRepairs > 0 ? `${say('proShop.repairs.title')} · ${say('proShop.pending', { count: openRepairs })}` : say('proShop.repairs.title')}
                onPress={() => setSection('repairs')}
              />
            ) : null}
            {kind !== 'workshop' ? <Button variant="secondary" label={say('proShop.stockEntry')} onPress={() => setSection('stock')} /> : null}
            <Button variant="secondary" label={say('proMaterials.shop.hoursEntry')} onPress={() => setSection('hours')} />
            {owner && kind !== 'workshop' ? <Button variant="secondary" label={say('proMaterials.shop.ledgerEntry')} onPress={() => setSection('money')} /> : null}
          </View>
        )
      ) : null}
      {!section && shop.status === 'active' && kind !== 'parts' ? (
        <Card>
          <AppText variant="bodyStrong">{say('proShop.hub.repairs')}</AppText>
          <AppText variant="caption" tone="muted">
            {say(canRepair ? 'proShop.hub.repairsBody' : 'proShop.hub.repairsNeedExpert')}
          </AppText>
          {canRepair ? <Button variant="secondary" label={say('proShop.hub.repairsOpen')} onPress={onAppliances} /> : null}
        </Card>
      ) : null}
      {section === 'stock' ? <ShopStock shop={shop} /> : null}
      {section === 'orders' ? <ShopOrders shop={shop} /> : null}
      {section === 'repairs' ? <ShopRepairs shop={shop} /> : null}
      {section === 'hours' ? <ShopHours shop={shop} /> : null}
      {section === 'money' ? <ShopMoney shop={shop} /> : null}

      {!section && owner && shop.status !== 'rejected' && shop.status !== 'paused' ? (
        editing ? (
          <ShopForm
            shop={shop}
            onSaved={async () => {
              await reload();
              setEditing(false);
            }}
          />
        ) : (
          <Button variant="secondary" label={say('proShop.edit')} onPress={() => setEditing(true)} />
        )
      ) : null}

      {!section && owner && shop.status !== 'active' && shop.status !== 'rejected' ? (
        <Card>
          <AppText variant="heading">{say('proShop.documents')}</AppText>
          <AppText variant="caption" tone="muted">
            {say('proShop.documentsBody')}
          </AppText>
          {DOC_KINDS.map((kind) => {
            const docs = shop.documents.filter((d) => d.kind === kind);
            const last = docs[docs.length - 1];
            const needed = shop.missingDocuments.includes(kind);
            return (
              <View key={kind} style={{ gap: spacing.xs, paddingVertical: spacing.xs }}>
                <View style={[styles.rowBetween, { gap: spacing.md }]}>
                  <AppText variant="bodyStrong" style={{ flex: 1 }}>
                    {say(`proShop.doc.${kind}`)}
                  </AppText>
                  {last ? <StatusPill tone={last.status === 'accepted' ? 'success' : last.status === 'rejected' ? 'danger' : 'neutral'} label={say(`proShop.docStatus.${last.status}`)} /> : null}
                </View>
                {last?.status === 'rejected' && last.note ? (
                  <AppText variant="caption" tone="danger">
                    {last.note}
                  </AppText>
                ) : null}
                {!last || last.status === 'rejected' ? (
                  <View style={[styles.row, { gap: spacing.sm }]}>
                    <View style={{ flex: 1 }}>
                      <Button variant={needed ? 'primary' : 'secondary'} label={say('proShop.docAdd')} loading={busy === `doc-${kind}`} onPress={() => void addDoc(kind, 'library')} />
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
          {shop.missingDocuments.length ? (
            <AppText variant="caption" tone="muted">
              {say('proShop.docNeeded', { names: shop.missingDocuments.map((k) => say(`proShop.doc.${k}`)).join(', ') })}
            </AppText>
          ) : null}
          {!sent ? (
            <Button label={say('proShop.submit')} loading={busy === 'submit'} onPress={() => void run('submit', () => pro.submitShop(shop.id))} />
          ) : (
            <View style={[styles.note, { backgroundColor: colors.successSoft, borderRadius: radius.md, padding: spacing.md }]}>
              <AppText variant="caption" tone="success">
                {say('proShop.sentForReview')}
              </AppText>
            </View>
          )}
        </Card>
      ) : null}

    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  tile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, minHeight: 40 },
  note: {},
});
