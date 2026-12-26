/* 소리길 SORIGIL — 마이크 입력 (audio.js)
 * getUserMedia → (소프트웨어 게인) → ScriptProcessor 로 모든 샘플을 링버퍼에 저장.
 * file:// 로 열어도 동작하도록 AudioWorklet / ES module 을 쓰지 않는다.
 * 음성 데이터는 브라우저 메모리 안에서만 처리되고 어디로도 전송되지 않는다.
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});

  const A = {
    ctx: null, stream: null, src: null, gain: null, proc: null, sink: null,
    sr: 48000, running: false, paused: false,
    ring: null, ringLen: 0, write: 0, total: 0,
    // 파형 표시용 5ms 단위 최소/최대 요약
    binSize: 240, binCount: 2400, wmin: null, wmax: null, binWrite: 0, binTotal: 0,
    curMin: 1, curMax: -1, curN: 0,
    deviceId: null, gainValue: 1, lastError: null,
    onstate: null,
  };
  VOX.audio = A;

  function emit(state, detail) {
    if (A.onstate) A.onstate(state, detail);
  }

  A.supported = function () {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  };

  A.listDevices = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  };

  A.start = async function (deviceId) {
    if (!A.supported()) {
      emit('unsupported');
      throw new Error('unsupported');
    }
    if (A.running) A.stop();
    emit('requesting');
    // 휴대폰(특히 iOS)은 사용자 터치 직후에 만든 AudioContext만 소리를 처리하므로, 권한 요청 전에 먼저 만든다
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    try { ctx.resume(); } catch (_) {}
    const constraints = {
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    };
    if (deviceId) constraints.audio.deviceId = { exact: deviceId };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) {
      try { ctx.close(); } catch (_) {}
      A.lastError = e;
      const name = e && e.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') emit('denied', e);
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') emit('notfound', e);
      else if (name === 'NotReadableError') emit('busy', e);
      else emit('error', e);
      throw e;
    }
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_) {} }
    A.ctx = ctx;
    A.stream = stream;
    A.sr = ctx.sampleRate;
    A.ringLen = Math.round(A.sr * 12);
    A.ring = new Float32Array(A.ringLen);
    A.write = 0; A.total = 0;
    A.binSize = Math.max(1, Math.round(A.sr * 0.005));
    A.wmin = new Float32Array(A.binCount);
    A.wmax = new Float32Array(A.binCount);
    A.binWrite = 0; A.binTotal = 0; A.curMin = 1; A.curMax = -1; A.curN = 0;

    A.src = ctx.createMediaStreamSource(stream);
    A.gain = ctx.createGain();
    A.gain.gain.value = A.gainValue;
    A.proc = ctx.createScriptProcessor(1024, 1, 1);
    A.sink = ctx.createGain();
    A.sink.gain.value = 0; // 스피커로 되돌려 보내지 않음(하울링 방지)
    A.proc.onaudioprocess = onProcess;
    A.src.connect(A.gain);
    A.gain.connect(A.proc);
    A.proc.connect(A.sink);
    A.sink.connect(ctx.destination);

    const track = stream.getAudioTracks()[0];
    A.deviceId = track && track.getSettings ? track.getSettings().deviceId : deviceId;
    A.trackLabel = track ? track.label : '';
    if (track) track.onended = () => { A.stop(); emit('ended'); };
    A.running = true;
    A.paused = false;
    emit('running');
  };

  function onProcess(e) {
    if (A.paused) return;
    A.feed(e.inputBuffer.getChannelData(0));
  }
  /** 시험/데모용: 마이크 없이 버퍼를 준비 */
  A.simInit = function (sr) {
    A.sr = sr;
    A.ringLen = Math.round(sr * 12);
    A.ring = new Float32Array(A.ringLen);
    A.write = 0; A.total = 0;
    A.binSize = Math.max(1, Math.round(sr * 0.005));
    A.wmin = new Float32Array(A.binCount);
    A.wmax = new Float32Array(A.binCount);
    A.binWrite = 0; A.binTotal = 0; A.curMin = 1; A.curMax = -1; A.curN = 0;
    A.running = true; A.sim = true;
  };
  A.feed = function (x) {
    const ring = A.ring, L = A.ringLen;
    let w = A.write;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      ring[w] = v;
      w++; if (w >= L) w = 0;
      if (v < A.curMin) A.curMin = v;
      if (v > A.curMax) A.curMax = v;
      if (++A.curN >= A.binSize) {
        A.wmin[A.binWrite] = A.curMin;
        A.wmax[A.binWrite] = A.curMax;
        A.binWrite = (A.binWrite + 1) % A.binCount;
        A.binTotal++;
        A.curMin = 1; A.curMax = -1; A.curN = 0;
      }
    }
    A.write = w;
    A.total += x.length;
  }

  /** 가장 최근 n 샘플을 out 에 복사 */
  A.latest = function (n, out) {
    if (!A.ring) return null;
    out = out && out.length === n ? out : new Float32Array(n);
    const L = A.ringLen;
    let r = A.write - n;
    if (r < 0) r += L;
    for (let i = 0; i < n; i++) {
      out[i] = A.ring[r];
      r++; if (r >= L) r = 0;
    }
    return out;
  };

  A.setGain = function (g) {
    A.gainValue = g;
    if (A.gain) A.gain.gain.value = g;
  };

  A.stop = function () {
    try { if (A.proc) A.proc.onaudioprocess = null; } catch (_) {}
    try { if (A.src) A.src.disconnect(); } catch (_) {}
    try { if (A.gain) A.gain.disconnect(); } catch (_) {}
    try { if (A.proc) A.proc.disconnect(); } catch (_) {}
    try { if (A.sink) A.sink.disconnect(); } catch (_) {}
    if (A.stream) A.stream.getTracks().forEach((t) => t.stop());
    if (A.ctx) { try { A.ctx.close(); } catch (_) {} }
    A.ctx = A.stream = A.src = A.gain = A.proc = A.sink = null;
    const was = A.running;
    A.running = false;
    if (was) emit('stopped');
  };
})();
