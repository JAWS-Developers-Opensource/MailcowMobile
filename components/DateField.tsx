import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Radius } from '../constants/Colors';
import { useThemeColors } from '../hooks/useThemeColors';
import { useI18n } from '../i18n';
import { Txt } from './ui';

export function DateField({ label, value, onChange, time = false }: {
  label: string;
  value: Date;
  onChange: (value: Date) => void;
  /** Also let the user pick a time. */
  time?: boolean;
}) {
  const colors = useThemeColors();
  const { language } = useI18n();

  const picker = (mode: 'date' | 'time') => {
    const text = new Intl.DateTimeFormat(
      language,
      mode === 'date' ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } : { hour: '2-digit', minute: '2-digit' },
    ).format(value);
    if (Platform.OS === 'ios') {
      return (
        <DateTimePicker
          key={mode}
          accessibilityLabel={label}
          value={value}
          mode={mode}
          display="compact"
          locale={language}
          onChange={(_, date) => date && onChange(date)}
        />
      );
    }
    return (
      <Pressable
        key={mode}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${text}`}
        onPress={() =>
          DateTimePickerAndroid.open({
            value,
            mode,
            is24Hour: language !== 'en',
            onChange: (event, date) => event.type === 'set' && date && onChange(date),
          })
        }
        style={[styles.value, { backgroundColor: colors.surface3 }]}
      >
        <Txt weight="medium">{text}</Txt>
      </Pressable>
    );
  };

  return (
    <View style={styles.row}>
      <Txt weight="medium" color={colors.text2} style={{ flexGrow: 1 }}>
        {label}
      </Txt>
      {picker('date')}
      {time ? picker('time') : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 46 },
  value: { minHeight: 40, borderRadius: Radius.control, paddingHorizontal: 12, justifyContent: 'center' },
});
