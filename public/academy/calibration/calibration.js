'use strict';
// Страница «Калибровка стола»: камера → четыре угловые метки → запись в TableCalibration.
(function () {
  var T = {
    ru: {academy:'Шахматная академия', title:'Калибровка стола',
      lead:'Камера находит четыре угловые метки доски и запоминает, где стоит доска. Калибровка сохраняется в настройках этого устройства, повторять её нужно только если доску или планшет сдвинули.',
      none:'Стол ещё не откалиброван', noneSub:'Без калибровки игра на физической доске не запускается.',
      done:'Стол откалиброван', doneSub:'Сохранено: ', start:'Начать калибровку', again:'Перекалибровать',
      continue:'Продолжить', flip:'Сменить камеру', markers:'Лист угловых меток', reset:'Сбросить калибровку',
      how1:'Положите угловые метки по углам игрового поля: 0 у a8, 1 у h8, 2 у h1, 3 у a1.',
      how2:'Закрепите планшет над доской так, чтобы все четыре метки были в кадре.',
      how3:'Нажмите «Начать калибровку» и подержите камеру неподвижно пару секунд.',
      sheetTitle:'Угловые метки доски', sheetText:'Печатайте без масштабирования. Центр каждой метки — у своего угла поля.',
      print:'Распечатать', close:'Закрыть', connecting:'Подключение камеры', allow:'Разрешите доступ к камере и направьте её на доску.',
      denied:'Камера недоступна. Разрешите камеру в настройках браузера и нажмите «Начать калибровку» ещё раз.',
      searching:'Ищем углы', saved:'✓ Калибровка сохранена', moved:'Доска сдвинулась — сохранена новая калибровка.',
      same:'Доска на месте — калибровка подтверждена.', first:'Готово! Калибровка сохранена, можно играть.',
      resetDone:'Калибровка удалена.', confirmReset:'Удалить сохранённую калибровку?'},
    en: {academy:'Chess Academy', title:'Table calibration',
      lead:'The camera finds the four corner markers and remembers where the board stands. The calibration is saved on this device; redo it only if the board or tablet has moved.',
      none:'The table is not calibrated yet', noneSub:'Games on the physical board need a calibration first.',
      done:'The table is calibrated', doneSub:'Saved: ', start:'Start calibration', again:'Calibrate again',
      continue:'Continue', flip:'Switch camera', markers:'Corner marker sheet', reset:'Delete calibration',
      how1:'Place the corner markers at the corners of the board: 0 at a8, 1 at h8, 2 at h1, 3 at a1.',
      how2:'Mount the tablet above the board so all four markers are in view.',
      how3:'Press “Start calibration” and keep the camera still for a couple of seconds.',
      sheetTitle:'Board corner markers', sheetText:'Print at 100% scale. Put the centre of each marker at its corner.',
      print:'Print', close:'Close', connecting:'Connecting camera', allow:'Allow camera access and point it at the board.',
      denied:'Camera unavailable. Allow the camera in browser settings and press “Start calibration” again.',
      searching:'Looking for corners', saved:'✓ Calibration saved', moved:'The board moved — a new calibration was saved.',
      same:'The board has not moved — calibration confirmed.', first:'Done! Calibration saved, you can play.',
      resetDone:'Calibration deleted.', confirmReset:'Delete the saved calibration?'},
    de: {academy:'Schachakademie', title:'Tisch-Kalibrierung',
      lead:'Die Kamera erkennt die vier Eckmarken und merkt sich, wo das Brett steht. Die Kalibrierung wird auf diesem Gerät gespeichert; wiederholen Sie sie nur, wenn Brett oder Tablet verschoben wurden.',
      none:'Der Tisch ist noch nicht kalibriert', noneSub:'Ohne Kalibrierung startet keine Partie auf dem echten Brett.',
      done:'Der Tisch ist kalibriert', doneSub:'Gespeichert: ', start:'Kalibrierung starten', again:'Neu kalibrieren',
      continue:'Weiter', flip:'Kamera wechseln', markers:'Eckmarken-Blatt', reset:'Kalibrierung löschen',
      how1:'Legen Sie die Eckmarken an die Ecken des Spielfelds: 0 an a8, 1 an h8, 2 an h1, 3 an a1.',
      how2:'Befestigen Sie das Tablet über dem Brett, sodass alle vier Marken im Bild sind.',
      how3:'Tippen Sie auf „Kalibrierung starten“ und halten Sie die Kamera kurz still.',
      sheetTitle:'Eckmarken des Bretts', sheetText:'Ohne Skalierung drucken. Die Mitte jeder Marke liegt an ihrer Ecke.',
      print:'Drucken', close:'Schließen', connecting:'Kamera wird verbunden', allow:'Erlauben Sie den Kamerazugriff und richten Sie sie auf das Brett.',
      denied:'Kamera nicht verfügbar. Erlauben Sie die Kamera in den Browsereinstellungen und starten Sie erneut.',
      searching:'Ecken werden gesucht', saved:'✓ Kalibrierung gespeichert', moved:'Das Brett wurde verschoben — neue Kalibrierung gespeichert.',
      same:'Das Brett steht noch richtig — Kalibrierung bestätigt.', first:'Fertig! Kalibrierung gespeichert, Sie können spielen.',
      resetDone:'Kalibrierung gelöscht.', confirmReset:'Gespeicherte Kalibrierung löschen?'},
    uk: {academy:'Шахова академія', title:'Калібрування столу',
      lead:'Камера знаходить чотири кутові мітки дошки й запам’ятовує, де стоїть дошка. Калібрування зберігається на цьому пристрої; повторюйте його, лише якщо дошку чи планшет зсунули.',
      none:'Стіл ще не відкалібровано', noneSub:'Без калібрування гра на фізичній дошці не запускається.',
      done:'Стіл відкалібровано', doneSub:'Збережено: ', start:'Почати калібрування', again:'Перекалібрувати',
      continue:'Продовжити', flip:'Змінити камеру', markers:'Аркуш кутових міток', reset:'Скинути калібрування',
      how1:'Покладіть кутові мітки в кути ігрового поля: 0 біля a8, 1 біля h8, 2 біля h1, 3 біля a1.',
      how2:'Закріпіть планшет над дошкою так, щоб усі чотири мітки були в кадрі.',
      how3:'Натисніть «Почати калібрування» й потримайте камеру нерухомо кілька секунд.',
      sheetTitle:'Кутові мітки дошки', sheetText:'Друкуйте без масштабування. Центр кожної мітки — біля свого кута поля.',
      print:'Надрукувати', close:'Закрити', connecting:'Підключення камери', allow:'Дозвольте доступ до камери й спрямуйте її на дошку.',
      denied:'Камера недоступна. Дозвольте камеру в налаштуваннях браузера й натисніть «Почати калібрування» ще раз.',
      searching:'Шукаємо кути', saved:'✓ Калібрування збережено', moved:'Дошку зсунули — збережено нове калібрування.',
      same:'Дошка на місці — калібрування підтверджено.', first:'Готово! Калібрування збережено, можна грати.',
      resetDone:'Калібрування видалено.', confirmReset:'Видалити збережене калібрування?'},
    he: {academy:'אקדמיית השחמט', title:'כיול השולחן',
      lead:'המצלמה מזהה את ארבעת סימני הפינות וזוכרת היכן הלוח עומד. הכיול נשמר במכשיר הזה; יש לחזור עליו רק אם הלוח או הטאבלט זזו.',
      none:'השולחן עדיין לא מכויל', noneSub:'בלי כיול לא מתחיל משחק על לוח פיזי.',
      done:'השולחן מכויל', doneSub:'נשמר: ', start:'להתחלת הכיול', again:'לכייל מחדש',
      continue:'להמשיך', flip:'להחליף מצלמה', markers:'דף סימני פינות', reset:'למחוק את הכיול',
      how1:'מניחים את סימני הפינות בפינות הלוח: 0 ליד a8, ‏1 ליד h8, ‏2 ליד h1, ‏3 ליד a1.',
      how2:'מקבעים את הטאבלט מעל הלוח כך שכל ארבעת הסימנים בתמונה.',
      how3:'לוחצים „להתחלת הכיול” ומחזיקים את המצלמה יציבה כמה שניות.',
      sheetTitle:'סימני הפינות של הלוח', sheetText:'מדפיסים בלי שינוי קנה מידה. מרכז כל סימן בפינה שלו.',
      print:'להדפסה', close:'לסגור', connecting:'מתחברים למצלמה', allow:'יש לאשר גישה למצלמה ולכוון אותה ללוח.',
      denied:'המצלמה לא זמינה. יש לאשר מצלמה בהגדרות הדפדפן וללחוץ שוב.',
      searching:'מחפשים פינות', saved:'✓ הכיול נשמר', moved:'הלוח זז — נשמר כיול חדש.',
      same:'הלוח במקום — הכיול אושר.', first:'מוכן! הכיול נשמר, אפשר לשחק.',
      resetDone:'הכיול נמחק.', confirmReset:'למחוק את הכיול השמור?'}
  };
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var lang = params.get('lang');
  if (!T[lang]) { try { lang = localStorage.getItem('chess-academy-start-language'); } catch (e) {} }
  if (!T[lang]) lang = 'ru';
  var t = T[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
  document.title = t.title;
  document.querySelectorAll('[data-t]').forEach(function (el) { if (t[el.dataset.t]) el.textContent = t[el.dataset.t]; });

  // Куда вернуться после калибровки (только наш сайт)
  var back = null;
  try {
    var r = params.get('return');
    if (r) { var u = new URL(r, location.href); if (u.origin === location.origin) back = u.href; }
  } catch (e) {}
  if (back) { $('back').href = back; $('continue').href = back; }

  function renderStatus() {
    var rec = TableCalibration.load();
    $('status').classList.toggle('ok', !!rec);
    $('status-title').textContent = rec ? t.done : t.none;
    $('status-sub').textContent = rec ? t.doneSub + TableCalibration.when(rec, lang) : t.noneSub;
    $('start').textContent = rec ? t.again : t.start;
    $('reset').hidden = !rec;
  }
  renderStatus();

  var tracker = createBoardTracker();
  var stream = null, facing = 'environment', frames = 0, running = false, finished = false, epoch = 0;
  var video = $('vid'), cv = $('cv'), ctx = cv.getContext('2d');

  function stop() {
    epoch++; running = false;
    if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); });
    stream = null; video.srcObject = null; tracker.reset();
  }
  async function start() {
    stop(); finished = false; $('start').classList.add('primary');
    var my = epoch;
    $('cam').hidden = false; $('flip').hidden = false; $('continue').hidden = true;
    $('pill').textContent = t.connecting; line(t.allow);
    try {
      var s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (my !== epoch) { s.getTracks().forEach(function (tr) { tr.stop(); }); return; }
      stream = s; video.srcObject = s; await video.play(); frames = 0;
      if (video.requestVideoFrameCallback) {
        var onFrame = function () { if (my !== epoch) return; frames++; video.requestVideoFrameCallback(onFrame); };
        video.requestVideoFrameCallback(onFrame);
      }
      running = true; $('pill').textContent = t.searching;
      requestAnimationFrame(tick);
    } catch (e) {
      stop(); $('pill').textContent = '✕'; line(t.denied);
    }
  }
  function line(text, ok) { $('line').textContent = text; $('line').classList.toggle('ok', !!ok); }

  function drawFrame() {
    if (!video.videoWidth) return;
    var w = video.videoWidth, hgt = video.videoHeight, cw = Math.min(w, hgt * 4 / 3), ch = cw * 3 / 4;
    ctx.drawImage(video, (w - cw) / 2, (hgt - ch) / 2, cw, ch, 0, 0, 640, 480);
  }
  function drawCorners(points, color) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
    points.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = color; ctx.font = 'bold 16px system-ui';
    ['a8', 'h8', 'h1', 'a1'].forEach(function (n, i) {
      ctx.beginPath(); ctx.arc(points[i].x, points[i].y, 6, 0, 7); ctx.fill();
      ctx.fillText(n, points[i].x + 9, points[i].y - 9);
    });
    ctx.restore();
  }
  function tick() {
    if (!running) return;
    requestAnimationFrame(tick);
    drawFrame();
    var res = tracker.inspect(video, performance.now(), frames);
    // tracker отдаёт точки в масштабе 800×600 (×1.25) — переводим обратно в кадр 640×480
    var pts = res.points && res.points.map(function (p) { return { x: p.x / 1.25, y: p.y / 1.25 }; });
    if (finished) { if (pts) drawCorners(pts, '#7fd8a8'); return; }
    if (pts) drawCorners(pts, res.ready ? '#7fd8a8' : '#ffcd90');
    if (!res.ready) { line(res.hint); return; }
    var prev = TableCalibration.load();
    var msg = !prev ? t.first : TableCalibration.moved(pts, prev) ? t.moved : t.same;
    var track = stream && stream.getVideoTracks()[0];
    TableCalibration.save(pts, { facingMode: facing, camera: track ? track.label : '' });
    finished = true;
    $('pill').textContent = t.saved; line(msg, true);
    navigator.vibrate && navigator.vibrate([180, 90, 180]);
    renderStatus();
    if (back) {
      $('start').classList.remove('primary');
      $('continue').hidden = false; $('continue').focus();
      setTimeout(function () { if (finished) location.assign(back); }, 2500);
    } else setTimeout(function () { if (finished) { stop(); $('flip').hidden = true; } }, 2500);
  }

  $('start').onclick = start;
  $('flip').onclick = function () { facing = facing === 'environment' ? 'user' : 'environment'; start(); };
  $('reset').onclick = function () {
    if (!confirm(t.confirmReset)) return;
    TableCalibration.clear(); stop(); $('cam').hidden = true; $('flip').hidden = true; line(t.resetDone); renderStatus();
  };
  // Лист меток (те же коды, что у мастера «Умные шахматы»)
  for (var id = 0; id < 4; id++) {
    var fig = document.createElement('figure'), code = AR.DICTIONARIES.CHESS_CORNERS.codeList[id];
    var im = document.createElement('canvas'); im.width = im.height = 160;
    var d = im.getContext('2d'); d.fillStyle = 'white'; d.fillRect(0, 0, 160, 160);
    d.fillStyle = 'black'; d.fillRect(20, 20, 120, 120);
    d.fillStyle = 'white'; for (var b = 0; b < 16; b++) if (code & (1 << (15 - b))) d.fillRect(40 + b % 4 * 20, 40 + Math.floor(b / 4) * 20, 20, 20);
    var cap = document.createElement('figcaption'); cap.textContent = id + ' · ' + boardMarkerNames[id];
    fig.append(im, cap); $('marker-grid').append(fig);
  }
  $('markers').onclick = function () { $('sheet').showModal(); };
  $('close').onclick = function () { $('sheet').close(); };
  $('print').onclick = function () { window.print(); };
  document.addEventListener('visibilitychange', function () { if (document.hidden && running && finished) stop(); });
  if (params.get('auto') === '1') start();
})();
