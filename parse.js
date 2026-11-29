// Fonctions pures de lecture des titres et des ISBN (sans DOM) : testées par test.mjs
export const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// « One Piece - Édition originale - Tome 113 », « My Hero Academia T30 », « Kingdom 12 » → [série, numéro]
export function splitTitle(title) {
  const m = title.match(/^(.*?)\s*[-–:,.]?\s*(?:(?:[ée]dition originale|nouvelle [ée]dition)\s*[-–]\s*)?\b(?:tome|t\.?|vol\.?|volume)\s*(\d+)\s*$/iu)
    ?? title.match(/^(.*?)\s+(\d+)$/u);
  return m ? [m[1], m[2]] : [title, undefined];
}

// « Frieren Tome 12 . Edition collector », « One Piece - Edition originale - Tome 113 » → [série, numéro]
export function gbTitle(v) {
  if (/\bchapitre\s*\d/iu.test(v.title ?? '')) return [null, null]; // chapitres numériques à l'unité, pas des tomes
  let [title, n] = splitTitle((v.title ?? '').replace(/\s*[-–.,]\s*[ée]dition (?:collector|limitée|spéciale|prestige)\b.*$/iu, ''));
  n ??= v.subtitle?.match(/\b(?:tome|t\.?|vol\.?|volume)\s*(\d+)/iu)?.[1];
  return [title.replace(/\s*[-–]?\s*(?:[ée]dition originale|nouvelle [ée]dition)\s*$/iu, '').trim(), n ? +n : null];
}

// les tomes d'avant 2007 ont un ISBN à 10 chiffres : on le convertit pour qu'il corresponde au code-barres (EAN-13)
export function isbn13(raw) {
  const d = raw.replace(/[^0-9X]/gi, '');
  if (/^97[89]\d{10}$/.test(d)) return d;
  if (!/^\d{9}[\dX]$/i.test(d)) return null;
  const base = '978' + d.slice(0, 9);
  const sum = [...base].reduce((s, c, i) => s + c * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (sum % 10)) % 10);
}

// [9,10,11,12,15] → « T9–T12, T15 » (au-delà de 4 plages : « … »)
export function tomeRanges(ns, max = 4) {
  const r = [];
  for (const n of ns) { const last = r.at(-1); if (last && n === last[1] + 1) last[1] = n; else r.push([n, n]); }
  const txt = r.map(([a, b]) => (a === b ? `T${a}` : `T${a}–T${b}`));
  return txt.slice(0, max).join(', ') + (txt.length > max ? '…' : '');
}
