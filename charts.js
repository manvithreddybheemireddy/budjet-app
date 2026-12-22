(function (global) {
  "use strict";

  function cssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  function setupCanvas(canvas) {
    const parent = canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : canvas.getBoundingClientRect();
    const w = Math.max(10, Math.round(rect.width));
    const h = Math.max(10, Math.round(rect.height));
    const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function shortNum(v) {
    if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
    return `${Math.round(v)}`;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (h <= 0 || w <= 0) return;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawEmptyState(ctx, w, h, text) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cssVar("--text-muted", "#64748b");
    ctx.font = "600 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2);
  }

  /**
   * Renders an interactive bar chart (single-series or dual grouped bars).
   * Returns an array of hitboxes for tap/click inspection.
   */
  function drawBarChart(canvas, opts) {
    const {
      data = [],            // [{ label, value, value2?, color?, date?, categoryId?, meta? }]
      grouped = false,
      goalLine = 0,
      selectedIndex = -1,
      compact = false,
      emptyText = "No expense data yet"
    } = opts || {};

    const { ctx, w, h } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    if (!data.length) {
      drawEmptyState(ctx, w, h, emptyText);
      return [];
    }

    let maxVal = 0;
    for (const d of data) {
      maxVal = Math.max(maxVal, d.value || 0, grouped ? (d.value2 || 0) : 0);
    }
    if (goalLine > 0 && !compact) maxVal = Math.max(maxVal, goalLine * 1.1);
    if (maxVal <= 0) {
      drawEmptyState(ctx, w, h, emptyText);
      return [];
    }

    // Nice upper bound
    const pow = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const niceMax = Math.ceil((maxVal * 1.12) / (pow / 2)) * (pow / 2);

    const textMuted = cssVar("--text-muted", "#64748b");
    const gridColor = cssVar("--border", "#e2e8f0");
    const primary = cssVar("--primary", "#0f766e");
    const incomeColor = cssVar("--income", "#16a34a");
    const expenseColor = cssVar("--expense", "#dc2626");
    const warnColor = cssVar("--warn", "#d97706");

    const pad = compact
      ? { top: 8, right: 4, bottom: 20, left: 4 }
      : { top: 18, right: 12, bottom: 32, left: 42 };

    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    // Grid lines & Y-axis labels
    const ticks = compact ? 0 : 4;
    ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= ticks; i++) {
      const ratio = i / (ticks || 1);
      const y = pad.top + plotH - ratio * plotH;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();

      if (!compact) {
        ctx.fillStyle = textMuted;
        ctx.fillText(shortNum(niceMax * ratio), pad.left - 7, y);
      }
    }

    // Daily goal line
    if (!compact && goalLine > 0) {
      const gy = pad.top + plotH - (goalLine / niceMax) * plotH;
      ctx.save();
      ctx.strokeStyle = warnColor;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(w - pad.right, gy);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = warnColor;
      ctx.textAlign = "right";
      ctx.font = "700 9.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(`Limit ${shortNum(goalLine)}`, w - pad.right - 2, Math.max(pad.top + 6, gy - 8));
    }

    const step = plotW / data.length;
    const hitboxes = [];
    const labelEvery = compact ? 1 : Math.max(1, Math.ceil(data.length / 10));

    data.forEach((d, i) => {
      const slotX = pad.left + i * step;
      const isSelected = i === selectedIndex;

      if (grouped) {
        const innerGap = Math.min(4, step * 0.1);
        const bw = Math.max(4, Math.min(20, (step * 0.72 - innerGap) / 2));
        const totalBW = bw * 2 + innerGap;
        const startX = slotX + (step - totalBW) / 2;

        const hInc = ((d.value || 0) / niceMax) * plotH;
        const hExp = ((d.value2 || 0) / niceMax) * plotH;

        ctx.globalAlpha = selectedIndex === -1 || isSelected ? 1 : 0.48;
        ctx.fillStyle = incomeColor;
        drawRoundedRect(ctx, startX, pad.top + plotH - hInc, bw, hInc, 4);
        ctx.fill();

        ctx.fillStyle = expenseColor;
        drawRoundedRect(ctx, startX + bw + innerGap, pad.top + plotH - hExp, bw, hExp, 4);
        ctx.fill();
        ctx.globalAlpha = 1;

        hitboxes.push({ x: slotX, y: pad.top, w: step, h: plotH + pad.bottom, index: i, item: d });
      } else {
        const bw = Math.max(6, Math.min(compact ? 18 : 34, step * 0.64));
        const x = slotX + (step - bw) / 2;
        const val = d.value || 0;
        const bh = Math.max(val > 0 ? 3 : 0, (val / niceMax) * plotH);
        const y = pad.top + plotH - bh;

        const barColor =
          d.color ||
          (goalLine > 0 && val > goalLine ? expenseColor : primary);

        if (isSelected) {
          ctx.save();
          ctx.fillStyle = primary;
          ctx.globalAlpha = 0.14;
          drawRoundedRect(ctx, slotX + 2, pad.top, step - 4, plotH, 6);
          ctx.fill();
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = primary;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          drawRoundedRect(ctx, slotX + 2.5, pad.top + 0.5, step - 5, plotH - 1, 6);
          ctx.stroke();
          ctx.restore();
        }

        if (bh > 0) {
          ctx.globalAlpha = selectedIndex === -1 || isSelected ? 1 : 0.55;
          ctx.fillStyle = barColor;
          drawRoundedRect(ctx, x, y, bw, bh, compact ? 4 : 6);
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // Value label on selected bar
        if (isSelected && !compact) {
          ctx.fillStyle = cssVar("--text", "#0f211e");
          ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          const labelY = val > 0 ? Math.max(pad.top + 12, y - 4) : pad.top + plotH - 6;
          ctx.fillText(val > 0 ? shortNum(val) : "0", x + bw / 2, labelY);
        }

        hitboxes.push({ x: slotX, y: pad.top, w: step, h: plotH + pad.bottom, index: i, item: d });
      }

      // X-axis label
      if (compact || i % labelEvery === 0 || isSelected || i === data.length - 1) {
        ctx.fillStyle = isSelected ? cssVar("--text", "#0f211e") : textMuted;
        ctx.font = `${isSelected ? "700" : "500"} ${compact ? "9.5" : "10.5"}px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const lbl = d.label.length > 8 && !compact ? `${d.label.slice(0, 7)}…` : d.label;
        ctx.fillText(lbl, slotX + step / 2, pad.top + plotH + (compact ? 5 : 8));
      }
    });

    return hitboxes;
  }

  /**
   * Renders an interactive Pie or Donut chart.
   * Returns slice angles for tap/click hit-testing.
   */
  function drawPieChart(canvas, opts) {
    const {
      slices = [],           // [{ id, label, value, color, count }]
      donut = false,
      selectedIndex = -1,
      compact = false,
      centerTitle = "Total",
      centerValue = "",
      emptyText = "No data yet"
    } = opts || {};

    const { ctx, w, h } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const total = slices.reduce((acc, s) => acc + (s.value || 0), 0);
    if (!slices.length || total <= 0) {
      drawEmptyState(ctx, w, h, compact ? "Add data" : emptyText);
      return [];
    }

    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.max(18, Math.min(w, h) / 2 - (compact ? 8 : 22));
    const innerR = donut ? outerR * 0.56 : 0;
    const bgSurface = cssVar("--surface", "#ffffff");

    let startAngle = -Math.PI / 2;
    const meta = [];

    slices.forEach((s, i) => {
      const frac = s.value / total;
      const sweep = frac * Math.PI * 2;
      const endAngle = startAngle + sweep;
      const mid = startAngle + sweep / 2;
      const isSelected = i === selectedIndex;
      const pop = !compact && isSelected ? 8 : 0;
      const ox = Math.cos(mid) * pop;
      const oy = Math.sin(mid) * pop;

      ctx.save();
      ctx.beginPath();
      if (donut) {
        ctx.arc(cx + ox, cy + oy, outerR, startAngle, endAngle);
        ctx.arc(cx + ox, cy + oy, innerR, endAngle, startAngle, true);
      } else {
        ctx.moveTo(cx + ox, cy + oy);
        ctx.arc(cx + ox, cy + oy, outerR, startAngle, endAngle);
      }
      ctx.closePath();

      ctx.globalAlpha = selectedIndex === -1 || isSelected || compact ? 1 : 0.62;
      ctx.fillStyle = s.color;
      ctx.fill();

      // Subtle crisp separator between slices
      if (slices.length > 1) {
        ctx.strokeStyle = bgSurface;
        ctx.lineWidth = compact ? 1.5 : 2;
        ctx.stroke();
      }
      ctx.restore();

      // Percentage label inside larger slices (non-compact)
      if (!compact && frac >= 0.085) {
        const labelR = donut ? (outerR + innerR) / 2 : outerR * 0.63;
        const lx = cx + ox + Math.cos(mid) * labelR;
        const ly = cy + oy + Math.sin(mid) * labelR;
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${Math.round(frac * 100)}%`, lx, ly);
      }

      meta.push({ index: i, startAngle, endAngle, cx, cy, outerR: outerR + 10, innerR, slice: s, pct: frac * 100 });
      startAngle = endAngle;
    });

    // Center summary text for Donut mode
    if (donut && !compact) {
      ctx.fillStyle = cssVar("--text-muted", "#64748b");
      ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(centerTitle, cx, cy - 3);

      ctx.fillStyle = cssVar("--text", "#0f211e");
      ctx.font = "800 16px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(centerValue, cx, cy + 2);
    }

    return meta;
  }

  function hitTestPie(meta, x, y) {
    if (!meta || !meta.length) return -1;
    const { cx, cy, outerR, innerR } = meta[0];
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > outerR || dist < innerR) return -1;

    let angle = Math.atan2(dy, dx);
    if (angle < -Math.PI / 2) angle += Math.PI * 2;
    for (const s of meta) {
      if (angle >= s.startAngle && angle <= s.endAngle) return s.index;
    }
    return -1;
  }

  function hitTestBar(hitboxes, x, y) {
    if (!hitboxes) return -1;
    for (const h of hitboxes) {
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.index;
    }
    return -1;
  }

  global.DayLedgerCharts = {
    drawBarChart,
    drawPieChart,
    hitTestPie,
    hitTestBar,
    shortNum
  };
})(window);
