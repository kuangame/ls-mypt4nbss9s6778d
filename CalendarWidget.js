// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: calendar-alt;
/*
 * 行程小工具（Scriptable）— 鎖屏行程桌布的主畫面版
 *
 * 安裝：
 *   1. iPhone 安裝 Scriptable → 新增腳本 → 把本檔全部貼上 → 命名（例如「行程」）。
 *   2. 主畫面長按 → 加入小工具 → Scriptable → 選大／中／小尺寸 → 編輯小工具 → Script 選這支。
 *   3. Parameter 可留空；填 native 則強制用 iPhone 本機行事曆（不含 TimeTree）。
 *      在 App 內直接執行預設預覽 large，可在參數填 small / medium / large 切換預覽。
 *   點小工具會開啟「行事曆」App；約每 30 分鐘更新。
 *
 * 資料來源與 fallback：
 *   1. 公開 repo 的 schedule.json（box 每天 03:10 由 publish.sh 產生；含 Apple 行事曆＋TimeTree）。
 *      成功就存到本機快取。
 *   2. 抓不到 → 讀本機快取；右上角小字標示「離線」與資料日期。
 *   3. 都沒有，或資料已是上週以前 → 改用 iOS 本機行事曆（需允許 Scriptable 讀取行事曆）。
 *   4. 全部失敗 → 顯示說明卡片，不會空白。
 *
 * 顯示規則比照 render.py（標題時間、今日排序、跨日、顏色）。本檔不含任何密碼或 token。
 */

const CONFIG = {
  url: "https://raw.githubusercontent.com/kuangame/ls-mypt4nbss9s6778d/main/schedule.json",
  timeoutSec: 8,
  cacheFile: "calendar_widget_schedule.json",
  refreshMinutes: 30,
  openUrl: "calshow://",
};

// ---------------- colours (same as render.py CAL_COLORS / cal_color) ----------------
const CAL_COLORS = {
  "puffy": "#FF9500",
  "魚圈": "#C64DFF",
  "kuan": "#34D058",
  "圈aww": "#2E9BFF",
};
const OTHER_COLOR = "#F2C230";
const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
const WD_SHORT = ["日", "一", "二", "三", "四", "五", "六"];

const THEME = {
  bgTop: "#232326",
  bgMid: "#1C1C1E",
  bgBottom: "#0B0B0D",
  panel: ["#FFFFFF", 0.055],
  border: ["#FFFFFF", 0.09],
  text: "#F5F5F7",
  sub: "#B4B4BB",
  faint: "#7C7C84",
  today: "#EB4646",
};

function calColor(name) {
  const key = String(name == null ? "" : name).replace(/\s+/g, "").toLowerCase();
  return CAL_COLORS[key] || OTHER_COLOR;
}

function validHex(c) {
  if (typeof c !== "string") return null;
  const m = c.trim().match(/^#?([0-9A-Fa-f]{6})$/);
  return m ? "#" + m[1].toUpperCase() : null;
}

// ---------------- Asia/Taipei time helpers (fixed +08:00, no DST) ----------------
const TP_OFFSET_MS = 8 * 3600 * 1000;

function pad2(n) { return (n < 10 ? "0" : "") + n; }

function tp(d) {
  const t = new Date(d.getTime() + TP_OFFSET_MS);
  const y = t.getUTCFullYear(), mo = t.getUTCMonth() + 1, day = t.getUTCDate();
  return {
    y, mo, d: day, h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(),
    dow: t.getUTCDay(), ymd: y + "-" + pad2(mo) + "-" + pad2(day),
  };
}

function ymdParts(ymd) { return ymd.split("-").map(Number); }

function ymdAdd(ymd, n) {
  const [y, m, d] = ymdParts(ymd);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + "-" + pad2(t.getUTCMonth() + 1) + "-" + pad2(t.getUTCDate());
}

function ymdDow(ymd) {
  const [y, m, d] = ymdParts(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function ymdDiff(a, b) {   // days from a to b
  const [y1, m1, d1] = ymdParts(a), [y2, m2, d2] = ymdParts(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function weekStartOf(ymd) { return ymdAdd(ymd, -ymdDow(ymd)); }   // Sunday

function tpMidnight(ymd) {   // Date at 00:00 Taipei of ymd
  const [y, m, d] = ymdParts(ymd);
  return new Date(Date.UTC(y, m - 1, d) - TP_OFFSET_MS);
}

function md(ymd) { const [, m, d] = ymdParts(ymd); return m + "/" + d; }

function isYmd(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s); }

function nowDate() {
  const f = globalThis.__CW_NOW__;   // test hook only
  return typeof f === "function" ? f() : new Date();
}

function toDate(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v !== "string" || !v.trim()) return null;
  let s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00";
  // naive timestamps are Taipei time (render.py parse_dt)
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += "+08:00";
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// ---------------- title rules (ported from render.py) ----------------
function cleanTitle(t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim(); }

// render.py TIME_RE = (?<!\d)(\d{1,2})[:：](\d{2})(?!\d)  (no look-behind here for older JSC)
const TIME_RE = /(^|[^0-9])(\d{1,2})[:：](\d{2})(?![0-9])/;

function findTime(title) {
  const m = TIME_RE.exec(title || "");
  if (!m) return null;
  const start = m.index + m[1].length;
  return { h: parseInt(m[2], 10), mi: parseInt(m[3], 10), start, end: m.index + m[0].length };
}

function titleTime(title) {
  /* [h, mi] from the title, or null. 1:00-7:59 without AM/PM marker -> afternoon (+12);
     8-12 stay as written; 13-23 already 24h. */
  const f = findTime(title);
  if (!f) return null;
  let h = f.h;
  const mi = f.mi;
  if (mi > 59) return null;
  const before = title.slice(0, f.start), after = title.slice(f.end);
  const pm = /(下午|晚上|傍晚|PM|pm|Pm)\s*$/.test(before) || /^\s*(下午|晚上|PM|pm)/.test(after);
  const am = /(上午|早上|凌晨|AM|am|Am)\s*$/.test(before) || /^\s*(上午|早上|AM|am)/.test(after);
  if (pm && h < 12) h += 12;
  else if (am && h === 12) h = 0;
  else if (!pm && !am && h >= 1 && h <= 7) h += 12;
  if (h > 23) return null;
  return [h, mi];
}

function stripTitleTime(e) {
  /* Remove the time string (and adjacent AM/PM markers) from a title that carries a time. */
  const t = e.title;
  if (!e.ttime) return t;
  const f = findTime(t);
  if (!f) return t;
  let before = t.slice(0, f.start), after = t.slice(f.end);
  before = before.replace(/\s*(上午|早上|凌晨|下午|晚上|傍晚|AM|PM|am|pm|Am|Pm)\s*$/, "");
  after = after.replace(/^\s*(上午|早上|凌晨|下午|晚上|傍晚|AM|PM|am|pm|Am|Pm)/, "");
  const out = (before + " " + after).replace(/\s+/g, " ").replace(/^[ \-–—,，:：]+|[ \-–—,，:：]+$/g, "");
  return out || t;
}

// ---------------- events ----------------
function normalizeEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  const start = toDate(raw.start);
  if (!start) return null;
  const end = (raw.end && toDate(raw.end)) || start;
  const title = cleanTitle(raw.title);
  const ttime = titleTime(title);
  const sp = tp(start), ep = tp(end);
  let first = sp.ymd, last = ep.ymd;
  // exclusive end at midnight -> last day is the day before
  if (end > start && ep.h === 0 && ep.mi === 0 && ep.s === 0) last = ymdAdd(last, -1);
  if (last < first) last = first;
  const calendar = raw.calendar == null ? "" : String(raw.calendar);
  return {
    title, ttime, start, end, first, last, calendar,
    allDay: !!raw.allDay,
    color: validHex(raw.color) || calColor(calendar),
    multi: last > first,
    actualMin: ttime ? ttime[0] * 60 + ttime[1] : sp.h * 60 + sp.mi,
  };
}

function normalizeEvents(list) {
  const out = [];
  for (const raw of (Array.isArray(list) ? list : [])) {
    try { const e = normalizeEvent(raw); if (e) out.push(e); } catch (_) { /* skip bad event */ }
  }
  return out;
}

function onDay(e, ymd) { return e.first <= ymd && ymd <= e.last; }

function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

function todaysEvents(events, today) {
  // render.py: key=(not (all_day and not ttime), actual_minutes, start, title)
  return events.filter(e => onDay(e, today)).sort((a, b) =>
    cmp(!(a.allDay && !a.ttime) ? 1 : 0, !(b.allDay && !b.ttime) ? 1 : 0) ||
    cmp(a.actualMin, b.actualMin) || cmp(a.start.getTime(), b.start.getTime()) || cmp(a.title, b.title));
}

function timeLabel(e) {
  if (e.ttime) return pad2(e.ttime[0]) + ":" + pad2(e.ttime[1]);
  if (e.allDay) return "全天";
  const p = tp(e.start);
  return pad2(p.h) + ":" + pad2(p.mi);
}

function listRow(e) { return { e, time: timeLabel(e), title: stripTitleTime(e), color: e.color }; }

// Minute of `today` (Taipei) after which the event counts as finished.
function endMinute(e, today) {
  if (e.allDay && !e.ttime) return 24 * 60;
  if (e.last > today) return 24 * 60;
  if (e.ttime && e.first === today) {
    const dur = Math.min(Math.max((e.end - e.start) / 60000, 30), 240);
    return e.actualMin + dur;
  }
  const ep = tp(e.end);
  if (ep.ymd > today) return 24 * 60;
  return ep.h * 60 + ep.mi;
}

function upcomingOf(todays, today, nowMin) { return todays.filter(e => endMinute(e, today) > nowMin); }

// week lane assignment, same as render.py dark style
function layoutWeek(events, ws) {
  const we = ymdAdd(ws, 6);
  const weekEv = events.filter(e => e.last >= ws && e.first <= we);
  const occ = [];
  const row = r => (occ[r] = occ[r] || [false, false, false, false, false, false, false]);
  const colsOf = e => [Math.max(0, ymdDiff(ws, e.first)), Math.min(6, ymdDiff(ws, e.last))];
  const placed = [];
  const multi = weekEv.filter(e => e.multi).sort((a, b) =>
    cmp(a.first, b.first) || cmp(-ymdDiff(a.first, a.last), -ymdDiff(b.first, b.last)));
  for (const e of multi) {
    const [c0, c1] = colsOf(e);
    let r = 0;
    for (;;) {
      let free = true;
      for (let c = c0; c <= c1; c++) if (row(r)[c]) free = false;
      if (free) break;
      r++;
    }
    for (let c = c0; c <= c1; c++) row(r)[c] = true;
    placed.push({ e, r, c0, c1 });
  }
  for (let c = 0; c < 7; c++) {
    const d = ymdAdd(ws, c);
    const singles = weekEv.filter(e => !e.multi && onDay(e, d)).sort((a, b) =>
      cmp(a.allDay ? 0 : 1, b.allDay ? 0 : 1) || cmp(a.actualMin, b.actualMin) || cmp(a.start.getTime(), b.start.getTime()));
    for (const e of singles) {
      let r = 0;
      while (row(r)[c]) r++;
      row(r)[c] = true;
      placed.push({ e, r, c0: c, c1: c });
    }
  }
  const usedRows = placed.reduce((m, p) => Math.max(m, p.r + 1), 0);
  return { placed, usedRows, weekEvents: weekEv };
}

function dayColors(events, ymd, max) {
  const seen = [];
  for (const e of todaysEvents(events, ymd)) {
    if (seen.indexOf(e.color) < 0) seen.push(e.color);
    if (seen.length >= max) break;
  }
  return seen;
}

// ---------------- data loading ----------------
function validSchedule(d) {
  return !!d && typeof d === "object" && isYmd(d.today) && Array.isArray(d.events);
}

function fm() { return FileManager.local(); }
function cachePath() { const f = fm(); return f.joinPath(f.documentsDirectory(), CONFIG.cacheFile); }

function readCache() {
  try {
    const f = fm(), p = cachePath();
    if (!f.fileExists(p)) return null;
    const d = JSON.parse(f.readString(p));
    return validSchedule(d) ? d : null;
  } catch (_) { return null; }
}

function writeCache(d) {
  try { fm().writeString(cachePath(), JSON.stringify(d)); } catch (_) { /* ignore */ }
}

async function loadRemote() {
  const req = new Request(CONFIG.url + "?t=" + Date.now());
  req.timeoutInterval = CONFIG.timeoutSec;
  req.headers = { "Cache-Control": "no-cache" };
  const txt = await req.loadString();
  const code = req.response && req.response.statusCode;
  if (code && code !== 200) throw new Error("HTTP " + code);
  const d = JSON.parse(txt);
  if (!validSchedule(d)) throw new Error("schedule.json 格式不符");
  return d;
}

async function loadNative(today) {
  const ws = weekStartOf(today);
  let evs;
  if (typeof CalendarEvent.between === "function") {
    evs = await CalendarEvent.between(tpMidnight(ws), tpMidnight(ymdAdd(ws, 7)), []);
  } else {
    const a = await CalendarEvent.thisWeek([]), b = await CalendarEvent.today([]);
    const seen = {};
    evs = [];
    for (const e of a.concat(b)) {
      const k = (e.identifier || "") + "|" + e.title + "|" + +e.startDate;
      if (!seen[k]) { seen[k] = 1; evs.push(e); }
    }
  }
  const events = (evs || []).map(e => ({
    title: e.title,
    start: e.startDate,
    end: e.endDate,
    allDay: !!e.isAllDay,
    calendar: (e.calendar && e.calendar.title) || "",
  }));
  return { schema: 1, today, weekStart: ws, weekEnd: ymdAdd(ws, 6), events };
}

async function getData(today, forceNative) {
  const notes = [];
  const tryNative = async () => {
    try { return await loadNative(today); } catch (e) { return null; }
  };
  if (forceNative) {
    const n = await tryNative();
    if (n) return { data: n, source: "native", notes };
    notes.push("無法讀取本機行事曆");
  }
  let data = null, source = null;
  try {
    data = await loadRemote();
    source = "remote";
    writeCache(data);
  } catch (_) {
    data = readCache();
    if (data) source = "cache";
  }
  if (data) {
    const ws = weekStartOf(data.today);
    if (today >= ws && today <= ymdAdd(ws, 6)) return { data, source, notes };
    // data is from another week
    const n = forceNative ? null : await tryNative();
    if (n) return { data: n, source: "native", staleFrom: data.today, notes };
    return { error: "stale", staleFrom: data.today, source, notes };
  }
  if (!forceNative) {
    const n = await tryNative();
    if (n) return { data: n, source: "native", notes };
  }
  return { error: "none", notes };
}

function statusNote(res, today) {
  const parts = res.notes ? res.notes.slice() : [];
  const dt = res.data && res.data.today;
  if (res.source === "cache") parts.push(dt === today ? "離線" : "離線 · 資料 " + md(dt));
  else if (res.source === "remote" && dt !== today) parts.push("資料 " + md(dt));
  else if (res.source === "native") parts.push(res.staleFrom ? "雲端資料過期 · 本機行事曆" : "本機行事曆");
  return parts.join(" · ");
}

// ---------------- widget helpers ----------------
function color(hex, a) { return a == null ? new Color(hex) : new Color(hex, a); }

function font(kind, size) {
  try { if (typeof Font[kind] === "function") return Font[kind](size); } catch (_) { /* fall through */ }
  return Font.systemFont(size);
}

function addText(parent, str, size, kind, hex, opts) {
  const t = parent.addText(String(str));
  t.font = font(kind || "systemFont", size);
  t.textColor = color(hex || THEME.text);
  t.lineLimit = (opts && opts.lines) || 1;
  if (opts && opts.scale) t.minimumScaleFactor = opts.scale;
  if (opts && opts.opacity != null) t.textOpacity = opts.opacity;
  if (opts && opts.align === "center") t.centerAlignText();
  if (opts && opts.align === "right") t.rightAlignText();
  return t;
}

function hstack(parent, w, h) {
  const s = parent.addStack();
  s.layoutHorizontally();
  if (w != null || h != null) s.size = new Size(w || 0, h || 0);
  return s;
}

function vstack(parent, w, h) {
  const s = parent.addStack();
  s.layoutVertically();
  if (w != null || h != null) s.size = new Size(w || 0, h || 0);
  return s;
}

function bar(parent, hex, w, h) {
  const b = parent.addStack();
  b.size = new Size(w, h);
  b.backgroundColor = color(hex);
  b.cornerRadius = w / 2;
  return b;
}

function baseWidget(pad) {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [color(THEME.bgTop), color(THEME.bgMid), color(THEME.bgBottom)];
  g.locations = [0, 0.45, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
  w.backgroundColor = color(THEME.bgMid);
  const p = pad == null ? 12 : pad;
  w.setPadding(p, p + 2, p, p + 2);
  w.url = CONFIG.openUrl;
  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60 * 1000);
  return w;
}

function panel(parent) {
  const s = parent.addStack();
  s.layoutVertically();
  s.backgroundColor = color(THEME.panel[0], THEME.panel[1]);
  s.borderColor = color(THEME.border[0], THEME.border[1]);
  s.borderWidth = 0.6;
  s.cornerRadius = 14;
  return s;
}

// Widget point sizes per screen width (portrait). Under-estimating is safe.
function widgetSize(family) {
  let sw = 393;
  try { const s = Device.screenSize(); sw = Math.min(s.width, s.height) || sw; } catch (_) { /* default */ }
  const T = sw >= 428 ? { s: 170, m: [364, 170], l: [364, 382] }
    : sw >= 414 ? { s: 169, m: [360, 169], l: [360, 379] }
    : sw >= 390 ? { s: 158, m: [338, 158], l: [338, 354] }
    : sw >= 375 ? { s: 155, m: [329, 155], l: [329, 345] }
    : { s: 148, m: [321, 148], l: [321, 324] };
  if (family === "small") return [T.s, T.s];
  if (family === "medium") return T.m;
  return T.l;
}

// one row of the today list: colour bar · time · title
function addEventRow(parent, row, fs, timeW, rowH, dim) {
  const r = hstack(parent, 0, rowH);
  r.centerAlignContent();
  bar(r, row.color, Math.max(3, fs * 0.26), Math.round(fs * 1.15));
  r.addSpacer(Math.round(fs * 0.5));
  const ts = hstack(r, timeW, rowH);
  ts.centerAlignContent();
  addText(ts, row.time, fs * 0.9, "semiboldMonospacedSystemFont", row.time === "全天" ? THEME.sub : THEME.text,
    { scale: 0.7, opacity: dim ? 0.45 : 1 });
  ts.addSpacer();
  r.addSpacer(Math.round(fs * 0.45));
  addText(r, row.title, fs, "semiboldSystemFont", THEME.text, { scale: 0.85, opacity: dim ? 0.45 : 1 });
  r.addSpacer();
  return r;
}

// ---------------- views ----------------
function buildModel(res, today, now) {
  const events = normalizeEvents(res.data.events);
  const ws = weekStartOf(today);
  const todays = todaysEvents(events, today);
  const np = tp(now);
  const nowMin = np.ymd === today ? np.h * 60 + np.mi : (np.ymd > today ? 24 * 60 : -1);
  const upcoming = upcomingOf(todays, today, nowMin);
  return {
    today, ws, events, todays, upcoming, nowMin,
    week: layoutWeek(events, ws),
    note: statusNote(res, today),
    source: res.source,
  };
}

function buildLarge(m, size) {
  const W = size[0] - 28, H = size[1] - 24;
  const w = baseWidget(12);
  const out = { family: "large", lanes: [], list: [] };

  // header
  const hd = hstack(w, W, 15);
  hd.centerAlignContent();
  const tp0 = ymdParts(m.today);
  addText(hd, tp0[1] + "月" + tp0[2] + "日 " + WEEKDAYS[ymdDow(m.today)], 13, "boldSystemFont", THEME.text);
  hd.addSpacer();
  if (m.note) addText(hd, m.note, 9, "mediumSystemFont", THEME.sub, { scale: 0.7 });
  out.header = { title: tp0[1] + "月" + tp0[2] + "日 " + WEEKDAYS[ymdDow(m.today)], note: m.note };
  w.addSpacer(6);

  // ---- budget: week lanes vs. today list ----
  const LANE_H = 13, LANE_GAP = 2, LANE = LANE_H + LANE_GAP;
  const fixed = 15 + 6 + (6 + 11 + 3 + 22 + 5 + 6) + (9 + 14 + 4) + 6;
  const avail = H - fixed;
  const used = m.week.usedRows;
  const laneCap = Math.min(used, 6);
  const nList = Math.max(1, m.todays.length);
  let choice = null;
  for (const fs of [14, 13, 12, 11]) {
    const rowH = Math.round(fs * 1.5);
    for (let lanes = laneCap; lanes >= Math.min(laneCap, 3); lanes--) {
      if (nList * rowH <= avail - lanes * LANE + LANE_GAP) { choice = { fs, rowH, lanes, rows: nList }; break; }
    }
    if (choice) break;
  }
  if (!choice) {
    const lanes = Math.min(laneCap, 3), fs = 11, rowH = 16;
    choice = { fs, rowH, lanes, rows: Math.max(1, Math.floor((avail - lanes * LANE + LANE_GAP) / rowH)) };
  }

  // ---- week panel ----
  const pn = panel(w);
  const PADX = 6;
  pn.setPadding(6, PADX, 6, PADX);
  const IW = W - 2 * PADX, GAP = 2;
  const colW = (IW - 6 * GAP) / 7;
  const wdRow = hstack(pn, IW, 11);
  pn.addSpacer(3);   // keep weekday labels and day numbers clearly apart
  const numRow = hstack(pn, IW, 22);
  for (let c = 0; c < 7; c++) {
    const d = ymdAdd(m.ws, c), isToday = d === m.today;
    const a = hstack(wdRow, colW, 11);
    a.centerAlignContent();
    a.addSpacer();
    addText(a, WEEKDAYS[c], 9, "mediumSystemFont", isToday ? THEME.text : THEME.faint);
    a.addSpacer();
    const b = hstack(numRow, colW, 22);
    b.centerAlignContent();
    b.addSpacer();
    if (isToday) {
      const circ = hstack(b, 22, 22);
      circ.cornerRadius = 11;
      circ.backgroundColor = color(THEME.today);
      circ.centerAlignContent();
      circ.addSpacer();
      addText(circ, ymdParts(d)[2], 12, "boldSystemFont", "#FFFFFF", { scale: 0.7 });
      circ.addSpacer();
    } else {
      addText(b, ymdParts(d)[2], 13, "semiboldSystemFont", THEME.text, { scale: 0.7 });
    }
    b.addSpacer();
    if (c < 6) { wdRow.addSpacer(GAP); numRow.addSpacer(GAP); }
  }
  const overflow = used > choice.lanes;
  const showRows = overflow ? choice.lanes - 1 : choice.lanes;
  const hidden = [0, 0, 0, 0, 0, 0, 0];
  const byRow = {};
  for (const p of m.week.placed) {
    if (p.r >= showRows) { for (let c = p.c0; c <= p.c1; c++) hidden[c]++; continue; }
    (byRow[p.r] = byRow[p.r] || []).push(p);
  }
  if (choice.lanes > 0) pn.addSpacer(5);
  for (let r = 0; r < showRows; r++) {
    const items = (byRow[r] || []).slice().sort((a, b) => a.c0 - b.c0);
    const rs = hstack(pn, IW, LANE_H);
    const lane = [];
    let c = 0;
    for (const p of items) {
      while (c < p.c0) { hstack(rs, colW, LANE_H); if (c < 6) rs.addSpacer(GAP); c++; }
      const span = p.c1 - p.c0 + 1;
      const cw = colW * span + GAP * (span - 1);
      const chip = hstack(rs, cw, LANE_H);
      chip.cornerRadius = 3;
      chip.backgroundColor = color(p.e.color, 0.26);
      chip.centerAlignContent();
      bar(chip, p.e.color, 2.5, LANE_H).cornerRadius = 1;
      chip.addSpacer(2);
      addText(chip, p.e.title, 8, "semiboldSystemFont", "#FFFFFF", { scale: 0.85 });
      chip.addSpacer();
      lane.push({ c0: p.c0, c1: p.c1, title: p.e.title, color: p.e.color });
      c = p.c1 + 1;
      if (c <= 6) rs.addSpacer(GAP);
    }
    rs.addSpacer();   // fixed-size stacks centre their content; keep columns left-aligned
    out.lanes.push(lane);
    if (r < showRows - 1) pn.addSpacer(LANE_GAP);
  }
  if (overflow) {
    pn.addSpacer(LANE_GAP);
    const rs = hstack(pn, IW, LANE_H);
    for (let c = 0; c < 7; c++) {
      const cell = hstack(rs, colW, LANE_H);
      cell.centerAlignContent();
      cell.addSpacer();
      if (hidden[c]) addText(cell, "+" + hidden[c], 8, "semiboldSystemFont", THEME.sub);
      cell.addSpacer();
      if (c < 6) rs.addSpacer(GAP);
    }
    out.more = hidden.slice();
  }

  // ---- today list ----
  w.addSpacer(9);
  const th = hstack(w, W, 14);
  th.centerAlignContent();
  addText(th, "今日行程", 12, "boldSystemFont", THEME.text);
  th.addSpacer();
  const remain = m.upcoming.length;
  const cnt = m.todays.length ? (remain ? "還有 " + remain + " 項" : "今天行程已結束") : "";
  if (cnt) addText(th, cnt, 10, "mediumSystemFont", THEME.sub);
  w.addSpacer(4);

  const { fs, rowH } = choice;
  if (!m.todays.length) {
    addText(w, "今天沒有行程", fs, "mediumSystemFont", THEME.sub);
    out.list.push({ time: "", title: "今天沒有行程" });
  } else {
    let shown = m.todays, more = 0;
    if (m.todays.length > choice.rows) {
      shown = m.todays.slice(0, Math.max(0, choice.rows - 1));
      more = m.todays.length - shown.length;
    }
    const timeW = Math.round(fs * 2.9);
    for (const e of shown) {
      const row = listRow(e);
      const dim = m.upcoming.indexOf(e) < 0;
      addEventRow(w, row, fs, timeW, rowH, dim);
      out.list.push({ time: row.time, title: row.title, color: row.color, done: dim });
    }
    if (more) {
      const mr = hstack(w, 0, rowH);
      mr.centerAlignContent();
      mr.addSpacer(Math.max(3, fs * 0.26) + Math.round(fs * 0.5));
      addText(mr, "還有 " + more + " 項", fs * 0.85, "mediumSystemFont", THEME.sub);
      out.list.push({ time: "", title: "還有 " + more + " 項" });
    }
  }
  w.addSpacer();
  out.fontSize = fs;
  out.laneRows = choice.lanes;
  return { widget: w, layout: out };
}

function buildMedium(m, size) {
  const W = size[0] - 28, H = size[1] - 24;
  const w = baseWidget(12);
  const out = { family: "medium", list: [], strip: [] };
  const root = hstack(w, W, H);
  const LW = 116;

  // left: date + week strip
  const L = vstack(root, LW, H);
  const dp = ymdParts(m.today);
  const top = hstack(L, LW, 0);
  top.bottomAlignContent();
  addText(top, dp[2], 34, "boldRoundedSystemFont", THEME.text);
  top.addSpacer(6);
  const tcol = vstack(top);
  addText(tcol, WEEKDAYS[ymdDow(m.today)], 12, "boldSystemFont", THEME.today);
  addText(tcol, dp[1] + "月", 11, "mediumSystemFont", THEME.sub);
  tcol.addSpacer(5);
  top.addSpacer();
  out.date = dp[1] + "/" + dp[2] + " " + WEEKDAYS[ymdDow(m.today)];
  L.addSpacer();
  const GAP = 1, cw = (LW - 6 * GAP) / 7;
  const s1 = hstack(L, LW, 10), s2 = hstack(L, LW, 16), s3 = hstack(L, LW, 6);
  for (let c = 0; c < 7; c++) {
    const d = ymdAdd(m.ws, c), isToday = d === m.today;
    const a = hstack(s1, cw, 10); a.addSpacer();
    addText(a, WD_SHORT[c], 8, "mediumSystemFont", isToday ? THEME.text : THEME.faint);
    a.addSpacer();
    const b = hstack(s2, cw, 16); b.centerAlignContent(); b.addSpacer();
    if (isToday) {
      const circ = hstack(b, 16, 16);
      circ.cornerRadius = 8;
      circ.backgroundColor = color(THEME.today);
      circ.centerAlignContent(); circ.addSpacer();
      addText(circ, ymdParts(d)[2], 9, "boldSystemFont", "#FFFFFF", { scale: 0.7 });
      circ.addSpacer();
    } else {
      addText(b, ymdParts(d)[2], 9.5, "semiboldSystemFont", THEME.text, { scale: 0.7 });
    }
    b.addSpacer();
    const dots = dayColors(m.events, d, 3);
    const dc = hstack(s3, cw, 6); dc.centerAlignContent(); dc.addSpacer();
    dots.forEach((hex, i) => {
      const dot = hstack(dc, 3.5, 3.5); dot.cornerRadius = 1.75; dot.backgroundColor = color(hex);
      if (i < dots.length - 1) dc.addSpacer(1);
    });
    dc.addSpacer();
    out.strip.push({ day: ymdParts(d)[2], today: isToday, dots: dots.length });
    if (c < 6) { s1.addSpacer(GAP); s2.addSpacer(GAP); s3.addSpacer(GAP); }
  }
  if (m.note) { L.addSpacer(3); addText(L, m.note, 7.5, "mediumSystemFont", THEME.faint, { scale: 0.6 }); }

  root.addSpacer(10);
  const div = hstack(root, 0.6, H); div.backgroundColor = color(THEME.border[0], 0.12);
  root.addSpacer(10);

  // right: upcoming list
  const R = vstack(root, 0, H);
  const allDone = m.todays.length > 0 && m.upcoming.length === 0;
  const list = allDone ? m.todays : m.upcoming;
  const rh = hstack(R, 0, 14);
  rh.centerAlignContent();
  addText(rh, allDone ? "今日行程（已結束）" : "接下來", 11, "boldSystemFont", THEME.sub);
  rh.addSpacer();
  if (m.upcoming.length) addText(rh, m.upcoming.length + " 項", 10, "mediumSystemFont", THEME.faint);
  R.addSpacer(4);
  const fs = 12.5, rowH = 18;
  const maxRows = Math.max(1, Math.floor((H - 18) / rowH));
  if (!m.todays.length) {
    addText(R, "今天沒有行程", fs, "mediumSystemFont", THEME.sub);
    out.list.push({ time: "", title: "今天沒有行程" });
  } else {
    let shown = list, more = 0;
    if (list.length > maxRows) { shown = list.slice(0, maxRows - 1); more = list.length - shown.length; }
    for (const e of shown) {
      const row = listRow(e);
      addEventRow(R, row, fs, Math.round(fs * 2.9), rowH, allDone);
      out.list.push({ time: row.time, title: row.title, color: row.color, done: allDone });
    }
    if (more) {
      addText(R, "還有 " + more + " 項", 10.5, "mediumSystemFont", THEME.sub);
      out.list.push({ time: "", title: "還有 " + more + " 項" });
    }
  }
  R.addSpacer();
  return { widget: w, layout: out };
}

function buildSmall(m, size) {
  const W = size[0] - 24;
  const w = baseWidget(12);
  w.setPadding(12, 12, 12, 12);
  const out = { family: "small", list: [] };
  const dp = ymdParts(m.today);
  const top = hstack(w, W, 0);
  top.bottomAlignContent();
  addText(top, dp[2], 32, "boldRoundedSystemFont", THEME.text);
  top.addSpacer(6);
  const tcol = vstack(top);
  addText(tcol, WEEKDAYS[ymdDow(m.today)], 12, "boldSystemFont", THEME.today);
  addText(tcol, dp[1] + "月", 10.5, "mediumSystemFont", THEME.sub);
  tcol.addSpacer(4);
  top.addSpacer();
  out.date = dp[1] + "/" + dp[2] + " " + WEEKDAYS[ymdDow(m.today)];

  const remain = m.upcoming.length;
  const summary = !m.todays.length ? "今天沒有行程" : remain ? "今天還有 " + remain + " 項" : "今天行程已結束";
  const sm = hstack(w, W, 0);
  addText(sm, summary, 10.5, "semiboldSystemFont", THEME.sub);
  sm.addSpacer();
  out.summary = summary;
  w.addSpacer(6);

  const list = remain ? m.upcoming : m.todays;
  const fs = 11.5, rowH = 17;
  const n = m.note ? 2 : 3;   // leave room for the status line
  for (const e of list.slice(0, n)) {
    const row = listRow(e);
    addEventRow(w, row, fs, Math.round(fs * 2.7), rowH, !remain);
    out.list.push({ time: row.time, title: row.title, color: row.color, done: !remain });
  }
  w.addSpacer();
  if (m.note) { addText(w, m.note, 7.5, "mediumSystemFont", THEME.faint, { scale: 0.6 }); out.note = m.note; }
  return { widget: w, layout: out };
}

function buildAccessory(m, family) {
  const w = new ListWidget();
  w.url = CONFIG.openUrl;
  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60 * 1000);
  // lock-screen accessories: timed events first (all-day ones are less useful in one line)
  const next = m.upcoming.filter(e => !(e.allDay && !e.ttime)).concat(m.upcoming.filter(e => e.allDay && !e.ttime));
  const out = { family, list: [] };
  if (family === "accessoryCircular") {
    addText(w, ymdParts(m.today)[2], 20, "boldRoundedSystemFont", "#FFFFFF", { align: "center" });
    addText(w, next.length + " 項", 10, "mediumSystemFont", "#FFFFFF", { align: "center" });
    out.list.push({ time: "", title: next.length + " 項" });
  } else if (family === "accessoryInline") {
    const r = next[0] ? listRow(next[0]) : null;
    const s = r ? r.time + " " + r.title : "今天沒有其他行程";
    addText(w, s, 12, "mediumSystemFont", "#FFFFFF");
    out.list.push({ time: r ? r.time : "", title: r ? r.title : s });
  } else {
    addText(w, WEEKDAYS[ymdDow(m.today)] + " " + md(m.today) + (next.length ? " · 還有 " + next.length + " 項" : ""),
      11, "boldSystemFont", "#FFFFFF");
    for (const e of next.slice(0, 2)) {
      const r = listRow(e);
      addText(w, r.time + " " + r.title, 11, "mediumSystemFont", "#FFFFFF");
      out.list.push({ time: r.time, title: r.title });
    }
    if (!next.length) addText(w, "今天沒有其他行程", 11, "mediumSystemFont", "#FFFFFF");
  }
  return { widget: w, layout: out };
}

function messageWidget(title, body, hint) {
  const w = baseWidget(16);
  addText(w, "📅", 26, "systemFont", THEME.text);
  w.addSpacer(6);
  addText(w, title, 15, "boldSystemFont", THEME.text, { lines: 2, scale: 0.7 });
  w.addSpacer(4);
  if (body) addText(w, body, 11.5, "mediumSystemFont", THEME.sub, { lines: 4, scale: 0.7 });
  w.addSpacer();
  if (hint) addText(w, hint, 9, "mediumSystemFont", THEME.faint, { lines: 2, scale: 0.6 });
  return { widget: w, layout: { family: "message", title, body: body || "", hint: hint || "" } };
}

// ---------------- main ----------------
function parseParam(p) {
  const toks = String(p == null ? "" : p).toLowerCase().split(/[\s,，]+/).filter(Boolean);
  return {
    native: toks.indexOf("native") >= 0,
    size: ["small", "medium", "large"].find(s => toks.indexOf(s) >= 0) || null,
  };
}

function resolveFamily(param) {
  const fam = (typeof config !== "undefined" && config && config.widgetFamily) || null;
  if (fam) return fam === "extraLarge" ? "large" : fam;
  return param.size || "large";
}

async function buildWidget(opts) {
  const o = opts || {};
  const param = parseParam(o.param != null ? o.param : (typeof args !== "undefined" && args ? args.widgetParameter : ""));
  const family = o.family || resolveFamily(param);
  const now = nowDate();
  const today = tp(now).ymd;
  const res = await getData(today, param.native);
  if (res.error === "stale") {
    return Object.assign(messageWidget("行程資料已過期",
      "最新資料是 " + md(res.staleFrom) + " 那一週" + (res.source === "cache" ? "（離線快取）" : "") + "，也讀不到本機行事曆。",
      "請確認 box 每日發布是否正常，或允許 Scriptable 讀取行事曆。"), { family, res });
  }
  if (res.error) {
    return Object.assign(messageWidget("暫時無法取得行程",
      "連不到雲端行程、沒有離線快取，也讀不到本機行事曆。",
      "請確認網路，或到 設定 › Scriptable 允許取用行事曆。"), { family, res });
  }
  const m = buildModel(res, today, now);
  let built;
  if (family === "small") built = buildSmall(m, widgetSize("small"));
  else if (family === "medium") built = buildMedium(m, widgetSize("medium"));
  else if (family.indexOf("accessory") === 0) built = buildAccessory(m, family);
  else built = buildLarge(m, widgetSize("large"));
  return Object.assign(built, { family, res, model: m });
}

async function run(opts) {
  let built;
  try {
    built = await buildWidget(opts);
  } catch (e) {
    try {
      built = messageWidget("小工具發生錯誤", String((e && e.message) || e), "下次更新會自動重試。");
    } catch (_) {
      const w = new ListWidget();
      w.addText("行程小工具暫時無法顯示");
      built = { widget: w, layout: { family: "message" } };
    }
  }
  return built;
}

async function runScript() {
  let built = null;
  try {
    built = await run();
    if (typeof config !== "undefined" && config.runsInWidget) {
      Script.setWidget(built.widget);
    } else {
      const fam = built.family || "large";
      if (fam === "small") await built.widget.presentSmall();
      else if (fam === "medium") await built.widget.presentMedium();
      else await built.widget.presentLarge();
    }
  } catch (e) {
    try { if (built) Script.setWidget(built.widget); } catch (_) { /* nothing left to do */ }
  }
  Script.complete();
}

// pure logic for tests (harmless inside Scriptable)
globalThis.__cw = {
  CONFIG, CAL_COLORS, OTHER_COLOR, calColor, validHex, tp, ymdAdd, ymdDow, ymdDiff, weekStartOf, toDate,
  cleanTitle, titleTime, stripTitleTime, normalizeEvent, normalizeEvents, todaysEvents, timeLabel, listRow,
  endMinute, upcomingOf, layoutWeek, dayColors, validSchedule, readCache, writeCache, loadRemote, loadNative,
  getData, statusNote, parseParam, buildModel, buildWidget, run, runScript, messageWidget,
};

if (!globalThis.__CW_NO_AUTORUN__) {
  await runScript();
}
