import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { FormFooter } from '../../components/FormFooter';
import { Avatar, Button, Choices, Dialog, Empty, ErrorBanner, Fab, Field, MenuItem, Screen, SearchBar, Txt } from '../../components/ui';
import { Radius } from '../../constants/Colors';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n, type Key } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { contactName, useContactsStore } from '../../store/contactsStore';
import { useEmailStore } from '../../store/emailStore';
import type { Contact, ContactFields } from '../../types';

const FIELDS: [keyof ContactFields, Key, 'default' | 'email-address' | 'phone-pad' | 'url'][] = [
  ['firstName', 'firstName', 'default'],
  ['lastName', 'lastName', 'default'],
  ['email', 'email', 'email-address'],
  ['phone', 'phone', 'phone-pad'],
  ['company', 'company', 'default'],
  ['title', 'jobTitle', 'default'],
  ['address', 'address', 'default'],
  ['city', 'city', 'default'],
  ['country', 'country', 'default'],
  ['birthday', 'birthday', 'default'],
  ['website', 'website', 'url'],
  ['notes', 'notes', 'default'],
];

export default function ContactsScreen() {
  const colors = useThemeColors();
  const { t } = useI18n();
  const accountId = useAuthStore((s) => s.account?.id);
  const { items, isLoading, error } = useContactsStore();
  const { refresh } = useContactsStore.getState();
  const [query, setQuery] = useState('');
  const [details, setDetails] = useState<Contact | null>(null);
  const [form, setForm] = useState<{ contact?: Contact } | null>(null);

  useEffect(() => {
    if (accountId) void refresh();
  }, [accountId, refresh]);

  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const groups = new Map<string, Contact[]>();
    for (const contact of items) {
      const text = [contactName(contact), contact.company, ...contact.emails, ...contact.phones].join('\n').toLowerCase();
      if (needle && !text.includes(needle)) continue;
      const first = contactName(contact).normalize('NFD').charAt(0).toUpperCase();
      const letter = /\p{L}/u.test(first) ? first : '#';
      groups.set(letter, [...(groups.get(letter) ?? []), contact]);
    }
    return [...groups].map(([title, data]) => ({ title, data }));
  }, [items, query]);

  return (
    <Screen title={t('contacts')} toolbar={<SearchBar value={query} onChangeText={setQuery} placeholder={t('searchContacts')} />}>
      <ErrorBanner message={error} onRetry={() => void refresh()} />
      <SectionList
        sections={sections}
        keyExtractor={(contact) => contact.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={() => void refresh()} tintColor={colors.text2} />}
        ListEmptyComponent={isLoading || error ? null : <Empty title={t('noContacts')} />}
        renderSectionHeader={({ section }) => (
          <Txt size={13} weight="semibold" color={colors.text2} style={styles.letter}>
            {section.title}
          </Txt>
        )}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => setDetails(item)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.wash }]}
          >
            <Avatar name={contactName(item)} />
            <View style={{ flex: 1 }}>
              <Txt weight="semibold" numberOfLines={1}>
                {contactName(item)}
              </Txt>
              <Txt size={13} color={colors.text2} numberOfLines={1}>
                {item.email || item.phone || item.company}
              </Txt>
            </View>
          </Pressable>
        )}
      />
      <Fab icon="user-plus" label={t('newContact')} onPress={() => setForm({})} />
      {details ? (
        <ContactDetails
          contact={details}
          onClose={() => setDetails(null)}
          onEdit={() => {
            setForm({ contact: details });
            setDetails(null);
          }}
        />
      ) : null}
      {form ? <ContactForm contact={form.contact} onClose={() => setForm(null)} /> : null}
    </Screen>
  );
}

function ContactDetails({ contact, onClose, onEdit }: { contact: Contact; onClose: () => void; onEdit: () => void }) {
  const colors = useThemeColors();
  const { t } = useI18n();
  const book = useContactsStore((s) => s.collections).find((c) => c.url === contact.resource.collectionUrl);
  const name = contactName(contact);
  const rest = FIELDS.filter(([key]) => !['firstName', 'lastName', 'email', 'phone', 'company', 'title'].includes(key) && contact[key]);
  return (
    <Dialog
      visible
      title={name}
      onClose={onClose}
      footer={book?.canEdit ? <Button title={t('edit')} icon="edit-2" onPress={onEdit} style={{ flex: 1 }} /> : null}
    >
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={name} size={76} />
        {contact.company || contact.title ? (
          <Txt color={colors.text2} style={{ textAlign: 'center' }}>
            {[contact.title, contact.company].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
      </View>
      <View>
        {contact.emails.map((address) => (
          <MenuItem
            key={address}
            icon="mail"
            label={address}
            onPress={() => {
              onClose();
              useEmailStore.getState().setSeed({ to: [{ name: contact.displayName || undefined, address }] });
              router.push('/email/compose');
            }}
          />
        ))}
        {contact.phones.map((phone) => (
          <MenuItem
            key={phone}
            icon="phone"
            label={phone}
            onPress={() => void Linking.openURL(`tel:${phone.replace(/^tel:/i, '').replace(/[^\d+*#]/g, '')}`).catch(() => undefined)}
          />
        ))}
      </View>
      {rest.map(([key, label]) => (
        <View key={key}>
          <Txt size={13} weight="medium" color={colors.text2}>
            {t(label)}
          </Txt>
          <Txt selectable>{contact[key]}</Txt>
        </View>
      ))}
    </Dialog>
  );
}

function ContactForm({ contact, onClose }: { contact?: Contact; onClose: () => void }) {
  const colors = useThemeColors();
  const { t } = useI18n();
  const { busy, run } = useAction();
  const { collections, create, update, remove } = useContactsStore.getState();
  const writable = collections.filter((c) => c.canCreate);
  const own = collections.find((c) => c.url === contact?.resource.collectionUrl);
  const [fields, setFields] = useState(
    () => Object.fromEntries(FIELDS.map(([key]) => [key, contact?.[key] ?? ''])) as unknown as ContactFields,
  );
  const [bookUrl, setBookUrl] = useState(writable[0]?.url ?? '');
  const [error, setError] = useState('');
  const finish = (action: () => Promise<void>) => void run(action).then((ok) => ok && onClose());

  const submit = () => {
    const book = writable.find((c) => c.url === bookUrl);
    if (!fields.firstName.trim() && !fields.lastName.trim() && !fields.email.trim()) setError(t('contactRequired'));
    else if (contact) finish(() => update(contact, fields));
    else if (!book) setError(t('noCollection'));
    else finish(() => create(book, fields));
  };

  return (
    <Dialog
      visible
      title={t(contact ? 'editContact' : 'newContact')}
      onClose={() => !busy && onClose()}
      footer={
        <FormFooter
          busy={busy}
          onSave={submit}
          onDelete={
            contact && own?.canDelete
              ? () =>
                  Alert.alert(t('deleteQuestion'), contactName(contact), [
                    { text: t('cancel'), style: 'cancel' },
                    { text: t('delete'), style: 'destructive', onPress: () => finish(() => remove(contact)) },
                  ])
              : undefined
          }
        />
      }
    >
      {FIELDS.map(([key, label, keyboardType]) => (
        <Field
          key={key}
          label={t(label)}
          value={fields[key]}
          onChangeText={(value) => setFields((f) => ({ ...f, [key]: value }))}
          keyboardType={keyboardType}
          autoCapitalize={keyboardType === 'default' ? 'sentences' : 'none'}
          multiline={key === 'notes'}
        />
      ))}
      {!contact && writable.length > 1 ? (
        <Choices label={t('addressBook')} options={writable.map((c) => ({ value: c.url, label: c.name }))} value={bookUrl} onChange={setBookUrl} />
      ) : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  letter: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, marginHorizontal: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: Radius.row },
});
