/* =========================================================
   Public site: countdown and RSVP.
   ========================================================= */
const WEDDING_DAY = "2027-07-24"; // the wedding date, in UK time

/* ---------- Countdown ----------
   Counts calendar days by the UK date, so the number changes at
   midnight UK time wherever the visitor is. */
const countdownEl = document.getElementById("countdown");

function ukToday() {
  // "en-CA" formats dates as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}

function daysUntilWedding() {
  const DAY = 86400000;
  return Math.round((Date.parse(WEDDING_DAY) - Date.parse(ukToday())) / DAY);
}

function updateCountdown() {
  const days = daysUntilWedding();
  if (days > 1) countdownEl.textContent = `${days.toLocaleString("en-GB")} days to go`;
  else if (days === 1) countdownEl.textContent = "Tomorrow!";
  else if (days === 0) countdownEl.textContent = "Today's the day!";
  else countdownEl.textContent = "Just married!";
}
updateCountdown();
setInterval(updateCountdown, 60 * 1000); // check each minute so midnight is caught promptly

/* ---------- Database ---------- */
// Settings live in js/config.js (see README).
const CONFIG = window.WEDDING_CONFIG || {};
const db = CONFIG.supabaseUrl && CONFIG.supabaseKey && window.supabase
  ? window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey)
  : null;
const CODE_KEY = "wedding-invite-code";

/* ---------- RSVP: step 1, find the invitation ---------- */
const lookupForm = document.getElementById("lookup-form");
const codeInput = document.getElementById("code");
const lookupStatus = document.getElementById("lookup-status");
const form = document.getElementById("rsvp-form");
const attendingBlock = form.querySelector(".if-attending");
const statusEl = document.getElementById("form-status");
const submitBtn = form.querySelector(".btn-submit");
const thanks = document.getElementById("thanks");

let invite = null;   // { code, party_name, email, max_guests, ...previous reply }

function cleanCode(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }

async function findInvitation(code, { quiet = false } = {}) {
  code = cleanCode(code);
  clearError("code", lookupForm);
  lookupStatus.textContent = "";
  lookupStatus.classList.remove("is-error");
  if (!code) {
    if (!quiet) showError("code", lookupForm);
    return;
  }
  if (!db) {
    lookupStatus.textContent = "RSVPs aren't open yet. Please check back soon!";
    lookupStatus.classList.add("is-error");
    console.warn("Supabase is not configured: fill in js/config.js");
    return;
  }

  const btn = lookupForm.querySelector(".btn-submit");
  btn.disabled = true;
  btn.textContent = "Looking…";
  try {
    const { data, error } = await db.rpc("get_invitation", { p_code: code });
    if (error) throw error;
    if (!data || !data.length) {
      localStorage.removeItem(CODE_KEY);
      codeInput.value = code;
      showError("code", lookupForm);
      return;
    }
    invite = { code, ...data[0] };
    localStorage.setItem(CODE_KEY, code);
    openRsvpForm();
  } catch (err) {
    console.error(err);
    lookupStatus.textContent = "Sorry, something went wrong. Please try again.";
    lookupStatus.classList.add("is-error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Find my invitation";
  }
}

lookupForm.addEventListener("submit", (e) => {
  e.preventDefault();
  findInvitation(codeInput.value);
});
codeInput.addEventListener("input", () => clearError("code", lookupForm));

/* ---------- RSVP: step 2, the prefilled form ---------- */
function openRsvpForm() {
  document.getElementById("party-name").textContent = invite.party_name;
  document.getElementById("already").hidden = !invite.responded_at;

  const guests = form.elements.namedItem("guests");
  guests.innerHTML = "";
  for (let n = 1; n <= invite.max_guests; n++) {
    guests.add(new Option(n === 1 ? "Just 1" : `${n}`, n));
  }
  document.getElementById("guests-field").hidden = invite.max_guests <= 1;
  document.querySelector('label[for="guests"]').textContent =
    `How many of you are coming? (up to ${invite.max_guests})`;

  form.elements.namedItem("email").value = invite.email || "";

  // Plus one: only offered on invitations that allow it
  document.getElementById("plus-one-block").hidden = !invite.plus_one_allowed;
  form.querySelectorAll('input[name="plus_one"]').forEach((r) => {
    r.checked = invite.plus_one != null && r.value === (invite.plus_one ? "yes" : "no");
  });
  form.elements.namedItem("plus_one_name").value = invite.plus_one_name || "";
  document.getElementById("plus-one-name-field").hidden = invite.plus_one !== true;

  form.querySelectorAll('input[name="attending"]').forEach((r) => {
    r.checked = invite.attending != null && r.value === (invite.attending ? "yes" : "no");
  });
  guests.value = String(invite.guests_attending || invite.max_guests);
  form.elements.namedItem("dietary").value = invite.dietary || "";
  form.elements.namedItem("song").value = invite.song || "";
  form.elements.namedItem("message").value = invite.message || "";
  attendingBlock.hidden = invite.attending !== true;

  lookupForm.hidden = true;
  thanks.hidden = true;
  form.hidden = false;
}

document.getElementById("change-code").addEventListener("click", () => {
  invite = null;
  localStorage.removeItem(CODE_KEY);
  form.hidden = true;
  lookupForm.hidden = false;
  codeInput.value = "";
  codeInput.focus();
});

form.addEventListener("change", (e) => {
  if (e.target.name === "attending") {
    attendingBlock.hidden = e.target.value !== "yes";
    clearError("attending");
  }
  if (e.target.name === "plus_one") {
    document.getElementById("plus-one-name-field").hidden = e.target.value !== "yes";
    clearError("plus_one");
  }
});
form.addEventListener("input", (e) => {
  if (e.target.name) clearError(e.target.name);
});

function fieldOf(name, scope = form) {
  return scope.querySelector(`.error[data-for="${name}"]`)?.closest(".field");
}
function clearError(name, scope = form) { fieldOf(name, scope)?.classList.remove("invalid"); }
function showError(name, scope = form) { fieldOf(name, scope)?.classList.add("invalid"); }

function validate() {
  const checked = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value;
  const attending = checked("attending") === "yes";
  const askPlusOne = attending && invite.plus_one_allowed;
  const checks = {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.elements.namedItem("email").value.trim()),
    attending: !!checked("attending"),
    plus_one: !askPlusOne || !!checked("plus_one"),
    plus_one_name: !(askPlusOne && checked("plus_one") === "yes") ||
      form.elements.namedItem("plus_one_name").value.trim().length > 0,
  };
  let firstBad = null;
  for (const [name, ok] of Object.entries(checks)) {
    fieldOf(name).classList.toggle("invalid", !ok);
    if (!ok && !firstBad) firstBad = name;
  }
  if (firstBad) {
    const el = firstBad === "attending" || firstBad === "plus_one"
      ? form.querySelector(`input[name="${firstBad}"]`)
      : form.elements.namedItem(firstBad);
    el.focus();
  }
  return !firstBad;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  statusEl.textContent = "";
  statusEl.classList.remove("is-error");
  if (!validate() || !invite) return;

  const v = (name) => form.elements.namedItem(name).value.trim();
  const attending = form.querySelector('input[name="attending"]:checked').value === "yes";
  const plusOne = attending && invite.plus_one_allowed &&
    form.querySelector('input[name="plus_one"]:checked')?.value === "yes";
  const reply = {
    p_code: invite.code,
    p_attending: attending,
    p_guests: attending ? Number(v("guests")) : 0,
    p_email: v("email"),
    p_plus_one: plusOne,
    p_plus_one_name: plusOne ? v("plus_one_name") : "",
    p_dietary: attending ? v("dietary") : "",
    p_song: attending ? v("song") : "",
    p_message: v("message"),
  };

  submitBtn.disabled = true;
  submitBtn.textContent = "Sending…";
  try {
    const { data, error } = await db.rpc("submit_rsvp", reply);
    if (error) throw error;
    if (data !== true) throw new Error("Invitation not found");
    Object.assign(invite, {
      attending, guests_attending: reply.p_guests,
      email: reply.p_email,
      plus_one: invite.plus_one_allowed && attending ? plusOne : null,
      plus_one_name: plusOne ? reply.p_plus_one_name : null,
      dietary: reply.p_dietary, song: reply.p_song, message: reply.p_message,
      responded_at: new Date().toISOString(),
    });
    showThanks(attending);
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Sorry, something went wrong sending your RSVP. Please try again, or get in touch with us directly.";
    statusEl.classList.add("is-error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Send RSVP";
  }
});

function showThanks(attending) {
  document.getElementById("thanks-title").textContent =
    attending ? "See you there!" : "We'll miss you!";
  document.getElementById("thanks-msg").textContent = attending
    ? `Thank you, ${invite.party_name}. Get your dancing shoes ready for 24 July 2027.`
    : `Thank you for letting us know, ${invite.party_name}. You'll be with us in spirit!`;
  form.hidden = true;
  thanks.hidden = false;
  thanks.focus();
}

document.getElementById("edit-reply").addEventListener("click", openRsvpForm);

/* ---------- Start: use the code from the link, or the one we remembered ---------- */
const linkCode = new URLSearchParams(location.search).get("invite");
const startCode = cleanCode(linkCode || localStorage.getItem(CODE_KEY));
if (startCode) {
  codeInput.value = startCode;
  findInvitation(startCode, { quiet: true });
}
