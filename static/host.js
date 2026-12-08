'use strict';

// ======================================================
// QUIZ HOST — FRONTEND CONTROLLER
// Backend protocol and event names are preserved.
// ======================================================

const $ = id => document.getElementById(id);

// безопасный вывод текста (в коде вызывался, но не был объявлен)
const safeText = value => String(value ?? '');

let ws = null;
let timer = null;
let reconnectTimer = null;

let options = [];
let total = 0;
let lastUrl = '';
let finishTimer = null;
let previousCount = 0;
let paused = false;
let phase = 'lobby';
let abortTimer = null;

const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }
};

let soundOn = store.get('quiz_sound') !== '0';

// ======================================================
// AUDIO
// ======================================================

let actx = null;

function audio() {
  try {
    actx = actx || new (
      window.AudioContext || window.webkitAudioContext
    )();

    if (actx.state === 'suspended') {
      actx.resume().catch(() => {});
    }
  } catch (error) {
    console.warn('Audio недоступен:', error);
  }

  return actx;
}

function beep(
  freq,
  dur = .12,
  type = 'sine',
  vol = .15,
  delay = 0
) {
  if (!soundOn) return;

  const a = audio();
  if (!a) return;

  try {
    const oscillator = a.createOscillator();
    const gain = a.createGain();

    const start = a.currentTime + delay;

    oscillator.type = type;
    oscillator.frequency.value = freq;

    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + dur
    );

    oscillator.connect(gain);
    gain.connect(a.destination);

    oscillator.start(start);
    oscillator.stop(start + dur);
  } catch (error) {
    console.warn('Ошибка воспроизведения звука:', error);
  }
}

const sfx = {
  question() {
    beep(523, .15);
    beep(659, .22, 'sine', .15, .15);
  },

  answering() {
    beep(784, .12, 'triangle');
    beep(988, .22, 'triangle', .15, .12);
  },

  tick() {
    beep(880, .06, 'square', .05);
  },

  results() {
    beep(659, .15);
    beep(784, .15, 'sine', .15, .15);
    beep(1047, .35, 'sine', .15, .3);
  },

  finish() {
    [523, 659, 784, 1047, 784, 1047].forEach(
      (freq, i) => {
        beep(freq, .28, 'triangle', .15, i * .18);
      }
    );
  }
};

document.addEventListener('pointerdown', audio, {
  once: true
});

// ======================================================
// DYNAMIC STYLES
// ======================================================

const css = document.createElement('style');

css.textContent = `
  .g-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  #g-num {
    font-size: clamp(2rem, 4.5vw, 4.5rem);
    font-weight: 800;
    min-width: 2ch;
    text-align: right;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  #g-num.urgent {
    color: #ff6b6b;
    animation: beat 1s infinite;
  }

  @keyframes beat {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.18); }
  }

  .timer div.urgent {
    background: linear-gradient(
      90deg,
      #ff6b6b,
      #ff9f43
    ) !important;
  }

  .prog {
    height: 8px;
    background: #1c2236;
    border-radius: 999px;
    overflow: hidden;
    margin-top: 18px;
  }

  #g-prog {
    height: 100%;
    width: 0;
    background: #4cd68a;
    transition: width .3s ease;
  }

  #podium {
    display: flex;
    justify-content: center;
    align-items: flex-end;
    gap: clamp(10px, 2vw, 28px);
    margin: 10px 0 24px;
  }

  #podium:empty {
    display: none;
  }

  .pod {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: clamp(110px, 16vw, 240px);
    animation: rise .6s ease-out both;
  }

  .pod.p3 { animation-delay: 0s; }
  .pod.p2 { animation-delay: .6s; }
  .pod.p1 { animation-delay: 1.2s; }

  .pn {
    font-size: clamp(1.1rem, 2vw, 2rem);
    font-weight: 700;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .ps {
    color: #8b90a3;
    font-size: clamp(1rem, 1.6vw, 1.6rem);
  }

  .pb {
    width: 100%;
    border-radius: 16px 16px 0 0;
    display: grid;
    place-items: start center;
    padding-top: 12px;
    font-size: clamp(2rem, 4vw, 3.6rem);
  }

  .p1 .pb {
    height: clamp(160px, 22vw, 300px);
    background: linear-gradient(#5a4a14, #3a3114);
  }

  .p2 .pb {
    height: clamp(120px, 16vw, 220px);
    background: linear-gradient(#3b4252, #2a2f3b);
  }

  .p3 .pb {
    height: clamp(90px, 12vw, 170px);
    background: linear-gradient(#5a3d2b, #3a2a1f);
  }

  .p1 .pn { color: #ffd34d; }
  .p2 .pn { color: #cfd6e4; }
  .p3 .pn { color: #e39b6b; }

  #h-board.final tbody tr td {
    background: #1a2033;
    color: inherit;
    font-weight: 400;
  }

  #h-board.final tbody tr td:first-child {
    font-weight: 800;
  }

  #confetti {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 50;
  }

  .host-sound-button {
    font: inherit;
  }

  .chip {
    font-family: inherit;
    color: var(--text);
    cursor: pointer;
  }

  .chip:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  #net-host {
    position: fixed;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    z-index: 60;
    padding: 8px 18px;
    border-radius: 0 0 12px 12px;
    background: #ff7189;
    color: #1a0b10;
    font-weight: 700;
  }

  @media (max-width: 700px) {
    .pod {
      min-width: 0;
      flex: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    #g-num.urgent {
      animation: none;
    }
  }
`;

document.head.appendChild(css);

// ======================================================
// DYNAMIC UI ELEMENTS
// ======================================================

// Timer number

const num = document.createElement('div');

num.id = 'g-num';
num.setAttribute('aria-live', 'off');

const topRow = document.createElement('div');

topRow.className = 'g-top';

$('g-count').before(topRow);

topRow.append(
  $('g-count'),
  num
);

// Answer progress

const prog = document.createElement('div');

prog.className = 'prog';
prog.setAttribute(
  'aria-label',
  'Прогресс ответов участников'
);

const progBar = document.createElement('div');

progBar.id = 'g-prog';

prog.appendChild(progBar);

$('g-answered').before(prog);

// Podium

const podium = document.createElement('div');

podium.id = 'podium';

podium.setAttribute(
  'aria-label',
  'Победители игры'
);

$('b-title').after(podium);

// Confetti canvas

const cv = document.createElement('canvas');

cv.id = 'confetti';

cv.setAttribute('aria-hidden', 'true');

document.body.appendChild(cv);

// Индикатор потери связи с сервером

const netBanner = document.createElement('div');

netBanner.id = 'net-host';
netBanner.setAttribute('role', 'status');
netBanner.textContent = 'Подключаюсь к серверу…';
netBanner.hidden = false;

document.body.appendChild(netBanner);

// ======================================================
// SOUND BUTTON
// ======================================================

const sbtn = document.createElement('button');

sbtn.type = 'button';
sbtn.className = 'btn-ghost host-sound-button';

sbtn.setAttribute(
  'aria-label',
  'Переключить звуковые эффекты'
);

function paintSound() {
  sbtn.textContent = soundOn
    ? '🔊 Звук'
    : '🔇 Без звука';
}

sbtn.addEventListener('click', () => {
  soundOn = !soundOn;

  store.set(
    'quiz_sound',
    soundOn ? '1' : '0'
  );

  paintSound();

  if (soundOn) {
    sfx.tick();
  }
});

paintSound();

document.querySelector('.tools').prepend(sbtn);

// ======================================================
// UTILITIES
// ======================================================

function show(...ids) {
  ['h-lobby', 'h-game', 'h-board'].forEach(id => {
    $(id).hidden = !ids.includes(id);
  });
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function stopTimer() {
  clearInterval(timer);
  timer = null;

  $('g-bar').style.width = '0%';

  $('g-bar').classList.remove('urgent');

  num.textContent = '';
  num.classList.remove('urgent');
}

// ======================================================
// COUNTDOWN
// ======================================================

function countdown(seconds, urgentAt = 0, fullSeconds = seconds) {
  stopTimer();

  seconds = Math.max(0, Number(seconds) || 0);

  // полная длина фазы: после паузы полоска не «прыгает» на 100%
  const span = Math.max(seconds, Number(fullSeconds) || 0) * 1000;

  const bar = $('g-bar');

  const duration = seconds * 1000;
  const end = performance.now() + duration;

  let lastSec = null;

  const tick = () => {
    const left = Math.max(
      0,
      end - performance.now()
    );

    const progress = span > 0
      ? left / span * 100
      : 0;

    bar.style.width = progress + '%';

    const currentSecond = Math.ceil(left / 1000);

    num.textContent = left > 0
      ? currentSecond
      : '';

    const urgent =
      Boolean(urgentAt) &&
      span / 1000 > urgentAt &&
      currentSecond > 0 &&
      currentSecond <= urgentAt;

    bar.classList.toggle('urgent', urgent);

    num.classList.toggle('urgent', urgent);

    if (
      urgent &&
      currentSecond !== lastSec
    ) {
      sfx.tick();
    }

    lastSec = currentSecond;

    if (left <= 0) {
      clearInterval(timer);
      timer = null;
    }
  };

  tick();

  if (duration > 0) {
    timer = setInterval(tick, 100);
  }
}

// ======================================================
// ANSWER OPTIONS
// ======================================================

function renderOptions(correct = null, stats = null) {
  const box = $('g-opts');
  box.innerHTML = '';

  const validStats = Array.isArray(stats)
    ? stats.map(value => Math.max(0, Number(value) || 0))
    : null;

  const sum = validStats
    ? validStats.reduce((a, b) => a + b, 0) || 1
    : 1;

  // Правильный ответ показываем только тогда,
  // когда сервер действительно передал его индекс.
  const hasCorrectAnswer =
    correct !== null &&
    correct !== undefined &&
    correct !== '' &&
    Number.isInteger(Number(correct)) &&
    Number(correct) >= 0 &&
    Number(correct) < options.length;

  options.forEach((text, i) => {
    const item = document.createElement('div');

    item.className = 'opt' + (
      hasCorrectAnswer && Number(correct) === i
        ? ' right'
        : ''
    );

    item.textContent = safeText(text);

    if (validStats) {
      const count = document.createElement('span');

      count.className = 'cnt';
      count.textContent = validStats[i] ?? 0;

      item.appendChild(count);

      const fill = document.createElement('div');

      fill.className = 'fill';
      fill.style.width = (
        (validStats[i] || 0) / sum * 100
      ) + '%';

      item.appendChild(fill);
    }

    box.appendChild(item);
  });
}

// ======================================================
// LEADERBOARD
// ======================================================

// прошлые места и очки: из них считаем ▲▼ и «+очки»
const prevPlaces = new Map();
const prevScores = new Map();

function avatarHue(name) {
  let hue = 0;

  for (const ch of String(name)) {
    hue = (hue * 31 + ch.codePointAt(0)) % 360;
  }

  return hue;
}

// плавный счёт очков
function tickNumber(el, from, to) {
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  if (calm || from === to) {
    el.textContent = to;
    return;
  }

  const start = performance.now();
  const ms = 900;

  el.textContent = from;

  const step = now => {
    const k = Math.min(1, (now - start) / ms);

    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));

    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };

  requestAnimationFrame(step);
}

function cell(...children) {
  const td = document.createElement('td');

  td.append(...children);

  return td;
}

function span(className, text) {
  const el = document.createElement('span');

  el.className = className;

  if (text !== undefined) el.textContent = text;

  return el;
}

function renderBoard(rows, final = false) {
  const body = $('b-body');

  // топ-5 во время игры: только место и имя. Полная таблица только в итогах
  $('h-board').classList.toggle('compact', !final);

  body.innerHTML = '';

  const top = Math.max(1, ...rows.map(row => Number(row.score) || 0));

  rows.forEach((row, index) => {
    const tr = document.createElement('tr');

    tr.style.setProperty('--i', index);

    if (row.place <= 3) tr.classList.add('r' + row.place);

    // место и движение
    const rank = cell(span('medal', row.place));
    const was = prevPlaces.get(row.name);

    if (!final && was !== undefined && was !== row.place) {
      const up = was > row.place;

      rank.append(span('mv ' + (up ? 'up' : 'down'), (up ? '▲' : '▼') + Math.abs(was - row.place)));
    }

    // имя с аватаром
    const avatar = span('av', [...String(row.name)][0]?.toUpperCase() ?? '?');

    avatar.style.setProperty('--h', avatarHue(row.name));

    tr.append(rank, cell(avatar, span('nm', row.name)));

    // очки и верные ответы только в итоговой таблице
    if (final) {
      const score = Number(row.score) || 0;
      const points = cell();
      const value = span('sc');
      const bar = document.createElement('i');
      const fill = document.createElement('b');

      bar.className = 'bar';
      fill.style.setProperty('--w', Math.round(score / top * 100) + '%');
      bar.append(fill);

      points.append(value, bar);
      tickNumber(value, 0, score);

      tr.append(points, cell(String(row.right)));
    }

    body.appendChild(tr);
  });

  if (!final) {
    prevPlaces.clear();

    rows.forEach(row => prevPlaces.set(row.name, row.place));
  }

  body.parentElement.style.display =
    rows.length ? '' : 'none';
}

// ======================================================
// PODIUM
// ======================================================

function renderPodium(rows) {
  podium.innerHTML = '';

  const top3 = rows.slice(0, 3);

  [1, 0, 2]
    .filter(index => top3[index])
    .forEach(index => {
      const row = top3[index];

      const item = document.createElement('div');

      item.className = 'pod p' + (index + 1);

      const name = document.createElement('div');

      name.className = 'pn';
      name.textContent = row.name;

      const score = document.createElement('div');

      score.className = 'ps';

      score.textContent =
        `${row.score} очк. · верных ${row.right}`;

      const base = document.createElement('div');

      base.className = 'pb';

      const medal = document.createElement('span');

      medal.className = 'pm';
      medal.textContent = ['🥇', '🥈', '🥉'][index];

      base.appendChild(medal);

      item.append(
        name,
        score,
        base
      );

      podium.appendChild(item);
    });
}

// ======================================================
// SUMMARY
// ======================================================

function clearSummary() {
  const box = $('summary');

  if (box) box.replaceChildren();
}

function statCard(icon, key, value, detail, wide = false) {
  const card = document.createElement('div');
  card.className = wide ? 'stat wide' : 'stat';
  card.dataset.kind = { '🎯': 'acc', '⚡': 'fast', '🧗': 'hard', '🌱': 'easy', '📊': 'chart' }[icon] || '';

  const ic = document.createElement('div');
  ic.className = 'ic';
  ic.textContent = icon;

  const k = document.createElement('div');
  k.className = 'k';
  k.textContent = key;

  card.append(ic, k);

  if (value !== null) {
    const v = document.createElement('div');
    v.className = 'v';
    v.textContent = value;

    // число считаем от нуля, когда карточка появится
    const m = /^(\d+(?:\.\d+)?)(.*)$/.exec(String(value));

    if (m) {
      v.dataset.to = m[1];
      v.dataset.dec = (m[1].split('.')[1] || '').length;
      v.dataset.suf = m[2];
    }

    card.appendChild(v);
  }

  if (detail) {
    const d = document.createElement('div');
    d.className = 'd';
    d.textContent = detail;
    card.appendChild(d);
  }

  return card;
}

function countUp(el, to, dec, delay) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const suffix = el.dataset.suf || '';
  const fmt = value => (dec ? value.toFixed(dec) : String(Math.round(value))) + suffix;

  el.textContent = fmt(0);

  setTimeout(() => {
    const start = performance.now();
    const ms = 1100;

    const step = now => {
      const k = Math.min(1, (now - start) / ms);

      el.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));

      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  }, delay);
}

function renderSummary(s) {
  const box = $('summary');

  if (!box) return;

  box.replaceChildren();

  if (!s || !s.players) return;

  if (s.accuracy != null) {
    box.appendChild(statCard(
      '🎯',
      'Точность группы',
      `${s.accuracy}%`,
      `Участников: ${s.players}`
    ));
  }

  if (s.fastest) {
    box.appendChild(statCard(
      '⚡',
      'Самый быстрый верный ответ',
      `${s.fastest.time} с`,
      `${s.fastest.name} · вопрос ${s.fastest.index + 1}`
    ));
  }

  if (s.hardest) {
    box.appendChild(statCard(
      '🧗',
      'Самый сложный вопрос',
      `${s.hardest.pct}%`,
      `№${s.hardest.index + 1}: ${s.hardest.text}`
    ));
  }

  // если вопрос один или все одинаковы, «самый лёгкий» совпал бы с «самым сложным»
  if (s.easiest && (!s.hardest || s.easiest.index !== s.hardest.index)) {
    box.appendChild(statCard(
      '🌱',
      'Самый лёгкий вопрос',
      `${s.easiest.pct}%`,
      `№${s.easiest.index + 1}: ${s.easiest.text}`
    ));
  }

  const graded = (s.per_question || []).filter(q => q.pct != null);

  if (graded.length > 1) {
    const chart = statCard('📊', 'Верных ответов по вопросам', null, '', true);
    const bars = document.createElement('div');
    bars.className = 'bars';

    s.per_question.forEach(q => {
      const bar = document.createElement('div');
      bar.className = 'qbar';
      bar.style.setProperty('--n', q.index);
      bar.title = q.pct == null
        ? `Вопрос ${q.index + 1}: никто не ответил`
        : `Вопрос ${q.index + 1}: ${q.pct}% верно`;

      const col = document.createElement('div');
      col.className = 'col';

      const fill = document.createElement('i');

      if (q.pct == null) {
        fill.className = 'none';
      } else {
        fill.className = q.pct >= 70 ? 'hi' : q.pct >= 40 ? 'mid' : 'lo';
        fill.style.height = Math.max(q.pct, 3) + '%';
        fill.dataset.pct = q.pct + '%';
      }

      col.appendChild(fill);

      const label = document.createElement('span');
      label.textContent = q.index + 1;

      bar.append(col, label);
      bars.appendChild(bar);
    });

    chart.appendChild(bars);
    box.appendChild(chart);
  }

  // порядок появления карточек, кольцо точности и счёт чисел
  [...box.children].forEach((card, index) => {
    card.style.setProperty('--n', index);

    if (card.dataset.kind === 'acc') {
      card.style.setProperty('--pv', s.accuracy);
    }

    const value = card.querySelector('.v');

    if (value?.dataset.to) {
      countUp(value, Number(value.dataset.to), Number(value.dataset.dec), 2200 + index * 120);
    }
  });
}

// ======================================================
// CONFETTI
// ======================================================

let confettiFrame = null;

function clearConfetti() {
  if (confettiFrame !== null) {
    cancelAnimationFrame(confettiFrame);
    confettiFrame = null;
  }

  const ctx = cv.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, cv.width, cv.height);
  }
}

function confetti() {
  clearConfetti();

  if (
    window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches
  ) {
    return;
  }

  const ctx = cv.getContext('2d');

  if (!ctx) return;

  const colors = [
    '#ff6b81',
    '#4f9dff',
    '#ffc94d',
    '#4cd68a',
    '#7a5cff'
  ];

  function resize() {
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2
    );

    cv.width = Math.floor(innerWidth * ratio);
    cv.height = Math.floor(innerHeight * ratio);

    ctx.setTransform(
      ratio,
      0,
      0,
      ratio,
      0,
      0
    );
  }

  resize();

  const particles = Array.from(
    { length: 160 },
    () => ({
      x: Math.random() * innerWidth,
      y: -20 - Math.random() * innerHeight * .5,

      vx: (Math.random() - .5) * 3,
      vy: 2 + Math.random() * 4,

      size: 6 + Math.random() * 8,

      rotation: Math.random() * 6,
      rotationSpeed: (Math.random() - .5) * .3,

      color: colors[
        Math.random() * colors.length | 0
      ]
    })
  );

  let frames = 0;
  const maxFrames = 300;

  function loop() {
    ctx.clearRect(
      0,
      0,
      innerWidth,
      innerHeight
    );

    particles.forEach(particle => {
      particle.x += particle.vx;
      particle.y += particle.vy;

      particle.rotation +=
        particle.rotationSpeed;

      ctx.save();

      ctx.translate(
        particle.x,
        particle.y
      );

      ctx.rotate(particle.rotation);

      ctx.fillStyle = particle.color;

      ctx.fillRect(
        -particle.size / 2,
        -particle.size / 2,
        particle.size,
        particle.size * .6
      );

      ctx.restore();
    });

    frames++;

    if (frames < maxFrames) {
      confettiFrame = requestAnimationFrame(loop);
    } else {
      clearConfetti();
    }
  }

  window.addEventListener(
    'resize',
    resize,
    { once: true }
  );

  loop();
}

// ======================================================
// SERVER EVENTS
// ======================================================

const handlers = {

  // ---------------- LOBBY ----------------

  lobby(data) {
    clearTimeout(finishTimer);
    prevPlaces.clear();
    prevScores.clear();
    setPhase('lobby');
    clearSummary();

    $('title').textContent = data.title;

    $('url').textContent = data.url;

    const names = data.names || [];

    $('count').textContent = names.length;

    if (names.length !== previousCount) {
      $('count').classList.remove('bump');

      void $('count').offsetWidth;

      $('count').classList.add('bump');

      previousCount = names.length;
    }

    const box = $('names');

    box.innerHTML = '';

    names.forEach(name => {
      const chip = document.createElement('button');

      chip.type = 'button';
      chip.className = 'chip';

      chip.textContent = name;

      chip.title = 'Клик, чтобы убрать участника';

      chip.setAttribute(
        'aria-label',
        `Убрать участника ${name}`
      );

      chip.addEventListener('click', () => {
        send({
          type: 'kick',
          name
        });
      });

      box.appendChild(chip);
    });

    $('btn-start').disabled =
      names.length === 0;

    if (data.url !== lastUrl) {
      lastUrl = data.url;

      $('qr').src =
        '/qr.svg?' + Date.now();
    }

    $('h-board').classList.remove('final');

    podium.innerHTML = '';

    $('h-reset').hidden = true;

    stopTimer();

    clearConfetti();

    show('h-lobby');
  },

  // ---------------- QUESTION ----------------

  question(data) {
    setPhase('question');
    clearSummary();
    setPaused(false);

    total = data.total;

    $('h-board').classList.remove('final');

    podium.innerHTML = '';

    $('g-count').textContent =
      `Вопрос ${data.index + 1} из ${data.total}`;

    $('g-text').textContent = data.text;

    $('g-opts').innerHTML = '';

    $('g-answered').textContent = '';

    $('g-prog').style.width = '0%';

    show('h-game');

    countdown(data.seconds);

    if (data.seconds > 0.5) {
      sfx.question();
    }
  },

  // ---------------- ANSWERING ----------------

  answering(data) {
    setPhase('answering');
    setPaused(false);

    options = data.options;

    renderOptions();

    $('g-answered').textContent =
      'Ответили: 0';

    $('g-prog').style.width = '0%';

    countdown(data.seconds, 5);

    if (data.seconds > 0.5) {
      sfx.answering();
    }
  },

  // ---------------- ANSWERED ----------------

  answered(data) {
    $('g-answered').textContent =
      `Ответили: ${data.count} из ${data.total}`;

    $('g-prog').style.width =
      (
        data.total
          ? data.count / data.total * 100
          : 0
      ) + '%';
  },

  // ---------------- RESULTS ----------------

  results(data) {
    setPhase('results');
    setPaused(false);

    renderOptions(
      data.correct,
      data.stats
    );

    stopTimer();

    const all = data.stats.reduce(
      (a, b) => a + b,
      0
    );

    const correct =
      data.stats[data.correct] || 0;

    const fastNote = data.fastest
      ? ` · ⚡ быстрее всех: ${data.fastest.name}, ${data.fastest.time} с`
      : '';

    $('g-answered').textContent = all
      ? `Верно ответили: ${correct} из ${all} (${Math.round(correct / all * 100)}%)${fastNote}`
      : 'Никто не ответил';

    $('g-prog').style.width = '100%';

    $('b-title').textContent = 'Топ-5';

    podium.innerHTML = '';

    renderBoard(data.leaderboard);

    show(
      'h-game',
      'h-board'
    );

    sfx.results();
  },

  // ---------------- PAUSE / RESUME ----------------

  paused() {
    setPaused(true);

    // полоска и цифра замирают как есть, пока ведущий не продолжит
    clearInterval(timer);
    timer = null;
  },

  resumed(data) {
    setPaused(false);

    const left = Number(data.left) || 0;

    if (left > 0) {
      countdown(
        left,
        phase === 'answering' ? 5 : 0,
        Number(data.total) || left
      );
    }
  },

  // ---------------- FINISHED ----------------

  finished(data) {
    setPhase('finished');

    stopTimer();

    $('b-title').textContent =
      '🏆 Итоги теста';

    $('h-board').classList.add('final');

    renderPodium(data.leaderboard);

    renderBoard(
      data.leaderboard.slice(3),
      true
    );

    renderSummary(data.summary);

    show('h-board');

    $('h-reset').hidden = false;

    clearTimeout(finishTimer);

    finishTimer = setTimeout(() => {
      sfx.finish();
      confetti();
    }, 1500);
  }
};

// ======================================================
// WEBSOCKET CONNECTION
// ======================================================

function connect() {
  if (
    ws &&
    (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    )
  ) {
    return;
  }

  const protocol =
    location.protocol === 'https:'
      ? 'wss'
      : 'ws';

  const socket = new WebSocket(
    `${protocol}://${location.host}/ws/host`
  );

  ws = socket;

  socket.onopen = () => {

    netBanner.hidden = true;
  };

  socket.onmessage = event => {
    try {
      const message = JSON.parse(event.data);

      const { event: eventName, data } = message;

      if (Object.prototype.hasOwnProperty.call(handlers, eventName)) {
        handlers[eventName](data || {});
      }
    } catch (error) {
      console.error(
        'Ошибка обработки сообщения WebSocket:',
        error
      );
    }
  };

  socket.onerror = error => {
    console.warn(
      'Quiz Host: ошибка WebSocket',
      error
    );
  };

  socket.onclose = () => {
    console.warn(
      'Quiz Host: соединение закрыто. Переподключение...'
    );

    if (ws === socket) {
      ws = null;
    }

    netBanner.textContent = 'Нет связи с сервером, переподключаюсь…';
    netBanner.hidden = false;

    clearTimeout(reconnectTimer);

    reconnectTimer = setTimeout(
      connect,
      1500
    );
  };
}

// ======================================================
// CONTROLS: PAUSE / SKIP / ABORT
// ======================================================

const controls = $('h-controls');
const pauseBtn = $('btn-pause');
const skipBtn = $('btn-skip');
const abortBtn = $('btn-abort');
const pauseOverlay = $('pause-overlay');

const SKIP_LABEL = {
  question: '⏭ Показать варианты',
  answering: '⏭ Завершить вопрос',
  results: '⏭ Следующий вопрос'
};

function setPhase(next) {
  phase = next;

  const live = Object.prototype.hasOwnProperty.call(SKIP_LABEL, next);

  controls.hidden = !live;

  if (live) {
    skipBtn.textContent = SKIP_LABEL[next];
  } else {
    setPaused(false);
    resetAbort();
  }
}

function setPaused(on) {
  paused = on;

  pauseOverlay.hidden = !on;

  pauseBtn.classList.toggle('on', on);
  pauseBtn.textContent = on ? '▶ Продолжить' : '⏸ Пауза';
}

function togglePause() {
  if (controls.hidden) return;

  send({ type: paused ? 'resume' : 'pause' });
}

function skipPhase() {
  if (controls.hidden) return;

  send({ type: 'skip' });
}

function resetAbort() {
  clearTimeout(abortTimer);
  abortTimer = null;

  abortBtn.classList.remove('confirm');
  abortBtn.textContent = '✕ Прервать';
}

pauseBtn.addEventListener('click', togglePause);
skipBtn.addEventListener('click', skipPhase);

// прервать игру: нужно нажать дважды, чтобы не прервать случайно
abortBtn.addEventListener('click', () => {
  if (abortTimer) {
    resetAbort();
    send({ type: 'reset' });
    return;
  }

  abortBtn.classList.add('confirm');
  abortBtn.textContent = 'Точно прервать?';

  abortTimer = setTimeout(resetAbort, 3000);
});

[pauseBtn, skipBtn, abortBtn].forEach(button => {
  button.addEventListener('click', () => button.blur());
});

document.addEventListener('keydown', event => {
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.repeat
  ) {
    return;
  }

  if (event.code === 'Space' && !controls.hidden) {
    event.preventDefault();
    togglePause();
  } else if (
    event.key === 'ArrowRight' ||
    event.key.toLowerCase() === 'n'
  ) {
    skipPhase();
  }
});

// ======================================================
// BUTTON EVENTS
// ======================================================

$('btn-start').addEventListener('click', () => {
  send({
    type: 'start'
  });
});

$('btn-reset').addEventListener('click', () => {
  send({
    type: 'reset'
  });
});

// ======================================================
// START
// ======================================================

connect();