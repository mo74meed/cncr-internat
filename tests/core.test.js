const test = require('node:test');
const assert = require('node:assert');
const C = require('../core.js');

test('la progression v1 est conservée et la série migrée', () => {
  const s = C.normalizeState({ sujets: { 'anat-01': { status: 2, note: 'x', fav: true, nextReview: '2026-12-30', reviewStep: 2 } },
    settings: { dailyGoal: 8 }, streak: { count: 3, lastDate: '2026-12-28', todayCount: 2, todayDate: '2026-12-28' } });
  assert.strictEqual(s.sujets['anat-01'].status, 2);
  assert.strictEqual(s.sujets['anat-01'].note, 'x');
  assert.strictEqual(s.settings.dailyGoal, 8);
  assert.strictEqual(C.streak(s.log, '2026-12-29'), 3);
  assert.strictEqual(C.streak(s.log, '2026-12-30'), 0); // un jour manqué : série rompue
});

test('les données invalides sont neutralisées', () => {
  const s = C.normalizeState({ sujets: { a: { status: 99, note: null, nextReview: '<img>' } }, settings: { dailyGoal: 'abc', theme: 'x' } });
  assert.deepStrictEqual([s.sujets.a.status, s.sujets.a.note, s.sujets.a.nextReview, s.settings.dailyGoal, s.settings.theme], [3, '', null, 5, 'light']);
});

test('notation des révisions', () => {
  const u = { reviewStep: 3 };
  assert.deepStrictEqual([0, 1, 2, 3].map((g) => C.planReview(u, g, '2027-01-01').interval), [1, 7, 21, 45]);
});

test('aucune révision après le concours', () => {
  assert.strictEqual(C.planReview({ reviewStep: 5 }, 2, '2027-01-01', '2027-01-20').nextReview, '2027-01-18');
  assert.strictEqual(C.capToExam('2027-01-05', '2027-01-01', '2027-01-02'), '2027-01-02');
});

test('fusion : la modification la plus récente gagne', () => {
  const a = { sujets: { x: { status: 1, updatedAt: 10 }, y: { status: 3, updatedAt: 30 } }, log: { '2027-01-01': ['x'] } };
  const b = { sujets: { x: { status: 2, updatedAt: 20 }, y: { status: 0, updatedAt: 5 } }, log: { '2027-01-01': ['y'] } };
  const m = C.mergeStates(a, b);
  assert.deepStrictEqual([m.sujets.x.status, m.sujets.y.status, m.log['2027-01-01']], [2, 3, ['x', 'y']]);
});

test('séance du jour : priorités puis rubriques', () => {
  const list = [['a1', 'a'], ['a2', 'a'], ['b1', 'b'], ['b2', 'b']].map(([id, rubrique]) => ({ id, rubrique }));
  const st = { sujets: { a2: { status: 0, frequent: true } } };
  assert.deepStrictEqual(C.pickNew(list, st, 3).map((s) => s.id), ['a2', 'b1', 'a1']);
});

test('un objectif vide ne devient pas 1', () => {
  assert.strictEqual(C.normalizeState({ settings: { dailyGoal: '' } }).settings.dailyGoal, 5);
});

test('plan d’exposé selon le type de question', () => {
  assert.match(C.outline({ titre: 'Le péricarde', rubrique: 'anatomie' }), /Rapports/);
  assert.match(C.outline({ titre: 'Conduite à tenir devant une noyade', rubrique: 'urgences-medicales', phase: 'admission' }), /Gestes immédiats/);
});

test('agenda : rappel jusqu’au dernier concours', () => {
  const ics = C.calendar({ today: '2026-12-29', time: '07:30', admissibilite: '2027-03-15', admission: '2027-05-01', url: 'https://a.example/x,y' });
  assert.match(ics, /DTSTART:20261229T073000\r\n/);
  assert.match(ics, /UNTIL=20270501T235959/);
  assert.match(ics, /DESCRIPTION:https:\/\/a\.example\/x\\,y/);
  assert.strictEqual(ics.match(/BEGIN:VEVENT/g).length, 3);
});
