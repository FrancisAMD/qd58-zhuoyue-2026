/* Live public data report. Polls the aggregate /api/report endpoint while the
   tab is visible, reveals ranking rows on scroll and animates value changes.
   Every dynamic string is inserted with textContent / createTextNode. */
(() => {
  "use strict";

  const API = document.documentElement.dataset.reportApi || "https://api.58er.eon21.space/api/report";
  const POLL_MS = 60000;
  const REVEAL_STEP_MS = 26;
  const REVEAL_MAX_STEPS = 10;
  const KNOWN_GRADES = ["大一", "大二", "大三"];

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const prefersReducedMotion = () => !!reducedMotion?.matches;
  let pinyinCollator;
  try {
    pinyinCollator = new Intl.Collator("zh-CN-u-co-pinyin");
  } catch {
    pinyinCollator = new Intl.Collator("zh-CN");
  }

  // Tie-break equal headcounts like the exported roster: Latin names first,
  // then pinyin order, with 重庆 read as "chong" placed at the end of the Z group.
  function universitySortClass(name) {
    if (/^重庆/.test(name)) return 2;
    if (/^[A-Za-z]/.test(name)) return 0;
    return 1;
  }

  function compareUniversityNames(a, b) {
    const classDiff = universitySortClass(a) - universitySortClass(b);
    return classDiff || pinyinCollator.compare(a, b);
  }

  const $ = id => document.getElementById(id);
  const els = {
    root: $("reportRoot"),
    live: $("reportLive"),
    liveLabel: $("reportLiveLabel"),
    updatedAt: $("reportUpdatedAt"),
    refresh: $("reportRefresh"),
    error: $("reportError"),
    errorText: $("reportErrorText"),
    retry: $("reportRetry"),
    registered: $("reportRegistered"),
    lead: $("reportLead"),
    accounts: $("reportAccounts"),
    consented: $("reportConsented"),
    universities: $("reportUniversities"),
    regions: $("reportRegions"),
    gradeTotal: $("reportGradeTotal"),
    gradeBar: $("reportGradeBar"),
    gradeLegend: $("reportGradeLegend"),
    rankNote: $("reportRankingNote"),
    rankLoading: $("reportRankLoading"),
    rankList: $("reportRankList")
  };
  if (!els.root || !els.rankList) return;

  const state = {
    data: null,
    signature: "",
    fetchedAt: 0,
    loading: false,
    requestSeq: 0,
    revealed: new Set(),
    pollTimer: 0,
    revealObserver: null,
    liveFlashTimer: 0
  };

  function formatNumber(value) {
    return Math.round(Number(value) || 0).toLocaleString("zh-CN");
  }

  function formatClock(date) {
    return [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(value => String(value).padStart(2, "0"))
      .join(":");
  }

  function makeSpan(className, text) {
    const span = document.createElement("span");
    if (className) span.className = className;
    span.textContent = text;
    return span;
  }

  function bumpElement(element) {
    if (!element || prefersReducedMotion()) return;
    element.classList.remove("is-bumped");
    void element.offsetWidth;
    element.classList.add("is-bumped");
  }

  function setLiveState(mode, label, timeText) {
    els.live.dataset.state = mode;
    els.liveLabel.textContent = label;
    els.updatedAt.textContent = timeText || "";
  }

  function flashLiveTime() {
    if (prefersReducedMotion()) return;
    window.clearTimeout(state.liveFlashTimer);
    els.live.classList.remove("is-refreshed");
    void els.live.offsetWidth;
    els.live.classList.add("is-refreshed");
    state.liveFlashTimer = window.setTimeout(() => els.live.classList.remove("is-refreshed"), 1100);
  }

  function showError(message) {
    els.errorText.textContent = message;
    els.error.hidden = false;
  }

  function hideError() {
    els.error.hidden = true;
  }

  function setBusy(isLoading) {
    els.refresh.disabled = isLoading;
    els.refresh.classList.toggle("is-loading", isLoading);
    els.root.setAttribute("aria-busy", String(isLoading && !state.data));
  }

  function easeOutCubic(progress) {
    return 1 - Math.pow(1 - progress, 3);
  }

  function animateNumber(element, from, to, options = {}) {
    if (!element) return;
    const duration = Number(options.duration) || 0;
    const start = Number(from) || 0;
    const target = Number(to) || 0;
    if (element._reportFrame) {
      cancelAnimationFrame(element._reportFrame);
      element._reportFrame = 0;
    }
    if (duration <= 0 || start === target || prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      element.textContent = formatNumber(target);
      return;
    }
    element.textContent = formatNumber(start);
    const startedAt = performance.now();
    const tick = now => {
      const progress = Math.min(1, (now - startedAt) / duration);
      element.textContent = formatNumber(Math.round(start + (target - start) * easeOutCubic(progress)));
      if (progress < 1) {
        element._reportFrame = requestAnimationFrame(tick);
      } else {
        element._reportFrame = 0;
        element.textContent = formatNumber(target);
      }
    };
    element._reportFrame = requestAnimationFrame(tick);
  }

  function paintNumber(element, from, to, options) {
    const changed = Math.round(Number(from) || 0) !== Math.round(Number(to) || 0);
    if (options?.bump && changed) bumpElement(element);
    animateNumber(element, from, to, options);
  }

  function asCount(value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
  }

  function normalizeReport(raw) {
    if (!raw || typeof raw !== "object") throw new Error("report_invalid");
    const totalAccounts = asCount(raw.totalAccounts);
    const completedRegistrations = asCount(raw.completedRegistrations);
    const consentedProfiles = asCount(raw.consentedProfiles);
    const regionCount = asCount(raw.regionCount);
    if ([totalAccounts, completedRegistrations, consentedProfiles, regionCount].some(value => value === null)) {
      throw new Error("report_invalid_totals");
    }
    const universityRanking = (Array.isArray(raw.universityRanking) ? raw.universityRanking : [])
      .map(item => {
        const count = asCount(item?.count);
        return {
          name: String(item?.name || "").trim(),
          category: String(item?.category || ""),
          count: count === null ? 0 : count
        };
      })
      .filter(item => item.name && item.count > 0)
      .sort((a, b) => b.count - a.count || compareUniversityNames(a.name, b.name));
    const gradeMap = new Map();
    for (const item of Array.isArray(raw.gradeBreakdown) ? raw.gradeBreakdown : []) {
      const grade = String(item?.grade || "").trim();
      const count = asCount(item?.count);
      if (!grade || !count) continue;
      gradeMap.set(grade, (gradeMap.get(grade) || 0) + count);
    }
    const gradeBreakdown = [...gradeMap.entries()]
      .map(([grade, count]) => ({ grade, count }))
      .sort((a, b) => b.count - a.count || pinyinCollator.compare(a.grade, b.grade));
    return {
      generatedAt: String(raw.generatedAt || ""),
      totalAccounts,
      completedRegistrations,
      consentedProfiles,
      universityCount: universityRanking.length,
      regionCount,
      gradeBreakdown,
      universityRanking
    };
  }

  async function fetchReport() {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), 12000) : 0;
    try {
      const response = await fetch(API, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "omit",
        signal: controller?.signal
      });
      if (!response.ok) throw new Error("report_http_" + response.status);
      return normalizeReport(await response.json());
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId);
    }
  }

  function reportSignature(data) {
    return JSON.stringify([
      data.totalAccounts,
      data.completedRegistrations,
      data.consentedProfiles,
      data.regionCount,
      data.gradeBreakdown.map(item => [item.grade, item.count]),
      data.universityRanking.map(item => [item.name, item.count])
    ]);
  }

  function renderLead(data) {
    const rate = data.totalAccounts > 0 ? (data.completedRegistrations / data.totalAccounts) * 100 : 0;
    els.lead.replaceChildren(
      document.createTextNode("从 "),
      makeSpan("", `${formatNumber(data.universityCount)} 所高校`),
      document.createTextNode("、"),
      makeSpan("report-accent", `${formatNumber(data.regionCount)} 个地区`),
      document.createTextNode("汇合。报名账号共 "),
      makeSpan("", formatNumber(data.totalAccounts)),
      document.createTextNode(" 个，其中 "),
      makeSpan("", formatNumber(data.completedRegistrations)),
      document.createTextNode(" 人已完成高校登记并同意资料展示，完成率 "),
      makeSpan("", `${rate.toFixed(1)}%`),
      document.createTextNode("。")
    );
    // Emphasised figures use the same weight as the previous report's <b> marks.
    els.lead.querySelectorAll("span").forEach(span => {
      if (!span.classList.contains("report-accent")) span.classList.add("report-lead-strong");
    });
  }

  function buildGradeParts(gradeBreakdown) {
    const remaining = new Map(gradeBreakdown.map(item => [item.grade, item.count]));
    const parts = [];
    for (const grade of KNOWN_GRADES) {
      const count = remaining.get(grade) || 0;
      remaining.delete(grade);
      if (count > 0) {
        parts.push({ label: grade, count, detail: `${grade} ${formatNumber(count)}`, className: `seg-${parts.length}` });
      }
    }
    const otherEntries = [...remaining.entries()].filter(([, count]) => count > 0);
    const otherTotal = otherEntries.reduce((sum, [, count]) => sum + count, 0);
    if (otherTotal > 0) {
      parts.push({
        label: "其他",
        count: otherTotal,
        detail: otherEntries.map(([grade, count]) => `${grade} ${formatNumber(count)}`).join(" · "),
        className: `seg-${Math.min(parts.length, 3)}`
      });
    }
    return parts;
  }

  function renderGrades(parts) {
    const total = parts.reduce((sum, part) => sum + part.count, 0);
    els.gradeTotal.textContent = total ? `共 ${formatNumber(total)} 人` : "暂无数据";
    els.gradeBar.replaceChildren();
    els.gradeLegend.replaceChildren();
    els.gradeBar.setAttribute(
      "aria-label",
      parts.length ? "年级构成：" + parts.map(part => `${part.label} ${part.count} 人`).join("，") : "暂无年级数据"
    );
    for (const part of parts) {
      const segment = document.createElement("span");
      segment.className = `report-grade-seg ${part.className}`;
      segment.title = `${part.label}：${part.detail}`;
      els.gradeBar.append(segment);
    }
    for (const part of parts) {
      const item = document.createElement("span");
      const dot = document.createElement("i");
      dot.className = part.className;
      dot.setAttribute("aria-hidden", "true");
      const label = document.createTextNode(`${part.label} `);
      const count = document.createElement("b");
      count.textContent = formatNumber(part.count);
      item.append(dot, label, count);
      if (part.label === "其他") {
        item.classList.add("report-grade-other");
        item.title = part.detail;
      }
      els.gradeLegend.append(item);
    }
    requestAnimationFrame(() => {
      [...els.gradeBar.children].forEach((segment, index) => {
        segment.style.width = total ? `${(parts[index].count / total) * 100}%` : "0%";
      });
    });
  }

  function ensureRevealObserver() {
    if (state.revealObserver || prefersReducedMotion() || !("IntersectionObserver" in window)) return state.revealObserver;
    state.revealObserver = new IntersectionObserver(entries => {
      const entering = entries
        .filter(entry => entry.isIntersecting)
        .sort((a, b) => Number(a.target.dataset.rank) - Number(b.target.dataset.rank));
      entering.forEach((entry, order) => {
        const row = entry.target;
        const delay = Math.min(order, REVEAL_MAX_STEPS) * REVEAL_STEP_MS;
        row.style.setProperty("--row-delay", `${delay}ms`);
        row.classList.add("is-visible");
        state.revealed.add(row.dataset.name);
        state.revealObserver?.unobserve(row);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -2% 0px" });
    return state.revealObserver;
  }

  function buildRankRow(item, rank, maxCount, options) {
    const row = document.createElement("li");
    row.className = "report-rank-row";
    row.dataset.name = item.name;
    row.dataset.rank = String(rank);
    if (rank <= 3) row.classList.add("is-top");
    if (item.name.length > 14 && /[A-Za-z]/.test(item.name)) row.classList.add("is-long");
    if (options.instant) row.classList.add("is-visible", "is-instant");
    if (options.updatedNames?.has(item.name)) row.classList.add("is-updated");

    const rankEl = document.createElement("span");
    rankEl.className = rank <= 3 ? "report-rank-badge" : "report-rank-index";
    rankEl.textContent = String(rank).padStart(2, "0");

    const nameEl = document.createElement("span");
    nameEl.className = "report-rank-uni";
    nameEl.textContent = item.name;
    nameEl.title = item.name;

    const barWrap = document.createElement("span");
    barWrap.className = "report-rank-bar";
    barWrap.setAttribute("aria-hidden", "true");
    const bar = document.createElement("i");
    const width = maxCount > 0 ? Math.max(3, (item.count / maxCount) * 100) : 3;
    bar.style.setProperty("--bar", `${width.toFixed(2)}%`);
    barWrap.append(bar);

    const countEl = document.createElement("span");
    countEl.className = "report-rank-count";
    countEl.textContent = formatNumber(item.count);

    row.append(rankEl, nameEl, barWrap, countEl);
    return row;
  }

  function renderRanking(data, updatedNames) {
    const maxCount = data.universityRanking[0]?.count || 1;
    const noMotion = prefersReducedMotion();
    const observer = noMotion ? null : ensureRevealObserver();
    observer?.disconnect();
    const fragment = document.createDocumentFragment();
    const pending = [];
    data.universityRanking.forEach((item, index) => {
      const alreadyRevealed = state.revealed.has(item.name);
      const instant = noMotion || !observer || alreadyRevealed;
      const row = buildRankRow(item, index + 1, maxCount, { instant, updatedNames });
      fragment.append(row);
      if (instant) state.revealed.add(item.name);
      else pending.push(row);
    });
    els.rankList.replaceChildren(fragment);
    if (observer) pending.forEach(row => observer.observe(row));

    els.rankNote.replaceChildren(
      document.createTextNode("按人数倒序排列 · 同人数按拼音排序 · 共 "),
      makeSpan("report-note-count", formatNumber(data.universityRanking.length)),
      document.createTextNode(" 所高校")
    );
  }

  function applyReport(data, { isInitial, previous }) {
    const previousTotals = previous ? {
      registered: previous.completedRegistrations,
      accounts: previous.totalAccounts,
      consented: previous.consentedProfiles,
      universities: previous.universityCount,
      regions: previous.regionCount
    } : { registered: 0, accounts: 0, consented: 0, universities: 0, regions: 0 };
    const bump = !isInitial;
    const heroDuration = isInitial ? 1000 : 850;

    els.registered.classList.remove("is-loading");
    paintNumber(els.registered, previousTotals.registered, data.completedRegistrations, { duration: heroDuration, bump });
    paintNumber(els.accounts, previousTotals.accounts, data.totalAccounts, { duration: 820, bump });
    paintNumber(els.consented, previousTotals.consented, data.consentedProfiles, { duration: 820, bump });
    paintNumber(els.universities, previousTotals.universities, data.universityCount, { duration: 820, bump });
    paintNumber(els.regions, previousTotals.regions, data.regionCount, { duration: 820, bump });

    renderLead(data);
    renderGrades(buildGradeParts(data.gradeBreakdown));

    const updatedNames = new Set();
    if (!isInitial && previous) {
      const previousCounts = new Map(previous.universityRanking.map(item => [item.name, item.count]));
      const previousRanks = new Map(previous.universityRanking.map((item, index) => [item.name, index]));
      data.universityRanking.forEach((item, index) => {
        if (previousCounts.get(item.name) !== item.count || previousRanks.get(item.name) !== index) {
          updatedNames.add(item.name);
        }
      });
    }
    renderRanking(data, updatedNames);
    const hasRanking = data.universityRanking.length > 0;
    els.rankLoading.hidden = hasRanking;
    els.rankLoading.textContent = "暂无高校登记记录";
    els.rankList.hidden = !hasRanking;
  }

  function revealAllRemaining() {
    els.rankList.querySelectorAll(".report-rank-row:not(.is-visible)").forEach(row => {
      row.style.removeProperty("--row-delay");
      row.classList.add("is-visible", "is-instant");
      state.revealed.add(row.dataset.name);
    });
    state.revealObserver?.disconnect();
    state.revealObserver = null;
  }

  async function load() {
    if (state.loading) return;
    state.loading = true;
    const requestSeq = ++state.requestSeq;
    setBusy(true);
    if (!state.data) setLiveState("loading", "正在同步", "");

    let report;
    try {
      report = await fetchReport();
    } catch (error) {
      if (requestSeq !== state.requestSeq) return;
      state.loading = false;
      setBusy(false);
      console.error("Report refresh failed", error?.message || error);
      if (state.data) {
        setLiveState("error", "更新失败", state.fetchedAt ? `上次同步 ${formatClock(new Date(state.fetchedAt))}` : "");
        showError("数据更新失败，当前显示的是上次同步的结果。");
      } else {
        setLiveState("error", "连接失败", "");
        showError("数据暂时无法获取，请稍后重试。");
        els.lead.textContent = "暂未取得报名与高校分布数据。";
        els.gradeTotal.textContent = "暂无数据";
        els.rankLoading.hidden = false;
        els.rankLoading.textContent = "高校人数榜暂时无法加载";
        els.registered.classList.remove("is-loading");
      }
      return;
    }
    if (requestSeq !== state.requestSeq) return;

    const isInitial = !state.data;
    const previous = state.data;
    const nextSignature = reportSignature(report);
    const changed = isInitial || nextSignature !== state.signature;
    state.loading = false;
    state.data = report;
    state.signature = nextSignature;
    state.fetchedAt = Date.now();
    setBusy(false);

    if (changed) applyReport(report, { isInitial, previous });
    hideError();
    setLiveState("live", "实时更新", `更新于 ${formatClock(new Date(state.fetchedAt))}`);
    if (!isInitial) flashLiveTime();
  }

  els.refresh.addEventListener("click", () => load());
  els.retry.addEventListener("click", () => load());

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || state.loading) return;
    if (!state.fetchedAt || Date.now() - state.fetchedAt >= POLL_MS) load();
  });

  reducedMotion?.addEventListener?.("change", event => {
    if (!event.matches) return;
    revealAllRemaining();
  });

  state.pollTimer = window.setInterval(() => {
    if (document.visibilityState === "visible") load();
  }, POLL_MS);

  load();
})();
