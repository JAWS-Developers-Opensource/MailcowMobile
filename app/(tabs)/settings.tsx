import Constants from 'expo-constants';
import { router } from 'expo-router';
import React, { useState, type ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Avatar, Button, Choices, Field, Icon, MenuItem, Screen, Segment, Txt } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { cancelReminders, requestReminderPermission } from '../../services/reminders';
import { useAuthStore } from '../../store/authStore';
import { usePrefsStore, type LanguagePreference, type ThemePreference } from '../../store/prefsStore';

export default function SettingsScreen() {
  const colors = useThemeColors();
  const { t } = useI18n();
  const { account, accounts, switchAccount, signOut } = useAuthStore();
  const { theme, language, signature, calendarReminders, leadMinutes, update } = usePrefsStore();
  const [draft, setDraft] = useState(signature);
  const { busy, run } = useAction();

  const toggleReminders = (enabled: boolean) =>
    run(async () => {
      if (enabled && !(await requestReminderPermission())) throw new Error(t('permissionDenied'));
      if (!enabled) await cancelReminders();
      // The root layout plans the reminders whenever this preference is on.
      update({ calendarReminders: enabled });
    });

  return (
    <Screen title={t('settings')}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Section title={t('accounts')}>
          {accounts.map((entry) => {
            const active = entry.account.id === account?.id;
            return (
              <View key={entry.account.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar name={entry.account.emailAddress} />
                <View style={{ flex: 1 }}>
                  <MenuItem
                    label={entry.account.emailAddress}
                    selected={active}
                    onPress={() => !active && void run(() => switchAccount(entry.account.id))}
                  />
                </View>
                {active ? <Icon name="check" color={colors.ok} /> : null}
              </View>
            );
          })}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Button title={t('addAccount')} kind="secondary" icon="plus" onPress={() => router.push('/add-account')} />
            <Button
              title={t('signOut')}
              kind="danger"
              icon="log-out"
              disabled={busy}
              onPress={() =>
                Alert.alert(t('signOut'), `${account?.emailAddress}\n\n${t('signOutText')}`, [
                  { text: t('cancel'), style: 'cancel' },
                  { text: t('signOut'), style: 'destructive', onPress: () => void run(signOut) },
                ])
              }
            />
          </View>
        </Section>

        <Section title={t('appearance')}>
          <Segment<ThemePreference>
            options={(['system', 'light', 'dark'] as const).map((value) => ({ value, label: t(value) }))}
            value={theme}
            onChange={(value) => update({ theme: value })}
          />
          <Choices<LanguagePreference>
            label={t('language')}
            options={[
              { value: 'system', label: t('system') },
              { value: 'en', label: 'English' },
              { value: 'it', label: 'Italiano' },
              { value: 'de', label: 'Deutsch' },
            ]}
            value={language}
            onChange={(value) => update({ language: value })}
          />
        </Section>

        <Section title={t('mail')}>
          <Field
            label={t('signature')}
            value={draft}
            onChangeText={(value) => {
              setDraft(value);
              update({ signature: value });
            }}
            multiline
          />
          <Txt size={13} color={colors.text2}>
            {t('signatureHelp')}
          </Txt>
        </Section>

        <Section title={t('notifications')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="medium">{t('calendarReminders')}</Txt>
              <Txt size={13} color={colors.text2}>
                {t('calendarRemindersHelp')}
              </Txt>
            </View>
            <Switch
              accessibilityLabel={t('calendarReminders')}
              value={calendarReminders}
              disabled={busy}
              onValueChange={(value) => void toggleReminders(value)}
              trackColor={{ false: colors.line, true: colors.accent }}
              thumbColor="#ffffff"
            />
          </View>
          {calendarReminders ? (
            <Choices
              label={t('leadTime')}
              options={[5, 15, 30, 60].map((value) => ({ value, label: value === 60 ? t('hour') : `${value} ${t('minutes')}` }))}
              value={leadMinutes}
              onChange={(value) => update({ leadMinutes: value })}
            />
          ) : null}
        </Section>

        <Section title={t('about')}>
          <Txt color={colors.text2}>
            Mailcow Mobile · {t('version')} {Constants.expoConfig?.version ?? '—'}
          </Txt>
          <Txt size={13} color={colors.text2}>
            {t('disclaimer')}
          </Txt>
        </Section>
      </ScrollView>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const colors = useThemeColors();
  return (
    <View style={[styles.section, { borderBottomColor: colors.line }]}>
      <Txt weight="semibold" size={17} accessibilityRole="header">
        {title}
      </Txt>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 32, width: '100%', maxWidth: 640, alignSelf: 'center' },
  section: { gap: 12, paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
});
