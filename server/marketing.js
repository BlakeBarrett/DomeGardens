// Server-side rendering of the marketing page in the requested language.
// ?lang=es / ?lang=pt (or an Accept-Language preference, with no param) ships
// <html lang="…"> with localized title/description/OG and text in every
// data-i18n element — crawlers, link previews, and no-JS visitors get the
// language they asked for. The client toggle stays as progressive
// enhancement; hreflang stays honest because ?lang=… really is that language.
//
// The dictionary lives in shared/i18n-dict.js (pure data, node-importable);
// the swap is a careful regex over the elements this repo controls.

import { DICT } from '../shared/i18n-dict.js';
import { buildMarketingJsonLd } from '../shared/marketing-jsonld.js';

export function supportedLangs() {
  return Object.keys(DICT);
}

/** Pick the language for a request: ?lang= param wins, then Accept-Language. */
export function pickLang(url, headers = {}) {
  const param = url.searchParams.get('lang');
  if (param && DICT[param]) return param;
  const accept = String(headers['accept-language'] || '');
  for (const part of accept.split(',')) {
    const code = part.split(';')[0].trim().toLowerCase();
    if (code.startsWith('es')) return 'es';
    if (code.startsWith('pt')) return 'pt';
    if (code.startsWith('en')) return 'en';
  }
  return 'en';
}

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Translate every data-i18n element (and title/desc/OG) in the HTML. */
export function renderMarketing(html, lang = 'en') {
  const dict = DICT[lang] || DICT.en;
  const t = (key) => dict[key] ?? DICT.en[key] ?? '';

  let out = html;
  // <html lang>
  out = out.replace(/<html lang="en">/, `<html lang="${lang}">`);
  // <title>
  out = out.replace(/<title>[^<]*<\/title>/, `<title>${esc(t('marketing.title'))}</title>`);
  // meta description
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${esc(t('marketing.desc'))}" />`
  );
  // OG + twitter title/description
  out = out.replace(
    /(<meta\s+property="og:title"\s+content=")[^"]*(")/,
    `$1${esc(t('marketing.title'))}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:description"\s+content=")[^"]*(")/,
    `$1${esc(t('marketing.desc'))}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/,
    `$1${esc(t('marketing.title'))}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/,
    `$1${esc(t('marketing.desc'))}$2`
  );
  // OpenGraph locale follows the page language; the alternate always offers
  // English. Rebuild both tags so es and pt each get an honest pair.
  if (lang !== 'en') {
    const OG_LOCALE = { es: 'es_ES', pt: 'pt_BR' };
    const locale = OG_LOCALE[lang] || 'en_US';
    out = out.replace(/[ \t]*<meta\s+property="og:locale(:alternate)?"\s+content="[^"]*"\s*\/>/g, '');
    out = out.replace(
      '</head>',
      `  <meta property="og:locale" content="${locale}" />\n  <meta property="og:locale:alternate" content="en_US" />\n</head>`
    );
  }
  // data-i18n: replace the element's inner text.
  out = out.replace(
    /(<[a-zA-Z][^>]*\sdata-i18n="([^"]+)"[^>]*>)([\s\S]*?)(<\/[a-zA-Z][^>]*>)/g,
    (m, open, key, _inner, close) => `${open}${esc(t(key))}${close}`
  );
  // data-i18n-title: title + aria-label (the language group's label).
  out = out.replace(
    /(<[a-zA-Z][^>]*\sdata-i18n-title="([^"]+)"[^>]*>)/g,
    (m, tag, key) =>
      tag
        .replace(/\stitle="[^"]*"/, ` title="${esc(t(key))}"`)
        .replace(/ aria-label="[^"]*"/, ` aria-label="${esc(t(key))}"`)
  );
  // data-i18n-ph: placeholder attributes.
  out = out.replace(
    /(<[a-zA-Z][^>]*\sdata-i18n-ph="([^"]+)"[^>]*>)/g,
    (m, tag, key) => tag.replace(/placeholder="[^"]*"/, `placeholder="${esc(t(key))}"`)
  );
  // JSON-LD: rebuild from the dictionary so structured data matches the
  // page's language (game description + FAQ), not just the meta tags.
  out = out.replace(
    /(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (_, open, close) => `${open}\n${JSON.stringify(buildMarketingJsonLd(t), null, 2)}\n${close}`
  );
  return out;
}