(() => {
  "use strict";

  const STORAGE_KEY = "bp-diary-v1";
  const SEED_VERSION_KEY = "bp-diary-seed-version";
  const SEED_VERSION = "3";
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

  const $ = (sel) => document.querySelector(sel);
  const pad = (n) => String(n).padStart(2, "0");

  const state = {
    readings: [],
    editingId: null,
    period: "0",
  };

  /* ---------- storage ---------- */

  function rawTimeOf(raw) {
    const rawTime = typeof raw.time === "string" ? raw.time : "";
    if (/^\d{2}:\d{2}$/.test(rawTime)) return rawTime;
    const dtMatch = typeof raw.dateTime === "string" ? raw.dateTime.match(/T(\d{2}:\d{2})/) : null;
    if (dtMatch) return dtMatch[1];
    const legacyPeriod = raw.period === "morning" || raw.period === "evening" ? raw.period : "";
    return legacyPeriod === "morning" ? "06:00" : legacyPeriod === "evening" ? "18:00" : "12:00";
  }

  function toReading(raw) {
    if (!raw || typeof raw !== "object") return null;
    const date = String(raw.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

    // старый формат (сентябрь 2026): systolic/diastolic, period, dateTime
    const legacyPeriod = raw.period === "morning" || raw.period === "evening" ? raw.period : "";
    const time = rawTimeOf(raw);

    const sys = Math.round(Number(raw.sys ?? raw.systolic));
    const dia = Math.round(Number(raw.dia ?? raw.diastolic));
    if (!Number.isFinite(sys) || !Number.isFinite(dia)) return null;
    const pulse = Math.round(Number(raw.pulse));
    const rawSession = raw.session === "evening" || raw.session === "morning" ? raw.session : legacyPeriod;
    return {
      id: String(raw.id || newId()),
      date,
      time,
      sys,
      dia,
      pulse: Number.isFinite(pulse) && pulse > 0 ? pulse : null,
      session: rawSession || sessionForTime(time),
      position: ["sitting", "standing", "lying"].includes(raw.position) ? raw.position : "sitting",
      note: typeof raw.note === "string" ? raw.note.slice(0, 120) : "",
    };
  }

  // Старые записи хранились парами «левая/правая рука» на одно время:
  // при первом запуске после обновления сворачиваем пару в среднее арифметическое.
  function averageArmPairs(rawList) {
    const pairs = new Map();
    const out = [];

    for (const raw of rawList) {
      if (!raw || typeof raw !== "object") continue;
      if (!raw.arm) {
        out.push(raw);
        continue;
      }
      const key = `${raw.date}|${rawTimeOf(raw)}`;
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push(raw);
    }

    for (const group of pairs.values()) {
      const arms = group.map((r) => r.arm);
      const hasBoth = arms.includes("left") && arms.includes("right");
      if (group.length < 2 || !hasBoth) {
        out.push(...group);
        continue;
      }
      const avg = (getter) => {
        const vals = group.map(getter).filter((v) => Number.isFinite(v));
        return vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : null;
      };
      const merged = { ...group[0] };
      delete merged.arm;
      const sys = avg((r) => Number(r.sys ?? r.systolic));
      const dia = avg((r) => Number(r.dia ?? r.diastolic));
      const pulse = avg((r) => (r.pulse == null ? NaN : Number(r.pulse)));
      if (Number.isFinite(sys)) merged.sys = sys;
      if (Number.isFinite(dia)) merged.dia = dia;
      merged.pulse = pulse;
      out.push(merged);
    }

    return out;
  }

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(data)) return [];
      return averageArmPairs(data).map(toReading).filter(Boolean);
    } catch {
      return [];
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.readings));
    } catch {
      alert("Браузер не дал сохранить данные. Открой приложение не в режиме инкогнито.");
    }
  }

  /* ---------- helpers ---------- */

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function todayStr(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function nowTime(d = new Date()) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function sessionForTime(time) {
    return Number(time.slice(0, 2)) < 15 ? "morning" : "evening";
  }

  function dt(r) {
    return new Date(`${r.date}T${r.time}`);
  }

  function fmtDayHead(iso) {
    const d = new Date(`${iso}T12:00`);
    const year = d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`;
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}, ${WEEKDAYS[d.getDay()]}`;
  }

  function fmtWhen(r) {
    const d = dt(r);
    const today = todayStr();
    const day = r.date === today ? "сегодня" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return `${day}, ${r.time}`;
  }

  function fmtShort(iso) {
    const [, m, d] = iso.split("-");
    return `${d}.${m}`;
  }

  function plural(n, forms) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b === 1) return forms[0];
    if (b >= 2 && b <= 4) return forms[1];
    return forms[2];
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function category(sys, dia) {
    if (sys >= 180 || dia >= 120) return { key: "crisis", label: "очень высокое" };
    if (sys >= 140 || dia >= 90) return { key: "high2", label: "высокое, 2 ст." };
    if (sys >= 130 || dia >= 80) return { key: "high1", label: "высокое, 1 ст." };
    if (sys >= 120) return { key: "elevated", label: "повышенное" };
    return { key: "normal", label: "норма" };
  }

  function sortedReadings() {
    return [...state.readings].sort((a, b) => dt(b) - dt(a));
  }

  function readingsInPeriod() {
    const days = Number(state.period);
    const all = sortedReadings();
    if (!days) return all;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (days - 1));
    return all.filter((r) => dt(r) >= from);
  }

  function average(list, key) {
    const vals = list.map((r) => r[key]).filter((v) => Number.isFinite(v));
    if (!vals.length) return null;
    return Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
  }

  /* ---------- rendering ---------- */

  function renderHero() {
    const latest = sortedReadings()[0];
    const sysEl = $("#lastSys");
    const diaEl = $("#lastDia");
    const statusEl = $("#lastStatus");
    const pulseEl = $("#lastPulse");
    const whenEl = $("#lastWhen");

    if (!latest) {
      sysEl.textContent = "–";
      diaEl.textContent = "–";
      statusEl.textContent = "пока нет записей";
      statusEl.className = "status status-none";
      pulseEl.textContent = "";
      whenEl.textContent = "";
      return;
    }

    const cat = category(latest.sys, latest.dia);
    sysEl.textContent = latest.sys;
    diaEl.textContent = latest.dia;
    statusEl.textContent = cat.label;
    statusEl.className = `status status-${cat.key}`;
    pulseEl.textContent = latest.pulse ? `пульс ${latest.pulse}` : "";
    whenEl.textContent = fmtWhen(latest);
  }

  function renderCrisis() {
    const latest = sortedReadings()[0];
    const crisis = latest && category(latest.sys, latest.dia).key === "crisis";
    $("#crisis").hidden = !crisis;
  }

  function renderStats() {
    const list = readingsInPeriod();
    $("#avgSys").textContent = average(list, "sys") ?? "–";
    $("#avgDia").textContent = average(list, "dia") ?? "–";
    $("#avgPulse").textContent = average(list, "pulse") ?? "–";
    $("#statCount").textContent = list.length;
  }

  function renderChart() {
    const svg = $("#chart");
    const empty = $("#chartEmpty");
    const list = readingsInPeriod().sort((a, b) => dt(a) - dt(b));
    svg.innerHTML = "";
    empty.hidden = list.length > 0;
    empty.textContent = state.readings.length
      ? "За выбранный период записей нет. Выбери «Всё время»."
      : "Добавь первое измерение — здесь появится график.";
    if (!list.length) return;

    const W = 640, H = 220, L = 34, R = 12, T = 14, B = 26;
    const low = Math.min(...list.map((r) => r.dia));
    const high = Math.max(...list.map((r) => r.sys));
    const yMin = Math.min(60, Math.floor((low - 10) / 10) * 10);
    const yMax = Math.max(140, Math.ceil((high + 10) / 10) * 10);

    const x = (i) => list.length === 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (list.length - 1);
    const y = (v) => T + ((yMax - v) * (H - T - B)) / (yMax - yMin);

    let parts = [];

    const tickStep = 20;
    for (let v = Math.ceil(yMin / tickStep) * tickStep; v <= yMax; v += tickStep) {
      const gy = y(v);
      parts.push(`<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" stroke="#e7e1d6" stroke-width="1"/>`);
      parts.push(`<text x="${L - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="#6c7066">${v}</text>`);
    }

    const step = Math.max(1, Math.ceil(list.length / 6));
    list.forEach((r, i) => {
      if (i % step !== 0 && i !== list.length - 1) return;
      parts.push(`<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#6c7066">${fmtShort(r.date)}</text>`);
    });

    const pts = (key, color) => {
      const coords = list.map((r, i) => `${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(" ");
      parts.push(`<polyline points="${coords}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      list.forEach((r, i) => {
        parts.push(`<circle cx="${x(i).toFixed(1)}" cy="${y(r[key]).toFixed(1)}" r="3" fill="${color}"/>`);
      });
    };

    pts("sys", "#2f5d46");
    pts("dia", "#b6532f");

    svg.innerHTML = parts.join("");
  }

  function entryMeta(r) {
    const bits = [r.session === "morning" ? "утро" : "вечер"];
    if (r.position === "standing") bits.push("стоя");
    if (r.position === "lying") bits.push("лёжа");
    return bits.join(" · ");
  }

  function renderHistory() {
    const box = $("#history");
    const empty = $("#emptyHistory");
    const list = sortedReadings();
    box.innerHTML = "";
    empty.hidden = list.length > 0;

    const byDay = new Map();
    for (const r of list) {
      if (!byDay.has(r.date)) byDay.set(r.date, []);
      byDay.get(r.date).push(r);
    }

    for (const [date, items] of byDay) {
      const avgS = average(items, "sys");
      const avgD = average(items, "dia");
      const day = document.createElement("div");
      day.className = "day";
      day.innerHTML = `
        <div class="day-head">
          <strong>${fmtDayHead(date)}</strong>
          <span>среднее ${avgS}/${avgD}</span>
        </div>
        ${items.map((r) => `
          <div class="entry-row" data-id="${r.id}">
            <span class="entry-time">${r.time}</span>
            <span class="entry-bp"><b>${r.sys}/${r.dia}</b><span class="entry-pulse">${r.pulse ? `пульс ${r.pulse}` : ""}</span></span>
            <span class="entry-meta">${entryMeta(r)}</span>
            <span class="entry-actions">
              <button class="icon-btn" data-action="edit" title="Изменить" aria-label="Изменить">
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 14.5V16h1.5l8.6-8.6-1.5-1.5L4 14.5ZM15.6 6.4a.9.9 0 0 0 0-1.3l-1-1a.9.9 0 0 0-1.3 0l-.9.9 2.3 2.3.9-.9Z" fill="currentColor"/></svg>
              </button>
              <button class="icon-btn" data-action="delete" title="Удалить" aria-label="Удалить">
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6h8l-.7 9.2a1 1 0 0 1-1 .8H7.7a1 1 0 0 1-1-.8L6 6Zm2-2h4M5 6h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
              </button>
            </span>
            ${r.note ? `<span class="entry-note">${escapeHtml(r.note)}</span>` : ""}
          </div>
        `).join("")}
      `;
      box.append(day);
    }
  }

  function renderAll() {
    renderHero();
    renderCrisis();
    renderStats();
    renderChart();
    renderHistory();
  }

  /* ---------- form ---------- */

  const form = $("#entryForm");

  function setDefaults() {
    form.date.value = todayStr();
    form.time.value = nowTime();
    syncSession();
  }

  function syncSession() {
    const value = sessionForTime(form.time.value || nowTime());
    form.querySelector(`input[name="session"][value="${value}"]`).checked = true;
  }

  function setFormError(msg) {
    const el = $("#formError");
    el.textContent = msg;
    el.hidden = !msg;
  }

  function startEdit(id) {
    const r = state.readings.find((x) => x.id === id);
    if (!r) return;
    state.editingId = id;
    form.sys.value = r.sys;
    form.dia.value = r.dia;
    form.pulse.value = r.pulse ?? "";
    form.date.value = r.date;
    form.time.value = r.time;
    form.querySelector(`input[name="session"][value="${r.session}"]`).checked = true;
    form.position.value = r.position;
    form.note.value = r.note;
    $("#formTitle").textContent = "Изменить измерение";
    $("#cancelEdit").hidden = false;
    form.sys.focus();
    setFormError("");
  }

  function cancelEdit() {
    state.editingId = null;
    form.reset();
    setDefaults();
    $("#formTitle").textContent = "Добавить измерение";
    $("#cancelEdit").hidden = true;
    setFormError("");
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const sys = Math.round(Number(form.sys.value));
    const dia = Math.round(Number(form.dia.value));
    const pulseRaw = form.pulse.value.trim();
    const pulse = pulseRaw ? Math.round(Number(pulseRaw)) : null;

    if (!form.date.value || !form.time.value) return setFormError("Укажи дату и время.");
    if (!Number.isFinite(sys) || sys < 60 || sys > 300) return setFormError("Верхнее давление должно быть от 60 до 300.");
    if (!Number.isFinite(dia) || dia < 30 || dia > 200) return setFormError("Нижнее давление должно быть от 30 до 200.");
    if (sys <= dia) return setFormError("Верхнее число должно быть больше нижнего.");
    if (pulse !== null && (!Number.isFinite(pulse) || pulse < 30 || pulse > 250)) return setFormError("Пульс должен быть от 30 до 250 или пустым.");

    const reading = {
      id: state.editingId || newId(),
      date: form.date.value,
      time: form.time.value,
      sys,
      dia,
      pulse,
      session: form.querySelector('input[name="session"]:checked').value,
      position: form.position.value,
      note: form.note.value.trim(),
    };

    if (state.editingId) {
      state.readings = state.readings.map((r) => (r.id === state.editingId ? reading : r));
    } else {
      state.readings.push(reading);
    }
    save();
    cancelEdit();
    renderAll();
  });

  form.time.addEventListener("change", syncSession);
  form.querySelectorAll("input").forEach((el) => el.addEventListener("input", () => setFormError("")));
  $("#cancelEdit").addEventListener("click", cancelEdit);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.editingId) cancelEdit();
  });

  /* ---------- history actions ---------- */

  $("#history").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const row = btn.closest(".entry-row");
    const id = row.dataset.id;
    if (btn.dataset.action === "edit") {
      startEdit(id);
    } else {
      const r = state.readings.find((x) => x.id === id);
      if (!r) return;
      if (confirm(`Удалить ${r.sys}/${r.dia} от ${fmtWhen(r)}?`)) {
        state.readings = state.readings.filter((x) => x.id !== id);
        if (state.editingId === id) cancelEdit();
        save();
        renderAll();
      }
    }
  });

  /* ---------- period ---------- */

  $("#period").addEventListener("change", (e) => {
    state.period = e.target.value;
    renderStats();
    renderChart();
  });

  /* ---------- export / import ---------- */

  function download(filename, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  $("#exportCsv").addEventListener("click", () => {
    const rows = [["Дата", "Время", "Верхнее", "Нижнее", "Пульс", "Когда", "Положение", "Заметка"]];
    for (const r of sortedReadings().reverse()) {
      rows.push([
        r.date, r.time, r.sys, r.dia, r.pulse ?? "",
        r.session === "morning" ? "утро" : "вечер",
        r.position === "sitting" ? "сидя" : r.position === "standing" ? "стоя" : "лёжа",
        r.note,
      ]);
    }
    const csv = "\ufeff" + rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    download(`bp-diary-${todayStr()}.csv`, "text/csv;charset=utf-8", csv);
  });

  $("#exportJson").addEventListener("click", () => {
    const data = { version: 1, exportedAt: new Date().toISOString(), readings: sortedReadings().reverse() };
    download(`bp-diary-${todayStr()}.json`, "application/json", JSON.stringify(data, null, 2));
  });

  $("#importJson").addEventListener("click", () => $("#importFile").click());

  $("#importFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const raw = Array.isArray(parsed) ? parsed : parsed.readings;
        if (!Array.isArray(raw)) throw new Error("в файле нет списка записей");
        const incoming = raw.map(toReading).filter(Boolean);
        const byId = new Map(state.readings.map((r) => [r.id, r]));
        for (const r of incoming) byId.set(r.id, r);
        state.readings = [...byId.values()];
        save();
        ensureVisiblePeriod();
        renderAll();
        alert(`Импортировано записей: ${incoming.length}.`);
      } catch (err) {
        alert(`Не получилось прочитать файл: ${err.message}`);
      }
    };
    reader.readAsText(file, "utf-8");
  });

  /* ---------- print ---------- */

  function buildPrintReport() {
    const list = readingsInPeriod().reverse();
    const sys = average(list, "sys");
    const dia = average(list, "dia");
    const pulse = average(list, "pulse");
    const morning = list.filter((r) => r.session === "morning");
    const evening = list.filter((r) => r.session === "evening");
    const periodLabel = list.length
      ? `${fmtShort(list[0].date)}–${fmtShort(list[list.length - 1].date)}`
      : "нет записей";

    const sums = (arr) => arr.length ? `${average(arr, "sys")}/${average(arr, "dia")}` : "–";

    const rows = list.map((r) => `
      <tr>
        <td>${fmtShort(r.date)}</td>
        <td>${r.time}</td>
        <td>${r.session === "morning" ? "утро" : "вечер"}</td>
        <td>${r.sys}/${r.dia}</td>
        <td>${r.pulse ?? ""}</td>
        <td>${escapeHtml(r.note)}</td>
      </tr>`).join("");

    $("#printReport").innerHTML = `
      <h2>Дневник артериального давления</h2>
      <p class="print-sub">Период: ${periodLabel} · записей: ${list.length}</p>
      <p class="print-stats">
        Среднее: ${sys ?? "–"}/${dia ?? "–"} мм рт. ст.${pulse ? `, пульс ${pulse}` : ""}.
        Утром: ${sums(morning)}. Вечером: ${sums(evening)}.
      </p>
      <table>
        <thead>
          <tr><th>Дата</th><th>Время</th><th>Когда</th><th>АД</th><th>Пульс</th><th>Самочувствие / заметка</th></tr>
        </thead>
        <tbody>${rows || `<tr><td colspan="6">Записей за период нет.</td></tr>`}</tbody>
      </table>
      <p class="print-note">Лекарства: _______________________________ · Подпись врача: _______________________</p>
    `;
  }

  $("#printBtn").addEventListener("click", () => {
    buildPrintReport();
    window.print();
  });

  /* ---------- init ---------- */

  async function syncSeed() {
    try {
      if (localStorage.getItem(SEED_VERSION_KEY) === SEED_VERSION) return;
      const res = await fetch("data/readings.json", { cache: "no-store" });
      if (!res.ok) return;
      const parsed = await res.json();
      const raw = Array.isArray(parsed) ? parsed : parsed && parsed.readings;
      const incoming = (Array.isArray(raw) ? raw : []).map(toReading).filter(Boolean);
      if (!incoming.length) return;
      const key = (r) => `${r.date}|${r.time}|${r.sys}|${r.dia}`;
      const known = new Set(state.readings.map(key));
      const indexById = new Map(state.readings.map((r, i) => [r.id, i]));
      let changed = false;
      for (const r of incoming) {
        if (indexById.has(r.id)) {
          const i = indexById.get(r.id);
          const cur = state.readings[i];
          if (cur && key(cur) !== key(r)) {
            state.readings[i] = r;
            known.add(key(r));
            changed = true;
          }
        } else if (!known.has(key(r))) {
          state.readings.push(r);
          indexById.set(r.id, state.readings.length - 1);
          known.add(key(r));
          changed = true;
        }
      }
      localStorage.setItem(SEED_VERSION_KEY, SEED_VERSION);
      if (changed) {
        save();
        ensureVisiblePeriod();
        renderAll();
      }
    } catch {
      /* файл открыт с диска или нет сети — остаёмся с тем, что есть */
    }
  }

  function ensureVisiblePeriod() {
    if (!state.readings.length) return;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (Number(state.period) - 1));
    if (!state.readings.some((r) => dt(r) >= from)) {
      state.period = "0";
      $("#period").value = "0";
    }
  }

  state.readings = load();
  setDefaults();
  ensureVisiblePeriod();
  renderAll();
  syncSeed();
})();
