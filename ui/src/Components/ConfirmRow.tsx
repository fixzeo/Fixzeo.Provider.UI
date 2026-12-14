import { useTranslation } from '@fixzeo/i18n';
import { AppText, Button, useTheme } from '@fixzeo/ui';
import { StyleSheet, View } from 'react-native';

/**
 * "Are you sure?" with No / Yes side by side, for steps that can't be undone.
 * `danger` makes Yes red: for leaving, removing or handing a job back (not for finishing work).
 */
export function ConfirmRow({
  text,
  yes,
  busy,
  onYes,
  onNo,
  danger = false,
}: {
  text: string;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
  danger?: boolean;
}) {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong" align="center" accessibilityLiveRegion="polite">
        {text}
      </AppText>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={t('common.no')} disabled={busy} onPress={onNo} />
        </View>
        <View style={{ flex: 1 }}>
          <Button variant={danger ? 'danger' : 'primary'} label={yes} loading={busy} onPress={onYes} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});
