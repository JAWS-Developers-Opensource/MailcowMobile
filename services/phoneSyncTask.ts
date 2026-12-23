/** When the phone's calendars and contacts are synced: about every 15 minutes, and while the app is used. */

import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { PermissionsAndroid, Platform } from 'react-native';
import { phoneStore } from '../modules/phone-sync';
import { usePrefsStore } from '../store/prefsStore';
import type { MailcowAccount } from '../types';
import { loadAccounts } from '../utils/secureStorage';
import { clearFromPhone, phoneAccountName, syncAccountToPhone, type PhoneSyncOptions } from './phoneSync';

const TASK = 'phone-sync';
const OFF: PhoneSyncOptions = { calendars: false, contacts: false };

export const phoneSyncAvailable = Platform.OS === 'android' && phoneStore !== null;

export const phoneSyncOptions = (accountId: string): PhoneSyncOptions => usePrefsStore.getState().phoneSync[accountId] ?? OFF;

let queue: Promise<unknown> = Promise.resolve();
/** One at a time: two runs would send the same change twice. */
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.catch(() => undefined);
  return run;
}

async function permitted({ calendars, contacts }: PhoneSyncOptions, ask: boolean): Promise<boolean> {
  const { READ_CALENDAR, WRITE_CALENDAR, READ_CONTACTS, WRITE_CONTACTS } = PermissionsAndroid.PERMISSIONS;
  const needed = [...(calendars ? [READ_CALENDAR, WRITE_CALENDAR] : []), ...(contacts ? [READ_CONTACTS, WRITE_CONTACTS] : [])];
  if (ask) return Object.values(await PermissionsAndroid.requestMultiple(needed)).every((answer) => answer === 'granted');
  return (await Promise.all(needed.map((permission) => PermissionsAndroid.check(permission)))).every(Boolean);
}

async function syncOne(entry: { account: MailcowAccount; password: string }): Promise<void> {
  const { id } = entry.account;
  const options = phoneSyncOptions(id);
  if (!phoneStore || (!options.calendars && !options.contacts)) return;
  const report = (status: { failed: number; skipped: number; error?: string }) =>
    usePrefsStore.getState().update({ phoneSyncStatus: { ...usePrefsStore.getState().phoneSyncStatus, [id]: { at: Date.now(), ...status } } });
  try {
    if (!(await permitted(options, false))) throw new Error('Calendar or contacts permission is missing.');
    report(await syncAccountToPhone(phoneStore, entry, options));
  } catch (error) {
    report({ failed: 0, skipped: 0, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

/** Every account that has it switched on. Failures are shown in the settings. */
export function syncPhone(): Promise<void> {
  if (!phoneSyncAvailable) return Promise.resolve();
  return exclusive(async () => {
    if (!usePrefsStore.persist.hasHydrated()) await usePrefsStore.persist.rehydrate();
    for (const entry of (await loadAccounts()).accounts) await syncOne(entry).catch(() => undefined);
  });
}

/** Returns false when the user refuses the permission. */
export async function setPhoneSync(entry: { account: MailcowAccount; password: string }, what: keyof PhoneSyncOptions, enabled: boolean): Promise<boolean> {
  const store = phoneStore;
  if (!store) return false;
  const { id } = entry.account;
  if (enabled && !(await permitted({ ...OFF, [what]: true }, true))) return false;
  await exclusive(async () => {
    // Send what is still waiting before the phone's copy goes away. Without the permission nothing can be read or sent.
    const readable = await permitted(phoneSyncOptions(id), false);
    if (!enabled && readable) await syncOne(entry);
    const options = { ...phoneSyncOptions(id), [what]: enabled };
    usePrefsStore.getState().update({ phoneSync: { ...usePrefsStore.getState().phoneSync, [id]: options } });
    if (!enabled) {
      if (!options.calendars && !options.contacts) await store.removeAccount(phoneAccountName(entry.account));
      else if (readable) await clearFromPhone(store, entry.account, what);
    }
  });
  if (enabled) await exclusive(() => syncOne(entry));
  await scheduleBackgroundSync();
  return true;
}

/** After signing out: remove the account with its calendars and contacts from the phone. */
export function forgetPhoneAccount(account: MailcowAccount): Promise<void> {
  const store = phoneStore;
  if (!store) return Promise.resolve();
  return exclusive(async () => {
    const { [account.id]: _options, ...phoneSync } = usePrefsStore.getState().phoneSync;
    const { [account.id]: _status, ...phoneSyncStatus } = usePrefsStore.getState().phoneSyncStatus;
    usePrefsStore.getState().update({ phoneSync, phoneSyncStatus });
    await store.removeAccount(phoneAccountName(account));
  });
}

export async function scheduleBackgroundSync(): Promise<void> {
  if (!phoneSyncAvailable) return;
  const wanted = Object.values(usePrefsStore.getState().phoneSync).some((options) => options.calendars || options.contacts);
  const registered = await TaskManager.isTaskRegisteredAsync(TASK);
  if (wanted && !registered) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
  if (!wanted && registered) await BackgroundTask.unregisterTaskAsync(TASK);
}

if (phoneSyncAvailable) {
  TaskManager.defineTask(TASK, async () => {
    await syncPhone();
    return BackgroundTask.BackgroundTaskResult.Success;
  });
}
