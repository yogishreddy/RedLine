// The dashboard. It only reads /api/state and calls the same routes as before. ?demo runs an offline simulation in the browser.
const $ = (id) => document.getElementById(id),
  esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
const shownPins = new Set();
const T = (t) =>
    t
      ? new Date(t * 1000).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
        })
      : "–",
  H = (t) =>
    new Date(t * 1000).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
const ago = (s) => (s < 90 ? "just now" : left(s, 0) + " ago");
const left = (t, n) => {
    let m = Math.round((t - n) / 60);
    return m <= 0
      ? "now"
      : m < 60
        ? m + " min"
        : m < 2880
          ? ((h) => h + (h === 1 ? " hour" : " hours"))(Math.round(m / 60))
          : Math.round(m / 1440) + " days";
  },
  W = (s) => esc(String(s || "").replace(/_/g, " ")),
  cap = (s) => {
    s = W(s);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
const TONE = {
  ok: [
    "booked",
    "confirmed",
    "arrived",
    "accepted",
    "donated",
    "unit_ready",
    "issued",
    "held",
    "active",
    "completed",
  ],
  wait: ["queued", "calling", "standby", "dialing", "pending", "testing"],
  bad: [
    "dropped",
    "ineligible",
    "unreachable",
    "no_show",
    "turned_away",
    "unit_failed",
    "cancelled",
    "failed",
    "no-answer",
    "busy",
    "error",
    "expired",
  ],
};
// A PIN or a phone number must never be readable on a projected screen unless someone asks for it.
const hide = (t) =>
  String(t ?? "")
    .replace(/(PIN\D{0,24})\d(?:[\s,.-]*\d){3}/gi, "$1••••")
    .replace(/\+?91[\s-]?\d{5}[\s-]?\d{5}\b/g, "+91 ••••••••••");
const person = (n) => String(n || "").replace(/ \(demo\)$/, "");
// The engine stores a few call purposes as keys, such as "arranged:2@…". People read these words instead.
const objective = (k) =>
  /^(earlier )?(arranged|ready):/.test(k.purpose || "")
    ? "Tell the family what is arranged"
    : k.purpose === "stock"
      ? "Check stock and donation times"
      : k.purpose === "status"
        ? "Check on the donor"
        : cap(k.purpose);
const tag = (s, x) =>
    `<span class="tag ${Object.keys(TONE).find((k) => TONE[k].includes(s)) || ""}">${x ? esc(x) : cap(s)}</span>`,
  src = (l) =>
    l === "phone" ? '<span class="tag info">Phone</span>' : '<span class="tag">Simulated</span>';
const NAMES = { SDP: "single donor platelets", RDP: "random donor platelets" };
let S = null,
  cur = null;
async function api(u, b) {
  if (local) throw Error("Offline simulation");
  const r = await fetch(
    u,
    b === undefined
      ? { signal: AbortSignal.timeout(5000) }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) },
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(typeof j.detail === "string" ? j.detail : "Please check the details and try again.");
  return j;
}
function table(head, rows, empty) {
  return rows.length
    ? `<div class="scroll"><table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>`
    : `<p class="mute">${empty}</p>`;
}
const card = (t, b, x = "") =>
  `<section class="card"><div class="row between"><h2>${t}</h2>${x}</div>${b}</section>`;
function panels(d) {
  const c = d.case;
  const stockRows = d.stock.map((s) => [
    `${esc(s.centre)}<br><small>${esc(s.phone)}</small>`,
    `${s.units ?? "Yes, no count"} <small>${esc(s.component)}</small>`,
    T(s.updated),
  ]);
  const SH = ["Centre", "Listed", "Updated"],
    stock = card(
      "Government stock list",
      table(
        SH,
        stockRows.slice(0, 4),
        c.stock_state === "done" ? "No centre lists this group right now." : "Not checked yet.",
      ) +
        (stockRows.length > 4
          ? `<details data-k="stock"><summary>${stockRows.length - 4} more</summary>${table(SH, stockRows.slice(4), "")}</details>`
          : "") +
        (c.stock_source
          ? '<p class="mute" style="margin-top:8px">Real e-RaktKosh listings. A listing is not a reservation, and this demo does not call these centres.</p>'
          : ""),
      c.stock_source === "live"
        ? `<span class="tag ok">Live, ${H(c.stock_fetched)}</span>`
        : c.stock_source === "saved"
          ? `<span class="tag wait">Saved copy, ${T(c.stock_fetched)}</span>`
          : c.stock_source
            ? '<span class="tag bad">Unavailable</span>'
            : "",
    );
  const centres = card(
    "Centre replies",
    table(
      ["Centre", "Available", "Hold", ""],
      d.centres.map((x) => [
        `${esc(person(x.name))}<br><small>${esc(x.area)}</small>`,
        x.available ?? "Not said",
        x.held ? `${x.held}, collect ${x.collect_from ? T(x.collect_from) + " to " : "until "}${T(x.hold_until)} ${tag(x.hold_state)}` : "None",
        src(x.line),
      ]),
      "No centre has replied yet.",
    ),
  );
  const donors = card(
    "Donors",
    table(
      ["Donor", "Status", "Why"],
      d.donors.map((x) => [
        `${esc(person(x.name))}<br><small>${esc(x.area)}</small>`,
        tag(x.state, x.state === "standby" ? "Standby" : x.state === "skipped" ? "Not called" : ""),
        // Why a person cannot donate can be a health fact, so it stays off the screen.
        x.state === "skipped" || x.state === "ineligible"
          ? "Wrong group, or not able to donate now"
          : `${esc(x.note || x.why)}${x.note ? `<br><small>${esc(x.why)}</small>` : ""}`,
      ]),
      "Donors are only called if no centre can hold a unit.",
    ),
  );
  const taken = (s) => d.bookings.filter((b) => b.slot_id === s.id && !TONE.bad.includes(b.state))[0];
  const books = card(
    "Slots and bookings",
    table(
      ["Time", "Centre", "Place"],
      d.slots.map((s) => {
        const b = taken(s);
        return [
          T(s.start),
          esc(s.centre),
          b ? `${esc(person(b.donor))} ${tag(b.state)}` : '<span class="tag">Free</span>',
        ];
      }),
      "No donation times offered yet.",
    ) +
      (d.bookings.length
        ? '<h2 style="margin-top:16px">Donation proof</h2>' +
          table(
            ["PIN", "Donor", "Result", "Last change"],
            d.bookings.map((b) => [
              TONE.bad.includes(b.state)
              ? "—"
              : `<span class="code">${shownPins.has(b.id) ? esc(b.code) : "••••"}</span> <button class="link" data-pin="${b.id}">${shownPins.has(b.id) ? "Hide" : "Show"}</button>`,
              esc(person(b.donor)),
              `${tag(b.state)}${b.note ? `<br><small>${esc(b.note)}</small>` : ""}`,
              H(b.updated),
            ]),
            "",
          )
        : ""),
  );
  const jobs = card(
    "Follow-ups",
    table(
      ["What", "When", ""],
      d.jobs.map((j) => [
        (j.kind === "followup" ? "Ask if still coming: " : "Ask the centre about: ") + esc(person(j.donor)),
        T(j.due),
        j.state === "pending"
          ? `<button data-job="${j.id}">Do it now</button>`
          : `<span class="tag">${j.state === "done" ? "Done" : "No longer needed"}</span>`,
      ]),
      "Follow-ups appear after a booking.",
    ),
  );
  const calls = card(
    "Calls",
    d.calls
      .map(
        (k) =>
          `<div class="ev"><div class="row between"><span><b>${esc(person(k.person_name))}</b> ${tag(k.status)}${k.direction === "in" ? ' <span class="tag info">Called us</span>' : ""}</span>${src(k.line)}</div><small>${esc(k.outcome || k.summary || "")}${k.attempt > 1 ? " (second try)" : ""}${k.cost != null ? `, cost ${esc(k.cost)}` : ""}</small>${
            k.brief
              ? `<details data-k="b${k.id}"><summary>What the agent was told</summary><pre>${detail(k.brief)}</pre></details>`
              : ""
          }${k.transcript ? `<details data-k="t${k.id}"><summary>Transcript</summary>${bubble(k.transcript)}</details>` : ""}</div>`,
      )
      .join("") || '<p class="mute">No calls yet.</p>',
  );
  const memory = card(
    "What we remember",
    table(
      ["Who", "About", "Note"],
      (d.notes || []).map((n) => [esc(person(n.who)), cap(n.topic), esc(hide(n.text))]),
      "Useful details people mention on a call are kept here for the next one.",
    ),
  );
  return { stock, centres, donors, books, jobs, calls, memory };
}
$("new").onclick = () => {
  $("nerr").textContent = "";
  if (S?.hosted) {
    $("consent").checked = $("fullTest").checked = false;
    $("nmode").options[1].textContent = "Live test on my phone";
    $("nmode").options[1].disabled = !S.calls_on || !S.remaining;
    $("nmode").value = "sim";
    $("nmode").onchange();
  }
  $("dnew").showModal();
};
$("nmode").onchange = () => {
  const p = $("nmode").value === "phone";
  $("testOptions").hidden = !(p && S?.hosted);
  $("lphone").hidden = !p;
  $("lauto").hidden = p;
};
$("ngo").onclick = async () => {
  if (local) return reset();
  if (busy) return;
  busy = true;
  try {
    $("ngo").disabled = true;
    $("ngo").textContent = "Starting…";
    $("nerr").textContent = "";
    const r = await api("/api/cases", {
      name: $("nname").value,
      phone: $("nphone").value.replace(/\s/g, ""),
      mode: $("nmode").value,
      auto_centre: $("nauto").checked,
      consent: $("consent").checked,
      full_test: $("fullTest").checked,
    });
    $("dnew").close();
    navigate(r.id);
  } catch (e) {
    $("nerr").textContent = e.message;
  } finally {
    $("ngo").disabled = false;
    $("ngo").textContent = "Start";
    busy = false;
  }
};

$("pclose").onclick = () => $("dpeople").close();
function listPeople() {
  $("plist").innerHTML = table(
    ["Role", "Name", "Line", "Phone", "Agreed", ""],
    S.people.map((p) => [
      p.kind === "centre" ? "Centre" : `Donor ${esc(p.blood_group)}`,
      `<input id="pn${p.id}" aria-label="Name" value="${esc(p.name)}">`,
      `<select id="pl${p.id}" aria-label="Line"><option value="sim">Simulated</option><option value="phone" ${p.line === "phone" ? "selected" : ""}>Real phone</option></select>`,
      `<input id="pp${p.id}" aria-label="Phone" placeholder="+91XXXXXXXXXX" value="${p.line === "phone" ? esc(p.phone) : ""}">`,
      `<input type="checkbox" id="pc${p.id}" aria-label="Agreed to be called" ${p.line === "phone" ? "checked" : ""}>`,
      `<button data-save="${p.id}">Save</button>`,
    ]),
    "",
  );
}
$("people").onclick = () => {
  if (!S || local) return;
  $("perr").textContent = "";
  listPeople();
  $("dpeople").showModal();
};
$("ak").onchange = () =>
  document.querySelectorAll("[data-donor]").forEach((x) => (x.hidden = $("ak").value === "centre"));
$("ago").onclick = async () => {
  if (busy) return;
  busy = true;
  try {
    await api("/api/people", {
      kind: $("ak").value,
      name: $("an").value,
      area: $("aa").value,
      phone: $("ap").value.replace(/\s/g, ""),
      consent: $("ac").checked,
      blood_group: $("ag").value,
      sex: $("as").value,
      age: +$("ay").value || 0,
      weight: +$("aw").value || 0,
    });
    S = await api("/api/state" + (cur ? "?case=" + cur : ""));
    listPeople();
    $("an").value = $("ap").value = "";
    $("ac").checked = false;
    $("perr").textContent = "Added.";
  } catch (x) {
    $("perr").textContent = x.message;
  } finally {
    busy = false;
  }
};
$("plist").onclick = async (e) => {
  const i = e.target.dataset.save;
  if (!i || busy) return;
  busy = true;
  try {
    await api("/api/people/" + i, {
      name: $("pn" + i).value,
      line: $("pl" + i).value,
      phone: $("pp" + i).value.replace(/\s/g, ""),
      consent: $("pc" + i).checked,
    });
    $("perr").textContent = "";
    e.target.textContent = "Saved";
  } catch (x) {
    $("perr").textContent = x.message;
  } finally {
    busy = false;
  }
};
const publicDemo = document.body.hasAttribute('data-public-demo');
const local = publicDemo || location.protocol === "file:" || location.search === "?demo";
let phase = 4,
  scenario = 2,
  timer,
  base = Date.now() / 1000,
  marks = {},
  lostAt = 0;
const scenarios = [
  "Successful coordination",
  "Stock available",
  "Primary cancellation",
  "Standby declines",
  "Screening rejection",
  "Wrong PIN",
  "Successful issuance",
  "Donor no-show",
];
// The guided view uses the same isolated simulation as the operator view.
function guided(on) {
  if (!on && (timer || !recording.paused)) pause();
  document.body.classList.toggle("guided", on);
  $("guided").hidden = !on;
  $("switchView").textContent = on ? "Operator view" : "Guided demo";
  if (on) {
    $("playback").append($("controls"));
    $("controls").classList.remove("compact");
  } else {
    $("demo").after($("controls"));
    $("demo").setAttribute("aria-expanded", "true");
  }
  menu(false);
  window.scrollTo(0, 0);
}
// Each participant answers from the current scenario. No phone or API access.
function exchange(p, contact) {
  const {primary, backup, reserve, group, hospital} = example;
  const centre = "Indiranagar Blood Centre";
  const donor = contact || (lostAt ? (scenario === 3 ? reserve : backup) : primary);
  const stock = scenario === 1;
  const cancelled = [2, 3].includes(scenario);
  return [
    ["Family", `One unit of ${group} platelets for ${hospital}.`, "What does the doctor’s request say?"],
    [centre, stock ? "We have one unit. Let me check the reservation." : "We’re out. Let me check donor slots.", `Do you have one unit of ${group} platelets?`],
    stock ? [centre, "Reserved for collection. We’ll confirm when issued.", "Can you hold that unit?"] :
      [centre, "Yes. We can take a donor in 30 minutes.", "Can you offer a donation appointment?"],
    [primary, "Yes, I can be there in half an hour.", `${primary}, can you come to Indiranagar?`],
    [backup, "Yes. Call me if the slot opens up.", `${backup}, can you be our standby donor?`],
    cancelled ? [primary, "My bike broke down. I can’t make it.", "Can you still get to the centre?"] :
      [centre, scenario === 7 ? "The donor hasn’t arrived." : "We need a different donor.", "Can you confirm the appointment status?"],
    [backup, "I’m stuck at work. Please try someone else.", `${backup}, can you take the open slot?`],
    [donor, "Yes, I’m on my way.", `${donor}, can you confirm your appointment?`],
    [centre, `Yes, ${donor} just checked in.`, "Has the donor arrived?"],
    [centre, "Yes. We’ll verify the PIN after donation.", "Has the donor passed screening?"],
    [centre, "Yes, the PIN matched. Testing is next.", "Is the donation complete?"],
    [centre, "Testing passed. We haven’t issued it yet.", "Is the unit ready?"],
    [centre, `Yes, one unit of ${group} platelets has been issued.`, "Can you confirm the unit was issued?"],
  ][p];
}

function dialogueText(p, contact) {
  const [, reply, question] = exchange(p, contact);
  return `assistant: ${question}\nuser: ${reply}`;
}

let voiced = false, generation = 0;
const recording = new Audio();
const hasClip = () => example.id === 1 && scenario === 3;
function playClip(onDone, onFailure) {
  recording.onended = onDone;
  recording.onerror = onFailure;
  recording.src = "/ui/voices/" + phase + ".mp3";
  recording.play().catch(onFailure);
}
const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
function playback() {
  if (timer) { pause(); controls(); return; }
  if (phase === 12) reset();
  const run = ++generation;
  function advance() {
    if (generation !== run) return;
    recording.pause();
    next();
    if (generation === run) playStep();
    else if (phase === 12 && voiced && hasClip()) {
      playClip(null, () => {});
    } else if (phase === 12 && voiced && canSpeak) {
      const [, answer, question] = exchange(12);
      const summary = new SpeechSynthesisUtterance(question + " " + answer.replace("+", " positive").replace("−", " negative"));
      summary.lang = "en-IN";
      speechSynthesis.speak(summary);
    }
  }
  function playStep() {
    timer = setTimeout(advance, 4000);
    if (!voiced) return;
    if (hasClip()) {
      clearTimeout(timer);
      const current = phase;
      const resume = delay => {
        if (run !== generation || current !== phase) return;
        clearTimeout(timer);
        timer = setTimeout(advance, delay);
      };
      timer = setTimeout(advance, 16000);
      playClip(() => resume(350), () => resume(4000));
      return;
    }
    if (!canSpeak) return;
    const [speaker, reply, question] = exchange(phase);
    const voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
    const people = ["Asha", "Family", "Indiranagar Blood Centre", example.primary, example.backup, example.reserve];
    const lines = [["Asha", question], [speaker, reply]];
    clearTimeout(timer);
    const fallback = () => {
      if (generation !== run) return;
      voiced = false;
      clearTimeout(timer);
      speechSynthesis.cancel();
      $("voiceToggle").checked = false;
      $("voiceStatus").textContent = "Voice unavailable · Reading mode";
      timer = setTimeout(advance, 4000);
    };
    timer = setTimeout(fallback, 20000);
    function speak() {
      if (generation !== run || !voiced) return;
      if (!lines.length) {
        clearTimeout(timer);
        timer = setTimeout(advance, 550);
        return;
      }
      const [who, text] = lines.shift();
      const index = people.indexOf(who);
      const u = new SpeechSynthesisUtterance(text.replace(/(AB|A|B|O)([+−-])/g, (_, g, sign) => g + (sign === "+" ? " positive" : " negative")));
      u.lang = "en-IN";
      if (voices.length) u.voice = voices[index % voices.length];
      u.pitch = [1, 1.12, 0.88, 1.18, 0.8, 1.05][index];
      u.rate = 1.04;
      u.onend = speak;
      u.onerror = () => { if (voiced) fallback(); };
      speechSynthesis.speak(u);
    }
    speak();
  }
  playStep();
  controls();
}

$("voiceToggle").onchange = e => {
  const playing = !!timer;
  pause();
  voiced = e.target.checked;
  $("voiceStatus").textContent = "Read aloud";
  if (playing) playback();
};
window.addEventListener("pagehide", pause);

function story(d) {
  const p = phase,
    stock = scenario === 1 && p >= 2,
    replaced = lostAt && p >= 7;

  const name = d.bookings.at(-1)?.donor || example.primary;
  const step = stock ? 5 : [0, 1, 1, 2, 3, 3, 3, 4, 4, 4, 4, 4, 5][p];
  const done = p === 12;
  const labels = [
    "Patient intake",
    "Blood centre search",
    "Donor matching",
    p === 5 || p === 6 ? "Backup activation" : "Donor follow-up",
    "Arrival & testing",
    "Unit issuance",
  ];
  const notes = [
    "Intake agent",
    "Blood centre agent",
    "Donor agent",
    p === 5 || p === 6 ? "Donor agent" : "Follow-up agent",
    "Centre staff",
    "Centre staff",
  ];
  const seconds = replaced ? Math.round(d.bookings.at(-1).created - d.bookings[0].updated) : null;
  const rows = [
    [
      "One request for platelets",
      "Follow a simulated call from family intake to unit issuance. No phone number needed.",
    ],
    [
      `Searching for ${example.group} platelets`,
      scenario === 1 ? "A listing looks promising. Asha calls to confirm availability." : "No match in the stock list. Asha checks directly with the blood centre.",
    ],
    [
      "A donation slot is open",
      `Indiranagar Centre has no ${example.group} platelets in stock. The donor agent can now book an appointment.`,
    ],
    [
      `Checking with ${example.primary}`,
      `The donor agent is asking ${example.primary} to take the available appointment.`,
    ],
    [
      `Securing a backup donor`,
      `${example.primary} has the appointment. Asha asks ${example.backup} to stand by in case plans change.`,
    ],
    [
      scenario === 7
        ? "Centre reported a no-show"
        : scenario === 4
          ? "A new donor is needed"
          : `${example.primary} cancelled`,
      [4, 7].includes(scenario)
        ? `The centre needs a replacement. The donor agent is calling ${example.backup} to offer the slot.`
        : `${example.primary}’s slot is open again. The donor agent is calling ${example.backup} to offer the slot.`,
    ],
    [
      `${example.backup} can’t take the slot`,
      `The donor agent is calling ${example.reserve}, the next available donor. The appointment is still open.`,
    ],
    [
      replaced ? name + " took the slot" : `${example.primary} confirmed the appointment`,
      replaced
        ? "Replacement confirmed in " +
          seconds +
          (seconds === 1 ? " second" : " seconds") +
          ". " + name + " has a new PIN, and the old one no longer works."
        : `${example.primary} has a four-digit PIN to give the centre once the donation is done.`,
    ],
    [
      "The donor has arrived",
      "Centre staff marked " + name + " as arrived. They must now decide whether the donation can proceed.",
    ],
    ["Screening complete", name + " can donate. Staff will enter the donor’s PIN when the donation is complete."],
    [
      "Donation complete",
      "The PIN matched. Centre staff will test the donated platelets before the unit can be issued.",
    ],
    ["The unit is ready", "Testing passed. The request stays open until the centre confirms issuance."],
    [
      "Request fulfilled",
      `Indiranagar Centre confirmed that it issued the requested unit of ${example.group} platelets.`,
    ],
  ];
  if (stock && !done)
    rows[p] = [
      "A unit is reserved",
      `Indiranagar Centre has ${example.group} platelets available. The centre can issue the unit directly without calling donors.`,
    ];
  const [headline, description] = rows[p];
  put(
    "caseBrief",
    `<div class="blood">${esc(d.case.blood_group)}</div><div><h1>${d.case.units} unit of platelets</h1><span>${esc(d.case.hospital)} · ${esc(d.case.component)} · ${esc(d.case.code)}</span></div><div class="until"><span>${done ? "Issued" : "Time remaining"}</span>${done ? `<b>${d.case.units} of ${d.case.units}</b>` : clock(d.case.needed_by)}</div>`,
  );
  put(
    "route",
    labels
      .map((label, i) => {
        const skip = stock && i > 1 && i < 5,
          complete = i < step || done,
          here = i === step && !done;
        return `<li class="${skip ? "bypass" : complete ? "past" : here ? "here" : ""}" ${here ? 'aria-current="step"' : ""}><i>${skip ? "–" : complete ? icon(6) : i + 1}</i><div>${label}<small>${skip ? "Not needed" : notes[i]}</small></div></li>`;
      })
      .join(""),
  );
  const [speaker, reply, question] = exchange(p);
  const roster = stock ? "" : d.people.slice(0, 3).map((person, i) => {
    const status = d.donors[i]?.state || ["Primary", "Standby", "Reserve"][i];
    const label = {dropped: "Cancelled", turned_away: "Released", no_show: "No-show"}[status] || cap(status);
    return `<div class="candidate" data-stage="${status}"><b>${esc(person.name)}</b>
      <span>${person.km} km · ${esc(label)}</span></div>`;
  }).join("");
  const dialogue = `<div class="dialogue" aria-live="polite">
    <div><b>Asha · RedLine</b>${esc(question)}</div>
    <div><b>${esc(speaker)}</b>${esc(reply)}</div>
  </div>`;
  const choice = p === 1 && scenario !== 1 ? [1, "Centre has stock", 2] :
    p === 4 && scenario !== 2 && scenario !== 3 ? [2, "Simulate cancellation", 5] :
    p === 5 && scenario === 2 ? [3, "Make standby decline", 6] : null;
  const alternative = choice ? `<button class="branch" onclick="pause();scenario=${choice[0]};move(${choice[2]})">Try a different outcome · ${choice[1]} →</button>` : "";
  put(
    "narrative",
    `<div class="eyebrow">${icon(done ? 6 : step > 3 ? 1 : step)} ${notes[step]} <span>·</span> ${done ? "Complete" : "Step " + (step + 1) + " of 6"}</div><div role="status"><h2>${headline}</h2><p>${description}</p></div>${dialogue}
      ${roster ? `<div class="candidates">${roster}</div>` : ""}
      ${alternative}`,
  );
}

function demoCase(x) {
  const p = x.phase;
  return {
    id: x.id,
    code: "RL-" + (1041 + x.id),
    mode: "sim",
    blood_group: x.group,
    component: "SDP",
    units: 1,
    hospital: x.hospital,
    needed_by: x.base + x.window,

    state:
      x.scenario === 1 && p === 2
        ? "unit_ready"
        : [
            "new",
            "checking_stock",
            "calling_centres",
            "finding_donors",
            "booked",
            "finding_donors",
            "finding_donors",
            "booked",
            "arrived",
            "arrived",
            "testing",
            "unit_ready",
            "closed",
          ][p],
    outcome: p === 12 ? "fulfilled" : "",
  };
}
function simulation(example) {
  const now = Date.now() / 1000,
    p = phase,
    stock = scenario === 1 && p >= 2,
    loss = !!lostAt,
    decline = scenario === 3 && p >= 6,
    swap = loss && p >= 7,
    noShow = scenario === 7;
  const c = demoCase(example);
  const name = swap ? (decline ? example.reserve : example.backup) : example.primary,
    state = ["confirmed", "arrived", "accepted", "donated", "unit_ready", "issued"][Math.max(0, p - 7)];
  const b = {
    id: 1,
    donor: example.primary,
    donor_id: 1,
    slot_id: 1,
    start: noShow ? base - 60 : base + 1800,
    created: noShow ? base - 120 : base - 60,
    code: String(3166 + example.id),
    state: loss ? (scenario === 7 ? "no_show" : scenario === 4 ? "turned_away" : "cancelled") : state,
    updated: lostAt || base,

    centre: "Indiranagar Centre",
  };
  const bookings =
    stock || p < 4
      ? []
      : [
          b,
          ...(swap
            ? [
                {
                  ...b,
                  id: 2,
                  donor: name,
                  slot_id: 2,
                  donor_id: decline ? 3 : 2,
                  start: base + 2400,
                  created: marks[7],
                  updated: marks[p] || marks[7],
                  code: String(4828 + example.id),
                  state,
                },
              ]
            : []),
        ];
  const people = [example.primary, example.backup, example.reserve, "Dev"].map((name, i) => ({
    name,
    id: i + 1,
    km: [2.3, 3.1, 4.2, 6][i],
  }));
  const donors =
    stock || p < 3
      ? []
      : people.map((person, i) => {
          const booking = bookings.find((b) => b.donor_id === person.id);
          let state = "queued";
          if (booking)
            state =
              {
                cancelled: "dropped",
                turned_away: "turned_away",
                no_show: "no_show",
                donated: "donated",
                unit_ready: "donated",
                issued: "donated",
              }[booking.state] || "booked";
          else if (i === 1 && decline) state = "declined";
          else if (p === 12) state = "released";
          else if ((i === 0 && p === 3) || (i === 1 && p === 5) || (i === 2 && p === 6))
            state = "calling";
          else if (i === 1 && p >= 4) state = "standby";
          return { ...person, donor_id: person.id, rank: i + 1, state };
        });
  const events = [],
    calls = [];
  function event(text, actor, ts, call_id) {
    events.unshift({ id: events.length + 1, text, actor, ts, call_id });
  }
  function call(role, person_name, purpose, outcome, ts, status = "completed", transcript = "") {
    const id = calls.length + 1;
    calls.unshift({
      id,
      role,
      person_name,
      purpose,
      status,
      outcome,
      created: status === "active" && id > 5 ? ts : ts - 18,
      ended: status === "completed" ? ts : null,
      line: "sim",
      transcript: transcript || (status === "active" ? "" : dialogueText({
        "Confirm platelet request": 0, "Check stock": 2, "Book a donor": 3,
        "Secure backup": 4, "Confirm the appointment": [2,3].includes(scenario) ? 5 : 7,
        "Ask standby donor to take the slot": scenario === 3 ? 6 : 7,
        "Confirm next available donor": 7,
      }[purpose], person_name)),
    });
    event(outcome || purpose, role, ts, id);
  }
  call(
    "intake",
    "Family",
    "Confirm platelet request",
    `Family confirmed 1 unit of ${example.group} platelets`,
    base - 225,
  );
  if (p >= 1)
    event(scenario === 1 ? "Stock listing found" : "No matching stock listed", "Stock search", base - 183);
  if (p >= 2)
    call(
      "centre",
      "Indiranagar Centre",
      "Check stock",
      stock ? "Centre reserved one unit" : "No stock · Donation slot offered",
      base - 135,
    );
  if (!stock && p >= 3)
    call(
      "donor",
      example.primary,
      "Book a donor",
      p === 3 ? "" : `${example.primary} accepted the appointment`,
      base - 60,
      p === 3 ? "active" : "completed",
    );
  if (!stock && p >= 4) {
    call("donor", example.backup, "Secure backup", `${example.backup} agreed to stand by`, base - 32);
    call(
      "followup_donor",
      example.primary,
      "Confirm the appointment",
      p === 4
        ? ""
        : loss && ![4, 7].includes(scenario)
          ? `${example.primary} cancelled her appointment`
          : "Appointment confirmed",
      p === 4 ? marks[4] || base : lostAt || marks[7],
      p === 4 ? "active" : "completed",
      p === 4
        ? ""
        : loss && ![4, 7].includes(scenario)
          ? "assistant: Can you still make your appointment?\nuser: My bike broke down. I cannot get there in time."
          : "",
    );
    if (loss) {
      event(
        scenario === 7
          ? "Centre reported a no-show"
          : scenario === 4
            ? "Centre requested replacement"
            : "Appointment cancelled · Slot released",
        "Coordination",
        lostAt,
      );
      call(
        "donor",
        example.backup,
        "Ask standby donor to take the slot",
        p === 5
          ? ""
          : decline
            ? `${example.backup} declined · Calling next candidate`
            : `${example.backup} accepted the replacement slot`,
        marks[6] || marks[7] || lostAt,
        p === 5 ? "active" : "completed",
      );
      if (decline)
        call(
          "donor",
          example.reserve,
          "Confirm next available donor",
          swap ? `${example.reserve} accepted the slot` : "",
          marks[7] || marks[6],
          swap ? "completed" : "active",
        );
      if (swap) event(name + " booked as primary donor", "Donor agent", marks[7]);
    }
  }
  for (let i = 8; i <= p; i++)
    if (!stock || i === 12)
      event(
        [
          "Donor arrived",
          "Screening passed",
          "PIN verified · Donation completed",
          "Testing passed · Unit ready",
          "Unit issued · Request fulfilled",
        ][i - 8],
        "Centre staff",
        marks[i],
      );
  return {
    case: c,
    cases: [c],
    now,
    bookings,
    people,
    donors,
    calls,
    events,
    stock: [],
    centres:
      p >= 2
        ? [
            {
              name: "Indiranagar Centre",
              held: stock ? 1 : 0,
              hold_state: stock ? (p === 12 ? "issued" : "held") : "none",
              hold_until: base + 3600,
              available: stock ? 1 : 0,
            },
          ]
        : [],
    slots:
      stock || p < 2
        ? []
        : [
            { id: 1, centre: b.centre, start: b.start },
            { id: 2, centre: b.centre, start: base + 2400 },
          ],
    jobs: [],
  };
}
function pause() {
  generation++;
  recording.pause();
  clearTimeout(timer);
  if (voiced && canSpeak) speechSynthesis.cancel();
  timer = null;
}
function move(p) {
  if (p === 5) lostAt = Date.now() / 1000;
  phase = p;
  marks[p] = Date.now() / 1000;
  if (p === 12) pause();
  draw();
}
function reset(p = 0) {
  $("log").replaceChildren();
  if (p === 4) scenario = 2;
  pause();
  base = Date.now() / 1000;
  marks = {};
  lostAt = 0;
  move(p);
}
function next() {
  if (phase === 12) return;
  if (scenario === 1 && phase === 2) return move(12);
  if (phase === 4) return move([2, 3].includes(scenario) ? 5 : 7);
  if (phase === 7 && scenario === 7 && !lostAt) return move(5);
  if (phase === 5 && scenario !== 3) return move(7);
  if (phase === 8 && scenario === 4 && !lostAt) return move(5);
  if (phase === 9 && scenario === 5 && !project) {
    pause();
    verify("0000");
    return;
  }
  move(phase + 1);
}
function verify(value = "") {
  pause();
  show("Finish donation");
  $("body").innerHTML =
    `<p>Simulation · The donor gives this PIN only after donating: ${S.bookings.at(-1)?.code || "unavailable"}</p><form id="check"><input aria-label="Donor PIN" aria-describedby="feedback" inputmode="numeric" maxlength="4" value="${value}" required><button class="main">Finish donation</button><p class="error" role="alert" id="feedback"></p></form>`;
  const field = $("check").querySelector("input");
  field.focus();
  field.oninput = () => {
    field.removeAttribute("aria-invalid");
    $("feedback").textContent = "";
  };
  $("check").onsubmit = (e) => {
    e.preventDefault();
    if (e.target.elements[0].value !== S.bookings.at(-1)?.code) {
      field.setAttribute("aria-invalid", "true");
      field.select();
      $("feedback").textContent = "That PIN does not match. Check all four digits.";
      return;
    }
    $("sheet").close();
    move(10);
  };
  if (value) $("check").requestSubmit();
}
function controls() {
  $("voiceToggle").disabled = !canSpeak && !hasClip();
  if (hasClip()) $("voiceStatus").textContent = "Read aloud";
  let action = [
    "Confirm intake",
    "Check stock",
    "Find donors",
    "Book donor",
    "Cancel primary",
    "Confirm backup",
    "Confirm reserve",
    "Donor has arrived",
    "Accept donor",
    "Finish donation",
    "Pass testing",
    "Issue unit",
    "Fulfilled",
  ][phase];
  if (scenario === 1 && phase === 2) action = "Issue unit";
  if (scenario === 7 && phase === 7 && !lostAt) action = "Report no-show";
  if (scenario === 3 && phase === 5) action = "Standby declines";
  if (![2, 3].includes(scenario) && phase === 4) action = "Confirm appointment";
  if (scenario === 4 && phase === 8 && !lostAt) action = "Reject donor";
  put(
    "controls",
    `<div class="row"><select aria-label="Scenario" onchange="scenario=+this.value;reset()">${scenarios.map((n, i) => `<option value="${i}" ${scenario === i ? "selected" : ""}>${n}</option>`).join("")}</select><button onclick="playback()">${timer ? "Pause" : phase === 12 ? "Replay" : phase ? "Play" : "Start demo"}</button><button onclick="pause();next()">Next event</button><button onclick="reset()">Reset</button><button class="${phase === 4 && [2, 3].includes(scenario) ? "warn" : "main"}" ${phase === 12 ? "disabled" : ""} onclick="pause();if(phase===9)verify(scenario===5?'0000':'');else next()">${action}</button>${phase === 8 && scenario !== 4 && !lostAt ? '<button onclick="pause();scenario=4;move(5)">Reject donor</button>' : ""}</div>`,
  );
}

const paths = [
  "M3 14v-3a9 9 0 0118 0v6a4 4 0 01-4 4h-4M3 12h4v6H3zM17 12h4v6h-4z",
  "M5 21V3h14v18M2 21h20M12 6v6m-3-3h6M10 21v-5h4v5",
  "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M13 7a4 4 0 11-8 0 4 4 0 018 0M17 4a4 4 0 010 7m1 4q4 1 4 6",
  "M3 11a9 9 0 119 10q-5 0-8-4M3 5v6h6M12 7v5l3 2",
  "M2 12h3m3-6v12m4-16v20m4-15v10m4-8v6",
  "M3 12h4l3-8 4 16 3-8h4",
  "M4 12l5 5L20 6",
  "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5",
  "M12 2l8 4v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6",
  "M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 2",
];
const icon = (i) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[i]}"/></svg>`;
paths.push(
  "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "M5 3h14v18H5zM8 8h8M8 12h8M8 16h5",
  "M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0C19 11 15 7 12 2Z",
  "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16",
  "M12 2l8 4v6q0 6-8 10-8-4-8-10V6zM12 8v8m-4-4h8",
  "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
  "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  "M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z",
);
$("navigation")
  .querySelectorAll("button")
  .forEach((b, i) => b.insertAdjacentHTML("afterbegin", icon([10, 11, 9, 2, 1, 3, 12, 5, 14][i])));
$("find").insertAdjacentHTML("afterbegin", icon(15));
function theme(light) {
  document.body.classList.toggle("light", light);
  $("theme").innerHTML = icon(light ? 17 : 16);
  $("theme").title = light ? "Use dark theme" : "Use light theme";
  $("theme").setAttribute("aria-label", $("theme").title);
}
theme(false);
$("theme").onclick = () => theme(!document.body.classList.contains("light"));
function search() {
  const q = $("query").value.trim().toLowerCase();
  const list = [
    ...(S?.cases || []).map((c) => [c.code + " · " + (c.hospital || "Intake"), "Requests", c.id]),
    ...(queuePage ? [] : S?.people || []).map((p) => [
      p.name,
      p.kind === "centre" ? "Blood centres" : "Donors",
    ]),
    ...(queuePage ? [] : S?.centres || []).map((c) => [c.name, "Blood centres"]),
  ];
  const seen = new Set();
  $("matches").innerHTML =
    list
      .filter(([t, v]) => {
        if (seen.has(t) || !(t + " " + v).toLowerCase().includes(q)) return false;
        seen.add(t);
        return true;
      })
      .slice(0, 15)
      .map(
        ([t, v, id]) =>
          `<button class="case" ${id ? 'data-case="' + Number(id) + '"' : 'data-view="' + v + '"'}>${esc(t)} <small>${v}</small></button>`,
      )
      .join("") || "<p>No matches</p>";
}
$("find").onclick = () => {
  if (project || document.querySelector("dialog[open]")) return;
  $("query").value = "";
  search();
  $("finder").showModal();
};
$("query").oninput = search;
$("matches").onclick = (e) => {
  if (e.target.closest("button")) $("finder").close();
};
document.addEventListener("keydown", (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k" &&
    !project &&
    !document.body.classList.contains("guided")
  ) {
    e.preventDefault();
    $("find").click();
  }
});
let project = false,
  busy = false,
  version = 0,
  offset = 0,
  auto = true,
  view = "",
  offline = false;
const roles = ["intake", "centre", "donor", "followup"],
  names = ["Intake", "Blood centre", "Donor", "Follow-up"],
  role = (k) => roles.findIndex((r) => k.role.startsWith(r)),
  live = (k) => ["active", "dialing", "ringing"].includes(k.status);
const time = () => Date.now() / 1000 + offset,
  stamp = (t) => (typeof t === "string" ? Date.parse(t) / 1000 : t);
const duration = (n) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .map((i) => String(i).padStart(2, "0"))
    .join(":");
const clock = (t) => (t ? `<b data-left="${stamp(t)}"></b>` : "—");
function tick() {
  $("clock").textContent = H(time()) + " IST";
  document
    .querySelectorAll("[data-left]")
    .forEach(
      (x) => (x.textContent = x.dataset.left <= time() ? "Due" : duration(x.dataset.left - time())),
    );
}
function put(id, h) {
  const x = $(id);
  if (x.prev === h) return;
  const y = x.scrollTop,
    ht = x.scrollHeight,
    expanded = [...x.querySelectorAll("details[open]")].map((d) => d.dataset.k);
  x.innerHTML = h;
  x.prev = h;
  x.querySelectorAll("details").forEach((d) => (d.open = expanded.includes(d.dataset.k)));
  x.scrollTop = id === "log" ? (auto ? 0 : y + x.scrollHeight - ht) : y;
}
function bubble(t) {
  return String(t)
    .split("\n")
    .filter(Boolean)
    .map((line) => `<p class="bubble ${/^(user|caller):/i.test(line) ? "user" : ""}">${esc(hide(line))}</p>`)
    .join("");
}
function detail(raw) {
  try {
    return esc(
      JSON.stringify(
        JSON.parse(raw),
        (key, v) => (/secret|token|key|call_ref|phone|^code$|^pin/i.test(key) ? undefined : typeof v === "string" ? hide(v) : v),
        2,
      ),
    );
  } catch {
    return "";
  }
}
function show(name) {
  view = name;
  $("heading").textContent = name;
  $("body").prev = null;
  if (!$("sheet").open) $("sheet").showModal();
  if (!["Finish donation", "Hospital portal"].includes(name)) refresh();
}
function refresh() {
  if (!$("sheet").open || ["Finish donation", "Hospital portal"].includes(view) || !S) return;
  const d = S,
    c = d.case;
  let h = "";
  if (view === "Requests")
    h =
      d.cases
        .map(
          (x) =>
            `<button class="case" data-case="${x.id}">${esc(x.code)} · ${esc(x.blood_group)} · ${cap(x.outcome || x.state)} · ${x.mode === "sim" ? "Simulation" : "Phone"}</button>`,
        )
        .join("") || "No requests yet";
  else if (view === "Demo controls")
    h = `<p>Real calls ${S.calls_on ? "enabled" : "disabled"} · ${esc(S.pace)} pace · Bolna tunnel ${S.connected ? "configured" : "off"}${S.number ? " · Families can call " + esc(S.number) : ""}</p><button onclick="location.search='?demo'" class="main">Open isolated simulation</button> <button id="configure">People and phones</button>`;
  else if (!c) h = "Start a request to see this view.";
  else {
    const { stock, centres, donors, books, jobs, calls, memory } = panels(d);
    h =
      {
        Donors: donors + books + jobs,
        "Blood centres": stock + centres + books,
        "Call history": calls,
          Memory: memory,
        "Request details":
          `<p>${esc(c.hospital || "Hospital not given yet")}${c.hospital_check ? " · " + (c.hospital_check === "found" ? "Hospital verified" : "Hospital not verified") : ""} · Required by ${T(c.needed_by)} IST</p>${!local && c.state !== "closed" ? ' <button data-act="recheck">Refresh stock</button> <button class="warn" data-act="cancel">Cancel request</button>' : ""}` +
          jobs +
          books +
          stock,
      }[view] || "";
  }
  put("body", h);
  if ($("configure") && S?.hosted) $("configure").remove();
  if ($("configure")) $("configure").onclick = $("people").onclick;
}
function demoDesk() {
  pause();
  show("Hospital portal");
  const action =
    { 7: "Donor has arrived", 8: "Accept donor", 9: "Finish donation", 10: "Pass testing", 11: "Issue unit" }[phase] ||
    (scenario === 1 && phase === 2 ? "Issue unit" : "");
  $("body").innerHTML =
    `<p>Simulation · Indiranagar Centre</p><h2>${cap(S.case.outcome || S.case.state)}</h2>${action ? `<button class="main" onclick="if(phase===9)verify(scenario===5?'0000':'');else{next();demoDesk()}">${action}</button>` : "<p>No staff action pending.</p>"}`;
}
// Independent offline cases share a script, with their own times and progress.
const examples = [
  ["City Hospital, Bengaluru", "O+", 4, 2, 2855, "Meera", "Kabir", "Sana"],
  ["Lakeview Medical Centre", "AB−", 5, 2, 1140, "Anika", "Ishan", "Ria"],
  ["Orchid Hospital", "B+", 3, 0, 5115, "Nisha", "Amir", "Dipa"],
  ["Northside Hospital", "A+", 2, 1, 6890, "Asha", "Vikram", "Ritu"],
  ["Green Park Medical Centre", "O−", 7, 5, 9140, "Tara", "Arjun", "Leela"],
  ["Riverside Hospital", "AB+", 1, 0, 12325, "Priya", "Samir", "Jaya"],
  ["Hillcrest Hospital", "B−", 10, 6, 15200, "Simran", "Devraj", "Uma"],
  ["West End Medical Centre", "A−", 12, 6, 19000, "Maya", "Ravi", "Zoya"],
].map(([hospital, group, phase, scenario, window, primary, backup, reserve], i) => ({
  id: i + 1,
  hospital,
  group,
  window,
  primary,
  backup,
  reserve,
  phase,
  scenario,
  base,
  marks: Object.fromEntries(Array.from({ length: phase + 1 }, (_, j) => [j, base - (phase - j) * 15])),
  lostAt: phase === 5 ? base : 0,
}));
let example = examples[0];
function saveExample() {
  Object.assign(example, { phase, scenario, base, marks, lostAt });
}
function loadExample(id) {
  saveExample();
  example = examples.find((x) => x.id === id) || examples[0];
  ({ phase, scenario, base, marks, lostAt } = example);
}
function demoData() {
  saveExample();
  recoveryCases.clear();
  for (const x of examples) if (x.lostAt && x.phase < 7) recoveryCases.add(x.id);
  const selected = simulation(example);
  selected.cases = examples.map((x) => (x === example ? selected.case : demoCase(x)));
  return selected;
}
const recoveryCases = new Set();
const queuePages = ["Overview", "Active requests", "Request history"];
let pendingDesk = null;
let queuePage = "Overview",
  previousList = "Overview";
const openCase = (c) => c.state !== "closed";
const bookedCase = (c) => c.state === "booked";
const needsAttention = (c) => openCase(c) && !!(c.attention || c.blocked);
function stateLabel(c) {
  if (!openCase(c)) return cap(c.outcome || "Closed");
  if (c.blocked || c.attention) return "Needs attention";
  if (recoveryCases.has(c.id)) return "Replacement pending";

  return (
    {
      new: "Patient intake",
      checking_stock: "Checking stock",
      calling_centres: "Calling centres",
      finding_donors: "Matching donors",
      booked: "Donor booked",
      arrived: "At centre",
      testing: "Testing",
      unit_ready: "Ready to issue",
    }[c.state] || cap(c.state)
  );
}
function queue() {
  const cases = S.cases,
    active = cases.filter(openCase);
  const metrics = [
    ["Active requests", active.length, 11, "Open cases"],
    ["Needs attention", active.filter(needsAttention).length, 9, "Flagged requests"],
    ["Donor booked", active.filter(bookedCase).length, 2, "Active requests"],
    ["Fulfilled", cases.filter((c) => c.outcome === "fulfilled").length, 6, "Issuance confirmed"],
  ];
  put(
    "totals",
    metrics
      .map(
        ([label, n, i, hint]) =>
          `<div><h3>${icon(i)}${label}</h3><div><strong>${n}</strong><small>${hint}</small></div></div>`,
      )
      .join(""),
  );
  const q = $("filterText").value.toLowerCase().trim();
  const filtered = cases.filter(
    (c) =>
      (queuePage === "Overview" || openCase(c) === (queuePage === "Active requests")) &&
      [c.code, c.blood_group, c.hospital, c.component, stateLabel(c)]
        .join(" ")
        .toLowerCase()
        .includes(q) &&
      ($("scope").value === "all" ||
        ($("scope").value === "attention"
          ? needsAttention(c)
          : $("scope").value === "booked"
            ? bookedCase(c)
            : c.outcome === "fulfilled")),
  );
  filtered.sort(
    (a, b) =>
      Number(openCase(b)) - Number(openCase(a)) ||
      (openCase(a) && $("ordering").value === "deadline"
        ? (stamp(a.needed_by) || Infinity) - (stamp(b.needed_by) || Infinity)
        : b.id - a.id),
  );
  $("count").textContent = filtered.length;
  const focus = document.activeElement.closest("#requestRows [data-case]")?.dataset.case;
  const rows = filtered
    .map((c) => {
      const urgent = c.needed_by && stamp(c.needed_by) <= time(),
        closed = !openCase(c),
        attention = recoveryCases.has(c.id) || c.blocked || c.attention;
      const tone = attention
        ? "bad"
        : bookedCase(c) || c.outcome === "fulfilled"
          ? "ok"
          : closed
            ? ""
            : "info";
      return `<button class="requestRow ${attention ? "attention" : ""}" data-case="${Number(c.id)}">
 <span class="requestCode">${esc(c.code)}<small>${c.mode === "sim" ? "Simulation" : "Phone"}</small></span>
 <span class="groupMark">${esc(c.blood_group || "—")}</span>
 <span class="hospitalName">${esc(c.hospital || "Intake in progress")}<small>${esc(c.component || "Platelets")}</small></span>
 <span class="units">${c.units ? esc(c.units) : "—"}</span>
 <span class="remaining ${urgent ? "soon" : ""}">${closed ? "—" : c.needed_by ? icon(9) + clock(c.needed_by) : "Pending"}</span>
 <span class="stateLabel"><span class="tag ${tone}">${stateLabel(c)}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
    })
    .join("");
  put(
    "requestRows",
    rows ||
      `<div class="noResults"><h2>${cases.length ? "No matching requests" : "No requests yet"}</h2><p>${cases.length ? "Try another filter or search term." : "Create a request or open the isolated demo."}</p>${cases.length ? '<button id="clearFilters">Clear filters</button>' : "<button onclick=\"location.search='?demo'\">Explore demo</button>"}</div>`,
  );
  if (focus && document.activeElement === document.body)
    $("requestRows")
      .querySelector('[data-case="' + focus + '"]')
      ?.focus({ preventScroll: true });
  tick();
}
function filtersOff() {
  $("filterText").value = "";
  $("scope").value = "all";
}
$("filterText").oninput =
  $("scope").onchange =
  $("ordering").onchange =
    () => {
      if (S) queue();
    };
$("requestRows").onclick = (e) => {
  if (e.target.id === "clearFilters") {
    filtersOff();
    queue();
  }
};
function navigate(page) {
  const hash =
    typeof page === "number"
      ? "request/" + page
      : ["overview", "active", "history"][queuePages.indexOf(page)];
  if (location.hash === "#" + hash) route();
  else location.hash = hash;
}
function route() {
  const id = Number(location.hash.match(/^#request\/(\d+)$/)?.[1]) || null;
  if (local) {
    pause();
    if (id && !examples.some((x) => x.id === id)) {
      location.replace("#overview");
      return;
    }
    loadExample(id);
    if (!id || id !== pendingDesk) pendingDesk = null;
  }
  if (!$("guided").hidden) guided(false);
  if (project) present(false);
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  const page =
    location.hash === "#active"
      ? queuePages[1]
      : location.hash === "#history"
        ? queuePages[2]
        : queuePages[0];
  if (!id && previousList !== page) filtersOff();
  if (!id) previousList = page;
  $("scope").hidden = page === "Request history";
  $("scope").querySelector('[value="fulfilled"]').disabled = page === "Active requests";
  $("ordering").hidden = page === "Request history";
  $("staff").disabled = true;
  queuePage = id ? null : page;
  cur = id;
  document.body.classList.toggle("listing", !id);
  $("queue").hidden = !!id;
  $("board").hidden = true;
  $("empty").hidden = !id;
  if (id) put("empty", "Loading request…");
  $("pageTitle").textContent = id ? "Request details" : page;
  $("backList").textContent = "← " + previousList;
  $("backList").hidden = !id;
  $("switchView").hidden = !local || !id;
  $("navigation")
    .querySelectorAll("button")
    .forEach((b) => {
      const selected = b.dataset.view === (id ? "Request details" : page);
      b.classList.toggle("selected", selected);
      if (selected) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  menu(false);
  window.scrollTo(0, 0);
  draw();
}
$("backList").onclick = () => navigate(previousList);
$("openDemo").onclick = () => navigate(1);
window.addEventListener("hashchange", route);

function render() {
  const d = S,
    c = d.case;
  $("mode").textContent = local
    ? "Simulation"
    : c
      ? c.mode === "sim"
        ? "Simulation"
        : "Phone mode"
      : d.calls_on
        ? "Calls enabled"
        : "Calls disabled";
  $("net").textContent = local ? "Offline demo" : "System online";
  $("net").className = "online";
  if (queuePage) {
    $("staff").onclick = local
      ? () => {
          show("Hospital portal");
          const waiting = d.cases.filter(
            (c) => [4, 7, 8, 9, 10, 11].includes(examples[c.id - 1].phase) || c.state === "unit_ready",
          );
          $("body").innerHTML =
            "<p>Simulation · Select a request to open its staff actions.</p>" +
            (waiting
              .map(
                (c) =>
                  '<button class="case" data-desk="' +
                  c.id +
                  '">' +
                  esc(c.code) +
                  " · " +
                  esc(c.hospital) +
                  "</button>",
              )
              .join("") || "<p>No staff actions pending.</p>");
        }
      : () =>
          window.open(
            "/centre/" + d.centre_key + (d.cases.every((c) => c.mode === "sim") ? "#sim" : ""),
            "_blank",
            "noopener",
          );
    $("mode").textContent = local ? "Simulation" : d.calls_on ? "Calls enabled" : "Calls disabled";
    $("empty").hidden = true;
    $("board").hidden = true;
    queue();
    refresh();
    return;
  }
  $("pageTitle").textContent = c ? c.code : "Request details";
  $("empty").hidden = !!c;
  $("board").hidden = !c;
  if (local) {
    controls();
    story(d);
    $("staff").onclick = () => {
      if (phase === 9) verify();
      else demoDesk();
    };
  } else
    $("staff").onclick = () =>
      window.open(
        "/centre/" + S.centre_key + (S.case?.mode === "sim" ? "#sim" : ""),
        "_blank",
        "noopener",
      );
  refresh();
  if (!c) {
    put(
      "empty",
      '<h1>Ready for a request</h1><p>Start a simulated intake or explore a booked donor and backup.</p><button class="main ops" onclick="location.search=\'?demo\'">Explore the demo</button>',
    );
    return;
  }
  const active = d.calls.filter(live),
    call = active[0] || d.calls[0],
    closed = c.state === "closed",
    done = c.outcome === "fulfilled";
  const total = (s) => d.centres.filter((x) => x.hold_state === s).reduce((n, x) => n + x.held, 0),
    held = total("held"),
    issued = total("issued") + d.bookings.filter((x) => x.state === "issued").length;
  const lost = d.bookings
    .filter((b) => TONE.bad.includes(b.state))
    .sort((a, b) => b.updated - a.updated)[0];
  const valid = d.bookings.filter((b) => TONE.ok.includes(b.state)),
    replacement = lost && valid.find((b) => b.created >= lost.updated);
  const primary = valid.find((b) => b.state !== "issued") || (closed ? valid[0] : null),
    backup = d.donors.find((x) => x.state === "standby");
  const recovering = lost && !replacement && !closed && !held,
    skip = !d.bookings.length && (held || issued);
  put(
    "ai",
    `<span class="${active.length ? "purple" : ""}">${c.mode === "sim" ? "Simulated calls" : "Calls"} · ${active.length ? active.length + " active" : "Idle"}</span>`,
  );
  put(
    "summary",
    `<div class="blood">${esc(c.blood_group || "—")}</div><div class="hospital"><button class="link ops" data-view="Request details">${esc(c.code)} ↗</button><h1>${esc(c.hospital || "Patient intake")}</h1><small>${esc(c.component || "Platelets")} · ${esc(NAMES[c.component] || "Platelet request")}</small></div>${[
      ["Requested", c.units || "—"],
      ["Reserved", held],
      ["Issued", issued],
      ["Replies", d.centres.length],
      ["Calls", d.calls.filter((k) => !["queued", "cancelled"].includes(k.status)).length],
    ]
      .map(([s, n]) => `<div class="stat"><small>${s}</small><strong>${n}</strong></div>`)
      .join(
        "",
      )}<div class="deadline"><small>${icon(9)} ${closed ? "Request closed" : "Time remaining"}</small><strong>${closed ? cap(c.outcome) : clock(c.needed_by)}</strong></div>`,
  );
  let at = done
    ? 9
    : skip
      ? 8
      : ({
          new: 0,
          checking_stock: 1,
          calling_centres: 2,
          finding_donors: 3,
          booked: 4,
          arrived: 6,
          testing: 7,
          unit_ready: 8,
        }[c.state] ?? (primary ? 4 : 0));
  if (primary?.state === "confirmed" && c.state === "booked") at = 5;
  if (recovering) at = 3;
  put(
    "steps",
    [
      "Patient intake",
      "Stock search",
      "Blood centres",
      "Donor matching",
      "Appointment",
      "Arrival",
      "Screening",
      "Testing",
      "Issued",
    ]
      .map((s, i) => {
        const status =
          skip && i >= 3 && i < 8
            ? "skip"
            : closed && !done
              ? i === at
                ? "failed"
                : ""
              : i < at
                ? "done"
                : i === at
                  ? c.blocked
                    ? "failed"
                    : recovering
                      ? "recover"
                      : "current"
                  : "";
        return `<div class="${status}"><i>${status === "done" ? icon(6) : status === "skip" ? "–" : status === "failed" ? "!" : i + 1}</i>${status === "recover" ? "Recovery" : s}</div>`;
      })
      .join(""),
  );
  let notice = "";
  if (lost && !closed) {
    const secs = replacement ? Math.round(replacement.created - lost.updated) : null;
    const outreach = active.find((k) => k.role === "donor");
    const progress = outreach
      ? " · " +
        cap(outreach.status) +
        " donor call" +
        (project ? "" : " · " + esc(person(outreach.person_name)))
      : backup
        ? " · Standby recorded"
        : "";
    const label = replacement
      ? (project ? "Replacement booked" : esc(person(replacement.donor)) + " booked as replacement") +
        (Number.isFinite(secs) && secs >= 0 ? " in " + secs + "s" : "")
      : `${project ? "Booking" : esc(person(lost.donor))} · ${cap(lost.state)}${recovering ? progress : ""}`;
    notice = `<div class="${replacement ? "ok" : "bad"} banner">${icon(replacement ? 6 : 5)} ${label}</div>`;
  }
  if (done) notice = '<div class="ok banner">Centre confirmed issuance · Request fulfilled</div>';
  if (c.attention)
    notice += `<div class="wait banner">${project ? "Coordinator needed" : esc(c.attention)} <button data-act="resume" class="ops">Handle & resume</button></div>`;
  put("alert", notice);
  names.forEach((n, i) => {
    const calls = d.calls.filter((k) => role(k) === i && !["queued", "cancelled"].includes(k.status)),
      k = calls.find(live) || calls[0],
      on = k && live(k),
      job = d.jobs.find(
        (j) =>
          j.state === "pending" &&
          ((i === 3 && j.kind === "followup") || (i === 1 && j.kind === "status")),
      );
    const status = on ? cap(k.status) : job ? "Scheduled" : k ? cap(k.status) : "Idle",
      out = k
        ? project
          ? cap(k.status)
          : k.outcome || k.summary ? esc(k.outcome || k.summary) : objective(k)
        : "Waiting for task";
    put(
      "agent" + i,
      `<article class="card ${on ? "speaking" : ""}"><div class="row agentLabel">${icon(i)} <h3>${n} agent</h3><small>0${i + 1}</small></div><div class="agentBody"><div class="row between"><strong>${calls.length} <small>call${calls.length === 1 ? "" : "s"}</small></strong><span class="tag ${on ? "pulse info" : job ? "wait" : k?.status === "completed" ? "ok" : ""}">${status}</span></div><div class="truncate" title="${out}">${on ? (project ? "Coordinating by voice" : objective(k)) : job ? "Next check " + clock(job.due) : out}</div></div></article>`,
    );
  });
  renderCall(call, d);
  function donorCard(b, second) {
    const x = d.people.find((p) => p.id === b?.donor_id);
    const name = project ? (second ? "Backup donor" : "Booked donor") : esc(person(b?.name || b?.donor));
    const details = second
      ? project
        ? ""
        : esc(b?.note || "")
      : [b?.start ? "Appointment · " + T(b.start) : "", esc(b?.centre)].filter(Boolean).join(" · ");
    const empty = closed
      ? "Request closed"
      : skip
        ? "Covered by centre stock"
        : second
          ? "No standby recorded"
          : recovering
            ? "Replacement pending"
            : "No booking yet";
    return `<div class="person ${second ? "second" : ""}"><div class="row between"><b>${icon(second ? 8 : 2)} ${second ? "Standby" : "Primary"} donor</b>${b ? tag(b.state) : ""}</div>${b ? `<h2>${name} <small>${esc(x?.blood_group || c.blood_group)} ${!project && x?.km != null ? " · " + esc(x.km) + " km" : ""}</small></h2>${details ? "<div>" + details + "</div>" : ""}` : `<p>${empty}</p>`}</div>`;
  }
  put("team", donorCard(primary, false) + donorCard(backup, true));
  const reserves = d.donors.filter((x) => x.state === "queued");
  put(
    "reserve",
    `<button class="link ops" data-view="Donors">${reserves.length} queued · View donor list ↗</button>`,
  );
  timeline(d);
  tick();
}
function renderCall(k, d) {
  if (!k) return put("voice", "<p>Waiting for the first call.</p>");
  const on = live(k),
    tools = d.events.filter((e) => e.call_id === k.id && e.actor === "agent");
  const bars = Array.from(
    { length: 72 },
    (_, i) =>
      `<i style="height:${10 + Math.abs(Math.sin(i * 0.43) * Math.cos(i * 0.113)) * 88}%;animation-delay:-${i * 0.083}s"></i>`,
  ).join("");
  const who = project ? "" : esc(person(k.person_name)) + " · ";
  let h = `<div class="signal ${on ? "on" : ""}"><div class="row between"><b>${names[role(k)]} agent</b><span>${k.line === "sim" ? "Simulated" : "Phone"} · ${cap(k.status)}</span></div><div class="wave" aria-label="Decorative activity indicator">${bars}</div><div class="row between"><strong>${who}${k.direction === "in" ? "Called us" : cap(k.role.replace("followup_", ""))}</strong>${k.created ? (k.ended ? "Ended " + H(k.ended) : "Created " + H(k.created)) : ""}</div></div><small>Objective</small><h3>${project ? ["Confirm request", "Check availability", "Coordinate donation", "Confirm next steps"][role(k)] : objective(k)}</h3>`;
  if (tools.length)
    h += `<p class="purple">${icon(5)} ${tools.length} tool events · ${project ? "Processing" : esc(hide(tools[0].text.replace(" (demo)", "")))}</p>`;
  if (!project && on) {
    const prior = d.calls.find((item) => item.id < k.id && item.outcome && item.ended);
    if (prior) h += `<p class="result">${icon(5)} Last outcome · ${esc(prior.outcome)}</p>`;
  }
  if (!project && k.outcome) h += '<p class="result">' + esc(k.outcome) + "</p>";
  if (!project && k.transcript)
    h += `<details data-k="trans${k.id}"><summary>Conversation transcript</summary>${bubble(k.transcript)}</details>`;
  else
    h +=
      "<p>" +
      (project
        ? "Private conversation hidden"
        : on
          ? "Transcript will appear when available."
          : "No transcript available.") +
      "</p>";
  put("voice", h);
}
function timeline(d) {
  const list = $("log"),
    old = list.scrollHeight,
    pos = list.scrollTop;
  let changed = false;
  const rows = d.events.map((e) => {
    const k = d.calls.find((x) => x.id === e.call_id),
      who = k ? names[role(k)] + " agent" : esc(e.actor),
      t = e.text;
    let el = $("event" + e.id);
    if (el && el.source === e.text) return el;
    changed = true;
    el = document.createElement("div");
    el.id = "event" + e.id;
    const bad = /cancel|declin|reject|no stock|could not| is out|failed/i.test(t),
      good = !(k && live(k)) && /confirmed|booked|accepted|issued|verified|passed|agreed/i.test(t);
    el.source = e.text;
    el.className = "event";
    el.innerHTML = `<i class="ic ${bad ? "bad" : good ? "ok" : "info"}">${icon(bad ? 5 : good ? 6 : k ? role(k) : 9)}</i><div><small>${who} · ${H(e.ts)}</small><div>${project && !local ? (bad ? "Coordination setback" : good ? "Progress recorded" : k ? "Call activity" : "Request updated") : esc(hide(t.replace(/ \(demo\)/g, "")))}</div>${!project && e.data && !/"check_eligibility"/.test(e.data) ? `<details><summary>Details</summary><pre>${detail(e.data)}</pre></details>` : ""}</div>`;
    return el;
  });
  if (changed || list.childElementCount !== rows.length) {
    list.replaceChildren(...rows);
    list.scrollTop = auto ? 0 : pos + list.scrollHeight - old;
  }
}
async function draw() {
  const v = ++version;
  try {
    const data = local ? demoData() : await api("/api/state" + (cur ? "?case=" + cur : ""));
    if (v !== version) return;
    if (cur && !data.case) {
      location.replace("#overview");
      return;
    }
    if (!local) {
      // The list endpoint only includes booking records for the selected case.
      recoveryCases.clear();
      if (data.case) {
        const lastLoss = data.bookings
          .filter((b) => TONE.bad.includes(b.state))
          .sort((a, b) => b.updated - a.updated)[0];
        if (
          lastLoss &&
          !data.bookings.some((b) => b.created >= lastLoss.updated && TONE.ok.includes(b.state))
        )
          recoveryCases.add(data.case.id);
      }
      for (const row of data.cases) {
        if (!["finding_donors", "calling_centres", "checking_stock"].includes(row.state))
          recoveryCases.delete(row.id);
      }
    }
    if (S?.case?.id !== data.case?.id) $("log").replaceChildren();
    S = data;
    if (data.hosted) {
      $("testStatus").hidden = false;
      $("testStatus").textContent = data.calls_on
        ? "Private test · " + data.remaining + " paid call attempts left this server run · Use fictional data only. Cases reset on restart."
        : "Live calls locked · Set BOLNA_API_KEY and TEST_PHONE in Render. Simulation is available.";
    }
    offset = data.now - Date.now() / 1000;
    offline = false;
    $("staff").disabled = false;
    render();
    if (local && cur && pendingDesk === cur) {
      pendingDesk = null;
      $("staff").click();
    }
  } catch (e) {
    if (v !== version) return;
    console.warn(e);
    offline = true;
    $("net").className = "bad";
    $("net").textContent = "Disconnected · Retrying…";
  }
}
function present(on) {
  project = on;
  $("present").setAttribute("aria-pressed", String(on));
  document.body.classList.toggle("project", on);
  $("log").replaceChildren();
  $("sheet").close();
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
  $("present").innerHTML = on ? (local ? "Exit · → Next event" : "Exit presentation") : icon(7);
  if (S) render();
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && project) present(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && project) present(false);
  if (local && !queuePage && project && e.key === "ArrowRight" && !e.repeat) {
    pause();
    next();
  }
});
$("present").onclick = () => present(!project);
$("follow").onclick = () => {
  auto = !auto;
  $("follow").textContent = "Auto-scroll " + (auto ? "on" : "off");
  if (auto) $("log").scrollTop = 0;
};
function menu(expanded) {
  $("menu").setAttribute("aria-expanded", String(expanded));
  $("navigation").classList.toggle("expanded", expanded);
}
$("menu").onclick = () => menu(!$("navigation").classList.contains("expanded"));
$("navigation").onclick = () => menu(false);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") menu(false);
});
$("demo").onclick = () => show("Demo controls");
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button")?.dataset;
  if (!b || busy || (project && !b.case)) return;
  if (b.desk) {
    pendingDesk = Number(b.desk);
    navigate(pendingDesk);
    return;
  }
  if (queuePages.includes(b.view)) return navigate(b.view);
  if (b.view) return show(b.view);

  if (b.case) {
    return navigate(+b.case);
  }
  if (b.pin) {
    const id = Number(b.pin);
    shownPins.has(id) ? shownPins.delete(id) : shownPins.add(id);
    return refresh();
  }
  if (b.act || b.job) {
    if (local || offline) return;
    if (b.act === "cancel" && !confirm("Cancel this request?")) return;
    busy = true;
    try {
      await api(b.job ? "/api/jobs/" + b.job + "/run" : "/api/cases/" + S.case.id + "/" + b.act, {});
      await draw();
    } catch (x) {
      alert(x.message);
    } finally {
      busy = false;
    }
  }
});
$("agents").innerHTML = names.map((_, i) => `<div id="agent${i}"></div>`).join("");
$("voiceTitle").innerHTML = icon(4) + " Voice activity";
$("teamTitle").innerHTML = icon(2) + " Donor coverage";
$("logTitle").innerHTML = icon(5) + " Activity timeline";
if (local) {
  document.body.classList.add("local");
  $("demo").after($("controls"));
  $("demo").textContent = "Demo controls";
  $("demo").setAttribute("aria-controls", "controls");
  $("demo").setAttribute("aria-expanded", "true");
  $("demo").onclick = () => {
    $("demo").setAttribute("aria-expanded", String(!$("controls").classList.toggle("compact")));
  };
  $("controls").classList.add("ops");
  $("controls").hidden = false;
  $("new").textContent = "Restart demo";
  $("new").onclick = () => reset(4);
}
if (local) {
  $("switchView").hidden = false;
  $("switchView").onclick = () => guided($("guided").hidden);
  document
    .querySelector(".logo")
    .insertAdjacentHTML("afterend", '<span class="simLabel">Simulation</span>');
  guided(false);
}
$("present").innerHTML = icon(7);
const intro = publicDemo && (!location.hash || location.hash === "#request/1");
if (intro) history.replaceState(null, '', '#request/1');
route();
if (intro) {
  scenario = 3;
  guided(true);
  reset();
}
setInterval(tick, 1000);
(async function poll() {
  await draw();
  setTimeout(poll, 1000);
})();
