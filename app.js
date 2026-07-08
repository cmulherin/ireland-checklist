const state = {
  tasks: [],
  filter: "all", // all | urgent | malia | open
  category: "all",
  loading: true,
  error: null
};

const els = {};

function $(sel) { return document.querySelector(sel); }

function init() {
  els.list = $("#task-list");
  els.status = $("#status-line");
  els.progressBar = $("#progress-fill");
  els.progressLabel = $("#progress-label");
  els.countdown = $("#countdown-number");
  els.filterButtons = document.querySelectorAll("[data-filter]");
  els.categorySelect = $("#category-select");
  els.addForm = $("#add-form");
  els.addInput = $("#add-input");
  els.addCategory = $("#add-category");
  els.addUrgent = $("#add-urgent");
  els.addMalia = $("#add-malia");
  els.reload = $("#reload-btn");

  renderFlightStrip();
  startCountdown();

  els.filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter;
      els.filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  els.categorySelect.addEventListener("change", () => {
    state.category = els.categorySelect.value;
    render();
  });

  els.addForm.addEventListener("submit", onAddTask);
  els.reload.addEventListener("click", loadTasks);

  loadTasks();
}

function renderFlightStrip() {
  $("#flight-code").textContent = CONFIG.FLIGHT;
  $("#flight-route").textContent = CONFIG.ROUTE;
  $("#flight-seats").textContent = CONFIG.SEATS;
}

function startCountdown() {
  function tick() {
    const now = new Date();
    const dep = new Date(CONFIG.DEPARTURE_ISO);
    const diffMs = dep - now;
    const days = Math.max(0, Math.ceil(diffMs / 86400000));
    els.countdown.textContent = days;
  }
  tick();
  setInterval(tick, 3600000);
}

function isConfigured() {
  return CONFIG.API_URL && !CONFIG.API_URL.startsWith("PASTE_");
}

async function loadTasks() {
  if (!isConfigured()) {
    state.loading = false;
    state.error = "not_configured";
    render();
    return;
  }

  state.loading = true;
  state.error = null;
  render();

  try {
    const res = await fetch(CONFIG.API_URL, { method: "GET" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "unknown_error");
    state.tasks = data.tasks;
    state.loading = false;
    render();
  } catch (err) {
    state.loading = false;
    state.error = "fetch_failed";
    render();
  }
}

async function postAction(payload) {
  const res = await fetch(CONFIG.API_URL, {
    method: "POST",
    // text/plain avoids a CORS preflight against Apps Script, which
    // doesn't handle OPTIONS requests. The body is still valid JSON.
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret: CONFIG.SECRET, ...payload })
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "unknown_error");
  state.tasks = data.tasks;
  render();
}

async function toggleDone(id, done) {
  const task = state.tasks.find((t) => t.id === id);
  if (task) task.done = done; // optimistic
  render();
  try {
    await postAction({ action: "update", task: { id, done } });
  } catch (err) {
    setStatus("Couldn't save that change — check your connection and try again.", true);
    loadTasks();
  }
}

async function deleteTask(id) {
  const prev = state.tasks;
  state.tasks = state.tasks.filter((t) => t.id !== id);
  render();
  try {
    await postAction({ action: "delete", id });
  } catch (err) {
    state.tasks = prev;
    setStatus("Couldn't delete that task — check your connection and try again.", true);
    render();
  }
}

async function onAddTask(e) {
  e.preventDefault();
  const text = els.addInput.value.trim();
  if (!text) return;

  const task = {
    task: text,
    category: els.addCategory.value || "Other",
    urgent: els.addUrgent.checked,
    malia: els.addMalia.checked
  };

  els.addInput.value = "";
  els.addUrgent.checked = false;
  els.addMalia.checked = false;

  try {
    await postAction({ action: "add", task });
  } catch (err) {
    setStatus("Couldn't add that task — check your connection and try again.", true);
  }
}

function setStatus(text, isError) {
  els.status.textContent = text;
  els.status.classList.toggle("error", !!isError);
}

function categories() {
  const set = new Set(state.tasks.map((t) => t.category || "Other"));
  return Array.from(set);
}

function populateCategoryFilters() {
  const current = els.categorySelect.value || "all";
  const cats = categories();
  els.categorySelect.innerHTML =
    '<option value="all">All categories</option>' +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  els.categorySelect.value = cats.includes(current) ? current : "all";

  const addCatCurrent = els.addCategory.value;
  els.addCategory.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if (cats.includes(addCatCurrent)) els.addCategory.value = addCatCurrent;
}

function filteredTasks() {
  return state.tasks.filter((t) => {
    if (state.category !== "all" && (t.category || "Other") !== state.category) return false;
    if (state.filter === "urgent" && !t.urgent) return false;
    if (state.filter === "malia" && !t.malia) return false;
    if (state.filter === "open" && t.done) return false;
    return true;
  });
}

function groupByCategory(tasks) {
  const groups = {};
  tasks.forEach((t) => {
    const cat = t.category || "Other";
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(t);
  });
  return groups;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function render() {
  if (!isConfigured()) {
    els.list.innerHTML = `
      <div class="empty-state">
        <p><strong>This app isn't connected to a Sheet yet.</strong></p>
        <p>Open <code>config.js</code> and paste in your Apps Script Web App URL and secret.
        See README.md for the full setup walkthrough.</p>
      </div>`;
    setStatus("Not configured", true);
    return;
  }

  if (state.loading) {
    els.list.innerHTML = `<div class="empty-state"><p>Loading tasks…</p></div>`;
    setStatus("Loading…");
    return;
  }

  if (state.error === "fetch_failed") {
    els.list.innerHTML = `
      <div class="empty-state">
        <p><strong>Couldn't reach the Sheet.</strong></p>
        <p>Double-check the Apps Script deployment is live and API_URL in config.js is correct.</p>
      </div>`;
    setStatus("Connection error", true);
    return;
  }

  populateCategoryFilters();

  const visible = filteredTasks();
  const total = state.tasks.length;
  const done = state.tasks.filter((t) => t.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  els.progressBar.style.width = pct + "%";
  els.progressLabel.textContent = `${done} / ${total} packed \u00b7 ${pct}%`;

  setStatus(`Synced \u00b7 ${total} task${total === 1 ? "" : "s"}`);

  if (!visible.length) {
    els.list.innerHTML = `<div class="empty-state"><p>No tasks match this filter.</p></div>`;
    return;
  }

  const groups = groupByCategory(visible);
  const html = Object.keys(groups).map((cat) => {
    const items = groups[cat].map(taskRow).join("");
    return `
      <section class="category-group">
        <h3 class="category-title">${escapeHtml(cat)}</h3>
        <div class="task-rows">${items}</div>
      </section>`;
  }).join("");

  els.list.innerHTML = html;

  els.list.querySelectorAll("[data-toggle]").forEach((cb) => {
    cb.addEventListener("change", () => toggleDone(cb.dataset.toggle, cb.checked));
  });
  els.list.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => deleteTask(btn.dataset.delete));
  });
}

function taskRow(t) {
  const badges = [
    t.urgent ? '<span class="badge badge-urgent">Urgent</span>' : "",
    t.malia ? '<span class="badge badge-malia">Malia</span>' : ""
  ].join("");

  return `
    <div class="task-row ${t.done ? "done" : ""}">
      <label class="task-check">
        <input type="checkbox" data-toggle="${t.id}" ${t.done ? "checked" : ""} />
        <span class="task-text">${escapeHtml(t.task)}</span>
      </label>
      <div class="task-meta">
        ${badges}
        <button class="icon-btn" data-delete="${t.id}" aria-label="Delete task" title="Delete task">&times;</button>
      </div>
    </div>`;
}

document.addEventListener("DOMContentLoaded", init);
