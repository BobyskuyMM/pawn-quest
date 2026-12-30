// Screens and flow: map, lesson, bot game. Routes: #/  #/lesson/<id>  #/bot/<id>
(function () {
  'use strict';
  const { Game } = window.ChessRules;
  const { Session, starsFor } = window.ChessTasks;
  const { LESSONS, BOTS, REGIONS, NODES, demoSteps } = window.ChessContent;
  const { piece, NAMES, PORTRAITS, ICONS, star, stars } = window.ChessArt;
  const Board = window.ChessBoard;

  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* blocked: progress lives in memory */ }
  const progress = new window.ChessProgress.Progress(NODES, storage);

  const app = document.getElementById('app');
  const $ = (sel) => app.querySelector(sel);

  // Timers and searches belong to the current screen and die with it.
  let cleanup = [];
  const later = (fn, ms) => { const t = setTimeout(fn, ms); cleanup.push(() => clearTimeout(t)); };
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
  const PRAISE = ['Чудово!', 'Так!', 'Влучно!', 'Молодець!', 'Саме так!', 'Блискуче!'];

  // ---------- Shared pieces of UI ----------

  const button = (id, label, cls, icon) => `<button type="button" class="btn ${cls || ''}" data-do="${id}">${icon ? ICONS[icon] : ''}<span>${label}</span></button>`;

  function shell(title, portrait) {
    app.innerHTML = `<main class="play">
      <header class="bar"><a class="round" href="#/" aria-label="До карти">${ICONS.back}</a><h1>${title}</h1><div class="dots"></div></header>
      <div class="table"><div class="board-host"></div>
        <section class="panel">
          <div class="talk"><div class="who">${portrait}</div><p class="say" role="status"></p></div>
          <div class="extra"></div>
          <div class="actions"></div>
        </section></div></main>`;
  }

  function say(text, mood) {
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
    d.querySelector('button').focus();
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

  // ---------- Map ----------

  function showMap() {
    const current = progress.current();
    let n = 0;
    app.innerHTML = `<main class="map">
      <header class="top"><h1>Пішак-мандрівник</h1><p>${star(true)} <b>${progress.total()}</b> із ${NODES.length * 3}</p></header>
      <div class="trail"><svg class="path" aria-hidden="true"><path class="todo"/><path class="done"/></svg>
      ${REGIONS.map((r) => `<section class="region ${r.id}"><div class="sign"><h2>${r.title}</h2><p>${r.about}</p></div><ol>
        ${NODES.filter((x) => x.region === r.id).map((x) => nodeHtml(x, n++, current)).join('')}</ol></section>`).join('')}
      </div>
      <footer>${current ? '' : '<p class="finish">Усю стежку пройдено! Повертайся до будь-якого уроку чи суперника.</p>'}
        <button type="button" class="link" data-do="reset">Почати все спочатку</button></footer></main>`;
    $('[data-do=reset]').onclick = () => dialog(`<h2>Почати все спочатку?</h2><p>Усі зірки зникнуть. Повернути їх не вийде.</p>
      <div class="row-btns"><button type="button" class="btn" data-pick="">Ні, залишити</button><button type="button" class="btn danger" data-pick="yes">Так, стерти</button></div>`,
    (v) => { if (v === 'yes') { progress.reset(); route(); window.scrollTo(0, 0); } });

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
      <span class="label"><b>${info.title}</b><small>${info.short}</small>${got ? stars(got) : here ? '<em>Тобі сюди!</em>' : ''}</span>`;
    return `<li class="spot s${i % 4}">${open ? `<a class="${cls}" href="#/${node.kind}/${node.id}">${inner}</a>`
      : `<div class="${cls}" aria-disabled="true">${inner}<span class="sr">Ще закрито</span></div>`}</li>`;
  }

  // A smooth line through the medals; the walked part is solid.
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
    const at = current ? NODES.indexOf(current) : NODES.length - 1;
    svg.querySelector('.todo').setAttribute('d', line(pts));
    svg.querySelector('.done').setAttribute('d', line(pts.slice(0, at + 1)));
  }

  // ---------- Lesson ----------

  function showLesson(id) {
    const lesson = LESSONS[id], steps = demoSteps(lesson), tasks = lesson.tasks;
    shell(lesson.title, piece('w', 'n'));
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
        board.mark('glow', step.marks || []);
        board.arrows(step.arrows);
      };
      board.unlock(null);
      if (board.black) board.flip(false);
      board.arrows([]);
      board.mark('glow', []);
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
        const end = n === tasks.length - 1;
        actions([button('next', end ? 'Забрати зірки!' : 'Далі', 'main', 'next')], { next: () => (end ? result() : task(n + 1)) });
        focusMain();
      };
      const hintButton = () => actions([button('hint', 'Підказка', '', 'hint')], {
        hint: () => {
          if (!board.side) return;
          const move = s.solution();
          if (!hinted) slip();
          hinted++;
          board.mark('glow', [move.slice(0, 2)]);
          if (hinted === 1) say(t.line ? 'Ходи цією фігурою.' : (!s.follow && !(s.long && s.game.played.length) && t.hint) || 'Поглянь на цю фігуру. Що вона може зробити?');
          else { board.arrows([move]); say('Ходи за стрілкою.'); }
        },
      });

      if (t.quiz) {
        board.show(s.introMove ? before(s.game) : s.game, { animate: false });
        if (s.introMove) later(() => board.show(s.game, { last: s.introMove }), 700);
        if (t.move) board.arrows([t.move]);
        actions(s.options.map((o, k) => button('o' + k, o, 'option')), Object.fromEntries(s.options.map((_, k) => ['o' + k, () => {
          if (s.answer(k).ok) finish(`${pick(PRAISE)} ${t.why}`);
          else {
            slip();
            $(`[data-do=o${k}]`).disabled = true;
            say(s.options.length === 2 ? `Не зовсім. ${t.why}` : FEEDBACK.wrongAnswer, 'oops');
          }
        }])));
        return;
      }

      hintButton();
      if (s.introMove) {
        board.show(before(s.game), { animate: false });
        later(() => { board.show(s.game, { last: s.introMove }); myTurn(); }, 700);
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
          finish(t.line ? `${text} Дебют зіграно!` : text);
          return;
        }
        board.show(before(s.game), { last: uci });
        say(t.line ? text : s.long ? `${text} ${s.left === 1 ? 'Тепер постав мат!' : 'Продовжуй.'}` : `${text} А тепер забери здобич!`, 'yay');
        later(() => {
          board.show(s.game, { last: res.reply });
          if (res.done) finish(`${text} Дебют зіграно!`);
          else myTurn();
        }, t.line ? 900 : 1000);
      };
    }

    function result() {
      cleanup.splice(0).forEach((f) => f());
      const got = starsFor(slips, tasks.length);
      progress.complete(id, got);
      const next = progress.next(id);
      say(got === 3 ? 'Три зірки! Неймовірно!' : got === 2 ? 'Дві зірки! Дуже добре.' : 'Урок пройдено! Повтори його, щоб здобути більше зірок.', 'yay');
      $('.extra').innerHTML = `<div class="prize">${stars(got)}</div>`;
      actions([
        next ? button('next', next.kind === 'bot' ? 'До суперника!' : 'Наступний урок', 'main', 'next') : '',
        button('again', 'Ще раз', '', 'again'),
      ], { next: () => go(next), again: () => { slips = 0; demo(0); } });
      focusMain();
    }

    demo(0);
  }

  function focusMain() {
    const b = $('.actions .main');
    if (b) b.focus({ preventScroll: true });
  }

  const go = (node) => { location.hash = `#/${node.kind}/${node.id}`; };

  // ---------- Bot game ----------

  function showBot(id) {
    const bot = BOTS[id];
    shell(bot.title, PORTRAITS[id]);
    let game = new Game(), side = 'w', stop = null, busy = false;
    cleanup.push(() => stop && stop());
    const board = new Board($('.board-host'), {
      targets: (from) => targetsOf(game)(from),
      onMove: (from, to) => resolveMove(game, from, to, (uci) => { game.play(uci); moved(); }),
    });

    const halt = () => { if (stop) stop(); stop = null; busy = false; };

    function lobby() {
      halt();
      game = new Game();
      board.unlock(null);
      board.flip(false);
      board.arrows([]);
      board.show(game, { animate: false });
      say(bot.hello);
      $('.extra').innerHTML = '';
      const saved = restore();
      actions([
        saved ? button('go', 'Продовжити партію', 'main') : '',
        button('w', 'Граю білими', saved ? '' : 'main'),
        button('b', 'Граю чорними', saved ? '' : 'dark'),
      ], { go: () => { side = saved.side; begin(saved.game); }, w: () => { side = 'w'; begin(new Game()); }, b: () => { side = 'b'; begin(new Game()); } });
    }

    function restore() {
      const g = progress.data.game;
      if (!g || g.bot !== id || !g.moves.length || !'wb'.includes(g.side)) return null;
      const replay = new Game();
      return g.moves.every((m) => replay.play(m)) && !replay.status().over ? { side: g.side, game: replay } : null;
    }

    function begin(g) {
      game = g;
      board.flip(side === 'b');
      say('Гра почалась. Хай щастить!');
      actions([button('hint', 'Підказка', '', 'hint'), button('undo', 'Хід назад', '', 'undo'), button('fresh', 'Нова гра', 'quiet', 'again')], {
        hint, undo,
        fresh: () => {
          if (!game.played.length) { lobby(); return; }
          dialog('<h2>Почати нову гру?</h2><p>Ця партія не збережеться.</p><div class="row-btns"><button type="button" class="btn" data-pick="">Ні, граємо далі</button><button type="button" class="btn main" data-pick="yes">Так, нова гра</button></div>',
            (v) => { if (v === 'yes') { progress.setGame(null); lobby(); } });
        },
      });
      refresh(false);
      turn();
    }

    function refresh(animate) {
      board.arrows([]);
      board.mark('glow', []);
      board.show(game, { animate, last: lastMove(game) });
      const list = [];
      game.played.forEach((m, i) => { if (i % 2) list[list.length - 1] += ` ${m.text}`; else list.push(`${i / 2 + 1}. ${m.text}`); });
      $('.extra').innerHTML = `<div class="moves" tabindex="0" aria-label="Запис партії">${list.map((x) => `<span>${x}</span>`).join('') || 'Тут буде запис партії.'}</div>`;
      $('.moves').scrollTop = 1e6;
      const u = $('[data-do=undo]');
      if (u) u.disabled = !game.played.some((_, i) => (i % 2 ? 'b' : 'w') === side);
    }

    function moved() {
      halt();
      refresh(true);
      progress.setGame({ bot: id, side, moves: game.played.map((m) => m.uci) });
      turn();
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
      stop = window.ChessBot.think(game, bot.level, (uci) => { stop = null; game.play(uci); moved(); }, 650);
    }

    function hint() {
      if (game.side !== side || busy) return;
      busy = true;
      say('Дай подумаю разом із тобою…');
      stop = window.ChessBot.think(game, 'hint', (uci) => {
        stop = null;
        busy = false;
        board.mark('glow', [uci.slice(0, 2)]);
        board.arrows([uci.slice(0, 4)]);
        say('Спробуй такий хід. Здогадаєшся, чому він добрий?');
      });
    }

    // Back to the child's previous turn: takes the bot's answer back too.
    function undo() {
      halt();
      do game.undo(); while (game.played.length && game.side !== side);
      say('Твій хід.');
      moved();
    }

    function over(st) {
      progress.setGame(null);
      board.unlock(null);
      const won = st.winner === side, got = won ? 3 : st.winner ? 1 : 2;
      progress.complete(id, got);
      const next = progress.next(id);
      const why = {
        mate: won ? 'Мат! Перемога твоя!' : 'Мат. Цього разу виграв суперник.',
        stalemate: 'Пат! Ходів немає, шаху немає. Нічия.',
        material: 'Нічия: фігур замало, щоб поставити мат.',
        repetition: 'Нічия: позиція повторилася тричі.',
        fifty: 'Нічия: 50 ходів без взяття і без ходів пішаками.',
      }[st.reason];
      const more = !next ? (won ? ' Ти на вершині! Уся стежка позаду.' : ' Стежку пройдено! Спробуй ще раз здобути перемогу.')
        : won ? '' : ' Партію дограно до кінця, тож стежка відкрита. Повертайся по перемогу!';
      say(why + more, won ? 'yay' : '');
      $('.extra').insertAdjacentHTML('afterbegin', `<div class="prize">${stars(got)}</div>`);
      actions([
        next ? button('next', 'Далі стежкою', 'main', 'next') : button('map', 'До карти', 'main'),
        button('again', 'Зіграти ще', '', 'again'),
      ], { next: () => go(next), map: () => { location.hash = '#/'; }, again: lobby });
      focusMain();
    }

    lobby();
  }

  // ---------- Router ----------

  function route() {
    cleanup.splice(0).forEach((f) => f());
    const [, kind, id] = location.hash.split('/');
    const node = NODES.find((n) => n.kind === kind && n.id === id);
    if (node && progress.unlocked(id)) {
      window.scrollTo(0, 0);
      (kind === 'bot' ? showBot : showLesson)(id);
    } else showMap();
  }
  window.addEventListener('hashchange', route);
  route();
})();
