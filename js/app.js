// Screens and flow: map, lesson, bot game. Routes: #/  #/lesson/<id>  #/bot/<id>  #/play  #/basics  #/parents
(function () {
  'use strict';
  const { Game } = window.ChessRules;
  const { Session, starsFor } = window.ChessTasks;
  const { LESSONS, BOTS, REGIONS, NODES, BASICS, BASIC_NODES, demoSteps } = window.ChessContent;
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

  const FEEDBACK = {
    notCapture: 'Тут треба щось забрати. Пошукай фігуру суперника.',
    recaptured: 'Ой, тебе заберуть у відповідь! Перевір, хто захищає це поле.',
    smallCatch: 'Непогано, але є здобич, цінніша за цю.',
    mustProtect: 'Ця фігура має залишитися на місці. Захисти її іншою.',
    stillHanging: 'Суперник усе ще може щось забрати. Спробуй інакше.',
    badDefence: 'Так захист ламається: ферзь суперника увірветься. Пошукай надійніший хід.',
    notProtected: 'Цю фігуру ніхто не захищає. Хто може стати на варту?',
    leavesHanging: 'Тепер щось лишилося без захисту. Поглянь, що може забрати суперник.',
    blocksPawn: 'Так слон закриє дорогу своєму пішаку. Знайди вільніше місце.',
    blocksBishop: 'Так кінь закриє дорогу своєму слону. Знайди вільніше місце.',
    mateThreat: 'Обережно! Після цього ходу тобі поставлять мат.',
    noCheck: 'Цей хід не дає шаху. Хто може напасти на короля?',
    losesPiece: 'Так фігуру заберуть. Знайди безпечніший хід.',
    otherEscape: 'Так теж можна врятуватися, але зараз потрібен інший спосіб.',
    stalemate: 'Це пат, нічия! Королю треба ще й дати шах.',
    onlyCheck: 'Це шах, але король ще може врятуватися.',
    notMate: 'Ще не мат. Шукай хід, який дає шах.',
    otherCastle: 'Це рокіровка, але в інший бік.',
    notCastle: 'Потрібна рокіровка: торкни короля і постав його через одну клітинку.',
    notPromotion: 'Веди пішака на останню горизонталь.',
    otherPromotion: 'Можна й так, але тут потрібна інша фігура.',
    notEnPassant: 'Згадай: пішак б’є навскоси на поле, яке інший пішак щойно перескочив.',
    notFork: 'Ця фігура має напасти на дві цілі відразу.',
    forkFails: 'Напад є, але суперник викрутиться. Пошукай ще.',
    notPin: 'Стань на одну лінію з фігурою, за якою ховається хтось важливіший.',
    notAttackPinned: 'Напади пішаком на зв’язану фігуру.',
    notDevelop: 'Виведи коня або слона, який ще стоїть удома.',
    knightOnEdge: 'На краю дошки кінь слабкий. Веди його ближче до центру.',
    noAttack: 'Гарний розвиток, але ферзя краще прогнати. Хто може на нього напасти?',
    otherMove: 'Так ходити можна, але тут потрібен інший хід.',
    otherLineMove: 'Хід можливий, але в цьому дебюті граємо інакше.',
    wrongAnswer: 'Не зовсім. Поглянь на дошку ще раз.',
    notSkewer: 'Стань на лінію, де за цінною фігурою стоїть ще одна.',
    notDiscovered: 'Відійди фігурою, яка закриває дорогу іншій твоїй фігурі.',
    oneCheck: 'Це звичайний шах. Потрібно, щоб на короля напали дві фігури.',
    comboFails: 'Так здобичі буде менше. Кого треба прибрати або заманити спершу?',
    noForcedMate: 'Після цього ходу суперник утече від мату. Шукай далі.',
    losesWin: 'Так перемога вислизне. Пошукай точніший хід.',
    tooLong: 'Ходів забагато. Почнімо цю позицію спочатку!',
    pawnRuns: 'Пішак утече. Порахуй квадрат і стань у нього.',
    exposes: 'Так не можна: твій король буде під шахом!',
    cannot: 'Туди ця фігура не ходить. Дивись на крапки.',
  };
  const WHOM = { p: 'пішака', n: 'коня', b: 'слона', r: 'туру', q: 'ферзя' };
  // Coach texts: what is wrong with a move (review) and why a hint is good (explain).
  const REVIEW = {
    allowsMate: () => 'Стій! Після цього ходу суперник поставить мат. Дивись на стрілку.',
    missedMate: () => 'У тебе був мат в один хід! Хочеш його пошукати?',
    stalemate: () => 'Це пат, нічия. А в тебе був кращий хід!',
    draw: () => 'Після цього ходу буде нічия. А в тебе був кращий хід!',
    hangsMoved: (r) => `Тут заберуть ${WHOM[r.piece]}: поле ${r.square} під боєм. Дивись на стрілку.`,
    ignoredThreat: (r) => `Суперник нападає на ${WHOM[r.piece]} на ${r.square}, і цей хід не рятує.`,
    leftGuard: (r) => `Після цього ходу суперник зможе забрати ${WHOM[r.piece]} на ${r.square}.`,
    missedCapture: (r) => `Так можна, але зараз вигідно забрати ${WHOM[r.piece]} на ${r.square}.`,
    allowsFork: () => 'Обережно, вилка! Суперник нападе на дві твої фігури відразу.',
    weaker: () => 'Після такої відповіді суперника тобі стане важче. Є кращий хід.',
    losesCastling: () => 'Якщо король піде зараз, рокіровки вже не буде. Може, спершу сховати його?',
    earlyQueen: () => 'Ферзю ще зарано виходити: його почнуть ганяти. Спершу виведи коней і слонів.',
  };
  const EXPLAIN = {
    mate: () => 'Це мат!',
    promotes: () => 'Пішак стане сильною фігурою.',
    castles: () => 'Рокіровка сховає короля і введе в гру туру.',
    escapes: () => 'Так найкраще врятуватися від шаху.',
    forks: () => 'Це вилка: напад на дві цілі відразу!',
    takes: (r) => `Вигідно забрати ${WHOM[r.piece]} на ${r.square}.`,
    saves: () => 'Суперник щось атакує, і цей хід рятує від втрат.',
    develops: () => 'Нова фігура виходить у гру.',
    centre: () => 'Пішак займає центр.',
    checks: () => 'Шах! Суперник мусить рятувати короля.',
    attacks: (r) => `Так ти нападаєш на ${WHOM[r.piece]} без захисту на ${r.square}.`,
    solid: () => 'Він нічого не втрачає і покращує твою позицію.',
  };
  const PRAISE = ['Чудово!', 'Так!', 'Влучно!', 'Молодець!', 'Саме так!', 'Блискуче!'];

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
    if (mode === 'off') speaker.stop();
    readButton();
  });

  // Reading aloud: the button is there only while the system has a fitting voice and the sound is not off.
  const speaker = new window.ChessSpeech.Speaker(window.speechSynthesis, window.SpeechSynthesisUtterance, readButton);
  function readButton() {
    Sound.hush(speaker.speaking);
    const b = $('[data-read]');
    if (!b) return;
    const label = speaker.speaking ? 'Зупинити читання' : 'Прочитати вголос';
    b.hidden = Sound.mode() === 'off' || !(speaker.speaking || speaker.voice());
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = ICONS[speaker.speaking ? 'stop' : 'read'];
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) speaker.stop(); });
  window.addEventListener('pagehide', () => speaker.stop()); // some browsers read on after the page is gone

  // The sound of the last move played in `game`.
  function moveSound(game) {
    const m = game.played[game.played.length - 1];
    if (m) Sound.play(game.inCheck() ? 'check' : m.captured ? 'capture' : m.castle ? 'castle' : 'move');
  }

  function shell(title, portrait, back = '#/') {
    app.innerHTML = `<main class="play">
      <header class="bar"><a class="round" href="${back}" aria-label="${back === '#/' ? 'До карти' : 'До списку фігур'}">${ICONS.back}</a><h1>${title}</h1><div class="dots"></div>${soundButton()}</header>
      <div class="table"><div class="board-host"></div>
        <section class="panel">
          <div class="talk"><div class="who">${portrait}</div><p class="say" role="status"></p><button type="button" class="round read" data-read hidden></button></div>
          <div class="extra"></div>
          <div class="actions"></div>
        </section></div></main>`;
    $('[data-read]').onclick = () => (speaker.speaking ? speaker.stop() : speaker.speak($('.say').textContent));
    readButton();
  }

  function say(text, mood) {
    speaker.stop();
    const el = $('.say');
    el.textContent = text;
    $('.talk').className = 'talk ' + (mood || '');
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
  function askName() {
    const first = progress.data.name === null;
    const { box, close } = dialog(`<form class="name-form"><h2>Як тебе звати?</h2>
      <input type="text" maxlength="20" autocomplete="off" aria-label="Твоє ім’я" placeholder="Твоє ім’я">
      <div class="row-btns"><button type="button" class="btn" data-pick="skip">${first ? 'Пропустити' : 'Скасувати'}</button><button class="btn main">Готово</button></div></form>`,
    () => { if (first) progress.setName(''); greet(); });
    const input = box.querySelector('input');
    input.value = progress.data.name || '';
    input.select();
    box.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      progress.setName(input.value);
      close();
      greet();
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
    $('[data-do=name]').onclick = askName;
    greet();
    if (progress.data.name === null) askName();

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
        <p>Гра для дітей 7–9 років, які вже знають, як ходять фігури. Для тих, хто ще не знає, є окремий розділ «${BASICS.title}»: він необов’язковий і відкритий завжди. Уроків на карті: ${NODES.filter((n) => n.kind === 'lesson').length}, суперників-ботів: ${Object.keys(BOTS).length}. Є й вільна гра з підказками тренера.</p>
        <p>Розділи карти незалежні: почати можна з будь-якого. Усередині розділу уроки відкриваються по черзі, а після них чекає суперник, якщо він там є. Порядок розділів на карті лише радить, куди йти далі.</p>
        ${[BASICS, ...REGIONS].map((r) => `<h3>${r.title}</h3><p>${r.about}${r.level ? `. Складність: ${['', 'легка', 'середня', 'висока'][r.level]}` : ''}</p><ul>${r.lessons.map((id) =>
          `<li>${LESSONS[id].title}<small>${LESSONS[id].short}</small></li>`).join('')}</ul>`).join('')}</section>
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
    function task(n) {
      cleanup.splice(0).forEach((f) => f());
      const t = tasks[n];
      session = new Session(t);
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
      say(t.text);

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
        Sound.play('right');
        const end = n === tasks.length - 1;
        actions([button('next', end ? 'Забрати зірки!' : 'Далі', 'main', 'next')], { next: () => (end ? result() : task(n + 1)) });
        focusMain();
      };
      const hintButton = () => actions([button('hint', 'Підказка', '', 'hint')], {
        hint: () => {
          if (!board.side) return;
          const move = s.solution();
          if (!hinted) slip();
          Sound.play('hint');
          hinted++;
          board.mark('glow', [move.slice(0, 2)]);
          if (hinted === 1) say(t.line ? 'Ходи цією фігурою.' : (!s.follow && !(s.long && s.game.played.length) && t.hint) || 'Поглянь на цю фігуру. Що вона може зробити?');
          else { board.arrows([move]); say('Ходи за стрілкою.'); }
        },
      });

      if (t.quiz) {
        board.show(s.introMove ? before(s.game) : s.game, { animate: false });
        if (s.introMove) later(() => { board.show(s.game, { last: s.introMove }); moveSound(s.game); }, 700);
        if (t.move) board.arrows([t.move]);
        actions(s.options.map((o, k) => button('o' + k, o, 'option')), Object.fromEntries(s.options.map((_, k) => ['o' + k, () => {
          if (s.answer(k).ok) finish(`${pick(PRAISE)} ${t.why}`);
          else {
            slip();
            Sound.play('wrong');
            $(`[data-do=o${k}]`).disabled = true;
            say(s.options.length === 2 ? `Не зовсім. ${t.why}` : FEEDBACK.wrongAnswer, 'oops');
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
          finish(t.line ? `${text} Дебют зіграно!` : text);
          return;
        }
        board.show(before(s.game), { last: uci });
        moveSound(before(s.game));
        say(t.line ? text : s.long ? `${text} ${s.left === 1 && t.goal.type === 'mateIn' ? 'Тепер постав мат!' : 'Продовжуй.'}` : `${text} А тепер забери здобич!`, 'yay');
        later(() => {
          board.show(s.game, { last: res.reply });
          moveSound(s.game);
          if (res.done) finish(`${text} Дебют зіграно!`);
          else myTurn();
        }, t.line ? 900 : 1000);
      };
    }

    function result() {
      cleanup.splice(0).forEach((f) => f());
      const got = starsFor(slips, tasks.length);
      progress.complete(id, got);
      Sound.play('star' + got);
      const next = progress.next(id);
      const { name } = progress.data;
      say((got === 3 ? (name ? `Неймовірно! ${name} здобуває три зірки!` : 'Три зірки! Неймовірно!') : got === 2 ? 'Дві зірки! Дуже добре.' : 'Урок пройдено! Повтори його, щоб здобути більше зірок.') + (!basic && !next ? regionEnd(id) : ''), 'yay');
      $('.extra').innerHTML = `<div class="prize">${stars(got)}</div>`;
      actions([
        next ? button('next', next.kind === 'bot' ? 'До суперника!' : 'Наступний урок', 'main', 'next') : button('map', 'До карти', 'main'),
        button('again', 'Ще раз', '', 'again'),
        basic ? '' : button('play', 'Спробувати у грі', 'quiet'),
      ], { map: () => { location.hash = '#/'; }, play: () => { location.hash = '#/play'; }, next: () => go(next), again: () => { slips = 0; demo(0); } });
      focusMain();
    }

    demo(0);
  }

  function focusMain() {
    const b = $('.actions .main');
    if (b) b.focus({ preventScroll: true });
  }

  // Said after the last node of a region.
  const regionEnd = (id) => (!progress.current() ? ' Усю стежку пройдено!' : progress.regionDone(id) ? ' Розділ пройдено! Обери на карті, куди мандрувати далі.' : '');

  const go = (node) => { location.hash = `#/${node.kind}/${node.id}`; };

  // ---------- Bot game ----------

  // With an id: a game on the map. Without: the free game, any strength, with a coach and no effect on the map.
  function showBot(id) {
    const free = !id, slot = free ? 'free' : 'game', old = (free && progress.data.free) || {};
    let botId = id || (has(BOTS, old.bot) ? old.bot : 'snail'), bot = BOTS[botId];
    let coach = free && old.coach !== false, tips = new Set();
    let view = null; // number of moves shown while looking at the history, null at the latest position
    let pending = null; // the child's move the coach is judging: {was, uci}
    shell(free ? 'Вільна гра' : bot.title, PORTRAITS[botId]);
    let game = new Game(), side = 'w', stop = null, busy = false;
    cleanup.push(() => stop && stop());
    const board = new Board($('.board-host'), {
      targets: (from) => targetsOf(game)(from),
      onMove: (from, to) => resolveMove(game, from, to, (uci) => (coach ? consider(uci) : accept(uci))),
    });

    const halt = () => { if (stop) stop(); stop = null; busy = false; };

    const save = () => progress.setGame({ bot: botId, side, coach, moves: game.played.map((m) => m.uci) }, slot);
    const forget = () => progress.setGame(free ? { bot: botId, side, coach, moves: [] } : null, slot);

    function chooseBot(next) {
      botId = next;
      bot = BOTS[next];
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
      game = new Game();
      board.unlock(null);
      board.flip(false);
      board.arrows([]);
      board.show(game, { animate: false });
      say(bot.hello);
      $('.extra').onclick = null;
      if (free) setup();
      else $('.extra').innerHTML = '';
      const saved = restore();
      actions([
        saved ? button('go', 'Продовжити партію', 'main') : '',
        button('w', 'Граю білими', saved ? '' : 'main'),
        button('b', 'Граю чорними', saved ? '' : 'dark'),
      ], { go: () => { side = saved.side; if (free) chooseBot(saved.bot); begin(saved.game); }, w: () => { side = 'w'; begin(new Game()); }, b: () => { side = 'b'; begin(new Game()); } });
    }

    function restore() {
      const g = progress.data[slot];
      if (!g || (free ? !has(BOTS, g.bot) : g.bot !== id) || !g.moves.length || !['w', 'b'].includes(g.side)) return null;
      const replay = new Game();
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
      say('Гра почалась. Хай щастить!');
      controls();
      refresh(false);
      turn();
    }

    function controls() {
      actions([button('hint', 'Підказка', '', 'hint'), button('undo', 'Хід назад', '', 'undo'), button('fresh', 'Нова гра', 'quiet', 'again')], {
        hint, undo,
        fresh: () => {
          if (!game.played.length) { lobby(); return; }
          dialog('<h2>Почати нову гру?</h2><p>Ця партія не збережеться.</p><div class="row-btns"><button type="button" class="btn" data-pick="">Ні, граємо далі</button><button type="button" class="btn main" data-pick="yes">Так, нова гра</button></div>',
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
      for (let i = 0; i < total; i += 2) list.push(`<span>${i / 2 + 1}. ${ply(i)}${i + 1 < total ? ply(i + 1) : ''}</span>`);
      const step = (to, label, icon, off) => `<button type="button" class="btn" data-ply="${to}" aria-label="${label}"${off ? ' disabled' : ''}>${ICONS[icon]}</button>`;
      $('.extra').innerHTML = `<div class="moves" role="group" aria-label="Історія ходів">${list.join('') || 'Тут буде історія ходів.'}</div>
        <div class="steps">${step(0, 'На початок', 'first', !now)}${step(now - 1, 'Попередній хід', 'back', !now)}${step(now + 1, 'Наступний хід', 'next', now === total)}${step(total, 'До останнього ходу', 'last', now === total)}</div>`;
      const mark = $('.moves [aria-current]'), box = $('.moves');
      if (mark) box.scrollTop = mark.offsetTop - box.clientHeight / 2 + mark.offsetHeight / 2;
      const u = $('[data-do=undo]');
      if (u) u.disabled = !game.played.some((_, i) => (i % 2 ? 'b' : 'w') === side);
    }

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
      say(n ? `Так було після ходу ${Math.ceil(n / 2)}. Якщо гратимеш звідси, пізніші ходи зникнуть.` : 'Це початок партії. Якщо гратимеш звідси, усі ходи зникнуть.');
      actions([button('from', 'Грати звідси', 'main'), button('live', 'До останнього ходу')], {
        from: () => {
          while (game.played.length > n) game.undo();
          view = pending = null;
          controls();
          refresh(false);
          save();
          say('Граємо звідси!');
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
      say('Дивлюся на твій хід…');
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
          if (change) say('Спробуй інший хід. Якщо важко, тисни «Підказка».');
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
        if (st.check) say('Тобі шах! Рятуй короля.', 'oops');
        else if (game.played.length) say('Твій хід.');
        return;
      }
      board.unlock(null);
      say(st.check ? 'Ой, мені шах! Думаю…' : 'Думаю…');
      stop = window.ChessBot.think(game, bot.level, (uci) => { stop = null; accept(uci); }, 650);
    }

    function hint() {
      if (game.side !== side || busy) return;
      busy = true;
      say('Дай подумаю разом із тобою…');
      stop = window.ChessBot.think(game, 'hint', (uci) => {
        stop = null;
        busy = false;
        Sound.play('hint');
        board.mark('glow', [uci.slice(0, 2)]);
        board.arrows([uci.slice(0, 4)]);
        const r = window.ChessCoach.explain(game, uci);
        say(`Спробуй такий хід. ${EXPLAIN[r.code](r)}`);
      });
    }

    // Back to the child's previous turn: takes the bot's answer back too.
    function undo() {
      halt();
      pending = null;
      do game.undo(); while (game.played.length && game.side !== side);
      say('Твій хід.');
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
        mate: won ? (progress.data.name ? `Мат! Перемагає ${progress.data.name}!` : 'Мат! Перемога твоя!') : 'Мат. Цього разу виграв суперник.',
        stalemate: 'Пат! Ходів немає, шаху немає. Нічия.',
        material: 'Нічия: фігур замало, щоб поставити мат.',
        repetition: 'Нічия: позиція повторилася тричі.',
        fifty: 'Нічия: 50 ходів без взяття і без ходів пішаками.',
      }[st.reason];
      if (free) {
        say(why + (won ? ' Спробуй сильнішого суперника!' : ' Можеш повернути хід і спробувати інакше.'), won ? 'yay' : '');
        actions([button('again', 'Зіграти ще', 'main', 'again'), button('undo', 'Хід назад', '', 'undo'), button('map', 'До карти', 'quiet')],
          { again: lobby, undo, map: () => { location.hash = '#/'; } });
        focusMain();
        return;
      }
      say(why + regionEnd(id) + (won ? '' : ' Повертайся по перемогу!'), won ? 'yay' : '');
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
    speaker.stop();
    cleanup.splice(0).forEach((f) => f());
    const [, kind, id] = location.hash.split('/');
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
    } else if (node && progress.unlocked(id)) {
      window.scrollTo(0, 0);
      (kind === 'bot' ? showBot : showLesson)(id);
    } else showMap();
  }
  window.addEventListener('hashchange', route);
  route();
  window.ChessReady = true; // the error screen in index.html waits for this
})();
