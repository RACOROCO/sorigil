/* 소리길 SORIGIL — 발성 기관 설명용 해부도 (anatomy.js)
 * 머리·목 측면 단면을 네온 라인 도식(SVG)으로 그리고, 분석값에 따라 움직인다.
 *  - 혀·턱·입술: F1/F2 에 맞춘 "모델 조음 자세" (실제 혀 위치 측정이 아님)
 *  - 공기 흐름: 입력 레벨에 비례
 *  - 공명 표시: 대역 에너지 기반 참고 표시 (소리 위치 측정이 아님)
 *  - 성대 확대도: H1–H2·배음 기울기 기반 접촉 추정 (실제 접촉 측정이 아님)
 */
(function () {
  'use strict';
  const VOX = (window.VOX = window.VOX || {});
  const { clamp, norm } = VOX.dsp;
  const NS = 'http://www.w3.org/2000/svg';

  const AN = {};
  VOX.anatomy = AN;

  AN.PARTS = {
    nasal: { name: '비강', desc: '코 안쪽의 빈 공간. 연구개가 내려가면 공기와 소리가 이곳으로도 흘러 비음(ㅁ·ㄴ·ㅇ)이 된다.', tip: "허밍 'ㅁ'으로 코끝·입술이 간질간질한 진동을 느끼면 앞쪽 울림 감각을 찾는 데 도움이 된다." },
    palate: { name: '경구개', desc: '입천장 앞쪽의 단단한 뼈 부분. 혀끝과 혀 앞쪽이 닿거나 가까워지며 이·에 같은 모음과 자음을 만든다.', tip: '' },
    velum: { name: '연구개', desc: '입천장 뒤쪽의 말랑한 부분. 올라가면 코로 가는 길을 막아 입으로만 소리가 나가고, 내려가면 비음이 섞인다.', tip: '하품을 시작할 때처럼 목 안쪽이 넓어지는 느낌이 연구개가 올라간 상태와 비슷하다.' },
    tongue: { name: '혀', desc: '모음을 만드는 가장 중요한 조음기관. 혀의 높이와 앞뒤 위치가 F1·F2(모음 공명)를 바꾼다.', tip: '고음에서 혀뿌리가 뒤로 눌리면 소리가 막히기 쉽다. 혀끝은 아랫니 뒤에 가볍게.' },
    lips: { name: '입술', desc: '소리가 밖으로 나가는 출구. 오므리면(오·우) 공명이 낮아지고, 옆으로 벌리면(이) 밝아진다.', tip: '' },
    pharynx: { name: '인두', desc: '혀뿌리 뒤쪽의 관 모양 공간. 넓이와 길이가 소리의 깊이와 울림에 큰 영향을 준다.', tip: '' },
    epiglottis: { name: '후두개', desc: '음식을 삼킬 때 기도를 덮는 덮개. 그 아래쪽의 좁은 공간(후두개 주름)이 좁아지면 트왱처럼 밝은 소리가 난다.', tip: '' },
    folds: { name: '성대 / 성문', desc: '후두 안의 한 쌍의 주름. 숨이 지나갈 때 1초에 수백 번 열리고 닫히며 소리의 원천(음정)을 만든다. 두 성대 사이 틈이 성문.', tip: '두껍게 맞닿으면 흉성 쪽, 얇게 늘어나 가장자리만 닿으면 두성·가성 쪽 소리가 된다.' },
    larynx: { name: '후두', desc: '성대를 감싸는 연골 구조(갑상연골·윤상연골). 목의 "울대뼈"가 갑상연골이다. 높낮이가 음색에 영향을 준다.', tip: '' },
    trachea: { name: '기관', desc: '폐에서 성대까지 공기가 올라오는 관. 성대 아래 공간(성문하)의 압력이 소리의 힘이 된다.', tip: '' },
    lungs: { name: '폐 · 호흡', desc: '소리의 에너지원. 숨을 천천히 일정하게 내보내는 조절(호흡 지지)이 음량·음정 안정에 직결된다.', tip: '마이크로는 호흡 압력을 직접 잴 수 없다. 이 프로그램은 음량 안정도·지속 시간으로 간접 추정한다.' },
  };

  /* ---------- 좌표 유틸 ---------- */
  const PIV = [330, 215];
  function jawT(p, j) {
    const a = (j * 9 * Math.PI) / 180;
    const dx = p[0] - PIV[0], dy = p[1] - PIV[1];
    return [PIV[0] + dx * Math.cos(a) - dy * Math.sin(a), PIV[1] + dx * Math.sin(a) + dy * Math.cos(a) + j * 4];
  }
  const P = (p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1);

  function facePath(r) {
    const rp = r * 9;
    return `M 250 40 C 330 5, 470 0, 535 45 C 565 68, 578 95, 576 118 C 575 128, 580 135, 590 150 L 622 196 C 630 206, 624 216, 610 216 C 600 216, 594 220, 592 226 C ${596 + rp} 232, ${600 + rp} 238, ${600 + rp} 245 L ${586 + rp * 0.4} 249`;
  }
  function jawNeckPath(j, r) {
    const rp = r * 9;
    const pts = [
      [586 + rp * 0.4, 253], [598 + rp, 253], [602 + rp, 263], [598 + rp, 273], [588, 277], [582, 283],
      [592, 301], [592, 328], [572, 342], [540, 356], [500, 356], [478, 360],
    ].map((p) => jawT(p, j));
    const e = pts[11];
    return `M ${P(pts[0])} L ${P(pts[1])} C ${P(pts[2])}, ${P(pts[3])}, ${P(pts[4])} L ${P(pts[5])} C ${P(pts[6])}, ${P(pts[7])}, ${P(pts[8])} C ${P(pts[9])}, ${P(pts[10])}, ${P(e)} C ${(e[0] - 6).toFixed(1)} ${(e[1] + 6).toFixed(1)}, 468 368, 472 378 C 478 390, 486 402, 484 415 C 480 440, 472 480, 470 600`;
  }
  function lowerTeeth(j) {
    return 'M ' + [[566, 243], [580, 241], [582, 259], [568, 263]].map((p) => P(jawT(p, j))).join(' L ') + ' Z';
  }
  function tonguePath(h, f, j) {
    const rx = 343 + 14 * f;
    const px = 405 + 110 * f, py = 236 - 26 * h + 40 * j;
    const tip = jawT([550 + 4 * f, 252 - 6 * h * f], j);
    const ff = jawT([540, 282], j);
    const fb = jawT([440, 345], j);
    return `M 357 378 C 346 362, ${rx.toFixed(1)} 336, ${rx.toFixed(1)} 306 C ${rx.toFixed(1)} 266, ${(px - 72).toFixed(1)} ${py.toFixed(1)}, ${px.toFixed(1)} ${py.toFixed(1)} C ${(px + 58).toFixed(1)} ${py.toFixed(1)}, ${(tip[0] - 14).toFixed(1)} ${(tip[1] - 14).toFixed(1)}, ${P(tip)} C ${(tip[0] + 5).toFixed(1)} ${(tip[1] + 8).toFixed(1)}, ${(ff[0] + 2).toFixed(1)} ${(ff[1] - 6).toFixed(1)}, ${P(ff)} C ${(ff[0] - 40).toFixed(1)} ${(ff[1] + 18).toFixed(1)}, ${(fb[0] + 30).toFixed(1)} ${(fb[1] - 4).toFixed(1)}, ${P(fb)} C 410 362, 380 374, 357 378 Z`;
  }
  function airPath(j) {
    const my = 249 + 13 * j;
    return [[402, 600], [402, 540], [402, 470], [402, 426], [380, 398], [342, 368], [334, 320], [337, 272], [352, 240], [392, 223], [450, 218], [520, 222], [570, 238], [602, my], [650, my + 1], [705, my + 2]];
  }

  const LABELS = [
    ['nasal', 500, 162, 432, 92],
    ['palate', 520, 197, 640, 104],
    ['velum', 378, 232, 288, 160],
    ['tongue', 452, 256, 452, 306],
    ['lips', 603, 250, 660, 262],
    ['pharynx', 330, 300, 232, 292],
    ['epiglottis', 359, 345, 236, 350],
    ['folds', 395, 420, 226, 422],
    ['larynx', 456, 412, 540, 404],
    ['trachea', 436, 512, 540, 502],
    ['lungs', 515, 585, 612, 566],
  ];

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------- 생성 ---------- */
  AN.create = function (host, onPart) {
    const svg = el('svg', { viewBox: '0 0 720 600', class: 'anat-svg', preserveAspectRatio: 'xMidYMid meet' });
    svg.innerHTML = `
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        <filter id="glow2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
        <radialGradient id="gLow"><stop offset="0" stop-color="#3aa0ff" stop-opacity=".9"/><stop offset="1" stop-color="#3aa0ff" stop-opacity="0"/></radialGradient>
        <radialGradient id="gOral"><stop offset="0" stop-color="#2fd6c8" stop-opacity=".9"/><stop offset="1" stop-color="#2fd6c8" stop-opacity="0"/></radialGradient>
        <radialGradient id="gMask"><stop offset="0" stop-color="#9ff0ff" stop-opacity=".95"/><stop offset="1" stop-color="#7fe3ff" stop-opacity="0"/></radialGradient>
        <radialGradient id="gFold"><stop offset="0" stop-color="#ffd27a" stop-opacity="1"/><stop offset=".5" stop-color="#ff9a3c" stop-opacity=".6"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>
        <linearGradient id="gSkin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f2240"/><stop offset="1" stop-color="#0a1830"/></linearGradient>
      </defs>
      <g class="grid">${Array.from({ length: 13 }, (_, i) => `<line x1="${i * 60}" y1="0" x2="${i * 60}" y2="600"/>`).join('')}${Array.from({ length: 11 }, (_, i) => `<line x1="0" y1="${i * 60}" x2="720" y2="${i * 60}"/>`).join('')}</g>
      <g id="anResLow" opacity="0"><circle cx="402" cy="520" r="78" fill="url(#gLow)"/></g>
      <g id="anResOral" opacity="0"><ellipse cx="468" cy="238" rx="86" ry="44" fill="url(#gOral)"/></g>
      <g id="anResMask" opacity="0"><ellipse cx="560" cy="186" rx="62" ry="40" fill="url(#gMask)"/></g>
      <path class="skin" id="anSkin" d=""/>
      <path class="outline" id="anFace" d=""/>
      <path class="outline" d="M 250 40 C 190 75, 170 150, 180 215 C 188 265, 215 300, 250 325 C 262 380, 268 470, 270 600"/>
      <path class="outline" id="anJaw" d=""/>
      <g class="part" data-part="nasal">
        <path class="cavity nasal" d="M 400 198 C 398 165, 425 140, 470 133 C 520 127, 560 140, 585 175 C 590 185, 588 192, 580 196 C 540 190, 450 190, 400 198 Z"/>
        <path class="thin" d="M 432 162 C 470 151, 520 151, 548 166 M 426 178 C 470 170, 522 170, 562 182"/>
      </g>
      <path class="wall" d="M 400 198 C 385 190, 360 178, 335 180 C 322 230, 316 300, 322 360 C 326 400, 328 440, 330 470 L 330 600"/>
      <path class="thin dash" d="M 362 470 L 362 600"/>
      <g class="part" data-part="palate"><path class="bone" d="M 398 205 C 445 192, 520 190, 575 204 L 573 211 C 520 198, 445 200, 400 214 Z"/></g>
      <path class="tooth" d="M 568 207 L 584 209 L 586 229 L 574 231 Z"/>
      <path class="tooth" id="anLowTeeth" d=""/>
      <g class="part" data-part="velum"><path class="soft" id="anVelum" d="M 400 210 C 382 216, 364 234, 355 258 C 352 266, 360 268, 364 260 C 372 242, 386 228, 402 220 Z"/></g>
      <g class="part" data-part="tongue"><path class="tongue" id="anTongue" d=""/></g>
      <g class="part" data-part="epiglottis"><path class="soft" d="M 356 376 C 348 356, 350 332, 362 318 C 366 334, 364 356, 362 376 Z"/></g>
      <g class="part" data-part="larynx">
        <path class="cart" d="M 348 392 C 382 380, 430 378, 458 388 L 452 442 C 420 452, 382 452, 352 444 Z"/>
        <path class="cart" d="M 358 450 L 448 448 L 444 468 L 362 470 Z"/>
      </g>
      <g class="part" data-part="folds">
        <circle id="anFoldGlow" cx="402" cy="420" r="34" fill="url(#gFold)" opacity="0"/>
        <path class="fold" id="anFoldA" d="M 452 420 L 356 413"/>
        <path class="fold" id="anFoldB" d="M 452 420 L 356 427"/>
      </g>
      <g class="part" data-part="trachea">
        <path class="tube" d="M 368 472 L 368 560 M 436 472 L 436 560"/>
        ${Array.from({ length: 7 }, (_, i) => `<path class="thin" d="M 368 ${480 + i * 12} Q 402 ${486 + i * 12} 436 ${480 + i * 12}"/>`).join('')}
        <path class="tube" d="M 368 560 C 360 572, 340 584, 320 600 M 436 560 C 444 572, 466 584, 488 600"/>
      </g>
      <g class="part" data-part="lungs">
        <path class="lung" d="M 236 600 C 242 568, 276 546, 312 554 C 336 560, 348 584, 350 600 Z"/>
        <path class="lung" d="M 454 600 C 458 580, 474 558, 506 554 C 542 550, 568 574, 572 600 Z"/>
      </g>
      <g id="anAir"></g>
      <g class="part" data-part="lips"><circle cx="600" cy="250" r="16" fill="transparent"/></g>
      <g id="anLabels"></g>
    `;
    host.appendChild(svg);
    AN.svg = svg;
    AN.e = {
      face: svg.querySelector('#anFace'), jaw: svg.querySelector('#anJaw'), skin: svg.querySelector('#anSkin'),
      tongue: svg.querySelector('#anTongue'), teeth: svg.querySelector('#anLowTeeth'),
      foldGlow: svg.querySelector('#anFoldGlow'), foldA: svg.querySelector('#anFoldA'), foldB: svg.querySelector('#anFoldB'),
      resLow: svg.querySelector('#anResLow'), resOral: svg.querySelector('#anResOral'), resMask: svg.querySelector('#anResMask'),
      air: svg.querySelector('#anAir'), labels: svg.querySelector('#anLabels'),
    };
    // 라벨
    for (const [id, ax, ay, lx, ly] of LABELS) {
      const g = el('g', { class: 'label', 'data-part': id }, AN.e.labels);
      el('line', { x1: ax, y1: ay, x2: lx, y2: ly }, g);
      el('circle', { cx: ax, cy: ay, r: 3.2 }, g);
      const name = AN.PARTS[id].name;
      const w = name.length * 15 + 18;
      el('rect', { x: lx - w / 2, y: ly - 13, width: w, height: 26, rx: 7 }, g);
      const t = el('text', { x: lx, y: ly + 5, 'text-anchor': 'middle' }, g);
      t.textContent = name;
    }
    // 공기 입자
    AN.particles = [];
    for (let i = 0; i < 42; i++) {
      const c = el('circle', { r: 2.4, class: 'air' }, AN.e.air);
      AN.particles.push({ s: Math.random(), c, jit: Math.random() * 2 - 1 });
    }
    // 상호작용
    svg.addEventListener('click', (ev) => {
      const g = ev.target.closest('[data-part]');
      if (g && onPart) onPart(g.getAttribute('data-part'));
    });
    svg.addEventListener('mouseover', (ev) => {
      const g = ev.target.closest('[data-part]');
      svg.querySelectorAll('.hl').forEach((n) => n.classList.remove('hl'));
      if (g) svg.querySelectorAll(`[data-part="${g.getAttribute('data-part')}"]`).forEach((n) => n.classList.add('hl'));
    });
    svg.addEventListener('mouseleave', () => svg.querySelectorAll('.hl').forEach((n) => n.classList.remove('hl')));
    AN.pose = { h: 0.45, f: 0.5, j: 0.25, r: 0 };
    AN.lvl = 0; AN.res = [0, 0, 0];
    AN.draw(0, null);
  };

  AN.setLabels = function (on) {
    if (AN.e) AN.e.labels.style.display = on ? '' : 'none';
  };

  /* ---------- 프레임 갱신 ---------- */
  let lastT = 0;
  AN.draw = function (t, fr) {
    if (!AN.e) return;
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
    lastT = t;
    const pose = AN.pose;
    // 목표 자세
    let tg = { h: 0.45, f: 0.5, j: fr && fr.active ? 0.3 : 0.12, r: 0 };
    if (fr && fr.voiced && fr.F1 && fr.F2 && fr.formantReliable !== 'none') {
      const f = norm(Math.log(fr.F2), Math.log(800), Math.log(2200));
      const j = norm(fr.F1, 330, 850);
      const h = 1 - norm(fr.F1, 280, 800);
      const r = clamp((1 - f) * 1.3 - 0.35, 0, 1) * (1 - 0.6 * j);
      tg = { h, f, j, r };
    }
    const k = 1 - Math.exp(-dt * 9);
    for (const key in tg) pose[key] += (tg[key] - pose[key]) * k;

    AN.e.face.setAttribute('d', facePath(pose.r));
    AN.e.jaw.setAttribute('d', jawNeckPath(pose.j, pose.r));
    AN.e.skin.setAttribute('d', facePath(pose.r) + ' ' + jawNeckPath(pose.j, pose.r).replace(/^M/, 'L') + ' L 270 600 L 270 600 C 268 470, 262 380, 250 325 C 215 300, 188 265, 180 215 C 170 150, 190 75, 250 40 Z');
    AN.e.tongue.setAttribute('d', tonguePath(pose.h, pose.f, pose.j));
    AN.e.teeth.setAttribute('d', lowerTeeth(pose.j));

    // 레벨/공명
    const lvlT = fr && fr.active ? norm(fr.db, -55, -10) : 0;
    AN.lvl += (lvlT - AN.lvl) * (1 - Math.exp(-dt * 10));
    const voiced = fr && fr.voiced;
    const resT = voiced
      ? [norm(fr.lowDb - fr.totDb, -14, -1), 0.45 + 0.55 * norm(fr.F1 || 500, 300, 850), fr.ring]
      : [0, 0, 0];
    for (let i = 0; i < 3; i++) AN.res[i] += (resT[i] - AN.res[i]) * (1 - Math.exp(-dt * 6));
    const L = AN.lvl;
    AN.e.resLow.setAttribute('opacity', (AN.res[0] * L * 0.9).toFixed(3));
    AN.e.resOral.setAttribute('opacity', (AN.res[1] * L * 0.7).toFixed(3));
    AN.e.resMask.setAttribute('opacity', (AN.res[2] * L * 0.95).toFixed(3));

    // 성대 빛
    const ph = t / 1000;
    const vHz = voiced ? 7 + Math.min(1, fr.f0 / 900) * 8 : 0;
    const glow = voiced ? (0.55 + 0.45 * Math.sin(ph * vHz * 2 * Math.PI)) * (0.4 + 0.6 * L) : 0;
    AN.e.foldGlow.setAttribute('opacity', glow.toFixed(3));
    const open = fr && fr.active ? (voiced ? 1.5 + 2 * Math.abs(Math.sin(ph * vHz * Math.PI)) : 5) : 8;
    AN.e.foldA.setAttribute('d', `M 452 420 L 356 ${(420 - open).toFixed(1)}`);
    AN.e.foldB.setAttribute('d', `M 452 420 L 356 ${(420 + open).toFixed(1)}`);

    // 공기 흐름
    const pts = airPath(pose.j);
    const seg = [];
    let tot = 0;
    for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); tot += d; }
    const speed = (0.06 + 0.5 * L) * (fr && fr.active ? 1 : 0.15);
    for (const p of AN.particles) {
      p.s += speed * dt;
      if (p.s >= 1) { p.s -= 1; p.jit = Math.random() * 2 - 1; }
      let d = p.s * tot, i = 0;
      while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
      const u = seg[i] ? d / seg[i] : 0;
      const a = pts[i], b = pts[i + 1];
      const x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u;
      const nx = -(b[1] - a[1]) / (seg[i] || 1), ny = (b[0] - a[0]) / (seg[i] || 1);
      const off = p.jit * 6;
      p.c.setAttribute('cx', (x + nx * off).toFixed(1));
      p.c.setAttribute('cy', (y + ny * off).toFixed(1));
      const fade = p.s > 0.9 ? (1 - p.s) / 0.1 : p.s < 0.05 ? p.s / 0.05 : 1;
      p.c.setAttribute('opacity', ((fr && fr.active ? 0.25 + 0.75 * L : 0.12) * fade).toFixed(3));
      p.c.setAttribute('class', voiced ? (p.s > 0.27 && p.s < 0.31 ? 'air hot' : 'air') : 'air breath');
    }
  };

  /* ---------- 성대 확대도 (위에서 본 개념도) ---------- */
  const FV = { svg: null, g: 30, vib: 0, phase: 0 };
  AN.foldView = FV;
  AN.createFold = function (host) {
    const svg = el('svg', { viewBox: '0 0 220 150', class: 'fold-svg' });
    svg.innerHTML = `
      <defs>
        <radialGradient id="fvBg" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#3a1630"/><stop offset=".7" stop-color="#2a1026"/><stop offset="1" stop-color="#0c1628"/></radialGradient>
        <linearGradient id="fvFold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f1ea"/><stop offset="1" stop-color="#d9cfc4"/></linearGradient>
      </defs>
      <ellipse cx="110" cy="78" rx="100" ry="68" fill="url(#fvBg)"/>
      <path id="fvGap" fill="#05070d" d=""/>
      <path id="fvL" class="fv-fold" d=""/>
      <path id="fvR" class="fv-fold" d=""/>
      <ellipse id="fvAL" class="fv-ary" cx="80" cy="132" rx="13" ry="9"/>
      <ellipse id="fvAR" class="fv-ary" cx="140" cy="132" rx="13" ry="9"/>
      <text x="110" y="14" text-anchor="middle" class="fv-txt">앞 (목 앞쪽)</text>
    `;
    host.appendChild(svg);
    FV.svg = svg;
    FV.L = svg.querySelector('#fvL'); FV.R = svg.querySelector('#fvR'); FV.gap = svg.querySelector('#fvGap');
    FV.AL = svg.querySelector('#fvAL'); FV.AR = svg.querySelector('#fvAR');
    FV.contact = 0.5;
  };
  let fvLast = 0;
  AN.drawFold = function (t, fr) {
    if (!FV.svg) return;
    const dt = fvLast ? Math.min(0.1, (t - fvLast) / 1000) : 0;
    fvLast = t;
    const voiced = fr && fr.voiced;
    const active = fr && fr.active;
    const cT = voiced ? fr.contact : 0.3;
    FV.contact += (cT - FV.contact) * (1 - Math.exp(-dt * 5));
    const gT = voiced ? (fr.air || 0) * 14 : active ? 26 : 40; // 뒤쪽 벌어짐
    FV.g += (gT - FV.g) * (1 - Math.exp(-dt * 8));
    const vHz = voiced ? 5 + Math.min(1, fr.f0 / 900) * 7 : 0;
    FV.phase += dt * vHz * 2 * Math.PI;
    const vib = voiced ? (2 + 7 * (1 - FV.contact)) * (0.5 + 0.5 * Math.sin(FV.phase)) : 0;
    const w = 7 + 15 * FV.contact; // 접촉 깊이(두께)
    const g = FV.g / 2 + 1.2;
    const ax = 110, ay = 24, by = 128;
    const Lm = `M ${ax} ${ay} Q ${ax - g * 0.6 - vib} ${(ay + by) / 2}, ${ax - g} ${by}`;
    const Lo = `L ${ax - g - w} ${by} Q ${ax - g * 0.5 - w - 12 - vib * 0.4} ${(ay + by) / 2}, ${ax - 3} ${ay - 2} Z`;
    FV.L.setAttribute('d', Lm + ' ' + Lo);
    const Rm = `M ${ax} ${ay} Q ${ax + g * 0.6 + vib} ${(ay + by) / 2}, ${ax + g} ${by}`;
    const Ro = `L ${ax + g + w} ${by} Q ${ax + g * 0.5 + w + 12 + vib * 0.4} ${(ay + by) / 2}, ${ax + 3} ${ay - 2} Z`;
    FV.R.setAttribute('d', Rm + ' ' + Ro);
    FV.gap.setAttribute('d', `M ${ax} ${ay} Q ${ax - g * 0.6 - vib} ${(ay + by) / 2}, ${ax - g} ${by} L ${ax + g} ${by} Q ${ax + g * 0.6 + vib} ${(ay + by) / 2}, ${ax} ${ay} Z`);
    FV.AL.setAttribute('cx', (ax - g - w / 2).toFixed(1));
    FV.AR.setAttribute('cx', (ax + g + w / 2).toFixed(1));
  };
})();
