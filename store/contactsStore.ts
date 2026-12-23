import { CardDavService } from '../services/carddav';
import type { Contact, ContactFields } from '../types';
import { currentSession } from './authStore';
import { createCollectionStore } from './collectionStore';

export const contactName = (contact: Contact) => contact.displayName || contact.email;

export const useContactsStore = createCollectionStore<Contact, ContactFields>(() => {
  const { account, password } = currentSession();
  const service = new CardDavService(account, password);
  return {
    collections: () => service.getAddressBooks(),
    items: (book) => service.getContacts(book),
    create: (book, fields) => service.createContact(book, fields),
    update: (contact, fields) => service.updateContact(contact, fields),
    remove: (contact) => service.deleteContact(contact),
  };
}, (a, b) => contactName(a).localeCompare(contactName(b)));
