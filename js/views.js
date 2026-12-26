/* 소리길 SORIGIL — 그래프 렌더러 (views.js)
 * Canvas 기반: 실시간 파형, 음정 추이(성구 영역 표시), 스펙트로그램, 스펙트럼, 원형 게이지
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});
  const { clamp, norm } = VOX.dsp;
  const V = {};
  VOX.views = V;

  const COL = {
    grid: 'rgba(120,160,220,0.10)', axis: 'rgba(150,180,230,0.55)', text: '#8fa6c9',
    blue: '#3aa0ff', sky: '#7fe3ff', cyan: '#2fd6c8', amber: '#ffb547', green: '#4cd97b', purple: '#b48cff', red: '#ff5d73',
  };
  V.COL = COL;

  /** DPR/크기 대응 캔버스 */
  V.fit = function (cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.round(cv.clientWidth * dpr)), h = Math.max(10, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; cv._resized = true; }
    cv._dpr = dpr;
    return cv.getContext('2d');
  };

  /* ---------- 파형 ---------- */
  V.drawWave = function (cv, audio, opt) {
    const ctx = V.fit(cv), W = cv.width, H = cv.height, dpr = cv._dpr;
    ctx.clearRect(0, 0, W, H);
    const secs = opt.secs || 6;
    const padL = 34 * dpr;
    const pw = W - padL;
    ctx.strokeStyle = COL.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    ctx.fillStyle = COL.text; ctx.font = `${10 * dpr}px system-ui`;
    ctx.textAlign = 'right';
    ctx.fillText(opt.normalize ? '정규화' : '1', padL - 6 * dpr, 12 * dpr);
    ctx.fillText('0', padL - 6 * dpr, H / 2 + 4 * dpr);
    ctx.fillText(opt.normalize ? '' : '-1', padL - 6 * dpr, H - 4 * dpr);
    if (!audio.wmin || !audio.binTotal) return;
    const nb = Math.min(audio.binCount, Math.round((secs * 1000) / 5));
    const have = Math.min(nb, audio.binTotal);
    let peak = 0.02;
    if (opt.normalize) {
      for (let i = 0; i < have; i++) {
        const idx = (audio.binWrite - 1 - i + audio.binCount) % audio.binCount;
        peak = Math.max(peak, Math.abs(audio.wmin[idx]), Math.abs(audio.wmax[idx]));
      }
    }
    const gain = opt.normalize ? 0.9 / peak : 1;
    const cols = Math.floor(pw);
    const binsPerCol = nb / cols;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, COL.sky); grad.addColorStop(0.5, COL.blue); grad.addColorStop(1, COL.sky);
    ctx.fillStyle = grad;
    for (let c = 0; c < cols; c++) {
      const fromEnd0 = Math.floor((cols - 1 - c) * binsPerCol);
      const fromEnd1 = Math.max(fromEnd0 + 1, Math.floor((cols - c) * binsPerCol));
      if (fromEnd0 >= have) continue;
      let mn = 1, mx = -1;
      for (let b = fromEnd0; b < Math.min(fromEnd1, have); b++) {
        const idx = (audio.binWrite - 1 - b + audio.binCount) % audio.binCount;
        if (audio.wmin[idx] < mn) mn = audio.wmin[idx];
        if (audio.wmax[idx] > mx) mx = audio.wmax[idx];
      }
      if (mx < mn) continue;
      const clip = mx >= 0.985 || mn <= -0.985;
      const y0 = H / 2 - clamp(mx * gain, -1, 1) * (H / 2 - 2);
      const y1 = H / 2 - clamp(mn * gain, -1, 1) * (H / 2 - 2);
      if (clip) { ctx.fillStyle = COL.red; ctx.fillRect(padL + c, 0, 1, H); ctx.fillStyle = grad; }
      ctx.fillRect(padL + c, y0, 1, Math.max(1, y1 - y0));
    }
  };

  /* ---------- 음정 추이 ---------- */
  /**
   * hist: [{t, midi|null, reg|null}]  zones: {p1,p2}  opt: {secs, lo, hi, target}
   */
  V.drawPitch = function (cv, hist, now, opt) {
    const ctx = V.fit(cv), W = cv.width, H = cv.height, dpr = cv._dpr;
    ctx.clearRect(0, 0, W, H);
    const secs = opt.secs || 6;
    const padL = 34 * dpr;
    const pw = W - padL;
    let lo = opt.lo, hi = opt.hi;
    if (opt.auto) {
      const ms = hist.filter((h) => h.midi != null && now - h.t < secs * 1000).map((h) => h.midi);
      if (ms.length) {
        const mn = Math.min.apply(null, ms), mx = Math.max.apply(null, ms);
        const mid = (mn + mx) / 2, span = Math.max(14, mx - mn + 6);
        lo = Math.floor(mid - span / 2); hi = Math.ceil(mid + span / 2);
      }
      opt._lo = opt._lo == null ? lo : opt._lo + (lo - opt._lo) * 0.08;
      opt._hi = opt._hi == null ? hi : opt._hi + (hi - opt._hi) * 0.08;
      lo = opt._lo; hi = opt._hi;
    }
    const y = (m) => H - ((m - lo) / (hi - lo)) * H;
    // 성구 영역 띠
    if (opt.zones) {
      const { p1, p2 } = opt.zones;
      const band = (a, b, c) => { const ya = y(b), yb = y(a); if (yb < 0 || ya > H) return; ctx.fillStyle = c; ctx.fillRect(padL, Math.max(0, ya), pw, Math.min(H, yb) - Math.max(0, ya)); };
      band(lo - 50, p1, 'rgba(58,160,255,0.07)');
      band(p1, p2, 'rgba(255,181,71,0.08)');
      band(p2, hi + 50, 'rgba(76,217,123,0.06)');
      ctx.font = `${9.5 * dpr}px system-ui`; ctx.textAlign = 'left';
      const lab = (m, txt, c) => { const yy = y(m); if (yy > 10 * dpr && yy < H - 2) { ctx.fillStyle = c; ctx.fillText(txt, padL + 4 * dpr, yy - 3 * dpr); } };
      lab(p1, '전환 구간 ▲', 'rgba(255,181,71,0.75)');
      lab(p2, '두성 영역 ▲', 'rgba(76,217,123,0.7)');
      ctx.strokeStyle = 'rgba(255,181,71,0.35)'; ctx.setLineDash([4 * dpr, 4 * dpr]);
      for (const m of [p1, p2]) { const yy = y(m); ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W, yy); ctx.stroke(); }
      ctx.setLineDash([]);
    }
    // 음 눈금
    ctx.fillStyle = COL.text; ctx.font = `${10 * dpr}px system-ui`; ctx.textAlign = 'right';
    const step = hi - lo > 30 ? 12 : hi - lo > 16 ? 5 : 2;
    for (let m = Math.ceil(lo); m <= hi; m++) {
      const isC = m % 12 === 0;
      if (!isC && (m % step !== 0)) continue;
      const yy = y(m);
      ctx.strokeStyle = isC ? 'rgba(150,180,230,0.18)' : COL.grid;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W, yy); ctx.stroke();
      if (yy > 8 * dpr && yy < H - 2) ctx.fillText(VOX.dsp.midiName(m), padL - 5 * dpr, yy + 3.5 * dpr);
    }
    // 목표 음
    if (opt.target != null) {
      const yy = y(opt.target);
      ctx.fillStyle = 'rgba(127,227,255,0.10)';
      ctx.fillRect(padL, y(opt.target + 0.5), pw, y(opt.target - 0.5) - y(opt.target + 0.5));
      ctx.strokeStyle = COL.sky; ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W, yy); ctx.stroke();
    }
    // 궤적
    const x = (t) => padL + pw - ((now - t) / (secs * 1000)) * pw;
    const regs = VOX.register.REGS;
    let prev = null;
    ctx.lineWidth = 2.6 * dpr; ctx.lineCap = 'round';
    for (const h of hist) {
      if (now - h.t > secs * 1000) { prev = null; continue; }
      if (h.midi == null) { prev = null; continue; }
      const px = x(h.t), py = y(h.midi);
      const col = h.reg != null ? regs[h.reg].color : COL.sky;
      if (prev && h.t - prev.t < 120) {
        ctx.strokeStyle = col;
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(px, py); ctx.stroke();
      } else {
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px, py, 1.6 * dpr, 0, Math.PI * 2); ctx.fill();
      }
      prev = { x: px, y: py, t: h.t };
    }
    if (prev) {
      ctx.fillStyle = '#fff'; ctx.shadowColor = COL.sky; ctx.shadowBlur = 10 * dpr;
      ctx.beginPath(); ctx.arc(prev.x, prev.y, 3.5 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
  };

  /* ---------- 스펙트로그램 (스크롤) ---------- */
  const CMAP = (() => {
    const stops = [[0, [5, 10, 24]], [0.25, [18, 40, 110]], [0.45, [30, 110, 220]], [0.62, [47, 214, 200]], [0.8, [255, 200, 80]], [1, [255, 250, 230]]];
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      let k = 0;
      while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
      const [a, ca] = stops[k], [b, cb] = stops[k + 1];
      const u = (v - a) / (b - a);
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = ca[c] + (cb[c] - ca[c]) * u;
    }
    return lut;
  })();
  V.Spectrogram = function (cv) {
    this.cv = cv; this.acc = 0; this.lastT = 0; this.col = null;
  };
  V.Spectrogram.prototype.push = function (fr, t, opt) {
    const cv = this.cv;
    const ctx = V.fit(cv), W = cv.width, H = cv.height, dpr = cv._dpr;
    const padL = 34 * dpr;
    const pw = W - padL;
    if (cv._resized) { ctx.fillStyle = '#050a18'; ctx.fillRect(0, 0, W, H); cv._resized = false; this.drawAxis(ctx, W, H, dpr, opt); }
    const secs = opt.secs || 6;
    if (!this.lastT) this.lastT = t;
    this.acc += ((t - this.lastT) / (secs * 1000)) * pw;
    this.lastT = t;
    const dx = Math.floor(this.acc);
    if (dx < 1) return;
    this.acc -= dx;
    // 왼쪽으로 밀기
    ctx.drawImage(cv, padL + dx, 0, pw - dx, H, padL, 0, pw - dx, H);
    const img = ctx.createImageData(dx, H);
    const fmax = opt.fmax || 5000;
    if (fr && fr.spec) {
      const binHz = fr.binHz, spec = fr.spec;
      for (let yy = 0; yy < H; yy++) {
        const f = ((H - 1 - yy) / (H - 1)) * fmax;
        const k = Math.min(spec.length - 1, Math.round(f / binHz));
        const db = spec[k];
        const v = Math.round(clamp((db + 95) / 75, 0, 1) * 255);
        for (let x = 0; x < dx; x++) {
          const o = (yy * dx + x) * 4;
          img.data[o] = CMAP[v * 3]; img.data[o + 1] = CMAP[v * 3 + 1]; img.data[o + 2] = CMAP[v * 3 + 2]; img.data[o + 3] = 255;
        }
      }
      if (fr.voiced && fr.f0 < fmax) {
        const yy = Math.round(H - 1 - (fr.f0 / fmax) * (H - 1));
        for (let x = 0; x < dx; x++) for (let d = -1; d <= 1; d++) {
          const row = yy + d; if (row < 0 || row >= H) continue;
          const o = (row * dx + x) * 4;
          img.data[o] = 255; img.data[o + 1] = 230; img.data[o + 2] = 120;
        }
      }
    } else {
      for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 5; img.data[i + 1] = 10; img.data[i + 2] = 24; img.data[i + 3] = 255; }
    }
    ctx.putImageData(img, W - dx, 0);
  };
  V.Spectrogram.prototype.drawAxis = function (ctx, W, H, dpr, opt) {
    const padL = 34 * dpr, fmax = opt.fmax || 5000;
    ctx.fillStyle = '#0a1426'; ctx.fillRect(0, 0, padL, H);
    ctx.fillStyle = COL.text; ctx.font = `${10 * dpr}px system-ui`; ctx.textAlign = 'right';
    const step = fmax > 6000 ? 2000 : 1000;
    for (let f = 0; f <= fmax; f += step) {
      const yy = H - (f / fmax) * H;
      ctx.fillText(f === 0 ? '0' : f / 1000 + 'k', padL - 5 * dpr, Math.min(H - 3 * dpr, Math.max(10 * dpr, yy + 3 * dpr)));
    }
  };
  V.Spectrogram.prototype.reset = function () { this.cv._resized = true; this.lastT = 0; this.acc = 0; };

  /* ---------- 스펙트럼 ---------- */
  let specSmooth = null;
  V.drawSpectrum = function (cv, fr, opt) {
    const ctx = V.fit(cv), W = cv.width, H = cv.height, dpr = cv._dpr;
    ctx.clearRect(0, 0, W, H);
    const padL = 36 * dpr, padB = 18 * dpr, padT = 8 * dpr;
    const pw = W - padL - 6 * dpr, ph = H - padB - padT;
    const fmax = 5000, dbMin = -100, dbMax = -10;
    const x = (f) => padL + (f / fmax) * pw;
    const y = (db) => padT + (1 - (clamp(db, dbMin, dbMax) - dbMin) / (dbMax - dbMin)) * ph;
    // 링 대역
    ctx.fillStyle = 'rgba(255,181,71,0.10)';
    ctx.fillRect(x(2400), padT, x(3800) - x(2400), ph);
    ctx.strokeStyle = 'rgba(255,181,71,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x(2400), padT); ctx.lineTo(x(2400), padT + ph); ctx.moveTo(x(3800), padT); ctx.lineTo(x(3800), padT + ph); ctx.stroke();
    ctx.fillStyle = 'rgba(255,200,120,0.85)'; ctx.font = `${10 * dpr}px system-ui`; ctx.textAlign = 'center';
    ctx.fillText('싱어스 포먼트 참고 대역', (x(2400) + x(3800)) / 2, padT + 11 * dpr);
    // 그리드
    ctx.strokeStyle = COL.grid; ctx.fillStyle = COL.text; ctx.textAlign = 'center';
    for (let f = 0; f <= fmax; f += 1000) {
      ctx.beginPath(); ctx.moveTo(x(f), padT); ctx.lineTo(x(f), padT + ph); ctx.stroke();
      ctx.fillText(f === 0 ? '0' : f / 1000 + 'k', x(f), H - 4 * dpr);
    }
    ctx.textAlign = 'right';
    for (let db = -90; db <= -10; db += 20) {
      ctx.beginPath(); ctx.moveTo(padL, y(db)); ctx.lineTo(padL + pw, y(db)); ctx.stroke();
      ctx.fillText(db + '', padL - 4 * dpr, y(db) + 3 * dpr);
    }
    if (!fr || !fr.spec) return;
    const spec = fr.spec, binHz = fr.binHz;
    const nb = Math.min(spec.length, Math.ceil(fmax / binHz) + 1);
    if (!specSmooth || specSmooth.length !== nb) specSmooth = new Float32Array(nb).fill(-120);
    for (let k = 0; k < nb; k++) specSmooth[k] += (spec[k] - specSmooth[k]) * (spec[k] > specSmooth[k] ? 0.6 : 0.25);
    // 채움
    ctx.beginPath(); ctx.moveTo(x(0), y(dbMin));
    for (let k = 0; k < nb; k++) ctx.lineTo(x(k * binHz), y(specSmooth[k]));
    ctx.lineTo(x((nb - 1) * binHz), y(dbMin)); ctx.closePath();
    const g = ctx.createLinearGradient(0, padT, 0, padT + ph);
    g.addColorStop(0, 'rgba(58,160,255,0.55)'); g.addColorStop(1, 'rgba(58,160,255,0.03)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = COL.sky; ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    for (let k = 0; k < nb; k++) { const px = x(k * binHz), py = y(specSmooth[k]); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.stroke();
    // LPC 포락선 + 포먼트
    if (fr.voiced && fr.lpc && fr.lpc.a) {
      const freqs = [];
      for (let f = 50; f <= Math.min(fmax, fr.lpc.fs / 2 - 100); f += 25) freqs.push(f);
      const env = VOX.dsp.lpcEnvelope(fr.lpc.a, fr.lpc.fs, freqs);
      let mxS = -200, mxE = -200;
      for (let k = 2; k < nb; k++) if (k * binHz < 3500) mxS = Math.max(mxS, specSmooth[k]);
      for (const v of env) mxE = Math.max(mxE, v);
      const off = mxS - mxE + 4;
      ctx.strokeStyle = 'rgba(47,214,200,0.9)'; ctx.setLineDash([5 * dpr, 4 * dpr]); ctx.lineWidth = 1.3 * dpr;
      ctx.beginPath();
      freqs.forEach((f, i) => { const px = x(f), py = y(env[i] + off); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.stroke(); ctx.setLineDash([]);
      ctx.textAlign = 'center'; ctx.font = `bold ${10 * dpr}px system-ui`;
      for (const [nm, f] of [['F1', fr.F1], ['F2', fr.F2]]) {
        if (!f) continue;
        ctx.fillStyle = COL.cyan;
        ctx.beginPath(); ctx.moveTo(x(f), padT + 16 * dpr); ctx.lineTo(x(f) - 4 * dpr, padT + 9 * dpr); ctx.lineTo(x(f) + 4 * dpr, padT + 9 * dpr); ctx.fill();
        ctx.fillText(nm, x(f), padT + 27 * dpr);
      }
    }
    // 배음 표시
    if (fr.voiced && fr.f0) {
      ctx.fillStyle = COL.amber;
      for (let h = 1; h * fr.f0 < fmax && h <= 20; h++) {
        const f = h * fr.f0;
        const k = Math.round(f / binHz);
        const py = y(specSmooth[Math.min(nb - 1, k)]);
        ctx.beginPath(); ctx.arc(x(f), py - 4 * dpr, (h <= 2 ? 3 : 1.8) * dpr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = COL.amber; ctx.textAlign = 'left'; ctx.font = `${10 * dpr}px system-ui`;
      ctx.fillText('● 배음 (H1, H2 …)', padL + 6 * dpr, padT + 11 * dpr);
    }
  };

  /* ---------- 원형 게이지 (SVG 아님, canvas) ---------- */
  V.drawRing = function (cv, value, color, label, sub) {
    const ctx = V.fit(cv), W = cv.width, H = cv.height, dpr = cv._dpr;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.56, r = Math.min(W, H * 1.4) * 0.38;
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
    ctx.lineCap = 'round';
    ctx.lineWidth = 12 * dpr;
    ctx.strokeStyle = 'rgba(120,160,220,0.14)';
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke();
    if (value != null) {
      ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 14 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + (a1 - a0) * clamp(value, 0, 1)); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = '#eaf4ff'; ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(r * 0.5)}px system-ui`;
    ctx.fillText(value == null ? '--' : Math.round(value * 100) + '%', cx, cy + r * 0.12);
    ctx.fillStyle = color; ctx.font = `600 ${Math.round(r * 0.17)}px system-ui`;
    ctx.fillText(label || '', cx, cy + r * 0.45);
    if (sub) { ctx.fillStyle = COL.text; ctx.font = `${Math.round(r * 0.13)}px system-ui`; ctx.fillText(sub, cx, cy + r * 0.7); }
  };
})();
