/* Shared UTC -> local (UTC+8) display formatting.
   Storage and the API always use UTC ISO strings such as
   "2026-12-03T11:50:45.748Z"; people read them as Beijing time, so every
   rendered timestamp goes through formatLocalTime / formatLocalDate. */
const LOCAL_TIME_ZONE = "Asia/Shanghai";
const LOCAL_DATE_TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: LOCAL_TIME_ZONE,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hour12: false
});
const LOCAL_DATE_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: LOCAL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"
});

function localTimeParts(value) {
  if (value === null || value === undefined || value === "") return null;
  let date;
  if (typeof value === "number") {
    date = new Date(value < 1e12 ? value * 1000 : value);
  } else if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    // A bare "YYYY-MM-DD" or "YYYY-MM-DD HH:MM:SS" without a zone is already a
    // local wall-clock value; do not let Date() reinterpret it as UTC.
    date = /^[0-9]{4}-[0-9]{2}-[0-9]{2}([ T][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?)?$/.test(text)
      ? new Date(text.replace(" ", "T"))
      : new Date(text);
  } else {
    return null;
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatLocalTime(value, fallback = "") {
  const date = localTimeParts(value);
  if (!date) return typeof fallback === "string" ? fallback : "";
  const parts = {};
  for (const part of LOCAL_DATE_TIME_FORMAT.formatToParts(date)) parts[part.type] = part.value;
  return parts.year + "-" + parts.month + "-" + parts.day + " " + parts.hour + ":" + parts.minute + ":" + parts.second;
}

function formatLocalDate(value, fallback = "") {
  const date = localTimeParts(value);
  if (!date) return typeof fallback === "string" ? fallback : "";
  const parts = {};
  for (const part of LOCAL_DATE_FORMAT.formatToParts(date)) parts[part.type] = part.value;
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function formatLocalClock(value, fallback = "") {
  const date = localTimeParts(value);
  if (!date) return typeof fallback === "string" ? fallback : "";
  const parts = {};
  for (const part of LOCAL_DATE_TIME_FORMAT.formatToParts(date)) parts[part.type] = part.value;
  return parts.hour + ":" + parts.minute + ":" + parts.second;
}

globalThis.formatLocalTime = formatLocalTime;
globalThis.formatLocalDate = formatLocalDate;
globalThis.formatLocalClock = formatLocalClock;
