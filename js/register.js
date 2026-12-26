/* 소리길 SORIGIL — 성구 추정 · 개인 보정 · 호흡 안정도 (register.js)
 *
 * 성구(흉성/믹스/두성/가성)는 소리만으로 확정할 수 없다.
 * - 보정 전: 일반적인 경향(음 높이 위치, H1–H2, 배음 기울기, 숨소리, 링)으로 만든 "기본 규칙 추정"
 * - 보정 후: 사용자가 직접 녹음한 성구별 샘플의 평균/분산으로 계산하는 "개인 보정 추정"
 * 어느 쪽이든 결과는 확률(비율)과 신뢰도로만 표시한다.
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});
  const { clamp } = VOX.dsp;

  const REGS = [
    { id: 'chest', ko: '흉성', en: 'Chest', color: '#3aa0ff' },
    { id: 'mix', ko: '믹스', en: 'Mix', color: '#ffb547' },
    { id: 'head', ko: '두성', en: 'Head', color: '#4cd97b' },
    { id: 'falsetto', ko: '가성', en: 'Falsetto', color: '#b48cff' },
  ];
  // 특징: [z(음 높이 위치), H1–H2(dB), drive, air, ring]
  const FEAT = ['z', 'h1h2', 'drive', 'air', 'ring'];
  const FEAT_KO = { z: '음 높이 위치', h1h2: 'H1–H2', drive: 'Drive(배음)', air: 'Air(숨소리)', ring: 'Ring(링)' };
  const W = [0.8, 1.0, 1.0, 0.8, 0.6];
  const FLOOR = [0.35, 2.5, 0.07, 0.07, 0.08];
  const DEFAULT = {
    chest: { m: [-0.7, 1.5, 0.7, 0.15, 0.5], s: [0.9, 5, 0.22, 0.22, 0.28] },
    mix: { m: [0.7, 3.0, 0.58, 0.16, 0.6], s: [0.8, 5, 0.22, 0.22, 0.28] },
    head: { m: [1.5, 7.0, 0.36, 0.22, 0.45], s: [0.9, 5, 0.2, 0.22, 0.28] },
    falsetto: { m: [1.2, 12, 0.16, 0.5, 0.22], s: [1.0, 5, 0.18, 0.25, 0.28] },
  };

  const R = { REGS, FEAT, FEAT_KO, DEFAULT };
  VOX.register = R;

  /* ---------- 설정 (전환 기준음) ---------- */
  // p1: 흉성→전환 구간 시작, p2: 두성 영역 시작 (MIDI)
  R.PRESETS = {
    male: { p1: 62, p2: 67, label: '남성 (D4 → G4)' },
    female: { p1: 64, p2: 73, label: '여성 (E4 → C#5)' },
  };
  R.zOf = function (midi, cfg) {
    return (midi - cfg.p1) / Math.max(1, cfg.p2 - cfg.p1);
  };
  R.featVec = function (fr, cfg) {
    return [R.zOf(fr.midi, cfg), fr.h1h2, fr.drive, fr.air, fr.ring];
  };

  /* ---------- 개인 보정 저장소 ---------- */
  const KEY = 'vox.calib.v1';
  R.store = { regs: {} };
  R.load = function () {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.regs) R.store = s;
    } catch (_) {}
    for (const r of REGS) if (!R.store.regs[r.id]) R.store.regs[r.id] = { takes: [] };
    return R.store;
  };
  R.save = function () {
    try { localStorage.setItem(KEY, JSON.stringify(R.store)); } catch (_) {}
  };
  R.addTake = function (regId, frames, meta) {
    // frames: [[midi,h1h2,drive,air,ring], ...]
    const list = R.store.regs[regId].takes;
    const step = Math.max(1, Math.floor(frames.length / 160));
    const kept = frames.filter((_, i) => i % step === 0).map((f) => f.map((v) => Math.round(v * 1000) / 1000));
    const midis = kept.map((f) => f[0]);
    const take = {
      id: 't' + Date.now().toString(36),
      date: new Date().toISOString(),
      n: kept.length,
      frames: kept,
      midiMin: Math.min.apply(null, midis),
      midiMax: Math.max.apply(null, midis),
      teacher: !!(meta && meta.teacher),
      memo: (meta && meta.memo) || '',
    };
    list.push(take);
    R.save();
    return take;
  };
  R.removeTake = function (regId, id) {
    const r = R.store.regs[regId];
    r.takes = r.takes.filter((t) => t.id !== id);
    R.save();
  };
  R.clearAll = function () {
    R.store = { regs: {} };
    R.load();
    R.save();
  };

  // 성구별 통계 (z 는 현재 설정으로 다시 계산)
  R.stats = function (regId, cfg) {
    const takes = R.store.regs[regId] ? R.store.regs[regId].takes : [];
    const rows = [];
    for (const t of takes) for (const f of t.frames) rows.push([R.zOf(f[0], cfg), f[1], f[2], f[3], f[4]]);
    if (rows.length < 20) return null;
    const m = [0, 0, 0, 0, 0], s = [0, 0, 0, 0, 0];
    for (const r of rows) for (let i = 0; i < 5; i++) m[i] += r[i];
    for (let i = 0; i < 5; i++) m[i] /= rows.length;
    for (const r of rows) for (let i = 0; i < 5; i++) s[i] += (r[i] - m[i]) ** 2;
    for (let i = 0; i < 5; i++) s[i] = Math.max(FLOOR[i], Math.sqrt(s[i] / rows.length));
    return { m, s, n: rows.length, takes: takes.length };
  };
  R.params = function (regId, cfg) {
    const st = R.stats(regId, cfg);
    if (st) return { m: st.m, s: st.s, calibrated: true, n: st.n };
    const d = DEFAULT[regId];
    return { m: d.m, s: d.s, calibrated: false, n: 0 };
  };
  R.calibratedCount = function (cfg) {
    return REGS.filter((r) => R.stats(r.id, cfg)).length;
  };

  /* ---------- 분류 ---------- */
  let smooth = null;
  R.reset = function () { smooth = null; };
  R.classify = function (fr, cfg) {
    if (!fr.voiced || fr.h1h2 == null) return null;
    const x = R.featVec(fr, cfg);
    const ll = [], calib = [];
    for (const r of REGS) {
      const p = R.params(r.id, cfg);
      calib.push(p.calibrated);
      let s = 0;
      for (let i = 0; i < 5; i++) {
        const sd = Math.max(FLOOR[i], p.s[i]);
        const d = (x[i] - p.m[i]) / sd;
        s += W[i] * (-0.5 * d * d - Math.log(sd / FLOOR[i]) * 0.5);
      }
      ll.push(s);
    }
    const nCal = calib.filter(Boolean).length;
    const T = nCal >= 2 ? 1.0 : 1.6;
    const mx = Math.max.apply(null, ll);
    const ex = ll.map((v) => Math.exp((v - mx) / T));
    const sum = ex.reduce((a, b) => a + b, 0);
    const prob = ex.map((v) => v / sum);
    if (!smooth) smooth = prob.slice();
    else for (let i = 0; i < 4; i++) smooth[i] += 0.18 * (prob[i] - smooth[i]);
    const sorted = smooth.slice().sort((a, b) => b - a);
    const margin = sorted[0] - sorted[1];
    const quality = clamp((1 - fr.aper / 0.38), 0, 1) * clamp((fr.db - cfg.gateDb) / 20, 0, 1);
    let conf = quality * (0.35 + 0.65 * clamp(margin / 0.5, 0, 1)) * (nCal >= 2 ? 1 : nCal === 1 ? 0.75 : 0.6);
    if (fr.f0 > 700) conf *= 0.7; // 매우 높은 음에서는 배음 분석이 거칠다
    const top = smooth.indexOf(sorted[0]);
    return {
      prob: smooth.slice(),
      top,
      conf,
      level: conf >= 0.5 ? '높음' : conf >= 0.28 ? '중간' : '낮음',
      hold: conf < 0.15,
      nCal,
      x,
    };
  };

  /* ---------- 호흡 안정도 (간접 추정) ---------- */
  const B = {
    seg: false, segStart: 0, lastVoicedT: 0, voicedRun: 0, unvoicedRun: 0,
    dbHist: [], centHist: [], preHist: [],
    onset: null, onsetRise: null, sustain: 0, lastSustain: 0, best: 0,
    stability: null, wobble: null, vibrato: null,
  };
  R.breath = B;
  B.reset = function () {
    Object.assign(B, { seg: false, segStart: 0, voicedRun: 0, unvoicedRun: 0, dbHist: [], centHist: [], preHist: [], onset: null, onsetRise: null, sustain: 0, lastSustain: 0, best: 0, stability: null, wobble: null, vibrato: null });
  };

  function riseTime(buf, sr) {
    // 2ms 블록 RMS 포락선에서 10%→90% 상승 시간
    const bs = Math.max(1, Math.round(sr * 0.002));
    const nb = Math.floor(buf.length / bs);
    const env = new Float32Array(nb);
    let mx = 0, mi = 0;
    for (let b = 0; b < nb; b++) {
      let s = 0;
      for (let i = 0; i < bs; i++) { const v = buf[b * bs + i]; s += v * v; }
      env[b] = Math.sqrt(s / bs);
      if (env[b] > mx) { mx = env[b]; mi = b; }
    }
    if (mx <= 0) return null;
    let i90 = mi;
    while (i90 > 0 && env[i90 - 1] >= 0.9 * mx) i90--;
    let i10 = i90;
    while (i10 > 0 && env[i10 - 1] >= 0.1 * mx) i10--;
    if (i10 === 0) return null; // 버퍼 시작부터 이미 소리가 있었다
    return (i90 - i10) * 2;
  }

  B.update = function (fr, t, buf, sr, cfg) {
    const voiced = fr.voiced;
    B.preHist.push({ t, noisy: fr.active && !voiced && fr.flat > 0.25, active: fr.active });
    while (B.preHist.length && t - B.preHist[0].t > 400) B.preHist.shift();
    if (voiced) { B.voicedRun++; B.unvoicedRun = 0; B.lastVoicedT = t; }
    else { B.unvoicedRun++; B.voicedRun = 0; }

    if (!B.seg && B.voicedRun >= 2) {
      B.seg = true;
      B.segStart = t;
      B.dbHist = []; B.centHist = [];
      const rise = riseTime(buf, sr);
      const pre = B.preHist.filter((p) => p.t < t - 40 && p.noisy).length;
      B.onsetRise = rise;
      if (pre >= 3) B.onset = '기식성';
      else if (rise != null && rise <= 10) B.onset = '경성';
      else if (rise != null) B.onset = '균형형';
      else B.onset = '이어짐';
    }
    if (B.seg && voiced) {
      B.dbHist.push({ t, v: fr.db });
      B.centHist.push({ t, v: fr.midi * 100 });
      while (B.dbHist.length && t - B.dbHist[0].t > 2000) B.dbHist.shift();
      while (B.centHist.length && t - B.centHist[0].t > 1500) B.centHist.shift();
      B.sustain = (t - B.segStart) / 1000;
      if (B.sustain > B.best) B.best = B.sustain;
      if (B.dbHist.length > 12) {
        const v = B.dbHist.map((d) => d.v);
        const m = v.reduce((a, b) => a + b, 0) / v.length;
        const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
        B.stability = clamp(1 - (sd - 0.6) / 5, 0, 1);
      }
      if (B.centHist.length > 15) {
        const c = B.centHist.map((d) => d.v);
        const m = c.reduce((a, b) => a + b, 0) / c.length;
        B.wobble = Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / c.length);
        // 비브라토: 이동평균을 뺀 음정이 4–8Hz로 규칙적으로 오가는지
        const k = 5, det = [];
        for (let i = k; i < c.length - k; i++) {
          let s = 0;
          for (let j = -k; j <= k; j++) s += c[i + j];
          det.push(c[i] - s / (2 * k + 1));
        }
        let zc = 0, amp = 0;
        for (let i = 1; i < det.length; i++) { if ((det[i - 1] < 0) !== (det[i] < 0)) zc++; amp += Math.abs(det[i]); }
        const span = (B.centHist[B.centHist.length - 1 - k].t - B.centHist[k].t) / 1000;
        const rate = span > 0 ? zc / 2 / span : 0;
        amp = det.length ? amp / det.length : 0;
        B.vibrato = rate >= 4 && rate <= 8.5 && amp > 12 ? { rate, extent: amp * 1.57 } : null;
      }
    }
    if (B.seg && B.unvoicedRun >= 6) {
      B.seg = false;
      B.lastSustain = B.sustain;
      B.sustain = 0;
    }
  };
})();
