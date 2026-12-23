import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Button, Icon, IconButton, Screen, Txt } from '../../components/ui';
import { Fonts } from '../../constants/Colors';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { MAX_ATTACHMENT_BYTES, saveDraft, sendEmail } from '../../services/smtp';
import { SmtpError } from '../../services/SmtpClient';
import { currentSession } from '../../store/authStore';
import { mailService, useEmailStore } from '../../store/emailStore';
import { usePrefsStore } from '../../store/prefsStore';
import type { ComposeEmailPayload, EmailAddress, EmailAttachment } from '../../types';
import { humanSize } from '../../utils/mail';
import { formatAddress, isEmailAddress, parseAddresses } from '../../utils/mime';

const list = (addresses?: EmailAddress[]) => (addresses ?? []).map(formatAddress).join(', ');

export default function ComposeScreen() {
  const colors = useThemeColors();
  const navigation = useNavigation();
  const { t, language } = useI18n();
  const [seed] = useState(() => useEmailStore.getState().seed);
  // Sending always uses the account the message was started with.
  const [session] = useState(currentSession);
  const [initial] = useState(() => {
    const signature = usePrefsStore.getState().signature.trim();
    const quoted = seed.bodyText ?? '';
    return {
      to: list(seed.to),
      cc: list(seed.cc),
      bcc: list(seed.bcc),
      subject: seed.subject ?? '',
      body: seed.draft || !signature ? quoted : `\n\n${signature}${quoted}`,
      attachments: seed.attachments ?? ([] as EmailAttachment[]),
    };
  });
  const [draft, setDraft] = useState(initial);
  const [copies, setCopies] = useState(!!(initial.cc || initial.bcc));
  const [done, setDone] = useState(false);
  const { busy, run } = useAction();

  const change = (changes: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...changes }));
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((key) => draft[key] !== initial[key]);

  const payload = (): ComposeEmailPayload => ({
    to: parseAddresses(draft.to),
    cc: parseAddresses(draft.cc),
    bcc: parseAddresses(draft.bcc),
    subject: draft.subject.trim(),
    bodyText: draft.body,
    attachments: draft.attachments,
    inReplyTo: seed.inReplyTo,
    references: seed.references,
  });

  const refreshIfShowing = (role: 'drafts' | 'sent') => {
    const store = useEmailStore.getState();
    if (!session.isCurrent()) return;
    void store.loadFolders();
    if (store.folders.find((f) => f.path === store.selectedFolder)?.role === role) void store.refresh();
  };

  usePreventRemove((dirty || busy) && !done, ({ data }) => {
    if (busy) return;
    const leave = () => navigation.dispatch(data.action);
    Alert.alert(t('leaveDraft'), undefined, [
      { text: t('cancel'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: leave },
      {
        text: t('saveDraft'),
        onPress: () =>
          void run(async () => {
            await saveDraft(session.account, session.password, payload(), seed.draft);
            refreshIfShowing('drafts');
          }).then((saved) => saved && leave()),
      },
    ]);
  });

  // Declared after usePreventRemove, so leaving is already allowed when this runs.
  useEffect(() => {
    if (done) router.back();
  }, [done]);

  const attach = () =>
    run(async () => {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true });
      if (result.canceled) return;
      const total = [...draft.attachments, ...result.assets].reduce((sum, a) => sum + (a.size ?? 0), 0);
      if (total > MAX_ATTACHMENT_BYTES) throw new Error(t('attachmentLimit'));
      const added = await Promise.all(
        result.assets.map(async (asset) => {
          const content = await new File(asset.uri).base64();
          return {
            filename: asset.name,
            contentType: asset.mimeType ?? 'application/octet-stream',
            size: Math.floor((content.replace(/=+$/, '').length * 3) / 4),
            content,
          };
        }),
      );
      const attachments = [...draft.attachments, ...added];
      // Some providers do not report a size beforehand.
      if (attachments.reduce((sum, a) => sum + a.size, 0) > MAX_ATTACHMENT_BYTES) throw new Error(t('attachmentLimit'));
      change({ attachments });
    });

  const send = (message: ComposeEmailPayload) =>
    run(async () => {
      let sentCopy: boolean;
      try {
        ({ sentCopy } = await sendEmail(session.account, session.password, message));
      } catch (error) {
        const unknown = error instanceof SmtpError && error.delivery === 'unknown';
        Alert.alert(
          t(unknown ? 'sendUnknown' : 'sendFailed'),
          unknown ? t('sendUnknownText') : error instanceof Error ? error.message : String(error),
        );
        return;
      }
      // The message is out: failures below must not suggest sending it again.
      if (session.isCurrent()) {
        const service = mailService();
        if (seed.draft) {
          await useEmailStore.getState().remove(seed.draft, true).catch(() => undefined);
        }
        if (seed.answered) await service.setFlag(seed.answered, 'answered', true).catch(() => undefined);
      }
      refreshIfShowing('sent');
      setDone(true);
      if (!sentCopy) Alert.alert(t('sentNoCopy'));
    });

  const submit = () => {
    const message = payload();
    const recipients = [...message.to, ...(message.cc ?? []), ...(message.bcc ?? [])];
    const invalid = recipients.find((r) => !isEmailAddress(r.address));
    if (!recipients.length) Alert.alert(t('noRecipient'));
    else if (invalid) Alert.alert(`${t('invalidRecipient')} ${invalid.address}`);
    else if (!message.subject) {
      Alert.alert(t('noSubjectTitle'), undefined, [
        { text: t('cancel'), style: 'cancel' },
        { text: t('send'), onPress: () => void send(message) },
      ]);
    } else void send(message);
  };

  const line = (label: string, key: 'to' | 'cc' | 'bcc' | 'subject') => (
    <View style={[styles.line, { borderBottomColor: colors.line }]}>
      <Txt size={14} color={colors.text2} style={{ minWidth: 56 }}>
        {label}
      </Txt>
      <TextInput
        accessibilityLabel={label}
        value={draft[key]}
        onChangeText={(value) => change({ [key]: value })}
        editable={!busy}
        style={[styles.input, { color: colors.text }]}
        {...(key === 'subject' ? {} : { keyboardType: 'email-address' as const, autoCapitalize: 'none' as const, autoCorrect: false })}
      />
      {key === 'to' && !copies ? <IconButton icon="chevron-down" size={18} label={`${t('cc')} / ${t('bcc')}`} onPress={() => setCopies(true)} /> : null}
    </View>
  );

  return (
    <Screen
      title={t('compose')}
      subtitle={session.account.emailAddress}
      left={<IconButton icon="x" label={t('close')} onPress={() => router.back()} disabled={busy} />}
      actions={
        <>
          <IconButton icon="paperclip" label={t('attach')} disabled={busy} onPress={() => void attach()} />
          <Button title={t('send')} busy={busy} onPress={submit} style={{ minHeight: 42 }} />
        </>
      }
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          {line(t('to'), 'to')}
          {copies ? line(t('cc'), 'cc') : null}
          {copies ? line(t('bcc'), 'bcc') : null}
          {line(t('subject'), 'subject')}
          {draft.attachments.map((attachment, i) => (
            <View key={i} style={[styles.attachment, { backgroundColor: colors.surface2 }]}>
              <Icon name="paperclip" size={16} color={colors.text2} />
              <Txt size={14} weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                {attachment.filename}
              </Txt>
              <Txt size={12} color={colors.text2}>
                {humanSize(attachment.size, language)}
              </Txt>
              <IconButton
                icon="x"
                size={16}
                label={`${t('delete')}: ${attachment.filename}`}
                disabled={busy}
                onPress={() => change({ attachments: draft.attachments.filter((a) => a !== attachment) })}
              />
            </View>
          ))}
          <TextInput
            accessibilityLabel={t('writeMessage')}
            placeholder={t('writeMessage')}
            placeholderTextColor={colors.lineStrong}
            value={draft.body}
            onChangeText={(body) => change({ body })}
            editable={!busy}
            multiline
            scrollEnabled={false}
            style={[styles.body, { color: colors.text }]}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, minHeight: 50, borderBottomWidth: 1 },
  input: { flex: 1, minHeight: 48, padding: 0, fontSize: 16, fontFamily: Fonts.regular },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 8, paddingLeft: 12, borderRadius: 9 },
  body: { flex: 1, minHeight: 260, padding: 16, fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular, textAlignVertical: 'top' },
});
