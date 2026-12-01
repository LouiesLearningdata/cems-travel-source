const MAX_OCCURRENCES = 366;
const MAX_ACTIVITIES = 1e3;
function unfold(text) {
  const raw = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const lines = [];
  for (const line of raw) {
    if (!line) continue;
    if ((line.startsWith(" ") || line.startsWith("	")) && lines.length) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}
function parseProp(line) {
  let inQuote = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx < 0) return null;
  const head = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const segs = splitSafe(head, ";");
  const name = (segs.shift() || "").toUpperCase();
  const params = {};
  for (const seg of segs) {
    const eq = seg.indexOf("=");
    if (eq > 0) params[seg.slice(0, eq).toUpperCase()] = unquote(seg.slice(eq + 1));
  }
  return { name, params, value };
}
function splitSafe(s, sep) {
  const out = [];
  let cur = "";
  let inQuote = false;
  for (const c of s) {
    if (c === '"') inQuote = !inQuote;
    if (c === sep && !inQuote) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}
function unquote(s) {
  return s.startsWith('"') && s.endsWith('"') && s.length >= 2 ? s.slice(1, -1) : s;
}
function unescapeIcs(s) {
  return (s || "").replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}
function pad(n) {
  return String(n).padStart(2, "0");
}
function fmtYMD(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtHM(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromYMD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function parseIcsDate(prop) {
  const v = (prop.value || "").trim();
  if (!v) return null;
  const isDateOnly = prop.params.VALUE === "DATE" || /^\d{8}$/.test(v);
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss, zulu] = m;
  if (isDateOnly) {
    const date2 = new Date(Number(y), Number(mo) - 1, Number(d));
    return { date: date2, ymd: fmtYMD(date2), allDay: true };
  }
  if (zulu) {
    const date2 = new Date(
      Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss))
    );
    return { date: date2, ymd: fmtYMD(date2), time: fmtHM(date2), allDay: false };
  }
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss));
  return { date, ymd: fmtYMD(date), time: `${hh}:${mi}`, allDay: false };
}
function parseIcsDuration(v) {
  const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || "").trim());
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const ms = ((Number(m[2]) || 0) * 7 * 24 * 60 + (Number(m[3]) || 0) * 24 * 60 + (Number(m[4]) || 0) * 60 + (Number(m[5]) || 0) + (Number(m[6]) || 0) / 60) * 60 * 1e3;
  return sign * ms;
}
const BYDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
function untilToDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec((v || "").trim());
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss, zulu] = m;
  if (zulu) {
    return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss)));
  }
  if (hh) return new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss));
  return new Date(Number(y), Number(mo) - 1, Number(d), 23, 59, 59);
}
function weekStart(d) {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (c.getDay() + 6) % 7;
  c.setDate(c.getDate() - dow);
  return c.getTime();
}
function expandRrule(start, rruleStr, exdates) {
  const rule = {};
  for (const part of splitSafe(rruleStr, ";")) {
    const eq = part.indexOf("=");
    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  const freq = (rule.FREQ || "").toUpperCase();
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return [start];
  const interval = Math.max(1, parseInt(rule.INTERVAL || "1", 10) || 1);
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
  const until = rule.UNTIL ? untilToDate(rule.UNTIL) : null;
  const byday = (rule.BYDAY || "").split(",").map((s) => s.trim().slice(-2).toUpperCase()).filter((s) => BYDAY_CODES.includes(s)).map((s) => BYDAY_CODES.indexOf(s));
  const out = [];
  const cur = new Date(start.getTime());
  const startWeek = weekStart(cur);
  let guard = 0;
  while (out.length < count && out.length < MAX_OCCURRENCES && guard++ < 2e4) {
    if (until && cur.getTime() > until.getTime()) break;
    if (freq === "WEEKLY" && byday.length) {
      const inWeek = Math.floor((weekStart(cur) - startWeek) / (7 * 864e5)) % interval === 0;
      if (inWeek && byday.includes(cur.getDay()) && !exdates.has(fmtYMD(cur))) {
        out.push(new Date(cur.getTime()));
      }
    } else if (!exdates.has(fmtYMD(cur))) {
      out.push(new Date(cur.getTime()));
    }
    switch (freq) {
      case "DAILY":
        cur.setDate(cur.getDate() + interval);
        break;
      case "WEEKLY":
        cur.setDate(cur.getDate() + (byday.length ? 1 : 7 * interval));
        break;
      case "MONTHLY":
        cur.setMonth(cur.getMonth() + interval);
        break;
      case "YEARLY":
        cur.setFullYear(cur.getFullYear() + interval);
        break;
    }
  }
  return out.length ? out : [start];
}
function parseIcsText(text) {
  const lines = unfold(text);
  const activities = [];
  const events = [];
  let cur = null;
  for (const line of lines) {
    const prop = parseProp(line);
    if (!prop) continue;
    if (prop.name === "BEGIN" && prop.value.trim().toUpperCase() === "VEVENT") {
      cur = [];
    } else if (prop.name === "END" && prop.value.trim().toUpperCase() === "VEVENT") {
      if (cur) events.push(cur);
      cur = null;
    } else if (cur) {
      cur.push(prop);
    }
  }
  for (const props of events) {
    const get = (name) => props.find((p) => p.name === name);
    const status = get("STATUS");
    if (status && status.value.trim().toUpperCase() === "CANCELLED") continue;
    const dtstartProp = get("DTSTART");
    if (!dtstartProp) continue;
    const dtstart = parseIcsDate(dtstartProp);
    if (!dtstart) continue;
    let endDate = null;
    const dtendProp = get("DTEND");
    if (dtendProp) {
      endDate = parseIcsDate(dtendProp)?.date ?? null;
    }
    if (!endDate) {
      const durProp = get("DURATION");
      const durMs = durProp ? parseIcsDuration(durProp.value) : null;
      endDate = new Date(dtstart.date.getTime() + (durMs ?? 60 * 60 * 1e3));
    }
    const summary = unescapeIcs(get("SUMMARY")?.value || "").trim();
    const location = unescapeIcs(get("LOCATION")?.value || "").trim();
    const description = unescapeIcs(get("DESCRIPTION")?.value || "").trim();
    const type = unescapeIcs(get("CATEGORIES")?.value || "").trim();
    const exdates = /* @__PURE__ */ new Set();
    for (const p of props.filter((x) => x.name === "EXDATE")) {
      for (const v of splitSafe(p.value, ",")) {
        const parsed = parseIcsDate({ name: "EXDATE", params: p.params, value: v });
        if (parsed) exdates.add(parsed.ymd);
      }
    }
    const endClock = !dtstart.allDay && endDate && endDate > dtstart.date ? fmtHM(endDate) : void 0;
    const rruleProp = get("RRULE");
    const occurrences = rruleProp ? expandRrule(dtstart.date, rruleProp.value, exdates) : exdates.has(dtstart.ymd) ? [] : [dtstart.date];
    const allDaySpan = dtstart.allDay && endDate ? Math.round((endDate.getTime() - dtstart.date.getTime()) / 864e5) : 0;
    for (const occ of occurrences) {
      if (activities.length >= MAX_ACTIVITIES) return activities;
      if (dtstart.allDay) {
        const days = Math.max(1, Math.min(allDaySpan || 1, MAX_OCCURRENCES));
        for (let i = 0; i < days; i++) {
          if (activities.length >= MAX_ACTIVITIES) break;
          const d = new Date(occ.getFullYear(), occ.getMonth(), occ.getDate() + i);
          activities.push({
            activity_name: summary || "\u5FD9\u788C",
            schedule_date: fmtYMD(d),
            all_day: true,
            location: location || void 0,
            type: type || void 0,
            description: description || void 0
          });
        }
      } else {
        activities.push({
          activity_name: summary || "\u5FD9\u788C",
          schedule_date: fmtYMD(occ),
          start_time: dtstart.time || fmtHM(occ),
          end_time: endClock,
          all_day: false,
          location: location || void 0,
          type: type || void 0,
          description: description || void 0
        });
      }
    }
  }
  if (!activities.length) throw new Error("\u65E5\u5386\u6587\u4EF6\u4E2D\u6CA1\u6709\u53EF\u5BFC\u5165\u7684\u4E8B\u4EF6");
  activities.sort((a, b) => a.schedule_date < b.schedule_date ? -1 : a.schedule_date > b.schedule_date ? 1 : 0);
  return activities;
}
async function parseIcsFile(file) {
  const text = await file.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684\u65E5\u5386(.ics)\u6587\u4EF6\uFF1A\u7F3A\u5C11 BEGIN:VCALENDAR");
  }
  return parseIcsText(text);
}
function sectionsFromTimeRange(startTime, endTime) {
  const toMin = (t) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t || "");
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const s = toMin(startTime || "");
  if (s == null) {
    const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    if (!endTime) return ALL;
    const e2 = toMin(endTime);
    if (e2 == null) return ALL;
    return [Math.min(12, Math.max(1, Math.ceil((e2 - 480) / 60)))];
  }
  let e = endTime ? toMin(endTime) : s + 60;
  if (e == null) e = s + 60;
  if (e <= s) e = 24 * 60;
  const BASE = 8 * 60;
  const END = 20 * 60;
  const cs = Math.max(s, BASE);
  const ce = Math.min(e, END);
  if (ce <= cs) return [s >= END ? 12 : 1];
  const startSec = Math.floor((cs - BASE) / 60) + 1;
  let endSec = Math.ceil((ce - BASE) / 60);
  if (endSec < startSec) endSec = startSec;
  const list = [];
  for (let n = startSec; n <= Math.min(12, endSec); n++) list.push(n);
  return list;
}
function icsDateToDate(ymd) {
  return fromYMD(ymd);
}
export {
  icsDateToDate,
  parseIcsFile,
  parseIcsText,
  sectionsFromTimeRange
};
