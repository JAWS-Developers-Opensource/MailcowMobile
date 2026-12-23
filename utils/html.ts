/** Untrusted message HTML. Same allowlist as the desktop client: formatting tags, no attributes, no resources. */

import { Parser } from 'htmlparser2';
import type { Theme } from '../constants/Colors';

const ALLOWED = new Set(
  ('p br div span b strong i em u s strike ul ol li blockquote pre code hr h1 h2 h3 h4 h5 h6 ' +
    'table thead tbody tr th td sub sup').split(' '),
);
const VOID = new Set(['br', 'hr']);
const DROPPED = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'iframe', 'object', 'svg', 'math', 'textarea', 'select']);
const BLOCK = new Set('p div li blockquote pre tr h1 h2 h3 h4 h5 h6 table hr br'.split(' '));

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Rebuild the document from parse events, so nothing from the source is copied verbatim. */
export function sanitizeHtml(html: string): string {
  let out = '';
  let dropped = 0;
  const parser = new Parser(
    {
      onopentagname(name) {
        if (DROPPED.has(name)) dropped++;
        else if (!dropped && ALLOWED.has(name)) out += `<${name}>`;
      },
      ontext(text) {
        if (!dropped) out += escapeHtml(text);
      },
      onclosetag(name) {
        if (DROPPED.has(name)) dropped = Math.max(0, dropped - 1);
        else if (!dropped && ALLOWED.has(name) && !VOID.has(name)) out += `</${name}>`;
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return out;
}

export function htmlToText(html: string): string {
  let out = '';
  let dropped = 0;
  const parser = new Parser({
    onopentagname(name) {
      if (DROPPED.has(name)) dropped++;
      else if (name === 'li') out += '\n• ';
      else if (BLOCK.has(name)) out += '\n';
      else if (name === 'td' || name === 'th') out += ' ';
    },
    ontext(text) {
      if (!dropped) out += text.replace(/\s+/g, ' ');
    },
    onclosetag(name) {
      if (DROPPED.has(name)) dropped = Math.max(0, dropped - 1);
      else if (name === 'p' || /^h\d$/.test(name)) out += '\n';
    },
  });
  parser.end(html);
  return out.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function readerDocument(html: string, colors: Theme): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html{background:${colors.surface};color:${colors.text}}
body{margin:0;padding:16px 18px 32px;font:16px/1.55 -apple-system,Roboto,sans-serif;overflow-wrap:anywhere}
blockquote{margin:12px 0;padding-left:12px;border-left:3px solid ${colors.line};color:${colors.text2}}
pre{white-space:pre-wrap}table{border-collapse:collapse;max-width:100%}td,th{padding:4px 6px 4px 0;vertical-align:top;text-align:left}
hr{border:0;border-top:1px solid ${colors.line}}
</style></head><body>${sanitizeHtml(html)}</body></html>`;
}
