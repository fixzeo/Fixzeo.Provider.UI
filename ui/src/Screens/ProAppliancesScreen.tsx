import { useProClient, usePolling, type ApplianceSetup, type ShopLink } from '@fixzeo/api-client';
import { getBookingErrorMessageKey, getLocalizedText } from '@fixzeo/app-shell';
import { useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, Button, Card, StatusPill, useTheme, type PillTone } from '@fixzeo/ui';
import { ArrowLeft, Check } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

const LINK_TONE: Record<ShopLink['status'], PillTone> = { pending: 'warning', approved: 'success', paused: 'danger' };

/** A pick-it-or-not label (appliances are many; the expert can choose several). */
function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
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

/**
 * "My appliances": which appliances the expert repairs, and which partner shops he works with.
 * Appliance jobs reach him only for appliances he repairs where an approved shop link covers them.
 */
export function ProAppliancesScreen({ onBack }: { onBack: () => void }) {
  const pro = useProClient();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { colors, spacing, radius } = useTheme();
  const [setup, setSetup] = useState<ApplianceSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The expert's unsaved choice; null until he touches a chip.
  const [draftTypes, setDraftTypes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // The shop whose "Ask to link" form is open, and the appliances ticked in it.
  const [linking, setLinking] = useState<{ shopId: string; types: string[] } | null>(null);

  const load = useCallback(async () => {
    try {
      setSetup(await pro.applianceSetup());
      setError(null);
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    }
  }, [pro, t]);
  usePolling(load, 10_000, true);

  const name = (code: string) => {
    const found = setup?.catalogue.find((c) => c.code === code);
    return found ? getLocalizedText(found.name, language) : code;
  };
  const names = (codes: string[]) => codes.map(name).join(', ');

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(t(getBookingErrorMessageKey(e)));
    } finally {
      setBusy(null);
    }
  }

  const types = draftTypes ?? setup?.types ?? [];
  const changed = !!setup && draftTypes !== null && (draftTypes.length !== setup.types.length || draftTypes.some((x) => !setup.types.includes(x)));
  const toggle = (code: string) => {
    setSaved(false);
    setDraftTypes((cur) => {
      const base = cur ?? setup?.types ?? [];
      return base.includes(code) ? base.filter((c) => c !== code) : [...base, code];
    });
  };
  const covered = (setup?.types ?? []).filter((c) => setup!.links.some((l) => l.status === 'approved' && l.appliances.includes(c)));
  const linkedShopIds = new Set((setup?.links ?? []).map((l) => l.shopId));

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] }}>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('pro.crew.back')} onPress={onBack} hitSlop={12} style={{ padding: 4 }}>
          <ArrowLeft color={colors.text} size={24} />
        </Pressable>
        <AppText variant="title" accessibilityRole="header">
          {t('proAppliances.title')}
        </AppText>
      </View>
      <AppText tone="muted">{t('proAppliances.intro')}</AppText>

      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}

      {!setup ? (
        error ? (
          <Button variant="secondary" label={t('common.retry')} onPress={() => void load()} />
        ) : (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
        )
      ) : (
        <>
          <Card>
            <AppText variant="heading" accessibilityRole="header">
              {t('proAppliances.repair')}
            </AppText>
            <View style={[styles.wrap, { gap: spacing.sm }]}>
              {setup.catalogue.map((c) => (
                <Chip key={c.code} label={getLocalizedText(c.name, language)} on={types.includes(c.code)} onPress={() => toggle(c.code)} />
              ))}
            </View>
            <Button
              label={saved && !changed ? t('proAppliances.saved') : t('proAppliances.save')}
              disabled={!changed}
              loading={busy === 'save'}
              onPress={() =>
                void run('save', async () => {
                  await pro.setAppliances(types);
                  setDraftTypes(null);
                  setSaved(true);
                })
              }
            />
            {setup.types.length ? (
              <View style={[styles.note, { backgroundColor: covered.length ? colors.successSoft : colors.surfaceRaised, borderRadius: radius.md, padding: spacing.md }]}>
                <AppText variant="caption" tone={covered.length ? 'success' : 'muted'}>
                  {covered.length ? t('proAppliances.ready', { names: names(covered) }) : t('proAppliances.notReady')}
                </AppText>
              </View>
            ) : null}
          </Card>

          {setup.links.length ? (
            <View style={{ gap: spacing.md }}>
              {setup.links.map((l) => (
                <Card key={l.id}>
                  <View style={[styles.rowBetween, { gap: spacing.md }]}>
                    <AppText variant="heading" style={{ flex: 1 }}>
                      {l.shopName}
                    </AppText>
                    <StatusPill tone={LINK_TONE[l.status]} label={t(`proAppliances.${l.status}`)} />
                  </View>
                  <AppText tone="muted">{l.shopAddress}</AppText>
                  <AppText variant="caption">{names(l.appliances)}</AppText>
                  {l.status === 'pending' ? <AppText variant="caption" tone="muted">{t('proAppliances.pending')}</AppText> : null}
                  {l.status === 'paused' && l.note ? (
                    <AppText variant="caption" tone="danger">
                      {t('proAppliances.reason', { note: l.note })}
                    </AppText>
                  ) : null}
                  <Button
                    variant="ghost"
                    label={l.status === 'pending' ? t('proAppliances.cancel') : t('proAppliances.stop')}
                    loading={busy === l.id}
                    onPress={() => void run(l.id, () => pro.cancelShopLink(l.id))}
                  />
                </Card>
              ))}
            </View>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <AppText variant="heading" accessibilityRole="header">
              {t('proAppliances.shops')}
            </AppText>
            <AppText tone="muted">{t('proAppliances.shopsBody')}</AppText>
          </View>
          {setup.shops.filter((s) => !linkedShopIds.has(s.id)).length === 0 ? (
            <AppText tone="muted">{t('proAppliances.noShops')}</AppText>
          ) : (
            setup.shops
              .filter((s) => !linkedShopIds.has(s.id))
              .map((s) => {
                const open = linking?.shopId === s.id;
                const mine = s.appliances.filter((a) => setup.types.includes(a));
                return (
                  <Card key={s.id}>
                    <AppText variant="heading">{s.name}</AppText>
                    <AppText tone="muted">{s.address}</AppText>
                    {s.hours ? <AppText variant="caption" tone="muted">{s.hours}</AppText> : null}
                    <AppText variant="caption">{t('proAppliances.shopAppliances', { names: names(s.appliances) })}</AppText>
                    {!setup.types.length ? (
                      <AppText variant="caption" tone="muted">{t('proAppliances.needTypes')}</AppText>
                    ) : !mine.length ? (
                      <AppText variant="caption" tone="muted">{t('proAppliances.noMatch')}</AppText>
                    ) : open ? (
                      <View style={{ gap: spacing.sm }}>
                        <AppText variant="label" tone="muted">
                          {t('proAppliances.linkFor')}
                        </AppText>
                        <View style={[styles.wrap, { gap: spacing.sm }]}>
                          {mine.map((a) => (
                            <Chip
                              key={a}
                              label={name(a)}
                              on={linking.types.includes(a)}
                              onPress={() =>
                                setLinking({ shopId: s.id, types: linking.types.includes(a) ? linking.types.filter((x) => x !== a) : [...linking.types, a] })
                              }
                            />
                          ))}
                        </View>
                        <Button
                          label={t('proAppliances.send')}
                          disabled={!linking.types.length}
                          loading={busy === s.id}
                          onPress={() =>
                            void run(s.id, async () => {
                              await pro.requestShopLink(s.id, linking.types);
                              setLinking(null);
                            })
                          }
                        />
                      </View>
                    ) : (
                      <Button variant="secondary" label={t('proAppliances.link')} onPress={() => setLinking({ shopId: s.id, types: mine })} />
                    )}
                  </Card>
                );
              })
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, minHeight: 40 },
  note: {},
});
