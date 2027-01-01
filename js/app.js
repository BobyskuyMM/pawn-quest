// Screens and flow: map, lesson, bot game. Routes: #/  #/lesson/<id>  #/lesson/<id>/play  #/bot/<id>  #/play  #/basics  #/parents  #/welcome
(function () {
  'use strict';
  const { Game } = window.ChessRules;
  const { Session, starsFor } = window.ChessTasks;
  const { LESSONS, BOTS, REGIONS, NODES, BASICS, BASIC_NODES, demoSteps } = window.ChessContent;
  const { FEEDBACK, REVIEW, EXPLAIN, PRAISE, SAY, LIVE } = window.ChessPhrases;
  const { piece, NAMES, PORTRAITS, ICONS, star, stars } = window.ChessArt;
  const Board = window.ChessBoard;
  const Sound = window.ChessSound;

  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* blocked: progress lives in memory */ }
  const progress = new window.ChessProgress.Progress(NODES, storage, BASIC_NODES);

  const app = document.getElementById('app');
  const $ = (sel) => app.querySelector(sel);

  // Timers and searches belong to the current screen and die with it.
  let cleanup = [];
  const later = (fn, ms) => { const t = setTimeout(fn, ms); cleanup.push(() => clearTimeout(t)); };
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // ---------- Shared pieces of UI ----------

  const button = (id, label, cls, icon) => `<button type="button" class="btn ${cls || ''}" data-do="${id}">${icon ? ICONS[icon] : ''}<span>${label}</span></button>`;

  const SOUND_MODES = { music: 'Звук: музика й ефекти', effects: 'Звук: лише ефекти', off: 'Звук вимкнено' };
  const soundButton = () => `<button type="button" class="round sound" data-sound title="${SOUND_MODES[Sound.mode()]}" aria-label="${SOUND_MODES[Sound.mode()]}">${ICONS[Sound.mode()]}</button>`;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sound]');
    if (!b) return;
    const mode = Sound.next();
    b.title = SOUND_MODES[mode];
    b.setAttribute('aria-label', SOUND_MODES[mode]);
    b.innerHTML = ICONS[mode];
    reader.refresh();
  });

  // Reading aloud, by itself unless paused: the button is there only while the text can be read (a recording or a fitting
  // voice of the system) and the sound is not off.
  const reader = new window.ChessSpeech.Reader(
    new window.ChessSpeech.Speaker(window.speechSynthesis, window.SpeechSynthesisUtterance, null, { files: window.ChessVoices, Audio: window.Audio }),
    { storage, audible: () => Sound.mode() !== 'off' && !document.hidden, onChange: readButton });
  function readButton() {
    Sound.hush(reader.reading);
    const b = $('[data-read]');
    if (!b) return;
    const label = reader.reading ? 'Пауза: не читати вголос' : 'Читати вголос';
    b.hidden = Sound.mode() === 'off' || !reader.can();
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = ICONS[reader.reading ? 'pause' : 'read'];
  }
  document.addEventListener('visibilitychange', () => reader.refresh());
  window.addEventListener('pagehide', () => { reader.clear(); reader.speaker.stop(); }); // some browsers read on after the page is gone
  // On window: after the handlers of the page, which may have changed the text. A key on the button itself becomes a
  // click, and that one must not find the text already being read.
  window.addEventListener('click', () => reader.tap());
  window.addEventListener('keydown', (e) => { if (!e.target.closest || !e.target.closest('[data-read]')) reader.tap(); });

  // The sound of the last move played in `game`.
  function moveSound(game) {
    const m = game.played[game.played.length - 1];
    if (m) Sound.play(game.inCheck() ? 'check' : m.captured ? 'capture' : m.castle ? 'castle' : 'move');
  }

  function shell(title, portrait, back = '#/') {
    app.innerHTML = `<main class="play">
      <header class="bar"><a class="round" href="${back}" aria-label="${{ '#/': 'До карти', '#/basics': 'До списку фігур' }[back] || 'До уроку'}">${ICONS.back}</a><h1>${title}</h1><div class="dots"></div>${soundButton()}</header>
      <div class="table"><div class="board-host"></div>
        <section class="panel">
          <div class="talk"><div class="who">${portrait}</div><p class="say" role="status"></p><button type="button" class="round read" data-read hidden></button></div>
          <div class="extra"></div>
          <div class="actions"></div>
        </section></div></main>`;
    $('[data-read]').onclick = () => reader.toggle();
    readButton();
  }

  // `how`: see Reader.say
  function say(text, mood, how) {
    $('.say').textContent = [].concat(text).join(' ');
    $('.talk').className = 'talk ' + (mood || '');
    reader.say(text, how);
  }

  function actions(list, handlers) {
    const box = $('.actions');
    box.innerHTML = list.join('');
    box.onclick = (e) => {
      const b = e.target.closest('[data-do]');
      if (b && !b.disabled) handlers[b.dataset.do]();
    };
  }

  function dialog(html, onPick) {
    const d = document.createElement('div');
    d.className = 'veil';
    d.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { d.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') { close(); onPick(null); } };
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (b || e.target === d) { close(); onPick(b ? b.dataset.pick : null); }
    });
    document.addEventListener('keydown', esc);
    document.body.append(d);
    cleanup.push(close);
    d.querySelector('input, button').focus();
    return { box: d, close };
  }

  const targetsOf = (game) => (from) => [...new Set(game.moves().filter((m) => m.startsWith(from)).map((m) => m.slice(2, 4)))];

  // Turns a pair of squares into a legal UCI move, asking for the promotion piece when needed.
  function resolveMove(game, from, to, done) {
    if (!game.moves().some((m) => m.startsWith(from + to))) {
      say(game.exposesKing(from, to) ? FEEDBACK.exposes : FEEDBACK.cannot, 'oops');
      return;
    }
    if (!game.needsPromotion(from, to)) { done(from + to); return; }
    const c = game.side;
    dialog(`<h2>Ким стане пішак?</h2><div class="promo">${['q', 'r', 'b', 'n'].map((t) =>
      `<button type="button" data-pick="${t}" aria-label="${NAMES[t]}">${piece(c, t)}<span>${NAMES[t]}</span></button>`).join('')}</div>`,
    (t) => { if (t) done(from + to + t); });
  }

  const lastMove = (game) => (game.played.length ? game.played[game.played.length - 1].uci : null);
  const before = (game) => { const g = game.clone(); g.undo(); return g; };

  // ---------- Player's name: always set as text, never as HTML ----------

  // Skipping keeps the name as it was. The phrases below use the name as the subject: Ukrainian names change in
  // direct address ("Оленко!"), and a program cannot form that reliably.
  // Asked once after the first success: in the first-run steps or, when those were skipped, after a lesson.
  function askName(done) {
    const first = progress.data.name === null;
    const { box, close } = dialog(`<form class="name-form"><h2>Як тебе звати?</h2>
      <input type="text" maxlength="20" autocomplete="off" aria-label="Твоє ім’я" placeholder="Твоє ім’я">
      <div class="row-btns"><button type="button" class="btn" data-pick="skip">${first ? 'Пропустити' : 'Скасувати'}</button><button class="btn main">Готово</button></div></form>`,
    () => { if (first) progress.setName(''); done(); });
    const input = box.querySelector('input');
    input.value = progress.data.name || '';
    input.select();
    box.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      progress.setName(input.value);
      close();
      done();
    });
  }

  function greet() {
    const { name } = progress.data;
    $('.hello span').textContent = name ? `Привіт! Цією стежкою мандрує ${name}.` : 'Привіт! Рушаймо стежкою?';
    $('.hello button').textContent = name ? 'Змінити ім’я' : 'Додати ім’я';
  }

  // ---------- Map ----------

  const LEVELS = ['', 'Легко', 'Середньо', 'Складно'];
  const levelHtml = (r) => `<p class="level">${[1, 2, 3].map((i) => `<i class="${i <= r.level ? 'on' : ''}">${piece('b', 'p')}</i>`).join('')}<span>${LEVELS[r.level]}</span></p>`;

  function showMap() {
    window.ChessOffline.onMap();
    const current = progress.current();
    let n = 0;
    app.innerHTML = `<main class="map">
      <header class="top"><h1>Пішак-мандрівник</h1><p>${star(true)} <b>${progress.total()}</b> із ${NODES.length * 3} ${soundButton()}</p></header>
      <div class="play-now"><p class="hello"><span></span> <button type="button" class="link" data-do="name"></button></p><a class="btn" href="#/play">${PORTRAITS.fox}<span>Вільна гра з ботом</span></a>
        <a class="btn" href="#/basics"><i class="pic">${piece('w', 'n')}</i><span>Як ходять фігури<small>Якщо ще не знаєш</small></span></a></div>
      <div class="trail"><svg class="path" aria-hidden="true"><path class="todo"/><path class="done"/></svg>
      ${REGIONS.map((r) => `<section class="region ${r.id}"><div class="sign"><h2>${r.title}</h2><p>${r.about}</p>${levelHtml(r)}</div><ol>
        ${NODES.filter((x) => x.region === r.id).map((x) => nodeHtml(x, n++, current)).join('')}</ol></section>`).join('')}
      </div>
      <footer>${current ? '' : '<p class="finish">Усю стежку пройдено! Повертайся до будь-якого уроку чи суперника.</p>'}
        <a class="link" href="#/parents">Батькам</a></footer></main>`;
    $('[data-do=name]').onclick = () => askName(greet);
    greet();

    const draw = () => drawPath(current);
    draw();
    window.addEventListener('resize', draw);
    cleanup.push(() => window.removeEventListener('resize', draw));
    const here = $('.node.here');
    if (here && progress.total()) here.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, 0);
  }

  function nodeHtml(node, i, current) {
    const info = node.kind === 'bot' ? BOTS[node.id] : LESSONS[node.id];
    const open = progress.unlocked(node.id), got = progress.stars(node.id);
    const here = current && current.id === node.id;
    const art = node.kind === 'bot' ? PORTRAITS[node.id] : piece(info.icon[0], info.icon[1]);
    const cls = ['node', node.kind, open ? 'open' : 'locked', got ? 'won' : '', here ? 'here' : ''].join(' ');
    const inner = `<span class="medal">${art}${open ? '' : `<span class="lock">${ICONS.lock}</span>`}</span>
      <span class="label"><b>${info.title}</b><small>${info.short}</small>${got ? stars(got) : here ? `<em>${progress.total() ? 'Спробуй далі!' : 'Почни звідси!'}</em>` : ''}${progress.hasNew(node.id) ? '<em class="fresh">Є нові завдання</em>' : ''}</span>`;
    return `<li class="spot s${i % 4}">${open ? `<a class="${cls}" href="#/${node.kind}/${node.id}">${inner}</a>`
      : `<div class="${cls}" aria-disabled="true">${inner}<span class="sr">Ще закрито</span></div>`}</li>`;
  }

  // A smooth line through the medals; it is solid between finished nodes and up to the recommended one.
  function drawPath(current) {
    const box = $('.trail').getBoundingClientRect();
    const svg = $('.path');
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const pts = [...app.querySelectorAll('.medal')].map((m) => {
      const r = m.getBoundingClientRect();
      return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
    });
    const line = (list) => list.map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [px, py] = list[i - 1], my = (py + y) / 2;
      return `C${px} ${my} ${x} ${my} ${x} ${y}`;
    }).join('');
    const walked = (i) => i > 0 && progress.stars(NODES[i - 1].id) && (NODES[i] === current || progress.stars(NODES[i].id));
    svg.querySelector('.todo').setAttribute('d', line(pts));
    svg.querySelector('.done').setAttribute('d', pts.map((p, i) => (walked(i) ? line([pts[i - 1], p]) : '')).join(''));
  }

  // ---------- First run: how to play on this board, and where to begin ----------

  // ask: what to do; picked: what to do once a piece is picked; done: after the right move.
  const WELCOME = [
    { fen: '4k3/8/8/8/8/8/4P3/6K1 w - - 0 1', goal: { type: 'moves', accept: ['e2e3', 'e2e4'] }, from: 'e2', ask: SAY.welcomeTap, picked: SAY.welcomeDot, done: SAY.welcomeMoved },
    { fen: '6k1/8/3p4/8/8/8/3R4/6K1 w - - 0 1', goal: { type: 'freeCapture' }, from: 'd2', ask: SAY.welcomeTake, picked: SAY.welcomeTake, done: SAY.welcomeTaken },
  ];

  function showWelcome() {
    shell('Знайомство', piece('w', 'p'));
    // `replace`: the "back" button of the browser should not lead into these steps again
    const leave = (hash) => { progress.welcome(); location.replace(hash); };
    $('.bar a').onclick = (e) => { e.preventDefault(); leave('#/'); };
    let session = null, step = null;
    const board = new Board($('.board-host'), {
      targets: (from) => targetsOf(session.game)(from),
      onMove: (from, to) => resolveMove(session.game, from, to, attempt),
      onSelect: (sq) => { if (board.side) say(sq ? step.picked : step.ask); },
    });
    const dots = (now) => { $('.dots').innerHTML = [0, 1, 2].map((i) => `<i class="${i < now ? 'full' : i === now ? 'now' : ''}"></i>`).join(''); };

    function play(n) {
      step = WELCOME[n];
      session = new Session(step);
      dots(n);
      board.show(session.game, { animate: false });
      ready();
      say(step.ask);
      actions([button('skip', 'Пропустити', 'quiet')], { skip: () => leave('#/') });
    }

    function ready() {
      board.mark('glow', [step.from]);
      board.unlock('w');
    }

    function attempt(uci) {
      const probe = session.game.clone(), res = session.attempt(uci);
      board.unlock(null);
      board.mark('glow', []);
      if (!res.ok) {
        probe.play(uci);
        board.show(probe, { last: uci });
        Sound.play('wrong');
        say(FEEDBACK[res.code], 'oops');
        later(() => { board.show(session.game); ready(); }, 1100);
        return;
      }
      board.show(session.game, { last: uci });
      moveSound(session.game);
      Sound.play('right');
      const n = WELCOME.indexOf(step);
      progress.welcome();
      dots(n + 1);
      say([pick(PRAISE), step.done], 'yay');
      const next = () => (n + 1 < WELCOME.length ? play(n + 1) : question());
      actions([button('next', 'Далі', 'main', 'next')], { next: () => (progress.data.name === null ? askName(next) : next()) });
      focusMain();
    }

    function question() {
      board.show(new Game(), { animate: false });
      say(SAY.welcomeKnow);
      actions([button('yes', 'Так, знаю!', 'main'), button('no', 'Ще ні, покажи', 'main')], { yes: () => leave('#/'), no: () => leave('#/basics') });
    }

    play(0);
  }

  // ---------- How the pieces move: a list beside the map, everything is open ----------

  function showBasics() {
    app.innerHTML = `<header class="bar"><a class="round" href="#/" aria-label="До карти">${ICONS.back}</a><h1>${BASICS.title}</h1>${soundButton()}</header>
      <main class="basics region"><div class="sign"><p>${BASICS.about}</p></div>
      <ol>${BASIC_NODES.map((n, i) => nodeHtml(n, i, null)).join('')}</ol>
      <p class="onward">Уже знаєш, як ходять фігури?</p><a class="btn main" href="#/">До карти</a></main>`;
  }

  // ---------- Parents ----------

  const GITHUB = 'https://github.com/BobyskuyMM/pawn-quest';
  const outside = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

  function showParents() {
    app.innerHTML = `<header class="bar"><a class="round" href="#/" aria-label="До карти">${ICONS.back}</a><h1>Батькам</h1></header>
      <main class="parents">
      <section><h2>Чого вчить гра</h2>
        <p>Гра для дітей 7–9 років, які вже знають, як ходять фігури. Для тих, хто ще не знає, є окремий розділ «${BASICS.title}»: він необов’язковий і відкритий завжди. Уроків на карті: ${NODES.filter((n) => n.kind === 'lesson').length}, суперників-ботів: ${Object.keys(BOTS).length}. Є й вільна гра з підказками тренера, а позицію з розв’язаного завдання часто можна дограти до кінця.</p>
        <p>Розділи карти незалежні: почати можна з будь-якого. Усередині розділу уроки відкриваються по черзі, а після них чекає суперник, якщо він там є. Порядок розділів на карті лише радить, куди йти далі.</p>
        ${[BASICS, ...REGIONS].map((r) => `<h3>${r.title}</h3><p>${r.about}${r.level ? `. Складність: ${['', 'легка', 'середня', 'висока'][r.level]}` : ''}</p><ul>${r.lessons.map((id) =>
          `<li>${LESSONS[id].title}<small>${LESSONS[id].short}</small></li>`).join('')}</ul>`).join('')}</section>
      <section><h2>Перші кроки</h2>
        <p>Під час першого запуску гра коротко показує, як ходити на дошці, і питає, чи дитина вже знає ходи фігур.</p>
        <a class="btn" href="#/welcome">Показати ще раз</a></section>
      <section><h2>Гра без інтернету</h2>
        <p>Онлайн-версія сама зберігається на пристрої: близько 12 МБ разом із записами голосу. Відкрийте її з інтернетом і зачекайте кілька хвилин, далі вона працюватиме й без нього.</p>
        <p>Гру можна додати на головний екран. У Safari на iPad чи iPhone: «Поділитися», потім «На Початковий екран». У Chrome: меню, потім «Установити» або «Додати на головний екран».</p>
        <p>На iPad та iPhone гра з головного екрана має власний прогрес, окремий від Safari. Перенести його можна кодом, як описано нижче.</p></section>
      <section class="transfer"><h2>Зберегти або перенести прогрес</h2>
        <p>Копія містить зірки, ім’я та незавершені партії. Вона стане в пригоді після очищення браузера або на іншому пристрої.</p>
        <h3>Зберегти</h3>
        <p>Збережіть файл або скопіюйте код і надішліть його собі. У копії є ім’я дитини, якщо його введено.</p>
        <textarea class="code" rows="3" readonly aria-label="Код прогресу"></textarea>
        <div class="row-btns">${button('file', 'Зберегти файл')}${button('copy', 'Скопіювати код')}</div>
        <p class="note saved" role="status"></p>
        <h3>Відновити</h3>
        <p>Оберіть збережений файл або вставте код.</p>
        <textarea class="paste" rows="3" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Код для відновлення" placeholder="PAWNQUEST1…"></textarea>
        <div class="row-btns">${button('open', 'Обрати файл')}${button('paste', 'Відновити з коду')}</div>
        <input type="file" accept=".txt,text/plain" hidden>
        <p class="note restored" role="status"></p></section>
      <section><h2>Приватність</h2>
        <p>Гра нікуди не надсилає даних. У ній немає реєстрації, реклами й лічильників відвідувань.</p>
        <p>Зірки, збережені партії, ім’я (якщо його ввести) та налаштування звуку зберігаються лише в цьому браузері (localStorage). Якщо очистити дані браузера, прогрес зникне. Браузер може стерти його і сам, коли в гру довго не заходять (так робить Safari на iPad та iPhone), тож час від часу зберігайте копію.</p>
        <p>Онлайн-версію розміщено на GitHub Pages. Як і будь-який хостинг, GitHub бачить IP-адресу, з якої відкривають сторінку.</p></section>
      <section><h2>Зв’язок</h2>
        <p>Є помилка чи ідея? Напишіть на ${outside(GITHUB + '/issues', 'сторінці звернень на GitHub')}. Вона публічна, тож не вказуйте там особистих даних дитини.</p></section>
      <section><h2>Ліцензія</h2>
        <p>Copyright (c) 2026 BobyskuyMM. Гра безкоштовна, код відкритий за ${outside(GITHUB + '/blob/main/LICENSE', 'ліцензією MIT')}.</p>
        <p>Версія гри: ${window.ChessVersion}</p></section>
      <section><h2>Почати все спочатку</h2>
        <p>Зірки, збережені партії та ім’я зникнуть. Повернути їх можна буде лише зі збереженого файлу або коду.</p>
        <button type="button" class="btn danger" data-do="reset">Стерти прогрес</button></section></main>`;
    $('[data-do=reset]').onclick = askReset;
    transferControls();
  }

  const TRANSFER_ERRORS = {
    empty: 'Коду немає. Вставте його в поле або оберіть файл.',
    unknown: 'Це не схоже на збережений прогрес цієї гри.',
    damaged: 'Код або файл неповний чи пошкоджений. Збережіть або скопіюйте його ще раз.',
    newer: 'Цей прогрес збережено в новішій версії гри. Оновіть гру тут і спробуйте ще раз.',
    unreadable: 'Не вдалося прочитати файл. Спробуйте ще раз або вставте код.',
  };

  // Asks the browser not to evict the saved progress. Only after an adult's tap: Firefox shows a question.
  function keepStorage() {
    try { navigator.storage.persist().catch(() => {}); } catch (e) { /* old browser or file:// */ }
  }

  // Contains the player's name: show it as text, never as HTML.
  const describe = (p) => `Зірок: ${p.everything()}. ${p.data.name ? `Ім’я: ${p.data.name}. ` : ''}Незавершених партій: ${[p.data.game, p.data.free].filter((g) => g && g.moves.length).length}.`;

  function transferControls() {
    const { encode, decode, MAX } = window.ChessTransfer;
    const code = $('.code'), paste = $('.paste'), file = $('.transfer input');
    const note = (sel, text, mood) => { const el = $(sel); el.textContent = text; el.className = `note ${sel.slice(1)} ${mood || ''}`; };
    const showCode = () => { code.value = encode(progress.data); };
    showCode();

    $('[data-do=file]').onclick = () => {
      keepStorage();
      const d = new Date(), two = (n) => String(n).padStart(2, '0');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([code.value + '\n'], { type: 'text/plain' }));
      a.download = `pawn-quest-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.txt`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000); // Safari asks first and reads the file after that
      // The page is not told whether the file was really saved.
      note('.saved', `Файл ${a.download} шукайте в завантаженнях. Якщо його там немає, скопіюйте код.`);
    };

    $('[data-do=copy]').onclick = () => {
      keepStorage();
      const done = () => note('.saved', 'Код скопійовано. Вставте його в нотатки або надішліть собі.', 'yay');
      const failed = () => note('.saved', 'Скопіювати не вдалося. Виділіть увесь код у полі й скопіюйте його вручну.', 'oops');
      code.focus();
      code.setSelectionRange(0, code.value.length);
      // The old way first: it also works without https, where navigator.clipboard is missing.
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* try the new way */ }
      if (ok) done();
      else if (navigator.clipboard) navigator.clipboard.writeText(code.value).then(done, failed);
      else failed();
    };

    function restore(text) {
      const { data, error } = decode(text);
      if (error) { note('.restored', `${TRANSFER_ERRORS[error]} Поточний прогрес не змінено.`, 'oops'); return; }
      const apply = () => {
        const kept = progress.replace(data);
        keepStorage();
        showCode();
        paste.value = '';
        note('.saved', '');
        note('.restored', `Прогрес відновлено. ${describe(progress)}${kept ? '' : ' Але браузер не дозволяє його зберегти: прогрес зникне, коли ви закриєте сторінку.'}`, kept ? 'yay' : 'oops');
      };
      if (progress.isEmpty()) { apply(); return; }
      const incoming = new window.ChessProgress.Progress(NODES, null, BASIC_NODES);
      incoming.data = data;
      const { box } = dialog(`<h2>Замінити прогрес?</h2><p><b>Зараз тут</b><br><span class="now"></span></p><p><b>Буде після заміни</b><br><span class="then"></span></p>
        <p>Теперішній прогрес зникне.</p>
        <div class="row-btns"><button type="button" class="btn" data-pick="">Ні, залишити</button><button type="button" class="btn danger" data-pick="yes">Замінити</button></div>`,
      (v) => { if (v === 'yes') apply(); else note('.restored', 'Поточний прогрес не змінено.'); });
      box.querySelector('.now').textContent = describe(progress);
      box.querySelector('.then').textContent = describe(incoming);
    }

    $('[data-do=paste]').onclick = () => restore(paste.value);
    $('[data-do=open]').onclick = () => file.click();
    file.onchange = () => {
      const chosen = file.files[0];
      if (!chosen) return;
      const reader = new FileReader();
      reader.onload = () => restore(reader.result);
      reader.onerror = () => note('.restored', `${TRANSFER_ERRORS.unreadable} Поточний прогрес не змінено.`, 'oops');
      cleanup.push(() => reader.abort());
      if (chosen.size > MAX) restore('?'); // too big to be ours: not even read
      else reader.readAsText(chosen);
      file.value = ''; // the same file can be chosen again
    };
  }

  // Erases progress only after a right answer to a question for adults; a wrong one brings a new question.
  function askReset() {
    const { box, close } = dialog(`<form class="name-form"><h2>Стерти весь прогрес?</h2><p>Запитання для дорослих: <b class="sum"></b></p>
      <input type="text" inputmode="numeric" maxlength="6" autocomplete="off" aria-label="Відповідь">
      <p class="wrong" role="status"></p>
      <div class="row-btns"><button type="button" class="btn" data-pick="">Ні, залишити</button><button class="btn danger">Стерти</button></div></form>`, () => {});
    const input = box.querySelector('input');
    let question;
    const ask = () => {
      question = window.ChessGate.question();
      box.querySelector('.sum').textContent = `скільки буде ${question.a} × ${question.b}?`;
      input.value = '';
      input.focus();
    };
    ask();
    box.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!window.ChessGate.passes(question, input.value)) {
        ask();
        box.querySelector('.wrong').textContent = `Відповідь неправильна, нічого не стерто. Нове запитання: ${question.a} × ${question.b}.`;
        return;
      }
      close();
      progress.reset();
      location.hash = '#/';
    });
  }

  // ---------- Lesson ----------

  // A solved task whose position is played on against a bot: {id, n, slips, session, game}. The lesson waits at that task;
  // `game` is the unfinished game, kept like the saved ones but only until the child leaves the lesson.
  let paused = null;
  let partner = 'fox'; // the bot chosen last for that

  function showLesson(id) {
    const lesson = LESSONS[id], steps = demoSteps(lesson), tasks = lesson.tasks;
    const basic = BASICS.lessons.includes(id);
    shell(lesson.title, basic ? piece(lesson.icon[0], lesson.icon[1]) : piece('w', 'n'), basic ? '#/basics' : '#/');
    let session = null, slips = 0;
    const board = new Board($('.board-host'), {
      targets: (from) => targetsOf(session.game)(from),
      onMove: (from, to) => resolveMove(session.game, from, to, (uci) => tryMove(uci)),
    });
    let tryMove = () => {};

    function dots(now) {
      $('.dots').innerHTML = tasks.map((_, i) => `<i class="${i < now ? 'full' : i === now ? 'now' : ''}"></i>`).join('');
      $('.dots').setAttribute('aria-label', now < 0 ? 'Пояснення' : `Завдання ${Math.min(now + 1, tasks.length)} з ${tasks.length}`);
      $('.dots').setAttribute('role', 'img');
    }

    // ----- Explanation -----
    function demo(i, back) {
      paused = null;
      cleanup.splice(0).forEach((f) => f());
      dots(-1);
      $('.extra').innerHTML = `<p class="count">Пояснення: ${i + 1} з ${steps.length}</p>`;
      const step = steps[i];
      let start = i;
      while (!steps[start].fen) start--;
      const game = new Game(steps[start].fen);
      for (let k = start; k <= i; k++) if (steps[k].move) game.play(steps[k].move);
      const reveal = () => {
        board.show(game, { animate: !!step.move, last: step.move ? lastMove(game) : null });
        if (step.move && !back) moveSound(game);
        board.mark('glow', step.marks || []);
        board.arrows(step.arrows);
      };
      board.unlock(null);
      if (board.black) board.flip(false);
      board.arrows([]);
      board.mark('glow', []);
      board.mark('aim', []);
      if (step.fen && step.move) { board.show(before(game), { animate: false }); later(reveal, 700); }
      else reveal();
      say(step.text);
      const last = i === steps.length - 1;
      actions([
        i ? button('prev', 'Назад', '', 'back') : '',
        button('next', last ? 'До завдань!' : 'Далі', 'main', 'next'),
        last ? '' : button('skip', 'Одразу до завдань', 'quiet'),
      ], { prev: () => demo(i - 1, true), next: () => (last ? task(0) : demo(i + 1)), skip: () => task(0) });
      if (!back) focusMain();
    }

    // ----- Tasks -----
    // back: the paused task, already solved
    function task(n, back) {
      cleanup.splice(0).forEach((f) => f());
      paused = back || null;
      const t = tasks[n];
      session = back ? back.session : new Session(t);
      const s = session;
      let missed = 0, hinted = 0;
      const slip = () => { if (!t.guided && missed < 2) { missed++; slips++; } };
      dots(n);
      board.unlock(null);
      board.mark('glow', []);
      board.arrows([]);
      board.flip(s.side === 'b');
      board.mark('aim', t.marks || []);
      const rows = () => {
        $('.extra').innerHTML = `<p class="count">Завдання ${n + 1} з ${tasks.length}. ${s.side === 'w' ? 'Ти граєш білими.' : 'Ти граєш чорними.'}${s.long && !s.done ? ` Залишилось ходів: ${s.left}.` : ''}</p>`;
      };
      rows();
      if (!back) say(t.text);

      const myTurn = () => {
        hinted = 0;
        rows();
        board.mark('glow', []);
        board.arrows(t.guided ? [s.solution()] : []);
        board.unlock(s.side);
      };
      const finish = (text) => {
        board.unlock(null);
        board.arrows([]);
        dots(n + 1);
        say(text, 'yay');
        if (!back) Sound.play('right');
        const end = n === tasks.length - 1;
        actions([button('next', end ? 'Забрати зірки!' : 'Далі', 'main', 'next'), s.playable ? button('on', 'Дограти') : ''], {
          next: () => (end ? result() : task(n + 1)),
          on: () => {
            paused = back || { id, n, slips, session: s, game: null };
            location.hash = `#/lesson/${id}/play`;
          },
        });
        focusMain();
      };
      if (back) {
        board.show(s.game, { animate: false, last: lastMove(s.game) });
        finish(SAY.solved);
        return;
      }
      const hintButton = () => actions([button('hint', 'Підказка', '', 'hint')], {
        hint: () => {
          if (!board.side) return;
          const move = s.solution();
          if (!hinted) slip();
          Sound.play('hint');
          hinted++;
          board.mark('glow', [move.slice(0, 2)]);
          if (hinted === 1) say(t.line ? SAY.hintPiece : (!s.follow && !(s.long && s.game.played.length) && t.hint) || SAY.hintLook);
          else { board.arrows([move]); say(SAY.hintArrow); }
        },
      });

      if (t.quiz) {
        board.show(s.introMove ? before(s.game) : s.game, { animate: false });
        if (s.introMove) later(() => { board.show(s.game, { last: s.introMove }); moveSound(s.game); }, 700);
        if (t.move) board.arrows([t.move]);
        actions(s.options.map((o, k) => button('o' + k, o, 'option')), Object.fromEntries(s.options.map((_, k) => ['o' + k, () => {
          if (s.answer(k).ok) finish([pick(PRAISE), t.why]);
          else {
            slip();
            Sound.play('wrong');
            $(`[data-do=o${k}]`).disabled = true;
            say(s.options.length === 2 ? [SAY.notQuite, t.why] : FEEDBACK.wrongAnswer, 'oops');
          }
        }])));
        return;
      }

      hintButton();
      if (s.introMove) {
        board.show(before(s.game), { animate: false });
        later(() => { board.show(s.game, { last: s.introMove }); moveSound(s.game); myTurn(); }, 700);
      } else {
        board.show(s.game, { animate: false });
        myTurn();
      }

      tryMove = (uci) => {
        const probe = s.game.clone();
        const res = s.attempt(uci);
        board.unlock(null);
        if (!res.ok) {
          slip();
          probe.play(uci);
          board.show(probe, { last: uci });
          Sound.play('wrong');
          say(FEEDBACK[res.code], 'oops');
          later(() => {
            board.show(s.game, { last: lastMove(s.game), animate: res.code !== 'tooLong' });
            rows();
            if (hinted > 1 || t.guided) board.arrows([s.solution()]);
            board.unlock(s.side);
          }, 1100);
          return;
        }
        board.arrows([]);
        board.mark('glow', []);
        const text = res.why || pick(PRAISE);
        if (res.done && !res.reply) {
          board.show(s.game, { last: uci });
          moveSound(s.game);
          finish(t.line ? [text, SAY.openingDone] : text);
          return;
        }
        board.show(before(s.game), { last: uci });
        moveSound(before(s.game));
        say(t.line ? text : [text, s.long ? (s.left === 1 && t.goal.type === 'mateIn' ? SAY.mateNow : SAY.goOn) : SAY.takePrize], 'yay');
        later(() => {
          board.show(s.game, { last: res.reply });
          moveSound(s.game);
          if (res.done) finish([text, SAY.openingDone]);
          else myTurn();
        }, t.line ? 900 : 1000);
      };
    }

    function result() {
      cleanup.splice(0).forEach((f) => f());
      paused = null;
      const got = starsFor(slips, tasks.length);
      progress.complete(id, got);
      Sound.play('star' + got);
      const next = progress.next(id);
      const { name } = progress.data;
      say([got === 3 ? (name ? LIVE.stars3(name) : SAY.stars3) : got === 2 ? SAY.stars2 : SAY.stars1, ...(!basic && !next ? regionEnd(id) : [])], 'yay');
      $('.extra').innerHTML = `<div class="prize">${stars(got)}</div>`;
      actions([
        next ? button('next', next.kind === 'bot' ? 'До суперника!' : 'Наступний урок', 'main', 'next') : button('map', 'До карти', 'main'),
        button('again', 'Ще раз', '', 'again'),
        basic ? '' : button('play', 'Спробувати у грі', 'quiet'),
      ], { map: () => { location.hash = '#/'; }, play: () => { location.hash = '#/play'; }, next: () => go(next), again: () => { slips = 0; demo(0); } });
      focusMain();
      if (name === null) later(() => askName(focusMain), 2000); // the stars first
    }

    if (paused) {
      slips = paused.slips;
      task(paused.n, paused);
    } else demo(0);
  }

  function focusMain() {
    const b = $('.actions .main');
    if (b) b.focus({ preventScroll: true });
  }

  // Said after the last node of a region.
  const regionEnd = (id) => (!progress.current() ? [SAY.allDone] : progress.regionDone(id) ? [SAY.regionDone] : []);

  const go = (node) => { location.hash = `#/${node.kind}/${node.id}`; };

  // ---------- Bot game ----------

  // With an id: a game on the map. Without: the free game, any strength, with a coach and no effect on the map.
  // on: the free game from the position of a solved task (see `paused`); it does not touch the saved games.
  function showBot(id, on) {
    const free = !id, slot = free ? 'free' : 'game', settings = (free && progress.data.free) || {};
    const old = on ? on.game || { bot: partner, coach: settings.coach } : settings;
    const fen = on && on.session.game.fen();
    const start = () => (on ? new Game(fen) : new Game());
    const shift = start().side === 'b' ? 1 : 0; // Black moves first: the first move is the second half of its pair
    const saved = () => (on ? on.game : progress.data[slot]);
    const store = (g) => { if (on) on.game = g; else progress.setGame(g, slot); };
    let botId = id || (has(BOTS, old.bot) ? old.bot : 'snail'), bot = BOTS[botId];
    let coach = free && old.coach !== false, tips = new Set();
    let view = null; // number of moves shown while looking at the history, null at the latest position
    let pending = null; // the child's move the coach is judging: {was, uci}
    shell(on ? 'Догравання' : free ? 'Вільна гра' : bot.title, PORTRAITS[botId], on ? `#/lesson/${on.id}` : '#/');
    // Back in the browser's history, where the lesson is: a new entry would bring the child here again on the way to the map.
    const toLesson = () => history.back();
    if (on) $('.bar a').onclick = (e) => { e.preventDefault(); toLesson(); };
    let game = start(), side = on ? on.session.side : 'w', stop = null, busy = false;
    cleanup.push(() => stop && stop());
    const board = new Board($('.board-host'), {
      targets: (from) => targetsOf(game)(from),
      onMove: (from, to) => resolveMove(game, from, to, (uci) => (coach ? consider(uci) : accept(uci))),
    });

    const halt = () => { if (stop) stop(); stop = null; busy = false; };

    const save = () => store({ bot: botId, side, coach, moves: game.played.map((m) => m.uci) });
    const forget = () => store(free ? { bot: botId, side, coach, moves: [] } : null);

    function chooseBot(next) {
      botId = next;
      bot = BOTS[next];
      if (on) partner = next;
      $('.who').innerHTML = PORTRAITS[next];
      say(bot.hello);
    }

    function setup() {
      $('.extra').innerHTML = `<div class="levels" role="group" aria-label="Складність">${Object.keys(BOTS).map((b) =>
        `<button type="button" data-level="${b}" aria-pressed="${b === botId}">${PORTRAITS[b]}<span>${BOTS[b].title.split(' ')[0]}</span></button>`).join('')}</div>
        <p class="count">${bot.short}</p>
        <button type="button" class="btn switch" data-coach aria-pressed="${coach}">Тренер пояснює невдалі ходи: ${coach ? 'так' : 'ні'}</button>`;
      $('.extra').onclick = (e) => {
        const level = e.target.closest('[data-level]');
        if (level) chooseBot(level.dataset.level);
        else if (e.target.closest('[data-coach]')) coach = !coach;
        else return;
        const focus = level ? `[data-level=${botId}]` : '[data-coach]';
        setup();
        $(focus).focus();
      };
    }

    function lobby() {
      halt();
      view = pending = null;
      game = start();
      board.unlock(null);
      board.flip(!!on && side === 'b');
      board.arrows([]);
      board.mark('glow', []);
      board.show(game, { animate: false });
      say(on ? [SAY.playOn, side === 'b' ? SAY.playBlack : SAY.playWhite] : bot.hello);
      $('.extra').onclick = null;
      if (free) setup();
      else $('.extra').innerHTML = '';
      const found = restore();
      const go = () => { side = found.side; if (free) chooseBot(found.bot); begin(found.game); };
      const goOn = found ? button('go', 'Продовжити партію', 'main') : '';
      if (on) {
        actions([goOn, button('start', found ? 'Спочатку' : 'Граємо!', found ? '' : 'main'), button('lesson', 'До уроку', 'quiet')],
          { go, start: () => begin(start()), lesson: toLesson });
        return;
      }
      actions([
        goOn,
        button('w', 'Граю білими', found ? '' : 'main'),
        button('b', 'Граю чорними', found ? '' : 'dark'),
      ], { go, w: () => { side = 'w'; begin(new Game()); }, b: () => { side = 'b'; begin(new Game()); } });
    }

    function restore() {
      const g = saved();
      if (!g || (free ? !has(BOTS, g.bot) : g.bot !== id) || !g.moves.length || !['w', 'b'].includes(g.side)) return null;
      const replay = start();
      return g.moves.every((m) => replay.play(m)) && !replay.status().over ? { side: g.side, bot: g.bot, game: replay } : null;
    }

    function begin(g) {
      game = g;
      tips = new Set();
      $('.extra').onclick = (e) => {
        const b = e.target.closest('[data-ply]');
        if (b && !b.disabled) look(+b.dataset.ply);
      };
      board.flip(side === 'b');
      say(SAY.started);
      controls();
      refresh(false);
      turn();
    }

    function controls() {
      actions([button('hint', 'Підказка', '', 'hint'), button('undo', 'Хід назад', '', 'undo'), button('fresh', on ? 'Спочатку' : 'Нова гра', 'quiet', 'again'), on ? button('lesson', 'До уроку', 'quiet') : ''], {
        hint, undo, lesson: toLesson,
        fresh: () => {
          if (!game.played.length) { lobby(); return; }
          dialog(`<h2>${on ? 'Почати спочатку?' : 'Почати нову гру?'}</h2><p>Ця партія не збережеться.</p><div class="row-btns"><button type="button" class="btn" data-pick="">Ні, граємо далі</button><button type="button" class="btn main" data-pick="yes">${on ? 'Так, спочатку' : 'Так, нова гра'}</button></div>`,
            (v) => { if (v === 'yes') { forget(); lobby(); } });
        },
      });
    }

    function refresh(animate) {
      board.arrows([]);
      board.mark('glow', []);
      const total = game.played.length, now = view === null ? total : view;
      const shown = game.clone();
      while (shown.played.length > now) shown.undo();
      board.show(shown, { animate, last: lastMove(shown) });
      const ply = (i) => `<button type="button" data-ply="${i + 1}"${i + 1 === now ? ' aria-current="true"' : ''}>${game.played[i].text}</button>`;
      const list = [];
      for (let i = -shift; i < total; i += 2) if (total) list.push(`<span>${(i + shift) / 2 + 1}. ${i < 0 ? '… ' : ply(i)}${i + 1 < total ? ply(i + 1) : ''}</span>`);
      const step = (to, label, icon, off) => `<button type="button" class="btn" data-ply="${to}" aria-label="${label}"${off ? ' disabled' : ''}>${ICONS[icon]}</button>`;
      $('.extra').innerHTML = `<div class="moves" role="group" aria-label="Історія ходів">${list.join('') || 'Тут буде історія ходів.'}</div>
        <div class="steps">${step(0, 'На початок', 'first', !now)}${step(now - 1, 'Попередній хід', 'back', !now)}${step(now + 1, 'Наступний хід', 'next', now === total)}${step(total, 'До останнього ходу', 'last', now === total)}</div>`;
      const mark = $('.moves [aria-current]'), box = $('.moves');
      if (mark) box.scrollTop = mark.offsetTop - box.clientHeight / 2 + mark.offsetHeight / 2;
      const u = $('[data-do=undo]');
      if (u) u.disabled = !canUndo();
    }

    const canUndo = () => game.played.some((_, i) => ((i + shift) % 2 ? 'b' : 'w') === side);

    // Shows the position after `n` moves. The game itself waits until the child returns or plays on from there.
    function look(n) {
      halt();
      const focus = document.activeElement && document.activeElement.getAttribute('aria-label');
      view = n < game.played.length ? n : null;
      refresh(true);
      const same = focus && $(`.steps [aria-label="${focus}"]:not(:disabled)`);
      if (same) same.focus({ preventScroll: true });
      if (view === null) { resume(); return; }
      board.unlock(null);
      say(n ? LIVE.history(Math.ceil((n + shift) / 2)) : SAY.atStart);
      actions([button('from', 'Грати звідси', 'main'), button('live', 'До останнього ходу')], {
        from: () => {
          while (game.played.length > n) game.undo();
          view = pending = null;
          controls();
          refresh(false);
          save();
          say(SAY.fromHere);
          turn();
        },
        live: () => look(game.played.length),
      });
    }

    // Back at the latest position: go on with whatever was happening there.
    function resume() {
      const st = game.status();
      if (pending) inspect();
      else if (st.over) over(st, true);
      else { controls(); refresh(false); turn(); }
    }

    function moved() {
      halt();
      refresh(true);
      save();
      turn();
    }

    function accept(uci) {
      game.play(uci);
      moveSound(game);
      moved();
    }

    // The coach looks at the child's move before the bot answers and offers to change a bad one.
    function consider(uci) {
      pending = { was: game.clone(), uci };
      game.play(uci);
      moveSound(game);
      refresh(true);
      save();
      inspect();
    }

    function inspect() {
      halt();
      const { was, uci } = pending;
      const pass = () => { pending = null; controls(); turn(); };
      if (game.status().reason === 'mate') { pass(); return; }
      board.unlock(null);
      controls();
      say(SAY.judging, '', 'silent');
      stop = window.ChessBot.judge(was, uci, (found) => {
        stop = null;
        const r = window.ChessCoach.review(was, uci, found);
        if (!r || (r.soft && tips.has(r.code))) { pass(); return; }
        Sound.play(r.soft ? 'hint' : 'wrong');
        say(REVIEW[r.code](r), r.soft ? '' : 'oops');
        board.arrows(r.reply ? [r.reply] : []);
        board.mark('glow', r.square ? [r.square] : []);
        const decide = (change) => {
          if (r.soft) tips.add(r.code); // advice once per game, mistakes always
          pending = null;
          if (change) game.undo();
          controls();
          refresh(true);
          save();
          turn();
          if (change) say(SAY.tryOther);
        };
        actions([button('change', 'Змінити хід', 'main', 'undo'), button('keep', 'Лишити так')], { change: () => decide(true), keep: () => decide(false) });
        focusMain();
      });
    }

    function turn() {
      const st = game.status();
      if (st.over) { over(st); return; }
      if (game.side === side) {
        board.unlock(side);
        if (st.check) say(SAY.checkYou, 'oops');
        else if (game.played.length) say(SAY.yourMove, '', reader.text === SAY.checkMe ? 'after' : '');
        return;
      }
      board.unlock(null);
      if (st.check) say(SAY.checkMe);
      else say(SAY.thinking, '', 'silent');
      stop = window.ChessBot.think(game, bot.level, (uci) => { stop = null; accept(uci); }, 650);
    }

    function hint() {
      if (game.side !== side || busy) return;
      busy = true;
      say(SAY.thinkingHint, '', 'silent');
      stop = window.ChessBot.think(game, 'hint', (uci) => {
        stop = null;
        busy = false;
        Sound.play('hint');
        board.mark('glow', [uci.slice(0, 2)]);
        board.arrows([uci.slice(0, 4)]);
        const r = window.ChessCoach.explain(game, uci);
        say([SAY.tryThis].concat(EXPLAIN[r.code](r)));
      });
    }

    // Back to the child's previous turn: takes the bot's answer back too.
    function undo() {
      halt();
      pending = null;
      do game.undo(); while (game.played.length && game.side !== side);
      say(SAY.yourMove);
      Sound.play('move');
      controls(); // after a finished game the buttons are different
      moved();
    }

    // again: shown once more after looking at the history
    function over(st, again) {
      forget();
      board.unlock(null);
      const won = st.winner === side, got = won ? 3 : st.winner ? 1 : 2;
      if (!free) progress.complete(id, got);
      if (again) refresh(false);
      else Sound.play(won ? 'win' : st.winner ? 'lose' : 'draw');
      const why = {
        mate: won ? (progress.data.name ? LIVE.won(progress.data.name) : SAY.won) : SAY.lost,
        stalemate: SAY.stalemate, material: SAY.material, repetition: SAY.repetition, fifty: SAY.fifty,
      }[st.reason];
      if (free) {
        say([why, won ? SAY.stronger : SAY.undoAndRetry], won ? 'yay' : '');
        actions([button('again', on ? 'Спочатку' : 'Зіграти ще', on ? '' : 'main', 'again'), canUndo() ? button('undo', 'Хід назад', '', 'undo') : '',
          on ? button('lesson', 'До уроку', 'main') : button('map', 'До карти', 'quiet')],
        { again: lobby, undo, lesson: toLesson, map: () => { location.hash = '#/'; } });
        focusMain();
        return;
      }
      say([why, ...regionEnd(id), ...(won ? [] : [SAY.comeBack])], won ? 'yay' : '');
      $('.extra').insertAdjacentHTML('afterbegin', `<div class="prize">${stars(got)}</div>`);
      actions([
        button('map', 'До карти', 'main'),
        button('again', 'Зіграти ще', '', 'again'),
      ], { map: () => { location.hash = '#/'; }, again: lobby });
      focusMain();
    }

    lobby();
  }

  // ---------- Router ----------

  function route() {
    reader.quit();
    cleanup.splice(0).forEach((f) => f());
    const [, kind, id, more] = location.hash.split('/');
    if (kind !== 'lesson' || (paused && paused.id !== id)) paused = null;
    const node = [...NODES, ...BASIC_NODES].find((n) => n.kind === kind && n.id === id);
    if (kind === 'play') {
      window.scrollTo(0, 0);
      showBot();
    } else if (kind === 'basics') {
      window.scrollTo(0, 0);
      showBasics();
    } else if (kind === 'parents') {
      window.scrollTo(0, 0);
      showParents();
    } else if (kind === 'welcome') {
      window.scrollTo(0, 0);
      showWelcome();
    } else if (node && progress.unlocked(id)) {
      window.scrollTo(0, 0);
      if (kind === 'bot') showBot(id);
      else if (more !== 'play') showLesson(id);
      else if (paused) showBot(null, paused);
      else location.replace(`#/lesson/${id}`); // reloaded: which task it was is not known any more
    } else if (progress.isNew()) location.replace('#/welcome');
    else showMap();
  }
  window.addEventListener('hashchange', route);
  route();
  window.ChessReady = true; // the error screen in index.html waits for this
})();
