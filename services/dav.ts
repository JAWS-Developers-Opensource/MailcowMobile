/** WebDAV transport shared by calendars, tasks and contacts. */

import * as Crypto from 'expo-crypto';
import { XMLParser } from 'fast-xml-parser';
import type { DavCollection, DavResource, MailcowAccount } from '../types';
import { encodeBase64Utf8 } from '../utils/bytes';

const NS =
  'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:i="http://apple.com/ns/ical/"';
const MAX_OBJECT = 2_000_000;

type Props = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  // SOGo writes line breaks as numeric entities; the default expansion limits are meant for DTDs, which are refused below.
  htmlEntities: true,
  processEntities: { enabled: true, maxTotalExpansions: Infinity, maxExpandedLength: Infinity },
  isArray: (name) => ['response', 'propstat', 'comp'].includes(name),
});

function text(value: unknown): string {
  if (value && typeof value === 'object') return text((value as Props)['#text']);
  return value === undefined || value === null ? '' : String(value);
}

/** Resolve a server-supplied href, refusing to send credentials to another origin. */
export function davUrl(href: string, base: string): string {
  if (/[\\\r\n]/.test(href)) throw new Error('Invalid DAV URL.');
  const url = new URL(href, base);
  if (url.origin !== new URL(base).origin || url.username || url.password) {
    throw new Error('DAV URL is outside the account server.');
  }
  return url.href;
}

function requireSuccess(status: number) {
  if (status === 412 || status === 409) throw new Error('This item changed on the server. Refresh before trying again.');
  if (status === 401 || status === 403) throw new Error('Permission denied for this account or collection.');
  if (status < 200 || status >= 300) throw new Error(`DAV request failed (HTTP ${status}).`);
}

function privileges(value: unknown) {
  const names = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node)) {
      names.add(key);
      walk(child);
    }
  };
  walk(value);
  const write = names.has('all') || names.has('write') || !names.size;
  return {
    canCreate: write || names.has('bind'),
    canEdit: write || names.has('write-content'),
    canDelete: write || names.has('unbind'),
  };
}

export function parseMultistatus(xml: string): { href: string; props: Props }[] {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Invalid DAV response.');
  const root = (parser.parse(xml) as Props).multistatus as Props | '' | undefined;
  if (root === undefined) throw new Error('Invalid DAV response.');
  if (!root) return [];
  return ((root.response as Props[]) ?? []).map((row) => {
    const props: Props = {};
    for (const stat of (row.propstat as Props[]) ?? []) {
      if (/^HTTP\/\S+ 2\d\d\b/.test(text(stat.status)) && stat.prop) Object.assign(props, stat.prop);
    }
    return { href: text(row.href), props };
  });
}

export class DavClient {
  constructor(
    private readonly account: MailcowAccount,
    private readonly password: string,
    private readonly service: 'caldav' | 'carddav',
  ) {}

  private request(url: string, method: string, headers: Record<string, string> = {}, body?: string) {
    return fetch(davUrl(url, this.account.davBaseUrl), {
      method,
      body,
      // SOGo sets a session cookie, which must not leak from one account to another.
      credentials: 'omit',
      headers: {
        Authorization: `Basic ${encodeBase64Utf8(`${this.account.username}:${this.password}`)}`,
        ...headers,
      },
    });
  }

  private async query(url: string, method: 'PROPFIND' | 'REPORT', body: string, depth: '0' | '1') {
    const response = await this.request(
      url,
      method,
      { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' },
      `<?xml version="1.0" encoding="utf-8"?>${body}`,
    );
    requireSuccess(response.status);
    return parseMultistatus(await response.text());
  }

  private propfind(url: string, props: string, depth: '0' | '1' = '0') {
    return this.query(url, 'PROPFIND', `<d:propfind ${NS}><d:prop>${props}</d:prop></d:propfind>`, depth);
  }

  async collections(): Promise<DavCollection[]> {
    const cal = this.service === 'caldav';
    const base = `${this.account.davBaseUrl.replace(/\/$/, '')}/`;
    const homeKey = cal ? 'calendar-home-set' : 'addressbook-home-set';
    const homeTag = `<${cal ? 'c' : 'a'}:${homeKey}/>`;
    const href = (props: Props | undefined, key: string) => text((props?.[key] as Props | undefined)?.href);
    const [root] = await this.propfind(base, `<d:current-user-principal/>${homeTag}`);
    let homeHref = href(root?.props, homeKey);
    const principalHref = href(root?.props, 'current-user-principal');
    if (!homeHref && principalHref) {
      const [principal] = await this.propfind(davUrl(principalHref, base), homeTag);
      homeHref = href(principal?.props, homeKey);
    }
    const home = homeHref ? davUrl(homeHref, base) : `${base}${cal ? 'Calendar' : 'Contacts'}/`;
    const rows = await this.propfind(
      home,
      '<d:resourcetype/><d:displayname/><d:current-user-privilege-set/>' +
        (cal ? '<i:calendar-color/><c:supported-calendar-component-set/>' : ''),
      '1',
    );
    return rows.flatMap(({ href, props }) => {
      const type = props.resourcetype;
      if (!type || typeof type !== 'object' || !((cal ? 'calendar' : 'addressbook') in type)) return [];
      const set = props['supported-calendar-component-set'] as Props | undefined;
      const color = text(props['calendar-color']);
      return [
        {
          url: davUrl(href, home).replace(/\/?$/, '/'),
          name: text(props.displayname) || decodeURIComponent(href.split('/').filter(Boolean).pop() ?? href),
          color: /^#[\da-f]{6}/i.test(color) ? color.slice(0, 7) : undefined,
          components: ((set?.comp as Props[]) ?? []).map((c) => text(c['@_name']).toUpperCase()),
          ...privileges(props['current-user-privilege-set']),
        },
      ];
    });
  }

  /** `filter` is the component filter for calendars; address books always return everything. */
  async objects(collection: DavCollection, filter = ''): Promise<DavResource[]> {
    const cal = this.service === 'caldav';
    const body = cal
      ? `<c:calendar-query ${NS}><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR">${filter}</c:comp-filter></c:filter></c:calendar-query>`
      : `<a:addressbook-query ${NS}><d:prop><d:getetag/><a:address-data/></d:prop><a:filter/></a:addressbook-query>`;
    const rows = await this.query(collection.url, 'REPORT', body, '1');
    return rows.flatMap(({ href, props }) => {
      const data = text(props[cal ? 'calendar-data' : 'address-data']);
      if (!data || data.length > MAX_OBJECT) return [];
      return [{ url: davUrl(href, collection.url), collectionUrl: collection.url, etag: text(props.getetag), data }];
    });
  }

  async create(collection: DavCollection, data: string): Promise<void> {
    const [extension, type] = this.service === 'caldav' ? ['ics', 'text/calendar'] : ['vcf', 'text/vcard'];
    const url = `${collection.url}${Crypto.randomUUID()}.${extension}`;
    const response = await this.request(
      url,
      'PUT',
      { 'Content-Type': `${type}; charset=utf-8`, 'If-None-Match': '*' },
      data,
    );
    requireSuccess(response.status);
  }

  /** Conditional write: never overwrites a version the user has not seen. */
  async update(resource: DavResource, data: string | null): Promise<void> {
    if (!/^"[^"\r\n]*"$/.test(resource.etag)) throw new Error('The server sent no version for this item, so it cannot be changed safely.');
    const type = this.service === 'caldav' ? 'text/calendar' : 'text/vcard';
    const response = await this.request(
      resource.url,
      data === null ? 'DELETE' : 'PUT',
      { 'If-Match': resource.etag, ...(data === null ? {} : { 'Content-Type': `${type}; charset=utf-8` }) },
      data ?? undefined,
    );
    requireSuccess(response.status);
  }
}
