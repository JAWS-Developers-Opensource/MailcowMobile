import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { FolderPicker } from '../../components/MailFolders';
import { Avatar, Dialog, ErrorBanner, Icon, IconButton, MenuItem, Screen, Txt } from '../../components/ui';
import { Fonts } from '../../constants/Colors';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { mailService, useEmailStore } from '../../store/emailStore';
import type { Email, EmailAttachment } from '../../types';
import { readerDocument } from '../../utils/html';
import { bodyAsText, humanSize, messageDate, responseSeed, senderName } from '../../utils/mail';
import { formatAddress } from '../../utils/mime';

export default function EmailScreen() {
  const colors = useThemeColors();
  const { t, language } = useI18n();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  // Keep the summary: the list entry disappears when the message is moved.
  const [summary] = useState(() => useEmailStore.getState().emails.find((e) => e.id === id));
  const own = useAuthStore((s) => s.account?.emailAddress ?? '');
  const folders = useEmailStore((s) => s.folders);
  const { setFlag, markLocally, move, remove, setSeed } = useEmailStore.getState();
  const [email, setEmail] = useState<Email | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [plain, setPlain] = useState(false);
  const [dialog, setDialog] = useState<'menu' | 'move' | 'headers' | null>(null);
  const { busy, run } = useAction();

  const role = folders.find((f) => f.path === summary?.folder)?.role;
  const isDraft = role === 'drafts';
  const permanent = role === 'trash' || isDraft;

  const load = useCallback(async () => {
    if (!summary) return;
    setError(null);
    try {
      const full = await mailService().getEmail(summary.folder, summary.uid, summary.uidValidity, !isDraft);
      setEmail(full);
      markLocally(summary.id, { isRead: full.isRead });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [summary, isDraft, markLocally]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = email ?? summary;
  const html = !plain && email?.bodyHtml ? email.bodyHtml : '';
  const source = useMemo(() => ({ html: html ? readerDocument(html, colors) : '' }), [html, colors]);

  if (!shown) {
    return (
      <Screen title="" left={<IconButton icon="arrow-left" label={t('close')} onPress={() => router.back()} />}>
        <ErrorBanner message={t('error')} />
      </Screen>
    );
  }

  const compose = (kind: 'reply' | 'replyAll' | 'forward') => {
    if (!email) return;
    setSeed(responseSeed(kind, email, own, language));
    router.push('/email/compose');
  };
  const editDraft = () => {
    if (!email) return;
    setSeed({
      to: email.to,
      cc: email.cc,
      bcc: email.bcc,
      subject: email.subject,
      bodyText: bodyAsText(email),
      attachments: email.attachments,
      inReplyTo: email.inReplyTo,
      references: email.references,
      draft: email,
    });
    router.replace('/email/compose');
  };
  const leaveAfter = async (action: () => Promise<void>) => {
    setDialog(null);
    if (await run(action)) router.back();
  };
  const confirmDelete = () => {
    if (!permanent) {
      void leaveAfter(() => remove(shown, false));
      return;
    }
    Alert.alert(t('deleteForever'), t('deleteForeverText'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: () => void leaveAfter(() => remove(shown, true)) },
    ]);
  };
  const toggleFlag = () =>
    run(async () => {
      await setFlag(shown, 'flagged', !shown.isFlagged);
      setEmail((e) => e && { ...e, isFlagged: !shown.isFlagged });
    });
  const share = (attachment: EmailAttachment) =>
    run(async () => {
      if (!(await Sharing.isAvailableAsync())) throw new Error(t('sharingUnavailable'));
      const file = new File(Paths.cache, attachment.filename);
      try {
        file.create({ overwrite: true });
        file.write(attachment.content ?? '', { encoding: 'base64' });
        await Sharing.shareAsync(file.uri, { mimeType: attachment.contentType });
      } finally {
        // Android may still be copying the file to the chosen app when the sheet closes; the OS clears the cache.
        if (process.env.EXPO_OS === 'ios' && file.exists) file.delete();
      }
    });

  const recipients = (['to', 'cc'] as const).filter((key) => shown[key]?.length);

  return (
    <Screen
      title=""
      left={<IconButton icon="arrow-left" label={t('close')} onPress={() => router.back()} />}
      actions={
        <>
          <IconButton
            icon="flag"
            label={t(shown.isFlagged ? 'unflag' : 'flag')}
            color={shown.isFlagged ? colors.danger : undefined}
            disabled={busy}
            onPress={() => void toggleFlag()}
          />
          <IconButton icon="trash-2" label={t(permanent ? 'deleteForever' : 'moveTrash')} disabled={busy} onPress={confirmDelete} />
          <IconButton icon="more-vertical" label={t('more')} onPress={() => setDialog('menu')} />
        </>
      }
    >
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Txt weight="bold" size={19} accessibilityRole="header" numberOfLines={3}>
          {shown.subject || t('noSubject')}
        </Txt>
        <View style={styles.sender}>
          <Avatar name={senderName(shown.from)} />
          <View style={{ flex: 1 }}>
            <Txt weight="semibold" numberOfLines={1}>
              {senderName(shown.from)}
            </Txt>
            {shown.from.name ? (
              <Txt size={13} color={colors.text2} numberOfLines={1} selectable>
                {shown.from.address}
              </Txt>
            ) : null}
            {recipients.map((key) => (
              <Txt key={key} size={13} color={colors.text2} numberOfLines={2}>
                {t(key)}: {shown[key]!.map(formatAddress).join(', ')}
              </Txt>
            ))}
            <Txt size={13} color={colors.text2}>
              {messageDate(shown.date, language, true)}
            </Txt>
          </View>
        </View>
        {email?.attachments?.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityLabel={t('attachments')}>
            {email.attachments.map((attachment, i) => (
              <Pressable
                key={i}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void share(attachment)}
                style={[styles.attachment, { backgroundColor: colors.surface3 }]}
              >
                <Icon name="paperclip" size={16} color={colors.text2} />
                <Txt size={13} weight="medium" numberOfLines={1} style={{ maxWidth: 180 }}>
                  {attachment.filename}
                </Txt>
                <Txt size={12} color={colors.text2}>
                  {humanSize(attachment.size, language)}
                </Txt>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <ErrorBanner message={error} onRetry={() => void load()} />
      {!email ? (
        error ? null : <ActivityIndicator style={{ padding: 40 }} color={colors.text2} />
      ) : html ? (
        <WebView
          style={{ flex: 1, backgroundColor: colors.surface }}
          originWhitelist={['about:*']}
          source={source}
          javaScriptEnabled={false}
          domStorageEnabled={false}
          allowFileAccess={false}
          cacheEnabled={false}
          incognito
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(request) => request.url.startsWith('about:')}
        />
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 18 }}>
          <LinkedText text={bodyAsText(email) || t('emptyBody')} />
        </ScrollView>
      )}

      {email ? (
        <View style={[styles.footer, { borderTopColor: colors.line, paddingBottom: insets.bottom + 10 }]}>
          {isDraft ? (
            <FooterButton icon="edit-3" label={t('editDraft')} onPress={editDraft} />
          ) : (
            <>
              <FooterButton icon="corner-up-left" label={t('reply')} onPress={() => compose('reply')} />
              <FooterButton icon="users" label={t('replyAll')} onPress={() => compose('replyAll')} />
              <FooterButton icon="corner-up-right" label={t('forward')} onPress={() => compose('forward')} />
            </>
          )}
        </View>
      ) : null}

      <Dialog visible={dialog === 'menu'} title={t('more')} onClose={() => setDialog(null)}>
        <MenuItem icon="mail" label={t('markUnread')} onPress={() => void leaveAfter(() => setFlag(shown, 'seen', false))} />
        <MenuItem icon="folder" label={t('move')} onPress={() => setDialog('move')} />
        {email?.bodyHtml ? (
          <MenuItem
            icon="align-left"
            label={t(plain ? 'showHtml' : 'showText')}
            onPress={() => {
              setPlain(!plain);
              setDialog(null);
            }}
          />
        ) : null}
        {email?.rawHeaders ? <MenuItem icon="code" label={t('headers')} onPress={() => setDialog('headers')} /> : null}
      </Dialog>
      <FolderPicker
        visible={dialog === 'move'}
        title={t('move')}
        folders={folders.filter((f) => f.path !== shown.folder)}
        onClose={() => setDialog(null)}
        onSelect={(folder) => void leaveAfter(() => move(shown, folder.path))}
      />
      <Dialog visible={dialog === 'headers'} title={t('headers')} onClose={() => setDialog(null)}>
        <Txt size={12} selectable style={{ fontFamily: 'monospace' }}>
          {email?.rawHeaders}
        </Txt>
      </Dialog>
    </Screen>
  );
}

function FooterButton({ icon, label, onPress }: { icon: React.ComponentProps<typeof Icon>['name']; label: string; onPress: () => void }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.footerButton, { backgroundColor: pressed ? colors.line : colors.surface3 }]}
    >
      <Icon name={icon} size={17} color={colors.text2} />
      <Txt size={13} weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Plain text shows the real address of every link, so opening it is an informed choice. */
function LinkedText({ text }: { text: string }) {
  const colors = useThemeColors();
  return (
    <Txt size={16} selectable style={{ lineHeight: 25 }}>
      {text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).map((part, i) =>
        i % 2 ? (
          <Txt key={i} size={16} color={colors.link} accessibilityRole="link" style={{ fontFamily: Fonts.medium }} onPress={() => void Linking.openURL(part)}>
            {part}
          </Txt>
        ) : (
          part
        ),
      )}
    </Txt>
  );
}

const styles = StyleSheet.create({
  header: { padding: 16, gap: 12, borderBottomWidth: 1 },
  sender: { flexDirection: 'row', gap: 12 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, borderRadius: 9, paddingHorizontal: 11 },
  footer: { flexDirection: 'row', gap: 8, padding: 10, borderTopWidth: 1 },
  footerButton: { flexGrow: 1, flexShrink: 1, minHeight: 44, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8 },
});
