// Mes Mangas : collection locale + nouveautés via le catalogue de la BnF (API SRU, UNIMARC),
// avec Google Books en secours quand la BnF ne répond pas (clé saisie dans le menu ⋮).
import { norm, splitTitle, gbTitle, isbn13, tomeRanges } from './parse.js';
import { mergeCollections, adopt } from './merge.js';
const $ = (s) => document.querySelector(s);
// données d'essai (test break-ui) : seulement sur l'ordinateur (localhost), avec ?data=demo|worst|empty|one|huge,
// dans une clé à part : la vraie collection n'est ni lue ni modifiée, et rien n'est synchronisé ni cherché en ligne
const DEV_DATA = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('data');
const KEY = DEV_DATA ? 'mangas-dev' : 'mangas-v1';
if (DEV_DATA) (await import('./dev-fixtures.js')).install(DEV_DATA, KEY);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// formateurs créés une fois : toLocaleDateString en recrée un à chaque appel (des milliers par affichage, 150 ms pour 300 séries)
const NUM = new Intl.NumberFormat('fr-FR'), ISO_DAY = new Intl.DateTimeFormat('sv-SE'), SHORT_DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const today = () => ISO_DAY.format(new Date()); // AAAA-MM-JJ à l'heure du téléphone (toISOString = heure de Londres)
const fmtDate = (d) => SHORT_DAY.format(new Date(d + 'T12:00'));
// Couvertures d'un tome, par ordre de préférence. BnF = grande image (≈ 700 Ko), Google Books = vignette légère,
// Open Library = dernier recours par ISBN. light : vignette d'abord (étagère, listes).
const bnfCover = (v) => v.ark ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${encodeURIComponent(v.ark)}&couverture=1` : '';
const olCover = (v) => /^\d{13}$/.test(v.isbn ?? '') ? `https://covers.openlibrary.org/b/isbn/${v.isbn}-M.jpg?default=false` : '';
const covers = (v, light = false) => (light ? [v.img, olCover(v), bnfCover(v)] : [bnfCover(v), v.img, olCover(v)]).filter(Boolean);

let db = load();
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY)) ?? { series: [], lastCheck: 0 };
    for (const s of data.series) s.vols = s.vols.filter((v) => v.n >= 1); // « tome 0 » créé par l'ancien bouton ✕
    return data;
  } catch { return { series: [], lastCheck: 0 }; }
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); render(); ghLater(); }
const validBackup = (d) => Array.isArray(d?.series) && d.series.every((s) => s?.key && s.title && Array.isArray(s.vols));

// ---------- BnF ----------
const SRU = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcxchange';

// pages = nombre max de pages de 200 notices (la recherche libre se contente de la première)
async function sru(query, max = 200, pages = 5) {
  const out = [];
  for (let start = 1; ; start += max) {
    const r = await fetch(`${SRU}&maximumRecords=${max}&startRecord=${start}&query=${encodeURIComponent(query)}`).catch(() => null);
    if (!r?.ok) throw new Error('La BnF ne répond pas, réessaie plus tard.');
    const xml = new DOMParser().parseFromString(await r.text(), 'application/xml');
    const total = +(xml.getElementsByTagNameNS('*', 'numberOfRecords')[0]?.textContent ?? 0);
    // les notices UNIMARC sont les <record> qui ne contiennent pas d'autre <record>
    for (const rec of xml.getElementsByTagNameNS('*', 'record')) {
      if (!rec.getElementsByTagNameNS('*', 'record').length) out.push(parse(rec));
    }
    if (start + max > total || start + max > pages * max) return out.filter(Boolean);
  }
}

function parse(rec) {
  const f = {};
  for (const df of rec.getElementsByTagNameNS('*', 'datafield')) {
    const tag = df.getAttribute('tag');
    if (f[tag]) continue;
    f[tag] = {};
    for (const sf of df.children) f[tag][sf.getAttribute('code')] ??= sf.textContent.trim();
  }
  const g = (t, c) => f[t]?.[c] ?? '';
  const isbn = isbn13(g('073', 'a') || g('010', 'a'));
  if (!isbn) return null;
  if (g('101', 'a') && g('101', 'a') !== 'fre') return null;

  // 461 = lien vers la série (t = titre, v = numéro) : présent quand 200a est le titre du tome (« Droit devant !! »)
  const link = g('461', 't');
  let title = link || g('200', 'a');
  let n = (link ? g('461', 'v') : g('200', 'h')).match(/\d+/)?.[0];
  if (!n && !link) [title, n] = splitTitle(title);
  title = title.replace(/\s*[-–]\s*(?:[ée]dition originale|nouvelle [ée]dition)\s*$/iu, '').trim();

  const pub = g('210', 'c') || g('214', 'c');
  if (NOVEL.test(pub)) return null;
  const announced = (g('210', 'd') || g('214', 'd')).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const rec801 = g('801', 'c').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const ark = [...rec.getElementsByTagNameNS('*', 'controlfield')].map((c) => c.textContent.match(/ark:\/12148\/\w+/)?.[0]).find(Boolean);
  return {
    title, pub, n: n ? +n : null, isbn, ark,
    key: norm(title) + '|' + norm(pub).split(' ')[0],
    date: announced ? `${announced[3]}-${announced[2]}-${announced[1]}` : rec801,
    exact: !!announced,
  };
}


// ---------- Google Books (secours) ----------
const GB = 'https://www.googleapis.com/books/v1/volumes';
const gbKey = () => { try { return localStorage.getItem('gb-key') ?? ''; } catch { return ''; } };
const gbSeriesQuery = (s) => `intitle:"${clean(s.title)}"` + (s.pub ? ` inpublisher:"${clean(s.pub)}"` : '');

// Google Books est capricieux : 20 résultats même si on en demande 40, éditeur parfois absent,
// et orderBy=newest renvoie parfois une liste vide (donc pas de tri, on parcourt les pages).
// renvoie les volumeInfo bruts (les couvertures en ont besoin même sans ISBN)
async function gbRaw(q, pages = 1) {
  const out = [];
  for (let i = 0, start = 0; i < pages; i++) {
    const r = await fetch(`${GB}?q=${encodeURIComponent(q)}&maxResults=40&startIndex=${start}&printType=books&langRestrict=fr`
      + `&key=${encodeURIComponent(gbKey())}`).catch(() => null);
    if (!r?.ok) {
      throw new Error(r?.status === 400 || r?.status === 403
        ? 'Clé Google Books refusée : vérifie-la dans le menu ⋮.'
        : 'Ni la BnF ni Google Books ne répondent, réessaie plus tard.');
    }
    const items = (await r.json()).items ?? [];
    out.push(...items.map((it) => it.volumeInfo ?? {}));
    if (!items.length) break;
    start += items.length;
  }
  return out;
}
const gb = async (q, pages = 1) => (await gbRaw(q, pages)).map(gbParse).filter(Boolean);
// éditions françaises, hors romans : « Pika Roman » et « Pika » commencent pareil, mais Bakemonogatari roman ≠ manga
const NOVEL = /\b(?:roman|novel)\b/i;
const gbMangaFr = (v) => (!v.language || v.language === 'fr') && !NOVEL.test(v.publisher ?? '');
const gbImg = (v) => v.imageLinks?.thumbnail?.replace(/^http:/, 'https:').replace('&edge=curl', '');


function gbParse(v) {
  const ids = Object.fromEntries((v.industryIdentifiers ?? []).map((i) => [i.type, i.identifier]));
  const isbn = isbn13(ids.ISBN_13 ?? ids.ISBN_10 ?? '');
  if (!isbn || !gbMangaFr(v)) return null;
  const [title, n] = gbTitle(v);
  if (title === null) return null;
  const pub = v.publisher ?? '';
  const full = /^\d{4}-\d{2}-\d{2}$/.test(v.publishedDate ?? '');
  return {
    title, pub, n, isbn, ark: null,
    img: gbImg(v),
    key: norm(title) + '|' + norm(pub).split(' ')[0],
    date: full ? v.publishedDate : null,
    exact: full,
  };
}

// BnF d'abord ; si elle ne répond pas et qu'une clé est enregistrée, Google Books.
let usedGoogle = false;
async function fetchRecs(bnfQuery, gbQuery, { pages = 5, gbPages = 12 } = {}) {
  try { return await sru(bnfQuery, 200, pages); }
  catch (e) {
    if (!gbKey()) throw e;
    usedGoogle = true;
    return fillPub(await gb(gbQuery, gbPages));
  }
}

// notice sans éditeur : on reprend celui d'une notice de même titre qui en a un
function fillPub(recs) {
  const pubs = new Map(recs.filter((r) => r.pub).map((r) => [norm(r.title), r.pub]));
  for (const r of recs) {
    if (!r.pub && pubs.has(norm(r.title))) { r.pub = pubs.get(norm(r.title)); r.key = norm(r.title) + '|' + norm(r.pub).split(' ')[0]; }
  }
  return recs;
}


const clean = (q) => q.replace(/["\\]/g, ' ').trim();
const seriesQuery = (s) => `bib.title all "${clean(s.title)}" and bib.publisher all "${clean(s.key.split('|')[1])}"`;

// fusionne des notices BnF dans les tomes d'une série
function merge(s, recs, markNew) {
  // notice sans éditeur (Google Books) : on la rattache par le titre seul
  const own = recs.filter((r) => r.key === s.key || (!r.pub && norm(r.title) === s.key.split('|')[0]));
  const numbered = own.some((r) => r.n);
  let added = 0;
  for (const r of own) {
    const n = r.n ?? (numbered ? null : 1); // one-shot sans numéro = tome 1
    if (!n) continue;
    const v = s.vols.find((x) => x.n === n);
    if (!v) {
      s.vols.push({ n, isbn: r.isbn, ark: r.ark, img: r.img, date: r.date, exact: r.exact, owned: false, isNew: markNew });
      added++;
    } else {
      v.isbn ||= r.isbn; v.ark ||= r.ark; v.img ||= r.img;
      if (r.exact && (!v.exact || v.manual)) Object.assign(v, { date: r.date, exact: true, manual: false });
      else if (!v.exact && !v.manual && r.date && (!v.date || r.date < v.date)) v.date = r.date;
    }
  }
  // tome absent du catalogue (ex. One Piece T13) : on le garde dans la grille pour pouvoir le cocher
  const max = Math.max(0, ...s.vols.map((v) => v.n));
  for (let n = 1; n < max; n++) if (!s.vols.some((v) => v.n === n)) s.vols.push({ n, owned: false });
  s.vols.sort((a, b) => a.n - b.n);
  return added;
}

// sample = un résultat de recherche (avec les tomes déjà trouvés) ou une notice scannée.
// Si la BnF ne répond pas pour la liste complète, on garde ce qu'on a : « Actualiser » complétera plus tard.
async function addSeries(sample) {
  let s = db.series.find((x) => x.key === sample.key);
  if (!s) {
    s = { key: sample.key, title: sample.title, pub: sample.pub, vols: structuredClone(sample.vols ?? []), checked: today() };
    if (!sample.vols) merge(s, [sample], false);
    try { merge(s, await fetchRecs(seriesQuery(s), gbSeriesQuery(s)), false); }
    catch { s.partial = true; }
    db.series.push(s);
    db.series.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    navigator.storage?.persist?.();
    save();
    fetchCovers(s).then((n) => n && save()); // en arrière-plan : la fiche s'ouvre sans attendre
  }
  return s;
}

// Vignettes Google Books pour tous les tomes. Une recherche libre sur le titre trouve les éditions qui ont
// une image (souvent numériques, même couverture) ; « intitle + inpublisher » renvoie surtout des fiches sans image.
// D'abord la série en bloc (6 pages), puis « titre tome N » pour les tomes encore sans image (maxSingle requêtes max).
async function fetchCovers(s, maxSingle = 30) {
  if (!gbKey()) return 0;
  let found = 0;
  const name = s.key.split('|')[0];
  const numOf = (v) => { const [t, n] = gbTitle(v); return gbMangaFr(v) && t !== null && n && norm(t) === name ? n : null; };
  const give = (n, img) => {
    const v = s.vols.find((x) => x.n === n);
    if (v && !v.img && img) { v.img = img; found++; }
  };
  if (s.vols.every((v) => v.img)) { s.coversAt = today(); return 0; } // rien à chercher : pas de requête gaspillée
  try {
    for (const v of await gbRaw(clean(s.title), 6)) give(numOf(v), gbImg(v));
    for (const vol of s.vols.filter((x) => !x.img).slice(0, maxSingle)) {
      const hit = (await gbRaw(`${clean(s.title)} tome ${vol.n}`, 1)).find((v) => numOf(v) === vol.n && gbImg(v));
      if (hit) give(vol.n, gbImg(hit));
    }
    s.coversAt = today(); // seulement si la recherche est allée au bout
  } catch { /* quota du jour atteint ou réseau : la série sera reprise au prochain lancement */ }
  return found;
}

// au lancement : complète les couvertures des séries jamais traitées ou traitées il y a plus de 30 jours
async function fillMissingCovers() {
  const month = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  for (const s of db.series.filter((x) => !x.coversAt || x.coversAt < month)) {
    if (await fetchCovers(s)) save(); else localStorage.setItem(KEY, JSON.stringify(db));
    if (s.coversAt !== today()) break; // Google ne répond plus (quota du jour) : inutile d'enchaîner les séries suivantes
  }
}

let checkStatus = ''; // « Vérification 3/26… » pendant la vérification, affiché à la place de la date
async function checkNew() {
  const btn = $('#check-btn');
  btn.disabled = true;
  btn.classList.add('spinning');
  db.lastTry = Date.now(); // même ratée, une tentative attend 12 h avant la suivante automatique
  let found = 0;
  try {
    for (const [i, s] of db.series.entries()) {
      checkStatus = `Vérification ${i + 1}/${db.series.length}…`;
      $('#last-check').textContent = checkStatus;
      const since = new Date(Date.parse(s.checked) - 3 * 864e5).toISOString().slice(0, 10).replaceAll('-', '');
      // série ajoutée pendant une panne BnF : on recharge tout, sinon la vérification incrémentale raterait les anciens tomes
      if (s.partial) { merge(s, await fetchRecs(seriesQuery(s), gbSeriesQuery(s)), false); delete s.partial; }
      else {
        found += merge(s, await fetchRecs(`${seriesQuery(s)} and bib.lastmodificationdate > "${since}"`, gbSeriesQuery(s)), true);
      }
      s.checked = today();
      save(); // garde la progression si la BnF lâche en cours de route
    }
    db.lastCheck = Date.now();
    save();
    toast(found ? `${found} nouveau(x) tome(s) trouvé(s) !` : 'Pas de nouveau tome pour le moment.');
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
    btn.classList.remove('spinning');
    checkStatus = '';
    render();
  }
}

// ---------- Rendu ----------
const svg = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  back: '<path d="m15 18-6-6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
};
const VIEWS = ['collection', 'releases', 'add'];
const hue = (t) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const tint = (t, l = 30) => `hsl(${hue(t)} 42% ${l}%)`;
const ownedCount = (s) => s.vols.filter((v) => v.owned).length;
const plural = (n, w) => `${NUM.format(n)} ${w}${n > 1 ? 's' : ''}`; // « 1 tome », « 4 000 tomes »
const isSoon = (v) => !v.owned && v.date >= today();
const missingOf = (s) => s.vols.filter((v) => !v.owned && !(v.date >= today()));
const longDate = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const relDate = (v) => v.date
  ? (v.date >= today() ? 'Sortie le ' : v.exact ? 'Sorti le ' : 'Enregistré le ') + fmtDate(v.date) + (v.manual ? ' · date saisie' : '')
  : 'Date inconnue';

// couverture : les premiers tomes un par un (toutes n'existent pas), puis n'importe quel tome qui a une vignette,
// puis les derniers (les plus récents ont presque toujours une image BnF) ; sinon un aplat de couleur avec le titre
function coverHtml(title, vols, cls = '') {
  const known = vols.filter((v) => v.ark || v.img || v.isbn);
  const pick = [...known.slice(0, 3), ...known.filter((v) => v.img).slice(0, 2), ...known.slice(-2).reverse()];
  const arts = [...new Set(pick.flatMap((v) => covers(v, cls !== 'lg')))].slice(0, 10); // grande image BnF seulement en haut de la fiche
  return `<span class="cover ${cls}" style="--tint:${tint(title)}"><span class="cover-title">${esc(title)}</span>`
    + (arts.length ? `<img src="${esc(arts[0])}" data-alt="${esc(arts.slice(1).join(' '))}" alt="" loading="lazy">` : '')
    + '</span>';
}


// recherche dans la collection : masque les séries dont le titre ou l'éditeur ne correspond pas
function filterCollection() {
  const q = norm($('#collection-q').value);
  let shown = 0;
  for (const li of $('#series-grid').children) {
    const hit = li.dataset.q ? li.dataset.q.includes(q) : !q; // la case « Ajouter » disparaît pendant une recherche
    li.hidden = !hit;
    if (hit && li.dataset.q) shown++;
  }
  $('#filter-empty').hidden = !q || shown > 0;
}
$('#collection-q').addEventListener('input', filterCollection);
$('#collection-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); }); // ferme le clavier

// ---------- Sorties : onglets À paraître / Nouveaux / À acheter ----------
const missingGroups = () => db.series.map((s) => ({ s, miss: missingOf(s) })).filter((g) => g.miss.length)
  .sort((a, b) => a.miss.length - b.miss.length || a.s.title.localeCompare(b.s.title, 'fr'));

const RTABS = ['soon', 'new', 'buy'];
let rtab = (() => { try { return localStorage.getItem('rtab'); } catch { return null; } })();
function setRtab(name) {
  rtab = name;
  try { localStorage.setItem('rtab', name); } catch {}
  for (const b of document.querySelectorAll('[data-rtab]')) b.setAttribute('aria-selected', b.dataset.rtab === name);
  for (const t of RTABS) $(`#rtab-${t}`).hidden = t !== name;
  $('.segmented').style.setProperty('--i', RTABS.indexOf(name));
  $('#share-btn').hidden = name !== 'buy' || $('#n-buy').textContent === '0';
}
document.querySelector('.segmented').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rtab]');
  if (b) setRtab(b.dataset.rtab);
});

// « Partager la liste » : feuille de partage d'Android (SMS, mail…), sinon copie dans le presse-papiers
$('#share-btn').addEventListener('click', async () => {
  const text = 'Mangas à acheter :\n' + missingGroups()
    .map(({ s, miss }) => `• ${s.title}${s.pub ? ` (${s.pub})` : ''} : ${tomeRanges(miss.map((v) => v.n), Infinity)}`).join('\n');
  try {
    if (navigator.share) await navigator.share({ title: 'Mangas à acheter', text });
    else { await navigator.clipboard.writeText(text); toast('Liste copiée : colle-la où tu veux'); }
  } catch (err) {
    if (err.name !== 'AbortError') toast('Impossible de partager la liste.');
  }
});

// remplace seulement les éléments dont le HTML a changé : les autres (et leurs images déjà chargées) restent en place.
// Tout réécrire à chaque enregistrement faisait recharger et clignoter les couvertures.
function patchList(el, items) {
  // éléments existants réutilisables, retrouvés par leur HTML : un élément qui change seulement de place est déplacé,
  // pas reconstruit (la liste d'achats se retrie à chaque tome coché : tout refaire prenait 150 ms pour 300 séries)
  const wanted = new Set(items), pool = new Map();
  for (const c of [...el.children]) {
    if (!wanted.has(c._html)) c.remove();
    else if (pool.has(c._html)) pool.get(c._html).push(c);
    else pool.set(c._html, [c]);
  }
  const tpl = document.createElement('template');
  items.forEach((html, i) => {
    let node = pool.get(html)?.shift();
    if (!node) {
      tpl.innerHTML = html;
      node = tpl.content.firstElementChild;
      node._html = html;
    }
    if (el.children[i] !== node) el.insertBefore(node, el.children[i] ?? null);
  });
  while (el.children.length > items.length) el.lastElementChild.remove();
}
const orElse = (items, empty) => items.length ? items : [`<li class="muted">${empty}</li>`];

let firstRender = true;
function render() {
  const total = db.series.reduce((n, s) => n + ownedCount(s), 0);
  $('#collection-sub').textContent = db.series.length ? `${plural(db.series.length, 'série')} · ${plural(total, 'tome')}` : '';

  const grid = $('#series-grid');
  patchList(grid, [...db.series.map((s, i) => {
    const o = ownedCount(s), n = s.vols.length;
    return `<li style="--i:${i}" data-q="${esc(norm(`${s.title} ${s.pub}`))}"><button type="button" class="tile" data-open="${esc(s.key)}" aria-label="${esc(s.title)}, ${plural(o, 'tome')} sur ${n}">
      ${coverHtml(s.title, s.vols)}
      ${s.vols.some((v) => v.isNew && !v.owned) ? '<span class="badge-new">Nouveau</span>' : ''}
      <span class="bar"><span style="transform:scaleX(${n ? o / n : 0})"></span></span>
      <span class="tile-count">${o} / ${n}</span>
    </button></li>`;
  }), `<li style="--i:${db.series.length}"><button type="button" class="tile-add" data-view="add">${svg(ICON.plus, 24)}Ajouter</button></li>`]);
  if (firstRender && db.series.length) {
    grid.classList.add('enter');
    setTimeout(() => grid.classList.remove('enter'), 300 + db.series.length * 40 + 100);
  }
  firstRender = false;
  $('#collection-empty').hidden = db.series.length > 0;
  $('#collection-search').hidden = db.series.length < 2;
  filterCollection();

  const all = db.series.flatMap((s) => s.vols.map((v) => ({ s, v })));
  const upcoming = all.filter(({ v }) => isSoon(v)).sort((a, b) => a.v.date.localeCompare(b.v.date));
  const fresh = all.filter(({ v }) => !v.owned && v.isNew && !(v.date >= today()));

  const banner = $('#next-banner');
  const next = upcoming[0];
  banner.hidden = !next;
  if (next) {
    const d = new Date(next.v.date + 'T12:00');
    banner.dataset.open = next.s.key;
    banner.innerHTML = `<span class="date-block"><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''))}</small></span>
      <span class="banner-txt"><span class="eyebrow">Prochaine sortie</span><b>${esc(next.s.title)} · tome ${next.v.n}</b></span>${svg(ICON.chevron)}`;
  }

  const relItem = ({ s, v }) => `<li class="rel">
      <button type="button" class="rel-open" data-tome="${esc(s.key)}|${v.n}">${coverHtml(s.title, [v], 'sm')}
        <span class="rel-txt"><b>${esc(s.title)} · T${v.n}</b><small>${relDate(v)}</small></span></button>
      <button type="button" class="btn btn-small" data-own="${esc(s.key)}|${v.n}">Je l'ai</button></li>`;
  patchList($('#upcoming-list'), orElse(upcoming.map(relItem), 'Aucune date annoncée. Touche ↻ pour vérifier, ou saisis une date dans la fiche d\'une série.'));
  patchList($('#new-list'), orElse(fresh.map(relItem), 'Rien de nouveau depuis la dernière vérification.'));
  $('#new-dot').hidden = !fresh.length && !upcoming.length;

  // liste d'achats : une carte par série (les plus proches d'être complètes d'abord), une case par tome manquant
  const gaps = missingGroups();
  const ring = (o, t) => {
    const C = 2 * Math.PI * 15;
    return `<svg class="ring" width="34" height="34" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/>`
      + `<circle class="ring-fill" cx="18" cy="18" r="15" stroke-dasharray="${(t ? o / t : 0) * C} ${C}" transform="rotate(-90 18 18)"/></svg>`;
  };
  patchList($('#buy-list'), orElse(gaps.map(({ s, miss }) => {
    const o = ownedCount(s), id = (v) => `${esc(s.key)}|${v.n}`;
    return `<li class="buy-card">
      <button type="button" class="buy-head" data-open="${esc(s.key)}">${coverHtml(s.title, miss.slice(0, 1), 'xs')}
        <span class="rel-txt"><b>${esc(s.title)}</b><small>${o}/${s.vols.length} · il en manque ${miss.length}</small></span>${ring(o, s.vols.length)}</button>
      ${miss.slice(0, 6).map((v) => `<div class="buy-row">
        <button type="button" class="buy-check" data-buy="${id(v)}" aria-label="J'ai acheté ${esc(s.title)} tome ${v.n}"><span>${svg(CHECK, 14)}</span></button>
        <button type="button" class="buy-open" data-tome="${id(v)}"><b>T${v.n}</b><small>${relDate(v)}</small>${svg(ICON.chevron, 18)}</button>
      </div>`).join('')}
      ${miss.length > 6 ? `<button type="button" class="buy-more" data-open="${esc(s.key)}">Voir les ${miss.length - 6} autres tomes</button>` : ''}
    </li>`;
  }), db.series.length ? 'Aucun tome manquant, bravo !' : 'Ajoute une série pour voir ici les tomes qui te manquent.'));

  const missTotal = gaps.reduce((n, g) => n + g.miss.length, 0);
  $('#n-soon').textContent = NUM.format(upcoming.length);
  $('#n-new').textContent = NUM.format(fresh.length);
  $('#n-buy').textContent = NUM.format(missTotal);
  $('#share-btn').hidden = rtab !== 'buy' || !missTotal;
  $('#last-check').textContent = checkStatus || (db.lastCheck ? `Vérifié le ${new Date(db.lastCheck).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Jamais vérifié');
}

// ---------- Fiche série ----------
const volLabel = (v) => `Tome ${v.n}, ${v.owned ? 'possédé' : isSoon(v) ? 'à paraître' : 'manquant'}`;
// un tome de l'étagère = sa couverture (vignette légère d'abord) + son numéro ; sans image, le numéro seul
function volBtn(v) {
  const c = covers(v, true);
  return `<button type="button" class="vol${v.owned ? ' owned' : ''}${isSoon(v) ? ' soon' : ''}" data-vol="${v.n}" aria-label="${volLabel(v)}">`
    + (c.length ? `<img src="${esc(c[0])}" data-alt="${esc(c.slice(1).join(' '))}" alt="" loading="lazy">` : '')
    + `<span class="vol-n">${v.n}</span></button>`;
}

function openSeries(key) {
  const s = db.series.find((x) => x.key === key);
  if (!s) return;
  const body = $('#series-body');
  body.dataset.key = key;
  body.style.setProperty('--tint', tint(s.title, 20));
  const nextN = (s.vols.at(-1)?.n ?? 0) + 1;
  body.innerHTML = `
    <div class="hero">
      <div class="hero-bar">
        <form method="dialog"><button class="round" aria-label="Retour" autofocus>${svg(ICON.back, 22)}</button></form>
        <button type="button" class="round" id="refresh-btn" aria-label="Actualiser la série">${svg(ICON.refresh)}</button>
      </div>
      <div class="hero-main">
        ${coverHtml(s.title, s.vols, 'lg')}
        <div class="hero-txt">
          <h1 id="series-title"${s.title.length > 40 ? ' class="long"' : ''}>${esc(s.title)}</h1>
          <span class="muted">${esc(s.pub)}</span>
          <span class="count" id="s-count"></span>
        </div>
      </div>
    </div>
    <div class="content">
      <div id="s-next"></div>
      <div id="s-missing"></div>
      <div class="row-head"><h2>L'étagère</h2><small class="muted">Touche un tome pour voir sa fiche</small></div>
      <div class="shelf">${s.vols.map(volBtn).join('')}</div>
      <div class="legend"><span><i class="o"></i>Possédé</span><span><i></i>Manquant</span><span><i class="s"></i>À paraître</span></div>
      <details class="more">
        <summary>Plus d'options</summary>
        <form class="inline" id="fill-form">
          <label>J'ai les tomes 1 à <input name="upto" type="number" inputmode="numeric" min="1" max="${s.vols.at(-1)?.n ?? 1}" required></label>
          <button class="btn btn-small">Cocher</button>
        </form>
        <h3>Date de sortie annoncée</h3>
        <form class="inline" id="date-form">
          <label>Tome <input name="n" type="number" inputmode="numeric" min="1" value="${nextN}" required></label>
          <input name="date" type="date" min="${today()}" required aria-label="Date de sortie">
          <button class="btn btn-small">Ajouter</button>
        </form>
        <button type="button" class="btn btn-danger" id="delete-btn">Supprimer la série</button>
      </details>
    </div>`;
  updateSeries(s);
  if (s.vols.some((v) => v.isNew)) { for (const v of s.vols) v.isNew = false; save(); } // série ouverte = nouveautés vues
  const dlg = $('#series-dialog');
  if (!dlg.open) { dlg.showModal(); dlg.scrollTop = 0; }
}

// parties de la fiche qui changent quand on coche un tome (sans tout redessiner)
function updateSeries(s) {
  $('#s-count').innerHTML = `<b>${ownedCount(s)}</b> / ${plural(s.vols.length, 'tome')}`;
  const next = s.vols.find(isSoon);
  $('#s-next').innerHTML = next ? `<div class="next-card">
      <span class="next-txt"><span class="eyebrow">Prochain tome</span><b>Tome ${next.n} · ${esc(longDate(next.date))}</b>${next.manual ? '<small class="muted">date saisie</small>' : ''}</span>
      <button type="button" class="btn" data-next="${next.n}"><span>Je l'ai</span></button></div>` : '';
  const miss = missingOf(s);
  $('#s-missing').innerHTML = miss.length ? `<h2>Il te manque ${plural(miss.length, 'tome')}</h2>
      <div class="chips">${miss.slice(0, 12).map((v) => `<button type="button" class="chip" data-vol="${v.n}" aria-label="Voir la fiche du tome ${v.n}">T${v.n}${svg(ICON.chevron, 16)}</button>`).join('')}${miss.length > 12 ? `<span class="chip-more">+${miss.length - 12}</span>` : ''}</div>` : '';
}

function setOwned(s, n, owned = true) {
  const v = s.vols.find((x) => x.n === n);
  if (!v) return;
  v.owned = owned;
  v.isNew = false;
  const b = $(`#series-body .shelf [data-vol="${n}"]`);
  b?.classList.toggle('owned', owned);
  b?.setAttribute('aria-label', volLabel(v));
  navigator.vibrate?.(10);
  save();
}

// ---------- Fiche d'un tome ----------
// résumé, pages, auteurs : Google Books par ISBN, gardé dans le tome pour ne pas redemander
async function bookInfo(v) {
  if (v.info || !/^\d{13}$/.test(v.isbn ?? '') || !gbKey()) return v.info;
  try {
    const hit = (await gbRaw(`isbn:${v.isbn}`, 1))
      .find((it) => (it.industryIdentifiers ?? []).some((i) => isbn13(i.identifier) === v.isbn));
    v.info = hit ? {
      desc: (hit.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      pages: hit.pageCount || null,
      authors: (hit.authors ?? []).join(', '),
    } : {};
    if (hit && !v.img) v.img = gbImg(hit);
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch { /* hors ligne ou quota : on réessaiera à la prochaine ouverture */ }
  return v.info;
}

// fiche d'un tome plein écran : couverture en vedette sur un halo de sa propre image
const CHECK = '<path d="m5 12 5 5 9-10"/>';
const ICON_CAL = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>';
const ICON_BOOK = '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5ZM4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>';

function bookState(v) {
  if (v.owned) return `<span class="state on">${svg(CHECK, 14)}Dans ta collection</span>`;
  return isSoon(v) ? '<span class="state soon">À paraître</span>' : '<span class="state">Pas encore à toi</span>';
}
function bookFacts(s, v) {
  const date = v.date ? fmtDate(v.date) + (v.manual ? ' (saisie)' : v.exact ? '' : ' (environ)') : 'Date inconnue';
  return `<span class="fact">${svg(ICON_CAL, 15)}${date}</span>`
    + (v.info?.pages ? `<span class="fact">${svg(ICON_BOOK, 15)}${v.info.pages} pages</span>` : '')
    + (s.pub ? `<span class="fact">${esc(s.pub)}</span>` : '');
}
const bookSmall = (v) => [esc(v.info?.authors), v.isbn ? `ISBN ${v.isbn}` : ''].filter(Boolean).join(' · ');
const ownBtn = (v) => v.owned
  ? '<button type="button" class="btn btn-lg btn-outline" id="book-own"><span>Retirer de ma collection</span></button>'
  : `<button type="button" class="btn btn-lg" id="book-own">${svg(ICON.plus, 18)}<span>Je l'ai</span></button>`;

function setDesc(v) {
  const desc = $('#book-desc'), more = $('#book-more');
  desc.textContent = v.info?.desc || (v.info || !gbKey() || !v.isbn ? 'Pas de résumé disponible.' : 'Chargement du résumé…');
  desc.classList.remove('open');
  more.hidden = (v.info?.desc ?? '').length < 220; // « Lire la suite » seulement si le texte dépasse 4 lignes
  more.textContent = 'Lire la suite';
}

function openBook(s, n) {
  const i = s.vols.findIndex((x) => x.n === n);
  const v = s.vols[i], prev = s.vols[i - 1], next = s.vols[i + 1];
  if (!v) return;
  const c = covers(v);
  const img = c.length ? `<img src="${esc(c[0])}" data-alt="${esc(c.slice(1).join(' '))}" alt="">` : '';
  const body = $('#book-body');
  body.dataset.key = s.key; // la fiche d'un tome s'ouvre aussi depuis Sorties, sans fiche de série derrière
  body.dataset.n = n;
  body.style.setProperty('--tint', tint(s.title));
  body.innerHTML = `
    <div class="book-glow" aria-hidden="true">${img}</div>
    <div class="book-wrap">
      <div class="book-top">
        <form method="dialog"><button class="round" aria-label="Fermer la fiche" autofocus>${svg('<path d="m6 9 6 6 6-6"/>', 22)}</button></form>
        <span class="book-series">${esc(s.title)}</span>
        <span class="book-pos">${i + 1} / ${s.vols.length}</span>
      </div>
      <div class="book-stage">
        <button type="button" class="round" ${prev ? `data-book="${prev.n}"` : 'disabled'} aria-label="Tome précédent">${svg(ICON.back, 22)}</button>
        <span class="cover xl"><span class="cover-title">T${v.n}</span>${img}</span>
        <button type="button" class="round" ${next ? `data-book="${next.n}"` : 'disabled'} aria-label="Tome suivant">${svg(ICON.chevron, 22)}</button>
      </div>
      <div class="book-info">
        <h1 id="book-title">Tome ${v.n}</h1>
        <span id="book-state">${bookState(v)}</span>
        <div class="facts" id="book-facts">${bookFacts(s, v)}</div>
      </div>
      <div class="book-text">
        <span class="eyebrow">Résumé</span>
        <p id="book-desc" class="book-desc"></p>
        <button type="button" class="link-btn" id="book-more" hidden>Lire la suite</button>
        <small class="muted" id="book-small">${bookSmall(v)}</small>
      </div>
      <div class="book-bar" id="book-bar">${ownBtn(v)}</div>
    </div>`;
  setDesc(v);
  const dlg = $('#book-dialog');
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  if (!v.info) {
    bookInfo(v).then(() => {
      if (body.dataset.key !== s.key || body.dataset.n !== String(n) || !dlg.open) return; // passé à un autre tome
      $('#book-facts').innerHTML = bookFacts(s, v);
      $('#book-small').innerHTML = bookSmall(v);
      setDesc(v);
    });
  }
}

$('#book-body').addEventListener('click', (e) => {
  const s = db.series.find((x) => x.key === $('#book-body').dataset.key);
  const n = +$('#book-body').dataset.n;
  const go = e.target.closest('[data-book]');
  if (go) return openBook(s, +go.dataset.book);
  if (e.target.closest('#book-more')) {
    const open = $('#book-desc').classList.toggle('open');
    $('#book-more').textContent = open ? 'Réduire' : 'Lire la suite';
    return;
  }
  if (!e.target.closest('#book-own')) return;
  const v = s.vols.find((x) => x.n === n);
  setOwned(s, n, !v.owned);
  if ($('#series-dialog').open && $('#series-body').dataset.key === s.key) updateSeries(s);
  $('#book-bar').innerHTML = ownBtn(v);
  $('#book-state').innerHTML = bookState(v);
  toast(v.owned ? `Tome ${n} ajouté à ta collection` : `Tome ${n} retiré de ta collection`);
});

// changement de libellé fondu : flou léger pendant l'échange
function swapText(el, text) {
  el.classList.add('blur');
  setTimeout(() => { el.textContent = text; el.classList.remove('blur'); }, 120);
}

$('#series-body').addEventListener('click', async (e) => {
  const s = db.series.find((x) => x.key === $('#series-body').dataset.key);
  const t = e.target;
  const vol = t.closest('[data-vol]'), nextBtn = t.closest('[data-next]');
  const refresh = t.closest('#refresh-btn');
  if (vol) {
    openBook(s, +vol.dataset.vol); // étagère et liste des manquants : on ouvre la fiche du tome
  } else if (nextBtn) {
    nextBtn.disabled = true;
    swapText(nextBtn.querySelector('span'), '✓ Ajouté');
    setOwned(s, +nextBtn.dataset.next);
    setTimeout(() => nextBtn.closest('.next-card').classList.add('leaving'), 650);
    setTimeout(() => updateSeries(s), 800);
  } else if (refresh) {
    refresh.disabled = true;
    refresh.classList.add('spinning');
    try {
      usedGoogle = false;
      const n = merge(s, await fetchRecs(seriesQuery(s), gbSeriesQuery(s)), true);
      delete s.partial;
      await fetchCovers(s);
      save();
      openSeries(s.key);
      toast((n ? `${n} tome(s) ajouté(s)` : 'Déjà à jour') + (usedGoogle ? ' (via Google Books)' : ''));
    } catch (err) {
      toast(err.message);
      refresh.disabled = false;
      refresh.classList.remove('spinning');
    }
  } else if (t.closest('#delete-btn') && confirm(`Supprimer « ${s.title} » de ta collection ?`)) {
    db.series = db.series.filter((x) => x !== s);
    save();
    $('#series-dialog').close();
  }
});

$('#series-body').addEventListener('submit', (e) => {
  if (e.target.method === 'dialog') return; // bouton Retour : laisser le navigateur fermer la fiche
  e.preventDefault();
  const s = db.series.find((x) => x.key === $('#series-body').dataset.key);
  const fd = new FormData(e.target);
  if (e.target.id === 'fill-form') {
    for (const v of s.vols) if (v.n <= +fd.get('upto')) v.owned = true;
  } else {
    const n = +fd.get('n');
    if (n < 1) return;
    const v = s.vols.find((x) => x.n === n);
    if (v) Object.assign(v, { date: fd.get('date'), manual: true, exact: false });
    else s.vols.push({ n, date: fd.get('date'), manual: true, owned: false });
    s.vols.sort((a, b) => a.n - b.n);
    toast(`T${n} noté pour le ${fmtDate(fd.get('date'))}`);
  }
  save();
  openSeries(s.key);
});

// ---------- Recherche ----------
let results = [];
$('#search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = clean(new FormData(e.target).get('q'));
  const status = $('#search-status');
  status.textContent = 'Recherche…';
  $('#results').innerHTML = '';
  usedGoogle = false;
  try {
    // doctype "a" = texte imprimé : écarte DVD, CD, etc. Une seule page pour rester rapide.
    const recs = await fetchRecs(`bib.title all "${q}" and bib.doctype any "a"`, `intitle:${q}`, { pages: 1, gbPages: 4 });
    const groups = Map.groupBy(recs, (r) => r.key);
    results = [...groups.values()]
      .map((recs) => {
        const s = { key: recs[0].key, title: recs[0].title, pub: recs[0].pub, vols: [] };
        merge(s, recs, false);
        return s;
      })
      .filter((s) => s.vols.length)
      .sort((a, b) => b.vols.length - a.vols.length)
      .slice(0, 30);
    status.textContent = results.length
      ? 'Touche une série pour l\'ajouter. Pas la bonne ? Ajoute l\'éditeur à ta recherche (ex. « kingdom meian »).'
      : 'Aucun manga trouvé. Essaie un autre titre.';
    if (usedGoogle) status.textContent += ' (La BnF ne répond pas : résultats Google Books.)';
    $('#results').innerHTML = results.map((s) => `<li><button type="button" class="result" data-add="${esc(s.key)}">
      ${coverHtml(s.title, s.vols, 'sm')}
      <span class="rel-txt"><b>${esc(s.title)}</b><small>${esc(s.pub || 'Éditeur inconnu')} · ${plural(s.vols.length, 'tome')}</small></span>
      ${svg(ICON.plus, 22)}</button></li>`).join('');
  } catch (err) {
    status.textContent = err.message;
  }
});

document.addEventListener('click', async (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { openSeries(open.dataset.open); return; }
  const tome = e.target.closest('[data-tome]'); // un tome dans Sorties : sa fiche directement
  if (tome) {
    const id = tome.dataset.tome, cut = id.lastIndexOf('|');
    const s = db.series.find((x) => x.key === id.slice(0, cut));
    if (s) openBook(s, +id.slice(cut + 1));
    return;
  }
  const add = e.target.closest('[data-add]');
  if (add && !add.disabled) {
    add.disabled = true;
    add.setAttribute('aria-busy', 'true');
    const s = await addSeries(results.find((r) => r.key === add.dataset.add));
    add.disabled = false;
    add.removeAttribute('aria-busy');
    openSeries(s.key);
    toast(s.partial
      ? `${s.title} ajouté. Aucune source ne répond : touche « Actualiser » plus tard pour la liste complète.`
      : `${s.title} ajouté à ta collection`);
    return;
  }
  const buy = e.target.closest('[data-buy]'); // liste d'achats : la case se coche, puis la ligne s'efface
  if (buy && !buy.disabled) {
    const id = buy.dataset.buy, cut = id.lastIndexOf('|');
    const s = db.series.find((x) => x.key === id.slice(0, cut));
    const v = s?.vols.find((x) => x.n === +id.slice(cut + 1));
    if (v) {
      buy.disabled = true;
      buy.classList.add('checked');
      navigator.vibrate?.(10);
      setTimeout(() => buy.closest('.buy-row').classList.add('leaving'), 250);
      setTimeout(() => { v.owned = true; v.isNew = false; save(); toast(`${s.title} T${v.n} ajouté à ta collection`); }, 420);
    }
    return;
  }
  const own = e.target.closest('[data-own]');
  if (own) {
    const id = own.dataset.own, cut = id.lastIndexOf('|');
    const v = db.series.find((s) => s.key === id.slice(0, cut))?.vols.find((x) => x.n === +id.slice(cut + 1));
    if (v) {
      own.disabled = true;
      own.closest('.rel')?.classList.add('leaving');
      navigator.vibrate?.(10);
      setTimeout(() => { v.owned = true; v.isNew = false; save(); }, 150);
    }
    return;
  }
  const tab = e.target.closest('[data-view]');
  if (tab) show(tab.dataset.view);
});

// ---------- Onglets ----------
function show(view) {
  for (const sec of document.querySelectorAll('main > section')) sec.hidden = sec.id !== `view-${view}`;
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('.tabs').style.setProperty('--i', VIEWS.indexOf(view));
  $('#view-title').textContent = $(`#view-${view}`).dataset.title;
  $('#collection-sub').hidden = view !== 'collection';
  scrollTo(0, 0);
}
$('#check-btn').addEventListener('click', checkNew);

// ---------- Scan du code-barres ----------
let stream;
const scanDlg = $('#scan-dialog');
$('#scan-btn').addEventListener('click', async () => {
  scanDlg.showModal();
  const msg = $('#scan-msg');
  if (!('BarcodeDetector' in window)) { msg.textContent = 'Le scan n\'est pas disponible sur ce navigateur : tape l\'ISBN.'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('#scan-video');
    video.srcObject = stream;
    await video.play();
    const detector = new BarcodeDetector({ formats: ['ean_13'] });
    while (stream) {
      const [code] = await detector.detect(video).catch(() => []);
      if (code && /^97[89]/.test(code.rawValue)) { navigator.vibrate?.(60); return lookupIsbn(code.rawValue); }
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch {
    msg.textContent = 'Caméra inaccessible : autorise-la, ou tape l\'ISBN.';
  }
});
const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
scanDlg.addEventListener('close', stopCamera);
$('#isbn-form').addEventListener('submit', (e) => { e.preventDefault(); lookupIsbn(new FormData(e.target).get('isbn').replace(/\D/g, '')); });

async function lookupIsbn(isbn) {
  stopCamera();
  $('#scan-msg').textContent = `Recherche de l'ISBN ${isbn}…`;
  try {
    // ISBN déjà connu dans la collection : on coche directement (marche hors ligne). Sinon on cherche la série
    // par son titre avant d'en créer une : un éditeur noté autrement (« 12-21 » au lieu de « Kurokawa »)
    // donnerait une autre clé et créerait un doublon.
    let s = db.series.find((x) => x.vols.some((v) => v.isbn === isbn)), rec;
    if (!s) {
      const recs = await fetchRecs(`bib.isbn adj "${isbn}"`, `isbn:${isbn}`, { pages: 1, gbPages: 1 });
      rec = recs.find((r) => r.isbn === isbn);
      if (!rec) { $('#scan-msg').textContent = 'Tome introuvable. Essaie la recherche par titre.'; return; }
      s = db.series.find((x) => norm(x.title) === norm(rec.title)) ?? await addSeries(rec);
    }
    const v = s.vols.find((x) => x.isbn === isbn) ?? s.vols.find((x) => x.n === (rec?.n ?? 1));
    if (v) { v.owned = true; v.isNew = false; save(); }
    scanDlg.close();
    openSeries(s.key);
    toast(`${s.title}${v ? ` T${v.n}` : ''} ajouté ✔`);
  } catch (err) {
    $('#scan-msg').textContent = err.message;
  }
}

// ---------- Sauvegarde ----------
$('#export-btn').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
  a.download = `mangas-${today()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('#import-input').addEventListener('change', async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    // chaque série doit avoir sa liste de tomes, sinon l'appli planterait puis repartirait d'une collection vide
    if (!validBackup(data)) throw new Error();
    if (confirm(`Remplacer ta collection par cette sauvegarde (${plural(data.series.length, 'série')}) ?`)) { adopt(db, data); save(); toast('Sauvegarde importée'); }
  } catch { toast('Ce fichier n\'est pas une sauvegarde valide.'); }
  e.target.value = '';
});

// clé Google Books : enregistrée puis testée sur un tome connu (One Piece T112)
const keyStatus = () => { $('#key-status').textContent = gbKey() ? 'Clé enregistrée.' : 'Aucune clé : pas de secours si la BnF ne répond pas.'; };
keyStatus();
$('#key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = new FormData(e.target).get('key').trim();
  try { if (key) localStorage.setItem('gb-key', key); else localStorage.removeItem('gb-key'); } catch {}
  e.target.reset();
  keyStatus();
  if (!key) return;
  $('#key-status').textContent = 'Test de la clé…';
  try {
    const ok = (await gb('isbn:9782344068922')).length > 0;
    $('#key-status').textContent = ok ? 'Clé enregistrée et fonctionnelle ✔' : 'Clé enregistrée, mais Google Books ne connaît pas le tome de test.';
  } catch (err) {
    $('#key-status').textContent = err.message;
  }
});

// ---------- Synchronisation GitHub ----------
// La collection est partagée via MesMangas/mangas.json d'un dépôt privé (API « contents » : chaque envoi = un commit).
// Chaque appareil garde l'état de la dernière synchro (gh-base) pour fusionner les changements faits des deux côtés (merge.js).
// Jeton conseillé : fine-grained, limité à ce dépôt, permission Contents en lecture/écriture.
const ghConf = () => { try { if (!DEV_DATA) return { repo: localStorage.getItem('gh-repo') ?? '', token: localStorage.getItem('gh-token') ?? '' }; } catch {} return { repo: '', token: '' }; };
async function ghFetch(init = {}) {
  const { repo, token } = ghConf();
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/MesMangas/mangas.json`, {
    cache: 'no-store', ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  });
  if (r.status === 404 && !init.method) return null; // rien de synchronisé pour l'instant
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Jeton GitHub refusé (expiré ?).'
    : r.status === 403 || r.status === 404 ? 'Dépôt introuvable ou jeton sans droit d\'écriture.' : `GitHub : erreur ${r.status}`), { status: r.status });
  return r;
}
const fromB64 = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(s.replace(/\s/g, ''))));
const jsonEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function ghRun() {
  clearTimeout(ghTimer);
  if (!ghConf().token) return;
  const before = structuredClone(db);
  const file = await (await ghFetch())?.json();
  const remote = file && fromB64(file.content);
  if (remote && !validBackup(remote)) throw new Error('La copie sur GitHub est illisible.');
  let base; try { base = JSON.parse(localStorage.getItem('gh-base')); } catch {}
  const merged = remote ? mergeCollections(base, before, remote) : before;
  if (!jsonEq(remote, merged)) {
    const content = new TextEncoder().encode(JSON.stringify(merged, null, 1)).toBase64();
    await ghFetch({ method: 'PUT', body: JSON.stringify({ message: `Synchro du ${today()}`, content, sha: file?.sha }) });
  }
  localStorage.setItem('gh-base', JSON.stringify(merged));
  localStorage.setItem('gh-at', Date.now());
  // un changement fait ici pendant l'échange reste par-dessus (et repartira au prochain envoi)
  const edited = !jsonEq(db, before);
  if (!edited) localStorage.removeItem('gh-dirty');
  const next = edited ? mergeCollections(before, db, merged) : merged;
  if (!jsonEq(next, db)) { adopt(db, next); localStorage.setItem(KEY, JSON.stringify(db)); render(); }
  ghStatus();
}
// une synchro à la fois ; si un autre appareil a envoyé entre lecture et envoi (409/422), on recommence une fois
let ghTimer, ghQueue = Promise.resolve();
function ghSync(quiet = true) {
  if (!navigator.onLine || !ghConf().token) return ghQueue;
  return ghQueue = ghQueue.then(ghRun)
    .catch((err) => [409, 422].includes(err.status) ? ghRun() : Promise.reject(err))
    .then(() => quiet || toast('Collection synchronisée ✔'))
    .catch((err) => { ghStatus(err.message); if (err.status || !quiet) toast(`Synchro GitHub : ${err.message}`); });
}
function ghLater() { // regroupe les changements rapprochés en un seul commit
  if (!ghConf().token) return;
  localStorage.setItem('gh-dirty', '1');
  clearTimeout(ghTimer);
  ghTimer = setTimeout(ghSync, 20e3);
}
function ghStatus(msg) {
  const { repo, token } = ghConf(), at = +localStorage.getItem('gh-at');
  $('#gh-form').repo.value = repo;
  $('#gh-sync').hidden = !token;
  $('#gh-status').textContent = msg ?? (!token ? 'Pas de synchronisation GitHub.'
    : at ? `Dernière synchro : ${new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore synchronisé.');
}
ghStatus();
$('#gh-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const repo = fd.get('repo').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token = fd.get('token').trim();
  e.target.token.value = '';
  if (repo !== ghConf().repo) for (const k of ['gh-base', 'gh-at']) localStorage.removeItem(k); // autre dépôt : autre historique
  if (!repo) { for (const k of ['gh-repo', 'gh-token', 'gh-dirty']) localStorage.removeItem(k); return ghStatus(); }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return ghStatus('Écris le dépôt sous la forme compte/dépôt.');
  localStorage.setItem('gh-repo', repo);
  if (token) localStorage.setItem('gh-token', token);
  if (!ghConf().token) return ghStatus('Colle aussi le jeton GitHub.');
  ghStatus('Synchronisation…');
  ghSync(false);
});
$('#gh-sync').addEventListener('click', () => { ghStatus('Synchronisation…'); ghSync(false); });
// en arrière-plan : on envoie ce qui attendait ; au retour : on récupère ce qui a changé ailleurs (au plus 1 fois/min)
document.addEventListener('visibilitychange', () => {
  if (document.hidden ? localStorage.getItem('gh-dirty') : Date.now() - (+localStorage.getItem('gh-at')) > 60e3) ghSync();
});

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  if (t.matches(':popover-open')) t.hidePopover(); // ré-ouvrir = repasser au-dessus d'une feuille ouverte entre-temps
  t.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidePopover(), 3000);
}

// couverture absente : image suivante de data-alt, sinon case vide
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  const [next, ...rest] = (img.dataset.alt ?? '').split(' ').filter(Boolean);
  if (next) { img.dataset.alt = rest.join(' '); img.src = next; } else img.style.visibility = 'hidden';
}, true);
// image chargée : on peut la montrer (masquée avant par le CSS, pour éviter le clignotement entre deux essais)
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);

// ---------- Démarrage ----------
render();
// onglet de Sorties : le dernier choisi, sinon le premier qui a quelque chose à montrer
setRtab(RTABS.includes(rtab) ? rtab : ['new', 'soon', 'buy'].find((t) => $(`#n-${t}`).textContent !== '0') ?? 'soon');
const online = !DEV_DATA && navigator.onLine; // données d'essai : rien n'est cherché en ligne
if (online && db.series.length && Date.now() - Math.max(db.lastCheck, db.lastTry ?? 0) > 12 * 3600e3) checkNew();
// shortcut: reprise unique (à retirer plus tard) : avant la correction, une série était marquée « couvertures cherchées »
// même quand Google avait refusé (quota du jour) ; celles qui ont encore des tomes sans image sont recherchées à nouveau
if (!DEV_DATA && !localStorage.getItem('covers-retry')) {
  for (const s of db.series) if (s.vols.some((v) => !v.img)) delete s.coversAt;
  localStorage.setItem(KEY, JSON.stringify(db));
  localStorage.setItem('covers-retry', '1');
}
if (online) fillMissingCovers();
ghSync(); // récupère les changements faits ailleurs (et renvoie un envoi interrompu)
navigator.serviceWorker?.register('sw.js');
