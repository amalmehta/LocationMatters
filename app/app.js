import { METROS, SPRITES, DISTRICT_INDEX, DATA_STATS } from "./data.js";
import { BED_OPTIONS, rentFor, searchLinks, stillToFilter } from "./listings.js";
import {
  makeProjection, boundsFor, voronoiCells, polyArea, centroid, inRing, ringsContaining,
  placeLabels, scaleBar, mapHeight,
} from "./geomap.js";
import { rankMetros, rankDistricts, rankRoommates, ROOMMATE_FACTORS, searchMetros, COMPARE_ROWS } from "./scoring.js";
import {
  FACTORS, DISTRICT_FACTORS, DISTRICT_TAGS, METRO_QUESTIONS, DISTRICT_QUESTIONS, INDUSTRIES, SENIORITY, WORK_MODES,
  BLANK_PROFILE, STEPS, MAX_PRIORITIES, defaultSurvey, defaultDistrictSurvey, normalizeProfile, mergeSurvey,
  profilePrompt, weightsFromPriorities, prioritiesFromWeights, summarize, notesPrompt, applyNotes,
  ROOMMATE_QUESTIONS, blankListing, cleanListing, listingErrors,
} from "./survey.js";

const $ = (sel, root = document) => root.querySelector(sel);

// A thrown render must not blank the app: show the failure in place, keep the rest usable.
function safely(name, fn, fallbackSelector) {
  try {
    return fn();
  } catch (error) {
    console.error(`${name} failed`, error);
    const host = fallbackSelector && $(fallbackSelector);
    if (host) {
      host.innerHTML = `<div class="render-error" role="alert">
        <strong>${esc(name)} couldn't be drawn.</strong>
        <p class="note">${esc(String(error?.message ?? error).slice(0, 160))}</p>
        <button type="button" class="btn small" id="retry-render">Try again</button>
      </div>`;
    }
    return null;
  }
}

// Several inputs can fire per frame while dragging a slider; rank and redraw once.
let frameQueued = false;
const pending = new Set();
function schedule(job) {
  pending.add(job);
  if (frameQueued) return;
  frameQueued = true;
  const flush = () => {
    frameQueued = false;
    const jobs = [...pending];
    pending.clear();
    for (const run of jobs) run();
  };
  // A background tab gets no animation frames, so work queued there would sit
  // unrendered until it came forward. Fall back to a task.
  if (document.hidden) setTimeout(flush, 0);
  else requestAnimationFrame(flush);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
const pop = (p) => (p >= 1 ? p.toFixed(1) + "M" : Math.round(p * 1000) + "K");
const WEIGHT_LABELS = ["Ignore", "Low", "Medium", "High"];

// Photos ship as one sprite sheet per metro; a tile is a background-positioned box.
function tileStyle(metroId, i) {
  const s = SPRITES[metroId];
  if (!s) return "";
  const col = i % s.cols;
  const row = Math.floor(i / s.cols);
  const x = s.cols > 1 ? (col / (s.cols - 1)) * 100 : 0;
  const y = s.rows > 1 ? (row / (s.rows - 1)) * 100 : 0;
  return `background-image:url(${s.sheet});background-size:${s.cols * 100}% ${s.rows * 100}%;background-position:${x}% ${y}%`;
}

const state = {
  profile: { ...BLANK_PROFILE },
  started: false,
  survey: defaultSurvey(),
  districtSurveys: {},
  phase: "guided",
  step: 0,
  visited: 0,
  msg: null,
  mode: "metros",
  metroId: null,
  expanded: new Set(),
  limit: 10,
  explain: { status: "idle", text: "", forKey: "" },
  why: {},
  whyBusy: null,
  tab: "districts",
  search: "",
  shortlist: [],
  shortlistDistricts: [],
  compare: false,
  room: { listings: [], mine: null, draft: null, consent: false, status: "", editing: false, unsub: null },
  metroResult: null,
  forget: "idle", // deleting saved answers: idle | confirm | busy | error
};

const platform = { db: null, doc: null, uid: null, sample: null };
// The Mac app runs the same page with local storage; shared listings need the web version.
const DESKTOP = Boolean(window.locationMatters?.desktop);

/* ---------- Answers panel: guided steps, then a short review list ---------- */

function renderProfile(message = "", tone = "") {
  state.msg = message ? { message, tone } : null;
  renderAnswers();
}

function profileLine() {
  const p = state.profile;
  if (!p.headline) return "";
  return `<div class="profile-head">${esc(p.headline)}</div>
    <p class="note">${esc(SENIORITY[p.seniority] ?? "")} · ${esc(INDUSTRIES[state.survey.industry])} · ${esc(WORK_MODES[state.survey.work_mode])}</p>`;
}

function resumeBox() {
  const reading = state.reading;
  const msg = state.msg;
  return `<div class="resume-box">
    <span class="eyebrow">Quick start from your resume</span>
    ${profileLine()}
    <textarea id="resume-text" placeholder="Paste your resume here and Claude fills in your work details.">${esc(state.resumeDraft ?? "")}</textarea>
    <div class="row">
      <button type="button" class="btn small primary" id="read-resume" ${reading || !platform.sample ? "disabled" : ""}>${reading ? "Reading…" : "Read my resume"}</button>
      <span class="btn small file-label">Upload a file<input type="file" id="resume-file" accept=".pdf,.txt,.md,text/plain,application/pdf"></span>
      ${reading ? `<button type="button" class="btn small" id="stop-resume">Stop</button>` : ""}
    </div>
    ${!platform.sample && platform.checked ? `<p class="note">${DESKTOP ? "Add an Anthropic API key (menu: Location Matters ▸ Anthropic API Key…) to read resumes." : "Resume reading isn't available in this view — just answer the two questions below."}</p>` : ""}
    ${msg ? `<p class="note ${esc(msg.tone)}">${esc(msg.message)}</p>` : `<p class="note">Optional. Your resume text is never saved.</p>`}
  </div>`;
}

function prioritiesHtml() {
  const picked = prioritiesFromWeights(state.survey.weights);
  return `<div class="q"><div class="seg multi wrap">${Object.entries(FACTORS).map(([k, label], i) => `
    <label><input type="checkbox" id="p-${k}" data-priority="${k}" value="${k}" ${picked.includes(k) ? "checked" : ""} ${!picked.includes(k) && picked.length >= MAX_PRIORITIES ? "disabled" : ""}><span>${esc(label)}</span></label>`).join("")}</div>
    <p class="help">${picked.length}/${MAX_PRIORITIES} picked${picked.length >= MAX_PRIORITIES ? " — unpick one to swap" : ""}</p></div>
    <details class="fine"><summary>Fine-tune every factor</summary>${weightsHtml(FACTORS, state.survey.weights, "m")}</details>`;
}

function stepBody(step) {
  const qs = step.qs.map((id) => questionHtml(METRO_QUESTIONS.find((q) => q.id === id), state.survey[id], "m")).join("");
  return (step.resume ? resumeBox() : "") + qs + (step.priorities ? prioritiesHtml() : "");
}

function renderAnswers() {
  const panel = $("#answers");
  if (state.phase === "review") {
    panel.innerHTML = `
      <header><h2>Your answers</h2><button type="button" class="btn small" id="restart">Start over</button></header>
      <form class="survey" id="survey" autocomplete="off">
        ${STEPS.map((step, i) => `
          <details class="section" ${state.open === step.id ? "open" : ""} data-section="${step.id}">
            <summary><span class="s-title">${esc(step.short)}</span><span class="s-sum">${esc(summarize(step, state.survey))}</span></summary>
            <div class="s-body">${stepBody(step)}</div>
          </details>`).join("")}
      </form>`;
    return;
  }
  const step = STEPS[state.step];
  const last = state.step === STEPS.length - 1;
  panel.innerHTML = `
    <div class="step-head">
      <span class="eyebrow">Step ${state.step + 1} of ${STEPS.length}</span>
      <h2 id="step-title" tabindex="-1">${esc(step.title)}</h2>
      <p class="note">${esc(step.intro)}</p>
    </div>
    <form class="survey" id="survey" autocomplete="off">${stepBody(step)}</form>
    <div class="step-nav">
      ${state.step > 0 ? `<button type="button" class="btn small" id="back">Back</button>` : `<span></span>`}
      <div class="dots" aria-hidden="true">${STEPS.map((x, i) => `<i class="${i === state.step ? "on" : i <= state.visited ? "done" : ""}"></i>`).join("")}</div>
      <button type="button" class="btn primary" id="next">${last ? "See my matches" : "Next"}</button>
    </div>`;
}

let resumeCtl = null;

async function readResumeFile(file) {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      pages.push(content.items.map((it) => it.str).join(" "));
    }
    return pages.join("\n\n");
  }
  return file.text();
}

let pdfJsPromise = null;
function loadPdfJs() {
  const base = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  pdfJsPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = base + "pdf.min.js";
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    s.onerror = () => { pdfJsPromise = null; reject(new Error("pdf.js failed to load")); };
    document.head.append(s);
  });
  return pdfJsPromise;
}

const SAMPLE_ERRORS = {
  not_granted: "Resume reading needs your OK to use Claude. Allow it and try again, or fill in the survey by hand.",
  rate_limited: "Too many requests right now. Wait a minute and try again.",
  invalid_json: "Couldn't turn that resume into a profile. Try pasting plain text.",
  prompt_too_large: "That resume is too long. Paste just the experience and skills sections.",
};

async function readResume() {
  const text = ($("#resume-text")?.value ?? "").trim();
  if (text.length < 80) return renderProfile("Paste or upload more of your resume first (at least a few lines).", "warn");
  state.resumeDraft = text;
  state.reading = true;
  resumeCtl = new AbortController();
  renderProfile("Reading your resume. This usually takes 10–40 seconds.");
  try {
    const raw = await platform.sample.json(profilePrompt(text), { signal: resumeCtl.signal, modelTier: "default" });
    const profile = normalizeProfile(raw);
    state.profile = profile;
    state.survey.industry = profile.industry;
    state.survey.work_mode = profile.work_mode;
    state.resumeDraft = "";
    state.reading = false;
    renderProfile("Profile updated. Check the Work answers below, then adjust anything that's off.");
    renderAnswers();
    refreshResults();
    scheduleSave();
  } catch (e) {
    state.reading = false;
    renderProfile(e.code === "cancelled" ? "Stopped." : SAMPLE_ERRORS[e.code] ?? "Couldn't read the resume. Try again in a moment.", e.code === "cancelled" ? "" : "warn");
  }
}

/* ---------- Survey forms ---------- */

function questionHtml(q, value, prefix) {
  const id = `${prefix}-${q.id}`;
  const help = q.help ? `<p class="help">${esc(q.help)}</p>` : "";
  switch (q.type) {
    case "number":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label>${help}
        <div class="input-unit"><input type="number" id="${id}" data-q="${q.id}" min="${q.min}" max="${q.max}" step="${q.step}" value="${value}"><span class="muted mono">${esc(q.unit)}</span></div></div>`;
    case "select":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label>${help}
        <select id="${id}" data-q="${q.id}">${Object.entries(q.options).map(([k, v]) => `<option value="${k}" ${k === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>`;
    case "text":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label>${help}
        <textarea id="${id}" data-q="${q.id}" rows="4" maxlength="2000" placeholder="${esc(q.placeholder ?? "")}">${esc(value ?? "")}</textarea>
        <div class="row"><button type="button" class="btn small" id="apply-notes" ${platform.sample ? "" : "disabled"}>Turn this into answers</button>
        <span class="note" id="notes-out">${esc(state.notesStatus ?? "")}</span></div>
        ${state.notesChanges?.length ? `<ul class="changes">${state.notesChanges.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
        ${state.notesUnhandled?.length ? `<p class="note warn">Couldn't fit into the form, so it won't affect the ranking: ${esc(state.notesUnhandled.join("; "))}</p>` : ""}</div>`;
    case "toggle":
      return `<div class="q"><label class="toggle" for="${id}"><input type="checkbox" id="${id}" data-q="${q.id}" ${value ? "checked" : ""}>${esc(q.label)}</label>${help}</div>`;
    case "choice":
    case "multi": {
      const multi = q.type === "multi";
      const opts = Object.entries(q.options).map(([k, v], i) => {
        const checked = multi ? (value ?? []).includes(k) : String(value) === k;
        return `<label><input type="${multi ? "checkbox" : "radio"}" id="${id}-${i}" name="${id}" data-q="${q.id}" value="${esc(k)}" ${checked ? "checked" : ""}><span>${esc(v)}</span></label>`;
      }).join("");
      return `<div class="q" role="group" aria-labelledby="${id}-l"><span class="q-label" id="${id}-l">${esc(q.label)}</span>${help}<div class="seg ${multi ? "multi" : ""}">${opts}</div></div>`;
    }
  }
  return "";
}

function weightsHtml(factors, weights, prefix) {
  return `<div class="weights">${Object.entries(factors).map(([k, label]) => `
    <div class="weight">
      <label for="${prefix}-w-${k}">${esc(label)}</label>
      <input type="range" id="${prefix}-w-${k}" data-w="${k}" min="0" max="3" step="1" value="${weights[k] ?? 0}">
      <output for="${prefix}-w-${k}" data-v="${weights[k] ?? 0}">${WEIGHT_LABELS[weights[k] ?? 0]}</output>
    </div>`).join("")}</div>`;
}

function readInput(el, form, target) {
  if (el.dataset.priority) {
    const picked = [...form.querySelectorAll("input[data-priority]:checked")].map((i) => i.dataset.priority).slice(0, MAX_PRIORITIES);
    target.weights = weightsFromPriorities(picked);
    renderAnswers();
    return true;
  }
  if (el.dataset.w) {
    target.weights[el.dataset.w] = Number(el.value);
    const out = el.parentElement.querySelector("output");
    out.textContent = WEIGHT_LABELS[el.value];
    out.dataset.v = el.value;
    return true;
  }
  const key = el.dataset.q;
  if (!key) return false;
  if (el.type === "number") {
    const n = Number(el.value);
    if (!Number.isFinite(n) || n < Number(el.min) || n > Number(el.max)) return false;
    target[key] = n;
  } else if (el.type === "checkbox" && el.name) {
    target[key] = [...form.querySelectorAll(`input[name="${el.name}"]:checked`)].map((i) => i.value);
  } else if (el.type === "checkbox") {
    target[key] = el.checked;
  } else {
    target[key] = el.value;
  }
  return true;
}

/* ---------- Results ---------- */

function renderResultsShell() {
  const root = $("#results");
  if (state.mode === "districts") {
    const metro = METROS.find((m) => m.id === state.metroId);
    if (!districtsOf(metro.id).length) {
      root.innerHTML = `<div class="panel district-head">
        <button type="button" class="back" id="back-metros">← All metros</button>
        <h2 style="font-size:26px">Neighborhoods in ${esc(metro.name)}</h2>
        <p class="note"><i class="spinner"></i>Loading ${DISTRICT_INDEX[metro.id]?.count ?? ""} neighborhoods…</p>
      </div>`;
      loadDistricts(metro.id).then(() => {
        if (state.mode === "districts" && state.metroId === metro.id) renderResultsShell();
      });
      return;
    }
    const ds = districtSurvey(metro.id);
    root.innerHTML = `
      <div class="panel district-head">
        <button type="button" class="back" id="back-metros">← All metros</button>
        ${metro.photo ? `<figure class="hero"><img src="${metro.photo.src}" alt="${esc(metro.name)}" width="1200" height="400">
          <figcaption>Photo: ${esc(metro.photo.artist)} · <a href="${esc(metro.photo.license_url || metro.photo.page)}" target="_blank" rel="noopener">${esc(metro.photo.license)}</a> · <a href="${esc(metro.photo.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></figcaption></figure>` : ""}
        <h2 style="font-size:26px">Neighborhoods in ${esc(metro.name)}</h2>
        <p class="note">${DISTRICT_INDEX[metro.id].count} districts, ranked by your neighborhood preferences. Rents are typical 1-bedroom asking rents.</p>
      </div>
      ${DESKTOP ? "" : `<div class="tabs" role="tablist">
        <button type="button" role="tab" data-tab="districts" aria-selected="${state.tab === "districts"}">Neighborhoods</button>
        <button type="button" role="tab" data-tab="roommates" aria-selected="${state.tab === "roommates"}">Roommates${state.room.listings.length ? ` (${state.room.listings.length})` : ""}</button>
      </div>`}
      <div ${state.tab === "roommates" ? "hidden" : ""} id="districts-tab">
      <details class="panel dsurvey" open>
        <summary>Neighborhood preferences</summary>
        <form class="survey" id="dsurvey" autocomplete="off">
          <fieldset>${DISTRICT_QUESTIONS.map((q) => questionHtml(q, ds[q.id], "d")).join("")}</fieldset>
          <fieldset><legend class="eyebrow">How much each thing matters</legend>${weightsHtml(DISTRICT_FACTORS, ds.weights, "d")}</fieldset>
        </form>
      </details>
      <div class="panel" id="dmap-panel" hidden><header><h2>Where they are</h2>
        <span class="scale-key"><span class="eyebrow">Match</span><i class="ramp"></i><span class="note">low</span><span class="note">high</span></span>
      </header><div class="map-wrap" id="dmap"></div></div>
      <div class="panel"><ol class="rank-list" id="dlist"></ol></div>
      </div>
      ${DESKTOP ? "" : `<div class="panel" id="roommates" ${state.tab === "roommates" ? "" : "hidden"}></div>`}`;
    refreshResults();
    renderRoommates();
    watchRoommates();
    return;
  }
  if (!state.started) {
    root.innerHTML = `<div class="panel empty">
      <h2>Your matches will appear here</h2>
      <p class="note">Answer the first step and 150 US metros get ranked for you — cost of living, jobs in your field, climate, hobbies and hazards. Then you can narrow a city down to its neighborhoods.</p>
    </div>`;
    return;
  }
  root.innerHTML = `
    <div class="panel">
      <header><h2>Where you fit</h2><span class="eyebrow" id="ruled-out"></span></header>
      <div class="map-wrap" id="map"></div>
    </div>
    <div id="about-panel"></div>
    <div class="panel" id="explain-panel"></div>
    <div class="panel" id="shortlist-panel" hidden></div>
    <div class="panel">
      <header>
        <h2>Ranked metros</h2>
        <input type="search" id="metro-search" placeholder="Find a city…" aria-label="Find a city" value="${esc(state.search)}">
      </header>
      <ol class="rank-list" id="list"></ol><div class="row" id="more" style="margin-top:10px"></div>
    </div>`;
  refreshResults();
}

function refreshResults() {
  schedule(renderResultsNow);
}

function renderResultsNow() {
  if (state.mode === "districts") return renderDistrictList();
  if (!state.started) return;
  state.metroResult = rankMetros(METROS, state.survey);
  const { ranked, excluded } = state.metroResult;
  $("#ruled-out").textContent = excluded.length ? `${excluded.length} ruled out by dealbreakers` : `${ranked.length} metros ranked`;
  safely("The map", () => renderMap(ranked, excluded), "#map");
  renderMetroList(ranked);
  renderShortlist();
  renderAbout();
  renderExplain();
}

function project(lat, lon) {
  // Equirectangular over the lower 48, x scaled by cos(38°) for shape.
  return [20 + ((lon + 125) / 59) * 620, 16 + ((50 - lat) / 26) * 300];
}
const INSETS = { AK: [40, 330], HI: [120, 330] };
function point(m) {
  if (m.state === "AK" || m.state === "HI") return INSETS[m.state];
  return project(m.location.lat, m.location.lon);
}

function renderMap(ranked, excluded) {
  const top = ranked.slice(0, 10);
  const topIds = new Set(top.map((r) => r.metro.id));
  const dots = [
    ...excluded.map(({ metro }) => { const [x, y] = point(metro); return `<circle class="dot out" cx="${x}" cy="${y}" r="2.5"><title>${esc(metro.name)}: ruled out</title></circle>`; }),
    ...ranked.filter((r) => !topIds.has(r.metro.id)).map((r) => { const [x, y] = point(r.metro); return `<circle class="dot" cx="${x}" cy="${y}" r="2.5"><title>${esc(r.metro.name)}: #${r.rank}, ${r.score.toFixed(0)}</title></circle>`; }),
  ];
  const pins = [...top].reverse().map((r) => {
    const [x, y] = point(r.metro);
    return `<g><circle class="pin ${r.rank <= 3 ? "top3" : ""}" cx="${x}" cy="${y}" r="9" data-metro="${r.metro.id}" data-tip="#${r.rank} ${esc(r.metro.name)} · ${r.score.toFixed(0)}" tabindex="0" role="button" aria-label="#${r.rank} ${esc(r.metro.name)}, score ${r.score.toFixed(0)}"></circle><text class="pin-label" x="${x}" y="${y + 3.5}" text-anchor="middle">${r.rank}</text></g>`;
  });
  $("#map").innerHTML = `
    <svg class="map" viewBox="0 0 660 360" role="img" aria-label="Map of US metros; your top 10 are numbered">
      <rect class="inset" x="20" y="312" width="140" height="38" rx="4"></rect>
      <text class="inset-label" x="52" y="334">AK</text><text class="inset-label" x="132" y="334">HI</text>
      ${dots.join("")}${pins.join("")}
    </svg>
    <div class="tip" hidden></div>
    <div class="map-legend"><span><i style="background:var(--hot)"></i>Top 3</span><span><i style="background:var(--blue)"></i>Top 10</span><span><i style="background:var(--dot)"></i>Other metros</span>${excluded.length ? `<span><i style="border:1px solid var(--dot)"></i>Ruled out</span>` : ""}</div>`;
}

function factorRows(factors, labels) {
  const max = Math.max(...factors.map((f) => f.points), 1);
  return `<ul class="factors">${[...factors].sort((a, b) => b.points - a.points).map((f) => `
    <li class="factor"><span>${esc(labels[f.key])}</span><span class="reason">${esc(f.reason)}</span>
      <span class="bar" title="Fit ${Math.round(f.fit * 100)}%"><i style="width:${(f.points / max) * 100}%"></i></span>
      <span class="pts">+${f.points.toFixed(1)}</span></li>`).join("")}</ul>`;
}

function renderMetroList(ranked) {
  const found = searchMetros(state.metroResult, state.search);
  const shown = found ? found.ranked : ranked.slice(0, state.limit);
  if (found && !found.ranked.length && !found.excluded.length) {
    $("#list").innerHTML = `<li class="note" style="padding:12px 4px">No metro matches "${esc(state.search)}".</li>`;
    $("#more").innerHTML = "";
    return;
  }
  $("#list").innerHTML = shown.map((r) => {
    const m = r.metro;
    const open = state.expanded.has(m.id);
    const starred = state.shortlist.includes(m.id);
    return `<li class="rank-item ${r.rank <= 3 ? "top3" : ""} ${open ? "open" : ""}" id="metro-${m.id}">
      <div class="row-wrap">
      <button type="button" class="rank-row" data-toggle="${m.id}" aria-expanded="${open}">
        <span class="rank-num">${r.rank}</span>
        <span class="with-thumb">${m.photo ? `<span class="thumb city" style="background-image:url(${m.photo.src})" role="img" aria-label="${esc(m.name)}"></span>` : `<span class="thumb city empty"></span>`}<span><span class="rank-name">${esc(m.name)}<small>${m.state}</small></span><br><span class="rank-sub">${money(m.cost.rent_1br)}/mo · ${pop(m.population_m)} people${m.has_districts ? " · neighborhoods available" : ""}</span></span></span>
        <span class="bar" aria-hidden="true"><i style="width:${r.score}%"></i></span>
        <span class="score">${r.score.toFixed(0)}</span>
        <span class="chev" aria-hidden="true">›</span>
      </button>
      <button type="button" class="star ${starred ? "on" : ""}" data-star="${m.id}" aria-pressed="${starred}" aria-label="${starred ? "Remove" : "Add"} ${esc(m.name)} ${starred ? "from" : "to"} shortlist" title="Shortlist">${starred ? "★" : "☆"}</button>
      </div>
      ${open ? `<div class="detail">
        <dl class="stats">
          <div><dt>1BR rent</dt><dd>${money(m.cost.rent_1br)}</dd></div>
          <div><dt>Median home</dt><dd>${money(m.cost.median_home_k * 1000)}</dd></div>
          <div><dt>Cost index</dt><dd>${m.cost.col_index}</dd></div>
          <div><dt>Jan / Jul high</dt><dd>${m.climate.jan_high_f}° / ${m.climate.jul_high_f}°F</dd></div>
          <div><dt>Snow</dt><dd>${m.climate.snow_in}"</dd></div>
          <div><dt>Sunny days</dt><dd>${m.climate.sunny_days}</dd></div>
        </dl>
        ${factorRows(r.factors, FACTORS)}
        ${state.why[m.id] ? `<div class="explain">${esc(state.why[m.id])}</div>` : ""}
        <div class="row">${m.has_districts ? `<button type="button" class="btn small primary" data-districts="${m.id}">Narrow it down to a neighborhood</button>` : `<span class="note">Neighborhood data isn't available for this metro yet.</span>`}
          ${platform.sample ? `<button type="button" class="btn small" data-why="${m.id}" ${state.whyBusy === m.id ? "disabled" : ""}>${state.whyBusy === m.id ? `<i class="spinner"></i>Thinking…` : state.why[m.id] ? "Explain again" : `Why #${r.rank}?`}</button>` : ""}
          ${m.photo ? `<span class="note" style="font-size:11px">Photo: ${esc(m.photo.artist)} · <a href="${esc(m.photo.license_url || m.photo.page)}" target="_blank" rel="noopener">${esc(m.photo.license)}</a></span>` : ""}
        </div>
      </div>` : ""}
    </li>`;
  }).join("");
  if (found?.excluded.length) {
    $("#list").insertAdjacentHTML("beforeend", `<li class="ruled-out"><p class="eyebrow">Ruled out by your dealbreakers</p>
      ${found.excluded.map((e) => `<p class="note"><strong>${esc(e.metro.name)}, ${e.metro.state}</strong> — ${esc(e.reason.toLowerCase())}</p>`).join("")}</li>`);
  }
  $("#more").innerHTML = found ? "" : ranked.length > state.limit
    ? `<button type="button" class="btn small" id="show-more">Show 10 more</button><span class="note">Showing ${state.limit} of ${ranked.length}</span>`
    : "";
}

function renderAbout() {
  const panel = $("#about-panel");
  if (!panel) return;
  const metros = METROS.length;
  const savedOpen = $("#saved-about")?.open ?? false;
  panel.innerHTML = `
    <details class="about">
      <summary>How accurate is this data?</summary>
      <div class="about-body">
        <p class="note">Every number here is an estimate I compiled from published public figures (roughly 2022–2024), not a live feed. Use it to compare places, not to quote.</p>
        <ul class="note about-list">
          <li><strong>Cost, income, climate:</strong> approximate, from Census/BEA, BLS and NOAA-published figures. Rent is a typical 1-bedroom asking price; expect ±15%.</li>
          <li><strong>Ratings out of 5</strong> (walkability, outdoors, culture, food, safety, vibe): my judgment, not measurements.</li>
          <li><strong>Neighborhood rents and commutes:</strong> rough typical values, not listings. The dataset holds a typical 1-bedroom asking rent; studio, 2- and 3-bedroom figures are that number scaled by a national rule of thumb (×0.82, ×1.33, ×1.72), so treat them as ballpark.</li>
          <li><strong>Rental links</strong> open a search on Apartments.com, Zillow or HotPads. Nothing is scraped from them and no listing is stored here; a neighborhood name they don't recognise lands you on their city search.</li>
          <li><strong>Coverage:</strong> ${metros} metros ranked · ${DATA_STATS.metros_with_districts} with neighborhoods · ${DATA_STATS.districts} neighborhoods · ${DATA_STATS.with_photo} with a photo · ${DATA_STATS.located} placed on the map.</li>
          <li><strong>Photos:</strong> Wikimedia Commons, freely licensed, credited under each one. A few neighborhoods have none.</li>
          <li><strong>The ranking is a fixed formula</strong> you can see in each breakdown. Claude only writes explanations; it never changes a score.</li>
        </ul>
      </div>
    </details>
    <details class="about" id="saved-about" ${savedOpen ? "open" : ""}>
      <summary>What's saved, and deleting it</summary>
      <div class="about-body" id="saved-body"></div>
    </details>`;
  renderSaved();
}

// Says plainly what is kept and where, and lets the person delete it.
function renderSaved() {
  const body = $("#saved-body");
  if (!body) return;
  if (!platform.doc) {
    body.innerHTML = `<p class="note">${platform.checked
      ? "Nothing is saved in this view. Your answers stay in this tab and are gone when you close it."
      : "Checking whether answers can be saved…"}</p>`;
    return;
  }
  const where = DESKTOP
    ? "in a file on this Mac (Application Support › Location Matters › answers.json). Anyone using this Mac account can open it."
    : "in your claude.ai account, where only you can read them.";
  const f = state.forget;
  body.innerHTML = `
    <p class="note">Your work profile, survey answers, neighborhood answers and shortlists are saved ${where} Your resume text is never saved.${DESKTOP ? "" : " Roommate listings you post are kept apart from this: delete each one from its city's Roommates tab."} Feedback you send goes to the app's owner and isn't removed here.</p>
    ${f === "confirm"
      ? `<div class="row" role="group" aria-label="Confirm deleting your saved answers">
          <span class="note"><strong>Delete your saved answers?</strong> This can't be undone.</span>
          <button type="button" class="btn small danger" id="forget-yes">Delete</button>
          <button type="button" class="btn small" id="forget-no">Cancel</button>
        </div>`
      : `<div class="row">
          <button type="button" class="btn small" id="forget" ${f === "busy" ? "disabled" : ""}>${f === "busy" ? "Deleting…" : "Delete my saved answers"}</button>
          ${f === "error" ? `<span class="note" role="alert">Couldn't delete. Try again in a moment.</span>` : ""}
        </div>`}`;
}

function renderShortlist() {
  const panel = $("#shortlist-panel");
  if (!panel) return;
  const picks = state.shortlist.map((id) => state.metroResult.ranked.find((r) => r.metro.id === id)).filter(Boolean);
  const hoods = state.shortlistDistricts
    .map((key) => {
      const [metroId, id] = key.split("/");
      const name = DISTRICT_INDEX[metroId]?.names[id];
      const m = METROS.find((x) => x.id === metroId);
      return name && m ? { key, d: { id, name }, m } : null;
    })
    .filter(Boolean);
  panel.hidden = !picks.length && !hoods.length;
  if (panel.hidden) return;
  if (!picks.length) {
    panel.innerHTML = `<header><h2>Shortlist</h2></header>${hoodList(hoods)}`;
    return;
  }
  const compare = state.compare && picks.length > 1;
  panel.innerHTML = `
    <header><h2>Shortlist (${picks.length})</h2>
      ${picks.length > 1 ? `<button type="button" class="btn small" id="toggle-compare">${compare ? "Hide comparison" : "Compare side by side"}</button>` : ""}
    </header>
    <ul class="chips shortlist">${picks.map((r) => `<li><span>${esc(r.metro.name)}, ${r.metro.state}</span> <span class="mono">${r.score.toFixed(0)}</span>
      <button type="button" class="x" data-star="${r.metro.id}" aria-label="Remove ${esc(r.metro.name)}">×</button></li>`).join("")}</ul>
    ${compare ? compareTable(picks) : ""}
    ${hoods.length ? hoodList(hoods) : ""}`;
}

function hoodList(hoods) {
  return `<h3 class="eyebrow" style="margin-top:14px">Neighborhoods (${hoods.length})</h3>
    <ul class="chips shortlist">${hoods.map(({ key, d, m }) => `<li><span>${esc(d.name)}</span> <span class="muted">${esc(m.name)}</span>
      <button type="button" class="x" data-dstar="${key}" aria-label="Remove ${esc(d.name)}">×</button></li>`).join("")}</ul>`;
}

function compareTable(picks) {
  const cols = picks.slice(0, 4);
  const rows = COMPARE_ROWS.map((row) => {
    const values = cols.map((r) => row.get(r));
    let bestIdx = -1;
    if (row.best && row.raw) {
      const raws = cols.map((r) => row.raw(r));
      const target = row.best === "high" ? Math.max(...raws) : Math.min(...raws);
      if (new Set(raws).size > 1) bestIdx = raws.indexOf(target);
    } else if (row.best === "high" && row.label === "Match score") {
      const scores = cols.map((r) => r.score);
      bestIdx = scores.indexOf(Math.max(...scores));
    }
    return `<tr><th scope="row">${esc(row.label)}</th>${values.map((v, i) => `<td class="${i === bestIdx ? "best" : ""}">${esc(v)}</td>`).join("")}</tr>`;
  }).join("");
  return `<div class="table-wrap"><table class="compare">
    <thead><tr><td></td>${cols.map((r) => `<th scope="col">${esc(r.metro.name)}<br><span class="muted mono">#${r.rank}</span></th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody></table></div>
    ${picks.length > 4 ? `<p class="note">Comparing the first four. Remove one to swap another in.</p>` : ""}`;
}

function explainKey() {
  return state.metroResult.ranked.slice(0, 3).map((r) => r.metro.id).join(",");
}

function renderExplain() {
  const panel = $("#explain-panel");
  if (!panel) return;
  const { status, text, forKey } = state.explain;
  const stale = text && forKey !== explainKey();
  panel.hidden = !platform.sample && !text;
  panel.innerHTML = `
    <header><h2>Why these three</h2>
      ${status === "running" ? `<span class="thinking"><i class="spinner"></i>Thinking…</span><button type="button" class="btn small" id="stop-explain">Stop</button>` : `<button type="button" class="btn small primary" id="explain" ${platform.sample ? "" : "disabled"}>${text ? "Explain again" : "Explain my top 3"}</button>`}
    </header>
    ${text ? `<div class="explain ${stale ? "stale" : ""}">${esc(text)}</div>` : `<p class="note">Claude writes a short, plain-language explanation using only the numbers shown here. It doesn't change the ranking.</p>`}
    ${stale ? `<p class="note">Your top 3 changed since this was written.</p>` : ""}
    ${status === "error" ? `<p class="note warn">${esc(state.explain.error)}</p>` : ""}`;
}

async function explainOne(metroId) {
  const r = state.metroResult.ranked.find((x) => x.metro.id === metroId);
  if (!r || state.whyBusy) return;
  state.whyBusy = metroId;
  refreshResults();
  const s = state.survey;
  const prompt = `Explain in 2–3 plain sentences why this US metro ranked #${r.rank} of ${state.metroResult.ranked.length} for someone relocating. The ranking comes from a fixed formula — explain it, don't dispute it, and name one honest trade-off.

Them: ${state.profile.headline || "no resume given"}. Industry: ${INDUSTRIES[s.industry]}. Works ${WORK_MODES[s.work_mode].toLowerCase()}. Budget ${money(s.rent_budget)}/mo.${s.notes?.trim() ? ` In their words: "${s.notes.trim().slice(0, 300)}"` : ""}

${r.metro.name}, ${r.metro.state} — score ${r.score.toFixed(0)}/100
${r.factors.map((f) => `${FACTORS[f.key]}: +${f.points.toFixed(1)} of ${(100 * f.weight / r.factors.reduce((a, x) => a + x.weight, 0)).toFixed(1)} possible (${f.reason})`).join("\n")}

Use only these facts. Plain text, no Markdown.`;
  try {
    const { text } = await platform.sample(prompt, { modelTier: "quick" });
    state.why[metroId] = text.trim();
  } catch (e) {
    state.why[metroId] = SAMPLE_ERRORS[e.code] ?? "Couldn't write an explanation. Try again in a moment.";
  }
  state.whyBusy = null;
  refreshResults();
}

let explainCtl = null;
async function explainTop3() {
  const top = state.metroResult.ranked.slice(0, 3);
  const s = state.survey;
  const lines = top.map((r) => `#${r.rank} ${r.metro.name}, ${r.metro.state} — score ${r.score.toFixed(0)}/100
  ${r.factors.map((f) => `${FACTORS[f.key]}: +${f.points.toFixed(1)} points (${f.reason})`).join("\n  ")}`);
  const prompt = `You are explaining a relocation ranking to someone. The ranking was computed by a fixed formula; do not change or second-guess the order.

About them: ${state.profile.headline}. Industry: ${INDUSTRIES[s.industry]}. Works ${WORK_MODES[s.work_mode].toLowerCase()}. Budget ${money(s.rent_budget)}/mo for a 1-bedroom. Hobbies: ${(s.hobbies ?? []).join(", ") || "none given"}.${s.notes?.trim() ? `\nIn their own words: "${s.notes.trim().slice(0, 600)}"` : ""}

Their top 3 with each factor's contribution:
${lines.join("\n\n")}

Write one short paragraph (2–3 sentences) per metro, starting with the metro name and a colon. Say what makes it fit and one honest trade-off. Use only the facts above — no other statistics. Plain text, no Markdown.`;
  explainCtl = new AbortController();
  state.explain = { status: "running", text: "", forKey: explainKey() };
  renderExplain();
  $("#explain-panel .explain") ?? $("#explain-panel").insertAdjacentHTML("beforeend", `<div class="explain">Thinking…</div>`);
  try {
    await platform.sample(prompt, {
      signal: explainCtl.signal,
      onText: ({ text }) => { state.explain.text = text; const el = $("#explain-panel .explain"); if (el) el.textContent = text; },
    });
    state.explain.status = "done";
  } catch (e) {
    state.explain.text = e.text ?? state.explain.text;
    state.explain.status = e.code === "cancelled" ? "done" : "error";
    state.explain.error = SAMPLE_ERRORS[e.code] ?? "Couldn't write the explanation. Try again in a moment.";
  }
  renderExplain();
}

async function applyNotesText() {
  const text = ($("#m-notes")?.value ?? "").trim();
  state.survey.notes = text;
  if (text.length < 10) {
    state.notesStatus = "Write a sentence or two first.";
    return renderAnswers();
  }
  state.notesStatus = "Reading…";
  state.notesChanges = null;
  state.notesUnhandled = null;
  renderAnswers();
  try {
    const raw = await platform.sample.json(notesPrompt(text, state.survey), { modelTier: "default" });
    const { survey, changes, unhandled } = applyNotes(raw, state.survey);
    state.survey = survey;
    state.notesChanges = changes;
    state.notesUnhandled = unhandled;
    state.notesStatus = changes.length ? "Updated your answers:" : "Nothing in the form matched — your answers are unchanged.";
    renderAnswers();
    refreshResults();
    scheduleSave();
  } catch (e) {
    state.notesStatus = SAMPLE_ERRORS[e.code] ?? "Couldn't read that. Try again in a moment.";
    renderAnswers();
  }
}

function districtSurvey(metroId) {
  state.districtSurveys[metroId] = mergeSurvey(state.districtSurveys[metroId], defaultDistrictSurvey(state.survey));
  return state.districtSurveys[metroId];
}

// A coarse map of the metro: every located neighborhood owns the ground closest to it,
// shaded by how well it matches. Not official boundaries — stated on the map.
function geoOf() {
  const g = geoCache.get(state.metroId);
  return g && typeof g.then !== "function" ? g : null;
}

function renderDistrictMap(ranked) {
  const panel = $("#dmap-panel");
  if (!panel) return;
  const located = ranked.filter((r) => r.district.coords);
  panel.hidden = located.length < 4;
  if (panel.hidden) return;

  const points = located.map((r) => r.district.coords);
  // Frame the neighborhoods, not the whole municipal polygon — city limits can run
  // miles offshore. Anything beyond the frame is clipped by the viewBox.
  const { minLat, maxLat, minLon, maxLon } = boundsFor(points);
  const midLat = (minLat + maxLat) / 2;
  const w = 680;
  const h = mapHeight({ minLat, maxLat, minLon, maxLon, width: w });
  const pos = makeProjection({ minLat, maxLat, minLon, maxLon, width: w, height: h });

  const sites = located.map((r) => ({ r, ...pos(r.district.coords) }));
  const frame = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const best = Math.max(...sites.map((s) => s.r.score));
  const worst = Math.min(...sites.map((s) => s.r.score));
  const span = Math.max(1, best - worst);

  const geo = geoOf();
  const realIds = new Set(Object.keys(geo?.hoods ?? {}).filter((id) => located.some((r) => r.district.id === id)));
  const mostlyReal = realIds.size >= Math.max(4, located.length * 0.5);
  const polygons = voronoiCells(mostlyReal ? [] : sites, frame);
  const cells = (mostlyReal ? [] : sites).map((site, index) => {
    const poly = polygons[index];
    const open = state.expanded.has(`${state.metroId}/${site.r.district.id}`);
    // Darker green = better match for you.
    const strength = (site.r.score - worst) / span;
    return { site, poly, open, strength, area: poly.length ? polyArea(poly) : 0 };
  });

  const shapes = cells.map(({ site, poly, open, strength }) => {
    if (!poly.length) return "";
    const d = poly.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("") + "Z";
    return `<path class="cell ${open ? "open" : ""} ${site.r.rank <= 3 ? "top3" : ""}" d="${d}" style="--fill:${(0.12 + strength * 0.62).toFixed(2)}"
      data-district="${site.r.district.id}" data-rank="${site.r.rank}" tabindex="0" role="button"
      aria-label="#${site.r.rank} ${esc(site.r.district.name)}, match ${site.r.score.toFixed(0)}"
      data-tip="#${site.r.rank} ${esc(site.r.district.name)} · ${site.r.score.toFixed(0)}"></path>`;
  });

  // Label what fits: the better matches first, skipping cells too small to hold text.
  const labelSources = mostlyReal
    ? Object.entries(geo?.hoods ?? {}).map(([id, rings]) => {
        const r = located.find((x) => x.district.id === id);
        if (!r) return null;
        const pts = rings[0].map(([lon, lat]) => pos({ lon, lat }));
        return { site: { r }, poly: pts, area: polyArea(pts) };
      }).filter(Boolean)
    : cells;
  const placed = [];
  const fits = (box) => placed.every((b) => box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1);
  const labels = [...labelSources]
    .sort((a, b) => a.site.r.rank - b.site.r.rank)
    .filter((c) => c.poly.length && c.area > (mostlyReal ? 450 : 2600))
    .map(({ site, poly }) => {
      const c = centroid(poly);
      const name = site.r.district.name.split(" / ")[0].replace(/\s*\(.*\)/, "");
      const halfW = Math.max(24, name.length * 3.4);
      const box = { x0: c.x - halfW, x1: c.x + halfW, y0: c.y - 12, y1: c.y + 20 };
      if (box.x0 < 2 || box.x1 > w - 2 || box.y0 < 2 || box.y1 > h - 24 || !fits(box)) return "";
      placed.push(box);
      return { c, name, site };
    })
    .filter(Boolean)
    .map(({ c, name, site }) => {
    return `<g class="cell-label" aria-hidden="true">
      <text class="halo" x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}">${esc(name)}</text>
      <text x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}">${esc(name)}</text>
      <text class="cell-rank" x="${c.x.toFixed(1)}" y="${(c.y + 13).toFixed(1)}">#${site.r.rank} · ${site.r.score.toFixed(0)}</text>
    </g>`;
  });

  const dots = sites.map((s) => `<circle class="seed ${s.r.rank <= 3 ? "top3" : ""}" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="3"></circle>`);

  const bar = scaleBar({ width: w, minLon, maxLon, midLat });
  const nice = bar.miles;
  const barW = bar.px;

  const ringPath = (rings) => rings.map((r) => r.map(([lon, lat], i) => {
    const p = pos({ lon, lat });
    return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join("") + "Z").join(" ");
  // Coastal cities get a water background with the land drawn on top: the city itself,
  // plus a patch of land around anything outside the city limits (suburbs across a lake, etc).
  // A city relation can include far-flung pieces (San Francisco owns the Farallon Islands).
  // Keep the rings that actually hold neighborhoods.
  const cityRings = ringsContaining(geo?.city, points);
  const coastal = Boolean(geo?.coast?.length && cityRings.length);
  const inCity = (pt) => cityRings.some((ring) => inRing(ring, pt));
  const outside = coastal ? located.filter((r) => !inCity(r.district.coords)) : [];
  const patchPaths = outside.map((r) => {
    const rings = geo?.hoods?.[r.district.id];
    if (rings?.length) return ringPath(rings);
    const p = pos(r.district.coords);
    const rad = 26;
    return `M${(p.x - rad).toFixed(1)} ${p.y.toFixed(1)}a${rad} ${rad} 0 1 0 ${rad * 2} 0a${rad} ${rad} 0 1 0 ${-rad * 2} 0Z`;
  });
  const landPath = coastal
    ? `<path class="land-shape" d="${[ringPath(cityRings), ...patchPaths].join(" ")}"></path>`
    : "";
  const cityPath = cityRings.length ? `<path class="citylimits" d="${ringPath(cityRings)}"></path>` : "";
  const waterPath = geo?.water?.length ? `<path class="water" d="${ringPath(geo.water)}"></path>` : "";
  const coastPath = (geo?.coast ?? []).map((line) => `<path class="coast" d="${line.map(([lon, lat], i) => {
    const p = pos({ lon, lat });
    return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join("")}"></path>`).join("");
  const realHoods = Object.entries(geo?.hoods ?? {}).map(([id, rings]) => {
    const r = located.find((x) => x.district.id === id);
    if (!r) return "";
    const strength = (r.score - worst) / span;
    const open = state.expanded.has(`${state.metroId}/${id}`);
    return `<path class="cell real ${open ? "open" : ""} ${r.rank <= 3 ? "top3" : ""}" d="${ringPath(rings)}" style="--fill:${(0.2 + strength * 0.6).toFixed(2)}"
      data-district="${id}" data-rank="${r.rank}" tabindex="0" role="button" aria-label="#${r.rank} ${esc(r.district.name)}, match ${r.score.toFixed(0)}"
      data-tip="#${r.rank} ${esc(r.district.name)} · ${r.score.toFixed(0)}"></path>`;
  }).join("");
  const markers = mostlyReal
    ? located.filter((r) => !realIds.has(r.district.id)).map((r) => {
        const p = pos(r.district.coords);
        return `<g class="marker" data-district="${r.district.id}" data-rank="${r.rank}" tabindex="0" role="button"
          aria-label="#${r.rank} ${esc(r.district.name)}, match ${r.score.toFixed(0)}, no published boundary"
          data-tip="#${r.rank} ${esc(r.district.name)} · ${r.score.toFixed(0)}">
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7"></circle>
          <text x="${p.x.toFixed(1)}" y="${(p.y + 3.5).toFixed(1)}" text-anchor="middle">${r.rank}</text></g>`;
      }).join("")
    : "";

  $("#dmap").innerHTML = `
    <svg class="map citymap" viewBox="0 0 ${w} ${h}" role="group"
      aria-label="Coarse map of ${esc(METROS.find((m) => m.id === state.metroId).name)}: each area is the part of the metro closest to that neighborhood">
      <rect class="land ${coastal ? "sea" : ""}" x="0" y="0" width="${w}" height="${h}"></rect>
      ${landPath}
      ${shapes.join("")}${realHoods}${waterPath}${coastPath}${cityPath}${markers}${mostlyReal ? "" : dots.join("")}${labels.join("")}
      <g class="scale" transform="translate(16, ${h - 18})">
        <line x1="0" y1="0" x2="${barW.toFixed(1)}" y2="0"></line>
        <line x1="0" y1="-4" x2="0" y2="4"></line>
        <line x1="${barW.toFixed(1)}" y1="-4" x2="${barW.toFixed(1)}" y2="4"></line>
        <text x="${(barW / 2).toFixed(1)}" y="-8" text-anchor="middle">${nice} mi</text>
      </g>
      <g class="compass" transform="translate(${w - 26}, 26)">
        <path d="M0 -14 L5 6 L0 1 L-5 6 Z"></path><text y="20" text-anchor="middle">N</text>
      </g>
    </svg>
    <div class="tip" hidden></div>
    <p class="sr-live" aria-live="polite"></p>
    <p class="note" style="margin-top:8px">Use the arrow keys to move between neighborhoods, Enter to open one. ${mostlyReal ? `Real neighborhood boundaries${geo?.source ? ` from ${esc(geo.source.replace(/\s*\(.*\)/, ""))}` : ""}; numbered pins mark the few without a published boundary. ` : `${geo?.city ? "The outlined shape is the real city boundary; lakes, rivers and shoreline are real too. " : ""}Areas inside it are approximate — each covers the ground closest to that neighborhood's center.`} Darker green matches you better. ${located.length} of ${ranked.length} neighborhoods placed.${geo?.city ? ' Boundaries © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>.' : ""}</p>`;
}

// Neighborhoods load per city. All 590 of them are 310 KB of JSON; the metro
// ranking needs none of it, so each city's file is fetched the first time it opens.
const districtCache = new Map();
function loadDistricts(metroId) {
  const held = districtCache.get(metroId);
  if (held) return Promise.resolve(held);
  const promise = import(`./districts/${metroId}.js`)
    .then((m) => { districtCache.set(metroId, m.default); return m.default; })
    .catch(() => { districtCache.delete(metroId); return []; });
  districtCache.set(metroId, promise);
  return promise;
}
const districtsOf = (metroId) => {
  const held = districtCache.get(metroId);
  return Array.isArray(held) ? held : [];
};

const geoCache = new Map();
async function loadGeo(metroId) {
  if (geoCache.has(metroId)) return geoCache.get(metroId);
  const promise = import(`./geo/${metroId}.js`).then((m) => m.default).catch(() => null);
  geoCache.set(metroId, promise);
  return promise;
}

function renderDistrictList() {
  safely("The neighborhood map", () => renderDistrictListNow(), "#dmap");
}

function renderDistrictListNow() {
  const ds = districtSurvey(state.metroId);
  const ranked = rankDistricts(districtsOf(state.metroId), ds);
  const metroId = state.metroId;
  if (!geoCache.has(metroId)) {
    const panel = $("#dmap");
    if (panel && !panel.innerHTML) panel.innerHTML = `<div class="map-skeleton" aria-hidden="true"></div>`;
    loadGeo(metroId).then((geo) => {
      geoCache.set(metroId, geo);
      if (state.mode === "districts" && state.metroId === metroId) renderDistrictList();
    });
  }
  renderDistrictMap(ranked);
  $("#dlist").innerHTML = ranked.map((r) => {
    const d = r.district;
    const key = `${state.metroId}/${d.id}`;
    const open = state.expanded.has(key);
    const starred = state.shortlistDistricts.includes(key);
    return `<li class="rank-item ${r.rank <= 3 ? "top3" : ""} ${open ? "open" : ""}">
      <div class="row-wrap">
      <button type="button" class="rank-row" data-toggle="${key}" aria-expanded="${open}">
        <span class="rank-num">${r.rank}</span>
        <span class="with-thumb">${d.photo ? `<span class="thumb" style="${tileStyle(state.metroId, d.photo.i)}" role="img" aria-label="${esc(d.name)}"></span>` : `<span class="thumb"></span>`}<span><span class="rank-name">${esc(d.name)}</span><br><span class="rank-sub">about ${money(rentFor(d, ds.beds))}/mo · ~${d.commute_min} min commute</span></span></span>
        <span class="bar" aria-hidden="true"><i style="width:${r.score}%"></i></span>
        <span class="score">${r.score.toFixed(0)}</span>
        <span class="chev" aria-hidden="true">›</span>
      </button>
      <button type="button" class="star ${starred ? "on" : ""}" data-dstar="${key}" aria-pressed="${starred}" aria-label="${starred ? "Remove" : "Add"} ${esc(d.name)} ${starred ? "from" : "to"} shortlist" title="Shortlist">${starred ? "★" : "☆"}</button>
      </div>
      ${open ? `<div class="detail">
        ${d.photo ? `<figure class="photo"><span class="shot" style="${tileStyle(state.metroId, d.photo.i)}" role="img" aria-label="${esc(d.name)}, ${esc(METROS.find((m) => m.id === state.metroId).name)}"></span>
          <figcaption>Photo: ${esc(d.photo.artist)} · <a href="${esc(d.photo.license_url || d.photo.page)}" target="_blank" rel="noopener">${esc(d.photo.license)}</a> · <a href="${esc(d.photo.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></figcaption></figure>` : ""}
        <p class="blurb">${esc(d.blurb)}</p>
        <div class="tags">${d.tags.map((t) => `<span class="${(ds.vibe ?? []).includes(t) ? "hit" : ""}">${esc(DISTRICT_TAGS[t])}</span>`).join("")}</div>
        ${factorRows(r.factors, DISTRICT_FACTORS)}
        ${rentalLinks(d, ds)}
        ${d.coords ? `<p class="note"><a href="https://www.openstreetmap.org/?mlat=${d.coords.lat}&mlon=${d.coords.lon}#map=14/${d.coords.lat}/${d.coords.lon}" target="_blank" rel="noopener">See ${esc(d.name)} on OpenStreetMap →</a></p>` : ""}
      </div>` : ""}
    </li>`;
  }).join("");
}

// Rental sites, opened with the answers they take in a URL. Nothing is fetched from
// them: these are links the reader clicks, and the rest of the filters are listed so
// they can be set on the site.
function rentalLinks(district, ds) {
  const metro = METROS.find((m) => m.id === state.metroId);
  const links = searchLinks(metro, district, ds);
  const manual = stillToFilter(ds);
  const size = (BED_OPTIONS[ds.beds] ?? "1 bedroom").toLowerCase();
  return `<div class="listings">
    <span class="eyebrow">Find a place here</span>
    <div class="row">${links.map((l) => `<a class="btn small" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.site)} →</a>`).join("")}</div>
    <p class="note">Opens ${esc(district.name.split("/")[0].trim())} on each site. Apartments.com and HotPads get ${esc(size)} under ${money(ds.rent_budget)} from the link; on Zillow set those on the page.${manual.length ? ` Still to tick there: ${esc(manual.join(", ").toLowerCase())}.` : ""}</p>
  </div>`;
}

/* ---------- Roommate finder ---------- */

const ROOM_LABEL = Object.fromEntries(ROOMMATE_QUESTIONS.filter((q) => q.options).map((q) => [q.id, q.options]));

function listingFieldHtml(q, listing) {
  const id = `r-${q.id}`;
  const help = q.help ? `<p class="help">${esc(q.help)}</p>` : "";
  switch (q.type) {
    case "line":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label>${help}<input type="text" id="${id}" data-r="${q.id}" maxlength="${q.maxlength}" value="${esc(listing[q.id])}" placeholder="${esc(q.placeholder ?? "")}"></div>`;
    case "number":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label><div class="input-unit"><input type="number" id="${id}" data-r="${q.id}" min="${q.min}" max="${q.max}" step="${q.step}" value="${listing[q.id]}"><span class="muted mono">${esc(q.unit)}</span></div></div>`;
    case "month":
      return `<div class="q"><label for="${id}">${esc(q.label)}</label><div class="input-unit"><input type="month" id="${id}" data-r="${q.id}" value="${esc(listing.move_month)}"></div></div>`;
    case "districts": {
      const opts = districtsOf(state.metroId).map((d, i) => `<label><input type="checkbox" id="${id}-${i}" data-r="districts" value="${d.id}" ${listing.districts.includes(d.id) ? "checked" : ""}><span>${esc(d.name)}</span></label>`).join("");
      return `<div class="q" role="group" aria-labelledby="${id}-l"><span class="q-label" id="${id}-l">${esc(q.label)}</span><div class="seg multi wrap">${opts}</div></div>`;
    }
    case "choice": {
      const opts = Object.entries(q.options).map(([k, v], i) => `<label><input type="radio" id="${id}-${i}" name="${id}" data-r="${q.id}" value="${k}" ${listing[q.id] === k ? "checked" : ""}><span>${esc(v)}</span></label>`).join("");
      return `<div class="q" role="group" aria-labelledby="${id}-l"><span class="q-label" id="${id}-l">${esc(q.label)}</span><div class="seg">${opts}</div></div>`;
    }
  }
  return "";
}

function listingCard(entry, mine = false) {
  const l = entry.listing;
  const names = l.districts.map((id) => districtsOf(state.metroId).find((d) => d.id === id)?.name).filter(Boolean);
  return `<li class="room-card ${mine ? "mine" : ""}">
    <div class="room-top">
      <span class="room-name">${esc(l.handle)}${mine ? " (you)" : ""}</span>
      ${entry.score != null ? `<span class="score">${Math.round(entry.score)}<small> match</small></span>` : ""}
    </div>
    <p class="note">${money(l.budget)}/mo · from ${esc(l.move_month || "flexible")} · ${esc(names.join(", ") || "no neighborhoods")}</p>
    <p class="note">${esc(ROOM_LABEL.pets[l.pets])} · ${esc(ROOM_LABEL.smoking[l.smoking])} · ${esc(ROOM_LABEL.schedule[l.schedule])} · ${esc(ROOM_LABEL.tidiness[l.tidiness])} · guests ${esc(ROOM_LABEL.guests[l.guests])}</p>
    ${l.note ? `<p class="blurb">${esc(l.note)}</p>` : ""}
    ${l.contact ? `<p class="note contact">Contact: ${esc(l.contact)}</p>` : `<p class="note">No contact shared yet.</p>`}
    ${entry.factors?.length ? `<details><summary class="note">Why this match</summary>${factorRows(entry.factors, ROOMMATE_FACTORS)}</details>` : ""}
    ${mine ? `<div class="row"><button type="button" class="btn small" id="edit-listing">Edit</button><button type="button" class="btn small" id="delete-listing">Delete listing</button></div>` : ""}
  </li>`;
}

function renderRoommates() {
  const root = $("#roommates");
  if (!root) return;
  const metro = METROS.find((m) => m.id === state.metroId);
  const { mine, listings, draft, status, editing, consent } = state.room;
  if (!platform.db || !platform.uid) {
    root.innerHTML = `<h2>Roommates in ${esc(metro.name)}</h2><p class="note">Open this page on claude.ai to post a listing or see other people's.</p>`;
    return;
  }
  const others = rankRoommates(listings, mine?.listing ?? null);
  const form = draft
    ? `<form class="survey room-form" id="room-form" autocomplete="off">
        ${ROOMMATE_QUESTIONS.map((q) => listingFieldHtml(q, draft)).join("")}
        ${mine ? "" : `<label class="toggle"><input type="checkbox" id="room-consent" ${consent ? "checked" : ""}>I understand everyone who can open this page can read my listing.</label>`}
        <div class="row"><button type="button" class="btn small primary" id="save-listing">${mine ? "Save changes" : "Post my listing"}</button><button type="button" class="btn small" id="cancel-listing">Cancel</button></div>
        ${status ? `<p class="note warn">${esc(status)}</p>` : ""}
      </form>`
    : "";
  root.innerHTML = `
    <header><h2>Roommates in ${esc(metro.name)}</h2>${!draft && !mine ? `<button type="button" class="btn small primary" id="add-listing">Post a listing</button>` : ""}</header>
    <p class="note">Listings are visible to everyone who can open this page, and you can delete yours at any time. Nothing here is checked or verified — meet in public and share contact details at your own pace.</p>
    ${form}
    ${mine && !editing ? `<ul class="room-list">${listingCard(mine, true)}</ul>` : ""}
    ${others.length
      ? `<h3 class="eyebrow" style="margin-top:18px">${mine ? "Best matches" : "Open listings"} (${others.length})</h3><ul class="room-list">${others.map((e) => listingCard(e)).join("")}</ul>`
      : `<p class="note" style="margin-top:14px">No one else has posted for ${esc(metro.name)} yet.</p>`}
    ${!mine && !draft && others.length ? `<p class="note">Post your own listing to see how well each one matches you.</p>` : ""}`;
}

function watchRoommates() {
  state.room.unsub?.();
  state.room.unsub = null;
  if (!platform.db || !platform.uid) return;
  const ids = districtsOf(state.metroId).map((d) => d.id);
  state.room.unsub = platform.db.collection("roommates").onSnapshot(
    (snap) => {
      const listings = [];
      let mine = null;
      for (const doc of snap.docs) {
        const raw = doc.data()?.listings?.[state.metroId];
        if (!raw) continue;
        const entry = { id: doc.id, listing: cleanListing(raw, ids) };
        if (doc.id === platform.uid) mine = entry;
        else listings.push(entry);
      }
      state.room.listings = listings;
      state.room.mine = mine;
      renderRoommates();
      const tab = document.querySelector('[data-tab="roommates"]');
      if (tab) tab.textContent = `Roommates${listings.length ? ` (${listings.length})` : ""}`;
    },
    () => { state.room.status = "Couldn't load listings."; renderRoommates(); },
  );
}

async function writeListing(listing) {
  const doc = platform.db.doc(`roommates/${platform.uid}`);
  const snap = await doc.get();
  const listings = { ...(snap.exists ? snap.data().listings : {}) };
  if (listing) listings[state.metroId] = listing;
  else delete listings[state.metroId];
  if (Object.keys(listings).length) await doc.set({ listings, updated_at: new Date().toISOString() });
  else await doc.delete();
}

async function saveListing() {
  const draft = state.room.draft;
  const errors = listingErrors(draft);
  if (!state.room.mine && !state.room.consent) errors.push("Tick the box to confirm you understand who can see this.");
  if (errors.length) { state.room.status = errors.join(" "); return renderRoommates(); }
  state.room.status = "Posting…";
  renderRoommates();
  try {
    await writeListing(cleanListing(draft, districtsOf(state.metroId).map((d) => d.id)));
    state.room.draft = null;
    state.room.editing = false;
    state.room.status = "";
  } catch (e) {
    state.room.status = e.code === "invalid_argument" ? "You can view this page but not post to it." : "Couldn't post. Try again in a moment.";
  }
  renderRoommates();
}

async function deleteListing() {
  state.room.status = "Deleting…";
  renderRoommates();
  try { await writeListing(null); state.room.status = ""; }
  catch { state.room.status = "Couldn't delete. Try again in a moment."; }
  renderRoommates();
}

/* ---------- Persistence ---------- */

let saveTimer = null;
let saving = false;
let saveAgain = false;

function setSaveStatus(text, s = "idle") {
  const el = $("#save-status");
  el.textContent = text;
  el.dataset.state = s;
}

function scheduleSave() {
  if (!platform.doc) {
    if (platform.checked) setSaveStatus("Answers aren't saved in this view");
    return;
  }
  setSaveStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 1200);
}

async function flushSave() {
  if (saving) { saveAgain = true; return; }
  saving = true;
  try {
    await platform.doc.set({
      profile: state.profile,
      survey: state.survey,
      shortlist: state.shortlist,
      shortlist_districts: state.shortlistDistricts,
      district_surveys: state.districtSurveys,
      updated_at: new Date().toISOString(),
    });
    setSaveStatus(DESKTOP ? "Saved on this Mac" : "Saved to your account", "saved");
  } catch (e) {
    if (e.code === "invalid_argument") { platform.doc = null; setSaveStatus("View-only: answers aren't saved", "error"); renderSaved(); }
    else setSaveStatus("Couldn't save. Your next change will try again.", "error");
  } finally {
    saving = false;
    if (saveAgain) { saveAgain = false; flushSave(); }
  }
}

// Deletes the saved answers, then starts the page over as if on a first visit.
// A pending or running save is stopped first so it can't write the answers back.
async function forgetAnswers() {
  state.forget = "busy";
  renderSaved();
  clearTimeout(saveTimer);
  saveAgain = false;
  while (saving) await new Promise((r) => setTimeout(r, 50));
  try {
    await platform.doc.delete();
  } catch {
    state.forget = "error";
    renderSaved();
    return;
  }
  resumeCtl?.abort();
  explainCtl?.abort();
  Object.assign(state, {
    profile: { ...BLANK_PROFILE }, started: false, survey: defaultSurvey(), districtSurveys: {},
    shortlist: [], shortlistDistricts: [], compare: false, phase: "guided", step: 0, visited: 0, msg: null,
    expanded: new Set(), limit: 10, explain: { status: "idle", text: "", forKey: "" }, why: {}, whyBusy: null,
    forget: "idle",
  });
  renderAnswers();
  if (state.mode === "districts") closeCity();
  else renderResultsShell();
  setSaveStatus(DESKTOP ? "Deleted from this Mac" : "Deleted from your account");
  $("#step-title")?.focus();
}

async function connect() {
  const [db, user, sample] = await Promise.all(["db", "user", "sample"].map((n) => window.claude?.use?.(n) ?? Promise.resolve(null)));
  platform.checked = true;
  platform.sample = sample;
  platform.db = db;
  const uid = user ? await user.id() : null;
  platform.uid = uid;
  if (db && uid) {
    platform.doc = db.doc(`data/users/${uid}/profile`);
    try {
      const snap = await platform.doc.get();
      if (snap.exists) {
        const saved = snap.data();
        if (saved.profile) state.profile = normalizeProfile(saved.profile);
        state.started = true;
        state.survey = mergeSurvey(saved.survey, defaultSurvey(state.profile));
        state.districtSurveys = saved.district_surveys ?? {};
        state.shortlist = Array.isArray(saved.shortlist) ? saved.shortlist.filter((id) => METROS.some((m) => m.id === id)) : [];
        state.shortlistDistricts = Array.isArray(saved.shortlist_districts)
          ? saved.shortlist_districts.filter((k) => { const [m, i] = String(k).split("/"); return Boolean(DISTRICT_INDEX[m]?.names[i]); })
          : [];
        state.phase = "review";
        setSaveStatus("Restored your saved answers", "saved");
        renderAnswers();
        renderResultsShell();
      } else {
        setSaveStatus("Change anything to start saving");
      }
    } catch {
      setSaveStatus("Couldn't load saved answers", "error");
    }
  } else {
    setSaveStatus("Answers aren't saved in this view");
  }
  renderProfile();
  renderExplain();
  renderFeedback();
  renderSaved();
}

/* ---------- Feedback ---------- */

function renderFeedback(open = false, message = "") {
  const canSend = platform.db && platform.uid;
  $("#feedback").innerHTML = `
    <button type="button" id="fb-toggle" aria-expanded="${open}">Feedback</button>
    ${open ? `<form class="fb-panel" id="fb-form">
      <label class="eyebrow" for="fb-text">What's working, what isn't?</label>
      <textarea id="fb-text" maxlength="2000" required></textarea>
      <div class="row"><button type="submit" class="btn small primary" ${canSend ? "" : "disabled"}>Send feedback</button><button type="button" class="btn small" id="fb-close">Close</button></div>
      <p class="note">${esc(message || (canSend ? "Only the app's owner can read this." : "Feedback can't be sent from this view."))}</p>
    </form>` : ""}`;
  if (open) $("#fb-text")?.focus();
}

async function sendFeedback(text) {
  try {
    await platform.db.doc(`feedback/${platform.uid}`).collection("entries").add({
      text: text.slice(0, 2000),
      view: state.mode === "districts" ? `districts:${state.metroId}` : "metros",
      created_at: new Date().toISOString(),
    });
    renderFeedback(false);
    $("#fb-toggle").textContent = "Thanks — sent";
    setTimeout(() => { const b = $("#fb-toggle"); if (b) b.textContent = "Feedback"; }, 3000);
  } catch {
    renderFeedback(true, "Couldn't send. Try again in a moment.");
  }
}

/* ---------- Events ---------- */

document.addEventListener("input", (e) => {
  if (e.target.id === "resume-text") { state.resumeDraft = e.target.value; return; }
  if (e.target.id === "metro-search") {
    state.search = e.target.value;
    renderMetroList(state.metroResult.ranked);
    return;
  }
  const survey = e.target.closest("#survey");
  if (survey && readInput(e.target, survey, state.survey)) {
    if (e.target.dataset.q === "industry" || e.target.dataset.q === "work_mode") {
      const line = $("#survey .profile-head")?.nextElementSibling;
      if (line) line.textContent = `${SENIORITY[state.profile.seniority] ?? ""} · ${INDUSTRIES[state.survey.industry]} · ${WORK_MODES[state.survey.work_mode]}`;
    }
    if (state.mode === "metros") refreshResults();
    scheduleSave();
    return;
  }
  const roomForm = e.target.closest("#room-form");
  if (roomForm) {
    const draft = state.room.draft;
    const el = e.target;
    if (el.id === "room-consent") { state.room.consent = el.checked; return; }
    const key = el.dataset.r;
    if (!key) return;
    if (key === "districts") draft.districts = [...roomForm.querySelectorAll('input[data-r="districts"]:checked')].map((i) => i.value);
    else if (el.type === "number") draft[key] = Number(el.value);
    else draft[key] = el.value;
    return;
  }
  const dsurvey = e.target.closest("#dsurvey");
  if (dsurvey && readInput(e.target, dsurvey, districtSurvey(state.metroId))) {
    renderDistrictList();
    scheduleSave();
  }
});

document.addEventListener("change", async (e) => {
  if (e.target.id !== "resume-file" || !e.target.files[0]) return;
  const file = e.target.files[0];
  renderProfile(`Opening ${file.name}…`);
  try {
    state.resumeDraft = (await readResumeFile(file)).trim();
    renderProfile(state.resumeDraft.length > 80 ? `Loaded ${file.name}. Check the text, then choose Read my resume.` : "Found almost no text in that file. If it's a scanned PDF, paste the text instead.", state.resumeDraft.length > 80 ? "" : "warn");
  } catch {
    renderProfile("Couldn't open that file. Paste the resume text instead.", "warn");
  }
});

document.addEventListener("click", (e) => {
  const t = e.target.closest("button, [data-metro], [data-district]");
  if (!t) return;
  if (t.dataset.dstar) {
    const key = t.dataset.dstar;
    state.shortlistDistricts = state.shortlistDistricts.includes(key)
      ? state.shortlistDistricts.filter((x) => x !== key)
      : [...state.shortlistDistricts, key];
    renderDistrictList();
    scheduleSave();
  } else if (t.dataset.why) {
    explainOne(t.dataset.why);
  } else if (t.dataset.star) {
    const id = t.dataset.star;
    state.shortlist = state.shortlist.includes(id) ? state.shortlist.filter((x) => x !== id) : [...state.shortlist, id];
    if (state.shortlist.length < 2) state.compare = false;
    renderMetroList(state.metroResult.ranked);
    renderShortlist();
    scheduleSave();
  } else if (t.id === "toggle-compare") {
    state.compare = !state.compare;
    renderShortlist();
  } else if (t.dataset.toggle) {
    const k = t.dataset.toggle;
    state.expanded.has(k) ? state.expanded.delete(k) : state.expanded.add(k);
    refreshResults();
    document.querySelector(`[data-toggle="${CSS.escape(k)}"]`)?.focus();
  } else if (t.dataset.metro) {
    const r = state.metroResult.ranked.find((x) => x.metro.id === t.dataset.metro);
    state.expanded.add(r.metro.id);
    state.limit = Math.max(state.limit, Math.ceil(r.rank / 10) * 10);
    refreshResults();
    document.getElementById(`metro-${r.metro.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (t.dataset.district) {
    const key = `${state.metroId}/${t.dataset.district}`;
    state.expanded.has(key) ? state.expanded.delete(key) : state.expanded.add(key);
    renderDistrictList();
    document.querySelector(`[data-toggle="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (t.dataset.districts) {
    openCity(t.dataset.districts);
  } else if (t.dataset.tab) {
    state.tab = t.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b === t)));
    $("#districts-tab").hidden = state.tab !== "districts";
    $("#roommates").hidden = state.tab !== "roommates";
  } else if (t.dataset.pane) {
    $("#layout").dataset.pane = t.dataset.pane;
    document.querySelectorAll(".pane-switch button").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
  } else {
    switch (t.id) {

      case "back-metros": closeCity(); break;
      case "show-more": state.limit += 10; refreshResults(); break;
      case "next":
        state.visited = Math.max(state.visited, state.step + 1);
        if (!state.started) { state.started = true; renderResultsShell(); }
        if (state.step === STEPS.length - 1) { state.phase = "review"; state.open = null; }
        else state.step += 1;
        state.msg = null;
        renderAnswers();
        $("#step-title")?.focus();
        $("#layout").dataset.pane = state.phase === "review" ? "results" : $("#layout").dataset.pane;
        document.querySelector(".answers").scrollIntoView({ behavior: "smooth", block: "nearest" });
        break;
      case "back": state.step = Math.max(0, state.step - 1); state.msg = null; renderAnswers(); $("#step-title")?.focus(); break;
      case "restart": state.phase = "guided"; state.step = 0; state.msg = null; renderAnswers(); break;
      case "read-resume": readResume(); break;
      case "stop-resume": resumeCtl?.abort(); break;
      case "apply-notes": applyNotesText(); break;
      case "add-listing": state.room.draft = blankListing(state.survey); state.room.status = ""; renderRoommates(); break;
      case "edit-listing": state.room.draft = { ...state.room.mine.listing }; state.room.editing = true; renderRoommates(); break;
      case "cancel-listing": state.room.draft = null; state.room.editing = false; state.room.status = ""; renderRoommates(); break;
      case "save-listing": saveListing(); break;
      case "delete-listing": deleteListing(); break;
      case "forget": state.forget = "confirm"; renderSaved(); $("#forget-no")?.focus(); break;
      case "forget-no": state.forget = "idle"; renderSaved(); $("#forget")?.focus(); break;
      case "forget-yes": forgetAnswers(); break;
      case "explain": explainTop3(); break;
      case "stop-explain": explainCtl?.abort(); break;
      case "fb-toggle": renderFeedback(!$("#fb-form")); break;
      case "fb-close": renderFeedback(false); break;
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && state.phase === "guided" && e.target.closest("#survey") && e.target.tagName !== "TEXTAREA") {
    e.preventDefault();
    $("#next")?.click();
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && (e.target.dataset?.metro || e.target.dataset?.district)) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
  const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  const shape = e.target.closest?.("[data-district][data-rank]");
  if (shape && (e.key in STEP || e.key === "Home" || e.key === "End")) {
    e.preventDefault();
    const all = [...shape.ownerSVGElement.querySelectorAll("[data-district][data-rank]")]
      .sort((a, b) => Number(a.dataset.rank) - Number(b.dataset.rank));
    const at = all.indexOf(shape);
    const next = e.key === "Home" ? all[0]
      : e.key === "End" ? all.at(-1)
      : all[Math.min(all.length - 1, Math.max(0, at + STEP[e.key]))];
    next?.focus();
    return;
  }
  if (e.key === "Escape" && $("#fb-form")) renderFeedback(false);
});

document.addEventListener("submit", (e) => {
  if (e.target.id === "fb-form") {
    e.preventDefault();
    const text = $("#fb-text").value.trim();
    if (text) sendFeedback(text);
  } else {
    e.preventDefault();
  }
});

// Map tooltip and keyboard focus: pins on the US map, areas and pins on the city map.
function showTip(target) {
  const wrap = target?.closest(".map-wrap") ?? $(".map-wrap");
  const tip = wrap?.querySelector(".tip");
  if (!tip) return;
  if (!target) { tip.hidden = true; return; }
  const box = wrap.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  tip.textContent = target.dataset.tip;
  tip.style.left = `${r.left + r.width / 2 - box.left}px`;
  tip.style.top = `${r.top - box.top}px`;
  tip.hidden = false;
}

document.addEventListener("pointerover", (e) => showTip(e.target.closest?.("[data-tip]")));
document.addEventListener("focusin", (e) => {
  const target = e.target.closest?.("[data-tip]");
  showTip(target);
  // Screen readers get the focused area read out; the shape itself conveys nothing.
  const live = target?.closest(".map-wrap")?.querySelector(".sr-live");
  if (live && target) live.textContent = target.getAttribute("aria-label") ?? target.dataset.tip;
});
document.addEventListener("focusout", (e) => {
  if (e.target.closest?.("[data-tip]")) showTip(null);
});

/* ---------- Routing ---------- */
// A city is a page of its own — #/seattle — so it can be linked, bookmarked, reloaded
// and left with the back button.
const routeOf = () => {
  const id = /^#\/([a-z0-9_-]+)$/i.exec(location.hash)?.[1];
  return id && DISTRICT_INDEX[id] ? id : null;
};

function openCity(metroId, { push = true } = {}) {
  if (!DISTRICT_INDEX[metroId]) return;
  state.mode = "districts";
  state.metroId = metroId;
  if (push && routeOf() !== metroId) try { history.pushState(null, "", `#/${metroId}`); } catch {};
  renderResultsShell();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeCity({ push = true } = {}) {
  state.room.unsub?.();
  state.room = { listings: [], mine: null, draft: null, consent: false, status: "", editing: false, unsub: null };
  state.tab = "districts";
  state.mode = "metros";
  if (push) try { history.pushState(null, "", location.pathname + location.search); } catch {};
  renderResultsShell();
}

window.addEventListener("popstate", () => {
  const id = routeOf();
  if (id) openCity(id, { push: false });
  else if (state.mode === "districts") closeCity({ push: false });
});

// Clicking through to a city should feel instant: start its file on hover or focus.
for (const type of ["pointerover", "focusin"]) {
  document.addEventListener(type, (e) => {
    const id = e.target.closest?.("[data-districts]")?.dataset.districts;
    if (id) loadDistricts(id);
  }, { passive: true });
}

/* ---------- Boot ---------- */

renderAnswers();
if (routeOf()) openCity(routeOf(), { push: false });
else renderResultsShell();
renderFeedback();
connect();
window.addEventListener("lm:key-changed", async () => {
  platform.sample = await window.claude?.use?.("sample");
  renderAnswers();
  refreshResults();
});
