import type { Operation, PhoneStore, Row, Table } from '../modules/phone-sync';

/** The part of Android's calendar and contact storage that the sync relies on. */
export class FakePhone implements PhoneStore {
  tables: Record<Table, Row[]> = { calendars: [], events: [], reminders: [], attendees: [], groups: [], rawContacts: [], data: [], settings: [] };
  names: string[] = [];
  log: Operation[][] = [];
  constructor(private nextId = 1) {}

  accounts = async () => this.names;
  addAccount = async (name: string) => void (this.names.includes(name) || this.names.push(name));
  removeAccount = async (name: string) => void (this.names = this.names.filter((other) => other !== name));

  private find = (table: Table, where: Row = {}) =>
    this.tables[table].filter((row) => Object.entries(where).every(([key, value]) => (row[key] ?? null) === value));

  query = async (_account: string, table: Table, columns: string[], where?: Row) =>
    this.find(table, where).map((row) => Object.fromEntries(columns.map((column) => [column, row[column] ?? null])));

  apply = async (_account: string, operations: Operation[]) => {
    this.log.push(operations);
    const ids: (number | null)[] = [];
    for (const { type, table, values = {}, where, refs = {} } of operations) {
      if (type === 'insert') {
        const id = this.nextId++;
        const links = Object.fromEntries(Object.entries(refs).map(([column, index]) => [column, ids[index]]));
        const defaults: Row = table === 'events' || table === 'rawContacts' ? { dirty: 0, deleted: 0 } : table === 'groups' ? { deleted: 0 } : {};
        this.tables[table].push({ ...defaults, ...values, ...links, _id: id });
        ids.push(id);
        continue;
      }
      if (!where || !Object.keys(where).length) throw new Error('Refusing to change every row.');
      const rows = this.find(table, where);
      if (type === 'update') rows.forEach((row) => Object.assign(row, values));
      else this.tables[table] = this.tables[table].filter((row) => !rows.includes(row));
      ids.push(null);
    }
    return ids;
  };
}
