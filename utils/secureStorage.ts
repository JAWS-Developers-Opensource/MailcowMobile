/** Accounts and passwords, kept in the OS keystore through expo-secure-store. */

import * as SecureStore from 'expo-secure-store';
import type { MailcowAccount } from '../types';

const PREFIX = 'mc_';
const IDS = `${PREFIX}ids`;
const ACTIVE = `${PREFIX}active`;

export interface StoredAccount {
  account: MailcowAccount;
  password: string;
}

async function accountIds(): Promise<string[]> {
  const stored = await SecureStore.getItemAsync(IDS);
  if (stored) return JSON.parse(stored) as string[];
  // Releases before 0.1.0 only recorded the active account.
  const active = await SecureStore.getItemAsync(ACTIVE);
  return active ? [active] : [];
}

export async function saveAccount({ account, password }: StoredAccount): Promise<void> {
  const ids = await accountIds();
  await SecureStore.setItemAsync(`${PREFIX}pwd_${account.id}`, password);
  await SecureStore.setItemAsync(`${PREFIX}acct_${account.id}`, JSON.stringify(account));
  await SecureStore.setItemAsync(IDS, JSON.stringify([...new Set([...ids, account.id])]));
}

export async function deleteAccount(id: string): Promise<void> {
  const ids = await accountIds();
  await SecureStore.setItemAsync(IDS, JSON.stringify(ids.filter((other) => other !== id)));
  await SecureStore.deleteItemAsync(`${PREFIX}pwd_${id}`);
  await SecureStore.deleteItemAsync(`${PREFIX}acct_${id}`);
}

export async function loadAccounts(): Promise<{ accounts: StoredAccount[]; activeId: string | null }> {
  const accounts: StoredAccount[] = [];
  for (const id of await accountIds()) {
    const json = await SecureStore.getItemAsync(`${PREFIX}acct_${id}`);
    const password = await SecureStore.getItemAsync(`${PREFIX}pwd_${id}`);
    if (json && password) accounts.push({ account: JSON.parse(json) as MailcowAccount, password });
  }
  return { accounts, activeId: await SecureStore.getItemAsync(ACTIVE) };
}

export async function saveActiveAccountId(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync(ACTIVE, id);
  else await SecureStore.deleteItemAsync(ACTIVE);
}
