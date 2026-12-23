/** Shared building blocks, mirroring the desktop client's design system. */

import Feather from '@expo/vector-icons/Feather';
import React, { type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AvatarColors } from '../constants/avatar';
import { Colors, Fonts, Radius } from '../constants/Colors';
import { useThemeColors } from '../hooks/useThemeColors';
import { useI18n } from '../i18n';
import { initials } from '../utils/mail';

export type IconName = ComponentProps<typeof Feather>['name'];

export function Txt({
  weight = 'regular',
  size = 15,
  color,
  style,
  ...props
}: TextProps & { weight?: keyof typeof Fonts; size?: number; color?: string }) {
  const colors = useThemeColors();
  return (
    <Text
      {...props}
      style={[{ fontFamily: Fonts[weight], fontSize: size, lineHeight: Math.round(size * 1.4), color: color ?? colors.text }, style]}
    />
  );
}

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const colors = useThemeColors();
  return <Feather name={name} size={size} color={color ?? colors.text} />;
}

export function IconButton({
  icon,
  label,
  onPress,
  color,
  disabled,
  size = 20,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  size?: number;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.4 : 1 }, pressed && { backgroundColor: colors.surface3 }]}
    >
      <Icon name={icon} size={size} color={color ?? colors.text2} />
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  busy,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useThemeColors();
  const [background, foreground] = {
    primary: [colors.accent, colors.onAccent],
    secondary: [colors.surface3, colors.text],
    danger: [colors.dangerWash, colors.danger],
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: background, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, style]}
    >
      {busy ? <ActivityIndicator size="small" color={foreground} /> : icon ? <Icon name={icon} size={18} color={foreground} /> : null}
      <Txt weight="semibold" color={foreground}>
        {title}
      </Txt>
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string; style?: StyleProp<TextStyle> }) {
  const colors = useThemeColors();
  return (
    <View style={styles.field}>
      <Txt weight="medium" size={13} color={colors.text2}>
        {label}
      </Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.lineStrong}
        {...props}
        style={[
          styles.input,
          { backgroundColor: colors.surface, borderColor: colors.lineStrong, color: colors.text },
          props.multiline && { minHeight: 88, textAlignVertical: 'top' },
          style,
        ]}
      />
    </View>
  );
}

export function Segment<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const colors = useThemeColors();
  return (
    <View style={[styles.segment, { backgroundColor: colors.line }]} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segmentItem, selected && { backgroundColor: colors.segment }]}
          >
            <Txt size={13} weight={selected ? 'semibold' : 'medium'} color={selected ? colors.text : colors.text2} numberOfLines={1}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A labelled set of choices that may wrap over several lines. */
export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Txt weight="medium" size={13} color={colors.text2}>
        {label}
      </Txt>
      <View style={styles.choices}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.choice, { backgroundColor: selected ? colors.wash : colors.surface3 }]}
            >
              <Txt size={14} weight={selected ? 'semibold' : 'regular'}>
                {option.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder, onSubmit }: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  onSubmit?: (value: string) => void;
}) {
  const colors = useThemeColors();
  const { t } = useI18n();
  return (
    <View style={[styles.search, { backgroundColor: colors.line }]}>
      <Icon name="search" size={18} color={colors.text2} />
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={() => onSubmit?.(value)}
        placeholder={placeholder}
        placeholderTextColor={colors.text2}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.searchInput, { color: colors.text }]}
      />
      {value ? (
        <IconButton
          icon="x"
          size={16}
          label={t('close')}
          onPress={() => {
            onChangeText('');
            onSubmit?.('');
          }}
        />
      ) : null}
    </View>
  );
}

/** Decorative: the name is always shown as text beside it. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const dark = useThemeColors() === Colors.dark;
  const palette = AvatarColors[dark ? 'dark' : 'light'];
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const [background, text] = palette[hash % palette.length];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size * 0.34, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }}
    >
      <Txt weight="semibold" size={size * 0.37} color={text}>
        {initials(name)}
      </Txt>
    </View>
  );
}

export function Empty({ title }: { title: string }) {
  const colors = useThemeColors();
  return (
    <View style={styles.empty}>
      <Image source={require('../assets/logo.png')} style={styles.emptyLogo} accessibilityIgnoresInvertColors />
      <Txt weight="medium" color={colors.text2} style={{ textAlign: 'center' }}>
        {title}
      </Txt>
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  const colors = useThemeColors();
  const { t } = useI18n();
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: colors.dangerWash }]}>
      <Txt size={14} color={colors.danger} style={{ flex: 1 }}>
        {message}
      </Txt>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={10}>
          <Txt size={14} weight="semibold" color={colors.danger}>
            {t('retry')}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Canvas with a title row and the content on a rounded sheet. */
export function Screen({ title, subtitle, left, actions, toolbar, children }: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: insets.top }}>
      <View style={styles.titleRow}>
        {left}
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={23} numberOfLines={1} accessibilityRole="header" style={{ letterSpacing: -0.5 }}>
            {title}
          </Txt>
          {subtitle ? (
            <Txt size={13} color={colors.text2} numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        {actions}
      </View>
      {toolbar ? <View style={styles.toolbar}>{toolbar}</View> : null}
      <View style={[styles.sheet, { backgroundColor: colors.surface }]}>{children}</View>
    </View>
  );
}

export function Fab({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.fab, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
    >
      <Icon name={icon} size={24} color={colors.onAccent} />
    </Pressable>
  );
}

/** Bottom sheet for menus and forms. */
export function Dialog({ visible, title, onClose, children, footer }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.dialogRoot}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessibilityLabel={t('close')}
          accessibilityRole="button"
        />
        <View style={[styles.dialog, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 12), marginTop: insets.top + 24 }]}>
          <View style={styles.dialogHeader}>
            <Txt weight="bold" size={18} style={{ flex: 1 }} accessibilityRole="header" numberOfLines={2}>
              {title}
            </Txt>
            <IconButton icon="x" label={t('close')} onPress={onClose} />
          </View>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.dialogContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={styles.dialogFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function MenuItem({ icon, label, detail, selected, danger, onPress }: {
  icon?: IconName;
  label: string;
  detail?: string;
  selected?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const color = danger ? colors.danger : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.menuItem, { backgroundColor: selected ? colors.wash : pressed ? colors.surface2 : 'transparent' }]}
    >
      {icon ? <Icon name={icon} size={19} color={danger ? colors.danger : colors.text2} /> : null}
      <Txt weight={selected ? 'semibold' : 'medium'} color={color} style={{ flex: 1 }} numberOfLines={1}>
        {label}
      </Txt>
      {detail ? (
        <Txt size={13} weight="semibold" color={colors.text2}>
          {detail}
        </Txt>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconButton: { width: 44, height: 44, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  button: {
    minHeight: 46,
    borderRadius: Radius.control,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  field: { gap: 6 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: Radius.control,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontFamily: Fonts.regular,
  },
  segment: { flexDirection: 'row', borderRadius: Radius.control, padding: 3 },
  segmentItem: { flex: 1, minHeight: 36, borderRadius: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 38, borderRadius: Radius.control, paddingHorizontal: 13, justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, height: 44, paddingLeft: 14 },
  searchInput: { flex: 1, height: 44, padding: 0, fontSize: 15, fontFamily: Fonts.regular },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 56, paddingHorizontal: 32 },
  emptyLogo: { width: 84, height: 84, borderRadius: 24 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, margin: 12, padding: 12, borderRadius: Radius.control },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 60, paddingLeft: 16, paddingRight: 8 },
  toolbar: { paddingHorizontal: 12, paddingBottom: 10, gap: 10 },
  sheet: { flex: 1, marginHorizontal: 8, borderTopLeftRadius: Radius.sheet, borderTopRightRadius: Radius.sheet, overflow: 'hidden' },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  dialogRoot: { flex: 1, justifyContent: 'flex-end' },
  dialog: { flexShrink: 1, borderTopLeftRadius: Radius.dialog, borderTopRightRadius: Radius.dialog, width: '100%', maxWidth: 640, alignSelf: 'center' },
  dialogHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 8, paddingTop: 10 },
  dialogContent: { paddingHorizontal: 18, paddingVertical: 12, gap: 14 },
  dialogFooter: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 10 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12, borderRadius: Radius.row },
});
