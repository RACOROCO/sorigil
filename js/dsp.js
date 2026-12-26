/* 소리길 SORIGIL — 신호 분석 엔진 (dsp.js)
 * 외부 라이브러리 없이 브라우저에서 동작하는 음향 분석 함수 모음.
 * - FFT (radix-2)
 * - YIN 음정 추정
 * - 스펙트럼 / 배음(H1, H2) / 대역 에너지
 * - LPC 포먼트(F1, F2) 추정 (Durand–Kerner 근 찾기)
 * - CPP(켑스트럼 피크 두드러짐), HNR
 * 지표 개념(Drive / Ring / Air / Grit, 2.4–3.8 kHz 링 대역)은
 * CHIMERA Voice Coach(MIT, bkrabach/chimera-voice-coach)의 공개 문서를 참고했으며 코드는 새로 작성했다.
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});
  const D = {};
  VOX.dsp = D;

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const norm = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
  const log10 = (x) => Math.log(x) / Math.LN10;
  D.clamp = clamp;
  D.norm = norm;

  /* ---------- 음이름 ---------- */
  const NOTE_KO = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  D.hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
  D.midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  D.midiName = function (m) {
    const r = Math.round(m);
    return NOTE_KO[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
  };

  /* ---------- FFT ---------- */
  const fftCache = {};
  function tables(n) {
    if (fftCache[n]) return fftCache[n];
    const rev = new Uint32Array(n);
    const bits = Math.round(Math.log2(n));
    for (let i = 0; i < n; i++) {
      let r = 0, x = i;
      for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; }
      rev[i] = r;
    }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((-2 * Math.PI * i) / n);
      sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    return (fftCache[n] = { rev, cos, sin });
  }
  D.fft = function (re, im) {
    const n = re.length, t = tables(n);
    for (let i = 0; i < n; i++) {
      const j = t.rev[i];
      if (j > i) {
        let a = re[i]; re[i] = re[j]; re[j] = a;
        a = im[i]; im[i] = im[j]; im[j] = a;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const tr = re[b] * t.cos[k] - im[b] * t.sin[k];
          const ti = re[b] * t.sin[k] + im[b] * t.cos[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  };

  const winCache = {};
  function hann(n) {
    const k = 'h' + n;
    if (winCache[k]) return winCache[k];
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    return (winCache[k] = w);
  }
  function hamming(n) {
    const k = 'm' + n;
    if (winCache[k]) return winCache[k];
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
    return (winCache[k] = w);
  }

  /* ---------- YIN 음정 ---------- */
  let yinD = null, yinC = null, yinA = null, yinAi = null, yinB = null, yinBi = null, yinCum = null;
  D.yin = function (x, sr, fmin, fmax) {
    const tauMax = Math.min(Math.floor(sr / fmin), Math.floor(x.length / 2));
    const tauMin = Math.max(2, Math.floor(sr / fmax));
    const W = Math.min(x.length - tauMax - 1, Math.round(sr * 0.03));
    const off = x.length - W - tauMax - 1;
    if (!yinD || yinD.length < tauMax + 2) {
      yinD = new Float64Array(tauMax + 2);
      yinC = new Float64Array(tauMax + 2);
    }
    const d = yinD, c = yinC;
    // 차이 함수 d(τ) = e0 + eτ − 2·r(τ) 를 FFT 상호상관으로 계산 (O(N log N))
    const L = W + tauMax + 2;
    let M = 1;
    while (M < L + W) M <<= 1;
    if (!yinA || yinA.length !== M) {
      yinA = new Float64Array(M); yinAi = new Float64Array(M);
      yinB = new Float64Array(M); yinBi = new Float64Array(M);
      yinCum = new Float64Array(M + 1);
    }
    const ar = yinA, ai = yinAi, br = yinB, bi = yinBi, cum = yinCum;
    ar.fill(0); ai.fill(0); br.fill(0); bi.fill(0);
    cum[0] = 0;
    for (let j = 0; j < L; j++) {
      const v = x[off + j] || 0;
      br[j] = v;
      if (j < W) ar[j] = v;
      cum[j + 1] = cum[j] + v * v;
    }
    D.fft(ar, ai);
    D.fft(br, bi);
    for (let k = 0; k < M; k++) {
      const re = ar[k] * br[k] + ai[k] * bi[k];
      const im = ar[k] * bi[k] - ai[k] * br[k];
      ar[k] = re; ai[k] = -im; // 켤레 → 정방향 FFT 로 역변환
    }
    D.fft(ar, ai);
    const e0 = cum[W];
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      const et = cum[tau + W] - cum[tau];
      const v = e0 + et - (2 * ar[tau]) / M;
      d[tau] = v > 0 ? v : 0;
    }
    c[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= tauMax + 1; tau++) {
      run += d[tau];
      c[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    let best = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (c[tau] < 0.15) {
        while (tau + 1 <= tauMax && c[tau + 1] < c[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) {
      // 뚜렷한 주기가 없으면(숨 섞인 소리) 전역 최소값 근처의 "가장 짧은 주기" 국소 최소를 택해 옥타브 아래 오류를 줄인다
      let m = Infinity;
      for (let tau = tauMin; tau <= tauMax; tau++) if (c[tau] < m) { m = c[tau]; best = tau; }
      const lim = Math.min(m + 0.1, m * 1.3);
      for (let tau = tauMin + 1; tau < best; tau++) {
        if (c[tau] <= lim && c[tau] <= c[tau - 1] && c[tau] <= c[tau + 1]) { best = tau; break; }
      }
    }
    let t = best;
    if (best > 1 && best < tauMax) {
      const s0 = c[best - 1], s1 = c[best], s2 = c[best + 1];
      const den = s0 + s2 - 2 * s1;
      if (Math.abs(den) > 1e-12) t = best + (0.5 * (s0 - s2)) / den;
    }
    return { f0: sr / t, aper: clamp(c[best], 0, 1) };
  };

  /* ---------- LPC 포먼트 ---------- */
  const firCache = {};
  function lowpass(fc, taps) {
    const k = fc.toFixed(4) + '_' + taps;
    if (firCache[k]) return firCache[k];
    const h = new Float64Array(taps), m = (taps - 1) / 2;
    let s = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - m;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      h[i] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
      s += h[i];
    }
    for (let i = 0; i < taps; i++) h[i] /= s;
    return (firCache[k] = h);
  }

  function levinson(r, p) {
    const a = new Float64Array(p + 1);
    const tmp = new Float64Array(p + 1);
    a[0] = 1;
    let e = r[0];
    if (e <= 0) return null;
    for (let i = 1; i <= p; i++) {
      let acc = r[i];
      for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
      const k = -acc / e;
      for (let j = 0; j <= i; j++) tmp[j] = a[j];
      for (let j = 1; j < i; j++) a[j] = tmp[j] + k * tmp[i - j];
      a[i] = k;
      e *= 1 - k * k;
      if (e <= 0) return null;
    }
    return { a, e };
  }

  // 다항식 z^p + a1 z^(p-1) + ... + ap 의 근 (Durand–Kerner)
  function polyRoots(a) {
    const p = a.length - 1;
    const re = new Float64Array(p), im = new Float64Array(p);
    let br = 1, bi = 0;
    for (let i = 0; i < p; i++) {
      // (0.4 + 0.9i)^i
      re[i] = br; im[i] = bi;
      const nr = br * 0.4 - bi * 0.9, ni = br * 0.9 + bi * 0.4;
      br = nr; bi = ni;
    }
    for (let it = 0; it < 80; it++) {
      let maxd = 0;
      for (let i = 0; i < p; i++) {
        // f(z) Horner
        let fr = 1, fi = 0;
        for (let k = 1; k <= p; k++) {
          const nr = fr * re[i] - fi * im[i] + a[k];
          const ni = fr * im[i] + fi * re[i];
          fr = nr; fi = ni;
        }
        // 분모 Π (z_i - z_j)
        let dr = 1, di = 0;
        for (let j = 0; j < p; j++) {
          if (j === i) continue;
          const xr = re[i] - re[j], xi = im[i] - im[j];
          const nr = dr * xr - di * xi, ni = dr * xi + di * xr;
          dr = nr; di = ni;
        }
        const den = dr * dr + di * di;
        if (den < 1e-300) continue;
        const qr = (fr * dr + fi * di) / den, qi = (fi * dr - fr * di) / den;
        re[i] -= qr; im[i] -= qi;
        const m = Math.abs(qr) + Math.abs(qi);
        if (m > maxd) maxd = m;
      }
      if (maxd < 1e-10) break;
    }
    const out = [];
    for (let i = 0; i < p; i++) out.push([re[i], im[i]]);
    return out;
  }

  D.formants = function (buf, sr) {
    const fac = Math.max(1, Math.round(sr / 11025));
    const fs = sr / fac;
    const taps = 31;
    const h = lowpass(0.45 / fac, taps);
    const L = Math.min(buf.length, Math.round(sr * 0.045));
    const start = buf.length - L;
    const n = Math.floor((L - taps) / fac);
    if (n < 64) return null;
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      const b = start + i * fac;
      for (let t = 0; t < taps; t++) s += h[t] * buf[b + t];
      y[i] = s;
    }
    // 프리엠퍼시스 + 해밍
    const w = hamming(n);
    let prev = y[0];
    for (let i = 0; i < n; i++) {
      const v = y[i];
      y[i] = (v - 0.95 * prev) * w[i];
      prev = v;
    }
    const p = 12;
    const r = new Float64Array(p + 1);
    for (let k = 0; k <= p; k++) {
      let s = 0;
      for (let i = k; i < n; i++) s += y[i] * y[i - k];
      r[k] = s;
    }
    if (r[0] <= 1e-12) return null;
    r[0] *= 1.0001;
    const lv = levinson(r, p);
    if (!lv) return null;
    const roots = polyRoots(lv.a);
    const cand = [];
    for (const [zr, zi] of roots) {
      if (zi <= 0) continue;
      const mag = Math.hypot(zr, zi);
      const f = (Math.atan2(zi, zr) * fs) / (2 * Math.PI);
      const bw = (-fs / Math.PI) * Math.log(mag);
      if (f > 150 && f < fs / 2 - 200 && bw > 0 && bw < 500) cand.push({ f, bw });
    }
    cand.sort((A, B) => A.f - B.f);
    let F1 = null, F2 = null;
    for (const c of cand) {
      if (!F1) { if (c.f >= 200 && c.f <= 1100) F1 = c; continue; }
      if (c.f >= F1.f + 150 && c.f <= 3200) { F2 = c; break; }
    }
    return { F1: F1 ? F1.f : null, F2: F2 ? F2.f : null, a: lv.a, err: lv.e, fs, cand };
  };

  // LPC 스펙트럼 포락선(dB) — 표시용
  D.lpcEnvelope = function (a, fs, freqs) {
    const out = new Float32Array(freqs.length);
    const p = a.length - 1;
    for (let i = 0; i < freqs.length; i++) {
      const w = (2 * Math.PI * freqs[i]) / fs;
      let rr = 0, ii = 0;
      for (let k = 0; k <= p; k++) { rr += a[k] * Math.cos(w * k); ii -= a[k] * Math.sin(w * k); }
      out[i] = -10 * log10(rr * rr + ii * ii + 1e-12);
    }
    return out;
  };

  /* ---------- 모음 추정 (한국어 성인 남성 기준, 여성은 배율) ---------- */
  const VOWELS = [
    { v: '아', f1: 740, f2: 1250 },
    { v: '어', f1: 590, f2: 1000 },
    { v: '오', f1: 450, f2: 850 },
    { v: '우', f1: 340, f2: 880 },
    { v: '으', f1: 370, f2: 1500 },
    { v: '이', f1: 300, f2: 2250 },
    { v: '에', f1: 480, f2: 1900 },
  ];
  D.VOWELS = VOWELS;
  D.vowel = function (F1, F2, scale) {
    if (!F1 || !F2) return null;
    let best = null, bd = Infinity, second = Infinity;
    for (const t of VOWELS) {
      const d1 = Math.log(F1 / (t.f1 * scale)), d2 = Math.log(F2 / (t.f2 * scale));
      const d = Math.sqrt(d1 * d1 * 1.3 + d2 * d2);
      if (d < bd) { second = bd; bd = d; best = t.v; } else if (d < second) second = d;
    }
    const conf = clamp(1 - bd / 0.45, 0, 1) * clamp((second - bd) / 0.15, 0.2, 1);
    return { v: best, dist: bd, conf };
  };

  /* ---------- 메인 분석 ---------- */
  let specRe = null, specIm = null, specDb = null, cepRe = null, cepIm = null;
  /**
   * @param {Float32Array} buf 최근 샘플(4096)
   * @param {number} sr 샘플레이트
   * @param {object} opt { gateDb, fmin, fmax, vowelScale }
   */
  D.analyze = function (buf, sr, opt) {
    opt = opt || {};
    const gate = opt.gateDb != null ? opt.gateDb : -55;
    const N = buf.length;
    const fr = { sr, binHz: sr / N, voiced: false, f0: null, clip: false };

    // 레벨 (최근 ~43ms)
    const LN = Math.min(N, 2048);
    let sum = 0, peak = 0;
    for (let i = N - LN; i < N; i++) {
      const v = buf[i];
      sum += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sum / LN);
    fr.rms = rms;
    fr.db = 20 * log10(rms + 1e-9);
    fr.peakDb = 20 * log10(peak + 1e-9);
    fr.clip = peak >= 0.985;

    // 스펙트럼
    if (!specRe || specRe.length !== N) {
      specRe = new Float64Array(N); specIm = new Float64Array(N);
      specDb = new Float32Array(N / 2);
      cepRe = new Float64Array(N); cepIm = new Float64Array(N);
    }
    const w = hann(N);
    let mean = 0;
    for (let i = 0; i < N; i++) mean += buf[i];
    mean /= N;
    for (let i = 0; i < N; i++) { specRe[i] = (buf[i] - mean) * w[i]; specIm[i] = 0; }
    D.fft(specRe, specIm);
    const scale = N / 4;
    for (let k = 0; k < N / 2; k++) {
      const m = Math.sqrt(specRe[k] * specRe[k] + specIm[k] * specIm[k]) / scale;
      specDb[k] = 20 * log10(m + 1e-7);
    }
    fr.spec = specDb;
    const binHz = fr.binHz;
    const bandPow = (lo, hi) => {
      const a = Math.max(1, Math.floor(lo / binHz)), b = Math.min(N / 2 - 1, Math.ceil(hi / binHz));
      let s = 0;
      for (let k = a; k <= b; k++) s += Math.pow(10, specDb[k] / 10);
      return s;
    };
    const bandDb = (lo, hi) => 10 * log10(bandPow(lo, hi) + 1e-14);

    fr.lowDb = bandDb(60, 350);
    fr.totDb = bandDb(50, 5000);
    fr.alpha = bandDb(1000, 5000) - bandDb(50, 1000);
    fr.ringRel = bandDb(2400, 3800) - fr.totDb;

    // 2.5–6 kHz 스펙트럼 평탄도 (숨소리 잡음의 단서)
    {
      const a = Math.floor(2500 / binHz), b = Math.min(N / 2 - 1, Math.floor(6000 / binHz));
      let lg = 0, ar = 0, c = 0;
      for (let k = a; k <= b; k++) {
        const pw = Math.pow(10, specDb[k] / 10) + 1e-14;
        lg += Math.log(pw); ar += pw; c++;
      }
      fr.flat = c ? Math.exp(lg / c) / (ar / c) : 0;
    }

    fr.active = fr.db > gate;
    if (!fr.active) return fr;

    // 음정
    const fmin = opt.fmin || 65, fmax = opt.fmax || 1400;
    const y = D.yin(buf, sr, fmin, fmax);
    fr.aper = y.aper;
    const a = clamp(y.aper, 0.001, 0.999);
    fr.hnr = 10 * log10((1 - a) / a);
    if ((y.aper < 0.3 || (y.aper < 0.38 && fr.db > gate + 10)) && y.f0 >= fmin && y.f0 <= fmax) {
      fr.voiced = true;
      fr.f0 = y.f0;
      fr.midi = D.hzToMidi(y.f0);
    }

    // 옥타브 오류 보정: 둘째 배음이 매우 강하면 YIN이 한 옥타브 위를 잡는다.
    // f0/2, 3f0/2 위치에 뚜렷한 배음 피크가 있으면 실제 기본음은 f0/2 이다.
    if (fr.voiced && fr.f0 >= 160 && y.aper < 0.12) {
      const pk = (f) => {
        const c = f / binHz, half = Math.max(1.5, (0.05 * f) / binHz);
        let m = -200;
        for (let k = Math.max(1, Math.floor(c - half)); k <= Math.min(N / 2 - 1, Math.ceil(c + half)); k++) if (specDb[k] > m) m = specDb[k];
        return m;
      };
      const f0 = fr.f0;
      const top = pk(f0), s1 = pk(0.5 * f0), s3 = pk(1.5 * f0);
      const v1 = pk(0.25 * f0), v3 = pk(0.75 * f0), v5 = pk(1.25 * f0);
      if (s1 > top - 28 && s3 > top - 28 && s1 - Math.max(v1, v3) > 10 && s3 - Math.max(v3, v5) > 10 && f0 / 2 >= fmin) {
        fr.f0 = f0 / 2;
        fr.midi = D.hzToMidi(fr.f0);
        fr.octaveFix = true;
      }
    }

    if (fr.voiced) {
      const f0 = fr.f0;
      const hAmp = (f, wfrac) => {
        const c = f / binHz, half = Math.max(1.5, (wfrac * f0) / binHz);
        const lo = Math.max(1, Math.floor(c - half)), hi = Math.min(N / 2 - 1, Math.ceil(c + half));
        let m = -200;
        for (let k = lo; k <= hi; k++) if (specDb[k] > m) m = specDb[k];
        return m;
      };
      fr.H1 = hAmp(f0, 0.12);
      fr.H2 = hAmp(2 * f0, 0.12);
      fr.h1h2 = fr.H1 - fr.H2;
      const sub = (hAmp(0.5 * f0, 0.06) + hAmp(1.5 * f0, 0.06)) / 2 - (fr.H1 + fr.H2) / 2;
      fr.subRel = sub;

      // CPP (켑스트럼) — 0..N/2 dB 스펙트럼을 대칭으로 펼쳐 역변환
      for (let k = 0; k < N / 2; k++) { cepRe[k] = specDb[k]; cepIm[k] = 0; }
      cepRe[N / 2] = specDb[N / 2 - 1]; cepIm[N / 2] = 0;
      for (let k = 1; k < N / 2; k++) { cepRe[N - k] = specDb[k]; cepIm[N - k] = 0; }
      D.fft(cepRe, cepIm);
      const q0 = Math.floor(sr / 1000), q1 = Math.min(N / 2 - 1, Math.floor(sr / 60));
      let pk = -Infinity, pq = q0, sx = 0, sy = 0, sxx = 0, sxy = 0, cnt = 0;
      for (let q = q0; q <= q1; q++) {
        const v = cepRe[q] / N;
        if (v > pk) { pk = v; pq = q; }
        sx += q; sy += v; sxx += q * q; sxy += q * v; cnt++;
      }
      const slope = (cnt * sxy - sx * sy) / (cnt * sxx - sx * sx);
      const icpt = (sy - slope * sx) / cnt;
      fr.cpp = pk - (slope * pq + icpt);

      // 포먼트
      const fm = D.formants(buf, sr);
      if (fm) {
        fr.F1 = fm.F1; fr.F2 = fm.F2; fr.lpc = fm;
        fr.formantReliable = f0 < 350 ? 'ok' : f0 < 550 ? 'low' : 'none';
        if (fr.formantReliable !== 'none') fr.vowel = D.vowel(fm.F1, fm.F2, opt.vowelScale || 1);
      }

      // 지표 (0..1) — 모두 "추정"
      fr.drive = norm(fr.alpha, -30, -6);
      fr.ring = norm(fr.ringRel, -32, -10);
      const airH = 1 - norm(fr.hnr, 4, 22);
      fr.air = clamp(0.55 * airH + 0.45 * norm(fr.flat, 0.08, 0.5), 0, 1);
      // 저음(<140Hz)에서는 주파수 해상도가 부족해 서브하모닉 판정을 쓰지 않는다
      const gritSub = f0 >= 140 && !fr.octaveFix ? norm(sub, -30, -8) : 0;
      // 숨소리(Air)가 많아서 생긴 불규칙성은 거친 소리로 보지 않는다
      const gritIrr = norm(y.aper, 0.08, 0.3) * fr.drive * (1 - fr.air);
      fr.grit = clamp(Math.max(gritSub, 0.8 * gritIrr), 0, 1);
      // 성대 접촉 관련 음향 추정 (실제 접촉 측정 아님)
      fr.contact = clamp(0.5 * (1 - norm(fr.h1h2, -2, 14)) + 0.3 * fr.drive + 0.2 * (1 - fr.air), 0, 1);
    }
    return fr;
  };

  /* ---------- 자체 시험용 합성 신호 ---------- */
  D.synthVowel = function (sr, n, f0, formants, noise, phase0, f0End, vibCents) {
    const out = new Float32Array(n);
    // 성문 펄스(톱니에 가까운 Rosenberg 근사) → 2차 공진기 직렬
    let ph = phase0 || 0;
    const src = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let f = f0End ? f0 * Math.pow(f0End / f0, i / n) : f0;
      if (vibCents) f *= Math.pow(2, (vibCents / 1200) * Math.sin((2 * Math.PI * 5.6 * i) / sr));
      ph += f / sr;
      if (ph >= 1) ph -= 1;
      const t = ph;
      const g = t < 0.4 ? 0.5 * (1 - Math.cos((Math.PI * t) / 0.4)) : t < 0.6 ? Math.cos((Math.PI * (t - 0.4)) / 0.4) : 0;
      src[i] = g + (noise || 0) * (Math.random() * 2 - 1);
    }
    // 미분(입술 방사)
    let prev = 0;
    for (let i = 0; i < n; i++) { const v = src[i]; src[i] = v - prev; prev = v; }
    let x = src;
    for (const [F, B] of formants) {
      const r = Math.exp((-Math.PI * B) / sr), th = (2 * Math.PI * F) / sr;
      const a1 = -2 * r * Math.cos(th), a2 = r * r, g = 1 + a1 + a2;
      const yv = new Float64Array(n);
      let y1 = 0, y2 = 0;
      for (let i = 0; i < n; i++) { const v = g * x[i] - a1 * y1 - a2 * y2; yv[i] = v; y2 = y1; y1 = v; }
      x = yv;
    }
    let mx = 0;
    for (let i = 0; i < n; i++) mx = Math.max(mx, Math.abs(x[i]));
    for (let i = 0; i < n; i++) out[i] = (x[i] / (mx || 1)) * 0.5;
    return out;
  };
})();
