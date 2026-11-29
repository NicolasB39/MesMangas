// Fusion de deux collections modifiées chacune de leur côté depuis la dernière synchro (base) : fusion à 3 voies.
// Pour chaque série (puis chaque tome) : seul un côté a changé → on prend ce côté ; les deux ont changé → on fusionne
// les tomes, et pour un même tome changé des deux côtés, ce téléphone gagne. Supprimé d'un côté et modifié de l'autre → gardé.
// Fonctions pures (sans DOM) : testées par test.mjs.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function merge3(base = [], mine, theirs, id, deep) {
  const B = new Map(base.map((x) => [id(x), x])), M = new Map(mine.map((x) => [id(x), x])), T = new Map(theirs.map((x) => [id(x), x]));
  const out = [];
  for (const k of new Set([...M.keys(), ...T.keys()])) {
    const b = B.get(k), m = M.get(k), t = T.get(k);
    if (!m || !t) { const only = m ?? t; if (!b || !same(b, only)) out.push(only); continue; } // ajouté, ou supprimé d'un côté
    out.push(same(m, b) ? t : same(t, b) || same(m, t) || !deep ? m : deep(b, m, t));
  }
  return out;
}

const mergeSeries = (b, m, t) => ({ ...m, vols: merge3(b?.vols, m.vols, t.vols, (v) => v.n).sort((x, y) => x.n - y.n) });

export function mergeCollections(base, mine, theirs) {
  return {
    ...theirs, ...mine,
    series: merge3(base?.series, mine.series, theirs.series, (s) => s.key, mergeSeries),
    lastCheck: Math.max(mine.lastCheck ?? 0, theirs.lastCheck ?? 0),
    lastTry: Math.max(mine.lastTry ?? 0, theirs.lastTry ?? 0),
  };
}
