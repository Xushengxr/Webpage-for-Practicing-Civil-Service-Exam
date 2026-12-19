/* Minimal dependency-free canvas line chart with synced crosshair & dual-theme support. */
(function () {
  const group = [];
  const tip = () => document.getElementById('tip');

  function themePalette() {
    const light = document.documentElement.dataset.theme === 'light';
    return light ? {
      label: '#59636e',
      grid: '#e6ebf1',
      vgrid: '#eef2f6',
      legend: '#1f2328',
      crosshair: 'rgba(31,35,40,0.38)',
    } : {
      label: '#8b949e',
      grid: '#263042',
      vgrid: '#1f2736',
      legend: '#c9d1d9',
      crosshair: 'rgba(230,237,243,0.45)',
    };
  }

  function niceStep(range, n) {
    const raw = range / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }

  class LineChart {
    constructor(canvas, opt = {}) {
      if (!canvas) return;
      this.c = canvas; this.opt = opt; this.h = +canvas.getAttribute('height') || 220;
      this.data = null; this.hover = -1;
      this.base = document.createElement('canvas');
      group.push(this);
      canvas.addEventListener('mousemove', e => this.onMove(e));
      canvas.addEventListener('mouseleave', () => {
        group.forEach(g => g.setHover(-1));
        if (tip()) tip().style.display = 'none';
      });
      new ResizeObserver(() => this.render()).observe(canvas);
    }
    set(d) { this.data = d; this.render(); }
    get pad() { return { l: 64, r: 16, t: 12, b: 24 }; }
    scales() {
      const d = this.data, p = this.pad, W = this.W, H = this.h, n = d.x.length;
      let lo = Infinity, hi = -Infinity;
      for (const s of d.series) {
        for (const v of s.data) {
          if (v != null && isFinite(v) && (!d.log || v > 0)) {
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
      }
      if (d.yMin != null) lo = d.yMin;
      if (d.yMax != null) hi = d.yMax;
      if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
      if (lo === hi) { lo -= 1; hi += 1; }
      const tf = d.log ? Math.log10 : (v => v);
      let a = tf(lo), b = tf(hi);
      const padY = (b - a) * 0.05;
      if (d.yMin == null) a -= padY;
      if (d.yMax == null) b += padY;
      this.sx = i => p.l + (n <= 1 ? 0 : i / (n - 1)) * (W - p.l - p.r);
      this.sy = v => p.t + (1 - (tf(v) - a) / (b - a)) * (H - p.t - p.b);
      this.ya = a; this.yb = b;
    }
    render() {
      if (!this.c) return;
      const c = this.c, dpr = window.devicePixelRatio || 1;
      this.W = c.clientWidth || 600;
      for (const cv of [c, this.base]) { cv.width = this.W * dpr; cv.height = this.h * dpr; }
      c.style.height = this.h + 'px';
      if (!this.data || !this.data.x?.length) return;
      const g = this.base.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawBase(g);
      this.paint();
    }
    drawBase(g) {
      const d = this.data, p = this.pad, W = this.W, H = this.h, n = d.x.length;
      const pal = themePalette();
      this.scales();
      g.clearRect(0, 0, W, H);
      g.font = '11px -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
      g.fillStyle = pal.label;
      g.strokeStyle = pal.grid;
      g.lineWidth = 1;
      const fmt = d.yFmt || (v => v.toFixed(2));
      const ticks = [];
      if (d.log) {
        const lo = Math.pow(10, this.ya), hi = Math.pow(10, this.yb);
        const span = this.yb - this.ya;
        const ms = span < 1 ? [1, 1.5, 2, 3, 4, 5, 6, 8] : span < 2.5 ? [1, 2, 5] : [1];
        for (let e = Math.floor(this.ya); e <= Math.ceil(this.yb); e++) {
          for (const m of ms) {
            const v = m * Math.pow(10, e);
            if (v >= lo && v <= hi) ticks.push(v);
          }
        }
      } else {
        const st = niceStep(this.yb - this.ya, 4);
        for (let v = Math.ceil(this.ya / st) * st; v <= this.yb + 1e-12; v += st) ticks.push(+v.toPrecision(12));
      }
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (const v of ticks) {
        const y = this.sy(v);
        g.beginPath(); g.moveTo(p.l, y + .5); g.lineTo(W - p.r, y + .5); g.stroke();
        g.fillText(fmt(v), p.l - 6, y);
      }
      g.textAlign = 'center';
      g.textBaseline = 'top';
      let lastY = '', lastX = -1e9;
      const years = [];
      if (d.daily || n <= 260) {
        const spacing = Math.max(1, Math.ceil((n - 1) / Math.max(1, Math.floor((W - p.l - p.r) / 82))));
        for (let i = 0; i < n; i += spacing) years.push([i, n <= 90 ? d.x[i].slice(5) : d.x[i].slice(0, 7)]);
      } else {
        for (let i = 0; i < n; i++) {
          const y = d.x[i].slice(0, 4);
          if (y !== lastY) { years.push([i, y]); lastY = y; }
        }
      }
      const every = Math.max(1, Math.ceil(years.length / Math.max(2, (W - p.l) / 58)));
      years.forEach(([i, y], k) => {
        if (k % every) return;
        const x = this.sx(i);
        if (x - lastX < 34) return;
        lastX = x;
        g.strokeStyle = pal.vgrid;
        g.beginPath(); g.moveTo(x + .5, p.t); g.lineTo(x + .5, H - p.b); g.stroke();
        g.fillText(y, x, H - p.b + 5);
      });
      g.save();
      g.beginPath(); g.rect(p.l, p.t, W - p.l - p.r, H - p.t - p.b); g.clip();
      for (const s of d.series) {
        if (s.colors) {
          const y0 = this.sy(d.yMin != null ? d.yMin : 0);
          let i = 0;
          while (i < n) {
            const col = s.colors[i];
            let j = i;
            g.beginPath(); g.moveTo(this.sx(i), y0);
            while (j < n && s.colors[j] === col) {
              const v = s.data[j] ?? 0;
              g.lineTo(this.sx(j), this.sy(v));
              if (j + 1 < n) g.lineTo(this.sx(j + 1), this.sy(v));
              j++;
            }
            g.lineTo(this.sx(Math.min(j, n - 1)), y0);
            g.closePath();
            g.fillStyle = col;
            g.globalAlpha = 0.55;
            g.fill();
            g.globalAlpha = 1;
            i = j;
          }
          continue;
        }
        g.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const v = s.data[i];
          if (v == null || (d.log && v <= 0)) { started = false; continue; }
          const x = this.sx(i), y = this.sy(v);
          started ? g.lineTo(x, y) : g.moveTo(x, y);
          started = true;
        }
        if (s.fill) {
          const y0 = this.sy(s.fillBase ?? 0);
          g.lineTo(this.sx(n - 1), y0);
          g.lineTo(this.sx(0), y0);
          g.closePath();
          g.fillStyle = s.fill;
          g.fill();
          if (s.color) {
            g.beginPath();
            let st = false;
            for (let i = 0; i < n; i++) {
              const v = s.data[i];
              if (v == null) { st = false; continue; }
              const x = this.sx(i), y = this.sy(v);
              st ? g.lineTo(x, y) : g.moveTo(x, y);
              st = true;
            }
            g.strokeStyle = s.color;
            g.lineWidth = 1.25;
            g.stroke();
          }
        } else {
          g.strokeStyle = s.color;
          g.lineWidth = s.width || 1.75;
          g.setLineDash(s.dash || []);
          g.stroke();
          g.setLineDash([]);
        }
      }
      g.restore();
      if (d.legend !== false) {
        let x = p.l + 8;
        g.textAlign = 'left';
        g.textBaseline = 'top';
        for (const s of d.series) {
          if (!s.label) continue;
          g.fillStyle = s.color || s.fill;
          g.fillRect(x, p.t + 5, 12, 3);
          g.fillStyle = pal.legend;
          g.fillText(s.label, x + 16, p.t);
          x += 28 + g.measureText(s.label).width;
        }
      }
    }
    paint() {
      const c = this.c, dpr = window.devicePixelRatio || 1, g = c.getContext('2d');
      const pal = themePalette();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(this.base, 0, 0);
      if (this.hover < 0 || !this.data || this.hover >= this.data.x.length) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = this.sx(this.hover), p = this.pad;
      g.strokeStyle = pal.crosshair;
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x + .5, p.t); g.lineTo(x + .5, this.h - p.b); g.stroke();
      for (const s of this.data.series) {
        if (s.colors) continue;
        const v = s.data[this.hover];
        if (v == null || (this.data.log && v <= 0)) continue;
        g.fillStyle = s.color || '#2f81f7';
        g.beginPath(); g.arc(x, this.sy(v), 3.5, 0, 7); g.fill();
      }
    }
    setHover(i) { this.hover = i; this.paint(); }
    onMove(e) {
      if (!this.data || !this.data.x?.length) return;
      const r = this.c.getBoundingClientRect(), p = this.pad, n = this.data.x.length;
      const f = (e.clientX - r.left - p.l) / Math.max(1, this.W - p.l - p.r);
      const i = Math.max(0, Math.min(n - 1, Math.round(f * (n - 1))));
      const date = this.data.x[i];
      group.forEach(g => {
        if (!g.data || g.opt.group !== this.opt.group) return;
        g.setHover(g.data.x === this.data.x ? i : g.data.x.indexOf(date));
      });
      const t = tip();
      if (!t) return;
      t.innerHTML = this.opt.tooltip ? this.opt.tooltip(i, date) : date;
      t.style.display = 'block';
      const tw = t.offsetWidth;
      let lx = e.clientX + 14;
      if (lx + tw > window.innerWidth - 8) lx = e.clientX - tw - 14;
      t.style.left = Math.max(8, lx) + 'px';
      t.style.top = Math.max(8, e.clientY + 14) + 'px';
    }
  }

  document.addEventListener('b21h:theme-change', () => group.forEach(g => g.render()));
  window.LineChart = LineChart;
})();
