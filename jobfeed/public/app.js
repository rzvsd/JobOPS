// Job Feed page. Plain browser JavaScript; job text is always set with textContent.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  personas: [],
  personaId: Number(localStorage.getItem("jf.persona")) || 0,
  show: "all",
  offset: 0,
  total: 0,
  /** Previous visit per persona, read once per page load (for the NEW marker). */
  prevVisit: {},
  editing: null,
};

async function api(path, init = {}) {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false)
    throw new Error(body.error?.message || `HTTP ${res.status}`);
  return body.data;
}

function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return "just now";
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : "#";
  } catch {
    return "#";
  }
}

function markVisit(pid) {
  if (pid in state.prevVisit) return;
  const key = `jf.lastVisit.${pid}`;
  state.prevVisit[pid] = localStorage.getItem(key);
  localStorage.setItem(key, new Date().toISOString());
}

// ---------- personas ----------

async function loadPersonas() {
  state.personas = await api("/api/personas");
  if (!state.personas.some((p) => p.id === state.personaId))
    state.personaId = state.personas[0]?.id ?? 0;
  const sel = $("#persona");
  sel.replaceChildren(
    ...state.personas.map(
      (p) => new Option(p.name, String(p.id), false, p.id === state.personaId),
    ),
  );
  renderPersonaList();
}

function renderPersonaList() {
  const list = $("#persona-list");
  list.replaceChildren(
    ...state.personas.map((p) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = p.name;
      b.className = state.editing?.id === p.id ? "on" : "";
      b.addEventListener("click", () => editPersona(p));
      li.append(b);
      return li;
    }),
  );
}

function editPersona(p) {
  state.editing = p;
  const f = $("#persona-form");
  $("#persona-form-title").textContent = p ? `Edit ${p.name}` : "New persona";
  f.name.value = p?.name ?? "";
  f.keywords.value = (p?.keywords ?? []).join(", ");
  f.excludes.value = (p?.excludes ?? []).join(", ");
  f.places.value = (p?.places ?? []).join(", ");
  f.remote.checked = p ? p.remote : true;
  $("#persona-delete").hidden = !p;
  $("#persona-msg").textContent = "";
  renderPersonaList();
}

$("#persona-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = JSON.stringify({
    name: f.name.value,
    keywords: f.keywords.value,
    excludes: f.excludes.value,
    places: f.places.value,
    remote: f.remote.checked,
  });
  const msg = $("#persona-msg");
  msg.textContent = "Saving and re-filtering…";
  try {
    const saved = state.editing
      ? await api(`/api/personas/${state.editing.id}`, { method: "PUT", body })
      : await api("/api/personas", { method: "POST", body });
    state.personaId = saved.id;
    localStorage.setItem("jf.persona", String(saved.id));
    await loadPersonas();
    editPersona(state.personas.find((p) => p.id === saved.id));
    msg.textContent = "Saved. The feed now uses these rules.";
  } catch (err) {
    msg.textContent = err.message;
  }
});

$("#persona-new").addEventListener("click", () => editPersona(null));
$("#persona-delete").addEventListener("click", async () => {
  if (
    !state.editing ||
    !confirm(
      `Delete persona “${state.editing.name}” and its saved/hidden marks?`,
    )
  )
    return;
  try {
    await api(`/api/personas/${state.editing.id}`, { method: "DELETE" });
    await loadPersonas();
    editPersona(state.personas[0]);
  } catch (err) {
    $("#persona-msg").textContent = err.message;
  }
});

$("#persona").addEventListener("change", (e) => {
  state.personaId = Number(e.target.value);
  localStorage.setItem("jf.persona", String(state.personaId));
  refreshFeed();
});

// ---------- feed ----------

function feedQuery() {
  const f = $("#filters");
  const q = new URLSearchParams({
    persona: String(state.personaId),
    limit: "50",
    offset: String(state.offset),
  });
  for (const name of ["q", "keyword", "place", "source", "days"])
    if (f[name].value) q.set(name, f[name].value);
  if (state.show === "new") {
    q.set(
      "since",
      state.prevVisit[state.personaId] || new Date().toISOString(),
    );
  } else {
    q.set("view", state.show);
  }
  return q;
}

async function loadFacets() {
  const facets = await api(`/api/facets?persona=${state.personaId}`);
  const f = $("#filters");
  const keep = (sel, values, label) => {
    const cur = sel.value;
    sel.replaceChildren(
      new Option(label, ""),
      ...values.map(([v, text]) => new Option(text, v, false, v === cur)),
    );
  };
  keep(
    f.keyword,
    Object.entries(facets.keywords)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => [k, `${k} (${n})`]),
    "Any keyword",
  );
  keep(
    f.source,
    facets.sources.map((s) => [s, s]),
    "Any source",
  );
}

function renderJob(job) {
  const node = $("#job-tpl").content.firstElementChild.cloneNode(true);
  const prev = state.prevVisit[state.personaId];
  $(".job-title", node).textContent = job.title;
  $(".badge.new", node).hidden = !(prev && job.firstSeenAt > prev);
  $(".meta", node).textContent = [
    job.company,
    job.location || (job.remote ? "Remote" : ""),
    job.source,
    ago(job.postedAt),
  ]
    .filter(Boolean)
    .join(" · ");
  $(".chips", node).replaceChildren(
    ...job.matched.map((k) => {
      const s = document.createElement("span");
      s.className = "chip";
      s.textContent = k;
      return s;
    }),
  );
  const desc = $(".desc", node);
  const title = $(".job-title", node);
  title.addEventListener("click", () => {
    if (!desc.textContent)
      desc.textContent =
        job.description ||
        "No description from this source. Open the posting to read it.";
    desc.hidden = !desc.hidden;
    title.setAttribute("aria-expanded", String(!desc.hidden));
  });
  $(".apply", node).href = safeUrl(job.url);
  node.classList.toggle("is-applied", job.applied);
  for (const btn of $$(".toggle", node)) {
    const flag = btn.dataset.flag;
    btn.setAttribute("aria-pressed", String(job[flag]));
    if (flag === "hidden" && job.hidden) btn.textContent = "Unhide";
    btn.addEventListener("click", async () => {
      try {
        const next = await api("/api/jobs/state", {
          method: "POST",
          body: JSON.stringify({
            personaId: state.personaId,
            jobId: job.id,
            [flag]: !job[flag],
          }),
        });
        Object.assign(job, next);
        const leaves =
          (flag === "hidden" && state.show !== "hidden" && job.hidden) ||
          (flag === "hidden" && state.show === "hidden" && !job.hidden) ||
          (state.show === flag && !job[flag]);
        if (leaves) {
          node.remove();
          state.total = Math.max(0, state.total - 1);
          // The server's list shrank by one, so the next page starts one earlier.
          state.offset = Math.max(0, state.offset - 1);
          $("#more").hidden = state.offset >= state.total;
          renderCount();
        } else {
          node.replaceWith(renderJob(job));
        }
      } catch (err) {
        alertStatus(err.message);
      }
    });
  }
  return node;
}

function renderCount() {
  $("#count").textContent = `${state.total} job${state.total === 1 ? "" : "s"}`;
}

function alertStatus(text) {
  $("#status").textContent = text;
}

async function loadJobs(append = false) {
  if (!state.personaId) return;
  if (!append) state.offset = 0;
  const data = await api(`/api/jobs?${feedQuery()}`);
  state.total = data.total;
  const list = $("#jobs");
  const nodes = data.jobs.map(renderJob);
  if (append) list.append(...nodes);
  else list.replaceChildren(...nodes);
  if (!append && data.jobs.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent =
      state.show === "new"
        ? "Nothing new since your last visit."
        : "No jobs here yet. The next collect run may bring some, or widen the persona's keywords and places.";
    list.append(li);
  }
  state.offset += data.jobs.length;
  $("#more").hidden = state.offset >= state.total;
  renderCount();
}

async function refreshFeed() {
  markVisit(state.personaId);
  await Promise.all([loadFacets(), loadJobs()]);
}

let debounce;
$("#filters").addEventListener("input", () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => loadJobs(), 250);
});
$("#filters").addEventListener("submit", (e) => e.preventDefault());
for (const b of $$(".segmented button")) {
  b.addEventListener("click", () => {
    state.show = b.dataset.show;
    for (const o of $$(".segmented button")) o.classList.toggle("on", o === b);
    loadJobs();
  });
}
$("#more").addEventListener("click", () => loadJobs(true));

// ---------- settings ----------

async function loadSettings() {
  const s = await api("/api/settings");
  const f = $("#settings-form");
  f.adzunaAppId.value = s.adzunaAppId;
  f.adzunaAppKey.value = "";
  f.adzunaAppKey.placeholder = s.adzunaKeySet
    ? "saved (type to replace)"
    : "(not set)";
  f.serpapiKey.value = "";
  f.serpapiKey.placeholder = s.serpapiKeySet
    ? "saved (type to replace)"
    : "(not set)";
  f.googleJobsSearches.value = s.googleJobsSearches.join("\n");
  f.greenhouseBoards.value = s.greenhouseBoards.join(", ");
  f.leverCompanies.value = s.leverCompanies.join(", ");
  f.ashbyBoards.value = s.ashbyBoards.join(", ");
}

$("#settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        adzunaAppId: f.adzunaAppId.value,
        adzunaAppKey: f.adzunaAppKey.value,
        serpapiKey: f.serpapiKey.value,
        googleJobsSearches: f.googleJobsSearches.value,
        greenhouseBoards: f.greenhouseBoards.value,
        leverCompanies: f.leverCompanies.value,
        ashbyBoards: f.ashbyBoards.value,
      }),
    });
    await loadSettings();
    $("#settings-msg").textContent =
      "Saved. Used from the next collect run (or press Run now).";
  } catch (err) {
    $("#settings-msg").textContent = err.message;
  }
});

$("#serpapi-clear").addEventListener("click", async () => {
  await api("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ clearSerpapi: true }),
  });
  await loadSettings();
  $("#settings-msg").textContent = "SerpApi key removed.";
});

$("#adzuna-clear").addEventListener("click", async () => {
  await api("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ clearAdzuna: true }),
  });
  await loadSettings();
  $("#settings-msg").textContent = "Adzuna key removed.";
});

async function loadStatus() {
  const s = await api("/api/status");
  const next = s.nextRunAt
    ? new Date(s.nextRunAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
  const line = s.collecting
    ? "Collecting now…"
    : `${s.jobs} jobs stored · next run ${next}`;
  $("#status").textContent = line;
  $("#run-info").textContent =
    `${line}. Runs every 2 hours; Remotive and Adzuna every 6 hours, Google Jobs once a day (their limits). Run now does not spend extra Google Jobs searches.`;
  $("#runs").replaceChildren(
    ...s.lastRuns.map((r) => {
      const tr = document.createElement("tr");
      const cells = [
        r.source,
        r.finishedAt ? ago(r.finishedAt) : "running",
        String(r.fetched),
        String(r.added),
        r.error || "",
      ];
      for (const [i, text] of cells.entries()) {
        const td = document.createElement("td");
        td.textContent = text;
        if (i === 4 && text) td.className = "err";
        tr.append(td);
      }
      return tr;
    }),
  );
  return s;
}

$("#run-now").addEventListener("click", async () => {
  await api("/api/run", { method: "POST" });
  await loadStatus();
  const poll = setInterval(async () => {
    const s = await loadStatus();
    if (!s.collecting) {
      clearInterval(poll);
      refreshFeed();
    }
  }, 4000);
});

// ---------- views ----------

function show(view) {
  for (const t of $$(".tab"))
    t.classList.toggle("active", t.dataset.view === view);
  for (const v of $$(".view")) v.hidden = v.id !== `view-${view}`;
  if (view === "personas")
    editPersona(
      state.personas.find((p) => p.id === state.personaId) ?? state.personas[0],
    );
  if (view === "settings") Promise.all([loadSettings(), loadStatus()]);
  if (view === "feed") refreshFeed();
  history.replaceState(null, "", view === "feed" ? "/" : `#${view}`);
}
for (const t of $$(".tab"))
  t.addEventListener("click", () => show(t.dataset.view));

(async function start() {
  await loadPersonas();
  show(location.hash.slice(1) || "feed");
  loadStatus().catch(() => {});
})();
