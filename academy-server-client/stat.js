// Статистика в кабинете родителя и игрока — по STATISTIKA.md (решение агентов 08.11.2026).
// Данные «А» (админ: ступень, посещения, пакеты, оплата, задания) — настоящие.
// Данные «Д» (доска: задачи, эндшпиль, партии, темы, ритм, значки) — настоящие, из p.res (сервер, события доски). Нет данных — пустое состояние, без выдуманных чисел.
// Тексты: ru|uk|en|de|he.
// Паутина навыков: оси по группам тем программы (теги Lichess, content/themes.json); значение — % задач с первой попытки. Ось без задач — пустая, а не ноль.
var WEBX=[['web_m',['m1','m2','m3','mpat','back']],['web_f',['dbl','nfork','pin0','pinG','skew','discD']],['web_c',['defl','attr','remdef','psac','inter']],['web_d',['hang','quiet','defc','zug']],['web_e',['rvp','minor','passed','qvp','qend','rminor']],['web_k',['katt']]];
function webSVG(T){var V=WEBX.map(function(a){var ok=0,n=0;a[1].forEach(function(id){var x=T[id];if(x){ok+=x.ok||0;n+=(x.ok||0)+(x.bad||0)}});return {k:a[0],v:n?ok/n:null,n:n}});if(!V.some(function(x){return x.n}))return null;
  var C=120,R=90,pt=function(i,r){var a=-Math.PI/2+i*2*Math.PI/6;return [C+r*Math.cos(a),C+r*Math.sin(a)]},g='';
  [0.25,0.5,0.75,1].forEach(function(f){g+='<polygon points="'+V.map(function(x,i){return pt(i,R*f).join(',')}).join(' ')+'" fill="none" stroke="#DDD5C7"/>'});
  V.forEach(function(x,i){var e=pt(i,R),l=pt(i,R+18);g+='<line x1="'+C+'" y1="'+C+'" x2="'+e[0]+'" y2="'+e[1]+'" stroke="#DDD5C7"/><text x="'+l[0]+'" y="'+l[1]+'" font-size="11" text-anchor="middle" dominant-baseline="middle" fill="#5E6661">'+stEsc(tx(x.k))+(x.n?' '+Math.round(100*x.v)+'%':' —')+'</text>'});
  g+='<polygon points="'+V.map(function(x,i){return pt(i,R*(x.v||0)).join(',')}).join(' ')+'" fill="rgba(168,130,63,.28)" stroke="#A8823F" stroke-width="2"/>';
  var best=V.filter(function(x){return x.n}).sort(function(a,b){return b.v-a.v})[0];
  return {svg:'<svg viewBox="-40 -10 320 260" style="max-width:360px;width:100%">'+g+'</svg><p class="nd">'+tx('web_b')+'</p>',sum:tx('web_s',{t:tx(best.k)})}}
var STL=['ru','uk','en','de','he'];
function stPick(s){var a=s.split('|'),i=STL.indexOf(LANG);return a[i>=0?i:0]||a[0]}
var TH={
 field:'Поле и клетки|Поле і клітинки|Board and squares|Brett und Felder|הלוח והמשבצות',rook:'Ладья|Тура|Rook|Turm|צריח',bishop:'Слон|Слон|Bishop|Läufer|רץ',queen:'Ферзь|Ферзь|Queen|Dame|מלכה',king:'Король|Король|King|König|מלך',knight:'Конь|Кінь|Knight|Springer|פרש',
 pawn:'Пешка и превращение|Пішак і перетворення|Pawn and promotion|Bauer und Umwandlung|רגלי והכתרה',capture:'Взятие|Взяття|Capturing|Schlagen|הכאה',check:'Шах|Шах|Check|Schach|שח',m1:'Мат в 1|Мат в 1|Mate in 1|Matt in 1|מט במסע אחד',
 value:'Ценность фигур|Цінність фігур|Piece value|Figurenwert|ערך הכלים',hang:'Висящая фигура|Незахищена фігура|Hanging piece|Hängende Figur|כלי לא מוגן',fork:'Вилка|Вилка|Fork|Gabel|מזלג',lin:'Линейный мат|Лінійний мат|Ladder mate|Treppenmatt|מט קווי',sq:'Квадрат|Квадрат|Rule of the square|Quadratregel|כלל הריבוע',
 m2:'Мат в 2|Мат у 2|Mate in 2|Matt in 2|מט בשני מסעים',pin:'Связка|Зв’язка|Pin|Fesselung|ריתוק',nfork:'Вилка конём|Вилка конем|Knight fork|Springergabel|מזלג פרש',back:'Мат по последней горизонтали|Мат на останній горизонталі|Back-rank mate|Grundreihenmatt|מט בשורה האחרונה',opp:'Оппозиция|Опозиція|Opposition|Opposition|אופוזיציה',
 skew:'Сквозной удар|Наскрізний удар|Skewer|Spieß|שיפוד',disc:'Вскрытое нападение|Відкритий напад|Discovered attack|Abzugsangriff|התקפה נחשפת',defl:'Отвлечение|Відволікання|Deflection|Ablenkung|הסטה',attr:'Завлечение|Заманювання|Attraction|Hinlenkung|משיכה',luc:'Лусена|Лусена|Lucena|Lucena|לוסנה',phil:'Филидор|Філідор|Philidor|Philidor|פילידור',
 cand:'Кандидаты|Кандидати|Candidate moves|Kandidatenzüge|מסעים מועמדים',forc:'Форсирующие ходы|Форсовані ходи|Forcing moves|Forcierende Züge|מסעים כופים',quiet:'Тихий ход|Тихий хід|Quiet move|Stiller Zug|מסע שקט',def:'Защита|Захист|Defence|Verteidigung|הגנה',inter:'Промежуточный ход|Проміжний хід|Intermezzo|Zwischenzug|מסע ביניים',m3:'Мат в 3|Мат у 3|Mate in 3|Matt in 3|מט בשלושה מסעים',struct:'Пешечные структуры|Пішакові структури|Pawn structures|Bauernstrukturen|מבני רגלים',bn:'Мат слоном и конём|Мат слоном і конем|Bishop and knight mate|Läufer-Springer-Matt|מט ברץ ופרש',
 weak:'Слабые поля|Слабкі поля|Weak squares|Schwache Felder|משבצות חלשות',gbb:'Хороший и плохой слон|Добрий і поганий слон|Good and bad bishop|Guter und schlechter Läufer|רץ טוב ורץ רע',flank:'Игра на двух флангах|Гра на двох флангах|Play on two wings|Spiel auf zwei Flügeln|משחק בשני האגפים',qend:'Ферзевые эндшпили|Ферзеві ендшпілі|Queen endings|Damenendspiele|סיומי מלכה',rminor:'Ладья против лёгкой фигуры|Тура проти легкої фігури|Rook vs minor piece|Turm gegen Leichtfigur|צריח נגד כלי קל',
 proph:'Профилактика|Профілактика|Prophylaxis|Prophylaxe|מניעה',trans:'Размен и переход в эндшпиль|Розмін і перехід в ендшпіль|Exchanges and transition to endgame|Abtausch und Übergang ins Endspiel|חילופים ומעבר לסיום',hard:'Сложные эндшпили|Складні ендшпілі|Complex endgames|Schwierige Endspiele|סיומים מורכבים',prep:'Подготовка к сопернику|Підготовка до суперника|Opponent preparation|Gegnervorbereitung|הכנה ליריב',time:'Цейтнот|Цейтнот|Time trouble|Zeitnot|לחץ זמן',plan:'План в «Мастерскую»|План у «Майстерню»|Plan for the Workshop|Plan für die Werkstatt|תוכנית ל„סדנה”'};
// Темы ступеней — точно по PROGRAMMA §3 (порядок тем)
TH.check='Шах и защита от шаха|Шах і захист від шаху|Check and escaping check|Schach und Schachabwehr|שח והגנה משח';
TH.m1='Мат в 1|Мат в 1|Mate in 1|Matt in 1|מט במסע אחד';
Object.assign(TH,{castle:'Рокировка, взятие на проходе|Рокіровка, взяття на проході|Castling, en passant|Rochade, en passant|הצרחה, הכאה דרך הילוכו',attdef:'Нападение и защита|Напад і захист|Attack and defence|Angriff und Verteidigung|התקפה והגנה',
 mq:'Мат ферзём|Мат ферзем|Mate with the queen|Matt mit der Dame|מט במלכה',mr:'Мат ладьёй|Мат турою|Mate with the rook|Matt mit dem Turm|מט בצריח',stale:'Пат|Пат|Stalemate|Patt|פט',
 dbl:'Двойной удар|Подвійний удар|Double attack|Doppelangriff|התקפה כפולה',pin0:'Связка (начало)|Зв’язка (початок)|Pin (basics)|Fesselung (Grundlagen)|ריתוק (בסיס)',mpat:'Простые матовые картины|Прості матові картини|Simple mating patterns|Einfache Mattbilder|תבניות מט פשוטות',
 oprin:'Принципы дебюта: центр, развитие, рокировка|Принципи дебюту: центр, розвиток, рокіровка|Opening principles: centre, development, castling|Eröffnungsprinzipien: Zentrum, Entwicklung, Rochade|עקרונות הפתיחה: מרכז, פיתוח, הצרחה',score:'Запись на бланке|Запис на бланку|Writing the scoresheet|Partieformular führen|רישום בטופס',
 pinG:'Связка в игре|Зв’язка в грі|Pins in play|Fesselung im Spiel|ריתוק במשחק',discD:'Вскрытое нападение и двойной шах|Відкритий напад і подвійний шах|Discovered attack and double check|Abzug und Doppelschach|התקפה נחשפת ושח כפול',remdef:'Уничтожение защиты|Знищення захисту|Removing the defender|Beseitigung des Verteidigers|הסרת המגן',
 rvp:'Ладья против пешки|Тура проти пішака|Rook vs pawn|Turm gegen Bauer|צריח נגד רגלי',open:'Открытые игры по принципам|Відкриті ігри за принципами|Open games by principles|Offene Spiele nach Prinzipien|פתיחות פתוחות לפי עקרונות',
 defc:'Защита и контрудар|Захист і контрудар|Defence and counterattack|Verteidigung und Gegenangriff|הגנה והתקפת נגד',ract:'Активность ладьи в эндшпиле|Активність тури в ендшпілі|Rook activity in the endgame|Turmaktivität im Endspiel|פעילות הצריח בסיום',minor:'Лёгкофигурные эндшпили|Легкофігурні ендшпілі|Minor-piece endgames|Leichtfigurenendspiele|סיומי כלים קלים',
 iso:'Изолятор и висячие пешки|Ізолятор і висячі пішаки|Isolated and hanging pawns|Isolani und hängende Bauern|רגלי מבודד ורגלים תלויים',passed:'Проходная пешка|Прохідний пішак|Passed pawn|Freibauer|רגלי חופשי',
 ofile:'Открытые линии|Відкриті лінії|Open files|Offene Linien|טורים פתוחים',psac:'Жертва на позиционной основе|Позиційна жертва|Positional sacrifice|Positionelles Opfer|הקרבה פוזיציונית',qvp:'Ферзь против пешки|Ферзь проти пішака|Queen vs pawn|Dame gegen Bauer|מלכה נגד רגלי',zug:'Цугцванг|Цугцванг|Zugzwang|Zugzwang|צוגצוואנג',
 exch:'Размен|Розмін|Exchanges|Abtausch|חילופים',hardr:'Сложные ладейные эндшпили|Складні турові ендшпілі|Complex rook endgames|Schwierige Turmendspiele|סיומי צריח מורכבים',katt:'Атака на короля|Атака на короля|Attack on the king|Königsangriff|התקפה על המלך',
 botk:'Партии Ботвинника и Карпова|Партії Ботвинника і Карпова|Games of Botvinnik and Karpov|Partien von Botwinnik und Karpow|משחקי בוטביניק וקרפוב',rep:'Репертуар с идеями миттельшпиля|Репертуар з ідеями мітельшпілю|Repertoire with middlegame ideas|Repertoire mit Mittelspielideen|רפרטואר עם רעיונות אמצע משחק',
 mixed:'Смешанные задачи без названия темы|Змішані задачі без назви теми|Mixed puzzles without the theme named|Gemischte Aufgaben ohne Themenangabe|חידות מעורבות בלי שם הנושא',rep2:'Второй ответ на 1.e4 и 1.d4|Друга відповідь на 1.e4 і 1.d4|A second reply to 1.e4 and 1.d4|Zweite Antwort auf 1.e4 und 1.d4|תשובה שנייה ל-1.e4 ו-1.d4',psy:'Турнирная психология|Турнірна психологія|Tournament psychology|Turnierpsychologie|פסיכולוגיה של טורניר'});
var ST_THEMES={p1:['field','rook','bishop','queen','king','knight','pawn','capture','check','m1'],
 '1':['castle','value','attdef','hang','m1','mq','mr','stale'],
 '2':['dbl','nfork','pin0','m2','mpat','sq','opp','oprin','score'],
 '3':['pinG','skew','discD','defl','attr','remdef','back','rvp','luc','phil','open'],
 '4':['cand','quiet','inter','defc','m3','ract','minor','bn','iso','passed'],
 '5':['weak','gbb','ofile','flank','psac','qvp','qend','rminor','zug'],
 '6':['proph','exch','trans','hardr','katt','botk','rep'],
 '7':['mixed','prep','rep2','time','psy']};
ST_THEMES.p2=ST_THEMES.p1;
// Нормы партий с людьми — только из PROGRAMMA §2
var ST_GAMES={'1':[10,'10 партий в зале|10 партій у залі|10 games in the club|10 Partien im Club|10 משחקים במועדון'],'2':[20,'10–20 партий|10–20 партій|10–20 games|10–20 Partien|10–20 משחקים'],
 '3':[20,'20+ партий, бланк и часы|20+ партій, бланк і годинник|20+ games, scoresheet and clock|20+ Partien, Partieformular und Uhr|20+ משחקים, טופס ושעון'],
 '4':[20,'20+ партий, на спорт-треке ≥50% классики|20+ партій, на спорт-треку ≥50% класики|20+ games, sport track ≥50% classical|20+ Partien, Sport-Track ≥50% klassisch|20+ משחקים, במסלול הספורטיבי ≥50% קלאסי'],
 '5':[25,'25 партий, ≥50% классики|25 партій, ≥50% класики|25 games, ≥50% classical|25 Partien, ≥50% klassisch|25 משחקים, ≥50% קלאסי'],
 '6':[0,'норма разряда|норма розряду|rating-class norm|Leistungsnorm|נורמת דרגה'],'7':[0,'подготовка к сопернику|підготовка до суперника|opponent preparation|Gegnervorbereitung|הכנה ליריב']};
var STX={min_w:'На доске за неделю: {n} мин|На дошці за тиждень: {n} хв|On the board this week: {n} min|Am Brett diese Woche: {n} Min.|על הלוח השבוע: {n} דק׳',
 gl_w:'победа|перемога|win|Sieg|ניצחון',gl_l:'поражение|поразка|loss|Niederlage|הפסד',gl_d:'ничья|нічия|draw|Remis|תיקו',gl_open:'открыть|відкрити|open|öffnen|לפתוח',gl_hum:'как человек, {n}|як людина, {n}|human-like, {n}|wie ein Mensch, {n}|כמו בן אדם, {n}',gl_bot:'робот, уровень {n}|робот, рівень {n}|robot, level {n}|Roboter, Stufe {n}|רובוט, רמה {n}',gl_h:'с человеком|з людиною|with a person|gegen einen Menschen|מול אדם',
 h_sum:'Темы ступени: {a} из {b} · сейчас: {c}|Теми ступеня: {a} з {b} · зараз: {c}|Stage topics: {a} of {b} · now: {c}|Themen der Stufe: {a} von {b} · jetzt: {c}|נושאי השלב: {a} מתוך {b} · עכשיו: {c}',
 h_new:'Данные появятся после первого занятия на доске|Дані з’являться після першого заняття на дошці|Data will appear after the first session on the board|Daten erscheinen nach der ersten Übung am Brett|הנתונים יופיעו אחרי האימון הראשון על הלוח',
 h_home2:'Дома на этой неделе: {n} из 3|Вдома цього тижня: {n} з 3|At home this week: {n} of 3|Zu Hause diese Woche: {n} von 3|בבית השבוע: {n} מתוך 3',
 h_days:'на доске {n} дн. за неделю|на дошці {n} дн. за тиждень|{n} days on the board this week|{n} Tage am Brett diese Woche|{n} ימים על הלוח השבוע',
 empty:'Пока пусто — всё появится само после первого занятия на доске.|Поки порожньо — усе з’явиться саме після першого заняття на дошці.|Nothing yet — it fills in by itself after the first session on the board.|Noch leer — alles erscheint nach der ersten Übung am Brett.|עדיין ריק — הכול יופיע לבד אחרי האימון הראשון על הלוח.',
 bd_t:'Значки|Значки|Badges|Abzeichen|תגים',bd_s:'собрано: {n}|зібрано: {n}|collected: {n}|gesammelt: {n}|נאספו: {n}',
 bd_none:'первый значок — после первого занятия|перший значок — після першого заняття|first badge after the first session|erstes Abzeichen nach der ersten Übung|התג הראשון — אחרי האימון הראשון',
 bd_streak:'{n} дней подряд|{n} днів поспіль|{n} days in a row|{n} Tage am Stück|{n} ימים ברצף',bd_eg:'ворот пройдено: {n}|воріт пройдено: {n}|gates passed: {n}|Tore bestanden: {n}|שערים שעברו: {n}',
 bd_bot:'победа над роботом уровня {n}|перемога над роботом рівня {n}|beat the level {n} robot|Sieg über Roboter Stufe {n}|ניצחון על רובוט רמה {n}',bd_pz:'{n} задач решено|{n} задач розв’язано|{n} puzzles solved|{n} Aufgaben gelöst|{n} חידות נפתרו',
 road_s2:'ключей {k} из 3|ключів {k} з 3|keys {k} of 3|Schlüssel {k} von 3|מפתחות {k} מתוך 3',
 k_pct0:'Задачи: появится после первых задач на доске|Задачі: з’явиться після перших задач на дошці|Puzzles: appears after the first puzzles on the board|Aufgaben: erscheint nach den ersten Aufgaben am Brett|חידות: יופיע אחרי החידות הראשונות על הלוח',
 g_eg2:'пройдено {n}|пройдено {n}|{n} passed|{n} bestanden|{n} עברו',
 closed0:'Ворота откроются, когда соберутся все 3 ключа. Дату проверки назначит тренер.|Ворота відкриються, коли зберуться всі 3 ключі. Дату перевірки призначить тренер.|The gate opens once all 3 keys are collected. The coach sets the check date.|Das Tor öffnet sich, wenn alle 3 Schlüssel da sind. Den Termin legt der Trainer fest.|השער ייפתח כשכל 3 המפתחות ייאספו. את מועד הבדיקה יקבע המאמן.',
 streak_now:'Серия: {n} дня подряд — так держать!|Серія: {n} дні поспіль — так тримати!|Streak: {n} days in a row — keep it up!|Serie: {n} Tage am Stück — weiter so!|רצף: {n} ימים — כל הכבוד!',
 last_t:'Последнее занятие|Останнє заняття|Last session|Letzte Übung|האימון האחרון',last_s:'{d} · задач: {n}|{d} · задач: {n}|{d} · puzzles: {n}|{d} · Aufgaben: {n}|{d} · חידות: {n}',
 last_b:'{d}: задач {n}, с первой попытки {k}, партий {g}.|{d}: задач {n}, з першої спроби {k}, партій {g}.|{d}: {n} puzzles, {k} first try, {g} games.|{d}: {n} Aufgaben, {k} im ersten Versuch, {g} Partien.|{d}: {n} חידות, {k} בניסיון ראשון, {g} משחקים.',
 pk_soon:'Пакет скоро закончится ({d}) — продлите, чтобы не было перерыва.|Пакет скоро закінчиться ({d}) — продовжте, щоб не було перерви.|The package ends soon ({d}) — renew to avoid a break.|Das Paket endet bald ({d}) — bitte verlängern, damit keine Pause entsteht.|החבילה מסתיימת בקרוב ({d}) — חדשו כדי שלא תהיה הפסקה.',
 renew:'Продлить — написать клубу|Продовжити — написати клубу|Renew — message the club|Verlängern — dem Club schreiben|לחדש — לכתוב למועדון',
 wk_t:'Неделя на доске|Тиждень на дошці|The week on the board|Die Woche am Brett|השבוע על הלוח',
 wk_s:'{n} задач · {p}% с первой попытки · {g} партий|{n} задач · {p}% з першої спроби · {g} партій|{n} puzzles · {p}% first try · {g} games|{n} Aufgaben · {p}% im ersten Versuch · {g} Partien|{n} חידות · {p}% בניסיון ראשון · {g} משחקים',
 wk_none:'На этой неделе занятий на доске не было.|Цього тижня занять на дошці не було.|No sessions on the board this week.|Diese Woche gab es keine Übungen am Brett.|השבוע לא היו אימונים על הלוח.',
 wk_days:'Занимался {n} дн. из 7.|Займався {n} дн. із 7.|Practised {n} of 7 days.|An {n} von 7 Tagen geübt.|התאמן {n} מתוך 7 ימים.',
 wk_best:'Лучше всего получается: {t}.|Найкраще виходить: {t}.|Doing best at: {t}.|Am besten klappt: {t}.|הכי טוב הולך: {t}.',
 wk_rep:'Стоит повторить: {t} — доска сама вернёт эту тему в нужный день.|Варто повторити: {t} — дошка сама поверне цю тему в потрібний день.|Worth repeating: {t} — the board will bring this topic back on the right day.|Lohnt sich zu wiederholen: {t} — das Brett holt das Thema am richtigen Tag zurück.|כדאי לחזור על: {t} — הלוח יחזיר את הנושא ביום הנכון.',
 wk_eg:'Ворот-эндшпилей пройдено: {n}.|Воріт-ендшпілів пройдено: {n}.|Endgame gates passed: {n}.|Endspiel-Tore bestanden: {n}.|שערי סיום שעברו: {n}.',
 wk_due:'Сегодня к повтору: {t}.|Сьогодні до повторення: {t}.|Due for review today: {t}.|Heute zur Wiederholung: {t}.|לחזרה היום: {t}.',
 
 demo:'пример|приклад|example|Beispiel|דוגמה',club_tr:'клуб-трек|клуб-трек|club track|Club-Track|מסלול מועדון',
 h_p:'Ключей {k} из 3 · дверь ещё закрыта|Ключів {k} з 3 · двері ще зачинені|Keys {k} of 3 · the door is still closed|Schlüssel {k} von 3 · die Tür ist noch zu|מפתחות {k} מתוך 3 · הדלת עדיין סגורה',
 h_p2:'Сыграйте вместе: «пешечная война» 10 минут|Зіграйте разом: «пішакова війна» 10 хвилин|Play together: “pawn war”, 10 minutes|Spielt zusammen: „Bauernkrieg“, 10 Minuten|שחקו יחד: „מלחמת רגלים” 10 דקות',
 h_m:'Ворот нет — цели сезона с онлайн-тренером|Воріт немає — цілі сезону з онлайн-тренером|No gates — season goals with an online coach|Keine Tore — Saisonziele mit Online-Trainer|אין שערים — יעדי עונה עם מאמן מקוון',
 h_m2:'Картотека слабостей: открыто 3, закрыто 2|Картотека слабкостей: відкрито 3, закрито 2|Weakness file: 3 open, 2 closed|Schwächenkartei: 3 offen, 2 erledigt|כרטסת חולשות: 3 פתוחות, 2 סגורות',
 h_a:'Допуск: {k} из 3 ключей · ворота закрыты, следующая попытка с {d} без штрафа|Допуск: {k} з 3 ключів · ворота зачинені, наступна спроба з {d} без штрафу|Admission: {k} of 3 keys · gate closed, next try from {d}, no penalty|Zulassung: {k} von 3 Schlüsseln · Tor zu, nächster Versuch ab {d} ohne Strafe|כניסה: {k} מתוך 3 מפתחות · השער סגור, ניסיון הבא מ-{d} ללא קנס',
 h_wk:'На этой неделе: |Цього тижня: |This week: |Diese Woche: |השבוע: ',
 h_was:'был {n} из 2 · |був {n} з 2 · |came {n} of 2 · |da {n} von 2 · |הגיע {n} מתוך 2 · ',
 h_home:'дома {n} из 3 · новое: {a} · повторить: {b}|вдома {n} з 3 · нове: {a} · повторити: {b}|at home {n} of 3 · new: {a} · review: {b}|zu Hause {n} von 3 · neu: {a} · wiederholen: {b}|בבית {n} מתוך 3 · חדש: {a} · לחזור: {b}',
 keys_t:'Ключи королевства|Ключі королівства|Keys of the kingdom|Schlüssel des Königreichs|מפתחות הממלכה',
 keys_s:'Освоено {a} из {b} · ключей {k} из 3|Освоєно {a} з {b} · ключів {k} з 3|Mastered {a} of {b} · keys {k} of 3|Gelernt {a} von {b} · Schlüssel {k} von 3|נלמדו {a} מתוך {b} · מפתחות {k} מתוך 3',
 learning:' — учим| — вчимо| — learning| — lernen wir| — לומדים',
 rules:'Правила и шах: {a} из 10 заданий, нужно 8|Правила й шах: {a} з 10 завдань, потрібно 8|Rules and check: {a} of 10 tasks, need 8|Regeln und Schach: {a} von 10 Aufgaben, nötig 8|חוקים ושח: {a} מתוך 10 משימות, צריך 8',
 fullg:'Полных партий без нарушений: {a} из 5|Повних партій без порушень: {a} з 5|Full games without rule breaks: {a} of 5|Ganze Partien ohne Regelfehler: {a} von 5|משחקים מלאים בלי הפרות: {a} מתוך 5',
 tog_t:'Сыграйте вместе|Зіграйте разом|Play together|Spielt zusammen|שחקו יחד',
 tog_s:'Пешечная война · сыграли {n} раза|Пішакова війна · зіграли {n} рази|Pawn war · played {n} times|Bauernkrieg · {n}-mal gespielt|מלחמת רגלים · שיחקתם {n} פעמים',
 tog_b:'Одна игра на неделю, 10 минут вместе с ребёнком. Отметка ставится сама, когда игру запускают на доске.|Одна гра на тиждень, 10 хвилин разом із дитиною. Позначка ставиться сама, коли гру запускають на дошці.|One game a week, 10 minutes together with your child. It is ticked automatically when the game is started on the board.|Ein Spiel pro Woche, 10 Minuten zusammen mit dem Kind. Es wird automatisch abgehakt, wenn das Spiel am Brett startet.|משחק אחד בשבוע, 10 דקות יחד עם הילד. הסימון נעשה אוטומטית כשהמשחק מופעל על הלוח.',
 k_pct:'Задачи: решено {a}% в коридоре {r}, нужно {b}%|Задачі: розв’язано {a}% у коридорі {r}, потрібно {b}%|Puzzles: {a}% solved in the {r} range, need {b}%|Aufgaben: {a}% gelöst im Bereich {r}, nötig {b}%|חידות: נפתרו {a}% בטווח {r}, צריך {b}%',
 k_ok:'Задачи: готово ✓|Задачі: готово ✓|Puzzles: done ✓|Aufgaben: geschafft ✓|חידות: מוכן ✓',k_no:'Задачи: ещё копим|Задачі: ще накопичуємо|Puzzles: still building up|Aufgaben: wir sammeln noch|חידות: עוד צוברים',
 k_th:'Темы ступени: освоено {a} из {b}|Теми ступеня: освоєно {a} з {b}|Stage themes: {a} of {b} mastered|Themen der Stufe: {a} von {b} gelernt|נושאי השלב: נלמדו {a} מתוך {b}',
 k_bot:'Игра с ботом: |Гра з ботом: |Game vs bot: |Spiel gegen Bot: |משחק נגד בוט: ',ok_c:'засчитано ✓|зараховано ✓|counted ✓|angerechnet ✓|נספר ✓',not_yet:'ещё нет|ще ні|not yet|noch nicht|עוד לא',passed:'сдано ✓|складено ✓|passed ✓|bestanden ✓|עבר ✓',
 g_mix:'Смешанный лист задач: |Змішаний лист задач: |Mixed puzzle sheet: |Gemischtes Aufgabenblatt: |דף חידות מעורב: ',g_eg:'Эндшпиль: |Ендшпіль: |Endgame: |Endspiel: |סיום: ',g_ppl:'Партии с людьми: |Партії з людьми: |Games with people: |Partien gegen Menschen: |משחקים עם אנשים: ',
 of:'{a} из {b}|{a} з {b}|{a} of {b}|{a} von {b}|{a} מתוך {b}',
 home_n:'Партии в зале засчитываются в норму. Путь для домашних учеников пока не утверждён — решает школа. Домашние партии на своей доске в норму не идут.|Партії в залі зараховуються в норму. Шлях для домашніх учнів поки не затверджено — вирішує школа. Домашні партії на своїй дошці в норму не йдуть.|Games in the club count towards the norm. A path for home students is not approved yet — the school decides. Home games on your own board do not count.|Partien im Club zählen zur Norm. Ein Weg für Heimschüler ist noch nicht festgelegt — die Schule entscheidet. Partien am eigenen Brett zählen nicht.|משחקים במועדון נספרים בנורמה. מסלול לתלמידי בית עוד לא אושר — בית הספר מחליט. משחקים ביתיים על הלוח שלך לא נספרים.',
 road_t:'Дорога к воротам|Дорога до воріт|Road to the gate|Weg zum Tor|הדרך לשער',
 road_s:'Допуск: {k} из 3 ключей · эндшпиль {e}|Допуск: {k} з 3 ключів · ендшпіль {e}|Admission: {k} of 3 keys · endgame {e}|Zulassung: {k} von 3 Schlüsseln · Endspiel {e}|כניסה: {k} מתוך 3 מפתחות · סיום {e}',
 road_g:' · партии с людьми {a} из {b}| · партії з людьми {a} з {b}| · games with people {a} of {b}| · Partien gegen Menschen {a} von {b}| · משחקים עם אנשים {a} מתוך {b}',
 eg_ok:'сдан|складено|passed|bestanden|עבר',
 h5_keys:'Внутренний допуск (ключи)|Внутрішній допуск (ключі)|Internal admission (keys)|Interne Zulassung (Schlüssel)|כניסה פנימית (מפתחות)',h5_gate:'Ворота|Ворота|Gate|Tor|שער',
 closed:'Дверь ещё закрыта · следующая попытка с {d}, без штрафа.|Двері ще зачинені · наступна спроба з {d}, без штрафу.|The door is still closed · next try from {d}, no penalty.|Die Tür ist noch zu · nächster Versuch ab {d}, ohne Strafe.|הדלת עדיין סגורה · ניסיון הבא מ-{d}, ללא קנס.',
 web_t:'Паутина навыков|Павутина навичок|Skill web|Fähigkeitsnetz|רשת מיומנויות',web_s:'сильнее всего: {t}|найсильніше: {t}|strongest: {t}|am stärksten: {t}|הכי חזק: {t}',web_b:'Доля задач, решённых с первой попытки, по группам тем. Пустая ось — задач этой группы ещё не было.|Частка задач, розв’язаних з першої спроби, за групами тем. Порожня вісь — задач цієї групи ще не було.|Share of puzzles solved on the first try, by theme group. An empty axis means no puzzles of that group yet.|Anteil der Aufgaben, die im ersten Versuch gelöst wurden, nach Themengruppen. Leere Achse — noch keine Aufgaben dieser Gruppe.|שיעור החידות שנפתרו בניסיון ראשון לפי קבוצות נושאים. ציר ריק — עוד לא היו חידות בקבוצה.',web_m:'маты|мати|mates|Matt|מטים',web_f:'вилки, связки|вилки, зв’язки|forks, pins|Gabeln, Fesseln|מזלגות, ריתוקים',web_c:'комбинации|комбінації|combinations|Kombinationen|קומבינציות',web_d:'защита, расчёт|захист, розрахунок|defence, calculation|Verteidigung, Rechnen|הגנה, חישוב',web_e:'эндшпиль|ендшпіль|endgame|Endspiel|סיום',web_k:'атака на короля|атака на короля|king attack|Königsangriff|התקפה על המלך',holes_y:'3 темы-тренировки|3 теми-тренування|3 practice themes|3 Übungsthemen|3 נושאי אימון',holes_t:'Над чем работаем|Над чим працюємо|What we are working on|Woran wir arbeiten|על מה אנחנו עובדים',
 from_g:'из своей партии|зі своєї партії|from own game|aus eigener Partie|ממשחק שלו',from_p:'из задач|із задач|from puzzles|aus Aufgaben|מחידות',
 holes_b:'Дома задачи подберутся сами, повтор через 1-3-7-14-30 дней. Следующая проверка {d}.|Удома задачі підберуться самі, повтор через 1-3-7-14-30 днів. Наступна перевірка {d}.|At home puzzles are picked automatically, review after 1-3-7-14-30 days. Next check {d}.|Zu Hause werden Aufgaben automatisch gewählt, Wiederholung nach 1-3-7-14-30 Tagen. Nächste Prüfung {d}.|בבית החידות נבחרות לבד, חזרה אחרי 1-3-7-14-30 ימים. בדיקה הבאה {d}.',
 errlog:'Журнал ошибок своих партий — у игрока, родителю не виден.|Журнал помилок своїх партій — у гравця, батькам не видно.|The error log of own games is for the player only, parents do not see it.|Das Fehlerprotokoll eigener Partien sieht nur der Spieler, nicht die Eltern.|יומן הטעויות במשחקים שלו — אצל השחקן בלבד, ההורה לא רואה.',
 best:'Лучший ход недели|Найкращий хід тижня|Best move of the week|Bester Zug der Woche|המסע הטוב של השבוע',idea:'Найденная идея|Знайдена ідея|Idea found|Gefundene Idee|רעיון שנמצא',
 idea_p:'Наклейка «Охотник»|Наліпка «Мисливець»|“Hunter” sticker|Sticker „Jäger“|מדבקת „צייד”',idea_s:'Нашёл вилку конём|Знайшов вилку конем|Found a knight fork|Springergabel gefunden|מצא מזלג פרש',
 idea_b:'«Нашёл вилку конём в партии с Сашей» · наклейка в паспорт «Охотник».|«Знайшов вилку конем у партії з Сашком» · наліпка в паспорт «Мисливець».|“Found a knight fork in the game with Sasha” · “Hunter” sticker for the passport.|„Springergabel in der Partie mit Sascha gefunden“ · Sticker „Jäger“ für den Pass.|„מצא מזלג פרש במשחק עם סשה” · מדבקת „צייד” לדרכון.',
 rhy_t:'Ритм недели|Ритм тижня|Weekly rhythm|Wochenrhythmus|קצב השבוע',
 rhy_s:'На этой неделе {a} из 7 дней|Цього тижня {a} з 7 днів|This week {a} of 7 days|Diese Woche {a} von 7 Tagen|השבוע {a} מתוך 7 ימים',norm_ok:' — норма есть| — норма є| — target met| — Ziel erreicht| — יש נורמה',
 rhy_b:'Серия «3 дня из 7», одна заморозка в неделю. Новая неделя — новый счёт.|Серія «3 дні з 7», одна заморозка на тиждень. Новий тиждень — новий рахунок.|Streak “3 days of 7”, one freeze per week. New week — new count.|Serie „3 von 7 Tagen“, ein Joker pro Woche. Neue Woche — neue Zählung.|רצף „3 ימים מתוך 7”, הקפאה אחת בשבוע. שבוע חדש — ספירה חדשה.',
 rhy_h:'Домашние уроки: {a} из 3|Домашні уроки: {a} з 3|Home lessons: {a} of 3|Heimlektionen: {a} von 3|שיעורי בית: {a} מתוך 3',
 rhy_m:'Минуты видит только родитель: {a} мин за неделю · ориентир {b}.|Хвилини бачать лише батьки: {a} хв за тиждень · орієнтир {b}.|Only parents see minutes: {a} min this week · guideline {b}.|Minuten sehen nur Eltern: {a} Min. diese Woche · Richtwert {b}.|רק ההורה רואה דקות: {a} דק׳ השבוע · יעד {b}.',
 est:' (оценка)| (оцінка)| (estimate)| (Schätzung)| (הערכה)',min:'мин|хв|min|Min.|דק׳',
 gm_t:'Партии|Партії|Games|Partien|משחקים',gm_s:'всего {a} · с людьми {b}|усього {a} · з людьми {b}|total {a} · with people {b}|insgesamt {a} · gegen Menschen {b}|סה״כ {a} · עם אנשים {b}',
 gm_1:'За месяц {a} партий: с ботом {c}, с людьми {b} · последняя с людьми {d}|За місяць {a} партій: з ботом {c}, з людьми {b} · остання з людьми {d}|This month {a} games: vs bot {c}, with people {b} · last with people {d}|Diesen Monat {a} Partien: gegen Bot {c}, gegen Menschen {b} · letzte gegen Menschen {d}|החודש {a} משחקים: נגד בוט {c}, עם אנשים {b} · האחרון עם אנשים {d}',
 gm_3:'Всего партий: {a}, из них с людьми: {b}.|Усього партій: {a}, з них з людьми: {b}.|Games in total: {a}, with people: {b}.|Partien insgesamt: {a}, gegen Menschen: {b}.|סה״כ משחקים: {a}, מהם עם אנשים: {b}.',
 gm_4:'За месяц {a} партий, с людьми {b} · классика {c}%|За місяць {a} партій, з людьми {b} · класика {c}%|This month {a} games, with people {b} · classical {c}%|Diesen Monat {a} Partien, gegen Menschen {b} · klassisch {c}%|החודש {a} משחקים, עם אנשים {b} · קלאסי {c}%',
 gm_wdl:' · 4 победы, 2 ничьи, 2 поражения| · 4 перемоги, 2 нічиї, 2 поразки| · 4 wins, 2 draws, 2 losses| · 4 Siege, 2 Remis, 2 Niederlagen| · 4 ניצחונות, 2 תיקו, 2 הפסדים',
 botv:'Разбор по правилу Ботвинника: сначала сам, потом открывается Stockfish.|Розбір за правилом Ботвинника: спочатку сам, потім відкривається Stockfish.|Botvinnik rule: analyse yourself first, then Stockfish opens.|Botwinnik-Regel: erst selbst analysieren, dann öffnet sich Stockfish.|כלל בוטביניק: קודם מנתח לבד, אחר כך נפתח Stockfish.',
 gm_home:'Домашние партии учитываются здесь, в норму ворот не идут.|Домашні партії враховуються тут, у норму воріт не йдуть.|Home games are counted here, not towards the gate norm.|Heimpartien zählen hier, nicht zur Tornorm.|משחקים ביתיים נספרים כאן, לא בנורמת השער.',
 pr_t:'Рейтинг задач|Рейтинг задач|Puzzle rating|Aufgabenwertung|דירוג חידות',grow:'растёт|зростає|growing|steigt|עולה',corr:'коридор {r} · |коридор {r} · |range {r} · |Bereich {r} · |טווח {r} · ',
 pr_par:'Рейтинг задач: растёт|Рейтинг задач: зростає|Puzzle rating: growing|Aufgabenwertung: steigt|דירוג חידות: עולה',
 pr_b:'Рейтинг задач (не сила игры). Тренд за 2 месяца, без дневных скачков.|Рейтинг задач (не сила гри). Тренд за 2 місяці, без денних стрибків.|Puzzle rating (not playing strength). 2-month trend, no daily jumps.|Aufgabenwertung (nicht Spielstärke). Trend über 2 Monate, ohne Tagessprünge.|דירוג חידות (לא כוח משחק). מגמה של חודשיים, בלי קפיצות יומיות.',
 pr_pb:'За 2 месяца: растёт ↗|За 2 місяці: зростає ↗|Over 2 months: growing ↗|In 2 Monaten: steigt ↗|בחודשיים: עולה ↗',
 pr_pn:'Плато — это нормально. Число видит сам игрок.|Плато — це нормально. Число бачить сам гравець.|Plateaus are normal. The player sees the number.|Plateaus sind normal. Die Zahl sieht der Spieler selbst.|תקופות קיפאון הן נורמליות. את המספר רואה השחקן.',
 tr_t:'Трек, турниры и ориентиры|Трек, турніри й орієнтири|Track, tournaments and benchmarks|Track, Turniere und Richtwerte|מסלול, טורנירים ויעדים',sport_tr:'спорт-трек|спорт-трек|sport track|Sport-Track|מסלול ספורטיבי',sport_tr2:'Спорт-трек · |Спорт-трек · |Sport track · |Sport-Track · |מסלול ספורטיבי · ',club_tr2:'Клуб-трек · |Клуб-трек · |Club track · |Club-Track · |מסלול מועדון · ',
 no_or:'ориентир страны ещё не подтверждён|орієнтир країни ще не підтверджено|country benchmark not confirmed yet|Landesrichtwert noch nicht bestätigt|יעד המדינה עוד לא אושר',
 or_c:'Ориентир страны: |Орієнтир країни: |Country benchmark: |Landesrichtwert: |יעד המדינה: ',
 or_no:'Внешний ориентир показываем только после сверки с федерацией.|Зовнішній орієнтир показуємо лише після звірки з федерацією.|External benchmarks are shown only after checking with the federation.|Externe Richtwerte zeigen wir erst nach Abgleich mit dem Verband.|יעד חיצוני מוצג רק אחרי בדיקה מול ההתאחדות.',
 online:'Онлайн-разборы: использовано 1 из включённых в пакет. Сменить трек — через тренера.|Онлайн-розбори: використано 1 з включених у пакет. Змінити трек — через тренера.|Online reviews: 1 of those in the package used. Change track via the coach.|Online-Analysen: 1 der im Paket enthaltenen genutzt. Track wechseln über den Trainer.|ניתוחים מקוונים: נוצל 1 מתוך הכלולים בחבילה. שינוי מסלול — דרך המאמן.',
 tk_t:'Задания тренера|Завдання тренера|Coach tasks|Trainer-Aufgaben|משימות מאמן',tk_s:'{a} заданий, {b} сделано|{a} завдань, {b} зроблено|{a} tasks, {b} done|{a} Aufgaben, {b} erledigt|{a} משימות, {b} בוצעו',
 tk_0:'заданий нет|завдань немає|no tasks|keine Aufgaben|אין משימות',tk_00:'Заданий пока нет.|Завдань поки немає.|No tasks yet.|Noch keine Aufgaben.|עדיין אין משימות.',
 tk_ahead:'ещё впереди|ще попереду|still ahead|noch offen|עוד לפנינו',
 bt_t:'Задание доски на неделю|Завдання дошки на тиждень|Board task of the week|Brettaufgabe der Woche|משימת הלוח לשבוע',bt_s:'{a} · 10 задач|{a} · 10 задач|{a} · 10 puzzles|{a} · 10 Aufgaben|{a} · 10 חידות',
 bt_b:'Собрано из повтора и «3 тем»: {a}.|Зібрано з повтору і «3 тем»: {a}.|Built from review and the “3 themes”: {a}.|Aus Wiederholung und den „3 Themen“: {a}.|נבנה מחזרה ומ„3 הנושאים”: {a}.',
 rep_t:'Отчёт после урока|Звіт після уроку|Lesson report|Bericht nach der Lektion|דוח אחרי שיעור',rep_s:'Последний: {d} · {a}|Останній: {d} · {a}|Last: {d} · {a}|Letzter: {d} · {a}|אחרון: {d} · {a}',
 rep_b:'Урок {d}: {a} · {n}: нашёл(ла) идею в задаче · наклейка «Охотник».|Урок {d}: {a} · {n}: знайшов(ла) ідею в задачі · наліпка «Мисливець».|Lesson {d}: {a} · {n} found an idea in a puzzle · “Hunter” sticker.|Lektion {d}: {a} · {n} hat eine Idee in einer Aufgabe gefunden · Sticker „Jäger“.|שיעור {d}: {a} · {n} מצא/ה רעיון בחידה · מדבקת „צייד”.',
 vis_t:'Посещения и пакет|Відвідування й пакет|Visits and package|Besuche und Paket|ביקורים וחבילה',left:': осталось {n}|: залишилось {n}|: {n} left|: noch {n}|: נותרו {n}',
 vis_s:'Был {n} раз|Був {n} разів|Visited {n} times|{n}-mal da|הגיע {n} פעמים',vis_m:'За месяц {n}|За місяць {n}|This month {n}|Diesen Monat {n}|החודש {n}',vis_0:'Посещений пока нет|Відвідувань поки немає|No visits yet|Noch keine Besuche|עדיין אין ביקורים',
 vis_b:'Всего посещений: {n}, последнее {d}|Усього відвідувань: {n}, останнє {d}|Total visits: {n}, last {d}|Besuche gesamt: {n}, zuletzt {d}|סה״כ ביקורים: {n}, אחרון {d}',nopk:'Пакета нет.|Пакета немає.|No package.|Kein Paket.|אין חבילה.',
 pay_t:'Оплата|Оплата|Payment|Zahlung|תשלום',debt:'Долг {a}|Борг {a}|Debt {a}|Schulden {a}|חוב {a}',nodebt:'Долга нет|Боргу немає|No debt|Keine Schulden|אין חוב',
 paidm:'оплачено за месяц {a}|сплачено за місяць {a}|paid this month {a}|diesen Monat bezahlt {a}|שולם החודש {a}',paidm2:'Оплачено за месяц: {a}|Сплачено за місяць: {a}|Paid this month: {a}|Diesen Monat bezahlt: {a}|שולם החודש: {a}',
 rent7:'Предупреждение за 7 дней до конца аренды (оценка).|Попередження за 7 днів до кінця оренди (оцінка).|Reminder 7 days before the rental ends (estimate).|Hinweis 7 Tage vor Mietende (Schätzung).|תזכורת 7 ימים לפני סוף השכירות (הערכה).',
 ad_t:'Путь к партиям с людьми|Шлях до партій з людьми|Path to games with people|Weg zu Partien gegen Menschen|הדרך למשחקים עם אנשים',
 ad_s:'Следующий шаг — партии со своим уровнем, сыграно {n}|Наступний крок — партії зі своїм рівнем, зіграно {n}|Next step — games with your level, played {n}|Nächster Schritt — Partien auf eigenem Niveau, gespielt {n}|הצעד הבא — משחקים ברמה שלך, שוחקו {n}',
 ad_b:'Старт с диагностики из 40 задач. Партии с Maia и ботом идут отдельно от партий с людьми.|Старт із діагностики з 40 задач. Партії з Maia і ботом ідуть окремо від партій з людьми.|Start with a 40-puzzle diagnostic. Games vs Maia and the bot are separate from games with people.|Start mit einer Diagnose aus 40 Aufgaben. Partien gegen Maia und Bot zählen getrennt von Partien gegen Menschen.|התחלה באבחון של 40 חידות. משחקים מול Maia ובוט נפרדים ממשחקים עם אנשים.',
 ad_n:'Мои результаты группе не показываются (можно включить).|Мої результати групі не показуються (можна ввімкнути).|My results are not shown to the group (can be turned on).|Meine Ergebnisse sieht die Gruppe nicht (einschaltbar).|התוצאות שלי לא מוצגות לקבוצה (אפשר להפעיל).',
 dom_btn:'Домашний урок с телефона|Домашній урок з телефона|Home lesson on a phone|Heimlektion am Handy|שיעור בית מהטלפון',
 dom_n:'Без доски дома: 3 урока по 15–20 минут в неделю — задачи по теме и партия с родителем.|Без дошки вдома: 3 уроки по 15–20 хвилин на тиждень — задачі за темою й партія з батьками.|No board at home: 3 lessons of 15–20 minutes a week — theme puzzles and a game with a parent.|Ohne Brett zu Hause: 3 Lektionen à 15–20 Minuten pro Woche — Themenaufgaben und eine Partie mit den Eltern.|בלי לוח בבית: 3 שיעורים של 15–20 דקות בשבוע — חידות לפי נושא ומשחק עם הורה.',
 reps:'Повторов уроков: {n} (в клубе — как час игры или с абонемента)|Повторів уроків: {n} (у клубі — як година гри або з абонемента)|Lesson repeats: {n} (in the club — as an hour of play or from a pass)|Lektionswiederholungen: {n} (im Club — als Spielstunde oder vom Abo)|חזרות על שיעורים: {n} (במועדון — כשעת משחק או מהמנוי)',
 until:'до {d}|до {d}|until {d}|bis {d}|עד {d}',burnt:'закончился|закінчився|ended|beendet|הסתיים',
 pk_rule:'Пакет действует до даты; один раз можно продлить на 14 дней. Неиспользованное возвращается по цене разового урока.|Пакет діє до дати; один раз можна продовжити на 14 днів. Невикористане повертається за ціною разового уроку.|A package is valid until the date; it can be extended once by 14 days. Unused sessions are refunded at the single-lesson price.|Ein Paket gilt bis zum Datum; einmal um 14 Tage verlängerbar. Nicht genutzte Einheiten werden zum Einzelpreis erstattet.|החבילה בתוקף עד התאריך; אפשר להאריך פעם אחת ב-14 יום. יתרה לא מנוצלת מוחזרת לפי מחיר שיעור בודד.',
 p_home:'Отметка ставится сама, когда дома играли на доске или с телефона.|Позначка ставиться сама, коли вдома грали на дошці або з телефона.|Ticked automatically when you played at home on the board or phone.|Wird automatisch abgehakt, wenn zu Hause am Brett oder Handy gespielt wurde.|הסימון נעשה לבד כששיחקו בבית על הלוח או בטלפון.',
 p_home_s:'Играли дома: {a} дн. из 7|Грали вдома: {a} дн. з 7|Played at home: {a} of 7 days|Zu Hause gespielt: {a} von 7 Tagen|שיחקו בבית: {a} מתוך 7 ימים',
 deb_t:'Дебютный репертуар|Дебютний репертуар|Opening repertoire|Eröffnungsrepertoire|רפרטואר פתיחות',deb_s:'Система есть на {a} из {b} ответов|Система є на {a} з {b} відповідей|A system for {a} of {b} replies|System für {a} von {b} Antworten|יש מערכת ל-{a} מתוך {b} תשובות',
 deb_ok:'Репертуар собран|Репертуар зібрано|Repertoire complete|Repertoire komplett|הרפרטואר מוכן',deb_wip:'Репертуар в работе|Репертуар у роботі|Repertoire in progress|Repertoire in Arbeit|הרפרטואר בעבודה',
 deb_vs:'Против {m}|Проти {m}|Against {m}|Gegen {m}|נגד {m}',deb_has:'есть система ✓|є система ✓|system ready ✓|System steht ✓|יש מערכת ✓',deb_no:'ещё нет|ще ні|not yet|noch nicht|עוד לא',
 deb_n:'Около 8–10 ходов в каждой системе; проверяется по своим партиям.|Близько 8–10 ходів у кожній системі; перевіряється за своїми партіями.|About 8–10 moves per system, checked against your own games.|Etwa 8–10 Züge pro System, geprüft an eigenen Partien.|כ-8–10 מסעים בכל מערכת, נבדק לפי המשחקים שלך.',
 m_t:'Цели сезона|Цілі сезону|Season goals|Saisonziele|יעדי העונה',m_s:'Норматив КМС · рейтинг FIDE (оценка)|Норматив КМС · рейтинг FIDE (оцінка)|CM norm · FIDE rating (estimate)|CM-Norm · FIDE-Wertung (Schätzung)|נורמת מועמד לאמן · דירוג FIDE (הערכה)',
 m_b:'Картотека слабостей → упражнения → контрольные партии: открыто 3, закрыто 2.|Картотека слабкостей → вправи → контрольні партії: відкрито 3, закрито 2.|Weakness file → exercises → test games: 3 open, 2 closed.|Schwächenkartei → Übungen → Kontrollpartien: 3 offen, 2 erledigt.|כרטסת חולשות → תרגילים → משחקי מבחן: 3 פתוחות, 2 סגורות.',
 m_n:'Онлайн-тренер: использовано 1 из включённых в пакет.|Онлайн-тренер: використано 1 з включених у пакет.|Online coach: 1 of those in the package used.|Online-Trainer: 1 der im Paket enthaltenen genutzt.|מאמן מקוון: נוצל 1 מתוך הכלולים בחבילה.'};
function tx(k,v){var s=STX[k]?stPick(STX[k]):k;s=s.replace(/\{(\w+)\}/g,function(_,x){return v&&v[x]!=null?v[x]:''});return typeof plur=='function'?plur(s):s}
function thn(id){return TH[id]?stPick(TH[id]):id}
function stRng(seed){var h=0;for(var i=0;i<seed.length;i++)h=(h*31+seed.charCodeAt(i))|0;return function(){h=(h*1103515245+12345)|0;return ((h>>>8)%10000)/10000}}
function stGroup(p){var s=String(p.st||'1');if(s=='m')return 'M';if(s=='p1'||s=='p2')return 'P';if(p.ad)return 'AD';return (+s<=3)?'A':'B'}
function stEsc(s){var d=document.createElement('div');d.textContent=s==null?'':String(s);return d.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function stBar(n,m){var w=m?Math.min(100,Math.round(n/m*100)):0;return '<span class="sbar"><i style="width:'+w+'%"></i></span>'}
function stDate(ms){var d=new Date(ms);return ('0'+d.getDate()).slice(-2)+'.'+('0'+(d.getMonth()+1)).slice(-2)}
// ctx: {p, h, place:'club'|'rent'|'buy', role:'par'|'me', real:{visits,month,last,week,paid,debt,tasks,done,tasksHtml,rentTxt,buyTxt,eqTxt}}
// Только настоящие данные: p.res (сводка доски с сервера), p.home, пакеты и оплаты зала. Нет данных — спокойное пустое состояние, без выдуманных чисел.
function stStreak(days){var a=(days||[]).slice().sort(function(x,y){return x-y}),best=0,cur=0,prev=null;a.forEach(function(d){cur=prev!=null&&Math.round((d-prev)/864e5)==1?cur+1:1;best=Math.max(best,cur);prev=d});
  var now=a.length&&Math.round((Date.now()-a[a.length-1])/864e5)<=1?cur:0;return {best:best,now:now}}
function statHTML(c){
  var p=c.p,G=stGroup(p),st=String(p.st||'1'),S=STAGES[stIdx(st)],par=c.role=='par',club=c.place=='club';
  var young=p.age&&+p.age<9,self=!par||G=='AD';
  var RS=p.res&&p.res.v?p.res:null,T=RS?RS.th||{}:{},L30=RS?(RS.log||[]).filter(function(x){return x.d>=Date.now()-30*864e5}):[];
  var thI=ST_THEMES[st]||[],th=thI.map(thn),pass=function(id){return ((T[id]||{}).ok||0)>=3},done=thI.filter(pass).length;
  var curId=thI.find(function(id){return !pass(id)})||thI[thI.length-1],cur=curId?thn(curId):'';
  var gm=ST_GAMES[st]||[0,''],gmTxt=gm[1]?stPick(gm[1]):'',egTxt=(S.eg[LANG]||S.eg.ru).replace(/\s*\d+ (из|з|of|von|מתוך) \d+/,'');
  var pz=RS&&RS.pz||{n:0,ok:0,r:0},pct=pz.n?Math.round(100*pz.ok/pz.n):null,g=RS&&RS.g||{all:0,human:0,bot:0,botWin:0};
  var EGTH=['mq','mr','sq','opp','luc','phil','bn','rvp','qvp','rminor'],egSt=thI.filter(function(id){return EGTH.indexOf(id)>=0}).reduce(function(a,id){return a+((RS&&RS.egT||{})[id]||0)},0),egN=L30.reduce(function(s,x){return s+(x.eg||0)},0),egAll=RS?(RS.log||[]).reduce(function(s,x){return s+(x.eg||0)},0):0;
  var d7=Date.now()-7*864e5,wks=periodStart('week'),days=RS?(RS.days||[]).filter(function(x){var i=Math.round((x-wks)/864e5);return i>=0&&i<7}).length:0,sk=stStreak(RS&&RS.days);   /* дни — календарная неделя, как кружки ритма */
  var home=club&&Array.isArray(p.home)?Math.min(3,p.home.filter(function(x){return x>=periodStart('week')}).length):0;
  var hs=thI.filter(function(id){return (T[id]||{}).bad>0}).sort(function(a,b){return T[b].bad-T[a].bad}),np=thI.filter(function(id){return !pass(id)}),holes=(hs.length?hs:np).slice(0,3).map(thn);
  var EMPTY='<p class="nd empty">'+tx('empty')+'</p>',out=[];
  var blk=function(t,sum,body,open){out.push('<details class="sec st"'+(open?' open':'')+'><summary><span>'+stEsc(t)+'</span> <small>'+stEsc(sum)+'</small></summary><div class="sb">'+body+'</div></details>')};
  var li=function(a){return '<ul class="sl">'+a.map(function(x){return '<li>'+x+'</li>'}).join('')+'</ul>'};
  // 2.1 Шапка-итог — всегда открыта
  var line=RS?tx('h_sum',{a:done,b:th.length,c:cur}):tx('h_new');
  var line2=(club?tx('h_home2',{n:home}):'')+(RS&&days?' · '+tx('h_days',{n:days}):'');
  out.push('<div class="shead"><div class="sst">'+stEsc(stName(st,LANG))+(p.track?' <span class="trk">'+tx(p.track=='sport'?'sport_tr':'club_tr')+'</span>':'')+'</div><p>'+stEsc(line)+'</p>'+(line2?'<p class="nd">'+stEsc(line2)+'</p>':'')+
    (club&&G!='M'?'<p><a class="dbtn" href="dom.html?pid='+encodeURIComponent(p.id)+'">🏠 '+tx('dom_btn')+'</a></p>':'')+'</div>');
  // Значки — только своё, без сравнения; из настоящих данных доски
  var B=[];thI.forEach(function(id){if(pass(id))B.push('🔑 '+stEsc(thn(id)))});
  if(sk.best>=3)B.push('🔥 '+stEsc(tx('bd_streak',{n:sk.best})));
  if(egAll)B.push('🏰 '+stEsc(tx('bd_eg',{n:egAll})));
  if(g.lvl)B.push('🤖 '+stEsc(tx('bd_bot',{n:g.lvl})));
  [500,100,50,10].some(function(m){if(pz.ok>=m){B.push('⭐ '+stEsc(tx('bd_pz',{n:m})));return true}});
  blk(tx('bd_t'),B.length?tx('bd_s',{n:B.length}):tx('bd_none'),B.length?'<p class="badges">'+B.map(function(x){return '<span>'+x+'</span>'}).join('')+'</p>':EMPTY,!!B.length);
  // Недельный отчёт — по дневному журналу доски
  if(RS&&RS.log){var W=RS.log.filter(function(x){return x.d>=d7}),n=0,ok=0,gg=0,egw=0,T7={};
    W.forEach(function(x){n+=x.pz;ok+=x.ok;gg+=x.g;egw+=x.eg||0;for(var k in x.th){var a=T7[k]=T7[k]||[0,0];a[0]+=x.th[k][0];a[1]+=x.th[k][1]}});
    var ks=Object.keys(T7),best=ks.filter(function(k){return T7[k][0]>=3}).sort(function(a,b){return T7[b][0]-T7[a][0]})[0],hard=ks.filter(function(k){return T7[k][1]>0}).sort(function(a,b){return T7[b][1]-T7[a][1]})[0];
    var due=Object.keys(T).filter(function(k){return T[k].next&&T[k].next<=Date.now()}).map(thn);
    var body=W.length?'<p>'+stEsc(tx('wk_days',{n:W.length}))+'</p>'+(best?'<p>'+stEsc(tx('wk_best',{t:thn(best)}))+'</p>':'')+(hard&&hard!=best?'<p>'+stEsc(tx('wk_rep',{t:thn(hard)}))+'</p>':'')+(egw?'<p>'+stEsc(tx('wk_eg',{n:egw}))+'</p>':''):'<p>'+stEsc(tx('wk_none'))+'</p>';
    if(due.length)body+='<p class="nd">'+stEsc(tx('wk_due',{t:due.slice(0,3).join(', ')}))+'</p>';
    blk(tx('wk_t'),W.length?tx('wk_s',{n:n,p:n?Math.round(100*ok/n):0,g:gg}):tx('wk_none'),body,1)}
  // 2.2 Ключи королевства — малыши П1–П2
  if(G=='P')blk(tx('keys_t'),RS?tx('keys_s',{a:done,b:th.length,k:done>5?2:1}):tx('h_new'),li(th.map(function(x,i){var ps=pass(thI[i]);return (ps?'✓ ':'○ ')+stEsc(x)+(ps?'':tx('learning'))}))+(RS?'':EMPTY),1);
  // 2.3 Сыграйте вместе
  if(G=='P'&&par)blk(tx('tog_t'),'','<p>'+tx('tog_b')+'</p>',0);
  // 2.4 Дорога к воротам — настоящие условия
  if(G=='A'||G=='B'||G=='AD'){var showPct=((G=='B'&&!par)||G=='AD')&&!!S.pr;
    var keys=[stEsc(pct==null?tx('k_pct0'):showPct?tx('k_pct',{a:pct,r:S.pr,b:S.pct}):tx(pct>=S.pct?'k_ok':'k_no')),
      stEsc(tx('k_th',{a:done,b:th.length}))+' '+stBar(done,th.length),stEsc(tx('k_bot')+tx(g.botWin?'ok_c':'not_yet'))];
    var gate=[stEsc(tx('g_mix')+tx('not_yet')),stEsc(tx('g_eg')+egTxt)+' — '+stEsc(egSt?tx('g_eg2',{n:egSt}):tx('not_yet')),
      (st=='7'?'':stEsc(tx('g_ppl'))+(gm[0]?stEsc(tx('of',{a:g.human,b:gmTxt}))+' '+stBar(g.human,gm[0]):stEsc(gmTxt)))].filter(Boolean);
    var nk=(pct!=null&&pct>=S.pct?1:0)+(done==th.length&&th.length?1:0)+(g.botWin?1:0);
    blk(tx('road_t'),tx('road_s2',{k:nk})+(gm[0]?tx('road_g',{a:g.human,b:gm[0]}):''),
      '<h5>'+tx('h5_keys')+'</h5>'+li(keys)+'<h5>'+tx('h5_gate')+'</h5>'+li(gate)+(club?'':'<p class="nd">'+tx('home_n')+'</p>')+'<p class="nd">'+tx('closed0')+'</p>'+(RS?'':EMPTY),1)}
  // 2.5 Над чем работаем
  if(G!='P'&&G!='M')blk(tx(young?'holes_y':'holes_t'),RS?holes.join(' · '):tx('h_new'),RS?li(holes.map(function(x,i){return stEsc(x)+(hs.length>i?' <span class="nd">· '+tx('from_p')+'</span>':'')}))+((G=='B'&&!par)||G=='AD'?'<p class="nd">'+tx('errlog')+'</p>':''):EMPTY,0);
  if(G!='P'&&RS){var WB=webSVG(T);if(WB)blk(tx('web_t'),WB.sum,WB.svg,0)}
  // 2.6 Найденная идея — объяснение, без чисел
  if(G!='M')blk(tx(G=='AD'||+st>=6?'best':'idea'),tx(G=='P'?'idea_p':'idea_s'),'<p>'+tx('idea_b')+'</p>',0);
  // 2.7 Ритм недели
  if(G!='M'){var dots=['пн|пн|Mo|Mo|ב׳','вт|вт|Tu|Di|ג׳','ср|ср|We|Mi|ד׳','чт|чт|Th|Do|ה׳','пт|пт|Fr|Fr|ו׳','сб|сб|Sa|Sa|ש׳','вс|нд|Su|So|א׳'],ws=periodStart('week'),on={};
    (RS&&RS.days||[]).forEach(function(d){var i=Math.round((d-ws)/864e5);if(i>=0&&i<7)on[i]=1});   /* день доски — полночь по её часовому поясу; округляем до суток */
    var dh='<p class="dots">'+dots.map(function(x,i){return '<span'+(on[i]?' class="on"':'')+'>'+stPick(x)+(on[i]?' ✓':' ·')+'</span>'}).join('')+'</p>';
    blk(tx('rhy_t'),RS?tx('rhy_s',{a:days})+(days>=3?tx('norm_ok'):''):tx('h_new'),dh+(club?'<p>'+tx('rhy_h',{a:home})+' '+stBar(home,3)+'</p>':'')+(RS&&RS.log?(function(){var mm=RS.log.filter(function(x){var i=Math.round((x.d-ws)/864e5);return i>=0&&i<7}).reduce(function(a,x){return a+(x.min||0)},0);return mm?'<p>⏱ '+stEsc(tx('min_w',{n:Math.round(mm)}))+'</p>':''})():'')+(sk.now>=2?'<p>🔥 '+stEsc(tx('streak_now',{n:sk.now}))+'</p>':'')+'<p class="nd">'+tx(G=='P'?'p_home':'rhy_b')+'</p>',0)}
  // 2.8 Партии
  if(G!='P')blk(tx('gm_t'),RS?tx('gm_s',{a:g.all,b:g.human}):tx('h_new'),RS?'<p>'+stEsc(tx('gm_3',{a:g.all,b:g.human}))+'</p>'+(p.games&&p.games.length?'<ul class="sl">'+p.games.slice(0,5).map(function(x,gi){var mh=/maia-(\d+)/.exec(x.opp||''),b=/zevaka-(\d+)/.exec(x.opp||'')||mh,hm=/human/.test(x.opp||'');return '<li>'+stDate(x.t)+' · '+stEsc(mh?tx('gl_hum',{n:mh[1]}):b?tx('gl_bot',{n:b[1]}):tx('gl_h'))+(b?' · '+tx(x.win?'gl_w':x.result=='1/2-1/2'?'gl_d':'gl_l'):' · '+stEsc(x.result||''))+(x.com?'<br><small>💬 '+stEsc(x.com)+'</small>':'')+(x.pgn?' <button type="button" class="mini" data-gv="'+gi+'">♟ '+tx('gl_open')+'</button>':'')+'</li>'}).join('')+'</ul>':'')+(g.lvl?'<p>🤖 '+stEsc(tx('bd_bot',{n:g.lvl}))+'</p>':'')+((G=='B'&&!par)||G=='AD'?'<p class="nd">'+tx('botv')+'</p>':'')+(!club?'<p class="nd">'+tx('gm_home')+'</p>':''):EMPTY,0);
  // 2.9 Рейтинг задач — со ступени 4; ребёнку число, родителю — без цифр
  if(G=='B'||G=='AD'||G=='M'){var full=!par||G=='AD',has=pz.n>=5;
    blk(tx('pr_t'),!has?tx('h_new'):full?pz.r+(S.pr?' · '+tx('corr',{r:S.pr}):''):tx('pr_par'),!has?EMPTY:full?'<p class="big2">'+pz.r+'</p><p class="nd">'+tx('pr_b')+'</p>':'<p>'+tx('pr_pb')+'</p><p class="nd">'+tx('pr_pn')+'</p>',0)}
  // 2.10 Трек и ориентиры — со ступени 3
  if(G=='B'||G=='AD'||G=='M'||st=='3'){var o=c.h?orientOf(c.h,st,true):null;
    blk(tx('tr_t'),(p.track?tx(p.track=='sport'?'sport_tr2':'club_tr2'):'')+(o?o.txt:tx('no_or')),'<p>'+(o?stEsc(tx('or_c')+o.txt):tx('or_no'))+'</p><p class="nd">'+tx('online')+'</p>',0)}
  // 2.12 Задания
  if(G!='P'&&G!='M'&&club&&c.real)blk(tx('tk_t'),c.real.tasks?tx('tk_s',{a:c.real.tasks,b:c.real.done}):tx('tk_0'),c.real.tasksHtml||'<p class="nd">'+tx('tk_00')+'</p>',0);
  // 2.13 Последнее занятие на доске — по журналу (вместо выдуманного отчёта)
  if(RS&&RS.log&&RS.log.length){var lx=RS.log[RS.log.length-1],lt=Object.keys(lx.th||{}).map(thn);
    blk(tx('last_t'),tx('last_s',{d:stDate(lx.d),n:lx.pz}),'<p>'+stEsc(tx('last_b',{d:stDate(lx.d),n:lx.pz,k:lx.ok,g:lx.g}))+'</p>'+(lt.length?'<p class="nd">'+stEsc(lt.join(' · '))+'</p>':''),0)}
  // 2.14 Посещения и пакет — клуб; за 7 дней до конца — предупреждение и «Продлить»
  if(club&&c.real){var pk=[],soon=null;var pu=function(q){if(q.until&&q.until>Date.now()&&q.until-Date.now()<7*864e5)soon=q;return q.until?' · '+(q.until>Date.now()?tx('until',{d:stDate(q.until)}):tx('burnt')):''};
    if(p.pk){if(p.pk.left<=1)soon=soon||p.pk;pk.push('📘 '+p.pk.name+tx('left',{n:p.pk.left})+pu(p.pk))}if(p.sub){if(p.sub.left<=1)soon=soon||p.sub;pk.push('🎟 '+p.sub.name+tx('left',{n:p.sub.left})+pu(p.sub))}
    var ct=c.h&&c.h.contact||{},renew=ct.wa?'https://wa.me/'+String(ct.wa).replace(/\D/g,''):ct.tg?'https://t.me/'+encodeURIComponent(String(ct.tg).replace(/^@/,'')):ct.phone?'tel:'+String(ct.phone).replace(/[^\d+]/g,''):null;
    var sb=soon&&par?'<p class="soon">⏳ '+stEsc(tx('pk_soon',{d:soon.until?stDate(soon.until):'—'}))+'</p>'+(renew?'<p><a class="dbtn" target="_blank" rel="noopener" href="'+stEsc(renew)+'">'+tx('renew')+'</a></p>':''):'';
    blk(tx('vis_t'),(c.real.month?tx('vis_m',{n:c.real.month}):tx('vis_0'))+(pk.length?' · '+pk.join(' · '):''),
      sb+'<p>'+(c.real.visits?tx('vis_b',{n:c.real.visits,d:c.real.last}):tx('vis_0'))+'</p>'+(p.rep?'<p class="nd">'+tx('reps',{n:p.rep})+'</p>':'')+((p.pk&&p.pk.until)||(p.sub&&p.sub.until)?'<p class="nd">'+tx('pk_rule')+'</p>':'')+(pk.length?li(pk.map(stEsc)):'<p class="nd">'+tx('nopk')+'</p>'),!!(soon&&par))}
  // 2.15 Оплата — только родитель (и взрослый игрок)
  if((par||G=='AD')&&c.real&&(club||c.place=='rent')){var dbt=c.real.debt?tx('debt',{a:c.real.debt}):tx('nodebt');
    blk(tx('pay_t'),club?dbt+' · '+tx('paidm',{a:c.real.paid}):c.real.rentTxt,
      club?'<p>'+stEsc(dbt)+'</p><p>'+stEsc(tx('paidm2',{a:c.real.paid}))+'</p>':'<p>'+stEsc(c.real.rentTxt)+'</p>'+(c.real.eqTxt?'<p>'+stEsc(c.real.eqTxt)+'</p>':'')+(c.real.buyTxt?'<p>'+stEsc(c.real.buyTxt)+'</p>':'')+'<p class="nd">'+tx('rent7')+'</p>',!!c.real.debt)}
  // 2.17 Взрослый
  if(G=='AD')blk(tx('ad_t'),tx('ad_s',{n:g.human}),'<p>'+tx('ad_b')+'</p><p class="nd">'+tx('ad_n')+'</p>',0);
  // 2.18 Мастерская
  if(G=='M')blk(tx('m_t'),tx('m_s'),'<p>'+tx('m_b')+'</p><p class="nd">'+tx('m_n')+'</p>',0);
  return out.join('')}
