import { LANGUAGE_LABELS, LANGUAGES, useLanguage, useTranslation } from '@fixzeo/i18n';
import { AppText, useTheme } from '@fixzeo/ui';
import { Check, Languages } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

/** Header button for the pro app (it has no Account tab): opens a short list of app languages. */
export function LanguageButton({ onDark = false }: { onDark?: boolean }) {
  const { t } = useTranslation();
  const { colors, radius, spacing } = useTheme();
  const { language, setLanguage } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('account.language')}: ${LANGUAGE_LABELS[language]}`}
        onPress={() => setOpen(true)}
        hitSlop={10}
        style={[styles.button, { padding: 6, gap: 4 }]}
      >
        <Languages color={onDark ? colors.onPrimary : colors.textMuted} size={20} />
        <AppText variant="caption" style={{ color: onDark ? colors.onPrimary : colors.textMuted }}>
          {LANGUAGE_LABELS[language]}
        </AppText>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => setOpen(false)} style={[styles.backdrop, { padding: spacing.xl, backgroundColor: colors.overlay }]}>
          <View
            accessibilityRole="radiogroup"
            onStartShouldSetResponder={() => true}
            style={[styles.sheet, { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm }]}
          >
            <AppText variant="bodyStrong">{t('account.language')}</AppText>
            {LANGUAGES.map((lang) => {
              const selected = lang === language;
              return (
                <Pressable
                  key={lang}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setLanguage(lang);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.option,
                    {
                      borderRadius: radius.md,
                      paddingHorizontal: spacing.lg,
                      borderWidth: 1.5,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary : pressed ? colors.primarySoft : colors.surface,
                    },
                  ]}
                >
                  <AppText variant="bodyStrong" tone={selected ? 'onPrimary' : 'default'}>
                    {LANGUAGE_LABELS[lang]}
                  </AppText>
                  {selected ? <Check color={colors.onPrimary} size={18} /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center' },
  backdrop: { flex: 1, justifyContent: 'center' },
  sheet: { width: '100%', maxWidth: 420, alignSelf: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 },
});
