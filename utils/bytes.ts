/**
 * "Binary strings" hold one byte per character (0-255). IMAP and MIME are byte
 * protocols: text may only be decoded once its charset is known.
 */

const CHUNK = 0x2000;

export function bytesToBinary(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return parts.join('');
}

export function binaryToBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i) & 0xff;
  return bytes;
}

export function utf8ToBinary(text: string): string {
  return bytesToBinary(new TextEncoder().encode(text));
}

// Windows-1252 characters that differ from Latin-1 (0x80-0x9f).
const CP1252 =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
  '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';

function decodeWestern(binary: string, latin9: boolean): string {
  const text = binary.replace(/[\u0080-\u009f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
  return latin9 ? text.replace(/\u00a4/g, '\u20ac') : text;
}

/** Decode a binary string. Unknown charsets fall back to Windows-1252 instead of failing. */
export function decodeCharset(binary: string, charset = 'utf-8'): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(binary) && !/^(iso-2022|utf-7|utf-16|hz)/i.test(charset)) return binary;
  const label = charset.trim().toLowerCase().replace(/^"|"$/g, '');
  if (label === '' || label === 'utf-8' || label === 'utf8' || label === 'us-ascii') {
    return new TextDecoder('utf-8').decode(binaryToBytes(binary));
  }
  if (/^(iso-8859-1|latin1|windows-1252|cp1252)$/.test(label)) return decodeWestern(binary, false);
  if (label === 'iso-8859-15') return decodeWestern(binary, true);
  try {
    return new TextDecoder(label).decode(binaryToBytes(binary));
  } catch {
    return decodeWestern(binary, false);
  }
}

export function encodeBase64Utf8(text: string): string {
  return btoa(utf8ToBinary(text));
}

/** Decode base64 leniently: mail bodies contain line breaks and occasionally stray characters. */
export function decodeBase64(value: string): string {
  let clean = value.replace(/[^A-Za-z0-9+/]/g, '');
  if (clean.length % 4 === 1) clean = clean.slice(0, -1);
  return atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
}
