// Fusion de deux collections modifiées chacune de leur côté depuis la dernière synchro (base) : fusion à 3 voies.
// Pour chaque série (puis chaque tome, puis chaque information d'un tome) : seul un côté a changé → on prend ce côté ;
// les deux ont changé la même information → ce téléphone gagne. Une série supprimée d'un côté est supprimée partout.
// Fonctions pures (sans DOM) : testées par test.mjs.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function merge3(base = [], mine, theirs, id, deep) {
  const B = new Map(base.map((x) => [id(x), x])), M = new Map(mine.map((x) => [id(x), x])), T = new Map(theirs.map((x) => [id(x), x]));
  const out = [];
  for (const k of new Set([...M.keys(), ...T.keys()])) {
    const b = B.get(k), m = M.get(k), t = T.get(k);
    // absent d'un côté : ajouté de l'autre (pas dans la base), sinon supprimé → supprimé partout
    // (la vérification des sorties « modifie » chaque série toutes les 12 h : une modification ne doit pas la ressusciter)
    if (!m || !t) { if (!b) out.push(m ?? t); continue; }
    out.push(same(m, b) ? t : same(t, b) || same(m, t) ? m : deep(b, m, t));
  }
  return out;
}

// information par information : « possédé » coché ici et « nouveau » effacé là-bas sont gardés tous les deux
function mergeFields(b, m, t) {
  const out = {};
  for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
    const v = b ? (same(m[k], b[k]) ? t[k] : m[k]) : (m[k] ?? t[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
// tome trouvé des deux côtés sans base commune (vérification des sorties sur chaque appareil) : possédé s'il l'est quelque part
const mergeVol = (b, m, t) => ({ ...mergeFields(b, m, t), ...(!b && { owned: !!(m.owned || t.owned) }) });
const mergeSeries = (b, m, t) => ({
  ...mergeFields(b && { ...b, vols: 0 }, { ...m, vols: 0 }, { ...t, vols: 0 }),
  vols: merge3(b?.vols, m.vols, t.vols, (v) => v.n, mergeVol).sort((x, y) => x.n - y.n),
});

export function mergeCollections(base, mine, theirs) {
  return {
    ...theirs, ...mine,
    series: merge3(base?.series, mine.series, theirs.series, (s) => s.key, mergeSeries)
      .sort((a, b) => a.title.localeCompare(b.title, 'fr')),
    lastCheck: Math.max(mine.lastCheck ?? 0, theirs.lastCheck ?? 0),
    lastTry: Math.max(mine.lastTry ?? 0, theirs.lastTry ?? 0),
  };
}

// Remplace le contenu de db par next en gardant les mêmes objets série : la recherche de couvertures, la vérification
// des sorties ou la fiche ouverte continuent d'écrire dans les séries de db (sinon leurs trouvailles partaient dans
// des copies oubliées, et les couvertures disparaissaient au lancement suivant).
export function adopt(db, next) {
  const old = new Map(db.series.map((s) => [s.key, s]));
  const series = next.series.map((s) => {
    const o = old.get(s.key);
    if (!o || o === s) return s; // la fusion peut reprendre l'objet de db tel quel
    for (const k of Object.keys(o)) delete o[k];
    return Object.assign(o, s);
  });
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, next, { series });
}
