// Données d'essai pour le test « break-ui » : chargé seulement sur l'ordinateur (localhost) avec ?data=…
// (jamais sur le téléphone ni sur GitHub Pages). Les données vont dans une clé à part (mangas-dev) et sont
// réécrites à chaque chargement : la vraie collection n'est jamais touchée.
import { norm } from './parse.js';
const ISO = new Intl.DateTimeFormat('sv-SE');
const day = (offset) => ISO.format(new Date(Date.now() + offset * 864e5));
const vols = (count, { owned = () => false, isNew = () => false, date = (n) => day(-30 * (count - n + 1)) } = {}) =>
  Array.from({ length: count }, (_, i) => ({ n: i + 1, owned: owned(i + 1), date: date(i + 1), exact: true, isNew: isNew(i + 1) }));
const series = (title, pub, list, extra = {}) => ({ key: `${norm(title)}|${norm(pub).split(' ')[0]}`, title, pub, vols: list, checked: day(0), coversAt: day(0), ...extra });
const col = (list) => ({ series: list.sort((a, b) => a.title.localeCompare(b.title, 'fr')), lastCheck: Date.now() - 3600e3, lastTry: Date.now() - 3600e3 });

// collection « normale », comme celles qu'on teste d'habitude
const demo = () => col([
  series('Dorohedoro', 'Soleil', vols(23, { owned: () => true })),
  series('Fire Punch', 'Kazé', vols(8, { owned: (n) => n <= 6 })),
  series('Magi', 'Kurokawa', vols(37, { owned: (n) => n <= 30 })),
  series('Platinum End', 'Kazé', vols(14, { owned: (n) => n <= 7 })),
  series('Q', 'Kana', vols(4, { owned: () => true })),
  series('Transparente', 'Akata', vols(4, { owned: (n) => n < 4 })),
]);

const LONG_DESC = "Dans le royaume d'Aldéran, Éléonore de Vauclair se réveille un matin dans le corps de la méchante du roman qu'elle lisait la veille, "
  + "trois mois avant le bal où elle doit être répudiée par le prince héritier, déchue de son titre puis exilée aux confins du duché du Nord. "
  + "Bien décidée à échapper à ce destin, elle n'a qu'un plan : se faire oublier, ouvrir une petite boutique de thé loin de la capitale et ne plus jamais "
  + "croiser les personnages principaux. Mais le prince, le chevalier taciturne de la garde royale, le mage de la cour et même l'héroïne du roman semblent "
  + "s'être donné le mot pour contrarier ses projets. Entre complots de palais, malentendus en cascade, fiançailles imprévues et pâtisseries ratées, "
  + "Éléonore va devoir réécrire l'histoire… sans que personne ne s'en aperçoive. Une comédie romantique pleine de rebondissements, adaptée du roman "
  + "à succès publié en ligne, qui cumule plus de cent millions de lectures. Ce premier volume contient également un chapitre bonus inédit et les "
  + "illustrations couleur de la prépublication.";

// le pire réaliste : titre très long, titre d'une lettre, éditeur manquant, &, 110 tomes, 45 tomes manquants, nouveautés, dates saisies
const ROLE_T1 = { isbn: '9782413082934', info: { desc: LONG_DESC, pages: 432,
  authors: 'Sora Tsukishiro, Natsuki Hanayagi, Haru Shirakawa, Mizuki Takamura-Lefèvre' } };
const worst = () => col([
  series('Chainsaw Man', '', vols(19, {
    owned: (n) => n <= 17, isNew: (n) => n === 18, date: (n) => n === 19 ? day(3) : day(-20 * (19 - n + 1)),
  })),
  series('Détective Conan', 'Kana', vols(45)),
  series("Le Rôle de la méchante est un sacré défi pour la fille du duc qui voulait juste vivre tranquille", 'Delcourt / Tonkam', [
    ...vols(12, { owned: (n) => n <= 3, isNew: (n) => n === 4 }).map((v) => v.n === 1 ? { ...v, ...ROLE_T1 } : v),
    { n: 13, owned: false, date: day(40), manual: true },
  ]),
  series('One Piece', 'Glénat', [
    ...vols(110, { owned: (n) => ![23, 47, 88, 89, 90, 110].includes(n), isNew: (n) => n === 110 }),
    { n: 111, owned: false, date: day(3), exact: true },
    { n: 112, owned: false, date: day(120), manual: true },
  ]),
  series('Q', 'Kana', vols(1, { owned: () => true })),
  series('Tensei-shitara-Slime-Datta-Ken', 'Kurokawa', vols(30, { owned: () => true })),
  series('Yotsuba&!', 'Kurokawa', [...vols(15, { owned: () => true }), { n: 16, owned: false, date: day(1), exact: true }]),
]);

const empty = () => col([]);
const one = () => col([series('Q', 'Kana', vols(2, { owned: (n) => n === 1 }))]);

// grosse collection : 300 séries, 6 000 tomes (dont 4 000 possédés)
const BASES = ['One Piece', 'Naruto', 'Bleach', 'Fairy Tail', 'Magi', 'Dorohedoro', 'Berserk', 'Monster', 'Vinland Saga', 'Kingdom', 'Haikyu!!',
  'Blue Lock', 'Dr. Stone', 'Frieren', 'Spy×Family', 'Dandadan', 'Black Clover', 'Jujutsu Kaisen', 'My Hero Academia', 'Death Note'];
const ED = ['', ' – Édition originale', ' – Perfect Edition', ' – Deluxe', ' Gaiden', ' – Coffret', ' – Édition collector', ' Next Generations',
  ' – Fanbook', ' – Anime comics', ' – Light novel', ' – Artbook', ' – Spin-off', ' – Édition double', ' – Nouvelle édition'];
const huge = () => col(BASES.flatMap((b, i) => ED.map((e, j) => series(b + e, ['Glénat', 'Kana', 'Kurokawa', 'Ki-oon'][(i + j) % 4],
  vols(20, { owned: (n) => (n + i + j) % 3 !== 0, isNew: (n) => (n + i + j) % 17 === 0 })))));

const SETS = { demo: ['Démo', demo], worst: ['Pire cas', worst], empty: ['Vide', empty], one: ['Un', one], huge: ['300 séries', huge] };

export function install(name, key) {
  localStorage.setItem(key, JSON.stringify((SETS[name] ?? SETS.demo)[1]()));
  // sélecteur fixe en bas, au-dessus des onglets : outil de test, volontairement neutre
  const bar = document.createElement('div');
  bar.setAttribute('popover', 'manual');
  bar.style.cssText = 'inset:auto 0 calc(92px + env(safe-area-inset-bottom)) 0;margin:0 auto;width:max-content;max-width:calc(100% - 16px);'
    + 'display:flex;gap:2px;padding:3px;border:0;border-radius:999px;background:#d4d4d8;font:12px system-ui,sans-serif;overflow-x:auto;scrollbar-width:none';
  bar.innerHTML = Object.entries(SETS).map(([id, [label]]) => `<button data-set="${id}" style="border:0;border-radius:999px;padding:6px 10px;`
    + `font:inherit;white-space:nowrap;cursor:pointer;color:#18181b;background:${id === name ? '#fff' : 'transparent'}">${label}</button>`).join('');
  bar.addEventListener('click', (e) => {
    const id = e.target.closest('[data-set]')?.dataset.set;
    if (id) { const u = new URL(location.href); u.searchParams.set('data', id); location.href = u; }
  });
  document.body.append(bar);
  bar.showPopover();
}
