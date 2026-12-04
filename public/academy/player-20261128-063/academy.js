(() => {
  'use strict';

  const FILES = 'abcdefgh';
  const FILES_RU = ['а', 'бэ', 'цэ', 'дэ', 'е', 'эф', 'же', 'аш'];
  const PIECE_RU = { k: 'король', q: 'ферзь', r: 'ладья', b: 'слон', n: 'конь', p: 'пешка' };
  const GLYPHS = {
    w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
    b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
  };



  const $ = (id) => document.getElementById(id);

  // ===== ГЛОБАЛЬНОЕ СОСТОЯНИЕ СЕАНСА =====
  let activeScreen = 'home'; // home | calib | menu | play | eng
  let trackTab = 'school';   // school | kids | zug
  let zugFilter = 'all';

  // Настройки удобства (действуют сквозно на всех экранах)
  let voiceOn = true;
  let muteAll = false;
  let speakingNow = false;
  let recog = null;
  let listening = false;

  let camMode='idle', camReqEpoch=0, facingMode='environment', stream=null, lastBoardSeenTs=0;
  let corners=[];
  // Прогресс сеанса («Мои успехи» и «Мои партии»)
  const stats = {
    solved: 0,
    lessonsDone: 0,
    trainersDone: 0,
    gamesPlayed: 0,
    movesLog: [],
    badges: ['Первое подключение доски'],
  };

  // ===== 7 КАНОНИЧЕСКИХ РАЗДЕЛОВ ШКОЛЫ (metodika.html, doska, soft, urok) =====
  const SCHOOL_SECTIONS = [
    {
      id: 'today',
      icon: '🌟',
      tag: '15–18 минут · План дня',
      title: 'Сегодня',
      desc: 'Урок дня: короткое объяснение идеи, 3 задачи по теме с подсказкой в 3 ступени и закрепление против бота.',
      featured: true,
    },
    {
      id: 'lessons',
      icon: '📘',
      tag: 'Ступени П1–7 и Мастерская',
      title: 'Уроки',
      desc: 'Лестница Академии: от «Королевства» и первых матов (Steps) до эндшпилей Лусены, Филидора и линии Юсупова — Дворецкого.',
    },
    {
      id: 'puzzles',
      icon: '🧩',
      tag: 'База задач · 3-шаговая подсказка',
      title: 'Задачи',
      desc: 'Мат в 1–2 хода, висящая фигура, вилка, связка и вскрытый удар. Ошибка жёлтая, а подсказка раскрывается в 3 шага.',
    },
    {
      id: 'game',
      icon: '♟',
      tag: 'Бот 55–65% побед · Вдвоём',
      title: 'Игра',
      desc: 'Партия с подстраивающимся соперником (Бот-«зевака», Клубный, Мастер) за белых или чёрных, либо вдвоём на одной доске.',
    },
    {
      id: 'champion',
      icon: '👑',
      tag: 'Классические образцы',
      title: 'Как чемпион',
      desc: 'Найдите решающие ходы Капабланки, Рубинштейна, Морфи и Таля — живой разбор замысла мастера.',
    },
    {
      id: 'mygames',
      icon: '📜',
      tag: 'Журнал и разбор',
      title: 'Мои партии',
      desc: 'Запись сыгранных ходов сеанса и спокойный разбор ключевых моментов без оценок.',
    },
    {
      id: 'progress',
      icon: '🏅',
      tag: 'Ворота ступени · Значки за дело',
      title: 'Мои успехи',
      desc: 'Решённые задачи, освоенные ступени и внутренние значки Академии — без платных сундуков и рейтинговой гонки.',
    },
  ];

  // ===== ДЕТСКИЙ ТРЕК 5–7 ЛЕТ: П1 «КОРОЛЕВСТВО» И П2 (metodika.html, urok) =====
  const academyEntries=[
    {id:'full-lessons',section:'lessons',icon:'📚',tag:'По коду Академии',title:'Моя программа обучения',desc:'Полные ступени школы, темы преподавателя, дебюты и эндшпили.'},
    {id:'full-review',section:'games',icon:'♟',tag:'По коду Академии',title:'Разбор сохранённых партий',desc:'Откройте запись партии в кабинете доски и разберите её по ходам.'}
  ];
  const KIDS_SECTIONS = [
    {
      id: 'kingdom',
      icon: '🏰',
      tag: 'Ступень П1 · 5–7 лет',
      title: 'Королевство (Бом и Скок)',
      desc: 'Сказочное знакомство с полем: ладья Бом ходит по прямым дорожкам, а конь Скок прыгает через преграды.',
      featured: true,
    },
    {
      id: 'kids_p2',
      icon: '⚔️',
      tag: 'Ступень П2 · Правила и шах',
      title: 'Поймай звезду и объяви шах',
      desc: 'Короткие задания по одному правилу за раз: взятие фигуры, защита короля и первый мат.',
    },
    {
      id: 'kids_bot',
      icon: '🐣',
      tag: 'Доброжелательный соперник',
      title: 'Партия с ботом-«зевакой»',
      desc: 'Соперник оставляет учебные шансы (целевой баланс 55–65% побед ребёнка) и мягко подсказывает при невозможных ходах.',
    },
    {
      id: 'z_svetofor',
      icon: '🟢',
      tag: 'ФИДЕ Infinite Chess',
      title: 'Тренажёр «Светофор»',
      desc: 'Поднятую фигуру можно спокойно вернуть: зелёным подсвечиваются доступные поля, правило «тронул — ходи» отключено.',
    },
  ];

  // ===== 12 АВТОРСКИХ ТРЕНАЖЁРОВ КУРСА «ХОД ЗА ХОДОМ» (Zug um Zug, chess-kurs-reab-q7m2) =====
  const ZUG_TRAINERS = [
    {
      id: 'z_foto',
      icon: '📷',
      group: 'Память и внимание',
      title: '1. «Фотограф»',
      desc: 'Запомните, где стояли фигуры (от 2 до 5 клеток), и верните их на места по памяти без таймера.',
      featured: true,
    },
    {
      id: 'z_nevidimka',
      icon: '🕵️',
      group: 'Память и внимание',
      title: '2. «Невидимка»',
      desc: 'Посмотрите на позицию — доска тихо передвинет одну фигуру. Найдите, что именно изменилось.',
    },
    {
      id: 'z_mayak',
      icon: '🚨',
      group: 'Память и внимание',
      title: '3. «Маяк»',
      desc: 'Систематический поиск всех целевых фигур на доске, включая левый и правый края поля.',
    },
    {
      id: 'z_kurier',
      icon: '📦',
      group: 'Рука',
      title: '4. «Курьер» (и «Расставь фигуры»)',
      desc: 'Плавный перенос фигуры в подсвеченную клетку доставки (по принципам целевой практики и HABIT-ILE).',
    },
    {
      id: 'z_oshchup',
      icon: '🤲',
      group: 'Без глаз',
      title: '5. «На ощупь»',
      desc: 'Тактильная ориентация «ряд за рядом» и определение фигуры и клетки со звуковым подтверждением.',
    },
    {
      id: 'z_diktant',
      icon: '🎧',
      group: 'Без глаз',
      title: '6. «Диктант» (методика ВОС)',
      desc: 'Позиция на слух («Белые → Чёрные → Чей ход») и тренировка представления цвета клеток в уме.',
    },
    {
      id: 'z_pozyvnoy',
      icon: '📡',
      group: 'Слух и речь',
      title: '7. «Позывной»',
      desc: 'Найдите на слух названную клетку (в том числе созвучные вертикали b/d и c/e). Ошибка не штрафуется.',
    },
    {
      id: 'z_dispetcher',
      icon: '🎙️',
      group: 'Слух и речь',
      title: '8. «Диспетчер»',
      desc: 'Командуйте ходом голосом («слон c4», «е2 е4») или кнопкой — нагрузка растёт постепенно.',
    },
    {
      id: 'z_shturman',
      icon: '🧭',
      group: 'Память и внимание',
      title: '9. «Штурман» (3 вопроса)',
      desc: 'Перед ходом ответьте на 3 вопроса (Trinchero & Sala): есть ли шах, взятие и что под угрозой?',
    },
    {
      id: 'z_svetofor',
      icon: '🚦',
      group: 'Спокойствие',
      title: '10. «Светофор»',
      desc: 'Сначала посмотрите на разрешённые поля, затем ставьте фигуру. Правило «тронул — ходи» не действует.',
    },
    {
      id: 'z_knopka',
      icon: '🔘',
      group: 'Без рук',
      title: '11. «Первая кнопка»',
      desc: 'Сканирующий выбор фигуры и клетки одной кнопкой (или клавишей Пробел) без необходимости тянуться.',
    },
    {
      id: 'z_gavan',
      icon: '⚓',
      group: 'Спокойствие',
      title: '12. «Тихая гавань»',
      desc: 'Предсказуемое занятие по понятному плану из 3 шагов без сюрпризов, с кнопкой «На сегодня хватит».',
    },
  ];

  // ===== УЧЕБНЫЕ ПОЗИЦИИ И ЗАДАЧИ С 3-СТУПЕНЧАТОЙ ПОДСКАЗКОЙ =====
  const PUZZLES = [
    {
      title: 'Мат по восьмой горизонтали (Ступень 1)',
      fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
      sol: { from: 'd1', to: 'd8' },
      hints: [
        'Шаг 1 из 3: посмотрите на короля чёрных на g8 — пешки f7, g7, h7 не пускают его вперёд.',
        'Шаг 2 из 3: подключите белую ладью d1 по открытой линии «d».',
        'Шаг 3 из 3: сыграйте ладьёй d1 на d8 — это линейный мат.',
      ],
    },
    {
      title: 'Коневая вилка (Ступень 2)',
      fen: 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1',
      sol: { from: 'd5', to: 'c7' },
      hints: [
        'Шаг 1 из 3: чёрный король на e8 и ладья на a8 стоят на полях одного прыжка коня.',
        'Шаг 2 из 3: посмотрите, откуда белый конь d5 может напасть сразу на две фигуры.',
        'Шаг 3 из 3: ход конём d5 на c7 объявляет шах и выигрывает ладью.',
      ],
    },
    {
      title: 'Поддержка ферзя королём (Ступень 1)',
      fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
      sol: { from: 'g6', to: 'g7' },
      hints: [
        'Шаг 1 из 3: чёрный король в углу h8 полностью отрезан.',
        'Шаг 2 из 3: белый король на f6 защищает поля рядом с углом — работает ферзь g6.',
        'Шаг 3 из 3: поставьте ферзя с g6 на g7 — мат под защитой короля.',
      ],
    },
    {
      title: 'Связка по диагонали (Ступень 3)',
      fen: '4k3/8/8/4r3/8/2B5/8/4K3 w - - 0 1',
      sol: { from: 'c3', to: 'e5' },
      hints: [
        'Шаг 1 из 3: оцените незащищённые фигуры чёрных в центре доски.',
        'Шаг 2 из 3: слон c3 смотрит прямо по диагонали на ладью e5.',
        'Шаг 3 из 3: заберите ладью ходом слона c3 на e5.',
      ],
    },
  ];

  const LESSONS_BY_STEP = [
    {
      stepName: 'П1 «Королевство» · Дорожки ладьи Бом',
      fen: '7k/8/8/3R4/8/8/8/K7 w - - 0 1',
      goal: 'Переведите ладью Бом с d5 на поле d8, чтобы осветить верхнюю башню.',
      sol: { from: 'd5', to: 'd8' },
      hints: [
        'Ладья Бом ходит прямо вверх, вниз, влево и вправо.',
        'Выберите ладью на клетке d5.',
        'Переставьте ладью на верхнюю клетку d8.',
      ],
    },
    {
      stepName: 'Ступень 1–2 · Линейный мат двумя фигурами',
      fen: '3k4/R7/3K4/8/8/8/7R/8 w - - 0 1',
      goal: 'Король чёрных отрезан на 8-м ряду. Завершите партию точным ходом ладьи.',
      sol: { from: 'h2', to: 'h8' },
      hints: [
        'Ладья a7 уже сторожит седьмую горизонталь.',
        'Подключите вторую ладью с поля h2.',
        'Сыграйте h2 — h8: мат по восьмому ряду.',
      ],
    },
    {
      stepName: 'Ступень 3 · Мостик Лусены (эндшпиль)',
      fen: '1K1k4/1P6/8/8/3R4/8/r7/8 w - - 0 1',
      goal: 'Освободите дорогу пешке b7 классическим ходом короля из позиции Лусены.',
      sol: { from: 'b8', to: 'a7' },
      hints: [
        'Ладья на d4 уже готова прикрыть короля от шахов на поле b4.',
        'Королю на b8 нужно выйти из-под своей пешки b7.',
        'Сделайте ход королём b8 на a7.',
      ],
    },
    {
      stepName: 'Ступень 5–6 · Профилактика и слабые поля',
      fen: '6k1/5pp1/7p/8/3N4/8/5PPP/6K1 w - - 0 1',
      goal: 'Переведите коня на сильное опорное поле f5 вблизи короля соперника.',
      sol: { from: 'd4', to: 'f5' },
      hints: [
        'Посмотрите на ослабленные белые поля вокруг пешек f7 и h6.',
        'Работать должен централизованный конь d4.',
        'Сыграйте d4 — f5, занимая доминирующую стоянку.',
      ],
    },
  ];

  const CHAMPIONS = [
    {
      title: 'Пол Морфи (Парижская опера, 1858)',
      fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 1',
      goal: 'Найдите знаменитую жертву ладьи Пола Морфи для мгновенного мата в 2 хода!',
      sol: { from: 'd1', to: 'd7' },
      hints: [
        'Шаг 1 из 3: конь на d7 — главный защитник чёрного короля, и он связан слоном g5.',
        'Шаг 2 из 3: белая ладья d1 может уничтожить этого защитника с темпом.',
        'Шаг 3 из 3: пробейте ладьёй d1 на d7 (после взятия последует мат ладьёй или ферзём на b8)!',
      ],
    },
    {
      title: 'Хосе Рауль Капабланка — прорыв в эндшпиле',
      fen: '8/ppp5/8/PPP5/8/8/5k2/5K2 w - - 0 1',
      goal: 'Проведите классический пешечный прорыв тремя пешками против трёх!',
      sol: { from: 'b5', to: 'b6' },
      hints: [
        'Шаг 1 из 3: чёрный король далеко, и одной центральной жертвой можно освободить проходную.',
        'Шаг 2 из 3: обратите внимание на среднюю пешку b5.',
        'Шаг 3 из 3: продвиньте b5 — b6! На любое взятие крайняя пешка «a» или «c» проходит в ферзи.',
      ],
    },
  ];

  // ===== TOAST И РЕЧЬ (С АНТИ-ЭХО ЗАЩИТОЙ МИКРОФОНА!) =====
  let toastTimer = null;
  function showToast(msg, ms = 2800) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  let speechGeneration=0;
  function speak(text, onDone, onFail) {
    const token=++speechGeneration;
    if(!text || !voiceOn || muteAll || !window.speechSynthesis){onFail?.();return;}
    try {
      window.speechSynthesis.cancel();speakingNow=true;
      const u=new SpeechSynthesisUtterance(text);
      u.lang='ru-RU';u.rate=pref('quiet')?0.92:1;
      u.onend=()=>{if(token===speechGeneration){speakingNow=false;onDone?.();}};
      u.onerror=()=>{if(token===speechGeneration){speakingNow=false;onFail?.();}};
      window.speechSynthesis.speak(u);
    } catch(_){speakingNow=false;onFail?.();}
  }

  function setPrompt(text, tone = 'normal', label = 'Наставник') {
    const box = $('prompt-box');
    box.className = 'prompt-box' + (tone === 'warn' ? ' warn' : tone === 'ok' ? ' ok' : '');
    $('prompt-label').textContent = label;
    $('prompt-text').textContent = text;
    speak(text);
  }

  // Чтение позиции целиком по стандарту ВОС / Braille Chess Association (doska.html): «Белые → Чёрные → Чей ход»
  function sqSpoken(sq) {
    const f = FILES.indexOf(sq[0]);
    return (FILES_RU[f] || sq[0]) + ' ' + sq[1];
  }

  function readPositionAloud(chessInst) {
    if (!chessInst) {
      speak($('prompt-text').textContent);
      return;
    }
    const groups = { w: {}, b: {} };
    const order = ['k', 'q', 'r', 'b', 'n', 'p'];
    for (let r = 8; r >= 1; r--) {
      for (let c = 0; c < 8; c++) {
        const sq = FILES[c] + r;
        const p = chessInst.get(sq);
        if (p) {
          (groups[p.color][p.type] = groups[p.color][p.type] || []).push(sq);
        }
      }
    }
    const sideStr = (col) => order
      .filter((t) => groups[col][t])
      .map((t) => PIECE_RU[t] + ' ' + groups[col][t].map(sqSpoken).join(', '))
      .join('; ');
    const turnStr = chessInst.turn() === 'w' ? 'Ход белых.' : 'Ход чёрных.';
    const msg = `Белые: ${sideStr('w') || 'нет фигур'}. Чёрные: ${sideStr('b') || 'нет фигур'}. ${turnStr}`;
    showToast('🔊 Читаю позицию целиком…', 3200);
    speak(msg);
  }

  // ===== ГОЛОСОВЫЕ КОМАНДЫ =====
  function initSpeechRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    recog = new SR();
    recog.lang = 'ru-RU';
    recog.continuous = true;
    recog.interimResults = false;

    recog.onstart = () => {
      listening = true;
      $('btn-mic').classList.add('listening');
      $('btn-mic').setAttribute('aria-pressed', 'true');
      showToast('🎤 Голосовое управление включено');
    };
    recog.onend = () => {
      listening = false;
      $('btn-mic').classList.remove('listening');
      $('btn-mic').setAttribute('aria-pressed', 'false');
    };
    recog.onerror = () => {
      listening = false;
      $('btn-mic').classList.remove('listening');
    };
    recog.onresult = (e) => {
      if (speakingNow) return; // Строго по ТЗ: не распознавать собственную озвучку!
      const phrase = (e.results[e.resultIndex || e.results.length - 1]?.[0]?.transcript || '').toLowerCase().trim();
      if (!phrase) return;
      showToast(`🎤 «${phrase}»`, 2200);
      handleVoiceInput(phrase);
    };
  }

  function handleVoiceInput(p) {
    const clean = p.replace(/ё/g, 'е');
    if (activeScreen === 'home' && /нач|дале|дальше|старт/.test(clean)) {
      startEntryFlow();
      return;
    }
    if(activeScreen==='calib'){
      if(/повтор|подсказ/.test(clean))$('repeat-hint').click();
      else if(/назад/.test(clean))$('calib-back').click();
      else if(/подтверждение текстом/.test(clean) && !$('text-confirm').hidden)$('text-confirm').click();
      return;
    }
    if(['profile','menu','device'].includes(activeScreen)){
      if(activeScreen==='profile' && /дальше|занятиям|продолж/.test(clean)){$('profile-next').click();return;}
      const normalize=t=>t.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9 ]/g,' ').replace(/ +/g,' ').trim();
      const phrase=normalize(clean).replace(/^(?:выбрать|выбери|открой|включи) /,'');
      const control=visibleControls().find(el=>{
        const title=el.querySelector('strong,.cat-title')?.textContent || el.textContent;
        return normalize(title)===phrase || (phrase.length>=4 && normalize(title).includes(phrase));
      });
      control?.click();return;
    }
    if (/меню|раздел|назад/.test(clean) && activeScreen === 'play') {
      showScreen('menu');
      return;
    }
    if (activeScreen === 'play') {
      if (/позиц|что стоит/.test(clean)) { readPositionAloud(playState.chess); return; }
      if (/подсказ|помощ/.test(clean)) { triggerHint(); return; }
      if (/отмен/.test(clean)) { undoPlayMove(); return; }
      const coords = parseSpokenSquares(clean);
      if (coords.length >= 2) { tryPlayMove(coords[0], coords[1]); return; }
      if (coords.length === 1) { handleSquareClick(coords[0]); return; }
    }
  }

  function parseSpokenSquares(phrase) {
    const fileMap = {
      'эй': 'a', 'а': 'a', 'бэ': 'b', 'б': 'b', 'би': 'b', 'цэ': 'c', 'ц': 'c', 'си': 'c',
      'дэ': 'd', 'д': 'd', 'ди': 'd', 'е': 'e', 'и': 'e', 'эф': 'f', 'ф': 'f',
      'же': 'g', 'жэ': 'g', 'гэ': 'g', 'аш': 'h', 'х': 'h',
    };
    const numMap = ['один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь'];
    const direct = phrase.match(/[a-h][1-8]/g);
    if (direct && direct.length) return direct;
    const tokens = phrase.replace(/[,.–-]/g, ' ').split(/\s+/);
    const out = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      const f = fileMap[tokens[i]] || tokens[i];
      const n = numMap.indexOf(tokens[i + 1]) + 1 || Number(tokens[i + 1]);
      if (/^[a-h]$/.test(f) && n >= 1 && n <= 8) out.push(f + n);
    }
    return out;
  }

  // ===== МАТЕМАТИКА 3x3 ГОМОГРАФИИ И КОМПЬЮТЕРНОГО ЗРЕНИЯ =====
  function computeHomography(pts) {
    const [{ x: x0, y: y0 }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }] = pts;
    const dx1 = x1 - x2, dy1 = y1 - y2;
    const dx2 = x3 - x2, dy2 = y3 - y2;
    const sx = x0 - x1 + x2 - x3;
    const sy = y0 - y1 + y2 - y3;
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-6) return null;
    const g = (sx * dy2 - dx2 * sy) / det;
    const h = (dx1 * sy - sx * dy1) / det;
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
  }

  function uvToCanvas(pts, u, v, H_cached) {
    const H = H_cached || computeHomography(pts);
    if (!H) return { x: 400, y: 300 };
    const w = H[6] * u + H[7] * v + H[8];
    return { x: (H[0] * u + H[1] * v + H[2]) / w, y: (H[3] * u + H[4] * v + H[5]) / w };
  }

  function drawVideoCover(c2d, video, w, h) {
    const vw = video.videoWidth || w, vh = video.videoHeight || h;
    const vr = vw / vh, cr = w / h;
    let sx = 0, sy = 0, sw = vw, sh = vh;
    if (vr > cr) { sw = vh * cr; sx = (vw - sw) / 2; }
    else { sh = vw / cr; sy = (vh - sh) / 2; }
    c2d.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  }

  function drawOverlayGrid(c2d, w, h) {
    const scaleX = w / 800, scaleY = h / 600;
    const scaled = corners.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY }));
    const H = computeHomography(scaled);
    c2d.save();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p0 = uvToCanvas(scaled, c / 8, r / 8, H);
        const p1 = uvToCanvas(scaled, (c + 1) / 8, r / 8, H);
        const p2 = uvToCanvas(scaled, (c + 1) / 8, (r + 1) / 8, H);
        const p3 = uvToCanvas(scaled, c / 8, (r + 1) / 8, H);
        c2d.beginPath();
        c2d.moveTo(p0.x, p0.y); c2d.lineTo(p1.x, p1.y);
        c2d.lineTo(p2.x, p2.y); c2d.lineTo(p3.x, p3.y);
        c2d.closePath();
        c2d.fillStyle = (r + c) % 2 === 1 ? 'rgba(56, 201, 142, 0.20)' : 'rgba(255, 255, 255, 0.05)';
        c2d.fill();
      }
    }
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const a = uvToCanvas(scaled, 0, t, H), b = uvToCanvas(scaled, 1, t, H);
      c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y);
      c2d.strokeStyle = i === 0 || i === 8 ? '#38c98e' : 'rgba(56, 201, 142, 0.62)';
      c2d.lineWidth = (i === 0 || i === 8 ? 2.6 : 1.1) * scaleX;
      c2d.stroke();
      const c = uvToCanvas(scaled, t, 0, H), d = uvToCanvas(scaled, t, 1, H);
      c2d.beginPath(); c2d.moveTo(c.x, c.y); c2d.lineTo(d.x, d.y);
      c2d.stroke();
    }
    c2d.fillStyle = '#b5f5d8';
    c2d.font = `bold ${Math.max(10, Math.round(13 * scaleX))}px Inter, sans-serif`;
    for (let i = 0; i < 8; i++) {
      const f = uvToCanvas(scaled, (i + 0.5) / 8, 1.045, H);
      c2d.fillText(FILES[i], f.x - 3, f.y);
      const rk = uvToCanvas(scaled, -0.045, (i + 0.5) / 8, H);
      c2d.fillText(String(8 - i), rk.x, rk.y + 4);
    }
    c2d.restore();
  }

  const tracker = createBoardTracker();
  let selectedActivity = '', selectedLevel = 0, resumeGame = false;
  let lockNotice = 0, lockAt = 0, spoken = false, voiceFailed = false;
  let lastHint = '', hintAt = 0, usable = false, decodedFrames=0;
  function clearLock() {
    lockNotice++; lockAt=0; spoken=false; voiceFailed=false; usable=false;
    $('text-confirm').hidden=true;
  }
  function stopCamera() {
    camReqEpoch++;
    clearLock(); tracker.reset();
    if (stream) stream.getTracks().forEach(track=>track.stop());
    stream=null; decodedFrames=0; $('vid').srcObject=null; camMode='idle'; lastHint='';
  }
  function hint(message, announce=false) {
    if (message!==lastHint) {
      $('calib-status-line').textContent=message;
      lastHint=message;
      if(announce && performance.now()-hintAt>3200) {hintAt=performance.now(); speak(message);}
    }
  }
  async function openCameraStream() {
    stopCamera();
    const ticket=camReqEpoch;
    $('calib-pill').textContent='Подключение камеры';
    hint('Разрешите доступ к камере. Направьте её на четыре угловые метки доски.');
    speak(lastHint);
    try {
      const next=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:facingMode},width:{ideal:1280},height:{ideal:960}}});
      if (ticket!==camReqEpoch) {next.getTracks().forEach(track=>track.stop());return;}
      stream=next;
      $('vid').srcObject=next; await $('vid').play();
      if (ticket!==camReqEpoch) return;
      camMode='camera'; hintAt=0;
      if($('vid').requestVideoFrameCallback){
        function frameDecoded(){if(ticket!==camReqEpoch)return;decodedFrames++;$('vid').requestVideoFrameCallback(frameDecoded);}
        $('vid').requestVideoFrameCallback(frameDecoded);
      }
    } catch (e) {
      if(ticket!==camReqEpoch)return;
      stopCamera();
      $('calib-pill').textContent='Камера недоступна';
      hint(e.name==='NotAllowedError'?'Разрешите камеру в настройках приложения или браузера и нажмите «Повторить подключение».':'Проверьте подключение камеры и нажмите «Повторить подключение».');
      speak(lastHint);
    }
  }
  function reportLock(now) {
    lockAt=now;
    const ticket=++lockNotice;
    // Сохраняем калибровку стола в настройках устройства (общая запись для академии и ботов).
    let text='Автокалибровка прошла успешно. Доска готова.';
    if (window.TableCalibration && corners.length===4) {
      const pts=corners.map(p=>({x:p.x/1.25,y:p.y/1.25})), prev=TableCalibration.load();
      if (prev && TableCalibration.moved(pts,prev)) text='Доска сдвинулась. Новая калибровка сохранена.';
      TableCalibration.save(pts,{facingMode,camera:stream?.getVideoTracks()[0]?.label||''});
    }
    $('calib-pill').textContent='✓ Доска готова';hint(text);
    if (pref('touch')) navigator.vibrate?.([180,90,180]);
    if (!voiceOn || muteAll) {spoken=true;return;}
    function failed() {
      if(ticket!==lockNotice)return;
      voiceFailed=true;
      $('text-confirm').hidden=false;
      hint('Доска найдена. Озвучка недоступна. Повторите подсказку или получите подтверждение текстом.');
    }
    speak(text,()=>{if(ticket===lockNotice){spoken=true;voiceFailed=false;$('text-confirm').hidden=true;}},failed);
  }
  function finishLock() {
    usable=true;
    if (resumeGame) {
      resumeGame=false;showScreen('play');
      if (needsBot()) queueBot();
    } else launchActivity(selectedActivity);
    $('play-cam-badge').textContent='✓ Доска откалибрована';
  }
  function tickVisionLoop() {
    requestAnimationFrame(tickVisionLoop);
    if (!['calib','play'].includes(activeScreen) || camMode!=='camera' || document.hidden) return;
    const now=performance.now(), video=$('vid');
    const result=tracker.inspect(video,now,decodedFrames);
    const cv=$(activeScreen==='calib'?'cv-main':'cv-mini');
    const ctx=cv.getContext('2d');
    if(video.videoWidth && video.readyState>=2) drawVideoCover(ctx,video,cv.width,cv.height);
    if(result.points){corners=result.points; drawOverlayGrid(ctx,cv.width,cv.height);}
    if (activeScreen==='play') {
      if(result.ready) {
        if(!usable && needsBot())queueBot();
        usable=true;lastBoardSeenTs=now;return;
      }
      if(usable && pref('touch'))navigator.vibrate?.([420]);
      if(usable && needsBot())cancelBot();
      usable=false;
      if (now-lastBoardSeenTs<650) return;
      resumeGame=true; showScreen('calib'); clearLock();
      $('calib-pill').textContent='Проверяем положение доски';
      hint(result.hint,true); return;
    }
    if (!result.ready) {
      if(lockAt){clearLock(); if(window.speechSynthesis) window.speechSynthesis.cancel();}
      $('calib-pill').textContent='Ищем углы';hint(result.hint,true);return;
    }
    lastBoardSeenTs=now;
    if(!lockAt){reportLock(now);return;}
    if(document.querySelector('dialog[open]'))return;
    if(!voiceOn && !spoken && !voiceFailed)spoken=true;
    if(!spoken && !voiceFailed && now-lockAt>8500){
      voiceFailed=true;$('text-confirm').hidden=false;
      hint('Доска найдена. Не слышно подтверждения? Повторите подсказку или выберите текст.');
    }
    if(spoken && now-lockAt>=1600) finishLock();
  }
  function startPhysical() {
    resumeGame=false;showScreen('calib');openCameraStream();
  }
  function startTablet() {
    stopCamera();camMode='demo';resumeGame=false; launchActivity(selectedActivity);
  }

  // ===== НАВИГАЦИЯ ПО ЭКРАНАМ =====
  function showScreen(name) {
    if(name!=='calib' && name!=='play') {stopCamera();resumeGame=false;}
    if(name!=='play')cancelBot();
    activeScreen=name;
    $('comfort-drawer').hidden=true;$('btn-comfort').setAttribute('aria-expanded','false');
    document.querySelector('.scan-target')?.classList.remove('scan-target');scanIndex=-1;
    for(const screen of document.querySelectorAll('main > .view'))screen.hidden=screen.id!=='screen-'+name;
    const ids={home:'hero-heading',profile:'profile-title',device:'device-title',calib:'calib-heading',menu:'menu-heading',play:'play-heading'};
    if (!['play','calib'].includes(name)) closeLibrary();
    if(name==='menu')renderCatalog();
    $('top-subtitle').textContent=name==='home'?'Шахматная академия':$(ids[name]).textContent;
    if(name==='play'){
      $('cam-mini-card').hidden=camMode!=='camera';
      $('play-cam-badge').textContent=camMode==='camera'?'✓ Доска откалибрована':'Только на экране';
    }
    $(ids[name]).focus(); window.scrollTo(0,0);
    if(name==='profile')speak('Как вам удобнее играть? Выберите настройки или скажите «к занятиям».');
    if(name==='menu')speak('Чем займёмся? Скажите «Уроки», «Задачи», «Игра» или «Тренажёры».');
    if(name==='device')speak($('selected-activity').textContent+'. Выберите «На физической доске» или «Только на экране».');
  }
  const choices=[
    ['voice','Слушать подсказки','Озвучивать шаги и результат камеры'],
    ['text','Читать без звука','Все подсказки текстом, микрофон по желанию'],
    ['contrast','Крупно и контрастно','Увеличить подписи и выделить кнопки'],
    ['large','Удобнее большие кнопки','Больше места для нажатия'],
    ['quiet','Спокойно, по шагам','Отключить анимацию, повторять подсказку по запросу'],
    ['switch','Управлять одной кнопкой','Автоперебор действий. Пробел выбирает выделенное'],
    ['touch','Ориентироваться на ощупь','Экранный диктор или Брайль средствами устройства; вибрация при поддержке'],
    ['silentInput','Отвечать без речи','Все шаги доступны кнопками, микрофон выключен']
  ];
  const ages=['Дети и подростки','Взрослые и семьи','Старший возраст'];
  const opponents=['Пешка','Конёк','Слонёнок','Ладья','Ферзь','Король','Мастер','Гроссмейстер'];
  let preferences={voice:true}, age='', scanIndex=-1;
  try { const saved=JSON.parse(localStorage.getItem('chess-player-comfort-v1'));if(saved){preferences={...preferences,...saved.options};age=ages.includes(saved.age)?saved.age:'';} }catch(_){}
  function pref(key){return !!preferences[key];}
  function remember(){try{localStorage.setItem('chess-player-comfort-v1',JSON.stringify({options:preferences,age}));}catch(_){}}
  function choiceButton(parent,key,title,desc,toggle) {
    const b=document.createElement('button');b.className='choice';b.type='button';b.dataset.choice=key;
    const name=document.createElement('strong');name.textContent=title;b.append(name);
    if(desc){const detail=document.createElement('small');detail.textContent=desc;b.append(detail);}
    b.setAttribute('aria-pressed','false');b.onclick=toggle;$(parent).append(b);return b;
  }
  function setPref(key,value) {
    preferences[key]=value;
    if(key==='text'){preferences.voice=!value;}
    if(key==='voice'){preferences.text=!value;}
    if(key==='silentInput' && value && listening)recog?.stop();
    applyPrefs();remember();
  }
  function applyPrefs(){
    voiceOn=pref('voice');muteAll=pref('text');
    document.body.classList.toggle('hc',pref('contrast'));
    document.body.classList.toggle('quiet',pref('quiet'));
    document.body.classList.toggle('large-controls',pref('large')||pref('contrast'));
    for(const key of ['contrast','quiet'])$('opt-'+key).checked=pref(key);
    $('opt-mute').checked=muteAll;syncVoiceButtons();
    for(const el of $('access-grid').children)el.setAttribute('aria-pressed',String(pref(el.dataset.choice)));
    for(const el of $('age-grid').children)el.setAttribute('aria-pressed',String(el.dataset.choice===age));
    if(!pref('switch')){document.querySelector('.scan-target')?.classList.remove('scan-target');scanIndex=-1;}
  }
  for(const [key,title,desc] of choices)choiceButton('access-grid',key,title,desc,()=>setPref(key,!pref(key)));
  for(const title of ages)choiceButton('age-grid',title,title,'',()=>{age=age===title?'':title;applyPrefs();remember();});
  function selectLevel(i){
    selectedLevel=i;
    [...$('level-grid').children].forEach((el,n)=>el.setAttribute('aria-pressed',String(i===n)));
  }
  [...opponents,'Вдвоём'].forEach((title,i)=>choiceButton('level-grid',String(i),i<8?(i+1)+' · '+title:title,'',()=>selectLevel(i)));
  function pickActivity(id) {
    selectedActivity=id;resumeGame=false;
    if(['mygames','progress','full-review'].includes(id)){stopCamera();launchActivity(id);return;}
    $('game-options').hidden=!['game','kids_bot'].includes(id);
    const title=[...SCHOOL_SECTIONS,...KIDS_SECTIONS,...ZUG_TRAINERS,...academyEntries].find(item=>item.id===id)?.title || '';
    $('selected-activity').textContent=title;
    if(id==='kids_bot') selectLevel(0); else selectLevel(selectedLevel);
    showScreen('device');
  }
  function visibleControls(){
    const drawer=$('comfort-drawer');
    const root=drawer.hidden?$('screen-'+activeScreen):drawer;
    return root?[...root.querySelectorAll('button,a[href],summary')].filter(el=>!el.disabled && el.getClientRects().length):[];
  }
  function scanNext(){
    const buttons=visibleControls();document.querySelector('.scan-target')?.classList.remove('scan-target');
    if(!buttons.length || document.querySelector('dialog[open]'))return;
    scanIndex=(scanIndex+1)%buttons.length;
    const b=buttons[scanIndex]; b.classList.add('scan-target');b.focus({preventScroll:true});
    if (b.getBoundingClientRect().bottom>innerHeight || b.getBoundingClientRect().top<0)b.scrollIntoView({block:'nearest'});
  }
  setInterval(()=>{if(pref('switch')&&!document.hidden)scanNext();},2100);
  document.addEventListener('keydown',e=>{
    if(pref('switch') && e.code==='Space' && e.target.tagName!=='INPUT'){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)document.querySelector('.scan-target')?.click();
    }
  },true);
  function startEntryFlow(){showScreen('profile');}

  // ===== РЕНДЕР КАТАЛОГА ПРОГРАММ И ТРЕНАЖЁРОВ =====
  function renderCatalog() {
    const grid = $('catalog-grid');
    grid.replaceChildren();
    $('zug-filter-bar').hidden = trackTab !== 'zug';

    let items = [];
    if (trackTab === 'school') items = [SCHOOL_SECTIONS[0],academyEntries[0],...SCHOOL_SECTIONS.slice(1),academyEntries[1]];
    else if (trackTab === 'kids') items = KIDS_SECTIONS;
    else {
      items = ZUG_TRAINERS.filter((t) => zugFilter === 'all' || t.group === zugFilter);
    }

    items.forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-card' + (it.featured ? ' featured' : '');
      btn.innerHTML = `
        <div class="cat-top">
          <span class="cat-icon" aria-hidden="true">${it.icon}</span>
          <span class="cat-tag">${it.tag || it.group}</span>
        </div>
        <div class="cat-title">${it.title}</div>
        <div class="cat-desc">${it.desc}</div>
      `;
      btn.dataset.activity=it.id;btn.onclick = () => pickActivity(it.id);
      grid.appendChild(btn);
    });
  }

  // ===== ИГРОВОЕ И УЧЕБНОЕ ЯДРО (ЭКРАН 4) =====
  const playState = {
    id: null,
    chess: null,
    selectedSq: null,
    hintSquares: [],
    lastMove: null,
    hintStep: 0,
    itemIdx: 0,

    playerColor: 'w', // w | b | pair
    trainerTarget: null,
    memoryTargets: [],
    memoryPhase: 'show',
    memoryIdx: 0,
    scanIdx: 0,
    scanStage: 'piece',
  };

  function renderOptionsBar(html) {
    const box = $('play-options');
    box.innerHTML = html || '';
    box.hidden = !html;
  }

  function closeLibrary(){
    $('academy-course').replaceChildren();$('academy-course').hidden=true;$('local-activity').hidden=false;
  }
  function openLibrary(entry){
    const board='https://31-220-79-153.nip.io/demo/chess-vhod-9q3t7w/doska.html';
    window.location.assign(board+(entry.section==='games'?'#mygames':''));
  }
  function launchActivity(id) {
    playState.id = id;
    playState.selectedSq = null;
    playState.hintSquares = [];
    playState.lastMove = null;
    playState.hintStep = 0;
    playState.itemIdx = 0;
    $('btn-next-item').hidden = true;
    $('btn-hint').hidden = false;
    $('btn-undo').hidden = false;
    $('btn-hint').textContent = '💡 Подсказка (шаг 1 из 3)';

    showScreen('play');
    const entry=academyEntries.find(item=>item.id===id);
    if(entry){openLibrary(entry);return;}
    closeLibrary();

    if (id === 'today') {
      $('top-subtitle').textContent = 'Сегодня · Урок дня';
      $('play-category-badge').textContent = 'Сегодня · 15 минут';
      setupPuzzleItem(PUZZLES[0], 'Урок дня: Линейный удар по последней горизонтали',
        '3 минуты — понять идею, затем решить позицию и закрепить в игре.');
      $('btn-next-item').hidden = false;
    } else if (id === 'lessons' || id === 'kingdom' || id === 'kids_p2') {
      $('top-subtitle').textContent = 'Уроки по ступеням';
      $('play-category-badge').textContent = id === 'kingdom' ? 'П1 «Королевство»' : 'Ступени Академии';
      playState.itemIdx = id === 'kingdom' ? 0 : 1;
      setupLessonStep(playState.itemIdx);
    } else if (id === 'puzzles') {
      $('top-subtitle').textContent = 'Задачи';
      $('play-category-badge').textContent = 'Подсказка в 3 шага';
      setupPuzzleItem(PUZZLES[0]);
      $('btn-next-item').hidden = false;
    } else if (id === 'champion') {
      $('top-subtitle').textContent = 'Как чемпион';
      $('play-category-badge').textContent = 'Классические партии';
      setupChampionItem(0);
      $('btn-next-item').hidden = false;
    } else if (id === 'game' || id === 'kids_bot') {
      $('top-subtitle').textContent = 'Игра';
      $('play-category-badge').textContent = 'Игра';
      playState.playerColor = selectedLevel===8?'pair':'w';
      setupFullGame();
    } else if (id === 'mygames') {
      showMyGamesScreen();
    } else if (id === 'progress') {
      showProgressScreen();
    } else {
      setupZugTrainer(id);
    }
  }

  function setupPuzzleItem(pz, customTitle, customSub) {
    playState.chess = new Chess(pz.fen);
    playState.currentPuzzle = pz;
    playState.hintStep = 0;
    playState.selectedSq = null;
    playState.hintSquares = [];
    $('play-heading').textContent = customTitle || pz.title;
    $('play-subtitle').textContent = customSub || 'Найдите сильнейший ход белых. Если трудно — возьмите подсказку по одной ступени.';
    renderOptionsBar('');
    $('btn-hint').textContent = '💡 Подсказка (шаг 1 из 3)';
    renderChessBoard();
    setPrompt('Ход белых. Найдите точное решение на доске.', 'normal', 'Задание');
  }

  function setupLessonStep(idx) {
    const ls = LESSONS_BY_STEP[idx % LESSONS_BY_STEP.length];
    playState.itemIdx = idx % LESSONS_BY_STEP.length;
    playState.chess = new Chess(ls.fen);
    playState.currentPuzzle = { title: ls.stepName, fen: ls.fen, sol: ls.sol, hints: ls.hints };
    playState.hintStep = 0;
    playState.selectedSq = null;
    playState.hintSquares = [];
    $('play-heading').textContent = ls.stepName;
    $('play-subtitle').textContent = ls.goal;
    $('btn-next-item').hidden = false;
    renderOptionsBar(LESSONS_BY_STEP.map((item, i) =>
      `<button type="button" class="mode-pill ${i === playState.itemIdx ? 'active' : ''}" data-step-idx="${i}">${item.stepName.split('·')[0].trim()}</button>`
    ).join(''));
    $('play-options').querySelectorAll('[data-step-idx]').forEach((b) => {
      b.onclick = () => setupLessonStep(Number(b.dataset.stepIdx));
    });
    renderChessBoard();
    setPrompt(ls.goal, 'normal', 'Урок ступени');
  }

  function setupChampionItem(idx) {
    const ch = CHAMPIONS[idx % CHAMPIONS.length];
    playState.itemIdx = idx % CHAMPIONS.length;
    setupPuzzleItem(ch, ch.title, ch.goal);
  }

  function setupFullGame() {
    playState.chess = new Chess();
    playState.currentPuzzle = null;
    playState.selectedSq = null;
    playState.hintSquares = [];
    playState.lastMove = null;
    $('play-heading').textContent = playState.playerColor === 'pair' ? 'Партия вдвоём' : 'Партия с компьютером';
    $('play-subtitle').textContent = 'Можно ходить касанием, координатами или голосом.';
    $('btn-next-item').hidden = true;
    $('btn-hint').textContent = '💡 Предложить ход';

    const levelName=selectedLevel===8?'Вдвоём':(selectedLevel+1)+' · '+opponents[selectedLevel];
    renderOptionsBar('<strong>'+levelName+'</strong> <button type="button" class="mode-pill" id="btn-flip-side">Цвет: '+(playState.playerColor==='b'?'Чёрные':'Белые')+'</button>');
    $('btn-flip-side').hidden=selectedLevel===8;
    const flipSide = $('btn-flip-side');
    if (flipSide) {
      flipSide.onclick = () => {
        playState.playerColor = playState.playerColor === 'b' ? 'w' : 'b';
        setupFullGame();
      };
    }

    renderChessBoard();
    if (playState.playerColor === 'b') {
      queueBot();
    } else {
      setPrompt('Ваш ход белыми. Спокойной и интересной партии!', 'normal', 'Партия');
    }
  }

  function showMyGamesScreen() {
    playState.chess = new Chess();
    $('play-heading').textContent = 'Мои партии';
    $('play-subtitle').textContent = 'Журнал ходов текущего сеанса и спокойный разбор.';
    $('btn-hint').hidden = true;
    $('btn-undo').hidden = true;
    renderOptionsBar('<button type="button" class="mode-pill active" id="go-new-game">Начать новую партию →</button>');
    $('go-new-game').onclick = () => pickActivity('game');
    renderChessBoard();
    const logTxt = stats.movesLog.length
      ? `Записано ходов в сеансе: ${stats.movesLog.length} (${stats.movesLog.slice(-8).join(', ')}).`
      : 'В этом сеансе пока нет завершённых партий — сыграйте партию, и все ходы сохранятся здесь.';
    setPrompt(logTxt, 'normal', 'Журнал партий');
  }

  function showProgressScreen() {
    playState.chess = new Chess();
    $('play-heading').textContent = 'Мои успехи';
    $('play-subtitle').textContent = 'Значки выдаются только за дело — решённые задачи, пройденные ступени и тренажёры.';
    $('btn-hint').hidden = true;
    $('btn-undo').hidden = true;
    renderOptionsBar('');
    renderChessBoard();
    setPrompt(
      `Решено задач: ${stats.solved} · Пройдено уроков: ${stats.lessonsDone} · Упражнений «Ход за ходом»: ${stats.trainersDone}. Значки: ${stats.badges.join(' · ')}.`,
      'ok',
      'Достижения Академии'
    );
  }

  // ===== РЕАЛИЗАЦИЯ 12 ТРЕНАЖЁРОВ КУРСА «ХОД ЗА ХОДОМ» =====
  function setupZugTrainer(id) {
    const meta = ZUG_TRAINERS.find((t) => t.id === id) || ZUG_TRAINERS[0];
    $('top-subtitle').textContent = 'Курс «Ход за ходом»';
    $('play-category-badge').textContent = meta.group;
    $('play-heading').textContent = meta.title;
    $('play-subtitle').textContent = meta.desc;
    $('btn-undo').hidden = true;
    $('btn-next-item').hidden = false;
    $('btn-hint').hidden = false;
    $('btn-hint').textContent = '💡 Повторить задание';
    playState.currentPuzzle = null;

    if (id === 'z_foto') {
      // 1. «Фотограф» — запомнить 3 фигуры и вернуть их на места
      playState.chess = new Chess();
      playState.chess.clear();
      playState.memoryTargets = ['c4', 'e5', 'f3'];
      playState.memoryTargets.forEach((sq) => playState.chess.put({ type: 'n', color: 'w' }, sq));
      playState.memoryPhase = 'show';
      playState.memoryIdx = 0;
      renderOptionsBar('<button type="button" class="btn-primary" id="btn-foto-hide">Запомнил — скрыть фигуры</button>');
      $('btn-foto-hide').onclick = () => {
        playState.chess.clear();
        playState.memoryPhase = 'recall';
        renderOptionsBar('');
        renderChessBoard();
        setPrompt('Укажите по памяти 3 клетки, где стояли белые кони.', 'normal', 'Фотограф');
      };
      renderChessBoard();
      setPrompt('Запомните расположение трёх белых коней: c4, e5, f3. Когда будете готовы — нажмите «Запомнил».', 'normal', 'Фотограф');
      return;
    }

    if (id === 'z_nevidimka') {
      // 2. «Невидимка» — что изменилось
      playState.chess = new Chess('4k3/8/8/2B1N3/8/5R2/8/4K3 w - - 0 1');
      playState.trainerTarget = 'f6';
      renderOptionsBar('<button type="button" class="btn-primary" id="btn-nevid-swap">Переместить фигуру тайно</button>');
      $('btn-nevid-swap').onclick = () => {
        playState.chess.remove('f3');
        playState.chess.put({ type: 'r', color: 'w' }, 'f6');
        renderOptionsBar('');
        renderChessBoard();
        setPrompt('Одна фигура тихо сменила клетку! Нажмите на фигуру, которая переехала.', 'normal', 'Невидимка');
      };
      renderChessBoard();
      setPrompt('Внимательно посмотрите на позицию (слон c5, конь e5, ладья f3), затем нажмите «Переместить фигуру тайно».', 'normal', 'Невидимка');
      return;
    }

    if (id === 'z_mayak') {
      // 3. «Маяк» — найти всех белых коней на обоих флангах
      playState.chess = new Chess();
      playState.chess.clear();
      ['a6', 'b3', 'g7', 'h4'].forEach((sq) => playState.chess.put({ type: 'n', color: 'w' }, sq));
      ['d5', 'e4', 'c6'].forEach((sq) => playState.chess.put({ type: 'p', color: 'b' }, sq));
      playState.memoryTargets = ['a6', 'b3', 'g7', 'h4'];
      playState.memoryPhase = 'mayak';
      renderOptionsBar('');
      renderChessBoard();
      setPrompt('Внимательно осмотрите и левый, и правый край доски — отметьте всех четырёх белых коней.', 'normal', 'Маяк');
      return;
    }

    if (id === 'z_shturman') {
      // 9. «Штурман» — 3 вопроса перед ходом
      setupPuzzleItem(PUZZLES[1], meta.title, 'Перед ходом проверьте 3 вопроса: 1) Есть ли шах? 2) Есть ли взятие? 3) Что под угрозой?');
      setPrompt('Ответьте мысленно: где шах чёрному королю e8 с одновременным нападением на ладью a8? Сделайте этот ход.', 'normal', 'Штурман');
      return;
    }

    if (id === 'z_svetofor' || id === 'z_gavan') {
      // 10. «Светофор» и 12. «Тихая гавань» — спокойная игра с подсветкой легальных ходов
      selectedLevel=0;
      playState.playerColor = 'w';
      playState.chess = new Chess();
      renderOptionsBar('<button type="button" class="sec-btn" id="btn-enough-today">🌿 На сегодня хватит (завершить спокойно)</button>');
      $('btn-enough-today').onclick = () => {
        setPrompt('Спасибо за занятие! Вы отлично поработали в своём темпе.', 'ok', meta.title);
        setTimeout(() => {if(activeScreen==='play' && playState.id==='z_gavan')showScreen('menu');}, 1600);
      };
      renderChessBoard();
      setPrompt('Выберите любую белую фигуру — зелёным сразу подсветятся все безопасные поля для хода. Поднятую фигуру всегда можно отменить.', 'normal', meta.title);
      return;
    }

    if (id === 'z_knopka') {
      // 11. «Первая кнопка» — сканирующий выбор одной кнопкой
      playState.chess = new Chess('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
      const candidates = ['d1', 'g1', 'f2', 'g2', 'h2'];
      playState.scanIdx = 0;
      playState.hintSquares = [candidates[0]];
      renderOptionsBar(`
        <button type="button" class="sec-btn" id="btn-scan-step">Следующая фигура →</button>
        <button type="button" class="btn-primary" id="btn-scan-pick">🔘 Выбрать (одной кнопкой)</button>
      `);
      $('btn-scan-step').onclick = () => {
        playState.scanIdx = (playState.scanIdx + 1) % candidates.length;
        playState.hintSquares = [candidates[playState.scanIdx]];
        renderChessBoard();
        speak('Поле ' + sqSpoken(candidates[playState.scanIdx]));
      };
      $('btn-scan-pick').onclick = () => {
        const sq = candidates[playState.scanIdx];
        if (sq === 'd1') {
          tryPlayMove('d1', 'd8');
          stats.trainersDone++;
        } else {
          setPrompt(`Выбрано ${sq}. Нажмите «Следующая фигура», чтобы дойти до ладьи d1.`, 'warn', 'Первая кнопка');
        }
      };
      renderChessBoard();
      setPrompt('Управление одной кнопкой: подсвечена ладья d1. Нажмите «Выбрать», чтобы выполнить победный ход d1—d8.', 'normal', 'Первая кнопка');
      return;
    }

    // 4. «Курьер», 5. «На ощупь», 6. «Диктант», 7. «Позывной», 8. «Диспетчер» — целевые координатно-речевые упражнения
    playState.chess = new Chess();
    playState.chess.clear();
    const pool = ['b4', 'd4', 'c5', 'e3', 'f6', 'd6', 'e4', 'c3'];
    const target = pool[Math.floor(Math.random() * pool.length)];
    playState.trainerTarget = target;
    playState.hintSquares = id === 'z_kurier' ? [target] : [];
    if (id === 'z_diktant') {
      playState.chess.put({ type: 'k', color: 'w' }, 'g1');
      playState.chess.put({ type: 'r', color: 'w' }, 'd1');
      playState.chess.put({ type: 'k', color: 'b' }, 'g8');
    }
    renderOptionsBar('');
    renderChessBoard();
    setPrompt(`Укажите на доске или назовите голосом целевую клетку: ${target.toUpperCase()} (${sqSpoken(target)}).`, 'normal', meta.title);
  }

  // ===== ОТРИСОВКА ДОСКИ 8x8 И ОБРАБОТКА ХОДОВ =====
  function renderChessBoard() {
    const root = $('chess-grid');
    root.replaceChildren();
    const flip = playState.playerColor === 'b';

    for (let rr = 0; rr < 8; rr++) {
      for (let cc = 0; cc < 8; cc++) {
        const r = flip ? rr + 1 : 8 - rr;
        const c = flip ? 7 - cc : cc;
        const sq = FILES[c] + r;
        const pc = playState.chess ? playState.chess.get(sq) : null;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.sq = sq;
        const classes = ['sq-btn'];
        if ((r + c) % 2 === 0) classes.push('dark');
        if (sq === playState.selectedSq) classes.push('selected');
        if (playState.hintSquares.includes(sq)) classes.push('hint-sq');
        if (playState.lastMove && (playState.lastMove.from === sq || playState.lastMove.to === sq)) {
          classes.push('last-move');
        }
        btn.className = classes.join(' ');
        btn.setAttribute(
          'aria-label',
          sq + (pc ? `, ${pc.color === 'w' ? 'белые' : 'чёрные'}, ${PIECE_RU[pc.type]}` : ', пусто')
        );
        btn.textContent = pc ? GLYPHS[pc.color][pc.type] : '';

        if (cc === 0 || rr === 7) {
          const sm = document.createElement('small');
          sm.textContent = sq;
          btn.appendChild(sm);
        }
        btn.onclick = () => handleSquareClick(sq);
        root.appendChild(btn);
      }
    }
  }

  function handleSquareClick(sq) {
    if(activeScreen!=='play' || (camMode==='camera' && !usable) || needsBot())return;
    // Специальные упражнения курса «Ход за ходом»
    if (playState.id === 'z_foto' && playState.memoryPhase === 'recall') {
      if (playState.memoryTargets.includes(sq)) {
        playState.chess.put({ type: 'n', color: 'w' }, sq);
        playState.memoryTargets = playState.memoryTargets.filter((x) => x !== sq);
        renderChessBoard();
        if (!playState.memoryTargets.length) {
          stats.trainersDone++;
          setPrompt('Блестяще! Все три фигуры возвращены на свои места по памяти.', 'ok', 'Фотограф');
        } else {
          setPrompt(`Верно (${sq})! Осталось вспомнить клеток: ${playState.memoryTargets.length}.`, 'ok', 'Фотограф');
        }
      } else {
        setPrompt(`На клетке ${sq} фигуры не было — спокойно попробуйте соседнее поле.`, 'warn', 'Фотограф');
      }
      return;
    }

    if (playState.id === 'z_mayak' && playState.memoryPhase === 'mayak') {
      if (playState.memoryTargets.includes(sq)) {
        playState.chess.remove(sq);
        playState.memoryTargets = playState.memoryTargets.filter((x) => x !== sq);
        renderChessBoard();
        if (!playState.memoryTargets.length) {
          stats.trainersDone++;
          setPrompt('Отлично! Все цели на левом и правом флангах найдены.', 'ok', 'Маяк');
        } else {
          setPrompt(`Цель ${sq} отмечена! Осталось найти: ${playState.memoryTargets.length}.`, 'ok', 'Маяк');
        }
      } else {
        setPrompt(`Проверьте внимательнее — ищем именно белых коней по краям доски.`, 'warn', 'Маяк');
      }
      return;
    }

    if (playState.trainerTarget && ['z_nevidimka', 'z_kurier', 'z_oshchup', 'z_diktant', 'z_pozyvnoy', 'z_dispetcher'].includes(playState.id)) {
      if (sq === playState.trainerTarget) {
        stats.trainersDone++;
        playState.chess.put({ type: 'n', color: 'w' }, sq);
        playState.trainerTarget = null;
        renderChessBoard();
        setPrompt(`Верно — клетка ${sq.toUpperCase()} подтверждена! Нажмите «Следующее задание» для повтора.`, 'ok', 'Выполнено');
      } else {
        setPrompt(`Вы коснулись ${sq.toUpperCase()}. Спокойно найдите клетку ${playState.trainerTarget.toUpperCase()}.`, 'warn', 'Подсказка');
      }
      return;
    }

    if (!playState.chess || playState.chess.game_over()) return;

    const piece = playState.chess.get(sq);
    // Повторное нажатие на выбранную фигуру снимает выделение («тронул — ходи» не давит на ученика!)
    if (playState.selectedSq === sq) {
      playState.selectedSq = null;
      playState.hintSquares = [];
      renderChessBoard();
      return;
    }

    if (!playState.selectedSq || (piece && piece.color === playState.chess.turn())) {
      if (!piece || piece.color !== playState.chess.turn()) {
        setPrompt('Сначала выберите фигуру стороны, чей сейчас ход.', 'warn', 'Подсказка');
        return;
      }
      playState.selectedSq = sq;
      // В режиме «Светофор» и «Королевство» сразу подсвечиваем все доступные зелёные клетки!
      if (['z_svetofor', 'z_gavan', 'kingdom', 'kids_bot'].includes(playState.id)) {
        const legal = playState.chess.moves({ square: sq, verbose: true });
        playState.hintSquares = legal.map((m) => m.to);
      } else {
        playState.hintSquares = [];
      }
      renderChessBoard();
      speak(`${PIECE_RU[piece.type]} ${sqSpoken(sq)}`);
      return;
    }

    tryPlayMove(playState.selectedSq, sq);
  }

  function tryPlayMove(from, to) {
    if(activeScreen!=='play' || (camMode==='camera' && !usable) || needsBot())return;
    if (!playState.chess) return;

    // Если это задача / ступень / чемпион — проверяем авторское решение с жёлтой подсказкой
    if (playState.currentPuzzle) {
      const sol = playState.currentPuzzle.sol;
      const attempt = playState.chess.move({ from, to, promotion: 'q' });
      if (!attempt) {
        setPrompt(`Ход ${from}—${to} не по правилам. Возьмите подсказку, если нужна опора.`, 'warn', 'Попробуйте иначе');
        return;
      }
      if ((from === sol.from && to === sol.to) || playState.chess.in_checkmate()) {
        playState.selectedSq = null;
        playState.hintSquares = [];
        playState.lastMove = { from, to };
        stats.solved++;
        if (playState.id === 'lessons' || playState.id === 'kingdom') stats.lessonsDone++;
        if (stats.solved === 3 && !stats.badges.includes('Тактик I ступени')) {
          stats.badges.push('Тактик I ступени');
        }
        renderChessBoard();
        setPrompt(`Точно! Ход ${from} — ${to} решает задачу. Нажмите «Следующее задание», чтобы идти дальше.`, 'ok', 'Верно');
      } else {
        playState.chess.undo();
        playState.selectedSq = null;
        renderChessBoard();
        const hint = playState.currentPuzzle.hints[Math.min(playState.hintStep, 2)];
        setPrompt(`Ход ${from}—${to} возможен, но есть более сильное решение. ${hint}`, 'warn', 'Мягкая подсказка');
      }
      return;
    }

    if(['mygames','progress'].includes(playState.id))return;
    // Полноценная партия
    const mv = playState.chess.move({ from, to, promotion: 'q' });
    if (!mv) {
      setPrompt(`Фигура не может пойти с ${from} на ${to}. Проверьте открытые поля.`, 'warn', 'Невозможный ход');
      return;
    }
    playState.selectedSq = null;
    playState.hintSquares = [];
    playState.lastMove = { from, to };
    stats.movesLog.push(`${from}-${to}`);
    renderChessBoard();

    if (playState.chess.in_checkmate()) {
      stats.gamesPlayed++;
      setPrompt(`Мат! Партия завершена победой ${mv.color === 'w' ? 'белых' : 'чёрных'}.`, 'ok', 'Победа');
      return;
    }
    if (playState.chess.game_over()) {
      stats.gamesPlayed++;
      setPrompt('Партия завершилась вничью. Спасибо за игру!', 'ok', 'Ничья');
      return;
    }

    if (playState.playerColor !== 'pair' && playState.chess.turn() !== playState.playerColor) {
      queueBot();
    } else {
      const turnText = playState.chess.turn() === 'w' ? 'Ход белых' : 'Ход чёрных';
      setPrompt(`${from} — ${to}. ${turnText}${playState.chess.in_check() ? ', шах!' : '.'}`, 'normal', 'Партия');
    }
  }

  // Умный бот с 3 уровнями силы (Бот-«зевака» для 55–65% побед ребёнка, Клубный и Мастер с расчётом на 2 полухода)
  const skills=[0,0,1,3,5,7,10,14], blunders=[0.45,0.30,0.20,0.12,0.07,0.03,0,0];
  let botTask=null, botTimer=null;
  function cancelBot(){clearTimeout(botTimer);botTimer=null;botTask?.terminate();botTask=null;}
  function needsBot(){return ['game','kids_bot','z_gavan'].includes(playState.id) && playState.chess && !playState.chess.game_over() && playState.playerColor!=='pair' && playState.chess.turn()!==playState.playerColor;}
  function queueBot(){cancelBot();botTimer=setTimeout(makeBotReply,200);}
  function makeBotReply(){
    if(activeScreen!=='play'||!needsBot()||(camMode==='camera'&&!usable))return;
    const game=playState.chess, fen=game.fen(),level=Math.min(selectedLevel,7);
    const worker=new Worker('./engine/stockfish-18-lite-single.js');botTask=worker;
    const lines=[];
    function fail(){
      if(botTask!==worker)return;
      cancelBot();setPrompt('Не удалось запустить соперника. Повторите ход бота.','warn','Соперник');
      renderOptionsBar('<button class="sec-btn" id="retry-bot">Повторить ход бота</button>');$('retry-bot').onclick=queueBot;
    }
    botTimer=setTimeout(fail,18000);worker.onerror=fail;
    worker.onmessage=({data})=>{
      const line=String(data);
      if(botTask!==worker)return;
      if(line==='uciok'){
        worker.postMessage('setoption name Skill Level value '+skills[level]);worker.postMessage('setoption name MultiPV value 4');worker.postMessage('isready');
      } else if(line==='readyok'){
        worker.postMessage('position fen '+fen);worker.postMessage('go movetime 400');
      } else if(line.startsWith('info ')){
        const m=/ multipv (\d+) .* pv (\S+)/.exec(line);if(m)lines[Number(m[1])-1]=m[2];
      } else if(line.startsWith('bestmove ')){
        let uci=line.split(' ')[1];
        const alternatives=lines.slice(1).filter(Boolean);
        if(alternatives.length && Math.random()<blunders[level])uci=alternatives[Math.floor(Math.random()*alternatives.length)];
        cancelBot();
        if(activeScreen!=='play'||game!==playState.chess||fen!==game.fen()||(camMode==='camera'&&!usable))return;
        applyBotMove({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]||'q'});
      }
    };
    worker.postMessage('uci');
  }
  function applyBotMove(chosen){
    const rep = playState.chess.move(chosen);
    if(!rep)return;
    playState.lastMove = { from: rep.from, to: rep.to };
    stats.movesLog.push(`${rep.from}-${rep.to}`);
    renderChessBoard();

    if (playState.chess.in_checkmate()) {
      setPrompt(`Ответ соперника: ${rep.from} — ${rep.to}, мат.`, 'warn', 'Партия завершена');
    } else {
      setPrompt(
        `Ответ соперника: ${PIECE_RU[rep.type]} ${rep.from} — ${rep.to}${playState.chess.in_check() ? ', шах!' : '.'} Ваш ход.`,
        'normal',
        'Партия'
      );
    }
  }

  // Трёхступенчатая методическая подсказка («Подсказка в 3 шага»)
  function triggerHint() {
    if (playState.currentPuzzle) {
      const pz = playState.currentPuzzle;
      const idx = Math.min(playState.hintStep, pz.hints.length - 1);
      const txt = pz.hints[idx];
      if (idx === 1) playState.hintSquares = [pz.sol.from];
      if (idx === 2) playState.hintSquares = [pz.sol.from, pz.sol.to];
      playState.hintStep = Math.min(3, playState.hintStep + 1);
      $('btn-hint').textContent = `💡 Подсказка (шаг ${Math.min(3, playState.hintStep + 1)} из 3)`;
      renderChessBoard();
      setPrompt(txt, 'normal', 'Подсказка в 3 шага');
      return;
    }
    if (playState.trainerTarget) {
      playState.hintSquares = [playState.trainerTarget];
      renderChessBoard();
      setPrompt(`Клетка ${playState.trainerTarget.toUpperCase()} подсвечена зелёной рамкой на доске.`, 'normal', 'Подсказка');
      return;
    }
    if (playState.chess && !playState.chess.game_over()) {
      const moves = playState.chess.moves({ verbose: true });
      if (moves.length) {
        const best = moves[0];
        playState.hintSquares = [best.from, best.to];
        renderChessBoard();
        setPrompt(`Обратите внимание на ход ${PIECE_RU[best.piece]} с ${best.from} на ${best.to}.`, 'normal', 'Совет наставника');
      }
    }
  }

  function undoPlayMove() {
    if (!playState.chess) return;
    playState.chess.undo();
    if (playState.playerColor !== 'pair' && !playState.currentPuzzle) playState.chess.undo();
    playState.selectedSq = null;
    playState.hintSquares = [];
    renderChessBoard();
    setPrompt('Последний ход отменён — попробуйте другое продолжение.', 'normal', 'Отмена хода');
  }

  function nextActivityItem() {
    playState.itemIdx++;
    if (playState.id === 'puzzles' || playState.id === 'today') {
      setupPuzzleItem(PUZZLES[playState.itemIdx % PUZZLES.length]);
    } else if (playState.id === 'lessons' || playState.id === 'kingdom' || playState.id === 'kids_p2') {
      setupLessonStep(playState.itemIdx);
    } else if (playState.id === 'champion') {
      setupChampionItem(playState.itemIdx);
    } else {
      setupZugTrainer(playState.id);
    }
  }

  // ===== ПОДПИСКА НА СОБЫТИЯ ИНТЕРФЕЙСА =====
  $('btn-home').onclick = () => showScreen('home');
  $('btn-start').onclick = startEntryFlow;

  // Панель комфорта
  $('btn-comfort').onclick = () => {
    const dr = $('comfort-drawer');
    dr.hidden = !dr.hidden;
    $('btn-comfort').setAttribute('aria-expanded', String(!dr.hidden));
  };
  $('btn-comfort-close').onclick = () => {
    $('comfort-drawer').hidden = true;
    $('btn-comfort').setAttribute('aria-expanded', 'false');
  };

  function syncVoiceButtons() {
    const active = voiceOn && !muteAll;
    $('btn-voice').classList.toggle('active', active);
    $('btn-voice').setAttribute('aria-pressed', String(active));
    $('voice-ico').textContent = active ? '🔊' : '🔇';
    $('opt-voice').checked = active;
    if (!active && window.speechSynthesis) {speechGeneration++;speakingNow=false;window.speechSynthesis.cancel();}
  }

  $('btn-voice').onclick=()=>setPref('voice',!pref('voice'));
  for(const [id,key] of [['voice','voice'],['mute','text'],['contrast','contrast'],['quiet','quiet']]){
    $('opt-'+id).onchange=e=>setPref(key,e.target.checked);
  }
  $('btn-mic').onclick=()=>{
    if(!recog){showToast('Используйте голосовое управление устройства или экранные кнопки.');return;}
    if(pref('silentInput'))setPref('silentInput',false);
    try{if(listening)recog.stop();else recog.start();}catch(_){showToast('Разрешите доступ к микрофону.');}
  };
  $('profile-next').onclick=()=>{
    const audience=age===ages[0]?'kids':'school';
    document.querySelector('[data-aud="'+audience+'"]').click();
    showScreen('menu');
  };
  $('menu-profile').onclick=startEntryFlow;
  $('physical').onclick=startPhysical;$('tablet').onclick=startTablet;
  $('device-back').onclick=()=>showScreen('menu');
  $('calib-back').onclick=()=>pickActivity(selectedActivity);
  $('btn-flip-cam').onclick=()=>{facingMode=facingMode==='environment'?'user':'environment';openCameraStream();};
  $('retry-camera').onclick=openCameraStream;
  $('repeat-hint').onclick=()=>{if(lockAt){clearLock();} else speak(lastHint);};
  $('text-confirm').onclick=()=>{if(lockAt){setPref('text',true);clearLock();}};
  for(let id=0;id<4;id++){
    const figure=document.createElement('figure');const code=AR.DICTIONARIES.CHESS_CORNERS.codeList[id];
    const image=document.createElement('canvas');image.width=image.height=160;
    const draw=image.getContext('2d');draw.fillStyle='white';draw.fillRect(0,0,160,160);
    draw.fillStyle='black';draw.fillRect(20,20,120,120);
    draw.fillStyle='white';for(let b=0;b<16;b++)if(code & (1<<(15-b)))draw.fillRect(40+b%4*20,40+Math.floor(b/4)*20,20,20);
    const caption=document.createElement('figcaption');caption.textContent=id+' · '+boardMarkerNames[id];
    figure.append(image,caption);$('marker-grid').append(figure);
  }
  $('close-sheet').onclick=()=>$('marker-sheet').close();$('print-sheet').onclick=()=>window.print();
  $('print-markers').onclick=()=>{const dlg=$('marker-sheet');dlg.showModal();};
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return;
    if(camMode==='camera' && ['play','calib'].includes(activeScreen)){
      if(activeScreen==='play')resumeGame=true;
      clearLock();tracker.reset();showScreen('calib');
    }
  });
  window.addEventListener('pagehide',stopCamera);
  document.querySelectorAll('.aud-tab').forEach((tab) => {
    tab.onclick = () => {
      trackTab = tab.dataset.aud;
      document.querySelectorAll('.aud-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      renderCatalog();
    };
  });

  document.querySelectorAll('#zug-filter-bar .mode-pill').forEach((pill) => {
    pill.onclick = () => {
      zugFilter = pill.dataset.zf;
      document.querySelectorAll('#zug-filter-bar .mode-pill').forEach((p) => {
        p.classList.toggle('active', p === pill);
      });
      renderCatalog();
    };
  });

  // Экран игры / занятия
  $('btn-back-menu').onclick = () => showScreen('menu');
  $('btn-hint').onclick = triggerHint;
  $('btn-read-pos').onclick = () => readPositionAloud(playState.chess);
  $('btn-undo').onclick = undoPlayMove;
  $('btn-next-item').onclick = nextActivityItem;

  $('coord-form').onsubmit = (e) => {
    e.preventDefault();
    const val = $('coord-input').value.trim().toLowerCase();
    const sqs = val.match(/[a-h][1-8]/g) || parseSpokenSquares(val);
    if (sqs.length >= 2) {
      tryPlayMove(sqs[0], sqs[1]);
      $('coord-input').value = '';
    } else if (sqs.length === 1) {
      handleSquareClick(sqs[0]);
      $('coord-input').value = '';
    } else {
      setPrompt('Введите две клетки для хода (например, e2 e4) или одну целевую клетку.', 'warn', 'Ввод координат');
    }
  };

  // Поддержка клавиши Пробел для тренажёра «Первая кнопка»
  document.addEventListener('keydown', (e) => {
    if (activeScreen === 'play' && playState.id === 'z_knopka' && e.code === 'Space' && e.target.tagName !== 'INPUT') {
      e.preventDefault();
      $('btn-scan-pick')?.click();
    }
  });

  // Старт!
  applyPrefs();
  initSpeechRecognition();
  requestAnimationFrame(tickVisionLoop);
})();
