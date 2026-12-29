/* Logique pure (sans DOM) : état, révision espacée, série, planning. Testée par tests/core.test.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const INTERVALS = [1, 3, 7, 21, 45, 90];
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => toISO(new Date());
  function addDays(iso, n) {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

  const emptySujet = () => ({ status: 0, note: '', fav: false, hard: false, frequent: false, updatedAt: 0, nextReview: null, reviewStep: 0 });

  function defaultState() {
    return {
      sujets: {},
      settings: { theme: 'light', defaultView: 'accordion', dailyGoal: 5, dateAdmissibilite: '', dateAdmission: '' },
      log: {},
      lastBackup: '',
    };
  }

  const int = (v, min, max, fallback) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, Math.round(+v))) : fallback);
  const date = (v) => (typeof v === 'string' && DATE_RE.test(v) ? v : '');

  /* Accepte l'ancien format (v1, avec `streak`) comme le nouveau ; ignore tout ce qui est invalide. */
  function normalizeState(raw) {
    const st = defaultState();
    if (!raw || typeof raw !== 'object') return st;
    Object.entries(raw.sujets || {}).forEach(([id, u]) => {
      if (!u || typeof u !== 'object') return;
      st.sujets[id] = {
        status: int(u.status, 0, 3, 0),
        note: typeof u.note === 'string' ? u.note : '',
        fav: !!u.fav,
        hard: !!u.hard,
        frequent: !!u.frequent,
        updatedAt: Number(u.updatedAt) || 0,
        nextReview: date(u.nextReview) || null,
        reviewStep: int(u.reviewStep, 0, INTERVALS.length - 1, 0),
      };
    });
    const s = raw.settings || {};
    st.settings = {
      theme: ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'light',
      defaultView: ['accordion', 'table', 'cards'].includes(s.defaultView) ? s.defaultView : 'accordion',
      dailyGoal: int(s.dailyGoal, 1, 100, 5),
      dateAdmissibilite: date(s.dateAdmissibilite),
      dateAdmission: date(s.dateAdmission),
    };
    st.lastBackup = date(raw.lastBackup);
    if (raw.log && typeof raw.log === 'object') {
      Object.entries(raw.log).forEach(([d, ids]) => {
        if (DATE_RE.test(d) && Array.isArray(ids)) st.log[d] = [...new Set(ids.filter((x) => typeof x === 'string'))];
      });
    } else if (raw.streak && date(raw.streak.lastDate)) {
      // Migration de l'ancienne série : on reconstitue les jours consécutifs.
      const count = int(raw.streak.count, 0, 1000, 0);
      for (let i = 0; i < count; i++) st.log[addDays(raw.streak.lastDate, -i)] = [];
      const n = raw.streak.todayDate === raw.streak.lastDate ? int(raw.streak.todayCount, 0, 500, 0) : 0;
      if (count) st.log[raw.streak.lastDate] = Array.from({ length: n }, (_, i) => `~${i}`);
    }
    return st;
  }

  /* Fusion de deux appareils : pour chaque sujet, la modification la plus récente gagne. */
  function mergeStates(local, incoming) {
    const out = normalizeState(local);
    const inc = normalizeState(incoming);
    Object.entries(inc.sujets).forEach(([id, u]) => {
      const cur = out.sujets[id];
      if (!cur || u.updatedAt > cur.updatedAt) out.sujets[id] = u;
    });
    Object.entries(inc.log).forEach(([d, ids]) => (out.log[d] = [...new Set([...(out.log[d] || []), ...ids])]));
    ['dateAdmissibilite', 'dateAdmission'].forEach((k) => (out.settings[k] = out.settings[k] || inc.settings[k]));
    return out;
  }

  /* Série : jours consécutifs d'activité, encore « vivante » si le dernier jour actif est hier. */
  function streak(log, today) {
    let d = log[today] ? today : addDays(today, -1);
    let n = 0;
    while (log[d]) { n++; d = addDays(d, -1); }
    return n;
  }

  function bestStreak(log) {
    let best = 0, run = 0, prev = null;
    Object.keys(log).sort().forEach((d) => {
      run = prev && addDays(prev, 1) === d ? run + 1 : 1;
      best = Math.max(best, run);
      prev = d;
    });
    return best;
  }

  /* Aucune révision n'est planifiée après le concours : on la ramène à J-2. */
  function capToExam(next, today, exam) {
    if (!exam || exam <= today || next < exam) return next;
    const capped = addDays(exam, -2);
    return capped > today ? capped : addDays(today, 1);
  }

  /* grade : 0 oublié, 1 difficile, 2 bien, 3 facile. reviewStep = index du prochain intervalle. */
  function planReview(u, grade, today, exam) {
    const step = u.reviewStep || 0;
    const last = INTERVALS.length - 1;
    let interval, nextStep;
    if (grade === 0) { interval = 1; nextStep = 1; }
    else if (grade === 1) { interval = INTERVALS[Math.max(0, step - 1)]; nextStep = Math.max(1, step); }
    else if (grade === 3) { interval = INTERVALS[Math.min(last, step + 1)]; nextStep = Math.min(last, step + 2); }
    else { interval = INTERVALS[Math.min(last, step)]; nextStep = Math.min(last, step + 1); }
    return { nextReview: capToExam(addDays(today, interval), today, exam), reviewStep: nextStep, interval };
  }

  const isDue = (u, today) => !!(u && u.status > 0 && u.nextReview && u.nextReview <= today);

  /* Choisit les nouveaux sujets : priorités personnelles d'abord, puis la rubrique la moins entamée. */
  function pickNew(sujets, state, n) {
    const u = (id) => state.sujets[id] || emptySujet();
    const prio = (s) => (u(s.id).frequent ? 4 : 0) + (u(s.id).hard ? 2 : 0) + (u(s.id).fav ? 1 : 0);
    const groups = {};
    sujets.forEach((s) => {
      const g = (groups[s.rubrique] = groups[s.rubrique] || { total: 0, queue: [] });
      g.total++;
      if (u(s.id).status === 0) g.queue.push(s);
    });
    Object.values(groups).forEach((g) => g.queue.sort((a, b) => prio(b) - prio(a)));
    const out = [];
    while (out.length < n) {
      const live = Object.values(groups).filter((g) => g.queue.length);
      if (!live.length) break;
      live.sort((a, b) => prio(b.queue[0]) - prio(a.queue[0]) || b.queue.length / b.total - a.queue.length / a.total);
      out.push(live[0].queue.shift());
    }
    return out;
  }

  /* Rythme nécessaire pour un premier passage des sujets non vus avant la date. */
  function pace(unseen, today, exam) {
    if (!exam) return null;
    const days = daysBetween(today, exam);
    if (days <= 0) return { days, perDay: null };
    // On réserve les 20 % derniers jours aux révisions.
    const studyDays = Math.max(1, Math.floor(days * 0.8));
    return { days, studyDays, perDay: Math.ceil(unseen / studyDays) };
  }

  return { INTERVALS, todayISO, toISO, addDays, daysBetween, emptySujet, defaultState, normalizeState, mergeStates, streak, bestStreak, capToExam, planReview, isDue, pickNew, pace };
});
