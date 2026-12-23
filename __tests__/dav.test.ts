import { davUrl, parseMultistatus } from '../services/dav';

describe('DAV responses', () => {
  it('resolves absolute and relative hrefs on the account server only', () => {
    const base = 'https://mail.example.test/SOGo/dav/me/Calendar/';
    expect(davUrl('/SOGo/dav/me/Calendar/personal/', base)).toBe('https://mail.example.test/SOGo/dav/me/Calendar/personal/');
    expect(davUrl('a.ics', base)).toBe(`${base}a.ics`);
    expect(() => davUrl('https://evil.test/x', base)).toThrow(/outside/);
    expect(() => davUrl('//evil.test/x', base)).toThrow(/outside/);
  });

  it('keeps successful properties, entities and quoted ETags', () => {
    const xml =
      '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:" xmlns:C="c"><D:response><D:href>/a%20b.ics</D:href>' +
      '<D:propstat><D:prop><D:getetag>&quot;1&quot;</D:getetag><C:calendar-data>A&amp;B&#13;\nC</C:calendar-data></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>' +
      '<D:propstat><D:prop><D:displayname>no</D:displayname></D:prop><D:status>HTTP/1.1 404 Not Found</D:status></D:propstat></D:response></D:multistatus>';
    expect(parseMultistatus(xml)).toEqual([{ href: '/a%20b.ics', props: { getetag: '"1"', 'calendar-data': 'A&B\r\nC' } }]);
  });

  it('accepts large calendars full of entities and refuses DTDs', () => {
    const data = 'X&#13;\n'.repeat(60_000);
    const xml = `<multistatus><response><href>/a</href><propstat><prop><d>${data}</d></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`;
    expect(String(parseMultistatus(xml)[0].props.d)).toHaveLength(60_000 * 3 - 1);
    expect(() => parseMultistatus('<!DOCTYPE x [<!ENTITY a "b">]><multistatus/>')).toThrow();
    expect(() => parseMultistatus('<html></html>')).toThrow();
  });
});
