(function () {
  "use strict";

  const DB = window.DayLedgerDB;
  const Charts = window.DayLedgerCharts;

  const CURRENCY_META = {
    INR: { symbol: "₹", locale: "en-IN", decimals: 0 },
    USD: { symbol: "$", locale: "en-US", decimals: 2 },
    EUR: { symbol: "€", locale: "de-DE", decimals: 2 },
    GBP: { symbol: "£", locale: "en-GB", decimals: 2 },
    JPY: { symbol: "¥", locale: "ja-JP", decimals: 0 },
    AED: { symbol: "AED ", locale: "en-AE", decimals: 2 },
    CAD: { symbol: "C$", locale: "en-CA", decimals: 2 },
    AUD: { symbol: "A$", locale: "en-AU", decimals: 2 }
  };

  const today = new Date();
  const state = {
    activeTab: "home",
    transactions: [],
    settings: { ...DB.DEFAULT_SETTINGS },
    viewMonth: new Date(today.getFullYear(), today.getMonth(), 1),
    selectedDate: DB.toLocalDateStr(today),
    homeSearch: "",
    homeTypeFilter: "all",
    // Charts state
    chartsRange: "month",
    customStart: DB.toLocalDateStr(new Date(today.getFullYear(), today.getMonth(), 1)),
    customEnd: DB.toLocalDateStr(today),
    barMode: "daily",
    pieStyle: "pie",
    pieTxType: "expense",
    selectedBarIdx: -1,
    selectedPieIdx: -1,
    barHitboxes: [],
    pieMeta: [],
    barSeries: [],
    pieSlices: [],
    // Modal state
    modalType: "expense",
    modalCategory: "food",
    editingId: null,
    // Install prompt
    deferredPrompt: null,
    confirmAction: null
  };

  const $ = (id) => document.getElementById(id);

  /* ==================== HELPERS ==================== */

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getCurrencyMeta() {
    return CURRENCY_META[state.settings.currency] || CURRENCY_META.INR;
  }

  function fmtMoney(amount, forceDecimals) {
    const meta = getCurrencyMeta();
    const num = Number(amount) || 0;
    const isWhole = Math.abs(num - Math.round(num)) < 0.005;
    const digits = forceDecimals != null ? forceDecimals : isWhole ? 0 : Math.min(2, Math.max(0, meta.decimals === 0 ? 2 : meta.decimals));
    try {
      return (
        meta.symbol +
        num.toLocaleString(meta.locale, {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits
        })
      );
    } catch {
      return `${meta.symbol}${num.toFixed(digits)}`;
    }
  }

  function fmtCompact(amount) {
    const meta = getCurrencyMeta();
    return `${meta.symbol}${Charts.shortNum(Number(amount) || 0)}`;
  }

  function parseDate(dateStr) {
    const [y, m, d] = String(dateStr).split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function fmtMonthYear(date) {
    return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }

  function fmtDayHeading(dateStr) {
    const todayStr = DB.toLocalDateStr(new Date());
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yestStr = DB.toLocalDateStr(yest);
    const d = parseDate(dateStr);
    const base = d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });
    if (dateStr === todayStr) return `Today · ${base}`;
    if (dateStr === yestStr) return `Yesterday · ${base}`;
    if (d.getFullYear() !== new Date().getFullYear()) return `${base} ${d.getFullYear()}`;
    return base;
  }

  function getMonthRange(dateObj) {
    const start = new Date(dateObj.getFullYear(), dateObj.getMonth(), 1);
    const end = new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0);
    return {
      start: DB.toLocalDateStr(start),
      end: DB.toLocalDateStr(end),
      daysInMonth: end.getDate()
    };
  }

  function getCategories(type) {
    const base = type === "income" ? DB.DEFAULT_INCOME_CATEGORIES : DB.DEFAULT_EXPENSE_CATEGORIES;
    const custom = (state.settings.customCategories || []).filter((c) => c.type === type);
    return [...base, ...custom];
  }

  function getCategoriesMap() {
    const map = {};
    for (const c of [...getCategories("expense"), ...getCategories("income")]) {
      map[c.id] = c;
    }
    return map;
  }

  function vibrate(ms = 10) {
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch {}
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function openConfirm(title, message, onConfirm, confirmLabel = "Confirm") {
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    $("btnConfirmOk").textContent = confirmLabel;
    state.confirmAction = onConfirm;
    $("confirmBackdrop").hidden = false;
  }

  function closeConfirm() {
    $("confirmBackdrop").hidden = true;
    state.confirmAction = null;
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === "dark" || theme === "light") {
      root.setAttribute("data-theme", theme);
    } else {
      root.removeAttribute("data-theme");
    }
    const isDark =
      theme === "dark" ||
      (theme === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    $("metaThemeColor").setAttribute("content", isDark ? "#0c1413" : "#0f766e");
  }

  /* ==================== NAVIGATION ==================== */

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-view").forEach((el) => {
      el.classList.toggle("active", el.id === `view-${tab}`);
    });
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    $("fabAdd").style.display = tab === "settings" ? "none" : "flex";
    renderActiveTab();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderActiveTab() {
    if (state.activeTab === "home") renderHome();
    else if (state.activeTab === "charts") renderCharts();
    else if (state.activeTab === "daily") renderDaily();
    else if (state.activeTab === "settings") renderSettings();
  }

  function renderAll() {
    renderHome();
    if (state.activeTab === "charts") renderCharts();
    if (state.activeTab === "daily") renderDaily();
    if (state.activeTab === "settings") renderSettings();
  }

  /* ==================== HOME TAB ==================== */

  function renderHome() {
    const { start, end } = getMonthRange(state.viewMonth);
    $("homeMonthLabel").textContent = fmtMonthYear(state.viewMonth);
    $("headerSubtitle").textContent = `${fmtMonthYear(state.viewMonth)} · Offline Ready`;

    const monthTxs = state.transactions.filter((t) => t.date >= start && t.date <= end);
    let totalInc = 0;
    let totalExp = 0;
    const daysSet = new Set();
    for (const t of monthTxs) {
      daysSet.add(t.date);
      if (t.type === "income") totalInc += t.amount;
      else totalExp += t.amount;
    }

    $("heroBalance").textContent = fmtMoney(totalInc - totalExp);
    $("heroIncome").textContent = fmtMoney(totalInc);
    $("heroExpense").textContent = fmtMoney(totalExp);
    $("heroDaysCount").textContent = `${daysSet.size} day${daysSet.size === 1 ? "" : "s"} logged`;

    // Budget bar
    const mBudget = Number(state.settings.monthlyBudget) || 0;
    const bar = $("heroBudgetBar");
    bar.classList.remove("warn", "danger");
    if (mBudget > 0) {
      const pct = Math.round((totalExp / mBudget) * 100);
      $("heroBudgetText").textContent =
        pct > 100
          ? `Over budget by ${fmtMoney(totalExp - mBudget)}`
          : `${fmtMoney(mBudget - totalExp)} left of ${fmtMoney(mBudget)}`;
      $("heroBudgetPct").textContent = `${pct}%`;
      bar.style.width = `${Math.min(100, pct)}%`;
      if (pct >= 100) bar.classList.add("danger");
      else if (pct >= 75) bar.classList.add("warn");
    } else {
      $("heroBudgetText").textContent = "Set a monthly budget in Settings";
      $("heroBudgetPct").textContent = "";
      bar.style.width = "0%";
    }

    // Show onboarding card if completely empty
    $("onboardingCard").hidden = state.transactions.length > 0;

    // Mini 7-day bar chart (last 7 days ending today)
    const now = new Date();
    const last7 = [];
    const dailyTotals = {};
    for (const t of state.transactions) {
      if (t.type === "expense") dailyTotals[t.date] = (dailyTotals[t.date] || 0) + t.amount;
    }
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const ds = DB.toLocalDateStr(d);
      last7.push({
        label: d.toLocaleDateString("en-US", { weekday: "narrow" }),
        value: dailyTotals[ds] || 0,
        date: ds
      });
    }
    Charts.drawBarChart($("homeMiniBarCanvas"), {
      data: last7,
      compact: true,
      goalLine: Number(state.settings.dailyBudget) || 0,
      emptyText: "Add data"
    });

    // Mini pie chart (this viewMonth expenses by category)
    const catMap = getCategoriesMap();
    const catTotals = {};
    for (const t of monthTxs) {
      if (t.type === "expense") catTotals[t.category] = (catTotals[t.category] || 0) + t.amount;
    }
    const pieSlices = Object.entries(catTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([cid, val]) => {
        const c = catMap[cid] || { name: cid, color: "#64748b", icon: "📦" };
        return { id: cid, label: c.name, value: val, color: c.color };
      });
    Charts.drawPieChart($("homeMiniPieCanvas"), {
      slices: pieSlices,
      donut: true,
      compact: true
    });

    // Quick 7-day strip
    const stripHtml = [];
    const todayStr = DB.toLocalDateStr(now);
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const ds = DB.toLocalDateStr(d);
      const spent = dailyTotals[ds] || 0;
      const dow = d.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2);
      stripHtml.push(`
        <button class="day-pill ${ds === todayStr ? "today" : ""}" type="button" data-open-day="${ds}">
          <span class="dow">${dow}</span>
          <span class="dom tabular">${d.getDate()}</span>
          <span class="damt tabular ${spent <= 0 ? "zero" : ""}">${spent > 0 ? Charts.shortNum(spent) : "—"}</span>
        </button>
      `);
    }
    $("homeDayStrip").innerHTML = stripHtml.join("");

    // Filtered transaction list grouped by date
    const q = state.homeSearch.trim().toLowerCase();
    const typeF = state.homeTypeFilter;
    const filtered = monthTxs.filter((t) => {
      if (typeF !== "all" && t.type !== typeF) return false;
      if (q) {
        const cat = catMap[t.category];
        const hay = `${t.note} ${t.paymentMethod} ${t.date} ${cat ? cat.name : t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $("homeTxCount").textContent = `${filtered.length} entr${filtered.length === 1 ? "y" : "ies"}`;
    const listEl = $("homeTxList");
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="card empty-state">
          <span class="empty-emoji">📒</span>
          ${monthTxs.length ? "No matching entries found." : `No entries for ${fmtMonthYear(state.viewMonth)}. Tap <b>+</b> to add one.`}
        </div>
      `;
      return;
    }

    const groups = new Map();
    for (const t of filtered) {
      if (!groups.has(t.date)) groups.set(t.date, []);
      groups.get(t.date).push(t);
    }

    const groupHtml = [];
    for (const [dateStr, items] of groups.entries()) {
      let dInc = 0;
      let dExp = 0;
      for (const it of items) {
        if (it.type === "income") dInc += it.amount;
        else dExp += it.amount;
      }
      groupHtml.push(`
        <div class="tx-day-group">
          <div class="tx-day-header">
            <span>${escapeHtml(fmtDayHeading(dateStr))}</span>
            <span class="tx-day-subtotal tabular">
              ${dInc > 0 ? `<span class="inc">+${fmtMoney(dInc)}</span>` : ""}
              ${dExp > 0 ? `<span class="exp">-${fmtMoney(dExp)}</span>` : ""}
            </span>
          </div>
          ${items.map((t) => renderTxRow(t, catMap)).join("")}
        </div>
      `);
    }
    listEl.innerHTML = groupHtml.join("");
  }

  function renderTxRow(t, catMap) {
    const c = catMap[t.category] || { name: t.category, icon: "📦", color: "#64748b" };
    const title = t.note ? t.note : c.name;
    const subParts = [c.name, t.paymentMethod, t.time].filter(Boolean);
    const sign = t.type === "income" ? "+" : "-";
    return `
      <button class="tx-row" type="button" data-edit-tx="${escapeHtml(t.id)}">
        <span class="tx-cat-icon" style="background:${c.color}22">${escapeHtml(c.icon)}</span>
        <span class="tx-meta">
          <span class="tx-title">${escapeHtml(title)}</span>
          <span class="tx-sub">${escapeHtml(subParts.join(" · "))}</span>
        </span>
        <span class="tx-amount tabular ${t.type}">${sign}${fmtMoney(t.amount)}</span>
      </button>
    `;
  }

  /* ==================== CHARTS TAB ==================== */

  function getChartsDateRange() {
    const now = new Date();
    if (state.chartsRange === "7d") {
      const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      return { start: DB.toLocalDateStr(s), end: DB.toLocalDateStr(now), label: "Last 7 Days" };
    }
    if (state.chartsRange === "30d") {
      const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      return { start: DB.toLocalDateStr(s), end: DB.toLocalDateStr(now), label: "Last 30 Days" };
    }
    if (state.chartsRange === "month") {
      const r = getMonthRange(state.viewMonth);
      return { start: r.start, end: r.end, label: fmtMonthYear(state.viewMonth) };
    }
    if (state.chartsRange === "prevMonth") {
      const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const r = getMonthRange(pm);
      return { start: r.start, end: r.end, label: fmtMonthYear(pm) };
    }
    if (state.chartsRange === "custom") {
      const s = state.customStart <= state.customEnd ? state.customStart : state.customEnd;
      const e = state.customStart <= state.customEnd ? state.customEnd : state.customStart;
      return { start: s, end: e, label: `${s} → ${e}` };
    }
    // all time
    if (!state.transactions.length) {
      const t = DB.toLocalDateStr(now);
      return { start: t, end: t, label: "All Time" };
    }
    let minD = state.transactions[0].date;
    let maxD = state.transactions[0].date;
    for (const tx of state.transactions) {
      if (tx.date < minD) minD = tx.date;
      if (tx.date > maxD) maxD = tx.date;
    }
    return { start: minD, end: maxD, label: "All Time" };
  }

  function listDatesInRange(startStr, endStr, maxDays = 92) {
    const out = [];
    const s = parseDate(startStr);
    const e = parseDate(endStr);
    const cur = new Date(s);
    while (cur <= e && out.length < maxDays) {
      out.push(DB.toLocalDateStr(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  function renderCharts() {
    const range = getChartsDateRange();
    $("chartsRangeSubtitle").textContent = range.label;
    $("customRangeBox").hidden = state.chartsRange !== "custom";
    $("customStartDate").value = state.customStart;
    $("customEndDate").value = state.customEnd;

    const rangeTxs = state.transactions.filter((t) => t.date >= range.start && t.date <= range.end);
    const catMap = getCategoriesMap();

    // Daily aggregations
    const expByDay = {};
    const incByDay = {};
    let totalExp = 0;
    let totalInc = 0;

    for (const t of rangeTxs) {
      if (t.type === "expense") {
        expByDay[t.date] = (expByDay[t.date] || 0) + t.amount;
        totalExp += t.amount;
      } else {
        incByDay[t.date] = (incByDay[t.date] || 0) + t.amount;
        totalInc += t.amount;
      }
    }

    const activeDays = Object.keys(expByDay).length || 1;
    let peakDay = null;
    let peakVal = 0;
    for (const [d, v] of Object.entries(expByDay)) {
      if (v > peakVal) { peakVal = v; peakDay = d; }
    }

    $("insightTotalSpent").textContent = fmtMoney(totalExp);
    $("insightDailyAvg").textContent = fmtMoney(totalExp > 0 ? totalExp / activeDays : 0);
    $("insightPeakDay").textContent = peakDay ? `${parseDate(peakDay).getDate()} ${parseDate(peakDay).toLocaleDateString("en-US", { month: "short" })} (${Charts.shortNum(peakVal)})` : "—";

    // ---- BAR CHART ----
    let barData = [];
    let grouped = false;
    let goalLine = 0;
    let minWrapWidth = 0;
    let legendHtml = "";

    if (state.barMode === "daily") {
      const allDates = listDatesInRange(range.start, range.end, 62);
      const datesToShow = allDates.length ? allDates : Object.keys(expByDay).sort();
      barData = datesToShow.map((ds) => {
        const d = parseDate(ds);
        const lbl = datesToShow.length <= 7
          ? d.toLocaleDateString("en-US", { weekday: "short" })
          : String(d.getDate());
        return {
          label: lbl,
          value: expByDay[ds] || 0,
          date: ds,
          meta: d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
        };
      });
      goalLine = Number(state.settings.dailyBudget) || 0;
      if (barData.length > 12) minWrapWidth = barData.length * 36;
      $("barChartSubtitle").textContent = "Day-wise expenses (tap bar to inspect)";
      legendHtml = `
        <span><i class="legend-dot" style="background:var(--primary)"></i>Within limit</span>
        ${goalLine > 0 ? `<span><i class="legend-dot" style="background:var(--expense)"></i>Over ${fmtMoney(goalLine)} limit</span>` : ""}
      `;
    } else if (state.barMode === "category") {
      const catTotals = {};
      for (const t of rangeTxs) {
        if (t.type === "expense") catTotals[t.category] = (catTotals[t.category] || 0) + t.amount;
      }
      barData = Object.entries(catTotals)
        .sort((a, b) => b[1] - a[1])
        .map(([cid, val]) => {
          const c = catMap[cid] || { name: cid, color: "#64748b", icon: "📦" };
          return {
            label: c.name,
            value: val,
            color: c.color,
            categoryId: cid,
            meta: `${c.icon} ${c.name}`
          };
        });
      if (barData.length > 6) minWrapWidth = barData.length * 62;
      $("barChartSubtitle").textContent = "Category spending comparison";
      legendHtml = `<span>Sorted highest to lowest</span>`;
    } else {
      // Income vs Expense grouped
      grouped = true;
      const monthKeys = new Set([...Object.keys(expByDay), ...Object.keys(incByDay)]);
      if (monthKeys.size <= 12) {
        const days = listDatesInRange(range.start, range.end, 31).filter((d) => (expByDay[d] || 0) > 0 || (incByDay[d] || 0) > 0);
        const targetDays = days.length ? days : listDatesInRange(range.start, range.end, 7);
        barData = targetDays.map((ds) => {
          const d = parseDate(ds);
          return {
            label: `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "short" })}`,
            value: incByDay[ds] || 0,
            value2: expByDay[ds] || 0,
            date: ds,
            meta: d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
          };
        });
      } else {
        // Group by month for larger ranges
        const byMonth = {};
        for (const t of rangeTxs) {
          const ym = t.date.slice(0, 7);
          if (!byMonth[ym]) byMonth[ym] = { inc: 0, exp: 0 };
          if (t.type === "income") byMonth[ym].inc += t.amount;
          else byMonth[ym].exp += t.amount;
        }
        barData = Object.entries(byMonth)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([ym, obj]) => {
            const [y, m] = ym.split("-").map(Number);
            const lbl = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
            return { label: lbl, value: obj.inc, value2: obj.exp, meta: lbl };
          });
      }
      if (barData.length > 6) minWrapWidth = barData.length * 64;
      $("barChartSubtitle").textContent = "Income vs Expenses side-by-side";
      legendHtml = `
        <span><i class="legend-dot" style="background:var(--income)"></i>Income (${fmtMoney(totalInc)})</span>
        <span><i class="legend-dot" style="background:var(--expense)"></i>Expense (${fmtMoney(totalExp)})</span>
      `;
    }

    state.barSeries = barData;
    if (state.selectedBarIdx >= barData.length) state.selectedBarIdx = -1;

    const wrapEl = $("barCanvasWrap");
    wrapEl.style.width = minWrapWidth > 0 ? `${Math.max(minWrapWidth, wrapEl.parentElement.clientWidth)}px` : "100%";

    state.barHitboxes = Charts.drawBarChart($("mainBarCanvas"), {
      data: barData,
      grouped,
      goalLine,
      selectedIndex: state.selectedBarIdx,
      emptyText: "No data for this range"
    });
    $("barLegendInline").innerHTML = legendHtml;
    updateBarTooltip();

    // ---- PIE / DONUT CHART ----
    const pieTotals = {};
    const pieCounts = {};
    let pieGrandTotal = 0;
    for (const t of rangeTxs) {
      if (t.type !== state.pieTxType) continue;
      pieTotals[t.category] = (pieTotals[t.category] || 0) + t.amount;
      pieCounts[t.category] = (pieCounts[t.category] || 0) + 1;
      pieGrandTotal += t.amount;
    }

    const pieSlices = Object.entries(pieTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([cid, val]) => {
        const c = catMap[cid] || { name: cid, icon: "📦", color: "#64748b" };
        return {
          id: cid,
          label: c.name,
          icon: c.icon,
          color: c.color,
          value: val,
          count: pieCounts[cid] || 0
        };
      });

    state.pieSlices = pieSlices;
    if (state.selectedPieIdx >= pieSlices.length) state.selectedPieIdx = -1;

    $("pieChartSubtitle").textContent =
      state.pieTxType === "expense"
        ? "Expense distribution by category"
        : "Income sources by category";

    state.pieMeta = Charts.drawPieChart($("mainPieCanvas"), {
      slices: pieSlices,
      donut: state.pieStyle === "donut",
      selectedIndex: state.selectedPieIdx,
      centerTitle: state.pieTxType === "expense" ? "Total Spent" : "Total Income",
      centerValue: fmtCompact(pieGrandTotal),
      emptyText: `No ${state.pieTxType} data in range`
    });
    updatePieTooltip(pieGrandTotal);

    // Legend breakdown list
    const legendEl = $("pieLegendList");
    if (!pieSlices.length) {
      legendEl.innerHTML = `<p class="empty-state" style="padding:10px 0">Add some ${state.pieTxType}s to see the category breakdown.</p>`;
    } else {
      legendEl.innerHTML = pieSlices
        .map((s, idx) => {
          const pct = pieGrandTotal > 0 ? (s.value / pieGrandTotal) * 100 : 0;
          return `
            <button type="button" class="cat-break-item ${idx === state.selectedPieIdx ? "active" : ""}" data-pie-idx="${idx}">
              <div class="cat-break-top">
                <span class="cat-break-name">
                  <span class="cat-swatch" style="background:${s.color}"></span>
                  <span>${escapeHtml(s.icon)} ${escapeHtml(s.label)}</span>
                  <span class="muted-count">(${s.count})</span>
                </span>
                <span class="tabular"><strong>${fmtMoney(s.value)}</strong> · ${pct.toFixed(1)}%</span>
              </div>
              <div class="cat-break-bar">
                <div class="cat-break-bar-fill" style="width:${pct.toFixed(1)}%; background:${s.color}"></div>
              </div>
            </button>
          `;
        })
        .join("");
    }
  }

  function updateBarTooltip() {
    const lbl = $("barTooltipLabel");
    const btn = $("barJumpDayBtn");
    const item = state.barSeries[state.selectedBarIdx];
    if (!item) {
      lbl.textContent = "Tap any bar above to see exact details";
      btn.hidden = true;
      return;
    }
    if (state.barMode === "compare") {
      lbl.innerHTML = `<strong>${escapeHtml(item.meta)}</strong> — In: <span style="color:var(--income)">${fmtMoney(item.value)}</span> · Out: <span style="color:var(--expense)">${fmtMoney(item.value2)}</span>`;
    } else {
      lbl.innerHTML = `<strong>${escapeHtml(item.meta)}</strong> — <span class="tabular">${fmtMoney(item.value)}</span>`;
    }
    if (item.date) {
      btn.hidden = false;
      btn.dataset.jumpDate = item.date;
    } else {
      btn.hidden = true;
    }
  }

  function updatePieTooltip(total) {
    const lbl = $("pieTooltipLabel");
    const val = $("pieTooltipValue");
    const s = state.pieSlices[state.selectedPieIdx];
    if (!s) {
      lbl.textContent = "Tap a slice or category row below";
      val.textContent = total > 0 ? fmtMoney(total) : "";
      return;
    }
    const pct = total > 0 ? ((s.value / total) * 100).toFixed(1) : "0";
    lbl.innerHTML = `${escapeHtml(s.icon)} <strong>${escapeHtml(s.label)}</strong> · ${s.count} entr${s.count === 1 ? "y" : "ies"} (${pct}%)`;
    val.textContent = fmtMoney(s.value);
  }

  /* ==================== DAILY CALENDAR TAB ==================== */

  function renderDaily() {
    const { start, end, daysInMonth } = getMonthRange(state.viewMonth);
    $("calMonthLabel").textContent = fmtMonthYear(state.viewMonth);

    const monthTxs = state.transactions.filter((t) => t.date >= start && t.date <= end);
    const expByDay = {};
    const incByDay = {};
    for (const t of monthTxs) {
      if (t.type === "expense") expByDay[t.date] = (expByDay[t.date] || 0) + t.amount;
      else incByDay[t.date] = (incByDay[t.date] || 0) + t.amount;
    }

    const dailyGoal = Number(state.settings.dailyBudget) || 0;
    const maxDayExp = Math.max(1, ...Object.values(expByDay));
    const firstWeekday = new Date(state.viewMonth.getFullYear(), state.viewMonth.getMonth(), 1).getDay();
    const todayStr = DB.toLocalDateStr(new Date());

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push(`<div class="cal-cell empty"></div>`);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const ds = `${state.viewMonth.getFullYear()}-${String(state.viewMonth.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const spent = expByDay[ds] || 0;
      let heat = "";
      if (spent > 0) {
        if (dailyGoal > 0) {
          if (spent > dailyGoal) heat = "heat-3";
          else if (spent >= dailyGoal * 0.55) heat = "heat-2";
          else heat = "heat-1";
        } else {
          const ratio = spent / maxDayExp;
          if (ratio >= 0.72) heat = "heat-3";
          else if (ratio >= 0.35) heat = "heat-2";
          else heat = "heat-1";
        }
      }
      const cls = ["cal-cell", heat, ds === todayStr ? "today" : "", ds === state.selectedDate ? "selected" : ""].filter(Boolean).join(" ");
      cells.push(`
        <button type="button" class="${cls}" data-select-date="${ds}">
          <span class="cal-num tabular">${day}</span>
          ${spent > 0 ? `<span class="cal-amt tabular">${Charts.shortNum(spent)}</span>` : ""}
        </button>
      `);
    }
    $("calendarGrid").innerHTML = cells.join("");

    // Selected day detail panel
    const selDate = state.selectedDate;
    const dObj = parseDate(selDate);
    $("selectedDayTitle").textContent = dObj.toLocaleDateString("en-US", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });
    const dayTxs = state.transactions.filter((t) => t.date === selDate);
    const dExp = dayTxs.filter((t) => t.type === "expense").reduce((a, t) => a + t.amount, 0);
    const dInc = dayTxs.filter((t) => t.type === "income").reduce((a, t) => a + t.amount, 0);

    $("selectedDaySubtitle").textContent = `${dayTxs.length} entr${dayTxs.length === 1 ? "y" : "ies"} stored for this day`;
    $("selectedDayExpense").textContent = fmtMoney(dExp);
    $("selectedDayIncome").textContent = fmtMoney(dInc);
    $("selectedDayNet").textContent = `${dInc - dExp >= 0 ? "+" : "-"}${fmtMoney(Math.abs(dInc - dExp))}`;

    const dBudgetBox = $("selectedDayBudgetBox");
    if (dailyGoal > 0) {
      dBudgetBox.hidden = false;
      const pct = Math.round((dExp / dailyGoal) * 100);
      $("selectedDayBudgetText").textContent =
        pct > 100
          ? `Over daily limit by ${fmtMoney(dExp - dailyGoal)}`
          : `${fmtMoney(dailyGoal - dExp)} left of ${fmtMoney(dailyGoal)} limit`;
      $("selectedDayBudgetPct").textContent = `${pct}%`;
      const fill = $("selectedDayBudgetBar");
      fill.style.width = `${Math.min(100, pct)}%`;
      fill.classList.remove("warn", "danger");
      if (pct >= 100) fill.classList.add("danger");
      else if (pct >= 75) fill.classList.add("warn");
    } else {
      dBudgetBox.hidden = true;
    }

    const catMap = getCategoriesMap();
    const listEl = $("selectedDayTxList");
    if (!dayTxs.length) {
      listEl.innerHTML = `<div class="empty-state"><span class="empty-emoji">🗓️</span>No expenses or income logged on this day.</div>`;
    } else {
      listEl.innerHTML = dayTxs.map((t) => renderTxRow(t, catMap)).join("");
    }
  }

  /* ==================== SETTINGS TAB ==================== */

  function renderSettings() {
    $("settingCurrency").value = state.settings.currency || "INR";
    $("settingMonthlyBudget").value = state.settings.monthlyBudget || "";
    $("settingDailyBudget").value = state.settings.dailyBudget || "";
    $("settingTheme").value = state.settings.theme || "system";

    const uniqueDays = new Set(state.transactions.map((t) => t.date)).size;
    $("storageStatsText").textContent = `${DB.getEngine()} · ${state.transactions.length} entries across ${uniqueDays} day${uniqueDays === 1 ? "" : "s"}`;

    const custom = state.settings.customCategories || [];
    const builtIn = DB.DEFAULT_EXPENSE_CATEGORIES.map(
      (c) => `<span class="cat-manage-chip">${escapeHtml(c.icon)} ${escapeHtml(c.name)}</span>`
    );
    const customChips = custom.map(
      (c) => `<span class="cat-manage-chip">${escapeHtml(c.icon)} ${escapeHtml(c.name)} <button type="button" data-del-cat="${escapeHtml(c.id)}" aria-label="Remove ${escapeHtml(c.name)}">×</button></span>`
    );
    $("settingsCategoriesList").innerHTML = [...builtIn, ...customChips].join("");

    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    if (isStandalone) {
      $("installStatusText").textContent = "Installed as standalone app ✓";
      $("btnInstallSettings").hidden = true;
      $("btnInstallHeader").hidden = true;
    } else if (state.deferredPrompt) {
      $("installStatusText").textContent = "Ready to install on your phone!";
      $("btnInstallSettings").hidden = false;
      $("btnInstallHeader").hidden = false;
    }
  }

  /* ==================== TRANSACTION MODAL ==================== */

  function renderModalCategories() {
    const cats = getCategories(state.modalType);
    if (!cats.some((c) => c.id === state.modalCategory)) {
      state.modalCategory = cats[0].id;
    }
    $("txCategoryPicker").innerHTML = cats
      .map(
        (c) => `
          <button type="button" class="cat-opt ${c.id === state.modalCategory ? "active" : ""}" data-pick-cat="${escapeHtml(c.id)}">
            <span class="cat-emoji">${escapeHtml(c.icon)}</span>
            <span>${escapeHtml(c.name)}</span>
          </button>
        `
      )
      .join("");
  }

  function openTxModal(opts = {}) {
    const { tx = null, defaultDate = null, defaultType = "expense" } = opts;
    state.editingId = tx ? tx.id : null;
    state.modalType = tx ? tx.type : defaultType;
    state.modalCategory = tx ? tx.category : state.modalType === "income" ? "salary" : "food";

    $("txModalTitle").textContent = tx
      ? `Edit ${tx.type === "income" ? "Income" : "Expense"}`
      : "Add Entry";
    $("txId").value = tx ? tx.id : "";
    $("txCurrencySymbol").textContent = getCurrencyMeta().symbol.trim();
    $("txAmount").value = tx ? tx.amount : "";
    $("txDate").value = tx ? tx.date : defaultDate || DB.toLocalDateStr(new Date());
    $("txTime").value = tx ? tx.time : DB.toLocalTimeStr(new Date());
    $("txPayment").value = tx ? tx.paymentMethod : "UPI";
    $("txNote").value = tx ? tx.note : "";
    $("btnDeleteTx").hidden = !tx;

    document.querySelectorAll(".type-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.txType === state.modalType);
    });
    renderModalCategories();

    $("txModalBackdrop").hidden = false;
    setTimeout(() => $("txAmount").focus(), 120);
  }

  function closeTxModal() {
    $("txModalBackdrop").hidden = true;
    state.editingId = null;
  }

  async function refreshTransactions() {
    state.transactions = await DB.getAllTransactions();
    renderAll();
  }

  /* ==================== DOWNLOAD HELPER ==================== */

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ==================== EVENT WIRING ==================== */

  function bindEvents() {
    // Bottom nav
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        vibrate(6);
        switchTab(btn.dataset.tab);
      });
    });

    // Quick tab jump links
    document.addEventListener("click", (e) => {
      const goTab = e.target.closest("[data-go-tab]");
      if (goTab) {
        switchTab(goTab.dataset.goTab);
        return;
      }

      const openDay = e.target.closest("[data-open-day]");
      if (openDay) {
        const ds = openDay.dataset.openDay;
        state.selectedDate = ds;
        const d = parseDate(ds);
        state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
        switchTab("daily");
        return;
      }

      const selectDate = e.target.closest("[data-select-date]");
      if (selectDate) {
        vibrate(6);
        state.selectedDate = selectDate.dataset.selectDate;
        renderDaily();
        return;
      }

      const editTx = e.target.closest("[data-edit-tx]");
      if (editTx) {
        const tx = state.transactions.find((t) => t.id === editTx.dataset.editTx);
        if (tx) openTxModal({ tx });
        return;
      }

      const pickCat = e.target.closest("[data-pick-cat]");
      if (pickCat) {
        state.modalCategory = pickCat.dataset.pickCat;
        renderModalCategories();
        return;
      }

      const pieRow = e.target.closest("[data-pie-idx]");
      if (pieRow) {
        const idx = Number(pieRow.dataset.pieIdx);
        state.selectedPieIdx = state.selectedPieIdx === idx ? -1 : idx;
        renderCharts();
        return;
      }

      const delCat = e.target.closest("[data-del-cat]");
      if (delCat) {
        const cid = delCat.dataset.delCat;
        const next = (state.settings.customCategories || []).filter((c) => c.id !== cid);
        DB.saveSettings({ customCategories: next }).then((merged) => {
          state.settings = merged;
          renderAll();
          showToast("Category removed");
        });
      }
    });

    // Month switchers
    const shiftMonth = (delta) => {
      state.viewMonth = new Date(state.viewMonth.getFullYear(), state.viewMonth.getMonth() + delta, 1);
      renderAll();
    };
    $("homePrevMonth").addEventListener("click", () => shiftMonth(-1));
    $("homeNextMonth").addEventListener("click", () => shiftMonth(1));
    $("calPrevMonth").addEventListener("click", () => shiftMonth(-1));
    $("calNextMonth").addEventListener("click", () => shiftMonth(1));

    const resetCurrentMonth = () => {
      const n = new Date();
      state.viewMonth = new Date(n.getFullYear(), n.getMonth(), 1);
      state.selectedDate = DB.toLocalDateStr(n);
      renderAll();
    };
    $("homeMonthLabel").addEventListener("click", resetCurrentMonth);
    $("calMonthLabel").addEventListener("click", resetCurrentMonth);
    $("btnJumpToday").addEventListener("click", resetCurrentMonth);

    // Search & filter
    $("homeSearchInput").addEventListener("input", (e) => {
      state.homeSearch = e.target.value;
      renderHome();
    });
    $("homeTypeFilter").addEventListener("change", (e) => {
      state.homeTypeFilter = e.target.value;
      renderHome();
    });

    // Charts range chips
    $("chartsRangeChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-range]");
      if (!chip) return;
      state.chartsRange = chip.dataset.range;
      state.selectedBarIdx = -1;
      state.selectedPieIdx = -1;
      document.querySelectorAll("#chartsRangeChips .chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderCharts();
    });

    $("btnApplyCustomRange").addEventListener("click", () => {
      state.customStart = $("customStartDate").value || state.customStart;
      state.customEnd = $("customEndDate").value || state.customEnd;
      state.selectedBarIdx = -1;
      state.selectedPieIdx = -1;
      renderCharts();
    });

    // Bar mode segment
    $("barModeSegment").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-bar-mode]");
      if (!btn) return;
      state.barMode = btn.dataset.barMode;
      state.selectedBarIdx = -1;
      document.querySelectorAll("#barModeSegment .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderCharts();
    });

    // Pie style segment
    $("pieStyleSegment").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pie-style]");
      if (!btn) return;
      state.pieStyle = btn.dataset.pieStyle;
      document.querySelectorAll("#pieStyleSegment .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderCharts();
    });

    // Pie transaction type toggle
    document.querySelectorAll("[data-pie-tx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.pieTxType = btn.dataset.pieTx;
        state.selectedPieIdx = -1;
        document.querySelectorAll("[data-pie-tx]").forEach((b) => b.classList.toggle("active", b === btn));
        renderCharts();
      });
    });

    // Interactive bar canvas tap
    $("mainBarCanvas").addEventListener("click", (e) => {
      const rect = e.target.getBoundingClientRect();
      const idx = Charts.hitTestBar(state.barHitboxes, e.clientX - rect.left, e.clientY - rect.top);
      if (idx >= 0) {
        vibrate(6);
        state.selectedBarIdx = state.selectedBarIdx === idx ? -1 : idx;
        renderCharts();
      }
    });

    $("barJumpDayBtn").addEventListener("click", () => {
      const ds = $("barJumpDayBtn").dataset.jumpDate;
      if (!ds) return;
      const d = parseDate(ds);
      state.selectedDate = ds;
      state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      switchTab("daily");
    });

    // Interactive pie canvas tap
    $("mainPieCanvas").addEventListener("click", (e) => {
      const rect = e.target.getBoundingClientRect();
      const idx = Charts.hitTestPie(state.pieMeta, e.clientX - rect.left, e.clientY - rect.top);
      if (idx >= 0) {
        vibrate(6);
        state.selectedPieIdx = state.selectedPieIdx === idx ? -1 : idx;
        renderCharts();
      }
    });

    // FAB & Add for selected day
    $("fabAdd").addEventListener("click", () => {
      vibrate(8);
      openTxModal({ defaultDate: state.activeTab === "daily" ? state.selectedDate : DB.toLocalDateStr(new Date()) });
    });
    $("btnAddForSelectedDay").addEventListener("click", () => {
      openTxModal({ defaultDate: state.selectedDate });
    });

    // Modal controls
    $("btnCloseTxModal").addEventListener("click", closeTxModal);
    $("txModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("txModalBackdrop")) closeTxModal();
    });

    document.querySelectorAll(".type-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.modalType = btn.dataset.txType;
        state.modalCategory = state.modalType === "income" ? "salary" : "food";
        $("txModalTitle").textContent = state.editingId
          ? `Edit ${state.modalType === "income" ? "Income" : "Expense"}`
          : `Add ${state.modalType === "income" ? "Income" : "Expense"}`;
        document.querySelectorAll(".type-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderModalCategories();
      });
    });

    $("txForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = parseFloat($("txAmount").value);
      if (!amount || amount <= 0) {
        showToast("Enter a valid amount");
        return;
      }
      const payload = {
        type: state.modalType,
        amount,
        category: state.modalCategory,
        date: $("txDate").value || DB.toLocalDateStr(new Date()),
        time: $("txTime").value || DB.toLocalTimeStr(new Date()),
        paymentMethod: $("txPayment").value,
        note: $("txNote").value.trim()
      };

      if (state.editingId) {
        await DB.updateTransaction(state.editingId, payload);
        showToast("Entry updated");
      } else {
        await DB.addTransaction(payload);
        const d = parseDate(payload.date);
        state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
        state.selectedDate = payload.date;
        showToast(`${payload.type === "income" ? "Income" : "Expense"} saved`);
      }
      vibrate(12);
      closeTxModal();
      await refreshTransactions();
    });

    $("btnDeleteTx").addEventListener("click", () => {
      if (!state.editingId) return;
      const idToDelete = state.editingId;
      openConfirm("Delete entry?", "This will permanently remove this transaction from your day-wise log.", async () => {
        await DB.deleteTransaction(idToDelete);
        closeTxModal();
        showToast("Entry deleted");
        await refreshTransactions();
      }, "Delete");
    });

    // Confirmation dialog
    $("btnConfirmCancel").addEventListener("click", closeConfirm);
    $("confirmBackdrop").addEventListener("click", (e) => {
      if (e.target === $("confirmBackdrop")) closeConfirm();
    });
    $("btnConfirmOk").addEventListener("click", async () => {
      const fn = state.confirmAction;
      closeConfirm();
      if (typeof fn === "function") await fn();
    });

    // Theme header toggle
    $("btnThemeToggle").addEventListener("click", async () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const sysDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      const next = cur ? (cur === "dark" ? "light" : "dark") : (sysDark ? "light" : "dark");
      applyTheme(next);
      state.settings = await DB.saveSettings({ theme: next });
      renderAll();
    });

    // Settings save
    $("btnSaveSettings").addEventListener("click", async () => {
      const next = {
        currency: $("settingCurrency").value,
        monthlyBudget: Math.max(0, Number($("settingMonthlyBudget").value) || 0),
        dailyBudget: Math.max(0, Number($("settingDailyBudget").value) || 0),
        theme: $("settingTheme").value
      };
      state.settings = await DB.saveSettings(next);
      applyTheme(next.theme);
      renderAll();
      showToast("Preferences saved");
    });

    // Add custom category
    $("addCategoryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("newCatName").value.trim();
      if (!name) return;
      const icon = $("newCatEmoji").value.trim() || "🏷️";
      const custom = [...(state.settings.customCategories || [])];
      const id = `custom_${name.toLowerCase().replace(/[^a-z0-9]/g, "")}_${Date.now().toString(36).slice(-3)}`;
      const color = DB.EXTRA_COLORS[custom.length % DB.EXTRA_COLORS.length];
      custom.push({ id, name, icon, color, type: "expense" });
      state.settings = await DB.saveSettings({ customCategories: custom });
      $("newCatName").value = "";
      $("newCatEmoji").value = "";
      renderSettings();
      showToast(`Added "${name}" category`);
    });

    // Sample data buttons
    const loadSample = async () => {
      const count = await DB.seedSampleData(new Date());
      await refreshTransactions();
      showToast(`Loaded ${count} sample day-wise entries`);
    };
    $("btnLoadSampleHome").addEventListener("click", loadSample);
    $("btnLoadSampleSettings").addEventListener("click", loadSample);

    // Export CSV
    $("btnExportCSV").addEventListener("click", async () => {
      const csv = await DB.buildCSV(getCategoriesMap());
      downloadBlob(csv, `dayledger-expenses-${DB.toLocalDateStr(new Date())}.csv`, "text/csv;charset=utf-8");
      showToast("CSV exported");
    });

    // Export JSON Backup
    $("btnExportJSON").addEventListener("click", async () => {
      const data = await DB.exportBackup();
      downloadBlob(JSON.stringify(data, null, 2), `dayledger-backup-${DB.toLocalDateStr(new Date())}.json`, "application/json");
      showToast("Backup JSON saved");
    });

    // Import JSON Backup
    $("btnImportJSON").addEventListener("click", () => $("importFileInput").click());
    $("importFileInput").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const count = await DB.importBackup(json);
        state.settings = await DB.getSettings();
        applyTheme(state.settings.theme);
        await refreshTransactions();
        showToast(`Restored ${count} entries`);
      } catch (err) {
        showToast("Invalid backup JSON file");
      } finally {
        e.target.value = "";
      }
    });

    // Clear all data
    $("btnClearAll").addEventListener("click", () => {
      openConfirm(
        "Clear all data?",
        "Every stored expense and income entry will be deleted from this device. Export a backup first if you want to keep a copy.",
        async () => {
          await DB.clearAllTransactions();
          await refreshTransactions();
          showToast("All entries cleared");
        },
        "Clear All"
      );
    });

    // PWA Install prompt handlers
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      $("btnInstallHeader").hidden = false;
      $("btnInstallSettings").hidden = false;
      $("installStatusText").textContent = "Ready to install on your phone!";
    });

    window.addEventListener("appinstalled", () => {
      state.deferredPrompt = null;
      $("btnInstallHeader").hidden = true;
      $("btnInstallSettings").hidden = true;
      $("installStatusText").textContent = "Installed on this device ✓";
      showToast("DayLedger installed!");
    });

    const triggerInstall = async () => {
      if (!state.deferredPrompt) {
        switchTab("settings");
        showToast("Use Chrome ⋮ → Install app");
        return;
      }
      state.deferredPrompt.prompt();
      const res = await state.deferredPrompt.userChoice;
      if (res.outcome === "accepted") {
        state.deferredPrompt = null;
        $("btnInstallHeader").hidden = true;
        $("btnInstallSettings").hidden = true;
      }
    };
    $("btnInstallHeader").addEventListener("click", triggerInstall);
    $("btnInstallSettings").addEventListener("click", triggerInstall);

    // Resize handling for crisp charts
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.activeTab === "home") renderHome();
        else if (state.activeTab === "charts") renderCharts();
      }, 120);
    });

    // React to system theme changes
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if (state.settings.theme === "system") {
          applyTheme("system");
          renderAll();
        }
      });
    }
  }

  /* ==================== INIT ==================== */

  async function init() {
    await DB.init();
    state.settings = await DB.getSettings();
    applyTheme(state.settings.theme);
    state.transactions = await DB.getAllTransactions();

    bindEvents();

    // Register Service Worker for offline Android PWA support
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }

    // Handle shortcut URL query params (?tab=charts or ?action=add)
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab && ["home", "charts", "daily", "settings"].includes(tab)) {
      switchTab(tab);
    } else {
      renderHome();
    }
    if (params.get("action") === "add") {
      openTxModal();
    }
  }

  init();
})();
