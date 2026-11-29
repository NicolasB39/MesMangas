// Tests des fonctions de lecture des titres et des ISBN, sur des cas réels rencontrés.
// Lancer : node test.mjs   (aucune dépendance)
import assert from 'node:assert/strict';
import { norm, splitTitle, gbTitle, isbn13, tomeRanges } from './parse.js';
import { mergeCollections } from './merge.js';

// titres BnF / Google Books → [série, numéro]
assert.deepEqual(splitTitle('One Piece - Édition originale - Tome 113'), ['One Piece', '113']);
assert.deepEqual(splitTitle('One Piece - Edition originale - Tome 113'), ['One Piece', '113']); // sans accent
assert.deepEqual(splitTitle('My Hero Academia T30'), ['My Hero Academia', '30']);
assert.deepEqual(splitTitle('Kingdom 12'), ['Kingdom', '12']);
assert.deepEqual(splitTitle('Droit devant !!'), ['Droit devant !!', undefined]); // titre de tome sans numéro
assert.deepEqual(splitTitle('Out 3'), ['Out', '3']); // le « t » de « Out » n'est pas « T3 »

assert.deepEqual(gbTitle({ title: 'Frieren Tome 12 . Edition collector' }), ['Frieren', 12]);
assert.deepEqual(gbTitle({ title: 'Frieren', subtitle: 'Tome 1' }), ['Frieren', 1]);
assert.deepEqual(gbTitle({ title: 'One Piece édition originale - Chapitre 978' }), [null, null]); // chapitre numérique
assert.deepEqual(gbTitle({ title: 'Magi - The Labyrinth of Magic - tome 10' }), ['Magi - The Labyrinth of Magic', 10]);

// ISBN : EAN-13 tel quel, ISBN-10 converti (tomes d'avant 2007), le reste refusé
assert.equal(isbn13('978-2-344-06892-2'), '9782344068922');
assert.equal(isbn13('2723492607'), '9782723492607');
assert.equal(isbn13('2-7234-9260-X'), '9782723492607'); // l'ancienne clé (X) est recalculée
assert.equal(isbn13('7,20 EUR'), null);
assert.equal(isbn13(''), null);

// comparaison sans accents ni ponctuation
assert.equal(norm('Fate/Zero'), norm('Fate-Zero'));
assert.equal(norm("So I'm a Spider, So What ?"), 'so i m a spider so what');

// plages de tomes manquants
assert.equal(tomeRanges([9, 10, 11, 12, 15]), 'T9–T12, T15');
assert.equal(tomeRanges([1, 3, 5, 7, 9]), 'T1, T3, T5, T7…');
assert.equal(tomeRanges([1, 3, 5, 7, 9], Infinity), 'T1, T3, T5, T7, T9');

// synchro : fusion à 3 voies (base = état de la dernière synchro)
const vol = (n, owned = false) => ({ n, owned });
const ser = (key, ...vols) => ({ key, title: key, vols });
const col = (...series) => ({ series, lastCheck: 0 });
const base = col(ser('a', vol(1, true), vol(2)), ser('b', vol(1)));
const keys = (d) => d.series.map((s) => s.key);
// tome coché ici, autre tome coché là-bas : les deux restent
assert.deepEqual(mergeCollections(base, col(ser('a', vol(1, true), vol(2, true)), ser('b', vol(1))), col(ser('a', vol(1, true), vol(2)), ser('b', vol(1, true)))).series,
  [ser('a', vol(1, true), vol(2, true)), ser('b', vol(1, true))]);
// même série modifiée des deux côtés : tomes fusionnés, nouveau tome venu d'ailleurs ajouté
assert.deepEqual(mergeCollections(base, col(ser('a', vol(1, true), vol(2, true)), ser('b', vol(1))), col(ser('a', vol(1, true), vol(2), vol(3)), ser('b', vol(1)))).series[0],
  ser('a', vol(1, true), vol(2, true), vol(3)));
// série supprimée ici (non modifiée là-bas) → supprimée ; série ajoutée là-bas → ajoutée
assert.deepEqual(keys(mergeCollections(base, col(ser('a', vol(1, true), vol(2))), col(...base.series, ser('c', vol(1))))), ['a', 'c']);
// supprimée là-bas mais modifiée ici → gardée
assert.deepEqual(keys(mergeCollections(base, col(ser('a', vol(1, true), vol(2)), ser('b', vol(1, true))), col(ser('a', vol(1, true), vol(2))))), ['a', 'b']);
// premier contact (pas de base) : réunion des deux collections
assert.deepEqual(keys(mergeCollections(undefined, col(ser('a', vol(1))), col(ser('b', vol(1))))), ['a', 'b']);
// téléphone vide (nouvel appareil) : il récupère tout
assert.deepEqual(mergeCollections(undefined, col(), base).series, base.series);
// même tome changé des deux côtés : ce téléphone gagne
assert.deepEqual(mergeCollections(base, col(ser('a', vol(1, false), vol(2)), ser('b', vol(1))), col(ser('a', { n: 1, owned: true, date: '2027-01-01' }, vol(2)), ser('b', vol(1)))).series[0].vols[0], vol(1, false));

console.log('Tous les tests passent.');
