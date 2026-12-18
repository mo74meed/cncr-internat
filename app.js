(() => {
  'use strict';

  const STORAGE_KEY = 'internat_residanat_state_v1';
  const SRS_INTERVALS = [1, 3, 7, 21]; // J+1, J+3, J+7, J+21
  const STATUS_LABELS = ['Non vu', 'Lu', 'Consolidé', 'Maîtrisé'];

  // Clean inline SVG icons for each rubrique
  const RUBRIQUE_ICONS = {
    'anatomie': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a4 4 0 0 0-4 4v2a4 4 0 0 0 8 0V6a4 4 0 0 0-4-4Z"/><path d="M6 12v1a6 6 0 0 0 12 0v-1"/><path d="M12 19v3"/><path d="M9 22h6"/></svg>',
    'biologie': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 3h6"/><path d="M10 3v6.5L5 19a2 2 0 0 0 1.8 2.9h10.4A2 2 0 0 0 19 19l-5-9.5V3"/><path d="M7.5 15h9"/></svg>',
    'pathologies-medicales': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>',
    'pathologies-chirurgicales': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 4.5 19.5 9.5"/><path d="M18 3l3 3-9.5 9.5L6 18l2.5-5.5L18 3z"/><path d="M4 20h6"/></svg>',
    'urgences-medicales': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    'urgences-chirurgicales': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>',
  };

  let programme = null;
  let state = loadState();
  let currentRoute = 'dashboard';
  let activePhase = 'all';
  let activeView = state.settings.defaultView || 'accordion';
  let filters = {
    rubrique: 'all',
    specialite: 'all',
    status: 'all',
    onlyFav: false,
    onlyHard: false,
    onlyFrequent: false,
    onlyNotes: false,
  };
  let bookmarkTab = 'fav';
  let searchQuery = '';
  let openAccordions = new Set(['anatomie']);
  let activeModalId = null;
  let deferredPrompt = null;
  let noteSaveTimer = null;

  // --- Utilities ---
  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDaysISO(baseISO, days) {
    const d = new Date(baseISO + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function daysBetween(isoA, isoB) {
    const a = new Date(isoA + 'T00:00:00');
    const b = new Date(isoB + 'T00:00:00');
    return Math.round((b - a) / 86400000);
  }

  function normalizeText(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function hexToRgba(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function showToast(msg) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  // --- Persistence ---
  function defaultState() {
    return {
      sujets: {},
      settings: {
        theme: 'light', // Clear theme by default
        defaultView: 'accordion',
        dailyGoal: 5,
        dateAdmissibilite: '',
        dateAdmission: '',
      },
      streak: {
        count: 0,
        lastDate: '',
        todayCount: 0,
        todayDate: todayISO(),
      },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const def = defaultState();
      return {
        sujets: parsed.sujets || {},
        settings: { ...def.settings, ...(parsed.settings || {}) },
        streak: { ...def.streak, ...(parsed.streak || {}) },
      };
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }

  function getUserSujet(id) {
    return state.sujets[id] || {
      status: 0,
      note: '',
      fav: false,
      hard: false,
      frequent: false,
      updatedAt: null,
      nextReview: null,
      reviewStep: 0,
    };
  }

  function recordDailyActivity() {
    const today = todayISO();
    if (state.streak.todayDate !== today) {
      const yesterday = addDaysISO(today, -1);
      if (state.streak.lastDate === yesterday) {
        state.streak.count += 1;
      } else if (state.streak.lastDate !== today) {
        state.streak.count = 1;
      }
      state.streak.todayDate = today;
      state.streak.todayCount = 1;
      state.streak.lastDate = today;
    } else {
      state.streak.todayCount += 1;
      if (state.streak.count === 0) state.streak.count = 1;
      state.streak.lastDate = today;
    }
    const goal = state.settings.dailyGoal || 5;
    if (state.streak.todayCount === goal) {
      showToast(`Objectif du jour atteint (${goal}/${goal}) !`);
    }
  }

  function updateUserSujet(id, patch, options = {}) {
    const prev = getUserSujet(id);
    const next = { ...prev, ...patch, updatedAt: Date.now() };

    if (options.scheduleSRS) {
      const step = Math.min(prev.reviewStep || 0, SRS_INTERVALS.length - 1);
      const interval = SRS_INTERVALS[step];
      next.nextReview = addDaysISO(todayISO(), interval);
      next.reviewStep = Math.min(step + 1, SRS_INTERVALS.length - 1);
    } else if (patch.status !== undefined && patch.status > 0 && !prev.nextReview) {
      next.nextReview = addDaysISO(todayISO(), SRS_INTERVALS[0]);
      next.reviewStep = 1;
    } else if (patch.status === 0) {
      next.nextReview = null;
      next.reviewStep = 0;
    }

    if (patch.status !== undefined && patch.status !== prev.status) {
      recordDailyActivity();
    }

    state.sujets[id] = next;
    saveState();
    updateGlobalBadges();
  }

  function cycleStatus(id, triggerEl) {
    const cur = getUserSujet(id).status || 0;
    const next = (cur + 1) % 4;
    updateUserSujet(id, { status: next });
    if (triggerEl) {
      triggerEl.classList.remove('pop-anim');
      void triggerEl.offsetWidth;
      triggerEl.classList.add('pop-anim');
    }
    showToast(`Statut : ${STATUS_LABELS[next]}`);
    renderCurrentRoute();
  }

  // --- Theme ---
  function applyTheme() {
    const theme = state.settings.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    const isDark =
      theme === 'dark' ||
      (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.getElementById('theme-icon-sun').classList.toggle('hidden', !isDark);
    document.getElementById('theme-icon-moon').classList.toggle('hidden', isDark);
  }

  // --- Stats & Helpers ---
  function getRubriqueMap() {
    const map = {};
    programme.rubriques.forEach((r) => (map[r.id] = r));
    return map;
  }

  function computeStats(list) {
    const counts = [0, 0, 0, 0];
    let weighted = 0;
    list.forEach((s) => {
      const st = getUserSujet(s.id).status || 0;
      counts[st] += 1;
      weighted += st / 3;
    });
    const total = list.length;
    const pct = total ? Math.round((weighted / total) * 100) : 0;
    const seen = total - counts[0];
    return { total, counts, seen, pct };
  }

  function getDueReviews() {
    const today = todayISO();
    return programme.sujets.filter((s) => {
      const u = getUserSujet(s.id);
      return u.nextReview && u.nextReview <= today && u.status > 0;
    });
  }

  function updateGlobalBadges() {
    if (!programme) return;
    const stats = computeStats(programme.sujets);
    document.getElementById('sidebar-pct').textContent = `${stats.pct}%`;
    document.getElementById('sidebar-progress-fill').style.width = `${stats.pct}%`;
    document.getElementById('sidebar-sub').textContent = `${stats.counts[3]} maîtrisés · ${stats.seen}/${stats.total} vus`;

    const dueCount = getDueReviews().length;
    document.getElementById('badge-due-reviews').textContent = dueCount;
    document.getElementById('mobile-due-dot').classList.toggle('hidden', dueCount === 0);

    const bmCount = programme.sujets.filter((s) => {
      const u = getUserSujet(s.id);
      return u.fav || u.hard;
    }).length;
    document.getElementById('badge-bookmarks').textContent = bmCount;

    const streakText = document.getElementById('sidebar-streak-text');
    if (streakText) {
      const c = state.streak.count || 0;
      streakText.textContent = `Série : ${c} jour${c > 1 ? 's' : ''}`;
    }
  }

  function getFilteredSujets() {
    const q = normalizeText(searchQuery.trim());
    return programme.sujets.filter((s) => {
      if (activePhase !== 'all' && s.phase !== activePhase) return false;
      if (filters.rubrique !== 'all' && s.rubrique !== filters.rubrique) return false;
      if (filters.specialite !== 'all' && (s.specialite || '') !== filters.specialite) return false;

      const u = getUserSujet(s.id);
      if (filters.status !== 'all' && u.status !== Number(filters.status)) return false;
      if (filters.onlyFav && !u.fav) return false;
      if (filters.onlyHard && !u.hard) return false;
      if (filters.onlyFrequent && !u.frequent) return false;
      if (filters.onlyNotes && !u.note.trim()) return false;

      if (q) {
        const hay = normalizeText(`${s.titre} ${s.specialite || ''} ${s.numero}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  // --- Shared Renderers ---
  function renderStatusPill(id, status) {
    return `<button class="status-pill status-${status}" data-action="cycle-status" data-id="${id}" title="Cliquer pour changer le niveau"><span class="st-dot"></span>${STATUS_LABELS[status]}</button>`;
  }

  function renderMiniRing(pct, color) {
    const r = 19;
    const circ = 2 * Math.PI * r;
    const offset = circ - (pct / 100) * circ;
    return `
      <div class="ring-wrap-sm">
        <svg class="ring-svg" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="5"/>
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}" style="transition: stroke-dashoffset 0.55s ease"/>
        </svg>
        <div class="ring-label"><span class="ring-pct-sm" style="color:${color}">${pct}%</span></div>
      </div>
    `;
  }

  function renderSubjectRow(s, rubMap) {
    const u = getUserSujet(s.id);
    const rub = rubMap[s.rubrique];
    const numBg = hexToRgba(rub.couleur, 0.11);
    return `
      <div class="subject-row" data-id="${s.id}">
        <span class="subject-num" style="color:${rub.couleur}; background:${numBg}">#${s.numero}</span>
        <div class="subject-main" data-action="open-modal" data-id="${s.id}">
          <div class="subject-title">${escapeHTML(s.titre)}</div>
          <div class="subject-tags">
            ${s.specialite ? `<span class="mini-tag">${escapeHTML(s.specialite)}</span>` : ''}
            ${u.frequent ? `<span class="mini-tag freq">Fréquent</span>` : ''}
            ${u.note.trim() ? `<span class="mini-tag note-tag">Note</span>` : ''}
            ${s.lies && s.lies.length ? `<span class="mini-tag linked">${s.lies.length} lié${s.lies.length > 1 ? 's' : ''}</span>` : ''}
          </div>
        </div>
        <div class="subject-actions">
          <button class="icon-toggle ${u.fav ? 'active-fav' : ''}" data-action="toggle-fav" data-id="${s.id}" title="Favori" aria-label="Favori">
            <svg viewBox="0 0 24 24" fill="${u.fav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
          </button>
          <button class="icon-toggle ${u.hard ? 'active-hard' : ''}" data-action="toggle-hard" data-id="${s.id}" title="Difficile" aria-label="Difficile">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </button>
          <button class="icon-toggle ${u.note.trim() ? 'has-note' : ''}" data-action="open-modal" data-id="${s.id}" title="Ouvrir la fiche / note" aria-label="Note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </button>
          ${renderStatusPill(s.id, u.status)}
        </div>
      </div>
    `;
  }

  // --- Route Renderers ---
  function renderDashboard() {
    const main = document.getElementById('app-main');
    const global = computeStats(programme.sujets);
    const admiss = computeStats(programme.sujets.filter((s) => s.phase === 'admissibilite'));
    const adm = computeStats(programme.sujets.filter((s) => s.phase === 'admission'));
    const due = getDueReviews();

    const r = 56;
    const circ = 2 * Math.PI * r;
    const offset = circ - (global.pct / 100) * circ;

    const p3 = global.total ? (global.counts[3] / global.total) * 100 : 0;
    const p2 = global.total ? (global.counts[2] / global.total) * 100 : 0;
    const p1 = global.total ? (global.counts[1] / global.total) * 100 : 0;

    const today = todayISO();
    const todayCount = state.streak.todayDate === today ? state.streak.todayCount : 0;
    const goal = state.settings.dailyGoal || 5;
    const goalPct = Math.min(100, Math.round((todayCount / goal) * 100));

    const d1 = state.settings.dateAdmissibilite ? daysBetween(today, state.settings.dateAdmissibilite) : null;
    const d2 = state.settings.dateAdmission ? daysBetween(today, state.settings.dateAdmission) : null;

    main.innerHTML = `
      <div class="hero-banner">
        <div class="ring-wrap">
          <svg class="ring-svg" viewBox="0 0 138 138">
            <circle class="ring-bg-hero" cx="69" cy="69" r="${r}"/>
            <circle class="ring-fg-hero" cx="69" cy="69" r="${r}" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
          </svg>
          <div class="ring-label">
            <span class="ring-pct">${global.pct}%</span>
            <span class="ring-sub">Global</span>
          </div>
        </div>

        <div class="hero-content">
          <div class="hero-eyebrow">
            <span class="hero-eyebrow-dot"></span>
            Programme Commun · ${escapeHTML(programme.meta.version)}
          </div>
          <h1 class="hero-title">Tableau de bord</h1>
          <p class="hero-subtitle">${global.seen} sujets abordés sur ${global.total} · ${global.counts[3]} maîtrisés à 100%</p>

          <div class="stacked-bar" aria-label="Répartition des niveaux de maîtrise">
            <div class="stacked-seg seg-3" style="width:${p3}%"></div>
            <div class="stacked-seg seg-2" style="width:${p2}%"></div>
            <div class="stacked-seg seg-1" style="width:${p1}%"></div>
          </div>

          <div class="hero-legend">
            <span class="hero-legend-item"><span class="legend-dot" style="background:#22C55E"></span>Maîtrisé : <strong>${global.counts[3]}</strong></span>
            <span class="hero-legend-item"><span class="legend-dot" style="background:#F59E0B"></span>Consolidé : <strong>${global.counts[2]}</strong></span>
            <span class="hero-legend-item"><span class="legend-dot" style="background:#60A5FA"></span>Lu : <strong>${global.counts[1]}</strong></span>
            <span class="hero-legend-item"><span class="legend-dot" style="background:rgba(255,255,255,0.35)"></span>Non vu : <strong>${global.counts[0]}</strong></span>
          </div>

          <div class="hero-actions">
            <button class="btn btn-white" id="dash-go-prog">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
              Ouvrir le programme
            </button>
            <button class="btn btn-ghost-light" id="dash-go-planning">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
              Voir le planning
            </button>
          </div>
        </div>
      </div>

      <div class="grid-3">
        <div class="card kpi-card">
          <div class="kpi-head">
            <div class="kpi-label-group">
              <span class="kpi-icon red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
              <span class="kpi-title">Objectif du jour</span>
            </div>
            <span class="rubrique-count">${todayCount} / ${goal}</span>
          </div>
          <div>
            <div class="kpi-value">${goalPct}%</div>
            <div class="progress-track" style="margin:10px 0 8px;">
              <div class="progress-fill" style="width:${goalPct}%; background: var(--accent-red);"></div>
            </div>
            <div style="font-size:12.5px; color:var(--text-muted);">
              Série active : <strong>${state.streak.count} jour${state.streak.count > 1 ? 's' : ''}</strong>
            </div>
          </div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-head">
            <div class="kpi-label-group">
              <span class="kpi-icon navy"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></span>
              <span class="kpi-title">Compte à rebours</span>
            </div>
            <button class="btn btn-sm btn-outline" id="dash-edit-dates">Dates</button>
          </div>
          <div class="countdown-pair">
            <div class="countdown-box">
              <div class="countdown-box-label">Admissibilité</div>
              <div class="kpi-value" style="font-size:22px;">${d1 !== null ? (d1 >= 0 ? `J-${d1}` : 'Passée') : '—'}</div>
            </div>
            <div class="countdown-box">
              <div class="countdown-box-label">Admission</div>
              <div class="kpi-value kpi-accent" style="font-size:22px;">${d2 !== null ? (d2 >= 0 ? `J-${d2}` : 'Passée') : '—'}</div>
            </div>
          </div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-head">
            <div class="kpi-label-group">
              <span class="kpi-icon amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></span>
              <span class="kpi-title">À réviser aujourd'hui</span>
            </div>
            <span class="nav-badge accent">${due.length}</span>
          </div>
          <div>
            <p style="font-size:13px; color:var(--text-muted); margin:0 0 12px;">
              ${due.length ? `${due.length} sujet${due.length > 1 ? 's' : ''} en attente de révision espacée (J+1 / J+3 / J+7 / J+21).` : 'Aucune révision espacée en retard. Bravo !'}
            </p>
            <button class="btn btn-sm btn-outline" id="dash-go-reviews">Ouvrir la file</button>
          </div>
        </div>
      </div>

      <div class="section-heading">
        <h2>Progression par phase</h2>
      </div>
      <div class="grid-2">
        <div class="card phase-card" style="--phase-color:#002465" data-jump-phase="admissibilite">
          <div class="phase-card-top">
            <span class="phase-pill" style="background:var(--navy-light); color:var(--navy)">Phase 1 · Admissibilité</span>
            <strong class="tabular" style="font-size:16px; color:var(--navy)">${admiss.pct}%</strong>
          </div>
          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-fill" style="width:${admiss.pct}%"></div>
          </div>
          <div class="rubrique-footer">
            <span>Anatomie, Biologie, Médical, Chirurgical</span>
            <span><strong>${admiss.seen}</strong> / ${admiss.total} vus</span>
          </div>
        </div>

        <div class="card phase-card" style="--phase-color:#C00000" data-jump-phase="admission">
          <div class="phase-card-top">
            <span class="phase-pill" style="background:var(--accent-red-soft); color:var(--accent-red)">Phase 2 · Admission</span>
            <strong class="tabular" style="font-size:16px; color:var(--accent-red)">${adm.pct}%</strong>
          </div>
          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-fill" style="width:${adm.pct}%; background:var(--accent-red)"></div>
          </div>
          <div class="rubrique-footer">
            <span>Urgences médicales &amp; chirurgicales</span>
            <span><strong>${adm.seen}</strong> / ${adm.total} vus</span>
          </div>
        </div>
      </div>

      <div class="section-heading">
        <h2>Progression par rubrique</h2>
      </div>
      <div class="grid-3">
        ${programme.rubriques.map((rub) => {
          const st = computeStats(programme.sujets.filter((s) => s.rubrique === rub.id));
          const icon = RUBRIQUE_ICONS[rub.id] || '';
          const phaseLabel = rub.phase === 'admissibilite' ? 'Admissibilité' : 'Admission';
          return `
            <div class="card rubrique-card" style="--rub-color:${rub.couleur}" data-jump-rubrique="${rub.id}" data-jump-phase="${rub.phase}">
              <div class="rubrique-card-top">
                <div class="rubrique-title-group">
                  <span class="rubrique-icon-badge" style="background:${hexToRgba(rub.couleur, 0.12)}; color:${rub.couleur}">${icon}</span>
                  <div>
                    <div class="rubrique-name">${escapeHTML(rub.nom)}</div>
                    <div class="rubrique-phase-sub">${phaseLabel} · ${st.total} sujets</div>
                  </div>
                </div>
                ${renderMiniRing(st.pct, rub.couleur)}
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${st.pct}%; background:${rub.couleur}"></div>
              </div>
              <div class="rubrique-footer">
                <span><strong>${st.counts[3]}</strong> maîtrisés</span>
                <span>${st.seen} / ${st.total} vus</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    document.getElementById('dash-go-prog').onclick = () => navigateTo('programme');
    document.getElementById('dash-go-planning').onclick = () => navigateTo('planning');
    document.getElementById('dash-go-reviews').onclick = () => navigateTo('reviews');
    document.getElementById('dash-edit-dates').onclick = () => navigateTo('settings');
    main.querySelectorAll('[data-jump-rubrique]').forEach((el) => {
      el.onclick = () => {
        activePhase = el.dataset.jumpPhase;
        filters.rubrique = el.dataset.jumpRubrique;
        filters.specialite = 'all';
        openAccordions.add(el.dataset.jumpRubrique);
        navigateTo('programme');
      };
    });
    main.querySelectorAll('.phase-card').forEach((el) => {
      el.onclick = () => {
        activePhase = el.dataset.jumpPhase;
        filters.rubrique = 'all';
        filters.specialite = 'all';
        navigateTo('programme');
      };
    });
  }

  function renderProgramme() {
    const main = document.getElementById('app-main');
    const rubMap = getRubriqueMap();
    const list = getFilteredSujets();

    const availableSpecs = Array.from(
      new Set(
        programme.sujets
          .filter((s) => (activePhase === 'all' || s.phase === activePhase) && (filters.rubrique === 'all' || s.rubrique === filters.rubrique))
          .map((s) => s.specialite)
          .filter(Boolean)
      )
    );

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Programme</h1>
          <p class="page-subtitle tabular">${list.length} sujet${list.length > 1 ? 's' : ''} affiché${list.length > 1 ? 's' : ''} sur ${programme.sujets.length}</p>
        </div>
        <div class="segmented" aria-label="Mode d'affichage">
          <button class="seg-btn ${activeView === 'accordion' ? 'active' : ''}" data-view="accordion">Accordéon</button>
          <button class="seg-btn ${activeView === 'table' ? 'active' : ''}" data-view="table">Tableau</button>
          <button class="seg-btn ${activeView === 'cards' ? 'active' : ''}" data-view="cards">Cartes</button>
        </div>
      </div>

      <div class="tabs-bar">
        <div class="segmented" aria-label="Phase">
          <button class="seg-btn ${activePhase === 'all' ? 'active' : ''}" data-phase="all">Tout (437)</button>
          <button class="seg-btn ${activePhase === 'admissibilite' ? 'active' : ''}" data-phase="admissibilite">Admissibilité (337)</button>
          <button class="seg-btn ${activePhase === 'admission' ? 'active' : ''}" data-phase="admission">Admission (100)</button>
        </div>
      </div>

      <div class="filters-bar">
        <select id="filter-rubrique" class="filter-select" aria-label="Filtrer par rubrique">
          <option value="all">Toutes les rubriques</option>
          ${programme.rubriques
            .filter((r) => activePhase === 'all' || r.phase === activePhase)
            .map((r) => `<option value="${r.id}" ${filters.rubrique === r.id ? 'selected' : ''}>${escapeHTML(r.nom)}</option>`)
            .join('')}
        </select>

        ${availableSpecs.length ? `
          <select id="filter-spec" class="filter-select" aria-label="Filtrer par spécialité">
            <option value="all">Toutes les spécialités</option>
            ${availableSpecs.map((sp) => `<option value="${escapeHTML(sp)}" ${filters.specialite === sp ? 'selected' : ''}>${escapeHTML(sp)}</option>`).join('')}
          </select>
        ` : ''}

        <select id="filter-status" class="filter-select" aria-label="Filtrer par niveau">
          <option value="all">Tous les niveaux</option>
          ${STATUS_LABELS.map((lbl, idx) => `<option value="${idx}" ${filters.status === String(idx) ? 'selected' : ''}>${lbl}</option>`).join('')}
        </select>

        <button class="filter-chip ${filters.onlyFav ? 'active' : ''}" id="chip-fav">★ Favoris</button>
        <button class="filter-chip ${filters.onlyHard ? 'active' : ''}" id="chip-hard">Difficiles</button>
        <button class="filter-chip ${filters.onlyFrequent ? 'active' : ''}" id="chip-freq">Fréquents</button>
        <button class="filter-chip ${filters.onlyNotes ? 'active' : ''}" id="chip-notes">Avec note</button>
        <button class="btn btn-sm btn-outline" id="btn-reset-filters" style="margin-left:auto;">Réinitialiser</button>
      </div>

      <div id="programme-content"></div>
    `;

    main.querySelectorAll('[data-view]').forEach((b) => {
      b.onclick = () => { activeView = b.dataset.view; renderProgramme(); };
    });
    main.querySelectorAll('[data-phase]').forEach((b) => {
      b.onclick = () => {
        activePhase = b.dataset.phase;
        filters.rubrique = 'all';
        filters.specialite = 'all';
        renderProgramme();
      };
    });
    document.getElementById('filter-rubrique').onchange = (e) => {
      filters.rubrique = e.target.value;
      filters.specialite = 'all';
      renderProgramme();
    };
    const specEl = document.getElementById('filter-spec');
    if (specEl) specEl.onchange = (e) => { filters.specialite = e.target.value; renderProgramme(); };
    document.getElementById('filter-status').onchange = (e) => { filters.status = e.target.value; renderProgramme(); };
    document.getElementById('chip-fav').onclick = () => { filters.onlyFav = !filters.onlyFav; renderProgramme(); };
    document.getElementById('chip-hard').onclick = () => { filters.onlyHard = !filters.onlyHard; renderProgramme(); };
    document.getElementById('chip-freq').onclick = () => { filters.onlyFrequent = !filters.onlyFrequent; renderProgramme(); };
    document.getElementById('chip-notes').onclick = () => { filters.onlyNotes = !filters.onlyNotes; renderProgramme(); };
    document.getElementById('btn-reset-filters').onclick = () => {
      filters = { rubrique: 'all', specialite: 'all', status: 'all', onlyFav: false, onlyHard: false, onlyFrequent: false, onlyNotes: false };
      searchQuery = '';
      document.getElementById('global-search').value = '';
      document.getElementById('clear-search').classList.add('hidden');
      renderProgramme();
    };

    const container = document.getElementById('programme-content');
    if (!list.length) {
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></div>
          <h3>Aucun sujet trouvé</h3>
          <p>Essayez d'élargir vos filtres ou de modifier votre recherche.</p>
        </div>
      `;
      return;
    }

    if (activeView === 'accordion') {
      const groupedByRub = {};
      list.forEach((s) => { (groupedByRub[s.rubrique] = groupedByRub[s.rubrique] || []).push(s); });

      container.innerHTML = programme.rubriques
        .filter((r) => groupedByRub[r.id])
        .map((r) => {
          const rList = groupedByRub[r.id];
          const st = computeStats(rList);
          const isOpen = searchQuery.trim() || filters.rubrique !== 'all' || openAccordions.has(r.id);

          let bodyHTML = '';
          const hasSpecs = rList.some((s) => s.specialite);
          if (hasSpecs) {
            const bySpec = new Map();
            rList.forEach((s) => {
              const sp = s.specialite || 'Général';
              if (!bySpec.has(sp)) bySpec.set(sp, []);
              bySpec.get(sp).push(s);
            });
            for (const [spName, spList] of bySpec.entries()) {
              const spSt = computeStats(spList);
              bodyHTML += `<div class="spec-subheader"><span>${escapeHTML(spName)}</span><span class="tabular">${spSt.seen}/${spSt.total} · ${spSt.pct}%</span></div>`;
              bodyHTML += spList.map((s) => renderSubjectRow(s, rubMap)).join('');
            }
          } else {
            bodyHTML = rList.map((s) => renderSubjectRow(s, rubMap)).join('');
          }

          return `
            <section class="accordion-group ${isOpen ? 'open' : ''}" data-rub="${r.id}">
              <button class="accordion-header" data-action="toggle-accordion" data-rub="${r.id}">
                <div class="accordion-title-wrap">
                  <span class="rubrique-icon-badge" style="width:32px; height:32px; border-radius:9px; background:${hexToRgba(r.couleur, 0.12)}; color:${r.couleur}">${RUBRIQUE_ICONS[r.id] || ''}</span>
                  <span class="accordion-title">${escapeHTML(r.nom)}</span>
                </div>
                <div class="accordion-meta">
                  <div class="accordion-mini-bar"><div class="accordion-mini-fill" style="width:${st.pct}%; background:${r.couleur}"></div></div>
                  <span class="rubrique-count">${st.seen}/${st.total} · ${st.pct}%</span>
                  <svg class="accordion-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
                </div>
              </button>
              <div class="accordion-body">${bodyHTML}</div>
            </section>
          `;
        })
        .join('');
    } else if (activeView === 'table') {
      container.innerHTML = `
        <div class="table-wrap">
          <table class="compact-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Sujet</th>
                <th>Rubrique / Spécialité</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((s) => {
                const u = getUserSujet(s.id);
                const r = rubMap[s.rubrique];
                return `
                  <tr>
                    <td><strong class="tabular" style="color:${r.couleur}">#${s.numero}</strong></td>
                    <td style="cursor:pointer; font-weight:500;" data-action="open-modal" data-id="${s.id}">${escapeHTML(s.titre)}</td>
                    <td><span class="mini-tag" style="color:${r.couleur}; background:${hexToRgba(r.couleur, 0.1)}">${escapeHTML(r.nom)}</span> ${s.specialite ? `<span class="mini-tag">${escapeHTML(s.specialite)}</span>` : ''}</td>
                    <td>${renderStatusPill(s.id, u.status)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="cards-grid">
          ${list.map((s) => {
            const u = getUserSujet(s.id);
            const r = rubMap[s.rubrique];
            return `
              <div class="subject-card" style="--card-accent:${r.couleur}">
                <div>
                  <div class="subject-card-top">
                    <span class="mini-tag tabular" style="color:${r.couleur}; background:${hexToRgba(r.couleur, 0.1)}">${escapeHTML(r.nom)} #${s.numero}</span>
                    ${renderStatusPill(s.id, u.status)}
                  </div>
                  <div class="subject-card-title" data-action="open-modal" data-id="${s.id}">${escapeHTML(s.titre)}</div>
                </div>
                <div class="subject-card-footer">
                  <span style="font-size:12px; color:var(--text-muted); font-weight:500;">${escapeHTML(s.specialite || '')}</span>
                  <div class="subject-actions">
                    <button class="icon-toggle ${u.fav ? 'active-fav' : ''}" data-action="toggle-fav" data-id="${s.id}" title="Favori">
                      <svg viewBox="0 0 24 24" fill="${u.fav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                    </button>
                    <button class="icon-toggle ${u.hard ? 'active-hard' : ''}" data-action="toggle-hard" data-id="${s.id}" title="Difficile">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }
  }

  function renderReviews() {
    const main = document.getElementById('app-main');
    const rubMap = getRubriqueMap();
    const due = getDueReviews();

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">À réviser aujourd'hui</h1>
          <p class="page-subtitle">Révision espacée automatique (J+1 → J+3 → J+7 → J+21)</p>
        </div>
      </div>
      ${due.length === 0 ? `
        <div class="card empty-state">
          <div class="empty-icon" style="background:#DCFCE7; color:#15803D;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6 9 17l-5-5"/></svg>
          </div>
          <h3>Tout est à jour !</h3>
          <p>Aucun sujet n'est dû pour aujourd'hui. Continuez votre progression dans le programme.</p>
          <button class="btn btn-primary" id="rev-go-prog">Aller au programme</button>
        </div>
      ` : `
        <div class="accordion-group open">
          ${due.map((s) => {
            const u = getUserSujet(s.id);
            const r = rubMap[s.rubrique];
            const interval = SRS_INTERVALS[Math.min(u.reviewStep || 0, SRS_INTERVALS.length - 1)];
            return `
              <div class="subject-row">
                <span class="subject-num" style="color:${r.couleur}; background:${hexToRgba(r.couleur, 0.11)}">#${s.numero}</span>
                <div class="subject-main" data-action="open-modal" data-id="${s.id}">
                  <div class="subject-title">${escapeHTML(s.titre)}</div>
                  <div class="subject-tags">
                    <span class="mini-tag">${escapeHTML(r.nom)}</span>
                    <span class="mini-tag linked">Prochain palier : J+${interval}</span>
                  </div>
                </div>
                <div class="subject-actions">
                  ${renderStatusPill(s.id, u.status)}
                  <button class="btn btn-sm btn-primary" data-action="srs-done" data-id="${s.id}">Révisé</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    `;
    const btn = document.getElementById('rev-go-prog');
    if (btn) btn.onclick = () => navigateTo('programme');
  }

  function renderBookmarks() {
    const main = document.getElementById('app-main');
    const rubMap = getRubriqueMap();
    const list = programme.sujets.filter((s) => {
      const u = getUserSujet(s.id);
      if (bookmarkTab === 'fav') return u.fav;
      if (bookmarkTab === 'hard') return u.hard;
      return u.frequent;
    });

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Favoris &amp; Difficiles</h1>
          <p class="page-subtitle">Retrouvez vos sujets prioritaires et vos fiches à retravailler.</p>
        </div>
        <div class="segmented">
          <button class="seg-btn ${bookmarkTab === 'fav' ? 'active' : ''}" data-bm="fav">Favoris</button>
          <button class="seg-btn ${bookmarkTab === 'hard' ? 'active' : ''}" data-bm="hard">Difficiles</button>
          <button class="seg-btn ${bookmarkTab === 'freq' ? 'active' : ''}" data-bm="freq">Fréquents</button>
        </div>
      </div>
      ${list.length === 0 ? `
        <div class="card empty-state">
          <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></div>
          <h3>Aucun sujet dans cette liste</h3>
          <p>Marquez des sujets comme favoris, difficiles ou fréquents depuis le programme.</p>
        </div>
      ` : `
        <div class="accordion-group open">
          ${list.map((s) => renderSubjectRow(s, rubMap)).join('')}
        </div>
      `}
    `;
    main.querySelectorAll('[data-bm]').forEach((b) => {
      b.onclick = () => { bookmarkTab = b.dataset.bm; renderBookmarks(); };
    });
  }

  function renderPlanning() {
    const main = document.getElementById('app-main');
    const today = todayISO();
    const dAdmiss = state.settings.dateAdmissibilite;
    const daysLeft = dAdmiss ? daysBetween(today, dAdmiss) : null;
    const remaining = programme.sujets.filter((s) => getUserSujet(s.id).status < 3).length;
    const goal = state.settings.dailyGoal || 5;
    const perDay = daysLeft && daysLeft > 0 ? Math.ceil(remaining / daysLeft) : null;

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Planning automatique</h1>
          <p class="page-subtitle">Calculé selon votre objectif quotidien et la date de votre concours.</p>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:20px;">
        <div class="card">
          <h3 style="margin-bottom:10px; font-size:15px;">Rythme recommandé avant l'admissibilité</h3>
          ${daysLeft !== null && daysLeft > 0 ? `
            <div class="kpi-value">${perDay} sujets / jour</div>
            <p style="color:var(--text-muted); margin:10px 0 0; font-size:13.5px;">
              Il vous reste <strong>${remaining} sujets</strong> non maîtrisés et <strong>${daysLeft} jours</strong> avant le ${dAdmiss}.
            </p>
          ` : `
            <p style="color:var(--text-muted); margin:0 0 14px; font-size:13.5px;">Renseignez votre date d'admissibilité dans les paramètres pour générer votre rythme quotidien.</p>
            <button class="btn btn-primary btn-sm" id="plan-go-settings">Définir les dates</button>
          `}
        </div>

        <div class="card">
          <h3 style="margin-bottom:10px; font-size:15px;">Estimation au rythme actuel (${goal} / jour)</h3>
          <div class="kpi-value kpi-accent">${Math.ceil(remaining / goal)} jours</div>
          <p style="color:var(--text-muted); margin:10px 0 0; font-size:13.5px;">
            Pour maîtriser les ${remaining} sujets restants à raison de ${goal} sujets par jour.
          </p>
        </div>
      </div>

      <div class="card">
        <h3 style="margin-bottom:14px; font-size:16px;">Reste à maîtriser par rubrique</h3>
        ${programme.rubriques.map((r) => {
          const rList = programme.sujets.filter((s) => s.rubrique === r.id);
          const rem = rList.filter((s) => getUserSujet(s.id).status < 3).length;
          const pctDone = rList.length ? Math.round(((rList.length - rem) / rList.length) * 100) : 0;
          return `
            <div class="form-row">
              <div style="display:flex; align-items:center; gap:10px; min-width:200px;">
                <span class="rubrique-dot" style="background:${r.couleur}"></span>
                <strong>${escapeHTML(r.nom)}</strong>
              </div>
              <div style="flex:1; max-width:280px;">
                <div class="progress-track"><div class="progress-fill" style="width:${pctDone}%; background:${r.couleur}"></div></div>
              </div>
              <span class="tabular" style="color:var(--text-muted); font-size:13px; font-weight:600; min-width:110px; text-align:right;">${rem} restants / ${rList.length}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
    const btn = document.getElementById('plan-go-settings');
    if (btn) btn.onclick = () => navigateTo('settings');
  }

  function renderSettings() {
    const main = document.getElementById('app-main');
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Paramètres &amp; Sauvegarde</h1>
          <p class="page-subtitle">Toutes vos données restent stockées localement dans votre navigateur.</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3 style="margin-bottom:10px; font-size:16px;">Apparence &amp; Objectifs</h3>
        <div class="form-row">
          <div>
            <strong>Thème</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">Clair par défaut, sombre ou automatique selon le système</div>
          </div>
          <select id="set-theme" class="form-input">
            <option value="light" ${state.settings.theme === 'light' ? 'selected' : ''}>Clair (par défaut)</option>
            <option value="dark" ${state.settings.theme === 'dark' ? 'selected' : ''}>Sombre</option>
            <option value="auto" ${state.settings.theme === 'auto' ? 'selected' : ''}>Système (Auto)</option>
          </select>
        </div>
        <div class="form-row">
          <div><strong>Vue par défaut du programme</strong></div>
          <select id="set-view" class="form-input">
            <option value="accordion" ${state.settings.defaultView === 'accordion' ? 'selected' : ''}>Accordéon</option>
            <option value="table" ${state.settings.defaultView === 'table' ? 'selected' : ''}>Tableau compact</option>
            <option value="cards" ${state.settings.defaultView === 'cards' ? 'selected' : ''}>Grille de cartes</option>
          </select>
        </div>
        <div class="form-row">
          <div><strong>Objectif quotidien (sujets / jour)</strong></div>
          <input type="number" id="set-goal" class="form-input" min="1" max="50" value="${state.settings.dailyGoal}">
        </div>
        <div class="form-row">
          <div><strong>Date d'admissibilité</strong></div>
          <input type="date" id="set-date-admiss" class="form-input" value="${state.settings.dateAdmissibilite}">
        </div>
        <div class="form-row">
          <div><strong>Date d'admission</strong></div>
          <input type="date" id="set-date-adm" class="form-input" value="${state.settings.dateAdmission}">
        </div>
      </div>

      <div class="card">
        <h3 style="margin-bottom:10px; font-size:16px;">Sauvegarde JSON &amp; Réinitialisation</h3>
        <div class="form-row">
          <div>
            <strong>Exporter mes données</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">Télécharge un fichier JSON contenant votre progression et vos notes.</div>
          </div>
          <button class="btn btn-primary" id="btn-export-json">Exporter JSON</button>
        </div>
        <div class="form-row">
          <div>
            <strong>Importer une sauvegarde</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">Restaure votre progression depuis un fichier JSON exporté.</div>
          </div>
          <div>
            <input type="file" id="input-import-json" accept="application/json" class="hidden">
            <button class="btn btn-outline" id="btn-import-json">Importer JSON</button>
          </div>
        </div>
        <div class="form-row">
          <div>
            <strong>Remise à zéro</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">Efface toute votre progression locale.</div>
          </div>
          <button class="btn btn-danger" id="btn-reset-all">Tout effacer</button>
        </div>
      </div>
    `;

    document.getElementById('set-theme').onchange = (e) => {
      state.settings.theme = e.target.value;
      saveState();
      applyTheme();
    };
    document.getElementById('set-view').onchange = (e) => {
      state.settings.defaultView = e.target.value;
      activeView = e.target.value;
      saveState();
    };
    document.getElementById('set-goal').onchange = (e) => {
      state.settings.dailyGoal = Math.max(1, Number(e.target.value) || 5);
      saveState();
    };
    document.getElementById('set-date-admiss').onchange = (e) => {
      state.settings.dateAdmissibilite = e.target.value;
      saveState();
      showToast('Date enregistrée');
    };
    document.getElementById('set-date-adm').onchange = (e) => {
      state.settings.dateAdmission = e.target.value;
      saveState();
      showToast('Date enregistrée');
    };

    document.getElementById('btn-export-json').onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `internat-sauvegarde-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Sauvegarde exportée');
    };

    document.getElementById('btn-import-json').onclick = () => document.getElementById('input-import-json').click();
    document.getElementById('input-import-json').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || typeof parsed.sujets !== 'object') throw new Error('Format invalide');
          state = { ...defaultState(), ...parsed };
          saveState();
          applyTheme();
          updateGlobalBadges();
          showToast('Sauvegarde restaurée avec succès');
          renderSettings();
        } catch {
          showToast('Fichier JSON invalide');
        }
      };
      reader.readAsText(file);
    };

    document.getElementById('btn-reset-all').onclick = () => {
      if (confirm('Voulez-vous vraiment effacer toute votre progression et vos notes ?')) {
        state = defaultState();
        saveState();
        applyTheme();
        updateGlobalBadges();
        showToast('Données réinitialisées');
        renderSettings();
      }
    };
  }

  // --- Modal ---
  function openModal(id) {
    const s = programme.sujets.find((x) => x.id === id);
    if (!s) return;
    activeModalId = id;
    const u = getUserSujet(id);
    const rubMap = getRubriqueMap();
    const r = rubMap[s.rubrique];

    document.getElementById('modal-accent-bar').style.background = r.couleur;
    document.getElementById('modal-badges').innerHTML = `
      <span class="mini-tag tabular" style="color:${r.couleur}; background:${hexToRgba(r.couleur, 0.12)}">${escapeHTML(r.nom)} #${s.numero}</span>
      ${s.specialite ? `<span class="mini-tag">${escapeHTML(s.specialite)}</span>` : ''}
    `;
    document.getElementById('modal-title').textContent = s.titre;

    document.querySelectorAll('#modal-status-selector .status-opt').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.status) === u.status);
    });
    document.getElementById('modal-toggle-fav').classList.toggle('active', u.fav);
    document.getElementById('modal-toggle-hard').classList.toggle('active', u.hard);
    document.getElementById('modal-toggle-frequent').classList.toggle('active', u.frequent);
    document.getElementById('modal-note').value = u.note || '';
    document.getElementById('note-saved-hint').textContent = 'Sauvegarde auto';

    const srsInfo = u.nextReview
      ? `Prochaine révision : ${u.nextReview} (palier J+${SRS_INTERVALS[Math.min(u.reviewStep || 0, 3)]})`
      : 'Passez le sujet à « Lu » pour activer la révision espacée.';
    document.getElementById('modal-srs-info').textContent = srsInfo;

    const linkedSec = document.getElementById('modal-linked-section');
    const linkedList = document.getElementById('modal-linked-list');
    if (s.lies && s.lies.length) {
      linkedSec.classList.remove('hidden');
      linkedList.innerHTML = s.lies
        .map((lid) => {
          const ls = programme.sujets.find((x) => x.id === lid);
          if (!ls) return '';
          const lr = rubMap[ls.rubrique];
          return `<button class="linked-item" data-open-linked="${ls.id}"><span>${escapeHTML(ls.titre)}</span><span class="mini-tag" style="color:${lr.couleur}; background:${hexToRgba(lr.couleur, 0.12)}">${escapeHTML(lr.nom)}</span></button>`;
        })
        .join('');
    } else {
      linkedSec.classList.add('hidden');
    }

    document.getElementById('subject-modal').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('subject-modal').classList.add('hidden');
    activeModalId = null;
  }

  // --- Navigation & Events ---
  function navigateTo(route) {
    currentRoute = route;
    document.querySelectorAll('[data-route]').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
    renderCurrentRoute();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCurrentRoute() {
    if (!programme) return;
    if (currentRoute === 'dashboard') renderDashboard();
    else if (currentRoute === 'programme') renderProgramme();
    else if (currentRoute === 'reviews') renderReviews();
    else if (currentRoute === 'bookmarks') renderBookmarks();
    else if (currentRoute === 'planning') renderPlanning();
    else if (currentRoute === 'settings') renderSettings();
  }

  function bindGlobalEvents() {
    document.querySelectorAll('[data-route]').forEach((el) => {
      el.onclick = () => navigateTo(el.dataset.route);
    });

    const searchInput = document.getElementById('global-search');
    const clearBtn = document.getElementById('clear-search');
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      clearBtn.classList.toggle('hidden', !searchQuery);
      if (currentRoute !== 'programme' && searchQuery.trim()) {
        navigateTo('programme');
      } else {
        renderCurrentRoute();
      }
    });
    clearBtn.onclick = () => {
      searchQuery = '';
      searchInput.value = '';
      clearBtn.classList.add('hidden');
      renderCurrentRoute();
    };

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === 'Escape' && activeModalId) {
        closeModal();
      }
    });

    document.getElementById('btn-theme-toggle').onclick = () => {
      const cur = state.settings.theme;
      state.settings.theme = cur === 'dark' ? 'light' : 'dark';
      saveState();
      applyTheme();
      showToast(state.settings.theme === 'dark' ? 'Mode sombre activé' : 'Mode clair activé');
    };

    document.getElementById('btn-print').onclick = () => window.print();

    // Delegated clicks inside main
    document.getElementById('app-main').addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      const id = target.dataset.id;

      if (action === 'cycle-status') cycleStatus(id, target);
      else if (action === 'open-modal') openModal(id);
      else if (action === 'toggle-fav') {
        updateUserSujet(id, { fav: !getUserSujet(id).fav });
        renderCurrentRoute();
      } else if (action === 'toggle-hard') {
        updateUserSujet(id, { hard: !getUserSujet(id).hard });
        renderCurrentRoute();
      } else if (action === 'srs-done') {
        updateUserSujet(id, { status: Math.max(1, getUserSujet(id).status) }, { scheduleSRS: true });
        recordDailyActivity();
        saveState();
        showToast('Révision enregistrée !');
        renderCurrentRoute();
      } else if (action === 'toggle-accordion') {
        const rub = target.dataset.rub;
        if (openAccordions.has(rub)) openAccordions.delete(rub);
        else openAccordions.add(rub);
        target.closest('.accordion-group').classList.toggle('open');
      }
    });

    // Modal events
    document.getElementById('modal-close').onclick = closeModal;
    document.getElementById('subject-modal').onclick = (e) => {
      if (e.target.id === 'subject-modal') closeModal();
    };
    document.querySelectorAll('#modal-status-selector .status-opt').forEach((btn) => {
      btn.onclick = () => {
        if (!activeModalId) return;
        updateUserSujet(activeModalId, { status: Number(btn.dataset.status) });
        openModal(activeModalId);
        renderCurrentRoute();
      };
    });
    document.getElementById('modal-toggle-fav').onclick = () => {
      if (!activeModalId) return;
      updateUserSujet(activeModalId, { fav: !getUserSujet(activeModalId).fav });
      openModal(activeModalId);
      renderCurrentRoute();
    };
    document.getElementById('modal-toggle-hard').onclick = () => {
      if (!activeModalId) return;
      updateUserSujet(activeModalId, { hard: !getUserSujet(activeModalId).hard });
      openModal(activeModalId);
      renderCurrentRoute();
    };
    document.getElementById('modal-toggle-frequent').onclick = () => {
      if (!activeModalId) return;
      updateUserSujet(activeModalId, { frequent: !getUserSujet(activeModalId).frequent });
      openModal(activeModalId);
      renderCurrentRoute();
    };
    document.getElementById('modal-srs-done').onclick = () => {
      if (!activeModalId) return;
      updateUserSujet(activeModalId, { status: Math.max(1, getUserSujet(activeModalId).status) }, { scheduleSRS: true });
      recordDailyActivity();
      saveState();
      showToast('Prochaine révision planifiée');
      openModal(activeModalId);
      renderCurrentRoute();
    };
    document.getElementById('modal-note').addEventListener('input', (e) => {
      if (!activeModalId) return;
      updateUserSujet(activeModalId, { note: e.target.value });
      const hint = document.getElementById('note-saved-hint');
      hint.textContent = 'Enregistré ✓';
      clearTimeout(noteSaveTimer);
      noteSaveTimer = setTimeout(() => { hint.textContent = 'Sauvegarde auto'; }, 1500);
    });
    document.getElementById('modal-linked-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-linked]');
      if (btn) openModal(btn.dataset.openLinked);
    });

    // PWA Install
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      document.getElementById('btn-install-pwa').classList.remove('hidden');
    });
    document.getElementById('btn-install-pwa').onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      document.getElementById('btn-install-pwa').classList.add('hidden');
    };
  }

  async function loadProgrammeData() {
    try {
      const res = await fetch('programme.json');
      if (res.ok) return await res.json();
    } catch {
      // Fallback for file:// static usage
    }
    if (window.PROGRAMME_DATA) return window.PROGRAMME_DATA;
    throw new Error('Programme introuvable');
  }

  async function init() {
    applyTheme();
    bindGlobalEvents();
    try {
      programme = await loadProgrammeData();
      document.getElementById('program-version-badge').textContent = programme.meta.version;
      document.getElementById('badge-total-sujets').textContent = programme.meta.total;
      updateGlobalBadges();
      renderCurrentRoute();
    } catch {
      document.getElementById('app-main').innerHTML = `
        <div class="card empty-state">
          <h3>Impossible de charger le programme</h3>
          <p>Assurez-vous que <code>programme.json</code> ou <code>programme-data.js</code> se trouve dans le même dossier.</p>
        </div>
      `;
    }

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  init();
})();
