import * as Crypto from 'expo-crypto';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Radius } from '../constants/Colors';
import { useThemeColors } from '../hooks/useThemeColors';
import { useI18n, type Key } from '../i18n';
import { useAuthStore } from '../store/authStore';
import { buildAccount, loginErrorKey } from '../utils/loginValidation';
import { Button, ErrorBanner, Field, Icon, IconButton, Txt } from './ui';

const YOLK = '#ffc629';
const INK = '#151a17';

export function LoginForm({ onCancel, onDone }: { onCancel?: () => void; onDone?: () => void }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const signIn = useAuthStore((s) => s.signIn);
  const [email, setEmail] = useState('');
  const [host, setHost] = useState('');
  const [hostEdited, setHostEdited] = useState(false);
  const [password, setPassword] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [imapPort, setImapPort] = useState('993');
  const [smtpPort, setSmtpPort] = useState('465');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);

  const changeEmail = (value: string) => {
    setEmail(value);
    const domain = value.split('@')[1]?.trim();
    if (!hostEdited) setHost(domain ? `mail.${domain}` : '');
  };

  const submit = async () => {
    const account = buildAccount(Crypto.randomUUID(), email, host, imapPort, smtpPort);
    if (typeof account === 'string') {
      setError(account);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(account, password);
      onDone?.();
    } catch (e) {
      setError(loginErrorKey(e));
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        <View style={[styles.brand, { paddingTop: insets.top + 28 }]}>
          {/* The cow's patches, as on the desktop sign-in panel. */}
          <View style={[styles.patch, { width: 190, height: 150, top: -50, left: -60, transform: [{ rotate: '-18deg' }] }]} />
          <View style={[styles.patch, { width: 130, height: 170, top: 40, right: -60, transform: [{ rotate: '24deg' }] }]} />
          <View style={[styles.patch, { width: 130, height: 60, bottom: -44, left: 40, transform: [{ rotate: '12deg' }] }]} />
          <Image source={require('../assets/logo.png')} style={styles.logo} accessibilityIgnoresInvertColors />
          <Txt weight="bold" size={24} color={INK}>
            Mailcow Mobile
          </Txt>
        </View>
        <View style={styles.form}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt weight="bold" size={23} accessibilityRole="header" style={{ flex: 1 }}>
              {t('loginTitle')}
            </Txt>
            {onCancel ? <IconButton icon="x" label={t('cancel')} onPress={onCancel} disabled={busy} /> : null}
          </View>
          <Txt color={colors.text2}>{t('loginIntro')}</Txt>
          <Field
            label={t('loginEmail')}
            value={email}
            onChangeText={changeEmail}
            placeholder="name@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="username"
          />
          <Field
            label={t('loginHost')}
            value={host}
            onChangeText={(value) => {
              setHost(value);
              setHostEdited(true);
            }}
            placeholder="mail.example.com"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Field
            label={t('loginPassword')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={() => void submit()}
          />
          <Txt size={13} color={colors.text2}>
            {t('loginPasswordHelp')}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: advanced }}
            onPress={() => setAdvanced(!advanced)}
            style={styles.advanced}
          >
            <Icon name={advanced ? 'chevron-up' : 'chevron-down'} size={18} color={colors.link} />
            <Txt weight="semibold" color={colors.link}>
              {t('loginAdvanced')}
            </Txt>
          </Pressable>
          {advanced ? (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Field label={t('loginImapPort')} value={imapPort} onChangeText={setImapPort} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={t('loginSmtpPort')} value={smtpPort} onChangeText={setSmtpPort} keyboardType="number-pad" />
              </View>
            </View>
          ) : null}
          {error ? (
            <View style={{ margin: -12 }}>
              <ErrorBanner message={t(error)} />
            </View>
          ) : null}
          <Button title={t('loginSubmit')} busy={busy} disabled={!email.trim() || !host.trim() || !password} onPress={() => void submit()} />
          <Txt size={12} color={colors.text2} style={{ textAlign: 'center' }}>
            {t('loginVault')}
            {'\n'}
            {t('disclaimer')}
          </Txt>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  brand: { backgroundColor: YOLK, alignItems: 'center', gap: 8, paddingBottom: 28, overflow: 'hidden' },
  patch: { position: 'absolute', backgroundColor: INK, borderRadius: 70 },
  logo: { width: 92, height: 92, borderRadius: Radius.dialog + 6 },
  form: { padding: 20, gap: 14, width: '100%', maxWidth: 520, alignSelf: 'center' },
  advanced: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, alignSelf: 'flex-start' },
});
