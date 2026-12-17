import { catalog, starterRoutine } from "../lib/exercises/catalog.js";
import { emptySet, optionalNumber, startWorkout, validSet, workoutExercise } from "../lib/workouts/workout.js";
import { compareGroups, exerciseObservations } from "../lib/analytics/metrics.js";
import { syntheticWorkouts } from "../fixtures/workouts.js";

const storageKey = "replab.demo.v1";
const initialState = () => ({ active: null, history: [] });
const view = document.querySelector("#view");
const dialog = document.querySelector("#dialog");
const notice = document.querySelector("#notice");
const navigation = [...document.querySelectorAll("nav a")];
const pages = ["today", "train", "history", "progress"];
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const encode = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

let state = initialState();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
  if (saved && Array.isArray(saved.history) && (saved.active === null || Array.isArray(saved.active?.exercises))) state = saved;
} catch {
  showNotice("Unable to read saved demo data. You can continue with the sample workouts.");
}

let exerciseId = "bench";
let factor = "sleep";
const factors = {
  sleep: { label: "Sleep duration", groups: ["7 h or more", "Under 7 h"], classify: (c) => c?.sleepHours == null ? null : Number(c.sleepHours < 7) },
  energy: { label: "Energy", groups: ["Rated 4–5", "Rated 1–3"], classify: (c) => c?.energy == null ? null : Number(c.energy < 4) },
  caffeine: { label: "Caffeine", groups: ["Used", "Did not use"], classify: (c) => typeof c?.caffeineUsed !== "boolean" ? null : Number(!c.caffeineUsed) },
};

function showNotice(message) {
  notice.textContent = message;
  notice.hidden = !message;
}

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    showNotice("");
  } catch {
    showNotice("Browser storage is unavailable. Changes may be lost on refresh.");
  }
}

function page() {
  const route = location.hash.slice(1);
  return pages.includes(route) ? route : "today";
}

function date(timestamp, timezone) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: timezone }).format(new Date(timestamp));
}

function workouts() {
  return [...syntheticWorkouts, ...state.history].sort((a, b) => b.startAt.localeCompare(a.startAt));
}

function title(name, subtitle) {
  return '<div class="page-title"><h1>' + name + '</h1><p>' + subtitle + '</p></div>';
}

function button(label, action, style = "") {
  return '<button type="button" class="' + style + '" data-action="' + action + '">' + label + '</button>';
}

function today() {
  const latest = workouts()[0];
  return title("Today", "Track your training. Understand your performance.") +
    '<section class="hero"><p class="eyebrow">YOUR NEXT SESSION</p><h2>' +
    (state.active ? encode(state.active.title) : "Ready to train?") +
    '</h2><p>' + (state.active ? "Pick up where you left off." : "Start with a full-body routine or build a session as you go.") +
    '</p><a class="button primary" href="#train">' + (state.active ? "Resume workout" : "Choose a workout") + ' <span aria-hidden="true">→</span></a></section>' +
    '<div class="tiles"><section class="card"><p class="eyebrow">LATEST WORKOUT</p><h2>' + encode(latest.title) +
    '</h2><p>' + date(latest.startAt, latest.timezone) + (latest.id.startsWith("sample-") ? " · Sample workout" : " · Demo workout") +
    '</p><a class="text-link" href="#history">View workout history <span aria-hidden="true">→</span></a></section>' +
    '<section class="card"><p class="eyebrow">PERFORMANCE</p><h2>Explore your bench press</h2><p>Compare estimated strength across different training conditions.</p>' +
    '<a class="text-link" href="#progress">Open context explorer <span aria-hidden="true">→</span></a></section></div>';
}

function renderSet(exercise, set, index) {
  const canComplete = validSet(set, exercise.snapshot.metric);
  const target = set.target ? ' <small>' + set.target.min + '–' + set.target.max + ' reps planned</small>' : "";
  const completed = Boolean(set.completedAt);
  return '<div class="set" data-exercise="' + encode(exercise.id) + '" data-set="' + encode(set.id) + '">' +
    '<div class="set-number">Set ' + (index + 1) + target + '</div>' +
    (exercise.snapshot.metric === "load" ? '<label>Load (kg)<input data-field="load" type="number" min="0" max="2000" step="any" value="' + encode(set.load) + '"></label>' : "") +
    '<label>Reps<input data-field="reps" type="number" min="1" max="999" step="1" value="' + encode(set.reps) + '"></label>' +
    '<label>Type<select data-field="type"><option value="normal"' + (set.type === "normal" ? " selected" : "") +
    '>Working</option><option value="warmup"' + (set.type === "warmup" ? " selected" : "") + '>Warm-up</option></select></label>' +
    '<button type="button" class="set-complete" data-action="complete" aria-pressed="' + completed + '"' + (!canComplete ? " disabled" : "") + '>' +
    (completed ? "Completed" : "Complete") + '</button>' + button("Remove set", "remove-set", "quiet") + '</div>';
}

function train() {
  const workout = state.active;
  if (!workout) return title("Train", "Start a fictional workout to try the logger.") +
    '<div class="tiles"><section class="card"><p class="eyebrow">STARTER ROUTINE</p><h2>Full body</h2><p>Back squat, bench press and barbell row. Three sets each.</p>' +
    button("Start full body", "start-routine", "primary") + '</section><section class="card"><h2>Open session</h2><p>Add exercises and sets as you go.</p>' +
    button("Start empty workout", "start-empty") + '</section></div>';

  const exerciseCards = workout.exercises.map((exercise) => '<section class="card exercise" data-exercise="' + encode(exercise.id) + '">' +
    '<div class="row"><div><h2>' + encode(exercise.snapshot.name) + '</h2><p>' + encode(exercise.snapshot.equipment) +
    (exercise.snapshot.convention === "total" ? " · Total external load" : "") +
    '</p></div>' + button("Remove exercise", "remove-exercise", "quiet") + '</div>' +
    exercise.sets.map((set, index) => renderSet(exercise, set, index)).join("") +
    button("Add set", "add-set") + '</section>').join("");

  return title(encode(workout.title), "Demo workout · enter fictional values.") +
    '<div class="toolbar">' + button(workout.context ? "Edit check-in" : "Add check-in", "check-in") +
    button("Finish workout", "finish", "primary") + button("Abandon workout", "abandon", "quiet") + '</div>' +
    exerciseCards + '<form id="add-exercise" class="card row"><label>Exercise<select name="exercise">' +
    Object.entries(catalog).map(([key, item]) => '<option value="' + key + '">' + item.name + '</option>').join("") +
    '</select></label><button>Add exercise</button></form>';
}

function history() {
  return title("History", "Review the demo sessions and your logged sets.") +
    '<div class="history-list">' + workouts().map((workout) =>
      '<details class="card"><summary><strong>' + encode(workout.title) + '</strong> <span>' +
      date(workout.startAt, workout.timezone) + (workout.id.startsWith("sample-") ? " · Sample" : " · Demo") + '</span></summary>' +
      (workout.exercises.map((exercise) => '<h3>' + encode(exercise.snapshot.name) + '</h3><ul>' +
        (exercise.sets.filter((set) => set.completedAt && validSet(set, exercise.snapshot.metric)).map((set) =>
          '<li>' + (exercise.snapshot.metric === "load" ? encode(set.load) + ' kg × ' : "") + encode(set.reps) + ' reps' +
          (set.type === "warmup" ? ' · Warm-up' : '') + '</li>').join("") || '<li>No completed sets</li>') + '</ul>').join("") ||
        '<p>No exercises recorded.</p>') + '</details>').join("") + '</div>';
}

function progress() {
  const observations = exerciseObservations(workouts(), exerciseId);
  const selected = factors[factor];
  const comparison = compareGroups(observations, selected.classify);
  const max = Math.max(1, ...observations.map((observation) => observation.value));
  const stats = comparison.groups.map((group, index) => '<div class="group"><span>' + selected.groups[index] +
    '</span><strong>' + (group.median === null ? "—" : number.format(group.median) + ' <small>kg</small>') +
    '</strong><span>Median · n = ' + group.n + '</span>' +
    (group.iqr ? '<span>Middle 50% · ' + group.iqr.map((value) => number.format(value)).join("–") + ' kg</span>' : "") + '</div>').join("");
  const excluded = workouts().filter((workout) => workout.exercises.some((exercise) => exercise.exerciseId === exerciseId)).length - observations.length;
  const difference = comparison.difference === null ? "A comparison needs at least 3 observations per group." :
    'Median difference (' + selected.groups[0] + ' minus ' + selected.groups[1] + ') ' +
    (comparison.difference > 0 ? "+" : "") + number.format(comparison.difference) + " kg.";
  return title("Progress", "Explore how performance varies across sessions.") +
    '<div class="toolbar filters"><label>Exercise<select id="exercise-filter">' +
    Object.entries(catalog).map(([key, item]) => '<option value="' + key + '"' + (key === exerciseId ? " selected" : "") + '>' + item.name + '</option>').join("") +
    '</select></label><label>Context factor<select id="factor-filter">' +
    Object.entries(factors).map(([key, item]) => '<option value="' + key + '"' + (key === factor ? " selected" : "") + '>' + item.label + '</option>').join("") +
    '</select></label></div><div class="tiles progress-grid"><section class="card"><h2>Estimated 1RM</h2>' +
    (observations.length ? '<div class="chart" role="img" aria-label="Estimated one-repetition maximum by session. Exact values in the source workouts table.">' +
      observations.slice(-12).map((observation) => '<meter min="0" max="' + max + '" value="' + observation.value +
      '" title="' + number.format(observation.value) + ' kg"></meter>').join("") + '</div><p>Latest ' + Math.min(12, observations.length) + ' sessions · Epley estimate</p>'
      : '<p>No eligible weighted working sets to compare for this exercise.</p>') +
    '</section><section class="card"><h2>Context comparison</h2><p>' + comparison.status + '</p><div class="groups">' + stats +
    '</div><p>' + difference + '</p><p>' + comparison.missing + ' missing context · ' + excluded +
    ' without an eligible set</p><p>Training trends, fatigue and routine changes can influence these observations.</p></section></div>' +
    (observations.length ? '<details class="card sources"><summary>Source workouts and exact values</summary><table><thead><tr><th scope="col">Session</th><th scope="col">Estimated 1RM</th><th scope="col">Group</th></tr></thead><tbody>' +
      [...observations].reverse().map((observation) => '<tr><td>' + date(observation.date, observation.timezone) + ' · ' + encode(observation.title) +
      (observation.id.startsWith("sample-") ? ' (sample)' : '') + '</td><td>' + number.format(observation.value) + ' kg</td><td>' +
      (selected.groups[selected.classify(observation.context)] ?? "Unknown") + '</td></tr>').join("") + '</tbody></table></details>' : "");
}

const renderPage = { today, train, history, progress };

function render(focus = false) {
  const active = page();
  view.innerHTML = renderPage[active]();
  for (const link of navigation) {
    if (link.hash === "#" + active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (focus) view.focus();
}

function go(route) {
  if (page() === route) render();
  else location.hash = route;
}

function openDialog(heading, content) {
  dialog.innerHTML = '<form method="dialog"><h2 id="dialog-title">' + heading + '</h2>' + content + '</form>';
  dialog.showModal();
}

function checkIn() {
  const context = state.active.context;
  openDialog("Optional check-in", '<p>Use fictional values to try the context explorer. Entries stay in this browser.</p>' +
    '<div class="check-fields"><label>Sleep (hours)<input name="sleepHours" type="number" min="0" max="24" step="0.1" value="' +
    encode(context?.sleepHours) + '"></label><label>Energy<select name="energy"><option value="">Unknown</option>' +
    [1, 2, 3, 4, 5].map((score) => '<option' + (context?.energy === score ? " selected" : "") + '>' + score + '</option>').join("") +
    '</select></label><label>Minutes since meal<input name="mealTimingMinutes" type="number" min="0" step="1" value="' +
    encode(context?.mealTimingMinutes) + '"></label><label>Caffeine<select name="caffeineUsed"><option value="">Unknown</option>' +
    '<option value="yes"' + (context?.caffeineUsed === true ? " selected" : "") + '>Yes</option><option value="no"' +
    (context?.caffeineUsed === false ? " selected" : "") + '>No</option></select></label></div>' +
    '<div class="toolbar"><button value="save-context" class="primary">Save check-in</button><button value="close" formnovalidate>' +
    (context ? "Cancel" : "Skip") + '</button></div>');
}

function getExercise(element) {
  return state.active?.exercises.find((exercise) => exercise.id === element.closest("[data-exercise]")?.dataset.exercise);
}

function getSet(element, exercise) {
  return exercise?.sets.find((set) => set.id === element.closest("[data-set]")?.dataset.set);
}

function start(routine) {
  state.active ??= startWorkout({ routine, id, now: now(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  persist();
  go("train");
  checkIn();
}

view.addEventListener("input", (event) => {
  const control = event.target;
  const exercise = getExercise(control);
  const set = getSet(control, exercise);
  const field = control.dataset.field;
  if (!set || !["load", "reps", "type"].includes(field)) return;

  if (set[field] !== control.value) set.completedAt = null;
  set[field] = control.value;
  const complete = control.closest(".set").querySelector(".set-complete");
  complete.disabled = !validSet(set, exercise.snapshot.metric);
  complete.setAttribute("aria-pressed", String(Boolean(set.completedAt)));
  complete.textContent = set.completedAt ? "Completed" : "Complete";
  persist();
});

view.addEventListener("change", (event) => {
  if (event.target.id === "exercise-filter") exerciseId = event.target.value;
  else if (event.target.id === "factor-filter") factor = event.target.value;
  else return;
  const focusId = event.target.id;
  render();
  document.getElementById(focusId).focus();
});

view.addEventListener("submit", (event) => {
  if (event.target.id !== "add-exercise") return;
  event.preventDefault();
  const key = new FormData(event.target).get("exercise");
  if (!state.active || !Object.hasOwn(catalog, key)) return;
  state.active.exercises.push(workoutExercise(key, id));
  persist();
  render(true);
});

view.addEventListener("click", (event) => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  const action = control.dataset.action;
  if (action === "start-routine") return start(starterRoutine);
  if (action === "start-empty") return start(null);
  if (!state.active) return;
  if (action === "check-in") return checkIn();
  if (action === "finish") {
    const sets = state.active.exercises.flatMap((exercise) => exercise.sets);
    const completed = sets.filter((set) => set.completedAt).length;
    return openDialog("Finish workout", '<p>' + completed + ' completed · ' + (sets.length - completed) +
      ' unfinished sets. Your session will appear in History.</p><div class="toolbar">' +
      '<button class="primary" value="finish">Finish workout</button><button value="close">Keep logging</button></div>');
  }
  if (action === "abandon") {
    return openDialog("Abandon workout?", '<p>This removes the current demo draft.</p><div class="toolbar">' +
      '<button value="close">Keep logging</button><button value="abandon">Abandon workout</button></div>');
  }
  const exercise = getExercise(control);
  if (!exercise) return;
  const set = getSet(control, exercise);
  if (action === "add-set") exercise.sets.push(emptySet(id()));
  if (action === "remove-set" && set) exercise.sets = exercise.sets.filter((item) => item.id !== set.id);
  if (action === "remove-exercise") state.active.exercises = state.active.exercises.filter((item) => item.id !== exercise.id);
  if (action === "complete" && set && validSet(set, exercise.snapshot.metric)) {
    set.completedAt = set.completedAt ? null : now();
    control.setAttribute("aria-pressed", String(Boolean(set.completedAt)));
    control.textContent = set.completedAt ? "Completed" : "Complete";
    persist();
    return;
  }
  persist();
  render(true);
});

dialog.addEventListener("submit", (event) => {
  const action = event.submitter?.value;
  if (action === "save-context" && state.active) {
    const fields = new FormData(event.target);
    const caffeine = fields.get("caffeineUsed");
    const context = {
      sleepHours: optionalNumber(fields.get("sleepHours"), { max: 24 }),
      energy: optionalNumber(fields.get("energy"), { integer: true, max: 5 }),
      mealTimingMinutes: optionalNumber(fields.get("mealTimingMinutes"), { integer: true }),
      caffeineUsed: caffeine === "" ? null : caffeine === "yes",
    };
    state.active.context = Object.values(context).some((value) => value !== null) ? { ...context, capturedAt: now() } : null;
  } else if (action === "finish" && state.active) {
    state.history.unshift({ ...state.active, endAt: now() });
    state.active = null;
    go("history");
  } else if (action === "abandon") {
    state.active = null;
  } else if (action === "reset") {
    state = initialState();
  } else {
    return;
  }
  event.preventDefault();
  dialog.close();
  persist();
  render(true);
});

document.querySelector("#settings").addEventListener("click", () => {
  openDialog("Demo settings", '<p>The demo uses fictional sample workouts. Any sessions you add are saved in this browser.</p>' +
    '<p>Reset removes your demo drafts and finished sessions. The sample workouts stay available.</p>' +
    '<div class="toolbar"><button value="close">Close</button><button value="reset">Reset demo data</button></div>');
});

window.addEventListener("hashchange", () => render(true));
render();
