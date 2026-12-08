'use strict';

// ─────────────────────────────────────
// БЕЗОПАСНЫЙ ДОСТУП К ХРАНИЛИЩУ
// ─────────────────────────────────────

const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },

  set(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  },

  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
};

const $ = id => document.getElementById(id);

let ws = null;
let token = storage.get('quiz_token');

let options = [];
let selected = null;
let locked = false;

let timer = null;
let joinTimeout = null;
let reconnectTimer = null;

let joined = false;
let joining = false;
let wake = null;

let curIndex = -1;
let curTotal = 0;

let reconnectDelay = 1000;
let pageLeaving = false;

let streak = Math.max(
  0,
  Number(storage.get('quiz_streak')) || 0
);

let paintedResult = null;

const reduced = (() => {
  try {
    return window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches ?? false;
  } catch {
    return false;
  }
})();

let burstFrame = null;
let scoreFrame = null;

// ─────────────────────────────────────
// ЭКРАНЫ
// ─────────────────────────────────────

function setPause(on) {
  const el = $('pause');

  if (el) {
    el.hidden = !on;
  }
}

function show(id) {
  document.body.dataset.state = '';

  setPause(false);

  document.querySelectorAll('.screen').forEach(screen => {
    screen.hidden = screen.id !== id;
  });
}

function clearCountdown() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function setJoinState(state) {
  const button = $('btn-join');

  if (!button) return;

  button.disabled = state !== 'ready';

  button.textContent =
    state === 'connecting' ? 'Подключаюсь…' :
    state === 'joining' ? 'Входим…' :
    'Войти';
}

function clearJoinTimeout() {
  if (joinTimeout !== null) {
    clearTimeout(joinTimeout);
    joinTimeout = null;
  }
}

function setText(id, value) {
  const el = $(id);

  if (el) {
    el.textContent = value ?? '';
  }
}

// ─────────────────────────────────────
// WEBSOCKET
// ─────────────────────────────────────

function send(obj) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return false;
  }

  try {
    ws.send(JSON.stringify(obj));
    return true;
  } catch (error) {
    console.error('Ошибка отправки:', error);
    return false;
  }
}

function scheduleReconnect() {
  if (pageLeaving || reconnectTimer !== null) {
    return;
  }

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, reconnectDelay);

  reconnectDelay = Math.min(
    reconnectDelay * 1.5,
    10000
  );
}

function connect() {
  if (
    pageLeaving ||
    (
      ws &&
      (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      )
    )
  ) {
    return;
  }

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';

  let socket;

  try {
    socket = new WebSocket(
      `${proto}://${location.host}/ws/player`
    );
  } catch (error) {
    console.error('Не удалось создать WebSocket:', error);

    const net = $('net');
    if (net) net.hidden = false;

    scheduleReconnect();
    return;
  }

  ws = socket;

  socket.onopen = () => {
    if (ws !== socket) return;

    reconnectDelay = 1000;

    const net = $('net');
    if (net) net.hidden = true;

    setJoinState(joining ? 'joining' : 'ready');

    if (token) {
      send({
        type: 'rejoin',
        token
      });
    }
  };

  socket.onmessage = event => {
    if (ws !== socket) return;

    try {
      const message = JSON.parse(event.data);

      if (
        message &&
        typeof message.event === 'string' &&
        Object.prototype.hasOwnProperty.call(
          handlers,
          message.event
        )
      ) {
        const data =
          message.data &&
          typeof message.data === 'object'
            ? message.data
            : {};

        handlers[message.event](data);
      }
    } catch (error) {
      console.error('Ошибка обработки сообщения:', error);
    }
  };

  socket.onerror = () => {
    if (ws !== socket) return;

    const net = $('net');
    if (net) net.hidden = false;
  };

  socket.onclose = () => {
    if (ws !== socket) return;

    ws = null;
    joined = false;

    const wasJoining = joining;
    joining = false;

    const net = $('net');
    if (net) net.hidden = false;

    setJoinState('connecting');

    clearCountdown();
    clearJoinTimeout();

    if (wasJoining) {
      setText(
        'join-err',
        'Соединение оборвалось. Попробуй ещё раз'
      );
    }

    scheduleReconnect();
  };
}

// ─────────────────────────────────────
// ЭФФЕКТЫ
// ─────────────────────────────────────

function buzz(pattern) {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  } catch {}
}

function retrigger(el, cls) {
  if (!el) return;

  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

async function keepAwake() {
  try {
    if (
      !('wakeLock' in navigator) ||
      wake ||
      document.hidden
    ) {
      return;
    }

    wake = await navigator.wakeLock.request('screen');

    wake.addEventListener('release', () => {
      wake = null;
    });
  } catch {
    wake = null;
  }
}

function releaseWakeLock() {
  if (!wake) return;

  try {
    wake.release();
  } catch {}

  wake = null;
}

// ─────────────────────────────────────
// ПРОГРЕСС ВОПРОСОВ
// ─────────────────────────────────────

function renderDots(el, index, total) {
  if (!el) return;

  el.replaceChildren();

  if (
    !Number.isFinite(total) ||
    total <= 0 ||
    total > 200
  ) {
    return;
  }

  for (let i = 0; i < total; i++) {
    const dot = document.createElement('i');

    dot.className =
      i < index ? 'done' :
      i === index ? 'now' : '';

    el.appendChild(dot);
  }
}

// ─────────────────────────────────────
// ТАЙМЕР
// ─────────────────────────────────────

function countdown(bar, numEl, seconds, urgentAt = 0, fullSeconds = seconds) {
  clearCountdown();

  seconds = Math.max(0, Number(seconds) || 0);

  // полная длина фазы: после паузы полоска не «прыгает» на 100%
  const full = Math.max(seconds, Number(fullSeconds) || 0);

  if (bar) {
    bar.style.width = '0%';
    bar.classList.remove('urgent');
  }

  if (numEl) {
    numEl.textContent = '';
    numEl.classList.remove('urgent');
  }

  if (!seconds) return;

  const duration = seconds * 1000;
  const end = performance.now() + duration;

  const tick = () => {
    const left = Math.max(
      0,
      end - performance.now()
    );

    const progress = left / (full * 1000) * 100;
    const remaining = Math.ceil(left / 1000);

    if (bar) {
      bar.style.width = `${progress}%`;
    }

    if (numEl) {
      numEl.textContent = left > 0 ? remaining : '';
    }

    const urgent =
      urgentAt > 0 &&
      full > urgentAt &&
      remaining > 0 &&
      remaining <= urgentAt;

    bar?.classList.toggle('urgent', urgent);
    numEl?.classList.toggle('urgent', urgent);

    if (left <= 0) {
      clearCountdown();
    }
  };

  tick();

  timer = setInterval(tick, 100);
}

// ─────────────────────────────────────
// АНИМАЦИЯ ОЧКОВ
// ─────────────────────────────────────

function countUp(el, target) {
  if (!el) return;

  target = Math.max(0, Number(target) || 0);

  if (scoreFrame !== null) {
    cancelAnimationFrame(scoreFrame);
    scoreFrame = null;
  }

  if (reduced) {
    el.textContent = `+${target}`;
    return;
  }

  const start = performance.now();
  const duration = 700;

  function step(now) {
    const progress = Math.min(
      1,
      (now - start) / duration
    );

    const eased = 1 - Math.pow(1 - progress, 3);

    el.textContent = `+${Math.round(target * eased)}`;

    if (progress < 1) {
      scoreFrame = requestAnimationFrame(step);
    } else {
      scoreFrame = null;
    }
  }

  scoreFrame = requestAnimationFrame(step);
}

// ─────────────────────────────────────
// САЛЮТ
// ─────────────────────────────────────

function burst() {
  if (reduced) return;

  const canvas = $('fx');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (burstFrame !== null) {
    cancelAnimationFrame(burstFrame);
    burstFrame = null;
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = width * dpr;
  canvas.height = height * dpr;

  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = [
    '#ff6b81',
    '#4f9dff',
    '#ffc94d',
    '#4cd68a',
    '#7a5cff'
  ];

  const particles = Array.from({ length: 70 }, () => {
    const angle = Math.random() * Math.PI * 2;
    const velocity = 4 + Math.random() * 7;

    return {
      x: width / 2,
      y: height * 0.35,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - 4,
      size: 5 + Math.random() * 6,
      rotation: Math.random() * 6,
      rotationSpeed: (Math.random() - 0.5) * 0.4,
      color: colors[Math.random() * colors.length | 0]
    };
  });

  let frame = 0;

  function animate() {
    if (pageLeaving || document.hidden) {
      ctx.clearRect(0, 0, width, height);
      burstFrame = null;
      return;
    }

    ctx.clearRect(0, 0, width, height);

    particles.forEach(p => {
      p.vy += 0.25;
      p.x += p.vx;
      p.y += p.vy;

      p.vx *= 0.99;
      p.rotation += p.rotationSpeed;

      ctx.save();

      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      ctx.fillStyle = p.color;

      ctx.fillRect(
        -p.size / 2,
        -p.size / 2,
        p.size,
        p.size * 0.6
      );

      ctx.restore();
    });

    if (++frame < 110) {
      burstFrame = requestAnimationFrame(animate);
    } else {
      ctx.clearRect(0, 0, width, height);
      burstFrame = null;
    }
  }

  burstFrame = requestAnimationFrame(animate);
}

function clearBurst() {
  if (burstFrame !== null) {
    cancelAnimationFrame(burstFrame);
    burstFrame = null;
  }

  const canvas = $('fx');

  if (canvas) {
    const ctx = canvas.getContext('2d');

    ctx?.clearRect(
      0,
      0,
      canvas.width,
      canvas.height
    );
  }
}

// ─────────────────────────────────────
// СЕРИЯ ПРАВИЛЬНЫХ ОТВЕТОВ
// ─────────────────────────────────────

function setStreak(value) {
  streak = Math.max(0, Number(value) || 0);

  storage.set('quiz_streak', streak);
}

// ─────────────────────────────────────
// СОБЫТИЯ СЕРВЕРА
// ─────────────────────────────────────

const handlers = {

  joined(d) {
    joined = true;
    joining = false;

    setJoinState('ready');
    clearJoinTimeout();

    if (typeof d.token === 'string' && d.token) {
      token = d.token;
      storage.set('quiz_token', token);
    }

    setText('me', d.name);

    if (typeof d.name === 'string') {
      storage.set('quiz_name', d.name);
    }

    if (typeof d.title === 'string' && d.title) {
      setText('join-title', d.title);
      document.title = d.title;
    }

    // rejoin присылает joined, а следом фазу. Не сбрасываем экран в лобби,
    // иначе вопрос на миг сменяется ожиданием. Серию обнуляем только с формы входа.
    const fromJoin = $('s-join') && !$('s-join').hidden;

    if (fromJoin) {
      setStreak(0);
      storage.remove('quiz_last_result');
      paintedResult = null;
      show('s-lobby');
    }

    keepAwake();
  },

  join_error(d) {
    joining = false;
    setJoinState('ready');
    clearJoinTimeout();

    if (joined) return;

    storage.remove('quiz_token');
    storage.remove('quiz_name');
    token = null;
    setStreak(0);
    storage.remove('quiz_last_result');
    paintedResult = null;

    setText(
      'join-err',
      d.reason || 'Не удалось присоединиться'
    );

    show('s-join');
  },

  lobby() {
    setStreak(0);
    storage.remove('quiz_last_result');

    setText(
      'lobby-msg',
      'Ждём, пока ведущий запустит тест'
    );

    show('s-lobby');
  },

  wait() {
    setText(
      'lobby-msg',
      'Подожди следующего вопроса'
    );

    show('s-lobby');
  },

  paused() {
    // полоска и цифра замирают; оверлей закрывает экран, ответы на паузе не принимаются
    clearCountdown();
    setPause(true);
  },

  resumed(d) {
    setPause(false);

    const left = Number(d.left) || 0;
    const total = Number(d.total) || left;

    if (left <= 0) return;

    if (!$('s-answer').hidden) {
      countdown($('a-bar'), $('a-num'), left, 5, total);
    } else if (!$('s-question').hidden) {
      countdown($('q-bar'), $('q-num'), left, 0, total);
    }
  },

  question(d) {
    clearCountdown();

    selected = null;
    locked = false;

    curIndex = Math.max(0, Number(d.index) || 0);
    curTotal = Math.max(0, Number(d.total) || 0);

    setText(
      'q-count',
      `Вопрос ${curIndex + 1} из ${curTotal}`
    );

    setText('q-text', d.text || '');

    renderDots(
      $('q-dots'),
      curIndex,
      curTotal
    );

    show('s-question');

    retrigger($('q-text'), 'pop');

    countdown(
      $('q-bar'),
      $('q-num'),
      d.seconds
    );
  },

  answering(d) {
    clearCountdown();

    // после обновления страницы сервер присылает index/total
    if (Number.isFinite(Number(d.index)) && Number.isFinite(Number(d.total))) {
      curIndex = Number(d.index);
      curTotal = Number(d.total);
    }

    options = Array.isArray(d.options)
      ? d.options
      : [];

    const picked = Number.isInteger(d.choice) ? d.choice : null;

    selected = null;
    locked = !!d.answered;

    if (locked) selected = picked;

    setText('a-text', d.text || '');

    setText(
      'a-msg',
      locked
        ? '✓ Ответ принят, ждём остальных…'
        : ''
    );

    renderDots(
      $('a-dots'),
      curIndex,
      curTotal
    );

    const box = $('options');

    if (box) {
      box.replaceChildren();

      options.forEach((option, index) => {
        const button = document.createElement('button');

        button.type = 'button';
        button.textContent = String(option ?? '');
        button.disabled = locked;

        if (locked && index === picked) {
          button.classList.add('sel');
        }

        button.addEventListener('click', () => {
          if (locked) return;

          selected = index;

          box.querySelectorAll('button').forEach(item => {
            item.classList.remove('sel');
          });

          button.classList.add('sel');

          const answerButton = $('btn-answer');

          if (answerButton) {
            answerButton.disabled = false;
          }

          buzz(15);
        });

        box.appendChild(button);
      });
    }

    const answerButton = $('btn-answer');

    if (answerButton) {
      answerButton.disabled = true;
      answerButton.hidden = locked;
    }

    const answerMsg = $('a-msg');

    if (answerMsg) answerMsg.classList.toggle('ok', locked);

    show('s-answer');

    countdown(
      $('a-bar'),
      $('a-num'),
      d.seconds,
      5
    );
  },

  answer_ack(d) {
    if (!d.ok) {
      // второй клик по «Ответить»: первый ответ уже принят, сообщение не затираем
      if (locked) return;

      const retry = $('btn-answer');

      if (retry && selected !== null) {
        retry.disabled = false;
      }

      setText(
        'a-msg',
        'Ответ не принят (возможно, время вышло)'
      );

      return;
    }

    locked = true;

    const answerButton = $('btn-answer');

    if (answerButton) {
      answerButton.disabled = true;
      answerButton.hidden = true;
    }

    const answerMsg = $('a-msg');

    if (answerMsg) answerMsg.classList.add('ok');

    document.querySelectorAll('#options button').forEach(button => {
      button.disabled = true;
    });

    setText(
      'a-msg',
      '✓ Ответ принят, ждём остальных…'
    );

    buzz(40);
  },

  results(d) {
    clearCountdown();

    const verdict = $('r-verdict');
    const points = $('r-points');
    const icon = $('r-icon');
    const streakElement = $('streak');

    // после обновления страницы сервер повторяет результат: серию не пересчитываем
    const idx = Number.isFinite(Number(d.index)) ? Number(d.index) : null;
    const seen = idx !== null && String(idx) === storage.get('quiz_last_result');
    const replay = idx !== null && paintedResult === idx;

    if (idx !== null) {
      storage.set('quiz_last_result', idx);
      paintedResult = idx;
    }

    show('s-result');

    icon?.classList.remove('hit', 'miss');

    if (d.you && d.you.correct) {
      if (!seen) setStreak(streak + 1);

      document.body.dataset.state = 'ok';

      setText('r-icon', '✅');
      setText('r-verdict', 'Верно!');

      if (verdict) {
        verdict.className = 'good';
      }

      if (points) {
        points.className = 'points good';

        if (replay) {
          points.textContent = `+${Math.max(0, Number(d.you.points) || 0)}`;
        } else {
          countUp(points, d.you.points);
        }
      }

      if (!replay) {
        retrigger(icon, 'hit');
        burst();
        buzz(120);
      }

    } else {
      if (!seen) setStreak(0);

      if (points) {
        points.textContent = '';
        points.className = 'points';
      }

      if (!replay) {
        retrigger(icon, 'miss');
      }

      if (!d.you) {
        document.body.dataset.state = 'miss';

        setText('r-icon', '⏱️');
        setText('r-verdict', 'Не успел ответить');

        if (verdict) {
          verdict.className = '';
        }

        if (!replay) buzz([60, 40, 60]);

      } else {
        document.body.dataset.state = 'no';

        setText('r-icon', '❌');
        setText('r-verdict', 'Неверно');

        if (verdict) {
          verdict.className = 'bad';
        }

        if (!replay) buzz(200);
      }
    }

    if (streak >= 2) {
      setText(
        'streak',
        `🔥 Серия верных: ${streak}`
      );

      if (streakElement) {
        streakElement.hidden = false;

        if (!replay) retrigger(streakElement, 'pop');
      }

    } else if (streakElement) {
      streakElement.hidden = true;
    }

    setText(
      'r-correct',
      d.correct_text ??
      options[d.correct] ??
      'Правильный ответ'
    );

    const yours = $('r-yours');

    if (yours) {
      let text = '';

      if (d.you) {
        const t = Number(d.you.time);
        const seconds = Number.isFinite(t) ? t.toFixed(1) : null;

        if (d.you.correct) {
          if (seconds) text = `Ты ответил за ${seconds} с`;
        } else {
          const mine = options[d.you.choice];

          if (mine) text = `Твой ответ: ${mine}${seconds ? ` · ${seconds} с` : ''}`;
        }
      }

      yours.textContent = text;
      yours.hidden = !text;
    }
  },

  finished() {
    clearCountdown();
    clearBurst();

    setStreak(0);
    storage.remove('quiz_last_result');

    show('s-final');
  },

  reset() {
    clearCountdown();
    clearJoinTimeout();
    clearBurst();

    joined = false;
    joining = false;

    setJoinState('ready');

    setStreak(0);
    storage.remove('quiz_last_result');
    storage.remove('quiz_name');

    storage.remove('quiz_token');
    token = null;

    setText('join-err', '');

    releaseWakeLock();

    show('s-join');
  }
};

// ─────────────────────────────────────
// КНОПКА ПОДКЛЮЧЕНИЯ
// ─────────────────────────────────────

const joinButton = $('btn-join');
const nameInput = $('name');

if (joinButton) {
  joinButton.addEventListener('click', () => {
    const name = nameInput?.value.trim() || '';

    if (joining || joined) return;

    if (!name) {
      setText('join-err', 'Введи имя, чтобы войти');

      if (nameInput) {
        retrigger(nameInput, 'miss');
        nameInput.focus();
      }

      return;
    }

    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setText(
        'join-err',
        'Нет соединения с сервером. Попробуй ещё раз'
      );

      return;
    }

    joining = true;
    setJoinState('joining');

    setText('join-err', '');

    const sent = send({
      type: 'join',
      name
    });

    if (!sent) {
      joining = false;
      setJoinState('ready');

      setText(
        'join-err',
        'Не удалось отправить запрос. Попробуй ещё раз'
      );

      return;
    }

    clearJoinTimeout();

    joinTimeout = setTimeout(() => {
      joinTimeout = null;

      if (!joining) return;

      joining = false;
      setJoinState('ready');

      if (!joined) {
        setText(
          'join-err',
          'Сервер не ответил. Попробуй ещё раз'
        );
      }
    }, 5000);
  });
}

if (nameInput && joinButton) {
  nameInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      joinButton.click();
    }
  });
}

// ─────────────────────────────────────
// ОТПРАВКА ОТВЕТА
// ─────────────────────────────────────

const answerButton = $('btn-answer');

if (answerButton) {
  answerButton.addEventListener('click', () => {
    if (
      selected === null ||
      locked ||
      !ws ||
      ws.readyState !== WebSocket.OPEN
    ) {
      return;
    }

    answerButton.disabled = true;

    const sent = send({
      type: 'answer',
      choice: selected
    });

    if (!sent) {
      answerButton.disabled = false;

      setText(
        'a-msg',
        'Не удалось отправить ответ. Проверь соединение'
      );
    }
  });
}

// ─────────────────────────────────────
// СОСТОЯНИЕ ВКЛАДКИ
// ─────────────────────────────────────

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    send({ type: 'blur' });

    clearBurst();

  } else {
    pageLeaving = false;
    keepAwake();

    if (!ws || ws.readyState === WebSocket.CLOSED) {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }

      reconnectDelay = 1000;
      connect();
    }
  }
});

window.addEventListener('online', () => {
  if (!ws || ws.readyState === WebSocket.CLOSED) {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    connect();
  }
});

window.addEventListener('offline', () => {
  const net = $('net');
  if (net) net.hidden = false;
});

window.addEventListener('pagehide', () => {
  pageLeaving = true;

  clearTimeout(reconnectTimer);
  reconnectTimer = null;

  clearJoinTimeout();
  clearCountdown();
  clearBurst();

  if (scoreFrame !== null) {
    cancelAnimationFrame(scoreFrame);
    scoreFrame = null;
  }

  releaseWakeLock();

  if (ws) {
    try {
      ws.close();
    } catch {}

    ws = null;
  }
});

// ─────────────────────────────────────
// ЗАПУСК
// ─────────────────────────────────────

if (token) {
  // уже были в игре: сразу экран ожидания, а не форма входа
  setText('me', storage.get('quiz_name') || '');
  setText('lobby-msg', 'Возвращаемся в игру');
  show('s-lobby');
} else {
  show('s-join');
}

setJoinState('connecting');
connect();

setInterval(() => send({ type: 'ping' }), 20000);

// pagehide ставит pageLeaving и на уходе в фон, не только в bfcache.
// pageshow без persisted тоже должен снова открыть сокет.
window.addEventListener('pageshow', () => {
  pageLeaving = false;
  reconnectDelay = 1000;

  connect();
  keepAwake();
});

// волна при нажатии на кнопки и варианты ответа
document.addEventListener('pointerdown', event => {
  const button = event.target.closest?.('.btn, #options button');

  if (!button || button.disabled || reduced) return;

  const box = button.getBoundingClientRect();
  const size = Math.max(box.width, box.height) * 2;
  const wave = document.createElement('span');

  wave.className = 'rip';
  wave.style.cssText =
    `width:${size}px;height:${size}px;` +
    `left:${event.clientX - box.left - size / 2}px;` +
    `top:${event.clientY - box.top - size / 2}px`;

  button.appendChild(wave);
  setTimeout(() => wave.remove(), 650);
}, { passive: true });