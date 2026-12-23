import { requireOptionalNativeModule } from 'expo';

export type Value = string | number | null | { base64: string };
export type Row = Record<string, Value>;
export type Table = 'calendars' | 'events' | 'reminders' | 'attendees' | 'groups' | 'rawContacts' | 'data' | 'settings';
export interface Operation {
  type: 'insert' | 'update' | 'delete';
  table: Table;
  values?: Row;
  where?: Row;
  /** Columns that take the ID of an earlier insert in the same batch, by its index. */
  refs?: Record<string, number>;
}

/** The phone's calendars and contacts that belong to one of our accounts. */
export interface PhoneStore {
  query(account: string, table: Table, columns: string[], where?: Row): Promise<Row[]>;
  /** All or nothing. Returns the ID of each inserted row. */
  apply(account: string, operations: Operation[]): Promise<(number | null)[]>;
  accounts(): Promise<string[]>;
  addAccount(name: string): Promise<void>;
  removeAccount(name: string): Promise<void>;
}

interface NativePhoneSync {
  accounts(): Promise<string[]>;
  addAccount(name: string): Promise<void>;
  removeAccount(name: string): Promise<void>;
  query(account: string, request: string): Promise<string>;
  apply(account: string, operations: string): Promise<string>;
}

const native = requireOptionalNativeModule<NativePhoneSync>('PhoneSync');

/** Null on iOS, which has CalDAV and CardDAV accounts of its own. */
export const phoneStore: PhoneStore | null = native && {
  accounts: () => native.accounts(),
  addAccount: (name) => native.addAccount(name),
  removeAccount: (name) => native.removeAccount(name),
  query: async (account, table, columns, where) => JSON.parse(await native.query(account, JSON.stringify({ table, columns, where }))),
  apply: async (account, operations) => JSON.parse(await native.apply(account, JSON.stringify(operations))),
};
