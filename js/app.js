/* 소리길 SORIGIL — 앱 연결부 (app.js)
 * 마이크 → 분석 → 화면(실시간 분석 / 트레이닝 / 개인 보정 / 트리비아 / 설정)
 */
(function () {
  'use strict';
  const VOX = window.VOX;
  const { dsp, audio: AU, register: R, coach: C, anatomy: AN, views: V, trivia: TV } = VOX;
  const { clamp, norm } = dsp;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const fmt = (v, d) => (v == null || isNaN(v) ? '--' : v.toFixed(d == null ? 0 : d));
  const Q = new URLSearchParams(location.search);

  /* ================= 설정 ================= */
  const SKEY = 'vox.settings.v1';
  const ANA_MS = (window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820) ? 36 : 28;
  const DEF = { voice: 'male', p1: 62, p2: 67, gain: 1, gateDb: -55, normWave: false, fmax: 5000, labels: true, target: 'mix', targetNote: null, welcomed: false, deviceId: '' };
  let S = Object.assign({}, DEF);
  try { Object.assign(S, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch (_) {}
  const saveS = () => { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (_) {} };
  const cfg = () => ({ p1: S.p1, p2: S.p2, gateDb: S.gateDb });
  R.load();
  AU.setGain(S.gain);

  /* ================= 상태 ================= */
  const st = {
    tab: 'monitor', fr: null, fs: null, frT: 0, reg: null, lastReg: null, hist: [], coach: null,
    sessionMs: 0, lastTick: 0, lastVoicedT: 0, silentSince: 0, noisySince: 0, clipT: -1e9,
    midiBuf: [], ema: {}, lastDom: 0, pauseAt: 0,
    banner: null, dismissed: {}, calReg: 'chest', calRec: null, calAudio: {}, noiseMeas: null,
  };

  /* ================= 배너 ================= */
  function banner(kind, text, key) {
    if (key && st.dismissed[key] && performance.now() - st.dismissed[key] < 20000) return;
    st.banner = key || 'msg';
    const b = $('#banner');
    b.className = 'banner ' + (kind || '');
    $('#bannerTxt').textContent = text;
  }
  function clearBanner(key) {
    if (key && st.banner !== key) return;
    st.banner = null;
    $('#banner').className = 'banner hidden';
  }
  $('#bannerX').onclick = () => { if (st.banner) st.dismissed[st.banner] = performance.now(); clearBanner(); };

  /* ================= 마이크 ================= */
  const MSG = {
    unsupported: '이 브라우저에서는 마이크를 사용할 수 없습니다. 최신 Chrome 또는 Edge로 index.html 을 열어 주세요.',
    denied: '마이크 권한이 거부되었습니다. 주소창 왼쪽의 사이트 정보(자물쇠/ⓘ)에서 마이크를 "허용"으로 바꾼 뒤 다시 [MIC 연결]을 누르세요.',
    notfound: '마이크 장치를 찾을 수 없습니다. 마이크가 연결되어 있는지 확인하고, [설정] 탭에서 입력 장치를 선택하세요.',
    busy: '다른 프로그램이 마이크를 사용 중입니다. 화상회의·녹음 앱을 종료한 뒤 다시 시도하세요.',
    error: '마이크를 시작하지 못했습니다. 브라우저를 새로고침한 뒤 다시 시도하세요.',
    ended: '마이크 연결이 끊어졌습니다. 장치를 확인하고 다시 [MIC 연결]을 누르세요.',
  };
  AU.onstate = (s) => {
    const btn = $('#micBtn'), lab = $('#micLabel');
    btn.className = 'mic';
    if (s === 'running') {
      btn.classList.add('on'); lab.textContent = 'MIC 연결됨';
      $('#pauseBtn').disabled = false;
      clearBanner();
      refreshDevices();
      $('#calMsg').textContent = '녹음할 성구를 고르고 [● 5초 녹음]을 누르세요.';
    } else if (s === 'requesting') {
      btn.classList.add('wait'); lab.textContent = '권한 요청 중…';
    } else if (s === 'stopped') {
      btn.classList.add('off'); lab.textContent = 'MIC 연결';
      $('#pauseBtn').disabled = true; setPaused(false);
    } else {
      btn.classList.add('err'); lab.textContent = s === 'denied' ? '권한 필요' : 'MIC 오류';
      $('#pauseBtn').disabled = true;
      banner('err', MSG[s] || MSG.error, 'mic');
    }
  };
  async function startMic() {
    try {
      await AU.start(S.deviceId || undefined);
    } catch (e) {
      if (S.deviceId && e && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
        S.deviceId = ''; saveS();
        try { await AU.start(); } catch (_) {}
      }
    }
  }
  $('#micBtn').onclick = () => { if (AU.running) AU.stop(); else startMic(); };
  function setPaused(p) {
    AU.paused = p;
    st.pauseAt = performance.now();
    $('#pauseBtn').classList.toggle('on', p);
    $('#pauseBtn').textContent = p ? '▶' : '❚❚';
    $('#metricsTag').textContent = p ? '일시정지' : '';
  }
  $('#pauseBtn').onclick = () => setPaused(!AU.paused);
  $('#resetBtn').onclick = () => {
    st.hist = []; st.sessionMs = 0; st.midiBuf = []; st.ema = {}; st.reg = null; st.lastReg = null;
    R.reset(); R.breath.reset(); C.reset(); sgram.reset();
  };

  async function refreshDevices() {
    const sel = $('#sDevice');
    const list = await AU.listDevices().catch(() => []);
    const cur = AU.deviceId || S.deviceId;
    sel.innerHTML = '<option value="">기본 마이크</option>' + list.map((d, i) => `<option value="${d.deviceId}">${(d.label || '마이크 ' + (i + 1)).replace(/</g, '&lt;')}</option>`).join('');
    if (cur && list.some((d) => d.deviceId === cur)) sel.value = cur;
  }
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', refreshDevices);

  /* ================= 분석 루프 ================= */
  const buf = new Float32Array(4096);
  const sgram = new V.Spectrogram($('#cvSgram'));
  const EMA_KEYS = ['h1h2', 'drive', 'ring', 'air', 'grit', 'contact', 'F1', 'F2', 'cpp', 'hnr'];
  function smoothFrame(fr) {
    const fs = Object.assign({}, fr);
    if (fr.voiced) {
      // 불안정한(숨 섞인) 프레임에서 6반음 넘게 튀는 값은 음정 오류로 보고 직전 값을 유지
      if (st.midiBuf.length >= 2 && fr.aper > 0.2) {
        const sb = st.midiBuf.slice().sort((a, b) => a - b), med = sb[Math.floor(sb.length / 2)];
        if (Math.abs(fr.midi - med) > 6) { fr.midi = med; fr.f0 = dsp.midiToHz(med); fr.pitchHeld = true; }
      }
      st.midiBuf.push(fr.midi);
      if (st.midiBuf.length > 3) st.midiBuf.shift();
      const s = st.midiBuf.slice().sort((a, b) => a - b);
      fs.midiS = s[Math.floor(s.length / 2)];
      fs.midi = fs.midiS;
      fs.f0S = dsp.midiToHz(fs.midiS);
      for (const k of EMA_KEYS) {
        const v = fr[k];
        if (v == null || isNaN(v)) continue;
        if (st.ema[k] == null) st.ema[k] = v;
        else st.ema[k] += (v - st.ema[k]) * 0.3;
        fs[k] = st.ema[k];
      }
    } else {
      st.midiBuf.length = 0;
    }
    return fs;
  }

  let lastAna = 0;
  function analyzeStep(now) {
    AU.latest(4096, buf);
    const fr = dsp.analyze(buf, AU.sr, { gateDb: S.gateDb, vowelScale: S.voice === 'female' ? 1.17 : 1 });
    const fs = smoothFrame(fr);
    st.fr = fr; st.fs = fs; st.frT = now;
    if (fr.voiced) st.lastVoicedT = now;
    R.breath.update(fr, now, buf, AU.sr, cfg());
    st.reg = R.classify(fs, cfg());
    if (st.reg) st.lastReg = st.reg;
    st.hist.push({ t: now, midi: fr.voiced ? fs.midiS : null, reg: st.reg && !st.reg.hold ? st.reg.top : null });
    while (st.hist.length && now - st.hist[0].t > 12000) st.hist.shift();
    if (st.tab === 'train') st.coach = C.update(S.target, fs, cfg(), R.breath, now);
    if (st.tab === 'monitor') sgram.push(fr, now, { secs: 6, fmax: S.fmax });
    calibStep(fs, now);
    noiseStep(fr, now);
    healthChecks(fr, now);
  }

  function healthChecks(fr, now) {
    if (fr.db < -80) {
      if (!st.silentSince) st.silentSince = now;
      if (now - st.silentSince > 3500) banner('', '마이크 입력이 감지되지 않습니다. [설정] 탭에서 입력 장치를 선택하고, 마이크 음소거·볼륨을 확인하세요.', 'silent');
    } else { st.silentSince = 0; clearBanner('silent'); }
    if (fr.active && !fr.voiced && fr.db > -38) {
      if (!st.noisySince) st.noisySince = now;
      if (now - st.noisySince > 3000) banner('', '주변 소음이 커서 분석이 부정확할 수 있어요. 조용한 곳에서 측정하거나 [설정]에서 소음 게이트를 올려 주세요.', 'noise');
    } else if (fr.voiced || fr.db < -45) { st.noisySince = 0; clearBanner('noise'); }
    if (fr.clip) { st.clipT = now; banner('err', '입력이 잘리고 있어요(클리핑). 마이크와 거리를 조금 두거나 [설정]에서 입력 게인을 낮추세요.', 'clip'); }
    else if (now - st.clipT > 2500) clearBanner('clip');
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (AU.running && !AU.paused && st.lastTick) st.sessionMs += now - st.lastTick;
    st.lastTick = now;
    if (AU.running && !AU.paused && AU.total >= 4096 && now - lastAna >= ANA_MS) {
      lastAna = now;
      try { analyzeStep(now); } catch (e) { console.error(e); }
    }
    try { render(now); } catch (e) { console.error(e); }
  }

  /* ================= 렌더 ================= */
  const pitchOptM = { secs: 6, auto: true, lo: 45, hi: 75 };
  const pitchOptT = { secs: 8, auto: true, lo: 45, hi: 75 };
  function render(now) {
    const viewNow = AU.paused ? st.pauseAt : now;
    const live = AU.running && st.fs && (AU.paused || now - st.frT < 500);
    const f = live ? st.fs : null;
    if (now - st.lastDom > 60) {
      st.lastDom = now;
      renderHeader(f);
      if (st.tab === 'monitor') renderMonitorDom(f);
      else if (st.tab === 'train') renderTrainDom(f, viewNow);
      else if (st.tab === 'calib') renderCalibLive(f, now);
    }
    if (st.tab === 'monitor') {
      if (!AU.paused || AU.sim) { AN.draw(now, f); AN.drawFold(now, f); }
      V.drawSpectrum($('#cvSpec'), f, {});
      V.drawWave($('#cvWave'), AU, { secs: 6, normalize: S.normWave });
      pitchOptM.zones = cfg();
      V.drawPitch($('#cvPitch'), st.hist, viewNow, pitchOptM);
    } else if (st.tab === 'train') {
      const t = C.TARGETS[S.target];
      const ti = R.REGS.findIndex((r) => r.id === S.target);
      const reg = st.reg && f && f.voiced ? st.reg : null;
      const val = reg && !reg.hold ? reg.prob[ti] : null;
      V.drawRing($('#cvMatch'), val, R.REGS[ti].color, t.title.split(' ')[0] + ' 일치도', reg ? '신뢰도 ' + reg.level : '발성 대기');
      pitchOptT.zones = cfg();
      pitchOptT.target = S.targetNote;
      V.drawPitch($('#cvTPitch'), st.hist, viewNow, pitchOptT);
    }
  }

  function renderHeader(f) {
    const fr = st.fr;
    if (!AU.running || !fr) {
      $('#hdrNote').textContent = '--'; $('#hdrCents').textContent = '-- cent'; $('#hdrDb').textContent = '-- dBFS';
      $('#hdrLvl').style.width = '0%';
    } else {
      if (f && f.voiced) {
        const c = Math.round((f.midiS - Math.round(f.midiS)) * 100);
        $('#hdrNote').textContent = `${dsp.midiName(f.midiS)} · ${Math.round(f.f0S)} Hz`;
        $('#hdrCents').textContent = `${c >= 0 ? '+' : ''}${c} cent`;
      } else {
        $('#hdrNote').textContent = fr.active ? '음정 감지 중' : '무성음';
        $('#hdrCents').textContent = '-- cent';
      }
      $('#hdrDb').textContent = `${Math.max(-99, Math.round(fr.db))} dBFS`;
      $('#hdrLvl').style.width = norm(fr.peakDb, -70, 0) * 100 + '%';
      $('#hdrLvl').parentElement.classList.toggle('clip', !!fr.clip);
    }
    const s = Math.floor(st.sessionMs / 1000);
    $('#hdrTime').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
  }

  /* ---------- 실시간 분석 DOM ---------- */
  const regRows = $('#regRows');
  regRows.innerHTML = R.REGS.map((r, i) => `<div class="rr" data-i="${i}" style="color:${r.color}"><span class="rn">${r.ko}</span><div class="bar"><div style="background:${r.color}"></div></div><span class="rv" style="color:var(--text)">--</span></div>`).join('');
  const mrow = {};
  $$('.mrow').forEach((r) => { mrow[r.dataset.k] = { el: r, bar: $('.bar > div', r), v: $('.mv', r), tag: $('.mt', r) }; });

  function renderMonitorDom(f) {
    const voiced = f && f.voiced;
    const tag = $('#metricsTag');
    if (!AU.running) { tag.textContent = '대기'; tag.className = 'tag'; }
    else if (AU.paused) { tag.textContent = '일시정지'; tag.className = 'tag low'; }
    else if (voiced) { tag.textContent = '● 실시간 분석 중'; tag.className = 'tag live'; }
    else if (f && f.active) { tag.textContent = '무성음 · 갱신 대기'; tag.className = 'tag low'; }
    else { tag.textContent = '입력 대기'; tag.className = 'tag low'; }

    for (const k of ['drive', 'ring', 'air', 'grit']) {
      const m = mrow[k];
      if (voiced && f[k] != null) { m.bar.style.width = f[k] * 100 + '%'; m.v.textContent = Math.round(f[k] * 100) + '%'; }
      m.el.classList.toggle('stale', !voiced);
    }
    const fq = voiced ? f.formantReliable : 'none';
    for (const [k, lo, hi] of [['F1', 200, 1000], ['F2', 500, 3000]]) {
      const m = mrow[k];
      const ok = voiced && f[k] && fq !== 'none';
      if (ok) { m.bar.style.width = norm(f[k], lo, hi) * 100 + '%'; m.v.textContent = Math.round(f[k]) + ' Hz'; }
      m.el.classList.toggle('stale', !ok);
      m.tag.textContent = fq === 'low' ? '참고' : '실측';
      m.tag.className = 'mt ' + (fq === 'low' ? 'est' : 'live');
    }
    if (voiced) {
      $('#vH1H2').textContent = fmt(f.h1h2, 1) + ' dB';
      $('#vCPP').textContent = fmt(f.cpp, 1) + ' dB';
      $('#vHNR').textContent = fmt(f.hnr, 1) + ' dB';
      $('#vFQ').textContent = fq === 'ok' ? '양호' : fq === 'low' ? '낮음(고음)' : '불가(고음)';
    } else if (!f) {
      for (const id of ['#vH1H2', '#vCPP', '#vHNR', '#vFQ']) $(id).textContent = '--';
    }
    // 모음 / 소리의 길
    const vw = voiced && f.vowel && f.vowel.conf > 0.08 ? f.vowel.v : null;
    $('#vowelBadge').textContent = vw || '-';
    const steps = $$('.pst');
    steps[0].className = 'pst' + (f && f.active ? ' on' : '');
    steps[1].className = 'pst' + (voiced ? ' hot' : f && f.active ? ' on' : '');
    $('#pst1').textContent = voiced ? `진동 중 · ${dsp.midiName(f.midiS)}` : f && f.active ? '숨 흐름 (무성)' : '대기';
    steps[2].className = 'pst' + (voiced ? ' on' : '');
    steps[3].className = 'pst' + (vw ? ' on' : '');
    $('#pst3').textContent = vw ? `모음 '${vw}' (추정)` : '모음 -';
    // 성대 접촉 추정
    const ft = $('#foldTxt');
    if (voiced) {
      const c = f.contact;
      const lv = c >= 0.62 ? ['강', '#3aa0ff', '두껍게 맞닿는 쪽'] : c >= 0.4 ? ['중간', '#4cd97b', '균형'] : ['약', '#b48cff', '얇게·숨 섞임'];
      ft.innerHTML = `성대 접촉 추정: <span style="color:${lv[1]}">${lv[0]}</span> <small>(${lv[2]})</small>`;
    } else ft.textContent = f && f.active ? '성대 열림 (숨 흐름)' : '성대 열림 (호흡)';

    // 성구
    const nCal = R.calibratedCount(cfg());
    const rt = $('#regTag');
    if (nCal >= 2) { rt.textContent = `개인 보정 ${nCal}/4`; rt.className = 'tag cal'; }
    else if (nCal === 1) { rt.textContent = '개인 보정 1/4 · 일부'; rt.className = 'tag est'; }
    else { rt.textContent = '개인 보정 전 · 기본 규칙'; rt.className = 'tag low'; }
    const reg = voiced ? st.reg : null;
    const show = reg || st.lastReg;
    $$('.rr', regRows).forEach((row, i) => {
      const p = show ? show.prob[i] : 0;
      $('.bar > div', row).style.width = p * 100 + '%';
      $('.rv', row).textContent = show ? Math.round(p * 100) + '%' : '--';
      row.classList.toggle('top', !!(reg && !reg.hold && reg.top === i));
      row.style.opacity = reg ? 1 : show ? 0.45 : 1;
    });
    const cf = $('#regConf');
    if (!reg) { cf.className = 'conf idle'; cf.textContent = AU.running ? (show ? '발성이 멈춰 마지막 추정을 흐리게 표시 중' : '발성하면 추정이 시작됩니다') : 'MIC 연결 후 발성하세요'; }
    else if (reg.hold) { cf.className = 'conf'; cf.textContent = '⚠ 판정 보류 · 신호가 약하거나 불안정해요'; }
    else {
      cf.className = 'conf ' + (reg.level === '높음' ? 'high' : reg.level === '중간' ? 'mid' : '');
      cf.textContent = `${reg.level === '낮음' ? '⚠ ' : ''}${R.REGS[reg.top].ko} 우세 · 신뢰도 ${reg.level}${nCal < 2 ? ' · 참고용' : ''}`;
    }
    // 호흡
    const B = R.breath;
    $('#bOnset').textContent = B.onset || '-';
    $('#bStab').textContent = B.stability != null ? Math.round(B.stability * 100) + '%' : '--';
    $('#bStabBar').style.width = (B.stability != null ? B.stability * 100 : 0) + '%';
    $('#bStabBar').style.background = B.stability == null ? '' : B.stability > 0.7 ? '#4cd97b' : B.stability > 0.45 ? '#3aa0ff' : '#ffb547';
    $('#bSus').textContent = (B.seg ? B.sustain : B.lastSustain).toFixed(1) + ' 초';
    $('#bBest').textContent = B.best.toFixed(1) + ' 초';
    $('#bWob').textContent = B.vibrato ? `비브라토 ${B.vibrato.rate.toFixed(1)}Hz` : B.wobble != null ? `±${Math.round(B.wobble)} cent` : '--';
  }

  // 해부도
  AN.create($('#anatHost'), (part) => {
    const p = AN.PARTS[part];
    if (!p) return;
    const box = $('#partInfo');
    box.innerHTML = `<button class="pi-x">✕</button><h4>${p.name}</h4><p>${p.desc}</p>${p.tip ? `<p class="pi-tip">💡 ${p.tip}</p>` : ''}`;
    box.classList.remove('hidden');
    $('.pi-x', box).onclick = () => box.classList.add('hidden');
  });
  AN.createFold($('#foldHost'));
  AN.setLabels(S.labels);
  $('#btnLabels').classList.toggle('on', S.labels);
  $('#btnLabels').onclick = () => { S.labels = !S.labels; saveS(); AN.setLabels(S.labels); $('#btnLabels').classList.toggle('on', S.labels); $('#sLabels').checked = S.labels; };
  $('#normWave').checked = S.normWave;
  $('#normWave').onchange = (e) => { S.normWave = e.target.checked; saveS(); };

  /* ================= 트레이닝 ================= */
  const tg = $('#targets');
  tg.innerHTML = R.REGS.map((r) => `<button class="tgt" data-id="${r.id}" style="--c:${r.color}"><b>${r.ko}</b><span>${C.TARGETS[r.id].sub}</span></button>`).join('');
  $$('.tgt', tg).forEach((b) => (b.onclick = () => { S.target = b.dataset.id; saveS(); C.reset(); renderTarget(); }));
  function renderTarget() {
    const t = C.TARGETS[S.target];
    $$('.tgt', tg).forEach((b) => b.classList.toggle('on', b.dataset.id === S.target));
    $('#tDesc').innerHTML = `<b>${t.title}</b><br>${t.sub}<br><span class="muted">느낌: ${t.feel}</span>`;
    $('#drills').innerHTML = t.drills.map((d) => `<li><b>${d.name}</b> — ${d.how}</li>`).join('');
    $('#tCaution').textContent = '⚠ ' + t.caution;
    $('#tGoal').textContent = R.REGS.find((r) => r.id === S.target).ko;
    $('#tGoal').style.color = R.REGS.find((r) => r.id === S.target).color;
    lastTipKey = '';
  }
  // 목표 음
  const tNote = $('#tNote');
  let opts = '<option value="">자유 (목표 음 없음)</option>';
  for (let m = 40; m <= 88; m++) opts += `<option value="${m}">${dsp.midiName(m)} · ${Math.round(dsp.midiToHz(m))} Hz</option>`;
  tNote.innerHTML = opts;
  tNote.value = S.targetNote == null ? '' : String(S.targetNote);
  tNote.onchange = () => { S.targetNote = tNote.value === '' ? null : +tNote.value; saveS(); };
  $('#tNoteCur').onclick = () => {
    const f = st.fs;
    if (f && f.voiced) { S.targetNote = Math.round(f.midiS); tNote.value = String(S.targetNote); saveS(); }
  };

  const SCALE = { z: [-2.5, 3.5], h1h2: [-10, 25], drive: [0, 1], air: [0, 1], ring: [0, 1] };
  const cmpRows = $('#cmpRows');
  cmpRows.innerHTML = R.FEAT.map((k) => `<div class="cr" data-k="${k}"><div class="cn">${R.FEAT_KO[k]}<small></small></div><div class="ctrack"><div class="cband"></div><div class="cmark"></div></div><div class="cs na">--</div></div>`).join('');
  const zToMidi = (z) => S.p1 + z * (S.p2 - S.p1);
  let lastTipKey = '';
  function renderTrainDom(f) {
    const voiced = f && f.voiced;
    const nCal = R.calibratedCount(cfg());
    $('#tCalTag').textContent = nCal >= 2 ? `개인 보정 ${nCal}/4` : '기본 규칙';
    $('#tCalTag').className = 'tag ' + (nCal >= 2 ? 'cal' : 'low');
    const reg = voiced ? st.reg : null;
    if (reg && !reg.hold) {
      $('#tNow').textContent = `${R.REGS[reg.top].ko} ${Math.round(reg.prob[reg.top] * 100)}%`;
      $('#tNow').style.color = R.REGS[reg.top].color;
    } else { $('#tNow').textContent = voiced ? '판정 보류' : '-'; $('#tNow').style.color = ''; }
    const co = st.coach;
    if (co) {
      $('#tIn').textContent = (co.inRange / 1000).toFixed(1) + '초';
      $('#tRun').textContent = (co.inRangeRun / 1000).toFixed(1) + '초';
      $('#tPct').textContent = co.total > 1000 ? Math.round((co.inRange / co.total) * 100) + '%' : '-';
      const key = co.tips.map((t) => t.id).join('|');
      if (key !== lastTipKey) {
        lastTipKey = key;
        $('#tips').innerHTML = co.tips.map((t) => `<div class="tip ${t.kind || ''}"><h5>${t.title}</h5><p>${t.body}</p>${t.drill ? `<div class="drill">▶ 연습: ${t.drill}</div>` : ''}</div>`).join('');
      }
    } else if (!lastTipKey) {
      lastTipKey = 'none';
      $('#tips').innerHTML = `<div class="tip idle"><h5>${AU.running ? '목표 소리로 발성해 보세요' : 'MIC 연결 후 시작하세요'}</h5><p>왼쪽에서 추구하는 소리를 고르고, 편안한 모음으로 2초 이상 길게 소리 내면 지금 소리와 목표를 비교해 도움말을 보여 드려요.</p></div>`;
    }
    // 현재 vs 목표
    const rg = C.range(S.target, cfg());
    $('#cmpTag').textContent = rg.calibrated ? '개인 보정 범위' : '기본 목표 범위';
    $('#cmpTag').className = 'tag ' + (rg.calibrated ? 'cal' : 'low');
    const x = voiced ? R.featVec(f, cfg()) : null;
    R.FEAT.forEach((k, i) => {
      const row = $(`.cr[data-k="${k}"]`, cmpRows);
      const [a, b] = SCALE[k];
      const [lo, hi] = rg.r[k];
      const band = $('.cband', row);
      const pl = clamp((lo - a) / (b - a), 0, 1), ph = clamp((hi - a) / (b - a), 0, 1);
      band.style.left = pl * 100 + '%'; band.style.width = Math.max(1, (ph - pl) * 100) + '%';
      const sm = $('small', row);
      if (k === 'z') sm.textContent = `${dsp.midiName(zToMidi(lo))}–${dsp.midiName(zToMidi(hi))}`;
      else if (k === 'h1h2') sm.textContent = `${Math.round(lo)}~${Math.round(hi)} dB`;
      else sm.textContent = `${Math.round(lo * 100)}~${Math.round(hi * 100)}%`;
      const mk = $('.cmark', row), cs = $('.cs', row);
      if (!x) { mk.style.display = 'none'; cs.className = 'cs na'; cs.textContent = '--'; return; }
      const v = x[i];
      mk.style.display = '';
      mk.style.left = clamp((v - a) / (b - a), 0, 1) * 100 + '%';
      const disp = k === 'z' ? dsp.midiName(f.midiS) : k === 'h1h2' ? Math.round(v) + 'dB' : Math.round(v * 100) + '%';
      if (v < lo) { cs.className = 'cs lo'; cs.textContent = `${disp} ↑`; }
      else if (v > hi) { cs.className = 'cs hi'; cs.textContent = `${disp} ↓`; }
      else { cs.className = 'cs ok'; cs.textContent = `${disp} ✓`; }
    });
    // 튜너
    const mark = $('#tuMark'), txt = $('#tuTxt');
    if (S.targetNote == null) { mark.style.display = 'none'; txt.innerHTML = '목표 음을 고르면 음정 정확도가 표시됩니다'; }
    else if (!voiced) { mark.style.display = 'none'; txt.innerHTML = `목표 음 <b>${dsp.midiName(S.targetNote)}</b> 을(를) 내 보세요`; }
    else {
      const c = (f.midiS - S.targetNote) * 100;
      mark.style.display = 'block';
      mark.style.left = clamp(50 + c, 0, 100) + '%';
      const ac = Math.abs(c);
      const word = ac <= 15 ? '정확해요 ✓' : ac > 50 ? `${(ac / 100).toFixed(1)}반음 ${c > 0 ? '높아요 ↓' : '낮아요 ↑'}` : c > 0 ? '조금 높아요 ↓' : '조금 낮아요 ↑';
      txt.innerHTML = `<b>${c >= 0 ? '+' : ''}${Math.round(c)} cent</b> · ${word}`;
      mark.style.background = ac <= 15 ? '#4cd97b' : ac <= 50 ? '#ffb547' : '#ff5d73';
    }
  }

  /* ================= 개인 보정 ================= */
  const calRegs = $('#calRegs');
  calRegs.innerHTML = R.REGS.map((r) => `<button class="tgt" data-id="${r.id}" style="--c:${r.color}"><b>${r.ko}</b><span>${r.en}</span></button>`).join('');
  $$('.tgt', calRegs).forEach((b) => (b.onclick = () => { if (st.calRec) return; st.calReg = b.dataset.id; renderCalRegs(); }));
  function renderCalRegs() { $$('.tgt', calRegs).forEach((b) => b.classList.toggle('on', b.dataset.id === st.calReg)); }

  $('#calRec').onclick = () => {
    if (st.calRec) { st.calRec = null; stopRecorder(); calUi('녹음을 취소했어요.', 'warn'); return; }
    if (!AU.running) { calUi('먼저 상단의 [MIC 연결]을 눌러 주세요.', 'warn'); return; }
    st.calRec = { phase: 'count', t0: performance.now(), frames: [], reg: st.calReg };
    $('#calRec').textContent = '■ 취소'; $('#calRec').classList.add('rec');
  };
  function calUi(msg, kind) {
    $('#calMsg').textContent = msg; $('#calMsg').className = 'cal-msg ' + (kind || '');
    $('#calRec').textContent = '● 5초 녹음'; $('#calRec').classList.remove('rec');
    $('#calBar').style.width = '0%';
  }
  let recorder = null, recChunks = [];
  function startRecorder() {
    recChunks = [];
    try {
      recorder = new MediaRecorder(AU.stream);
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
      recorder.start();
    } catch (_) { recorder = null; }
  }
  function stopRecorder(cb) {
    if (!recorder) { if (cb) cb(null); return; }
    const r = recorder; recorder = null;
    r.onstop = () => { if (cb) cb(recChunks.length ? URL.createObjectURL(new Blob(recChunks, { type: r.mimeType || 'audio/webm' })) : null); };
    try { r.stop(); } catch (_) { if (cb) cb(null); }
  }
  function calibStep(fs, now) {
    const rc = st.calRec;
    if (!rc) return;
    if (rc.phase === 'count') {
      const left = 3 - Math.floor((now - rc.t0) / 1000);
      $('#calMsg').textContent = `${left}… 준비하세요 (${R.REGS.find((r) => r.id === rc.reg).ko})`;
      $('#calMsg').className = 'cal-msg';
      if (now - rc.t0 >= 3000) { rc.phase = 'rec'; rc.t1 = now; startRecorder(); }
      return;
    }
    if (fs.voiced && fs.aper < 0.25 && fs.db > S.gateDb + 6 && fs.h1h2 != null) rc.frames.push([fs.midiS, fs.h1h2, fs.drive, fs.air, fs.ring]);
    const p = (now - rc.t1) / 5000;
    $('#calBar').style.width = Math.min(100, p * 100) + '%';
    $('#calMsg').textContent = `녹음 중… 계속 소리 내세요 (유효 ${rc.frames.length}프레임)`;
    if (p >= 1) {
      st.calRec = null;
      const frames = rc.frames;
      if (frames.length >= 25) {
        const take = R.addTake(rc.reg, frames, { memo: $('#calMemo').value.trim(), teacher: $('#calTeacher').checked });
        stopRecorder((url) => { if (url) st.calAudio[take.id] = url; renderCalTable(); });
        calUi(`저장했어요: ${R.REGS.find((r) => r.id === rc.reg).ko} · 유효 ${frames.length}프레임 · ${dsp.midiName(take.midiMin)}–${dsp.midiName(take.midiMax)}`, 'ok');
        renderCalTable();
      } else {
        stopRecorder();
        calUi(`유효한 소리가 부족해요 (${frames.length}프레임). 조금 더 크게, 끊지 말고 길게 내 주세요.`, 'warn');
      }
    }
  }
  function renderCalLiveVals(f) {
    $('#calNote').textContent = f && f.voiced ? dsp.midiName(f.midiS) : '-';
    $('#calDb').textContent = st.fr && AU.running ? Math.round(st.fr.db) + ' dBFS' : '-';
    $('#calFrames').textContent = st.calRec ? st.calRec.frames.length : 0;
  }
  function renderCalibLive(f) { renderCalLiveVals(f); }
  function renderCalTable() {
    const c = cfg();
    const n = R.calibratedCount(c);
    $('#calCount').textContent = `${n} / 4 성구`;
    $('#calTable').innerHTML = R.REGS.map((r) => {
      const takes = R.store.regs[r.id].takes;
      const s = R.stats(r.id, c);
      const status = s ? `<span class="st tag cal">보정됨 · ${s.n}프레임</span>` : takes.length ? '<span class="st tag est">샘플 부족 (20프레임 이상)</span>' : '<span class="st tag low">미보정</span>';
      const stats = s ? `평균 — H1–H2 ${s.m[1].toFixed(1)}dB · Drive ${Math.round(s.m[2] * 100)}% · Air ${Math.round(s.m[3] * 100)}% · Ring ${Math.round(s.m[4] * 100)}%` : '';
      const rows = takes.map((t) => {
        const d = new Date(t.date);
        const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return `<div class="ct-take"><span>${when} · ${dsp.midiName(t.midiMin)}–${dsp.midiName(t.midiMax)} · ${t.n}f ${t.teacher ? '· <b style="color:#4cd97b">선생님 ✓</b>' : ''} <span class="mm">${(t.memo || '').replace(/</g, '&lt;')}</span></span>${st.calAudio[t.id] ? `<button data-play="${t.id}">▶ 듣기</button>` : '<span></span>'}<button data-tch="${r.id}|${t.id}">${t.teacher ? '✓ 확인' : '확인 표시'}</button><button data-del="${r.id}|${t.id}">삭제</button></div>`;
      }).join('');
      return `<div class="ct-reg" style="border-left:3px solid ${r.color}"><div class="ct-h" style="color:${r.color}">${r.ko} <small>${takes.length}회 녹음</small>${status}</div><div class="ct-stats">${stats}</div>${rows}</div>`;
    }).join('');
    $$('[data-del]').forEach((b) => (b.onclick = () => { const [rid, id] = b.dataset.del.split('|'); if (confirm('이 녹음 데이터를 삭제할까요?')) { R.removeTake(rid, id); renderCalTable(); } }));
    $$('[data-tch]').forEach((b) => (b.onclick = () => { const [rid, id] = b.dataset.tch.split('|'); const t = R.store.regs[rid].takes.find((x) => x.id === id); if (t) { t.teacher = !t.teacher; R.save(); renderCalTable(); } }));
    $$('[data-play]').forEach((b) => (b.onclick = () => { const a = new Audio(st.calAudio[b.dataset.play]); a.play(); }));
  }
  $('#calExport').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'SORIGIL v1.1', exported: new Date().toISOString(), settings: { p1: S.p1, p2: S.p2, voice: S.voice }, calib: R.store }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `sorigil_calibration_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    a.click();
  };
  $('#calImport').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(rd.result);
        const data = j.calib || j;
        if (!data.regs) throw new Error('형식 오류');
        R.store = data; R.load(); R.save(); renderCalTable();
        calUi('보정 데이터를 가져왔어요.', 'ok');
      } catch (err) { calUi('가져오기 실패: 소리길(VOICE) 보정 JSON 파일이 아니에요.', 'warn'); }
    };
    rd.readAsText(file);
    e.target.value = '';
  };
  $('#calClear').onclick = () => { if (confirm('모든 개인 보정 데이터를 삭제할까요? (되돌릴 수 없어요)')) { R.clearAll(); renderCalTable(); } };

  /* ================= 트리비아 ================= */
  let tvCat = 'all';
  function renderTrivia() {
    const chips = $('#tvChips');
    chips.innerHTML = [`<button class="chip ${tvCat === 'all' ? 'on' : ''}" data-c="all">전체</button>`].concat(TV.cats.map((c) => `<button class="chip ${tvCat === c.id ? 'on' : ''}" data-c="${c.id}" style="--c:${c.color}">${c.name}</button>`)).join('');
    $$('.chip', chips).forEach((b) => (b.onclick = () => { tvCat = b.dataset.c; renderTrivia(); }));
    const q = $('#tvSearch').value.trim().toLowerCase();
    const cards = TV.cards.filter((c) => (tvCat === 'all' || c.cat === tvCat) && (!q || (c.title + c.en + c.summary + c.points.join(' ') + c.tip).toLowerCase().includes(q)));
    const catOf = (id) => TV.cats.find((c) => c.id === id);
    $('#tvGrid').innerHTML = cards.length ? cards.map((c) => `<div class="tvc" style="--c:${c.color || catOf(c.cat).color}"><div class="cat">${catOf(c.cat).name}</div><h4>${c.title}</h4><div class="en">${c.en}</div><p class="sum">${c.summary}</p><ul>${c.points.map((p) => `<li>${p}</li>`).join('')}</ul>${c.tip ? `<div class="tvtip">💡 ${c.tip}</div>` : ''}<div class="more">눌러서 자세히 ▾</div></div>`).join('') : '<p class="muted">검색 결과가 없어요.</p>';
    $$('.tvc').forEach((el) => (el.onclick = () => el.classList.toggle('open')));
  }
  function showToday(rand) {
    const idx = rand ? Math.floor(Math.random() * TV.cards.length) : Math.floor(Date.now() / 86400000) % TV.cards.length;
    const c = TV.cards[idx];
    $('#tvToday').innerHTML = `<div class="k">${rand ? '랜덤 트리비아' : '오늘의 트리비아'}</div><h3>${c.title} <small>${c.en}</small></h3><p>${c.summary}</p><p class="note">${c.points[0]}</p><button class="btn" id="tvNext">다른 트리비아 ↻</button>`;
    $('#tvNext').onclick = () => showToday(true);
  }
  $('#tvSearch').oninput = renderTrivia;
  const CMP = [
    ['성대 상태', '두껍고 짧게, 깊게 맞닿음', '두께·접촉을 조율한 균형 상태', '얇고 길게 늘어나되 접촉 유지', '얇게 늘어나 가장자리만, 접촉이 짧음'],
    ['느낌', '가슴 진동, 말하는 톤', '말하는 심지 + 가벼움', '머리·얼굴 위쪽으로 뜨는 느낌', '숨 섞인 부드러움, 힘이 거의 없음'],
    ['음색', '단단하고 풍성함', '밝고 탄력 있음', '맑고 가벼움', '플루트·피리 같음'],
    ['주로 쓰는 음역', '낮은 음 ~ 중간 음', '전환 구간 근처', '전환 구간 위', '전환 구간 위 (낮게도 가능)'],
    ['이 프로그램에서의 경향', 'Drive ↑ · H1–H2 ↓', 'Drive 중간 · Ring ↑ · Air ↓', 'Drive ↓ · H1–H2 중간', 'H1–H2 ↑ · Air ↑ · Drive ↓'],
    ['흔한 실수', '고음까지 끌어올려 목이 조임', '크게 밀어 흉성으로 무거워짐', '목으로 밀어 조임', '숨 과다로 어지럽거나 소리가 흐림'],
  ];
  $('#tvTable').innerHTML = `<tr><th></th>${R.REGS.map((r) => `<th style="color:${r.color}">${r.ko}</th>`).join('')}</tr>` + CMP.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');

  /* ================= 설정 ================= */
  const DEFS = [
    ['음정', 'Hz · 음이름 · cent', '실측', 'YIN 기본주파수 추정 (30ms 창)', '무성음·잡음·아주 높은 음에서 흔들릴 수 있음'],
    ['음량', 'dBFS', '실측', '최근 약 43ms RMS', '디지털 입력 레벨. 실제 음압(dB SPL)이 아님. 거리·게인에 민감'],
    ['파형 · 스펙트럼 · 스펙트로그램', '그래프', '실측', 'FFT 4096점 (Hann 창)', '마이크 주파수 특성의 영향'],
    ['F1 · F2', 'Hz', '실측 (고음 참고)', 'LPC 12차 + 근 찾기', '기본음 350Hz 이상이면 신뢰도 낮음, 550Hz 이상은 표시 안 함'],
    ['H1–H2', 'dB', '실측', '첫째·둘째 배음 피크 차이', '성대 접촉의 간접 단서일 뿐. 모음·마이크 영향 → 같은 조건끼리 비교'],
    ['CPP · HNR', 'dB', '실측 (자체 계산)', '켑스트럼 피크 / 자기상관 주기성', '다른 프로그램(Praat 등)의 수치와 직접 비교 불가'],
    ['Drive (배음)', '%', '추정', '1–5kHz 대 0–1kHz 에너지 비', '성대 접촉률이 아님. 크게 불러도 올라감'],
    ['Ring (링)', '%', '추정', '2.4–3.8kHz 상대 에너지', '마이크·모음·음역의 영향'],
    ['Air (숨소리)', '%', '추정', 'HNR + 2.5–6kHz 잡음 평탄도', '주변 소음의 영향. 작게 부르면 조금 올라감'],
    ['Grit (거친 소리)', '%', '추정', '서브하모닉 + 주기 불규칙성', '거친 소리의 원인을 진단하지 않음'],
    ['성대 접촉', '강 / 중간 / 약', '추정', 'H1–H2 · Drive · Air 조합', '실제 접촉(EGG 센서) 측정이 아님'],
    ['성구 추정', '확률 %', '추정 / 개인 보정', '특징 5개의 확률 모델 (보정 시 내 샘플 기준)', '단정할 수 없음. 2개 이상 성구 보정 권장'],
    ['호흡 안정도', '%, 초, 유형', '간접 추정', '음량 변동 · 유성음 지속 · 시작음 상승 시간', '호흡 압력(성문하압) 측정이 아님'],
    ['모음 · 해부도 자세', '아/어/오/우/으/이/에', '추정', 'F1·F2 최근접 모음, 모델 자세', '실제 혀·턱 위치를 촬영한 것이 아님'],
  ];
  $('#defTable').innerHTML = '<tr><th>지표</th><th>표기</th><th>상태</th><th>계산 개념</th><th>정확도에 영향 / 주의</th></tr>' + DEFS.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td><span class="tag ${r[2].startsWith('실측') ? 'live' : r[2].includes('보정') ? 'cal' : 'est'}">${r[2]}</span></td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join('');

  function noteOptions(sel, val) {
    let h = '';
    for (let m = 48; m <= 84; m++) h += `<option value="${m}">${dsp.midiName(m)}</option>`;
    sel.innerHTML = h; sel.value = String(val);
  }
  function bindSettings() {
    $('#sGain').value = S.gain; $('#sGainV').textContent = S.gain.toFixed(1) + '×';
    $('#sGate').value = S.gateDb; $('#sGateV').textContent = S.gateDb + ' dBFS';
    $('#sFmax').value = String(S.fmax);
    $('#sLabels').checked = S.labels;
    $$('input[name=voice]').forEach((r) => (r.checked = r.value === S.voice));
    noteOptions($('#sP1'), S.p1); noteOptions($('#sP2'), S.p2);
    $('#sP1').disabled = $('#sP2').disabled = S.voice !== 'custom';
  }
  $('#sGain').oninput = (e) => { S.gain = +e.target.value; AU.setGain(S.gain); $('#sGainV').textContent = S.gain.toFixed(1) + '×'; saveS(); };
  $('#sGate').oninput = (e) => { S.gateDb = +e.target.value; $('#sGateV').textContent = S.gateDb + ' dBFS'; saveS(); };
  $('#sFmax').onchange = (e) => { S.fmax = +e.target.value; saveS(); sgram.reset(); };
  $('#sLabels').onchange = (e) => { S.labels = e.target.checked; saveS(); AN.setLabels(S.labels); $('#btnLabels').classList.toggle('on', S.labels); };
  $$('input[name=voice]').forEach((r) => (r.onchange = () => {
    S.voice = r.value;
    if (R.PRESETS[S.voice]) { S.p1 = R.PRESETS[S.voice].p1; S.p2 = R.PRESETS[S.voice].p2; }
    saveS(); bindSettings(); R.reset();
  }));
  $('#sP1').onchange = (e) => { S.p1 = +e.target.value; if (S.p2 <= S.p1) S.p2 = S.p1 + 3; saveS(); bindSettings(); };
  $('#sP2').onchange = (e) => { S.p2 = +e.target.value; if (S.p2 <= S.p1) S.p1 = S.p2 - 3; saveS(); bindSettings(); };
  $('#sDevice').onchange = (e) => { S.deviceId = e.target.value; saveS(); if (AU.running) startMic(); };
  $('#sNoise').onclick = () => {
    if (!AU.running) { $('#sNoiseMsg').textContent = '먼저 MIC를 연결하세요.'; return; }
    st.noiseMeas = { t0: performance.now(), vals: [] };
    $('#sNoiseMsg').textContent = '측정 중… 2초간 조용히 해 주세요.';
  };
  function noiseStep(fr, now) {
    const m = st.noiseMeas;
    if (!m) return;
    m.vals.push(fr.db);
    if (now - m.t0 > 2000) {
      st.noiseMeas = null;
      const v = m.vals.sort((a, b) => a - b);
      const n = v[Math.floor(v.length * 0.9)];
      S.gateDb = Math.round(clamp(n + 8, -75, -30));
      saveS(); bindSettings();
      $('#sNoiseMsg').textContent = `주변 소음 약 ${Math.round(n)} dBFS → 소음 게이트 ${S.gateDb} dBFS 로 설정했어요.`;
    }
  }
  $('#sWelcome').onclick = () => $('#welcome').classList.remove('hidden');
  $('#sResetAll').onclick = () => {
    if (!confirm('설정을 기본값으로 되돌릴까요? (개인 보정 데이터는 유지)')) return;
    const w = S.welcomed; S = Object.assign({}, DEF, { welcomed: w }); saveS(); bindSettings(); AU.setGain(S.gain); AN.setLabels(S.labels); renderTarget();
  };

  /* ================= 탭 ================= */
  function setTab(t) {
    st.tab = t;
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    $$('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + t));
    if (t === 'monitor') sgram.reset();
    if (t === 'calib') renderCalTable();
    if (t === 'train') lastTipKey = '';
  }
  $$('#tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

  /* ================= 처음 안내 ================= */
  $('#wLater').onclick = () => { S.welcomed = true; saveS(); $('#welcome').classList.add('hidden'); };
  $('#wStart').onclick = () => { S.welcomed = true; saveS(); $('#welcome').classList.add('hidden'); startMic(); };

  /* ================= 앱 설치 (PWA) ================= */
  let deferredPrompt = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function renderInstall() {
    const msg = $('#sInstallMsg');
    const wBtn = $('#wInstall'), sBtn = $('#sInstall');
    if (isStandalone()) { sBtn.classList.add('hidden'); wBtn.classList.add('hidden'); msg.textContent = '✓ 앱으로 실행 중이에요.'; return; }
    if (deferredPrompt) { sBtn.classList.remove('hidden'); wBtn.classList.remove('hidden'); msg.textContent = ''; return; }
    wBtn.classList.add('hidden');
    if (isIOS) { sBtn.classList.add('hidden'); msg.innerHTML = 'Safari 아래쪽 <b>공유(□↑) ▸ 홈 화면에 추가</b>를 누르면 설치돼요.'; }
    else if (location.protocol === 'file:') { sBtn.classList.add('hidden'); msg.textContent = '설치는 깃허브 페이지 주소(https://racoroco.github.io/sorigil/)에서 가능해요.'; }
    else { sBtn.classList.add('hidden'); msg.textContent = '브라우저 메뉴(⋮) ▸ "앱 설치" 또는 "홈 화면에 추가"로 설치할 수 있어요.'; }
  }
  async function doInstall() {
    if (!deferredPrompt) { renderInstall(); return; }
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (_) {}
    deferredPrompt = null; renderInstall();
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; renderInstall(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; renderInstall(); });
  $('#sInstall').onclick = doInstall;
  $('#wInstall').onclick = doInstall;
  renderInstall();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !Q.has('selftest') && !Q.has('nosw')) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }

  /* ================= 시작 ================= */
  bindSettings();
  renderTarget();
  renderCalRegs();
  renderTrivia();
  showToday(false);
  if (!AU.supported()) banner('err', MSG.unsupported, 'mic');
  if (Q.get('tab')) setTab(Q.get('tab'));
  if (Q.has('sim')) runSim(+Q.get('sim') || 8);
  if (Q.has('autostart')) startMic();
  else if (!S.welcomed && !Q.has('selftest') && !Q.has('sim')) $('#welcome').classList.remove('hidden');
  requestAnimationFrame(tick);

  /* ================= 시뮬레이션 (?sim=초) — 마이크 없이 합성 음성으로 화면 시험 ================= */
  function runSim(secs) {
    const sr = 48000;
    AU.simInit(sr);
    const A_ = [[730, 80], [1090, 90], [2440, 110], [3300, 140]], I_ = [[290, 60], [2250, 100], [3000, 140], [3600, 160]], U_ = [[340, 60], [870, 80], [2250, 120], [3300, 150]];
    const plan = [
      [1.6, 220, A_, 0, 0, 35], [0.25], [1.8, 196, A_, 0.1, 392, 0], [0.25], [1.4, 262, I_, 0, 0, 20], [0.2], [1.6, 330, U_, 0.9, 350, 0], [0.4],
      [1.5, 349, A_, 0.05, 0, 30], [0.3],
    ];
    const chunks = [];
    let total = 0;
    while (total < secs * sr) {
      for (const p of plan) {
        const n = Math.round((p[0] || 0.2) * sr);
        let x;
        if (p.length === 1) { x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * 0.002; }
        else {
          x = dsp.synthVowel(sr, n, p[1], p[2], p[3], 0, p[4] || 0, p[5]);
          for (let i = 0; i < n; i++) x[i] *= Math.min(1, i / (0.04 * sr), (n - i) / (0.06 * sr));
        }
        chunks.push(x); total += n;
        if (total >= secs * sr) break;
      }
    }
    const all = new Float32Array(total);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    const now = performance.now();
    const t0 = now - (total / sr) * 1000;
    let nextAna = -Infinity;
    for (let pos = 0; pos + 1024 <= total; pos += 1024) {
      AU.feed(all.subarray(pos, pos + 1024));
      const t = t0 + ((pos + 1024) / sr) * 1000;
      if (AU.total >= 4096 && t >= nextAna) {
        nextAna = t + 28;
        const keep = st.tab;
        analyzeStep(t);
        if (keep === 'train') st.coach = C.update(S.target, st.fs, cfg(), R.breath, t);
      }
    }
    st.frT = performance.now() + 3600e3;
    st.sessionMs = (total / sr) * 1000;
    $('#micBtn').className = 'mic on'; $('#micLabel').textContent = '시뮬레이션';
    AU.paused = true; st.pauseAt = now;
    if (Q.has('simdebug')) {
      const h = st.hist;
      const v = h.filter((x) => x.midi != null);
      $('#selftest').textContent = JSON.stringify({ total, n: h.length, voiced: v.length, first: h[0] && (now - h[0].t), last: h.length && (now - h[h.length - 1].t), t0: now - t0, sample: h.filter((_, i) => i % 25 === 0).map((x) => [Math.round(now - x.t), x.midi && +x.midi.toFixed(1), x.reg]) });
      $('#selftest').classList.remove('hidden');
    }
  }

  /* ================= 자체 시험 (?selftest) ================= */
  if (Q.has('selftest')) {
    const out = [];
    const sr = 48000;
    const cases = [
      { name: "'아' 남성 A3 220Hz", f0: 220, fm: [[730, 80], [1090, 90], [2440, 120], [3400, 150]], noise: 0 },
      { name: "'이' 남성 C3 131Hz", f0: 131, fm: [[290, 60], [2250, 100], [3000, 150], [3600, 180]], noise: 0 },
      { name: "'우' 남성 G3 196Hz", f0: 196, fm: [[340, 60], [870, 80], [2250, 120], [3300, 150]], noise: 0 },
      { name: "'아' 여성 A4 440Hz", f0: 440, fm: [[850, 90], [1250, 100], [2800, 140], [3800, 160]], noise: 0 },
      { name: "숨 약간 '아' 220Hz", f0: 220, fm: [[730, 80], [1090, 90], [2440, 120], [3400, 150]], noise: 0.12 },
      { name: "숨 섞인 '아' 220Hz", f0: 220, fm: [[730, 80], [1090, 90], [2440, 120], [3400, 150]], noise: 0.22 },
      { name: "극단적 숨 '아' 220Hz", f0: 220, fm: [[730, 80], [1090, 90], [2440, 120], [3400, 150]], noise: 0.35 },
      { name: 'E2 82Hz 저음', f0: 82.4, fm: [[600, 80], [1000, 90], [2400, 120]], noise: 0 },
      { name: 'C6 1047Hz 고음', f0: 1046.5, fm: [[1100, 120], [1600, 140], [3000, 160]], noise: 0 },
    ];
    for (const c of cases) {
      const x = dsp.synthVowel(sr, 4096, c.f0, c.fm, c.noise);
      const t0 = performance.now();
      const fr = dsp.analyze(x, sr, { gateDb: -60 });
      const ms = performance.now() - t0;
      out.push({
        case: c.name, ms: +ms.toFixed(2), voiced: fr.voiced, f0: fr.f0 && +fr.f0.toFixed(1), errCent: fr.f0 ? Math.round(1200 * Math.log2(fr.f0 / c.f0)) : null,
        note: fr.f0 ? dsp.midiName(fr.midi) : null, db: +fr.db.toFixed(1), F1: fr.F1 && Math.round(fr.F1), F2: fr.F2 && Math.round(fr.F2), vowel: fr.vowel && fr.vowel.v,
        h1h2: fr.h1h2 && +fr.h1h2.toFixed(1), drive: fr.drive && +fr.drive.toFixed(2), ring: fr.ring && +fr.ring.toFixed(2), air: fr.air && +fr.air.toFixed(2), grit: fr.grit && +fr.grit.toFixed(2), hnr: fr.hnr && +fr.hnr.toFixed(1), cpp: fr.cpp && +fr.cpp.toFixed(1),
      });
    }
    // 성능: 같은 프레임 60회 평균
    {
      const x = dsp.synthVowel(sr, 4096, 220, cases[0].fm, 0.05);
      for (let i = 0; i < 10; i++) dsp.analyze(x, sr, { gateDb: -60 });
      const t0 = performance.now();
      for (let i = 0; i < 60; i++) dsp.analyze(x, sr, { gateDb: -60 });
      const per = (performance.now() - t0) / 60;
      const parts = {};
      let t1 = performance.now(); for (let i = 0; i < 60; i++) dsp.yin(x, sr, 65, 1400); parts.yin = +((performance.now() - t1) / 60).toFixed(2);
      t1 = performance.now(); for (let i = 0; i < 60; i++) dsp.formants(x, sr); parts.formants = +((performance.now() - t1) / 60).toFixed(2);
      out.push({ case: '성능(ms/프레임)', analyze: +per.toFixed(2), parts });
    }
    // 무음 / 잡음
    const sil = new Float32Array(4096);
    out.push({ case: '무음', voiced: dsp.analyze(sil, sr, { gateDb: -55 }).voiced, active: dsp.analyze(sil, sr, { gateDb: -55 }).active });
    const nz = new Float32Array(4096).map(() => (Math.random() * 2 - 1) * 0.05);
    const nfr = dsp.analyze(nz, sr, { gateDb: -55 });
    out.push({ case: '백색잡음', voiced: nfr.voiced, active: nfr.active, air: nfr.air });
    // 분류기 & 코치 연기
    const fr0 = dsp.analyze(dsp.synthVowel(sr, 4096, 220, cases[0].fm, 0), sr, { gateDb: -60 });
    const rg = R.classify(fr0, { p1: 62, p2: 67, gateDb: -60 });
    const co = C.update('head', fr0, { p1: 62, p2: 67, gateDb: -60 }, R.breath, 1000);
    out.push({ case: '분류기(220Hz 아)', prob: rg && rg.prob.map((p) => +p.toFixed(2)), level: rg && rg.level, coachHead: co.tips.map((t) => t.title) });
    // 개인 보정: 가짜 샘플로 보정 → 분류가 내 샘플 쪽으로 바뀌는지 (저장소는 원래대로 복구)
    {
      const saved = JSON.stringify(R.store);
      const cfgT = { p1: 62, p2: 67, gateDb: -60 };
      R.clearAll();
      const jit = (v, d) => v + (Math.random() * 2 - 1) * d;
      const mk = (midi, h, dr, ai, ri) => Array.from({ length: 60 }, () => [jit(midi, 1), jit(h, 1.5), jit(dr, 0.05), jit(ai, 0.04), jit(ri, 0.05)]);
      // 이 사용자는 '흉성'에서도 H1–H2가 높고(+8dB), 믹스는 Drive가 낮다고 가정
      R.addTake('chest', mk(57, 8, 0.55, 0.12, 0.4), { memo: 'test' });
      R.addTake('mix', mk(66, 4, 0.35, 0.1, 0.55), { memo: 'test' });
      const probe = { voiced: true, midi: 57, f0: 220, h1h2: 8, drive: 0.55, air: 0.12, ring: 0.4, aper: 0.05, db: -20 };
      R.reset();
      const a = R.classify(probe, cfgT);
      const nCal = R.calibratedCount(cfgT);
      const rng = C.range('mix', cfgT);
      R.store = JSON.parse(saved); R.save(); R.reset();
      out.push({ case: '개인 보정 (흉성 H1–H2 8dB 사용자)', nCal, prob: a.prob.map((p) => +p.toFixed(2)), top: R.REGS[a.top].ko, mixRangeCalibrated: rng.calibrated, mixDrive: rng.r.drive.map((v) => +v.toFixed(2)) });
    }
    const txt = JSON.stringify(out, null, 1);
    $('#selftest').textContent = txt;
    $('#selftest').classList.remove('hidden');
    document.title = 'SELFTEST_DONE';
  }
})();
