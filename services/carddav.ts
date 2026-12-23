import * as Crypto from 'expo-crypto';
import type { Contact, ContactFields, DavCollection, MailcowAccount } from '../types';
import { parseVCard, saveVCard } from '../utils/vcard';
import { DavClient } from './dav';

export class CardDavService {
  private readonly dav: DavClient;

  constructor(account: MailcowAccount, password: string) {
    this.dav = new DavClient(account, password, 'carddav');
  }

  getAddressBooks(): Promise<DavCollection[]> {
    return this.dav.collections();
  }

  async getContacts(book: DavCollection): Promise<Contact[]> {
    return (await this.dav.objects(book)).flatMap((resource) => {
      try {
        const { uid: _uid, ...card } = parseVCard(resource.data);
        return [{ ...card, id: resource.url, resource }];
      } catch {
        // SOGo distribution lists and vCard 2.1 entries cannot be edited here.
        return [];
      }
    });
  }

  createContact(book: DavCollection, fields: ContactFields): Promise<void> {
    return this.dav.create(book, saveVCard(fields, Crypto.randomUUID()));
  }

  updateContact(contact: Contact, fields: ContactFields): Promise<void> {
    return this.dav.update(contact.resource, saveVCard(fields, '', contact.resource.data));
  }

  deleteContact(contact: Contact): Promise<void> {
    return this.dav.update(contact.resource, null);
  }
}
