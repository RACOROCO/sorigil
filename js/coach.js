/* 소리길 SORIGIL — 트레이닝 코치 (coach.js)
 * 목표 성구를 고르면, 현재 소리의 지표를 목표 범위와 비교해 "어떻게 발성하면 좋은지" 도움말을 고른다.
 * 도움말은 일반적인 발성 교육 내용을 바탕으로 한 참고 안내이며, 보컬 선생님의 지도를 대신하지 않는다.
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});
  const R = VOX.register;
  const { clamp } = VOX.dsp;

  const C = {};
  VOX.coach = C;

  // 기본 목표 범위 [하한, 상한] — z, h1h2, drive, air, ring
  C.RANGES = {
    chest: { z: [-2.2, 0.3], h1h2: [-6, 5], drive: [0.5, 1], air: [0, 0.3], ring: [0.35, 1] },
    mix: { z: [-0.2, 1.7], h1h2: [-4, 6], drive: [0.4, 0.8], air: [0, 0.3], ring: [0.45, 1] },
    head: { z: [0.6, 3.2], h1h2: [3, 11], drive: [0.18, 0.55], air: [0, 0.35], ring: [0.3, 1] },
    falsetto: { z: [0.3, 3.2], h1h2: [8, 25], drive: [0, 0.35], air: [0.3, 0.8], ring: [0, 0.55] },
  };
  // 목표별로 어떤 지표가 더 중요한지 (도움말 우선순위)
  const IMPORTANCE = {
    chest: { z: 1.3, air: 1.2, drive: 1.1, h1h2: 1.0, ring: 0.6 },
    mix: { drive: 1.3, air: 1.2, z: 1.0, h1h2: 1.0, ring: 0.9 },
    head: { drive: 1.3, z: 1.1, air: 1.1, h1h2: 1.0, ring: 0.7 },
    falsetto: { drive: 1.3, h1h2: 1.1, air: 1.0, z: 0.8, ring: 0.3 },
  };

  C.TARGETS = {
    chest: {
      title: '흉성 (Chest)',
      sub: '말하는 목소리의 무게가 실린 단단한 저·중음',
      feel: '가슴에 손을 얹으면 진동이 느껴지고, 말하듯 편안하며 또렷한 소리',
      drills: [
        { name: '부르듯 말하기', how: "멀리 있는 친구를 '헤이!' 하고 부르듯 → 같은 높이로 '아~' 길게 이어 보기" },
        { name: '5도 하행 스케일', how: "'마-마-마-마-마'로 솔-파-미-레-도. 말하는 높이 근처에서 시작" },
        { name: '스타카토 → 레가토', how: "'아! 아! 아!' 짧고 또렷하게 5회 → 그 접촉감 그대로 길게" },
      ],
      caution: '흉성을 전환 구간 위로 억지로 끌어올리면 목이 조입니다. 음이 높아지면 믹스로 넘기세요.',
    },
    mix: {
      title: '믹스보이스 (Mix)',
      sub: '흉성의 단단함과 두성의 가벼움을 섞어 전환 구간을 끊김 없이',
      feel: '고음에서도 말하는 듯한 심지가 있지만, 목으로 밀지 않는 가볍고 밝은 소리',
      drills: [
        { name: "'응(ng)' 사이렌", how: "콧소리 '응~'으로 저음→고음→저음 미끄러지기. 뒤집히는 지점을 부드럽게" },
        { name: "'냐/Nay' 트왱 스케일", how: "밝고 약간 얄미운 '냐-냐-냐'로 1-3-5-3-1. 전환 구간 근처에서" },
        { name: '모음 좁히기', how: "같은 음에서 '아' → '어' → '으' 로 바꾸며 소리가 가장 편한 모음 찾기" },
      ],
      caution: '믹스는 볼륨 경쟁이 아닙니다. 크게 밀수록 흉성으로 무거워지기 쉬워요.',
    },
    head: {
      title: '두성 (Head)',
      sub: '성대가 얇게 길어지며 붙어 있는, 가볍고 맑은 고음',
      feel: '머리 위·얼굴 앞쪽으로 소리가 뜨는 느낌, 목에는 힘이 거의 없음',
      drills: [
        { name: "부엉이 '후~'", how: "높은 음에서 '후~' 하고 아래로 미끄러지기(글리산도). 숨이 아닌 맑은 소리로" },
        { name: '립트릴 옥타브', how: '입술을 부르르 떨며 1-8-1 옥타브 사이렌. 목 힘 없이 높은 음 통과' },
        { name: "'이/우' 좁은 모음", how: "고음을 '이'나 '우'로 가볍게 → 같은 음에서 '아'로 천천히 열기" },
      ],
      caution: '두성에서 목으로 밀면 소리가 조이고 쉽게 피로해집니다. 볼륨을 낮추는 쪽이 정답일 때가 많아요.',
    },
    falsetto: {
      title: '가성 (Falsetto)',
      sub: '성대 가장자리만 가볍게 떨리는, 숨이 섞인 부드러운 고음',
      feel: '피리·플루트 같은 부드러운 소리, 숨이 약간 섞이고 힘이 거의 들지 않음',
      drills: [
        { name: "한숨 '하~'", how: "가볍게 한숨 쉬듯 높은 음에서 '하~' 하고 내려오기" },
        { name: "플루트 '후-'", how: "입을 동그랗게 '후-'. 바람 소리만 나지 않게 맑은 음정 유지" },
        { name: '가성 ↔ 두성 오가기', how: '같은 음에서 숨 섞인 가성 → 조금 더 또렷한 두성으로 천천히 오가기' },
      ],
      caution: '숨을 너무 많이 쓰면 금방 어지럽거나 목이 마를 수 있어요. 짧게 쉬어 가며 연습하세요.',
    },
  };

  // tips[target][feature][dir]  dir: 'lo' (현재가 목표보다 낮음) / 'hi' (높음)
  const T = {
    chest: {
      z: { hi: ['흉성으로 버티기엔 음이 높아요', '지금 음은 흉성 영역 위쪽(전환 구간)이에요. 흉성을 끌어올리면 목이 조여요. 음을 2~3음 낮추거나, 이 높이에서는 목표를 \'믹스\'로 바꿔 보세요.', "'솔-파-미-레-도' 하행으로 흉성 음역 안에서 연습"] },
      air: { hi: ['숨이 새고 있어요', '흉성은 성대가 충분히 붙어야 단단해져요. 숨을 더 넣지 말고 말하듯 또렷하게 시작하세요.', "'아! 아!' 짧게 끊어 내기 5회 → 그 느낌으로 길게"] },
      drive: {
        lo: ['소리가 가볍고 얇아요', '말할 때의 톤으로 무게를 조금 더 싣고, 볼륨을 10~20% 올려 보세요.', "'헤이!' 부르기 → 같은 높이로 '아~'"],
        hi: ['아주 세게 밀고 있어요', '흉성은 볼륨을 낮춰도 유지돼요. 목이나 턱에 힘이 들어가면 바로 70% 볼륨으로 낮추세요.', '같은 음을 70% 볼륨으로 3회'],
      },
      h1h2: { hi: ['두성·가성 질감이 섞였어요', '성대가 얇게만 닿고 있어요. 가슴에 손을 얹고 진동을 느끼며, 말하는 목소리 높이에서 다시 시작해 보세요.', "낮은 '음~' 허밍으로 가슴 진동 확인 → '마'"] },
      ring: { lo: ['소리가 뒤로 먹혀요', '모음을 밝게, 앞니 뒤쪽으로 소리를 보낸다는 느낌으로. 입꼬리를 살짝 올리면 도움이 돼요.', "'냐-냐-냐' 밝은 모음 반복"] },
    },
    mix: {
      z: {
        lo: ['믹스 연습엔 음이 조금 낮아요', '믹스는 흉성과 두성이 만나는 전환 구간에서 의미가 커요. 2~3음 올려 보세요.', "'응' 사이렌으로 전환 구간을 오가기"],
        hi: ['꽤 높은 음이에요', '이 높이에서는 두성 비중이 커지는 게 자연스러워요. 볼륨을 조금 낮추고 가볍게 유지하세요.', "'냐' 트왱으로 가볍게 1-3-5"],
      },
      air: { hi: ['숨이 새서 가성 쪽으로 빠지고 있어요', "믹스는 성대 접촉을 유지한 채 가볍게 가는 소리예요. 콧소리 'ㅇ(응)'으로 접촉감을 잡고 모음을 열어 보세요.", "'응~'(ng) → '아' 로 열기, 저음→고음 사이렌"] },
      drive: {
        hi: ['흉성을 밀어 올리고 있어요', "무게가 너무 실렸어요(풀 체스트). 볼륨을 살짝 줄이고 모음을 좁게('아'→'어'·'으' 쪽) 바꿔 보세요. 턱 힘도 빼고요.", "'아'→'어' 모음 바꿔 5도 스케일"],
        lo: ['소리가 너무 가벼워요', "두성/가성 쪽으로 기울었어요. 말하는 톤의 단단함을 조금 섞어 주세요. 트왱('냐') 소리가 도움이 돼요.", "마녀 웃음 '냐하하' → 같은 느낌으로 '냐-냐-냐'"],
      },
      h1h2: {
        hi: ['얇은 가장자리만 울려요', "가성 성분이 많아요. 성대를 살짝 더 붙이는 느낌으로 '에' 모음을 시도해 보세요.", "'에-에-에' 스타카토 → 레가토"],
        lo: ['접촉이 두꺼워요', '흉성 쪽 무게가 남아 있어요. 볼륨을 낮추고 가볍게 띄워 보세요.', "'우' 모음으로 가볍게 같은 음"],
      },
      ring: { lo: ['울림(링)이 부족해요', "믹스는 밝은 울림이 받쳐줘야 버텨요. 콧등·앞니 쪽으로 소리를 모으는 느낌으로 'Nay(네이)' 연습을 해 보세요.", "'Nay nay nay' 트왱 스케일"] },
    },
    head: {
      z: { lo: ['두성 연습엔 음이 낮아요', '두성 감각은 전환 구간 위에서 찾기 쉬워요. 음을 올리거나 고음에서 하행하며 연습하세요.', "부엉이 '후~' 고음에서 하행"] },
      drive: { hi: ['목으로 밀고 있어요', "두성은 힘보다 가벼움이에요. 볼륨을 줄이고 '우'·'이' 같은 좁은 모음으로, 하품 시작할 때처럼 목 안을 여세요.", '립트릴로 옥타브 사이렌'] },
      air: { hi: ['숨이 많이 새요', "두성도 성대는 붙어 있어야 맑아요. 'ㅇ(응)' 허밍에서 출발해 숨 대신 소리로 채워 보세요.", "'응'→'이' 허밍 열기"] },
      h1h2: {
        hi: ['가성 쪽으로 넘어갔어요', "숨 섞인 플루트 같은 소리가 됐어요. 소리의 '심지'를 살짝 더 또렷하게, '이' 모음으로 접촉을 늘려 보세요.", "가성 '후' → 같은 음에서 '이'로 또렷하게"],
        lo: ['흉성 무게가 끌려 올라왔어요', '두성에 비해 접촉이 두꺼워요. 볼륨을 줄이고 머리 위쪽으로 띄운다는 느낌으로 가볍게.', "'우~' 가볍게, 같은 음 3회"],
      },
      ring: { lo: ['앞쪽 울림이 약해요', "소리가 뒤로만 빠지면 힘이 없어요. 'ㅁ' 허밍으로 입술·코끝 진동을 느낀 뒤 열어 보세요.", "'음~마' 허밍 후 열기"] },
    },
    falsetto: {
      z: { lo: ['가성은 보통 높은 음역에서 써요', '낮은 음에서도 가성은 낼 수 있지만, 연습 효과는 전환 구간 위에서 커요.', "한숨 '하~' 고음에서 하행"] },
      drive: { hi: ['성대가 너무 단단히 붙어 있어요', "지금은 두성·믹스에 가까워요. 숨을 조금 더 섞고 부엉이 '후~'처럼 부드럽게 내 보세요.", "한숨 쉬듯 '하~'"] },
      h1h2: { lo: ['접촉이 두꺼워요', '가성은 성대 가장자리만 가볍게 떨려요. 볼륨을 낮추고 숨을 조금 더 실어 보세요.', "'후-' 플루트 소리"] },
      air: {
        hi: ['숨이 지나치게 많아요', '바람 소리만 나면 성대가 너무 벌어진 상태예요. 맑은 피리 소리를 목표로 숨을 조금 줄이세요.', "'후-'에서 음정이 또렷해질 때까지 숨 줄이기"],
        lo: ['가성치고 단단해요', '숨이 거의 섞이지 않았어요. 힘을 빼고 한숨 섞인 소리로 바꿔 보세요.', "'하~' 한숨 소리"],
      },
    },
  };

  /** 목표 범위 (개인 보정 데이터가 있으면 평균 ± 1.2 표준편차) */
  C.range = function (target, cfg) {
    const base = C.RANGES[target];
    const st = R.stats(target, cfg);
    if (!st) return { r: base, calibrated: false };
    const out = {};
    R.FEAT.forEach((f, i) => {
      const lo = st.m[i] - 1.2 * st.s[i], hi = st.m[i] + 1.2 * st.s[i];
      out[f] = [lo, hi];
    });
    // 숨소리/드라이브는 0..1 로 자르기
    ['drive', 'air', 'ring'].forEach((f) => { out[f] = [clamp(out[f][0], 0, 1), clamp(out[f][1], 0, 1)]; });
    return { r: out, calibrated: true };
  };

  /** 지표별 비교 결과 */
  C.compare = function (target, fr, cfg) {
    const { r, calibrated } = C.range(target, cfg);
    const x = R.featVec(fr, cfg);
    const rows = R.FEAT.map((f, i) => {
      const [lo, hi] = r[f];
      const v = x[i];
      const width = Math.max(1e-6, hi - lo);
      let dir = null, dev = 0;
      if (v < lo) { dir = 'lo'; dev = (lo - v) / width; }
      else if (v > hi) { dir = 'hi'; dev = (v - hi) / width; }
      return { f, v, lo, hi, dir, dev, ok: !dir };
    });
    return { rows, calibrated };
  };

  /* ---------- 도움말 선택 (깜빡임 방지 유지 시간 포함) ---------- */
  const st = { cand: null, candSince: 0, shown: [], shownSince: 0, inRange: 0, inRangeRun: 0, lastT: 0, total: 0 };
  C.state = st;
  C.reset = function () { Object.assign(st, { cand: null, candSince: 0, shown: [], shownSince: 0, inRange: 0, inRangeRun: 0, lastT: 0, total: 0 }); };

  function tipFor(target, row) {
    const t = T[target][row.f];
    if (!t || !t[row.dir]) return null;
    const [title, body, drill] = t[row.dir];
    return { id: target + '.' + row.f + '.' + row.dir, title, body, drill, f: row.f, score: row.dev * (IMPORTANCE[target][row.f] || 1) };
  }

  /**
   * @returns {{tips: Array, cmp, status}}
   */
  C.update = function (target, fr, cfg, breath, t) {
    const dt = st.lastT ? Math.min(200, t - st.lastT) : 0;
    st.lastT = t;
    const tips = [];
    let cmp = null;
    if (fr.clip) tips.push({ id: 'clip', title: '입력이 잘리고 있어요 (클리핑)', body: '마이크와 거리를 조금 두거나 설정에서 입력 게인을 낮추세요. 잘린 소리는 분석이 부정확해져요.', drill: '', score: 99, kind: 'warn' });
    if (!fr.voiced) {
      if (!tips.length) tips.push({ id: 'idle', title: '목표 소리로 발성해 보세요', body: '편안한 모음(아·어·우)으로 2초 이상 길게 내면 분석이 시작돼요.', drill: '', score: 0, kind: 'idle' });
      st.inRangeRun = 0;
      return finish(tips, null, t);
    }
    st.total += dt;
    cmp = C.compare(target, fr, cfg);
    for (const row of cmp.rows) if (row.dir && row.dev > 0.08) { const tp = tipFor(target, row); if (tp) tips.push(tp); }
    if (breath && breath.wobble != null && breath.wobble > 45 && !breath.vibrato) {
      tips.push({ id: 'wobble', title: '음정이 흔들려요', body: "숨을 일정하게 내보내는 게 먼저예요. '스-' 소리로 8초 길게 호흡을 고른 뒤 다시 같은 음을 내 보세요.", drill: "'스-' 8초 → 같은 음 '아~' 4초", score: 0.6 });
    }
    if (fr.db > -6 && fr.drive > 0.85 && (target === 'head' || target === 'falsetto' || target === 'mix')) {
      tips.push({ id: 'loud', title: '볼륨이 매우 커요', body: '고음일수록 크게 밀면 목에 부담이 커져요. 볼륨을 줄여도 원하는 성구는 찾을 수 있어요.', drill: '같은 음을 절반 볼륨으로', score: 2, kind: 'warn' });
    }
    const allOk = cmp.rows.every((r) => r.ok || r.dev <= 0.08);
    if (allOk) { st.inRange += dt; st.inRangeRun += dt; }
    else st.inRangeRun = 0;
    if (!tips.length || (allOk && tips.every((x) => x.kind !== 'warn'))) {
      tips.unshift({ id: 'good', title: '좋아요! 목표 범위 안이에요', body: '이 감각을 기억하며 3초 이상 유지해 보세요. 편하게 유지된다면 음을 반음씩 옮겨 같은 느낌을 찾아보세요.', drill: '', score: 50, kind: 'good' });
    }
    return finish(tips, cmp, t);
  };

  function finish(tips, cmp, t) {
    tips.sort((a, b) => b.score - a.score);
    const key = tips.slice(0, 3).map((x) => x.id).join('|');
    if (key !== st.cand) { st.cand = key; st.candSince = t; }
    const shownKey = st.shown.map((x) => x.id).join('|');
    const urgent = tips.length && tips[0].kind === 'warn';
    // 같은 후보가 0.7초 이상 유지되고, 현재 표시된 도움말이 2초 이상 보였을 때만 교체
    if (!st.shown.length || urgent || (key !== shownKey && t - st.candSince > 700 && t - st.shownSince > 2000)) {
      if (key !== shownKey) { st.shown = tips.slice(0, 3); st.shownSince = t; }
    }
    return { tips: st.shown, cmp, inRange: st.inRange, inRangeRun: st.inRangeRun, total: st.total };
  }
})();
