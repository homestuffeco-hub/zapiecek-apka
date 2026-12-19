// „Moje wizyty”: oceniona zakończona wizyta znika (uwaga Pawła nr 28).
import assert from 'node:assert/strict';
import { hideReviewed } from '../src/reviews.ts';

let n = 0;
const ok = (name, got, want) => { assert.deepEqual(got, want, name); n += 1; };
const list = [{ id: 'rated', over: true }, { id: 'unrated', over: true }, { id: 'future', over: false }, { id: 'error', over: true }];
const asked = [];
const left = await hideReviewed(list, (b) => b.over, async (id) => {
  asked.push(id);
  if (id === 'error') throw new Error('brak sieci');
  return id !== 'unrated';
});
ok('znika tylko oceniona; po błędzie wizyta zostaje', left.map((b) => b.id), ['unrated', 'future', 'error']);
ok('o przyszłe wizyty nie pytamy', asked, ['rated', 'unrated', 'error']);
ok('pusta lista', await hideReviewed([], () => true, async () => true), []);
console.log(`reviews: ${n} OK`);
