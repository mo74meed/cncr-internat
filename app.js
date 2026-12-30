(() => {
  'use strict';
  const C = window.Core;
  const KEY = 'internat_residanat_state_v1'; // inchangée : la progression existante est conservée
  const STATUS = ['Non vu', 'Lu', 'Consolidé', 'Maîtrisé'];
  const GRADES = ['Oublié', 'Difficile', 'Bien', 'Facile'];
  const ROUTES = ['dashboard', 'programme', 'map', 'reviews', 'session', 'exam', 'draw', 'bookmarks', 'planning', 'settings'];

  const svg = (d, fill = 'none') => `<svg viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
    warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
  };

  let data, byId, rub, state;
  let route = 'dashboard';
  let phase = 'all';
  let view;
  const blankFilters = () => ({ rubrique: 'all', specialite: 'all', status: 'all', fav: false, hard: false, frequent: false, note: false, due: false });
  let filters = blankFilters();
  let filtersOpen = false;
  let query = '';
  let bookmarkTab = 'fav';
  const open = new Set(['anatomie']);
  const shut = new Set(); // repliées pendant une recherche ou un filtrage
  let shutFor = '';
  let modalId = null;
  let modalList = [];
  let lastFocus = null;
  let draw = { phase: 'all', rubrique: 'all', pool: 'all', id: null, started: 0, stopped: 0, seen: [] };
  let drawTimer = null;
  let session = null; // { queue, i, done, shown }
  let exam = null;    // { phase, ids, i, started, mark, stopped, grades }
  let mapMode = 'level';
  let cardKey = '';
  let deferredPrompt = null;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/’/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const today = () => C.todayISO();
  const user = (id) => state.sujets[id] || C.emptySujet();
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const frDate = (iso, opts = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', opts).replace(/\b1 (?=[a-zéû])/, '1er ');
  const examFor = (s) => (s.phase === 'admission' ? state.settings.dateAdmission : state.settings.dateAdmissibilite);
  const tint = (color) => `--c:${color}`;

  // ---------- Persistance ----------
  function load() {
    try { return C.normalizeState(JSON.parse(localStorage.getItem(KEY))); } catch { return C.defaultState(); }
  }
  let saveWarned = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch { if (!saveWarned) { saveWarned = true; toast('Enregistrement impossible : stockage du navigateur plein ou bloqué. Exportez une sauvegarde.'); } }
  }

  function toast(msg, undo) {
    const box = $('#toast-container');
    while (box.children.length > 2) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.append(msg);
    if (undo) {
      const b = document.createElement('button');
      b.textContent = 'Annuler';
      b.onclick = () => { undo(); el.remove(); };
      el.append(b);
    }
    box.append(el);
    setTimeout(() => el.remove(), undo ? 6000 : 2800);
  }

  // « Annuler » ne rend que ce que l'action a changé : une note ou un favori ajouté ensuite est conservé.
  const UNDOABLE = ['status', 'nextReview', 'reviewStep', 'hard', 'reps', 'lapses'];
  function snapshot(ids) {
    const d = today();
    const prev = ids.map((id) => [id, { ...user(id) }]);
    const fresh = ids.filter((id) => !(state.log[d] || []).includes(id));
    const hadDay = !!state.log[d];
    return () => {
      prev.forEach(([id, u]) => patch(id, Object.fromEntries(UNDOABLE.map((k) => [k, u[k]]))));
      if (state.log[d]) {
        state.log[d] = state.log[d].filter((id) => !fresh.includes(id));
        if (!hadDay && !state.log[d].length) delete state.log[d];
      }
      save(); refresh();
    };
  }

  function logActivity(id) {
    const d = today();
    const list = (state.log[d] = state.log[d] || []);
    if (list.includes(id)) return; // un sujet ne compte qu'une fois par jour
    list.push(id);
    if (list.length === state.settings.dailyGoal) toast(`Objectif du jour atteint : ${list.length} sujets.`);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  function patch(id, changes) {
    state.sujets[id] = { ...user(id), ...changes, updatedAt: Date.now() };
    save();
  }

  function setStatus(id, status) {
    const u = user(id);
    if (u.status === status) return;
    const changes = { status };
    if (status === 0) { changes.nextReview = null; changes.reviewStep = 0; }
    else if (!u.nextReview) { changes.nextReview = C.capToExam(C.addDays(today(), 1), today(), examFor(byId[id])); changes.reviewStep = 1; }
    if (status > u.status) logActivity(id);
    patch(id, changes);
  }

  function review(id, grade) {
    const u = user(id);
    const plan = C.planReview(u, grade, today(), examFor(byId[id]));
    logActivity(id);
    patch(id, { reps: u.reps + 1, lapses: u.lapses + (grade === 0 ? 1 : 0), status: grade === 0 ? 1 : Math.max(1, u.status), nextReview: plan.nextReview, reviewStep: plan.reviewStep, hard: grade === 0 ? true : u.hard });
    return plan;
  }

  // Après un changement de date, aucune révision ne doit rester au-delà du concours
  function capReviews() {
    Object.entries(state.sujets).forEach(([id, u]) => {
      if (byId[id] && u.nextReview) u.nextReview = C.capToExam(u.nextReview, today(), examFor(byId[id]));
    });
  }

  // ---------- Calculs ----------
  function stats(list) {
    const counts = [0, 0, 0, 0];
    list.forEach((s) => counts[user(s.id).status]++);
    const total = list.length;
    const raw = total ? ((counts[1] + 2 * counts[2] + 3 * counts[3]) / (3 * total)) * 100 : 0;
    const pct = raw > 0 && raw < 10 ? raw.toFixed(1).replace('.', ',') : Math.floor(raw);
    return { total, counts, seen: total - counts[0], pct, raw };
  }
  const dueList = () => data.sujets.filter((s) => C.isDue(state.sujets[s.id], today()))
    .sort((a, b) => user(a.id).nextReview.localeCompare(user(b.id).nextReview));
  const todayCount = () => (state.log[today()] || []).length;

  function matches(s) {
    const u = user(s.id);
    const f = filters;
    if (phase !== 'all' && s.phase !== phase) return false;
    if (f.rubrique !== 'all' && s.rubrique !== f.rubrique) return false;
    if (f.specialite !== 'all' && s.specialite !== f.specialite) return false;
    if (f.status !== 'all' && u.status !== +f.status) return false;
    if (f.fav && !u.fav) return false;
    if (f.hard && !u.hard) return false;
    if (f.frequent && !u.frequent) return false;
    if (f.note && !u.note.trim()) return false;
    if (f.due && !C.isDue(u, today())) return false;
    const q = norm(query).trim();
    if (!q) return true;
    if (/^#?\d+$/.test(q)) return String(s.numero) === q.replace('#', '');
    const hay = s.hay + ' ' + norm(u.note);
    return q.split(/\s+/).every((w) => hay.includes(w));
  }

  // Surligne les mots recherchés sans casser les accents
  function highlight(title) {
    const words = norm(query).split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return esc(title);
    let plain = '';
    const map = [];
    [...title].forEach((ch, i) => { for (const c of norm(ch)) { plain += c; map.push(i); } });
    const marks = new Array(title.length).fill(false);
    words.forEach((w) => {
      for (let at = plain.indexOf(w); at !== -1; at = plain.indexOf(w, at + w.length))
        for (let k = at; k < at + w.length; k++) marks[map[k]] = true;
    });
    let out = '', on = false;
    [...title].forEach((ch, i) => {
      if (marks[i] !== on) { out += marks[i] ? '<mark>' : '</mark>'; on = marks[i]; }
      out += esc(ch);
    });
    return out + (on ? '</mark>' : '');
  }

  // ---------- Fragments ----------
  const meter = '<span class="meter" aria-hidden="true"><i></i><i></i><i></i></span>';
  const pill = (id) => `<button class="status-pill status-${user(id).status}" data-action="cycle" data-id="${id}" title="Changer le niveau" aria-label="Niveau : ${STATUS[user(id).status]}. Toucher pour changer">${meter}${STATUS[user(id).status]}</button>`;
  const toggles = (id) => {
    const u = user(id);
    return `<button class="icon-toggle ${u.fav ? 'active-fav' : ''}" data-action="flag" data-flag="fav" data-id="${id}" aria-pressed="${u.fav}" aria-label="Favori" title="Favori">${svg(ICON.star, u.fav ? 'currentColor' : 'none')}</button>
      <button class="icon-toggle ${u.hard ? 'active-hard' : ''}" data-action="flag" data-flag="hard" data-id="${id}" aria-pressed="${u.hard}" aria-label="Difficile" title="Difficile">${svg(ICON.warn)}</button>`;
  };

  // `compact` : file de l'accueil (les marques favori / difficile restent dans la fiche)
  function row(s, { showRub = false, showSpec = true, compact = false } = {}) {
    const u = user(s.id);
    const r = rub[s.rubrique];
    const tags = [
      showRub ? `<span class="mini-tag tint">${esc(r.nom)}</span>` : '',
      showSpec && s.specialite ? `<span class="mini-tag">${esc(s.specialite)}</span>` : '',
      u.frequent ? '<span class="mini-tag freq">Fréquent</span>' : '',
      u.note.trim() ? '<span class="mini-tag note-tag">Note</span>' : '',
      !compact && C.isDue(u, today()) ? '<span class="mini-tag due">À réviser</span>' : '',
    ].join('');
    return `<div class="subject-row${compact ? ' compact' : ''}" data-row="${s.id}" style="${tint(r.couleur)}">
      <span class="subject-num">${s.numero}</span>
      <button class="subject-main" data-action="open" data-id="${s.id}">
        <span class="subject-title">${highlight(s.titre)}</span>
        ${tags ? `<span class="subject-tags">${tags}</span>` : ''}
      </button>
      <div class="subject-actions">${compact ? '' : toggles(s.id)}${pill(s.id)}</div>
    </div>`;
  }

  const header = (title, sub, extra = '') => `<div class="page-header"><div><h1 class="page-title">${title}</h1><p class="page-subtitle">${sub}</p></div>${extra}</div>`;
  const empty = (icon, title, text, action = '') => `<div class="sheet empty-state"><div class="empty-icon">${svg(icon)}</div><h2>${title}</h2><p>${text}</p>${action}</div>`;
  const bar = (pct, color) => `<div class="progress-track"><div class="progress-fill" style="width:${pct}%${color ? `;background:${color}` : ''}"></div></div>`;
  // Barre de répartition par niveau (maîtrisé, consolidé, lu)
  const stack = (st) => `<span class="stack" aria-hidden="true">${[3, 2, 1].map((i) => `<i class="l${i}" style="width:${(st.counts[i] / st.total) * 100}%"></i>`).join('')}</span>`;
  // Un trait par sujet, dans l'ordre du programme
  const ticks = (list) => `<span class="ticks" aria-hidden="true">${list.map((s) => `<i class="l${user(s.id).status}"></i>`).join('')}</span>`;
  const legendLevels = () => STATUS.map((l, i) => `<span><i class="l${i}"></i>${l}</span>`).join('');
  const segmented = (name, current, options) => `<div class="segmented" role="group">${options.map(([v, l]) => `<button class="seg-btn ${v === current ? 'active' : ''}" aria-pressed="${v === current}" data-action="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;

  function heatmap() {
    const t = today();
    const weeks = 18;
    const dow = (new Date(t + 'T12:00:00').getDay() + 6) % 7; // lundi = 0
    const start = C.addDays(t, -(dow + (weeks - 1) * 7));
    const goal = state.settings.dailyGoal;
    let cells = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = C.addDays(start, i);
      if (d > t) break;
      const log = state.log[d];
      const n = log ? log.length : 0;
      const lvl = !log ? 0 : n >= goal * 2 ? 4 : n >= goal ? 3 : n >= goal / 2 ? 2 : 1;
      cells += `<i class="hm hm-${lvl}" title="${frDate(d, { day: 'numeric', month: 'short' })} : ${plural(n, 'sujet')}"></i>`;
    }
    return `<div class="heatmap" role="img" aria-label="Activité des ${weeks} dernières semaines">${cells}</div>`;
  }

  function forecast() {
    const t = today();
    const days = Array.from({ length: 14 }, (_, i) => ({ d: C.addDays(t, i), n: 0 }));
    data.sujets.forEach((s) => {
      const u = state.sujets[s.id];
      if (!u || !u.nextReview || !u.status) return;
      const i = Math.max(0, C.daysBetween(t, u.nextReview));
      if (i < 14) days[i].n++;
    });
    const max = Math.max(1, ...days.map((x) => x.n));
    return `<div class="forecast">${days.map((x, i) => `<div class="fc-col" title="${frDate(x.d)} : ${plural(x.n, 'révision')}"><span>${x.n || ''}</span><i style="height:${Math.max(3, (x.n / max) * 70)}px" class="${i === 0 ? 'now-day' : ''}"></i><small>${i === 0 ? 'Auj.' : new Date(x.d + 'T12:00:00').getDate()}</small></div>`).join('')}</div>`;
  }

  // ---------- Pages ----------
  const pages = {
    dashboard() {
      const all = stats(data.sujets);
      const due = dueList();
      const goal = state.settings.dailyGoal;
      const done = todayCount();
      const fresh = C.pickNew(data.sujets, state, Math.max(0, goal - done));
      const streak = C.streak(state.log, today());
      const total = due.length + fresh.length;
      const first = due[0] || fresh[0];
      const firstRun = !all.seen && !Object.keys(state.log).length;
      const count = (date) => {
        if (!date) return '—';
        const n = C.daysBetween(today(), date);
        return n > 0 ? `J-${n}` : n === 0 ? 'Jour J' : 'Passée';
      };
      const backupOld = all.seen >= 10 && (!state.lastBackup || C.daysBetween(state.lastBackup, today()) >= 14);
      const dateLabel = frDate(today(), { weekday: 'long', day: 'numeric', month: 'long' });

      const headline = !total ? 'Objectif du jour atteint' : firstRun ? (total > 1 ? `Vos ${total} premiers sujets sont prêts` : 'Votre premier sujet est prêt') : `${plural(total, 'sujet')} à travailler`;
      const detail = !total ? 'Aucune révision en attente. Vous pouvez vous arrêter là, ou tirer un sujet au sort.'
        : firstRun ? 'Lisez-les puis notez votre rappel : chacun reviendra au bon moment, à J+1, J+3, J+7 et au-delà.'
        : `${[due.length ? `<b>${plural(due.length, 'révision')}</b>` : '', fresh.length ? `<b>${fresh.length > 1 ? `${fresh.length} nouveaux sujets` : '1 nouveau sujet'}</b>` : ''].filter(Boolean).join(' et ')}. On commence par «\u00a0${esc(first.titre.length > 70 ? first.titre.slice(0, 68).trim() + '…' : first.titre)}\u00a0».`;
      const dayMeter = goal <= 30 ? Array.from({ length: goal }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')
        : `<i class="on" style="flex:${Math.min(done, goal)}"></i><i style="flex:${Math.max(0, goal - done)}"></i>`;

      const phaseBlock = (p, label, date) => {
        const list = data.sujets.filter((s) => s.phase === p);
        const st = stats(list);
        return `<div class="phase">
          <div class="phase-head">
            <button class="phase-name" data-action="jump" data-phase="${p}"><strong>${label}</strong><span>${st.seen} sur ${st.total} vus, ${st.counts[3]} ${st.counts[3] > 1 ? 'maîtrisés' : 'maîtrisé'} (${st.pct} %)</span></button>
            <button class="countdown" data-action="go" data-v="settings"><span class="sr-only">Modifier la date, ${label} : </span><strong>${count(date)}</strong><small>${date ? frDate(date, { day: 'numeric', month: 'short' }) : 'à définir'}</small></button>
          </div>
          ${data.rubriques.filter((r) => r.phase === p).map((r) => {
            const items = data.sujets.filter((s) => s.rubrique === r.id);
            const rs = stats(items);
            return `<button class="rub-row" style="${tint(r.couleur)}" data-action="jump" data-phase="${p}" data-rub="${r.id}">
              <span class="rub-line"><span class="rub-name">${esc(r.nom)}</span><span class="rub-count">${rs.seen}/${rs.total} vus</span><span class="rub-pct">${rs.pct} %</span></span>
              ${ticks(items)}</button>`;
          }).join('')}
        </div>`;
      };

      const queue = (title, list, extra = '') => `<div class="queue-head"><h2>${title}</h2>${extra}</div>
        <div class="sheet rows queue">${list.map((s) => row(s, { showRub: true, showSpec: false, compact: true })).join('')}</div>`;

      return `<div class="home">
      <div class="home-col">
        <section class="now" aria-label="Séance du jour">
          <div class="now-meta"><span>${dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}</span>${streak ? `<span>${plural(streak, 'jour')} d'affilée</span>` : ''}</div>
          <h1>${headline}</h1>
          <p class="now-detail">${detail}</p>
          <div class="day"><span class="day-meter" aria-hidden="true">${dayMeter}</span><span class="tabular">${done} sur ${goal} aujourd'hui</span></div>
          ${total ? '<button class="btn btn-primary btn-lg" data-action="start-session">Lancer la séance guidée</button>'
            : '<button class="btn btn-ghost btn-lg" data-action="go" data-v="draw">Tirer un sujet</button>'}
        </section>

        ${firstRun ? `<ul class="sheet rows setup">
          ${!state.settings.dateAdmissibilite ? '<li><span>Vos dates de concours, pour le compte à rebours et le rythme conseillé</span><button class="link" data-action="go" data-v="settings">Ajouter</button></li>' : ''}
          <li><span>Déjà avancé ? Marquez « Lu » une spécialité entière</span><button class="link" data-action="go" data-v="programme">Programme</button></li>
          <li><span>Nouvel appareil ? Reprenez votre sauvegarde</span><button class="link" data-action="go" data-v="settings">Restaurer</button></li>
        </ul>` : !state.settings.dateAdmissibilite ? '<div class="notice"><span>Ajoutez vos dates de concours pour obtenir le compte à rebours et le rythme conseillé.</span><button class="btn btn-sm btn-outline" data-action="go" data-v="settings">Ajouter les dates</button></div>' : ''}
        ${backupOld ? `<div class="notice"><span>Votre progression n'existe que dans ce navigateur. ${state.lastBackup ? `Dernière sauvegarde : ${frDate(state.lastBackup)}.` : 'Aucune sauvegarde pour le moment.'}</span><button class="btn btn-sm btn-outline" data-action="export">Sauvegarder</button></div>` : ''}

        ${due.length ? queue('À réviser', due.slice(0, 3), `<button class="link" data-action="go" data-v="reviews">Voir les ${due.length}</button>`) : ''}
        ${fresh.length ? queue('Nouveaux sujets proposés', fresh.slice(0, 8)) : ''}
      </div>

      <div class="home-col">
        <section class="atlas">
          <div class="atlas-head"><h2>Le programme</h2><span class="atlas-score">${all.pct} %</span></div>
          <p class="form-sub">${all.seen} ${all.seen > 1 ? 'sujets vus' : 'sujet vu'} sur ${all.total}, ${all.counts[3]} ${all.counts[3] > 1 ? 'maîtrisés' : 'maîtrisé'}. Un trait par sujet.</p>
          <div class="legend">${legendLevels()}</div>
          ${phaseBlock('admissibilite', 'Admissibilité', state.settings.dateAdmissibilite)}${phaseBlock('admission', 'Admission', state.settings.dateAdmission)}
        </section>

        <div class="tools">
          <button class="sheet" data-action="go" data-v="map"><strong>Carte du programme</strong><span>Vos ${data.sujets.length} sujets d'un coup d'œil</span></button>
          <button class="sheet" data-action="go" data-v="exam"><strong>Concours blanc</strong><span>Un sujet par rubrique, chronométré</span></button>
        </div>

        <div class="section-heading"><h2>Activité</h2><span>Meilleure série : ${plural(C.bestStreak(state.log), 'jour')}</span></div>
        <div class="sheet pad">${heatmap()}</div>
      </div></div>`;
    },

    programme() {
      const inPhase = data.sujets.filter((s) => phase === 'all' || s.phase === phase);
      const count = (p) => data.sujets.filter((s) => p === 'all' || s.phase === p).length;
      const active = Object.entries(filters).filter(([, v]) => v !== 'all' && v !== false).length;
      const specs = [...new Set(inPhase.filter((s) => filters.rubrique === 'all' || s.rubrique === filters.rubrique).map((s) => s.specialite).filter(Boolean))];
      const option = (v, l, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
      const chip = (k, l) => `<button class="filter-chip ${filters[k] ? 'active' : ''}" aria-pressed="${filters[k]}" data-action="chip" data-v="${k}">${l}</button>`;
      return `
      ${header('Programme', '<span class="tabular" id="result-count"></span>')}
      <div class="tabs-bar">${segmented('phase', phase, [['all', `Tout <small>${count('all')}</small>`], ['admissibilite', `Admissibilité <small>${count('admissibilite')}</small>`], ['admission', `Admission <small>${count('admission')}</small>`]])}
        <button class="btn btn-outline filters-toggle" data-action="toggle-filters" aria-expanded="${filtersOpen}">Filtres${active ? ` (${active})` : ''}</button></div>
      <div class="filters-bar ${filtersOpen ? 'open' : ''}">
        <select class="filter-select" data-filter="rubrique" aria-label="Rubrique">${option('all', 'Toutes les rubriques', filters.rubrique)}${data.rubriques.filter((r) => phase === 'all' || r.phase === phase).map((r) => option(r.id, r.nom, filters.rubrique)).join('')}</select>
        ${specs.length ? `<select class="filter-select" data-filter="specialite" aria-label="Spécialité">${option('all', 'Toutes les spécialités', filters.specialite)}${specs.map((sp) => option(sp, sp, filters.specialite)).join('')}</select>` : ''}
        <select class="filter-select" data-filter="status" aria-label="Niveau">${option('all', 'Tous les niveaux', filters.status)}${STATUS.map((l, i) => option(i, l, filters.status)).join('')}</select>
        ${chip('fav', '★ Favoris')}${chip('hard', 'Difficiles')}${chip('frequent', 'Fréquents')}${chip('note', 'Avec note')}${chip('due', 'À réviser')}
        ${active || query ? '<button class="link" data-action="reset-filters">Réinitialiser</button>' : ''}
        ${segmented('view', view, [['accordion', 'Liste'], ['table', 'Tableau'], ['cards', 'Cartes']])}
      </div>
      <div id="results"></div>`;
    },

    reviews() {
      const due = dueList();
      return header('Révisions', `Intervalles : ${C.INTERVALS.map((n) => 'J+' + n).join(', ')}`,
        due.length ? '<button class="btn btn-primary" data-action="start-session" data-v="due">Réviser un par un</button>' : '') + (due.length ? `
        <p class="hint">Rappelez-vous le sujet de mémoire, ouvrez-le si besoin, puis notez votre rappel.</p>
        <div class="sheet rows">${due.map((s) => {
          const u = user(s.id), r = rub[s.rubrique], late = C.daysBetween(u.nextReview, today());
          return `<div class="review-card" style="${tint(r.couleur)}">
            <button class="subject-main" data-action="open" data-id="${s.id}"><span class="subject-title">${esc(s.titre)}</span>
              <span class="subject-tags"><span class="mini-tag tint">${esc(r.nom)} ${s.numero}</span>${late > 0 ? `<span class="mini-tag late">${plural(late, 'jour')} de retard</span>` : ''}</span></button>
            ${gradeButtons(s.id)}</div>`;
        }).join('')}</div>` : empty(ICON.check, 'Aucune révision en attente', 'Les sujets que vous marquez « Lu » reviennent ici au bon moment.', '<button class="btn btn-primary" data-action="go" data-v="programme">Ouvrir le programme</button>'))
        + `<div class="section-heading"><h2>Les 14 prochains jours</h2></div><div class="sheet pad">${forecast()}</div>`;
    },

    draw() {
      const s = draw.id && byId[draw.id];
      const option = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
      return header('Tirage au sort', 'Un sujet au hasard, comme le jour du concours : exposez-le de mémoire, chrono en marche.') + `
      <div class="focus"><div class="filters-bar draw-filters">
        <select class="filter-select" data-draw="phase" aria-label="Phase">${option('all', 'Toutes les phases', draw.phase)}${data.phases.map((p) => option(p.id, p.nom, draw.phase)).join('')}</select>
        <select class="filter-select" data-draw="rubrique" aria-label="Rubrique">${option('all', 'Toutes les rubriques', draw.rubrique)}${data.rubriques.filter((r) => draw.phase === 'all' || r.phase === draw.phase).map((r) => option(r.id, r.nom, draw.rubrique)).join('')}</select>
        <select class="filter-select" data-draw="pool" aria-label="Sujets">${option('all', 'Tous les sujets', draw.pool)}${option('seen', 'Déjà vus', draw.pool)}${option('new', 'Non vus', draw.pool)}${option('hard', 'Difficiles', draw.pool)}${option('frequent', 'Fréquents', draw.pool)}</select>
      </div>
      <div class="sheet draw-card" ${s ? `style="${tint(rub[s.rubrique].couleur)}"` : ''}>
        ${s ? `<span class="mini-tag tint">${esc(rub[s.rubrique].nom)}${s.specialite ? ', ' + esc(s.specialite) : ''}, n° ${s.numero}</span>
          <h2>${esc(s.titre)}</h2>
          <div class="chrono tabular" id="chrono">00:00</div>
          ${draw.stopped ? `
            ${user(s.id).note.trim() ? `<div class="draw-note">${linkify(user(s.id).note)}</div>` : '<p class="hint">Aucune note pour ce sujet.</p>'}
            ${draw.graded ? '<p class="hint">Sujet noté.</p>' : `<p class="hint">Comment s'est passé votre exposé ?</p>${gradeButtons(s.id)}`}
            <div class="draw-actions"><button class="btn btn-primary" data-action="draw">Sujet suivant</button><button class="btn btn-outline" data-action="open" data-id="${s.id}">Ouvrir la fiche</button></div>`
          : `<div class="draw-actions"><button class="btn btn-primary" data-action="stop">J'ai terminé</button><button class="btn btn-outline" data-action="draw">Passer</button></div>`}`
        : `<h2>Prêt ?</h2><p class="hint">Choisissez le périmètre ci-dessus puis tirez un sujet.</p><div class="draw-actions"><button class="btn btn-primary btn-lg" data-action="draw">Tirer un sujet</button></div>`}
      </div></div>`;
    },

    map() {
      const weight = (u) => (u.lapses ? Math.min(3, u.lapses) : u.hard ? 1 : 0);
      const cell = (s) => {
        const u = user(s.id);
        const cls = mapMode === 'level' ? `lv-${u.status}` : `wk-${weight(u)}`;
        const label = `${s.numero}. ${s.titre} : ${STATUS[u.status]}${u.lapses ? `, oublié ${u.lapses} fois` : ''}`;
        return `<button class="cell ${cls}${C.isDue(u, today()) ? ' is-due' : ''}" data-action="open" data-id="${s.id}" title="${esc(label)}" aria-label="${esc(label)}">${s.numero}</button>`;
      };
      const legend = mapMode === 'level' ? STATUS.map((l, i) => `<span><i class="lv-${i}"></i>${l}</span>`).join('') + '<span><i class="is-due"></i>À réviser</span>'
        : ['Rien à signaler', 'Difficile ou oublié 1 fois', 'Oublié 2 fois', 'Oublié 3 fois ou plus'].map((l, i) => `<span><i class="wk-${i}"></i>${l}</span>`).join('');
      return header('Carte du programme', 'Les 437 sujets en un coup d\'œil. Touchez une case pour ouvrir la fiche.', segmented('map-mode', mapMode, [['level', 'Niveau'], ['weak', 'Points faibles']]))
        + `<div class="legend map-page-legend">${legend}</div>` + data.rubriques.map((r) => {
          const items = data.sujets.filter((s) => s.rubrique === r.id);
          const specs = [...new Set(items.map((s) => s.specialite || ''))];
          const st = stats(items);
          return `<section class="sheet pad map-card" style="${tint(r.couleur)}"><h2><span class="swatch"></span>${esc(r.nom)} <small class="tabular">${st.seen}/${st.total}</small></h2>${specs.map((sp) => `${sp ? `<div class="map-spec">${esc(sp)}</div>` : ''}<div class="map-grid">${items.filter((s) => (s.specialite || '') === sp).map(cell).join('')}</div>`).join('')}</section>`;
        }).join('');
    },

    session() {
      if (!session) return header('Séance guidée', 'Un sujet à la fois, sans distraction.') + empty(ICON.check, 'Aucune séance en cours', 'Lancez une séance depuis l\'accueil ou les révisions.', '<button class="btn btn-primary" data-action="start-session">Commencer</button>');
      if (session.i >= session.queue.length) {
        const n = session.done.length;
        return header('Séance terminée', `${plural(n, 'sujet')} travaillé${n > 1 ? 's' : ''}.`)
          + `<div class="sheet draw-card"><div class="summary">${GRADES.map((g, i) => `<div class="grade grade-${i}"><strong>${session.done.filter((x) => x === i).length}</strong><small>${g}</small></div>`).join('')}</div>
          <div class="draw-actions"><button class="btn btn-primary" data-action="go" data-v="dashboard">Retour à l'accueil</button><button class="btn btn-outline" data-action="start-session">Nouvelle séance</button></div></div>`;
      }
      const id = session.queue[session.i], s = byId[id], u = user(id), r = rub[s.rubrique];
      return `<h1 class="sr-only">Séance guidée</h1><div class="session-top">${bar((session.i / session.queue.length) * 100)}<span class="tabular">${session.i + 1} / ${session.queue.length}</span></div>
        <div class="sheet draw-card" style="${tint(r.couleur)}">
          <span class="mini-tag tint">${esc(r.nom)}${s.specialite ? ', ' + esc(s.specialite) : ''}, n° ${s.numero}</span>${u.status ? '' : ' <span class="mini-tag due">Nouveau</span>'}
          <h2>${esc(s.titre)}</h2>
          ${session.shown ? `${u.note.trim() ? `<div class="draw-note">${linkify(u.note)}</div>` : '<p class="hint">Aucune note pour ce sujet. Ouvrez la fiche pour en ajouter une.</p>'}
            <p class="hint">${u.status ? 'Comment était votre rappel ?' : 'Après votre lecture, comment le sentez-vous ?'}</p>${gradeButtons(id)}`
            : `<p class="hint">${u.status ? 'Récitez le plan de mémoire avant de regarder.' : 'Nouveau sujet : lisez votre cours, puis continuez.'}</p>
            <div class="draw-actions"><button class="btn btn-primary btn-lg" data-action="reveal">Voir ma note</button></div>`}
          <div class="draw-actions quiet"><button class="btn btn-outline btn-sm" data-action="open" data-id="${id}">Ouvrir la fiche</button><button class="btn btn-outline btn-sm" data-action="skip">Passer</button></div>
          <p class="hint keys">Clavier : Espace pour voir la note, 1 à 4 pour noter.</p>
        </div>`;
    },

    exam() {
      const past = state.exams.slice().reverse().slice(0, 8);
      const history_ = past.length ? `<div class="section-heading"><h2>Vos derniers concours blancs</h2></div><div class="sheet rows">${past.map((e) => `<div class="form-row"><span>${frDate(e.date)}, ${e.phase === 'admission' ? 'admission' : 'admissibilité'}, ${plural(e.count, 'sujet')}</span><strong class="tabular">${e.score} % en ${Math.round(e.seconds / 60)} min</strong></div>`).join('')}</div>` : '';
      if (!exam) return header('Concours blanc', 'Un sujet tiré dans chaque rubrique de la phase, à exposer à la suite. Le score est votre auto-évaluation.') + `
        <div class="exam-grid">${data.phases.map((p) => `<div class="sheet pad exam-phase"><h2>${esc(p.nom)}</h2><ul>${data.rubriques.filter((r) => r.phase === p.id).map((r) => `<li style="${tint(r.couleur)}"><span class="swatch"></span>${esc(r.nom)}</li>`).join('')}</ul><button class="btn btn-primary" data-action="start-exam" data-v="${p.id}">Commencer</button></div>`).join('')}</div>${history_}`;
      if (exam.i >= exam.ids.length) {
        return header('Résultat', `${plural(exam.ids.length, 'sujet')} en ${Math.round((exam.stopped - exam.started) / 60000)} min.`)
          + `<div class="sheet draw-card"><div class="chrono">${exam.score} %</div>${exam.ids.map((id, i) => `<button class="linked-item" data-action="open" data-id="${id}"><span>${esc(byId[id].titre)}</span><span class="mini-tag grade-${exam.grades[i]}">${GRADES[exam.grades[i]]}</span></button>`).join('')}
          <div class="draw-actions quiet"><button class="btn btn-primary" data-action="quit-exam">Terminer</button></div></div>`;
      }
      const s = byId[exam.ids[exam.i]], r = rub[s.rubrique], u = user(s.id);
      return `<h1 class="sr-only">Concours blanc en cours</h1><div class="session-top">${bar((exam.i / exam.ids.length) * 100)}<span class="tabular">${exam.i + 1} / ${exam.ids.length}</span></div>
        <div class="sheet draw-card" style="${tint(r.couleur)}"><span class="mini-tag tint">${esc(r.nom)}</span><h2>${esc(s.titre)}</h2>
        <div class="chrono tabular" id="chrono">00:00</div>
        ${exam.stopped ? `${u.note.trim() ? `<div class="draw-note">${linkify(u.note)}</div>` : ''}<p class="hint">Évaluez votre exposé.</p>${gradeButtons(s.id, 'exam-grade')}`
          : '<div class="draw-actions"><button class="btn btn-primary btn-lg" data-action="exam-stop">J\'ai terminé</button></div>'}
        <div class="draw-actions quiet"><button class="btn btn-outline btn-sm" data-action="quit-exam">Abandonner</button></div></div>`;
    },

    bookmarks() {
      const list = data.sujets.filter((s) => {
        const u = user(s.id);
        if (bookmarkTab === 'weak') return u.lapses > 0 || u.hard;
        return bookmarkTab === 'note' ? u.note.trim() : u[bookmarkTab];
      });
      if (bookmarkTab === 'weak') list.sort((a, b) => user(b.id).lapses - user(a.id).lapses);
      return header('Mes listes', 'Favoris, sujets difficiles, fréquents au concours et notes.', segmented('bm', bookmarkTab, [['fav', 'Favoris'], ['weak', 'Faibles'], ['hard', 'Difficiles'], ['frequent', 'Fréquents'], ['note', 'Notes']]))
        + (list.length ? `<div class="sheet rows">${list.map((s) => row(s, { showRub: true })).join('')}</div>`
          : empty(ICON.star, 'Liste vide', 'Marquez des sujets depuis le programme ou leur fiche.'));
    },

    planning() {
      const t = today();
      const phaseCard = (p, label, date) => {
        const list = data.sujets.filter((s) => s.phase === p);
        const st = stats(list);
        const plan = C.pace(st.counts[0], t, date);
        let body;
        if (!plan) body = `<p class="hint">Date non renseignée.</p><button class="btn btn-primary btn-sm" data-action="go" data-v="settings">Définir la date</button>`;
        else if (plan.days <= 0) body = `<p class="hint">La date du ${frDate(date)} est ${plan.days === 0 ? 'aujourd\'hui. Bon courage !' : 'passée.'}</p>`;
        else body = `<div class="kpi-value">${plan.perDay} <small>nouveaux sujets / jour</small></div>
          <p class="hint">${st.counts[0]} non vus, ${plan.days} jours avant le ${frDate(date)}. Calcul sur ${plan.studyDays} jours : le dernier cinquième reste aux révisions.</p>
          ${plan.perDay > state.settings.dailyGoal ? `<button class="btn btn-outline btn-sm" data-action="set-goal" data-v="${Math.min(100, plan.perDay)}">Passer mon objectif à ${Math.min(100, plan.perDay)} / jour</button>` : ''}`;
        return `<div class="sheet pad pace"><h2>${label}</h2>${body}</div>`;
      };
      const unseen = stats(data.sujets).counts[0];
      const goal = state.settings.dailyGoal;
      return header('Planning', 'Calculé à partir de vos dates et de votre progression.') + `
      <div class="grid-2">${phaseCard('admissibilite', 'Admissibilité', state.settings.dateAdmissibilite)}${phaseCard('admission', 'Admission', state.settings.dateAdmission)}</div>
      <div class="section-heading"><h2>À votre objectif de ${goal} / jour</h2></div><div class="sheet pad">
        <p>${unseen ? `Premier passage des ${unseen} sujets restants terminé vers le <strong>${frDate(C.addDays(t, Math.ceil(unseen / goal)))}</strong> (les révisions du jour comptent aussi dans l'objectif : prévoyez une marge).` : 'Tous les sujets ont été vus au moins une fois.'}</p></div>
      <div class="section-heading"><h2>Reste à voir</h2></div>
      <div class="sheet rows">${data.rubriques.map((r) => {
        const st = stats(data.sujets.filter((s) => s.rubrique === r.id));
        return `<div class="plan-row" style="${tint(r.couleur)}"><span class="swatch"></span><strong>${esc(r.nom)}</strong><span class="tabular">${st.counts[0]} / ${st.total}</span>${bar((st.seen / st.total) * 100, r.couleur)}</div>`;
      }).join('')}</div>`;
    },

    settings() {
      const s = state.settings;
      const select = (key, opts) => `<select class="form-input" id="set-${key}" data-setting="${key}">${opts.map(([v, l]) => `<option value="${v}" ${s[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      const line = (title, sub, control, id) => `<div class="form-row"><div><label ${id ? `for="${id}"` : ''}><strong>${title}</strong></label>${sub ? `<div class="form-sub">${sub}</div>` : ''}</div>${control}</div>`;
      return `<div class="settings">` + header('Réglages', 'Tout reste dans votre navigateur. Aucun compte, aucun serveur.') + `
      <div class="section-heading"><h2>Concours et affichage</h2></div>
      <div class="sheet rows">
        ${line('Date d\'admissibilité', '', `<input type="date" class="form-input" id="set-dateAdmissibilite" data-setting="dateAdmissibilite" value="${s.dateAdmissibilite}">`, 'set-dateAdmissibilite')}
        ${line('Date d\'admission', '', `<input type="date" class="form-input" id="set-dateAdmission" data-setting="dateAdmission" value="${s.dateAdmission}">`, 'set-dateAdmission')}
        ${line('Objectif quotidien', 'Sujets travaillés par jour', `<input type="number" class="form-input" id="set-dailyGoal" data-setting="dailyGoal" min="1" max="100" value="${s.dailyGoal}">`, 'set-dailyGoal')}
        ${line('Thème', '', select('theme', [['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Système']]), 'set-theme')}
        ${line('Vue du programme', '', select('defaultView', [['accordion', 'Liste'], ['table', 'Tableau'], ['cards', 'Cartes']]), 'set-defaultView')}
      </div>
      <div class="section-heading"><h2>Sauvegarde</h2></div>
      <div class="sheet rows">
        ${line('Sauvegarder', state.lastBackup ? `Dernière sauvegarde : ${frDate(state.lastBackup)}` : 'Fichier JSON avec progression et notes', '<button class="btn btn-primary" data-action="export">Exporter</button>')}
        ${line('Fusionner une sauvegarde', 'Pour passer du téléphone à l\'ordinateur : la modification la plus récente de chaque sujet est gardée.', '<button class="btn btn-outline" data-action="import" data-v="merge">Fusionner</button>')}
        ${line('Restaurer une sauvegarde', 'Remplace tout ce qui est sur cet appareil.', '<button class="btn btn-outline" data-action="import" data-v="replace">Restaurer</button>')}
        <input type="file" id="import-file" accept="application/json,.json" class="hidden">
      </div>
      <div class="section-heading"><h2>Exporter et imprimer</h2></div>
      <div class="sheet rows">
        ${line('Tableur', 'Liste des sujets avec niveaux et notes (CSV)', '<button class="btn btn-outline" data-action="csv">Télécharger</button>')}
        ${line('Rappel dans votre agenda', 'Fichier .ics : une séance chaque jour et vos dates de concours', '<span class="inline"><input type="time" class="form-input" id="ics-time" value="20:00" aria-label="Heure du rappel"><button class="btn btn-outline" data-action="ics">Télécharger</button></span>')}
        ${line('Checklist papier', 'Les 437 sujets avec cases à cocher', '<button class="btn btn-outline" data-action="print-list">Imprimer</button>')}
        ${line('Programme officiel', 'PDF de la commission pédagogique', '<a class="btn btn-outline" href="Programme-concours-internat-residanat-Decembre-2026-VF.pdf" target="_blank" rel="noopener">Ouvrir le PDF</a>')}
      </div>
      <div class="section-heading"><h2>Zone sensible</h2></div>
      <div class="sheet rows">
        ${line('Remise à zéro', 'Efface progression et notes', '<button class="btn btn-danger" data-action="reset">Tout effacer</button>')}
      </div>
      <div class="keys shortcuts"><div class="section-heading"><h2>Raccourcis clavier</h2></div>
        <p><kbd>/</kbd> rechercher. Dans une fiche : <kbd>0</kbd> à <kbd>3</kbd> niveau, <kbd>F</kbd> favori, <kbd>D</kbd> difficile, <kbd>←</kbd> <kbd>→</kbd> sujet précédent ou suivant, <kbd>Échap</kbd> fermer.</p></div></div>`;
    },
  };

  const gradeButtons = (id, action = 'grade') => {
    const u = user(id);
    return `<div class="grades">${GRADES.map((g, i) => {
      const p = C.planReview(u, i, today(), examFor(byId[id]));
      const n = C.daysBetween(today(), p.nextReview);
      return `<button class="grade grade-${i}" data-action="${action}" data-id="${id}" data-v="${i}"><strong>${g}</strong><small>J+${n}</small></button>`;
    }).join('')}</div>`;
  };

  const linkify = (text) => esc(text).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);

  // ---------- Résultats du programme ----------
  function renderResults() {
    const box = $('#results');
    if (!box) return;
    const list = data.sujets.filter(matches);
    $('#result-count').textContent = `${plural(list.length, 'sujet')} sur ${data.sujets.length}`;
    if (!list.length) {
      box.innerHTML = empty(ICON.search, 'Aucun sujet trouvé', 'Élargissez la recherche ou les filtres.', '<button class="btn btn-outline" data-action="reset-filters">Tout réinitialiser</button>');
      return;
    }
    const narrowed = !!query.trim() || filters.rubrique !== 'all' || Object.entries(filters).some(([k, v]) => k !== 'rubrique' && v !== 'all' && v !== false);
    const context = JSON.stringify([query, filters, phase]);
    if (context !== shutFor) { shut.clear(); shutFor = context; }
    if (view === 'accordion') {
      box.innerHTML = data.rubriques.map((r) => {
        const items = list.filter((s) => s.rubrique === r.id);
        if (!items.length) return '';
        const st = stats(items);
        const isOpen = narrowed ? !shut.has(r.id) : open.has(r.id);
        let body = '';
        if (isOpen) {
          // Seules les rubriques ouvertes sont construites (rapide sur téléphone)
          let spec = null;
          items.forEach((s) => {
            if (s.specialite && s.specialite !== spec) {
              spec = s.specialite;
              const part = items.filter((x) => x.specialite === spec);
              const unseen = part.filter((x) => user(x.id).status === 0).length;
              body += `<div class="spec-subheader"><span>${esc(spec)} <small class="tabular">${part.length - unseen}/${part.length}</small></span>${unseen ? `<button data-action="bulk" data-rub="${r.id}" data-v="${esc(spec)}">Marquer « Lu »</button>` : ''}</div>`;
            }
            body += row(s, { showSpec: false });
          });
        }
        return `<section class="accordion-group ${isOpen ? 'open' : ''}">
          <button class="accordion-header" data-action="accordion" data-rub="${r.id}" aria-expanded="${isOpen}">
            <span class="swatch" style="${tint(r.couleur)}"></span><span class="accordion-title">${esc(r.nom)}</span>
            ${stack(st)}<span class="rubrique-count">${st.seen}/${st.total}</span><span class="accordion-chevron">${svg(ICON.chevron)}</span>
          </button><div class="accordion-body">${body}</div></section>`;
      }).join('');
    } else if (view === 'table') {
      box.innerHTML = `<div class="table-wrap"><table class="compact-table"><thead><tr><th>#</th><th>Sujet</th><th>Rubrique</th><th>Niveau</th></tr></thead><tbody>${list.map((s) => `<tr data-row="${s.id}" style="${tint(rub[s.rubrique].couleur)}"><td class="subject-num">${s.numero}</td><td><button class="link-title" data-action="open" data-id="${s.id}">${highlight(s.titre)}</button></td><td><span class="mini-tag tint">${esc(rub[s.rubrique].nom)}</span> ${s.specialite ? `<span class="mini-tag">${esc(s.specialite)}</span>` : ''}</td><td>${pill(s.id)}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      box.innerHTML = `<div class="cards-grid">${list.map((s) => `<div class="subject-card" data-row="${s.id}" style="${tint(rub[s.rubrique].couleur)}"><div><div class="subject-card-top"><span class="mini-tag tint">${esc(rub[s.rubrique].nom)} ${s.numero}</span>${pill(s.id)}</div><button class="subject-card-title link-title" data-action="open" data-id="${s.id}">${highlight(s.titre)}</button></div><div class="subject-card-footer"><span class="form-sub">${esc(s.specialite || '')}</span><div class="subject-actions">${toggles(s.id)}</div></div></div>`).join('')}</div>`;
    }
  }

  // ---------- Rendu ----------
  function updateChrome() {
    const all = stats(data.sujets);
    $('#sidebar-pct').textContent = `${all.pct}%`;
    $('#sidebar-progress-fill').style.width = `${all.raw}%`;
    $('#sidebar-sub').textContent = `${all.counts[3]} maîtrisés · ${all.seen}/${all.total} vus`;
    const due = dueList().length;
    $$('[data-due]').forEach((el) => { el.textContent = due > 99 ? '99+' : due; el.classList.toggle('hidden', !due); });
    const s = C.streak(state.log, today());
    $('#sidebar-streak-text').textContent = `Série : ${plural(s, 'jour')}`;
    if (navigator.setAppBadge) (due ? navigator.setAppBadge(due) : navigator.clearAppBadge()).catch(() => {});
  }

  function render() {
    clearInterval(drawTimer);
    const main = $('#app-main');
    main.innerHTML = pages[route]();
    document.body.dataset.page = route;
    // La fiche ne « glisse » que lorsqu'elle change de sujet
    const key = route === 'session' && session ? `s${session.i}` : route === 'exam' && exam ? `e${exam.i}` : route === 'draw' && draw.id ? `d${draw.id}` : '';
    if (key && key !== cardKey) { const card = $('.draw-card', main); if (card) card.classList.add('enter'); }
    cardKey = key;
    if (route === 'programme') renderResults();
    if (route === 'draw' && draw.id) tickChrono(draw.started, draw.stopped);
    if (route === 'exam' && exam && exam.i < exam.ids.length) tickChrono(exam.mark, exam.stopped);
    $$('[data-route]').forEach((el) => {
      const on = el.dataset.route === route;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    updateChrome();
  }

  // Re-rendu après une action sans perdre la position de défilement ni le focus
  function refresh() {
    const y = window.scrollY;
    const a = document.activeElement;
    const key = a && a.dataset && a.dataset.action && !$('#subject-modal').contains(a)
      ? `[data-action="${a.dataset.action}"]` + ['id', 'v', 'flag', 'rub'].map((k) => (a.dataset[k] ? `[data-${k}="${CSS.escape(a.dataset[k])}"]` : '')).join('') : null;
    applyTheme();
    render();
    window.scrollTo(0, y);
    if (key) { const el = $(key, $('#app-main')); if (el) el.focus({ preventScroll: true }); }
    if (modalId) renderModal();
  }

  function tickChrono(from, to) {
    const paint = () => {
      const el = $('#chrono');
      if (!el) return;
      const sec = Math.floor(((to || Date.now()) - from) / 1000);
      el.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    };
    paint();
    if (!to) drawTimer = setInterval(paint, 500);
  }

  function drawSubject() {
    let pool = data.sujets.filter((s) => {
      const u = user(s.id);
      return (draw.phase === 'all' || s.phase === draw.phase) && (draw.rubrique === 'all' || s.rubrique === draw.rubrique) &&
        (draw.pool === 'all' || (draw.pool === 'seen' && u.status > 0) || (draw.pool === 'new' && u.status === 0) || (draw.pool === 'hard' && u.hard) || (draw.pool === 'frequent' && u.frequent));
    });
    if (!pool.length) { draw.id = null; render(); toast('Aucun sujet dans cette sélection.'); return; }
    let rest = pool.filter((s) => !draw.seen.includes(s.id)); // pas de doublon avant d'avoir tout tiré
    if (!rest.length) { draw.seen = []; rest = pool; }
    const pick = rest[Math.floor(Math.random() * rest.length)];
    draw.seen.push(pick.id);
    Object.assign(draw, { id: pick.id, started: Date.now(), stopped: 0, graded: false });
    render();
  }

  // ---------- Séance guidée et concours blanc ----------
  function startSession(onlyDue) {
    const due = dueList().map((s) => s.id);
    const fresh = onlyDue ? [] : C.pickNew(data.sujets, state, Math.max(0, state.settings.dailyGoal - todayCount())).map((s) => s.id);
    const queue = due.concat(fresh);
    if (!queue.length) { toast('Rien à travailler pour le moment : objectif atteint.'); return; }
    session = { queue, i: 0, done: [], shown: false };
    go('session');
  }

  function startExam(p) {
    const ids = data.rubriques.filter((r) => r.phase === p).map((r) => {
      const pool = data.sujets.filter((s) => s.rubrique === r.id);
      return pool[Math.floor(Math.random() * pool.length)].id;
    });
    const now = Date.now();
    exam = { phase: p, ids, i: 0, started: now, mark: now, stopped: 0, grades: [] };
    refresh();
  }

  function gradeExam(grade) {
    review(exam.ids[exam.i], grade);
    exam.grades.push(grade);
    exam.i++;
    const end = exam.stopped;
    if (exam.i < exam.ids.length) { exam.mark = Date.now(); exam.stopped = 0; }
    else {
      exam.stopped = end;
      exam.score = Math.round((exam.grades.reduce((a, b) => a + b, 0) / (3 * exam.ids.length)) * 100);
      state.exams.push({ at: exam.started, date: today(), phase: exam.phase, score: exam.score, seconds: Math.round((end - exam.started) / 1000), count: exam.ids.length });
      save();
    }
    render();
    window.scrollTo(0, 0);
  }

  function printChecklist() {
    const box = (on) => `<span class="pbox">${on ? '✓' : ''}</span>`;
    $('#print-area').innerHTML = `<h1>${esc(data.meta.titre)}</h1><p>${esc(data.meta.version)} · Cases : lu, consolidé, maîtrisé</p>` + data.rubriques.map((r) => {
      let spec = '';
      return `<h2>${esc(r.nom)}</h2><ul>${data.sujets.filter((s) => s.rubrique === r.id).map((s) => {
        const head = s.specialite && s.specialite !== spec ? `<li class="pspec">${esc((spec = s.specialite))}</li>` : '';
        const n = user(s.id).status;
        return `${head}<li>${box(n >= 1)}${box(n >= 2)}${box(n >= 3)} ${s.numero}. ${esc(s.titre)}</li>`;
      }).join('')}</ul>`;
    }).join('');
    document.body.classList.add('print-list');
    window.print();
  }

  // ---------- Fiche sujet ----------
  function openSubject(id, fromList) {
    if (!byId[id]) return;
    if (!modalId) {
      lastFocus = document.activeElement;
      // La liste affichée sert à la navigation précédent / suivant
      modalList = fromList || [...new Set($$('#app-main [data-action="open"]').map((e) => e.dataset.id))];
      history.pushState({ modal: true }, '', `#/${route}/${id}`);
    } else history.replaceState({ modal: true }, '', `#/${route}/${id}`);
    modalId = id;
    if (!modalList.includes(id)) modalList = data.sujets.filter((s) => s.rubrique === byId[id].rubrique).map((s) => s.id);
    renderModal();
    $('#subject-modal').classList.remove('hidden');
    document.body.classList.add('modal-open');
    $('#modal-card').scrollTop = 0;
    $('#modal-close').focus({ preventScroll: true });
  }

  function renderModal() {
    const s = byId[modalId], u = user(modalId), r = rub[s.rubrique];
    const i = modalList.indexOf(modalId);
    const noteFocused = document.activeElement && document.activeElement.id === 'modal-note';
    if (noteFocused) return;
    const toggle = (flag, icon, label) => `<button class="toggle-chip ${u[flag] ? 'active' : ''}" aria-pressed="${u[flag]}" data-action="flag" data-flag="${flag}" data-id="${s.id}">${svg(icon)}<span>${label}</span></button>`;
    $('#modal-card').setAttribute('style', tint(r.couleur));
    $('#modal-card').innerHTML = `<div class="modal-header"><div class="modal-badges"><span class="mini-tag tint">${esc(r.nom)} ${s.numero}</span>${s.specialite ? `<span class="mini-tag">${esc(s.specialite)}</span>` : ''}</div>
        <div class="modal-nav"><button class="btn-icon" data-action="step" data-v="-1" ${i <= 0 ? 'disabled' : ''} aria-label="Sujet précédent">${svg(ICON.left)}</button><button class="btn-icon" data-action="step" data-v="1" ${i >= modalList.length - 1 ? 'disabled' : ''} aria-label="Sujet suivant">${svg(ICON.right)}</button><button class="btn-icon modal-close-btn" id="modal-close" data-action="close" aria-label="Fermer">&times;</button></div></div>
      <div class="modal-body">
      <h2 class="modal-title" id="modal-title">${esc(s.titre)}</h2>
      <div class="modal-section"><span class="modal-label">Niveau de maîtrise</span><div class="status-selector">${STATUS.map((l, n) => `<button class="status-opt ${u.status === n ? 'active' : ''}" aria-pressed="${u.status === n}" data-action="status" data-id="${s.id}" data-status="${n}" data-v="${n}">${l}</button>`).join('')}</div></div>
      <div class="modal-toggles">${toggle('fav', ICON.star, 'Favori')}${toggle('hard', ICON.warn, 'Difficile')}${toggle('frequent', ICON.bolt, 'Fréquent au concours')}</div>
      <div class="modal-section"><span class="modal-label">Réviser maintenant</span>${gradeButtons(s.id)}<p class="hint">${u.nextReview ? `Prochaine révision : ${frDate(u.nextReview)}` : 'Aucune révision planifiée.'}${u.reps ? `. ${plural(u.reps, 'révision')} faite${u.reps > 1 ? 's' : ''}${u.lapses ? `, ${u.lapses} oubli${u.lapses > 1 ? 's' : ''}` : ''}` : ''}</p></div>
      <div class="modal-section"><div class="modal-label-row"><label for="modal-note" class="modal-label">Note personnelle</label><span class="note-saved-hint" id="note-hint">Sauvegarde auto</span></div>
        <textarea id="modal-note" class="modal-textarea" rows="6" placeholder="Plan de l'exposé, points clés, pièges, mnémotechniques, liens…">${esc(u.note)}</textarea>
        ${u.note.trim() ? '' : `<button class="btn btn-outline btn-sm outline-btn" data-action="outline" data-id="${s.id}">Insérer un plan d'exposé</button>`}
        <div class="note-links" id="note-links">${noteLinks(u.note)}</div></div>
      ${s.lies && s.lies.length ? `<div class="modal-section"><span class="modal-label">Sujets liés</span><div class="linked-list">${s.lies.filter((x) => byId[x]).map((x) => `<button class="linked-item" data-action="open" data-id="${x}"><span>${esc(byId[x].titre)}</span><span class="mini-tag tint" style="${tint(rub[byId[x].rubrique].couleur)}">${esc(rub[byId[x].rubrique].nom)}</span></button>`).join('')}</div></div>` : ''}
    </div>`;
  }
  const noteLinks = (text) => (text.match(/https?:\/\/[^\s<>"']+/g) || []).map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`).join('');

  function hideModal() {
    if (!modalId) return;
    $('#subject-modal').classList.add('hidden');
    document.body.classList.remove('modal-open');
    const id = modalId;
    modalId = null;
    refresh();
    const back = $(`#app-main [data-action="open"][data-id="${id}"]`) || lastFocus;
    if (back && back.isConnected) back.focus({ preventScroll: true });
  }
  let closing = false;
  function closeModal() {
    if (closing) return;
    if (history.state && history.state.modal) { closing = true; history.back(); } else hideModal();
  }

  // ---------- Fichiers ----------
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function exportJSON() {
    state.lastBackup = today();
    save();
    download(`internat-sauvegarde-${today()}.json`, JSON.stringify(state, null, 2), 'application/json');
    refresh();
  }
  function exportCSV() {
    const cell = (v) => {
      let t = String(v);
      if (/^[=+\-@]/.test(t)) t = "'" + t; // pas de formule exécutée par le tableur
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [['Rubrique', 'Spécialité', 'N°', 'Sujet', 'Niveau', 'Favori', 'Difficile', 'Fréquent', 'Prochaine révision', 'Note']]
      .concat(data.sujets.map((s) => { const u = user(s.id); return [rub[s.rubrique].nom, s.specialite || '', s.numero, s.titre, STATUS[u.status], u.fav ? 'oui' : '', u.hard ? 'oui' : '', u.frequent ? 'oui' : '', u.nextReview || '', u.note]; }));
    download(`internat-programme-${today()}.csv`, '\ufeff' + lines.map((l) => l.map(cell).join(';')).join('\r\n'), 'text/csv');
  }
  function importFile(file, mode) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !parsed.sujets || typeof parsed.sujets !== 'object' || Array.isArray(parsed.sujets)) throw new Error('format');
        if (mode === 'replace' && !confirm('Remplacer toute la progression de cet appareil par ce fichier ?')) return;
        const before = JSON.stringify(state);
        state = mode === 'merge' ? C.mergeStates(state, parsed) : C.normalizeState(parsed);
        save(); refresh();
        toast(mode === 'merge' ? 'Sauvegarde fusionnée.' : 'Sauvegarde restaurée.', () => { state = C.normalizeState(JSON.parse(before)); save(); refresh(); });
      } catch { toast('Ce fichier n\'est pas une sauvegarde valide.'); }
    };
    reader.readAsText(file);
  }

  // ---------- Événements ----------
  function clearSearch() {
    query = '';
    $('#global-search').value = '';
    $('#clear-search').classList.add('hidden');
  }

  function go(r) {
    if (modalId) { modalId = null; $('#subject-modal').classList.add('hidden'); document.body.classList.remove('modal-open'); }
    route = r;
    if (r !== 'programme') clearSearch();
    if (location.hash !== `#/${r}`) history.pushState({}, '', `#/${r}`);
    render();
    window.scrollTo(0, 0);
  }

  const actions = {
    go: (el) => go(el.dataset.v),
    search: () => { go('programme'); $('#global-search').focus(); },
    jump: (el) => {
      phase = el.dataset.phase;
      filters = blankFilters();
      clearSearch();
      if (el.dataset.rub) { filters.rubrique = el.dataset.rub; open.add(el.dataset.rub); }
      go('programme');
    },
    view: (el) => { view = el.dataset.v; refresh(); },
    phase: (el) => { phase = el.dataset.v; filters.rubrique = filters.specialite = 'all'; refresh(); },
    chip: (el) => { filters[el.dataset.v] = !filters[el.dataset.v]; refresh(); },
    bm: (el) => { bookmarkTab = el.dataset.v; refresh(); },
    'toggle-filters': () => { filtersOpen = !filtersOpen; refresh(); },
    'reset-filters': () => { filters = blankFilters(); phase = 'all'; query = ''; $('#global-search').value = ''; $('#clear-search').classList.add('hidden'); refresh(); },
    accordion: (el) => { const r = el.dataset.rub; const isOpen = el.getAttribute('aria-expanded') === 'true'; if (isOpen) { open.delete(r); shut.add(r); } else { open.add(r); shut.delete(r); }
      if (isOpen) { el.closest('.accordion-group').classList.remove('open'); el.setAttribute('aria-expanded', 'false'); } else refresh(); },
    cycle: (el) => {
      const id = el.dataset.id, next = (user(id).status + 1) % 4, undo = snapshot([id]);
      setStatus(id, next); refresh();
      toast(`${byId[id].titre.slice(0, 38)}${byId[id].titre.length > 38 ? '…' : ''} : ${STATUS[next]}`, undo);
    },
    status: (el) => { const undo = snapshot([el.dataset.id]); setStatus(el.dataset.id, +el.dataset.v); refresh(); toast(`Niveau : ${STATUS[+el.dataset.v]}`, undo); },
    flag: (el) => { patch(el.dataset.id, { [el.dataset.flag]: !user(el.dataset.id)[el.dataset.flag] }); refresh(); },
    bulk: (el) => {
      const ids = data.sujets.filter((s) => s.rubrique === el.dataset.rub && s.specialite === el.dataset.v && user(s.id).status === 0 && matches(s)).map((s) => s.id);
      const undo = snapshot(ids);
      // Rattrapage : n'alimente pas l'objectif du jour, révisions étalées sur une semaine
      ids.forEach((id, i) => patch(id, { status: 1, reviewStep: 1, nextReview: C.capToExam(C.addDays(today(), 1 + (i % 7)), today(), examFor(byId[id])) }));
      refresh(); toast(`${plural(ids.length, 'sujet')} marqués « Lu »`, undo);
    },
    grade: (el) => {
      const id = el.dataset.id, undo = snapshot([id]);
      const plan = review(id, +el.dataset.v);
      if (id === draw.id && draw.stopped) draw.graded = true;
      const inSession = session && session.queue[session.i] === id;
      if (inSession) { session.done.push(+el.dataset.v); session.i++; session.shown = false; }
      if (route === 'draw' && !modalId) drawSubject();
      else { refresh(); if (inSession && !modalId) window.scrollTo(0, 0); }
      toast(`Prochaine révision le ${frDate(plan.nextReview, { day: 'numeric', month: 'long' })}`, !inSession ? undo : () => {
        const at = session ? session.queue.lastIndexOf(id, session.i - 1) : -1;
        if (at === session?.i - 1) { session.i = at; session.done.pop(); session.shown = true; }
        undo();
      });
    },
    draw: () => drawSubject(),
    'map-mode': (el) => { mapMode = el.dataset.v; refresh(); },
    'start-session': (el) => startSession(el.dataset.v === 'due'),
    reveal: () => { session.shown = true; refresh(); },
    skip: () => { session.i++; session.shown = false; render(); },
    'start-exam': (el) => startExam(el.dataset.v),
    'exam-stop': () => { exam.stopped = Date.now(); render(); },
    'exam-grade': (el) => gradeExam(+el.dataset.v),
    'quit-exam': () => { if (exam.i < exam.ids.length && exam.i > 0 && !confirm('Abandonner ce concours blanc ?')) return; exam = null; render(); },
    outline: (el) => { patch(el.dataset.id, { note: C.outline(byId[el.dataset.id]) }); renderModal(); $('#modal-note').focus(); },
    ics: () => download('rappel-internat.ics', C.calendar({ today: today(), time: $('#ics-time').value, admissibilite: state.settings.dateAdmissibilite, admission: state.settings.dateAdmission, url: location.href.split('#')[0] }), 'text/calendar'),
    'print-list': () => printChecklist(),
    stop: () => { draw.stopped = Date.now(); render(); },
    open: (el) => openSubject(el.dataset.id),
    step: (el) => { const id = modalList[modalList.indexOf(modalId) + +el.dataset.v]; if (id) openSubject(id); },
    close: () => closeModal(),
    'set-goal': (el) => { state.settings.dailyGoal = +el.dataset.v; save(); refresh(); },
    export: () => exportJSON(),
    csv: () => exportCSV(),
    import: (el) => { const input = $('#import-file'); input.value = ''; input.dataset.mode = el.dataset.v; input.click(); },
    reset: () => {
      if (!confirm('Effacer toute la progression et les notes de cet appareil ?')) return;
      const before = JSON.stringify(state);
      state = C.defaultState(); save(); refresh();
      toast('Données effacées.', () => { state = C.normalizeState(JSON.parse(before)); save(); refresh(); });
    },
  };

  const isDark = () => state.settings.theme === 'dark' || (state.settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);

  function applyTheme() {
    const t = state.settings.theme;
    document.documentElement.setAttribute('data-theme', t);
    const dark = isDark();
    $('#theme-icon-sun').classList.toggle('hidden', !dark);
    $('#theme-icon-moon').classList.toggle('hidden', dark);
    $('meta[name="theme-color"]').content = dark ? '#0A0F20' : '#F5F7FA';
  }

  function bind() {
    document.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-route]');
      if (nav) return go(nav.dataset.route);
      const el = e.target.closest('[data-action]');
      if (el && !el.disabled) {
        // Safari mobile ne déplace pas le focus sur un bouton touché : on quitte la note
        // avant d'agir, pour que la fiche soit bien redessinée (et la note pas recopiée ailleurs).
        if (document.activeElement && document.activeElement.id === 'modal-note') document.activeElement.blur();
        return actions[el.dataset.action](el);
      }
      if (e.target.id === 'subject-modal') closeModal();
    });
    document.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.filter) {
        filters[el.dataset.filter] = el.value;
        if (el.dataset.filter === 'rubrique') filters.specialite = 'all';
        refresh();
      } else if (el.dataset.draw) {
        draw[el.dataset.draw] = el.value;
        if (el.dataset.draw === 'phase') draw.rubrique = 'all';
        draw.id = null; draw.seen = [];
        render();
      } else if (el.dataset.setting) {
        const k = el.dataset.setting;
        if (el.value === '' && k === 'dailyGoal') { el.value = state.settings.dailyGoal; return; }
        state.settings[k] = el.value;
        state = C.normalizeState(state);
        if (k.startsWith('date')) capReviews();
        if (k === 'defaultView') view = state.settings.defaultView;
        save(); applyTheme(); updateChrome();
        if (k === 'dailyGoal') el.value = state.settings.dailyGoal;
        toast('Enregistré.');
      } else if (el.id === 'import-file' && el.files[0]) importFile(el.files[0], el.dataset.mode);
    });
    document.addEventListener('input', (e) => {
      if (e.target.id === 'modal-note' && modalId) {
        patch(modalId, { note: e.target.value });
        $('#note-hint').textContent = 'Enregistré ✓';
        $('#note-links').innerHTML = noteLinks(e.target.value);
      }
    });

    const search = $('#global-search');
    const clear = $('#clear-search');
    const onSearch = () => {
      query = search.value;
      clear.classList.toggle('hidden', !query);
      if (route !== 'programme') {
        if (!query.trim()) return;
        phase = 'all'; filters = blankFilters();
        route = 'programme'; history.pushState({}, '', '#/programme');
        render();
      } else renderResults();
    };
    search.addEventListener('input', onSearch);
    clear.onclick = () => { search.value = ''; onSearch(); search.focus(); };

    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (modalId) {
        if (e.key === 'Escape') { e.preventDefault(); return closeModal(); }
        if (e.key === 'Tab') { // le focus reste dans la fiche
          const f = $$('button:not([disabled]), textarea, a[href]', $('#modal-card'));
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          return;
        }
        if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
        const pick = (sel) => { const el = $(sel, $('#modal-card')); if (el && !el.disabled) { e.preventDefault(); el.click(); } };
        if (/^[0-3]$/.test(e.key)) pick(`[data-action="status"][data-v="${e.key}"]`);
        else if (e.key === 'f') pick('[data-flag="fav"]');
        else if (e.key === 'd') pick('[data-flag="hard"]');
        else if (e.key === 'ArrowLeft') pick('[data-action="step"][data-v="-1"]');
        else if (e.key === 'ArrowRight') pick('[data-action="step"][data-v="1"]');
        return;
      }
      if (route === 'session' && session && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const el = e.key === ' ' && !session.shown && !e.target.closest('button') ? $('[data-action="reveal"]') : /^[1-4]$/.test(e.key) && session.shown ? $(`#app-main [data-action="grade"][data-v="${e.key - 1}"]`) : null;
        if (el) { e.preventDefault(); return el.click(); }
      }
      if (e.key === '/' && !typing && !e.ctrlKey) { e.preventDefault(); search.focus(); }
      else if (e.key === 'Escape' && typing) document.activeElement.blur();
    });

    window.addEventListener('popstate', () => {
      closing = false;
      const [r, id] = parseHash();
      if (modalId && !id) return hideModal();
      route = r;
      if (r !== 'programme') clearSearch();
      if (id) { if (!modalId) { modalId = id; modalList = [id]; } else modalId = id; renderModal(); $('#subject-modal').classList.remove('hidden'); document.body.classList.add('modal-open'); }
      render();
    });

    $('#btn-theme-toggle').onclick = () => { state.settings.theme = isDark() ? 'light' : 'dark'; save(); refresh(); };
    $('#btn-print').onclick = () => window.print();
    window.addEventListener('afterprint', () => document.body.classList.remove('print-list'));
    window.addEventListener('beforeprint', () => { if (route === 'programme' && view === 'accordion') { data.rubriques.forEach((r) => open.add(r.id)); renderResults(); } });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
    // Deux onglets ouverts : on recharge l'état au lieu de s'écraser
    window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); refresh(); } });
    // Passage à un nouveau jour avec l'application restée ouverte
    let day = today();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && day !== today()) { day = today(); refresh(); } });

    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('#btn-install').classList.remove('hidden'); });
    $('#btn-install').onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      $('#btn-install').classList.add('hidden');
    };
  }

  function parseHash() {
    const [r, id] = location.hash.replace(/^#\/?/, '').split('/');
    return [ROUTES.includes(r) ? r : 'dashboard', byId && byId[id] ? id : null];
  }

  async function loadData() {
    try {
      const res = await fetch('programme.json');
      if (res.ok) return await res.json();
    } catch { /* ouverture en file:// */ }
    if (window.PROGRAMME_DATA) return window.PROGRAMME_DATA;
    // Secours chargé seulement si nécessaire (évite 96 Ko inutiles en ligne)
    await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'programme-data.js'; s.onload = ok; s.onerror = ko; document.head.append(s); });
    return window.PROGRAMME_DATA;
  }

  async function init() {
    state = load();
    view = state.settings.defaultView;
    applyTheme();
    try {
      data = await loadData();
      rub = Object.fromEntries(data.rubriques.map((r) => [r.id, r]));
      byId = Object.fromEntries(data.sujets.map((s) => [s.id, s]));
      data.sujets.forEach((s) => (s.hay = norm(`${s.titre} ${s.specialite || ''} ${rub[s.rubrique].nom}`)));
      $('#program-version-badge').textContent = data.meta.version;
      $('#badge-total-sujets').textContent = data.sujets.length;
      bind();
      const [r, id] = parseHash();
      route = r;
      history.replaceState({}, '', `#/${r}`);
      render();
      if (id) openSubject(id);
    } catch (err) {
      console.error(err);
      $('#app-main').innerHTML = '<div class="sheet empty-state"><h2>Impossible de charger le programme</h2><p>Vérifiez votre connexion puis rechargez la page.</p></div>';
    }
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  init();
})();
