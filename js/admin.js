/* =========================================================
   Admin page: sign in, manage invitations, see replies.
   Access is enforced by the database (supabase/schema.sql):
   only accounts in the "admins" table can read or change data.
   ========================================================= */
const CONFIG = window.WEDDING_CONFIG || {};
const $ = (id) => document.getElementById(id);
const SCREENS = ["setup-notice", "loading", "login", "denied", "dashboard"];
const show = (id) => SCREENS.forEach((s) => { $(s).hidden = s !== id; });

let db = null;
let rows = [];
let editingId = null;

if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey || !window.supabase) {
  show("setup-notice");
} else {
  db = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
  // Supabase advises not awaiting its own calls inside this callback, hence setTimeout.
  db.auth.onAuthStateChange((_event, session) => setTimeout(() => route(session), 0));
}

/* ---------- Auth ---------- */
let routedUser;
async function route(session) {
  const userId = session?.user?.id ?? null;
  if (userId === routedUser) return;          // ignore token refreshes
  routedUser = userId;

  if (!session) {
    $("who").hidden = true;
    rows = [];
    show("login");
    return;
  }
  $("who").hidden = false;
  $("who-email").textContent = session.user.email;
  show("loading");

  const { data: isAdmin, error } = await db.rpc("is_admin");
  if (error || !isAdmin) {
    if (error) console.error(error);
    show("denied");
    return;
  }
  show("dashboard");
  await load();
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = $("login-status");
  const btn = e.target.querySelector("button");
  status.textContent = "";
  status.classList.remove("is-error");
  btn.disabled = true;
  const { error } = await db.auth.signInWithPassword({
    email: $("login-email").value.trim(),
    password: $("login-password").value,
  });
  btn.disabled = false;
  if (error) {
    status.textContent = "That email and password didn't work.";
    status.classList.add("is-error");
  } else {
    $("login-password").value = "";
  }
});

$("sign-out").addEventListener("click", () => db.auth.signOut());

/* ---------- Load + render ---------- */
async function load() {
  const { data, error } = await db
    .from("invitations")
    .select("*")
    .order("party_name", { ascending: true });
  if (error) {
    console.error(error);
    alert("Couldn't load the guest list: " + error.message);
    return;
  }
  rows = data;
  render();
}

function replyOf(r) {
  if (r.attending === true) return "yes";
  if (r.attending === false) return "no";
  return "waiting";
}

function render() {
  // Totals always cover everyone, whatever the filter
  const sum = (list, f) => list.reduce((n, r) => n + (f(r) || 0), 0);
  $("s-invites").textContent = rows.length;
  $("s-invited").textContent = sum(rows, (r) => r.max_guests);
  $("s-replied").textContent = rows.filter((r) => r.attending !== null).length;
  const plusOnes = rows.filter((r) => r.attending && r.plus_one).length;
  $("s-coming").textContent = sum(rows, (r) => (r.attending ? r.guests_attending : 0)) + plusOnes;
  $("s-plus").textContent = plusOnes;
  $("s-declined").textContent = rows.filter((r) => r.attending === false).length;
  $("s-waiting").textContent = rows.filter((r) => r.attending === null).length;

  const q = $("search").value.trim().toLowerCase();
  const filter = $("filter").value;
  const visible = rows.filter((r) =>
    (filter === "all" || replyOf(r) === filter) &&
    (!q || [r.party_name, r.email, r.plus_one_name, r.code].some((v) => (v || "").toLowerCase().includes(q))));

  const tbody = $("rows");
  tbody.replaceChildren(...visible.map(rowEl));
  $("empty").hidden = rows.length > 0;
}

// Build cells with textContent only: guest-written text is never treated as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

function rowEl(r) {
  const reply = replyOf(r);
  const label = { yes: "Coming", no: "Not coming", waiting: "Awaiting" }[reply];
  const when = r.responded_at
    ? new Date(r.responded_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
    : null;

  const copyBtn = el("button", { type: "button", className: "mini-btn", textContent: "Copy link" });
  copyBtn.addEventListener("click", () => copyLink(r.code, copyBtn));
  const editBtn = el("button", { type: "button", className: "mini-btn", textContent: "Edit" });
  editBtn.addEventListener("click", () => startEdit(r));
  const delBtn = el("button", { type: "button", className: "mini-btn mini-danger", textContent: "Delete" });
  delBtn.addEventListener("click", () => remove(r));

  return el("tr", {},
    el("td", {}, el("strong", { textContent: r.party_name }),
      r.email ? el("div", { className: "sub", textContent: r.email }) : null),
    el("td", {}, el("code", { className: "code", textContent: r.code }), el("div", {}, copyBtn)),
    el("td", {}, el("span", { className: `pill pill-${reply}`, textContent: label }),
      when ? el("div", { className: "sub", textContent: when }) : null),
    el("td", { className: "num", textContent:
      `${r.attending ? r.guests_attending : reply === "no" ? 0 : "–"} / ${r.max_guests}` }),
    el("td", {}, plusOneCell(r)),
    el("td", { className: "long", textContent: r.dietary || "" }),
    el("td", { className: "long", textContent: r.song || "" }),
    el("td", { className: "long", textContent: r.message || "" }),
    el("td", { className: "long", textContent: r.admin_notes || "" }),
    el("td", { className: "actions" }, editBtn, delBtn),
  );
}

function plusOneCell(r) {
  if (!r.plus_one_allowed) return el("span", { className: "sub", textContent: "Not allowed" });
  if (r.attending && r.plus_one) return el("span", { textContent: r.plus_one_name || "Yes" });
  if (r.attending && r.plus_one === false) return el("span", { className: "sub", textContent: "Not bringing one" });
  return el("span", { className: "sub", textContent: "Allowed" });
}

$("search").addEventListener("input", render);
$("filter").addEventListener("change", render);
$("refresh").addEventListener("click", load);

/* ---------- Personal links ---------- */
function inviteLink(code) {
  const base = CONFIG.siteUrl
    ? new URL(CONFIG.siteUrl)
    : new URL(location.protocol === "file:" ? "index.html" : "./", location.href);
  base.searchParams.set("invite", code);
  return base.href;
}

async function copyLink(code, btn) {
  const link = inviteLink(code);
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    window.prompt("Copy this link:", link);
    return;
  }
  const old = btn.textContent;
  btn.textContent = "Copied!";
  setTimeout(() => { btn.textContent = old; }, 1500);
}

/* ---------- Add / edit one ---------- */
const inviteForm = $("invite-form");

function setStatus(id, msg, isError = false) {
  $(id).textContent = msg;
  $(id).classList.toggle("is-error", isError);
}

function startEdit(r) {
  editingId = r.id;
  $("editor-title").textContent = "Edit invitation";
  $("f-save").textContent = "Save changes";
  $("f-cancel").hidden = false;
  inviteForm.querySelector(".edit-only").hidden = false;
  $("f-party").value = r.party_name;
  $("f-max").value = r.max_guests;
  $("f-email").value = r.email || "";
  $("f-notes").value = r.admin_notes || "";
  $("f-plus").checked = r.plus_one_allowed;
  $("f-plus-name").value = r.plus_one ? r.plus_one_name || "" : "";
  $("f-plus-name-field").hidden = !r.plus_one_allowed;
  $("f-reply").value = r.attending === null ? "" : r.attending ? "yes" : "no";
  $("f-coming").value = r.attending ? r.guests_attending : "";
  setStatus("invite-status", "");
  $("editor").scrollIntoView({ behavior: "smooth", block: "start" });
  $("f-party").focus({ preventScroll: true });
}

function stopEdit() {
  editingId = null;
  inviteForm.reset();
  $("editor-title").textContent = "Add an invitation";
  $("f-save").textContent = "Add invitation";
  $("f-cancel").hidden = true;
  inviteForm.querySelector(".edit-only").hidden = true;
  $("f-plus-name-field").hidden = true;
}
$("f-plus").addEventListener("change", () => {
  $("f-plus-name-field").hidden = !$("f-plus").checked;
});
$("f-cancel").addEventListener("click", () => { stopEdit(); setStatus("invite-status", ""); });

inviteForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const party = $("f-party").value.trim();
  const max = Number($("f-max").value);
  if (!party) return setStatus("invite-status", "Please enter a name.", true);
  if (!Number.isInteger(max) || max < 1 || max > 20) {
    return setStatus("invite-status", "Guests invited must be a whole number from 1 to 20.", true);
  }

  const record = {
    party_name: party,
    max_guests: max,
    email: $("f-email").value.trim() || null,
    admin_notes: $("f-notes").value.trim() || null,
    plus_one_allowed: $("f-plus").checked,
  };

  if (editingId) {
    const current = rows.find((r) => r.id === editingId);
    const reply = $("f-reply").value;
    if (reply === "") {
      Object.assign(record, {
        attending: null, guests_attending: null, responded_at: null,
        plus_one: null, plus_one_name: null,
      });
    } else {
      const coming = reply === "yes" ? Number($("f-coming").value || max) : 0;
      if (reply === "yes" && (coming < 1 || coming > max)) {
        return setStatus("invite-status", `Guests coming must be from 1 to ${max}.`, true);
      }
      const plusName = $("f-plus-name").value.trim();
      const bringing = reply === "yes" && record.plus_one_allowed && !!plusName;
      Object.assign(record, {
        attending: reply === "yes",
        guests_attending: coming,
        plus_one: reply === "yes" && record.plus_one_allowed ? bringing : null,
        plus_one_name: bringing ? plusName : null,
        responded_at: current?.responded_at || new Date().toISOString(),
      });
    }
  }

  // Taking away a plus one also clears any plus one already given
  if (editingId && !record.plus_one_allowed) {
    Object.assign(record, { plus_one: null, plus_one_name: null });
  }

  const btn = $("f-save");
  btn.disabled = true;
  const { error } = editingId
    ? await db.from("invitations").update(record).eq("id", editingId)
    : await db.from("invitations").insert(record);
  btn.disabled = false;

  if (error) {
    console.error(error);
    return setStatus("invite-status", "Couldn't save: " + error.message, true);
  }
  setStatus("invite-status", editingId ? `Saved ${party}.` : `Added ${party}.`);
  stopEdit();
  await load();
});

/* ---------- Delete ---------- */
async function remove(r) {
  if (!confirm(`Delete the invitation for ${r.party_name}?\n\nTheir personal link will stop working and any reply will be lost.`)) return;
  const { error } = await db.from("invitations").delete().eq("id", r.id);
  if (error) {
    alert("Couldn't delete: " + error.message);
    return;
  }
  if (editingId === r.id) stopEdit();
  await load();
}

/* ---------- Bulk add ---------- */
$("bulk-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const lines = $("bulk").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return setStatus("bulk-status", "Paste at least one line first.", true);

  const records = [];
  const problems = [];
  lines.forEach((line, i) => {
    const [name, guests, email, plus] = line.split(/\t|,/).map((p) => (p || "").trim());
    const plusOne = /^(y|yes|true|1|\+1|plus ?one)$/i.test(plus || "");
    const max = guests ? Number(guests) : 2;
    if (!name) problems.push(`line ${i + 1}: no name`);
    else if (!Number.isInteger(max) || max < 1 || max > 20) problems.push(`line ${i + 1}: "${guests}" isn't 1–20`);
    else records.push({ party_name: name, max_guests: max, email: email || null, plus_one_allowed: plusOne });
  });
  if (problems.length) {
    return setStatus("bulk-status", "Nothing added. Please fix " + problems.join("; ") + ".", true);
  }

  const { error } = await db.from("invitations").insert(records);
  if (error) {
    console.error(error);
    return setStatus("bulk-status", "Couldn't add them: " + error.message, true);
  }
  $("bulk").value = "";
  setStatus("bulk-status", `Added ${records.length} invitation${records.length === 1 ? "" : "s"}.`);
  await load();
});

/* ---------- CSV export ---------- */
$("export").addEventListener("click", () => {
  const header = ["Invitation", "Email", "Code", "Personal link", "Guests invited",
    "Plus one allowed", "Reply", "Guests coming", "Plus one", "Dietary", "Song", "Message",
    "Private notes", "Replied on"];
  const lines = rows.map((r) => [
    r.party_name, r.email, r.code, inviteLink(r.code), r.max_guests,
    r.plus_one_allowed ? "Yes" : "No",
    { yes: "Coming", no: "Not coming", waiting: "Awaiting" }[replyOf(r)],
    r.attending ? r.guests_attending : r.attending === false ? 0 : "",
    r.attending && r.plus_one ? r.plus_one_name : "",
    r.dietary, r.song, r.message, r.admin_notes,
    r.responded_at ? new Date(r.responded_at).toLocaleString("en-GB") : "",
  ]);
  const csv = [header, ...lines].map((cols) => cols.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = el("a", { href: url, download: `guest-list-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

function csvCell(v) {
  let s = v == null ? "" : String(v);
  // Stop spreadsheet apps running guest-typed text as a formula
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
