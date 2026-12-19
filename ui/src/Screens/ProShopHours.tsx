import { useProClient, usePolling, type MyShop, type ShopAvailability, type ShopDay } from '@fixzeo/api-client';
import { getBookingErrorMessageKey } from '@fixzeo/app-shell';
import { useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, TextField, Toggle, useTheme } from '@fixzeo/ui';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

type Say = (key: string, options?: Record<string, unknown>) => string;
type SpecialDraft = { date: string; closed: boolean; opens: string; closes: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAYS = [0, 1, 2, 3, 4, 5, 6];

/** "5:30 pm" for today, "Mon 9:00 am" for another day, in the given time zone (the shop's own, or the viewer's). */
export function formatWhen(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  const zone = timeZone ? { timeZone } : {};
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', ...zone });
  const sameDay = d.toLocaleDateString('en-CA', zone) === new Date().toLocaleDateString('en-CA', zone);
  return sameDay ? time : `${d.toLocaleDateString(undefined, { weekday: 'short', ...zone })} ${time}`;
}

/** An ISO time this many hours from now. */
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const validTimes = (opens: string, closes: string) => TIME.test(opens) && TIME.test(closes) && closes > opens;

/** Opening hours for one shop: open or closed now, a temporary closure, weekly hours and special dates. */
export function ShopHours({ shop }: { shop: MyShop }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [av, setAv] = useState<ShopAvailability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setAv(await pro.shopAvailability(shop.id));
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    }
  }, [pro, shop.id, say]);
  usePolling(load, 60_000, true);

  async function change(key: string, body: Parameters<typeof pro.setShopAvailability>[1]) {
    setBusy(key);
    setError(null);
    setSaved(null);
    try {
      await pro.setShopAvailability(shop.id, body);
      await load();
      setSaved(key);
    } catch (e) {
      setError(say(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(null);
    }
  }

  const closeFor = (hours: number) => change(`for-${hours}`, { manualClosed: false, closedUntil: inHours(hours) });

  if (!av) {
    return error ? (
      <AppText variant="caption" tone="danger">
        {error}
      </AppText>
    ) : (
      <ActivityIndicator />
    );
  }
  const st = av.status;
  const closedNow = !st.open;

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="heading" accessibilityRole="header">
          {say('proMaterials.shop.hours.title')}
        </AppText>
        <AppText tone="muted">{say('proMaterials.shop.hours.body')}</AppText>
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}

      <Card>
        <View style={[styles.rowBetween, { gap: spacing.md }]}>
          <StatusPill
            tone={st.open ? 'success' : 'neutral'}
            label={say(st.open ? 'proMaterials.shop.hours.open' : 'proMaterials.shop.hours.closed')}
          />
          <AppText variant="caption" tone="muted">
            {say('proMaterials.shop.hours.tz', { tz: av.timezone })}
          </AppText>
        </View>
        {st.open && st.closesAt ? <AppText>{say('proMaterials.closesAt', { time: formatWhen(st.closesAt, av.timezone) })}</AppText> : null}
        {st.open && !st.scheduled ? <AppText variant="caption" tone="muted">{say('proMaterials.shop.hours.unset')}</AppText> : null}
        {closedNow && st.reason === 'manual' ? <AppText>{say('proMaterials.shop.hours.manualNote')}</AppText> : null}
        {closedNow && st.reason === 'temporary' && av.closedUntil ? (
          <AppText>{say('proMaterials.shop.hours.until', { when: formatWhen(av.closedUntil, av.timezone) })}</AppText>
        ) : null}
        {closedNow && st.reason === 'holiday' ? <AppText>{say('proMaterials.closedHoliday')}</AppText> : null}
        {closedNow && st.nextOpen && st.reason !== 'manual' ? (
          <AppText variant="caption" tone="muted">
            {say('proMaterials.opensAt', { when: formatWhen(st.nextOpen, av.timezone) })}
          </AppText>
        ) : null}
        {st.reason === 'manual' || st.reason === 'temporary' ? (
          <Button
            label={say('proMaterials.shop.hours.reopen')}
            loading={busy === 'reopen'}
            onPress={() => void change('reopen', { manualClosed: false, closedUntil: null, closedReason: null })}
          />
        ) : (
          <Button variant="secondary" label={say('proMaterials.shop.hours.closeNow')} loading={busy === 'close'} onPress={() => void change('close', { manualClosed: true })} />
        )}
      </Card>

      {!closedNow ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="bodyStrong">{say('proMaterials.shop.hours.tempTitle')}</AppText>
          <View style={[styles.row, { gap: spacing.sm }]}>
            {[
              { hours: 4, label: 'h4' },
              { hours: 24, label: 'd1' },
              { hours: 72, label: 'd3' },
              { hours: 168, label: 'd7' },
            ].map((o) => (
              <View key={o.label} style={{ flex: 1 }}>
                <Button variant="secondary" label={say(`proMaterials.shop.hours.${o.label}`)} loading={busy === `for-${o.hours}`} onPress={() => void closeFor(o.hours)} />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <WeeklyEditor key={`w-${JSON.stringify(av.schedule)}`} schedule={av.schedule} busy={busy === 'week'} saved={saved === 'week'} onSave={(schedule) => change('week', { schedule })} />
      <SpecialEditor key={`s-${JSON.stringify(av.special)}`} special={av.special} busy={busy === 'special'} saved={saved === 'special'} onSave={(special) => change('special', { special })} />
    </View>
  );
}

function WeeklyEditor({ schedule, busy, saved, onSave }: { schedule: ShopDay[]; busy: boolean; saved: boolean; onSave: (s: ShopDay[]) => Promise<void> }) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const names = say('dates.weekdays').split(',');
  const [days, setDays] = useState(() =>
    DAYS.map((weekday) => {
      const d = schedule.find((x) => x.weekday === weekday);
      return { weekday, on: !!d, opens: d?.opens ?? '09:00', closes: d?.closes ?? '20:00' };
    }),
  );
  const ok = days.every((d) => !d.on || validTimes(d.opens, d.closes));
  const edit = (weekday: number, patch: Partial<(typeof days)[number]>) => {
    setDays(days.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)));
  };

  return (
    <Card>
      <AppText variant="bodyStrong">{say('proMaterials.shop.hours.weeklyTitle')}</AppText>
      {days.map((d) => (
        <View key={d.weekday} style={{ gap: spacing.xs }}>
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText style={{ flex: 1 }}>{names[d.weekday]}</AppText>
            <AppText variant="caption" tone="muted">
              {say(d.on ? 'proMaterials.shop.hours.dayOpen' : 'proMaterials.shop.hours.dayClosed')}
            </AppText>
            <Toggle value={d.on} onChange={(v) => edit(d.weekday, { on: v })} accessibilityLabel={names[d.weekday]} />
          </View>
          {d.on ? (
            <View style={[styles.row, { gap: spacing.md }]}>
              <View style={{ flex: 1 }}>
                <TextField label={say('proMaterials.shop.hours.opens')} value={d.opens} onChangeText={(v) => edit(d.weekday, { opens: v })} maxLength={5} />
              </View>
              <View style={{ flex: 1 }}>
                <TextField label={say('proMaterials.shop.hours.closes')} value={d.closes} onChangeText={(v) => edit(d.weekday, { closes: v })} maxLength={5} />
              </View>
            </View>
          ) : null}
        </View>
      ))}
      {!ok ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.shop.hours.invalid')}
        </AppText>
      ) : null}
      <Button
        label={say('proMaterials.shop.hours.save')}
        disabled={!ok}
        loading={busy}
        onPress={() => void onSave(days.filter((d) => d.on).map((d) => ({ weekday: d.weekday, opens: d.opens, closes: d.closes })))}
      />
      {saved ? (
        <AppText variant="caption" tone="success" accessibilityLiveRegion="polite">
          {say('proMaterials.shop.hours.saved')}
        </AppText>
      ) : null}
    </Card>
  );
}

function SpecialEditor({
  special,
  busy,
  saved,
  onSave,
}: {
  special: ShopAvailability['special'];
  busy: boolean;
  saved: boolean;
  onSave: (s: { date: string; closed: boolean; opens?: string; closes?: string }[]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const { spacing } = useTheme();
  const [rows, setRows] = useState<SpecialDraft[]>(() =>
    special.map((s) => ({ date: s.date, closed: s.closed, opens: s.opens ?? '10:00', closes: s.closes ?? '16:00' })),
  );
  const today = new Date().toLocaleDateString('en-CA');
  const ok = rows.every((r) => DATE.test(r.date) && r.date >= today && (r.closed || validTimes(r.opens, r.closes)));
  const edit = (i: number, patch: Partial<SpecialDraft>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  return (
    <Card>
      <AppText variant="bodyStrong">{say('proMaterials.shop.hours.specialTitle')}</AppText>
      <AppText variant="caption" tone="muted">
        {say('proMaterials.shop.hours.specialBody')}
      </AppText>
      {rows.length === 0 ? <AppText tone="muted">{say('proMaterials.shop.hours.none')}</AppText> : null}
      {rows.map((r, i) => (
        <View key={i} style={{ gap: spacing.xs }}>
          <TextField label={say('proMaterials.shop.hours.date')} value={r.date} onChangeText={(v) => edit(i, { date: v })} maxLength={10} />
          <View style={[styles.rowBetween, { gap: spacing.md }]}>
            <AppText style={{ flex: 1 }}>{say('proMaterials.shop.hours.dayClosed')}</AppText>
            <Toggle value={r.closed} onChange={(v) => edit(i, { closed: v })} accessibilityLabel={say('proMaterials.shop.hours.dayClosed')} />
          </View>
          {!r.closed ? (
            <View style={[styles.row, { gap: spacing.md }]}>
              <View style={{ flex: 1 }}>
                <TextField label={say('proMaterials.shop.hours.opens')} value={r.opens} onChangeText={(v) => edit(i, { opens: v })} maxLength={5} />
              </View>
              <View style={{ flex: 1 }}>
                <TextField label={say('proMaterials.shop.hours.closes')} value={r.closes} onChangeText={(v) => edit(i, { closes: v })} maxLength={5} />
              </View>
            </View>
          ) : null}
          <Button variant="ghost" label={say('proMaterials.shop.hours.remove')} onPress={() => setRows(rows.filter((_, n) => n !== i))} />
        </View>
      ))}
      {rows.length < 60 ? (
        <Button variant="secondary" label={say('proMaterials.shop.hours.add')} onPress={() => setRows([...rows, { date: today, closed: true, opens: '10:00', closes: '16:00' }])} />
      ) : null}
      {!ok ? (
        <AppText variant="caption" tone="danger">
          {say('proMaterials.shop.hours.invalid')}
        </AppText>
      ) : null}
      <Button
        label={say('proMaterials.shop.hours.save')}
        disabled={!ok}
        loading={busy}
        onPress={() =>
          void onSave(rows.map((r) => (r.closed ? { date: r.date, closed: true } : { date: r.date, closed: false, opens: r.opens, closes: r.closes })))
        }
      />
      {saved ? (
        <AppText variant="caption" tone="success" accessibilityLiveRegion="polite">
          {say('proMaterials.shop.hours.saved')}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
