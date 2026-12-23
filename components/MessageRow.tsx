import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Radius } from '../constants/Colors';
import { useThemeColors } from '../hooks/useThemeColors';
import { useI18n } from '../i18n';
import type { Email } from '../types';
import { messageDate, senderName } from '../utils/mail';
import { Avatar, Icon, Txt } from './ui';

export const MessageRow = memo(function MessageRow({ email, outgoing, count, expanded, nested, onPress, onToggle }: {
  email: Email;
  /** Sent and Drafts list the recipients instead of the sender. */
  outgoing: boolean;
  /** Messages in the conversation, when it can be expanded. */
  count?: number;
  expanded?: boolean;
  nested?: boolean;
  onPress: () => void;
  onToggle?: () => void;
}) {
  const colors = useThemeColors();
  const { t, language } = useI18n();
  const name = outgoing && email.to.length ? email.to.map(senderName).join(', ') : senderName(email.from);
  const date = messageDate(email.date, language);
  const subject = email.subject || t('noSubject');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[!email.isRead && t('unread'), name, subject, date, email.isFlagged && t('flagged')].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, nested && { marginLeft: 28 }, pressed && { backgroundColor: colors.wash }]}
    >
      <Avatar name={name} size={nested ? 32 : 40} />
      <View style={{ flex: 1 }}>
        <View style={styles.line}>
          <Txt weight={email.isRead ? 'medium' : 'bold'} numberOfLines={1} style={{ flex: 1 }}>
            {name || '—'}
          </Txt>
          {email.hasAttachments ? <Icon name="paperclip" size={14} color={colors.text2} /> : null}
          {email.isFlagged ? <Icon name="flag" size={14} color={colors.danger} /> : null}
          <Txt size={12} color={colors.text2}>
            {date}
          </Txt>
        </View>
        <View style={styles.line}>
          <Txt size={14} weight={email.isRead ? 'regular' : 'semibold'} color={email.isRead ? colors.text2 : colors.text} numberOfLines={1} style={{ flex: 1 }}>
            {subject}
          </Txt>
          {email.isRead ? null : <View style={[styles.dot, { backgroundColor: colors.link }]} />}
          {count ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={`${count}`}
              hitSlop={12}
              onPress={onToggle}
              style={[styles.count, { backgroundColor: colors.surface3 }]}
            >
              <Txt size={12} weight="semibold" color={colors.text2}>
                {count}
              </Txt>
              <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={13} color={colors.text2} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, marginHorizontal: 6, paddingHorizontal: 10, paddingVertical: 9, borderRadius: Radius.row },
  line: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 },
});
