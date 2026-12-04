'use strict';
// Сохранённая калибровка стола (смарт-доска с четырьмя угловыми метками).
// Одна запись на браузер: её читают академия, мастер «Умные шахматы» и страница ботов.
// Формат: {v:1, corners:[{x,y}×4 в долях кадра 640×480, порядок a8,h8,h1,a1], facingMode, camera, savedAt}
(function (global) {
  var KEY = 'chess-table-calibration-v1';
  var MOVED = 0.04; // сдвиг любого угла больше 4% кадра — доска сдвинулась

  function load() {
    try {
      var c = JSON.parse(localStorage.getItem(KEY));
      if (c && c.v === 1 && Array.isArray(c.corners) && c.corners.length === 4) return c;
    } catch (e) {}
    return null;
  }
  // points — центры меток в пикселях кадра 640×480 (как возвращает createBoardTracker без масштаба 1.25)
  function save(points, extra) {
    var rec = {
      v: 1,
      corners: points.map(function (p) { return { x: +(p.x / 640).toFixed(4), y: +(p.y / 480).toFixed(4) }; }),
      facingMode: (extra && extra.facingMode) || 'environment',
      camera: (extra && extra.camera) || '',
      savedAt: new Date().toISOString()
    };
    try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch (e) { return null; }
    return rec;
  }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }
  // Насколько текущие метки отличаются от сохранённых (0 — совпадают)
  function shift(points, rec) {
    rec = rec || load();
    if (!rec || !points) return Infinity;
    var m = 0;
    for (var i = 0; i < 4; i++) {
      m = Math.max(m, Math.hypot(points[i].x / 640 - rec.corners[i].x, points[i].y / 480 - rec.corners[i].y));
    }
    return m;
  }
  function moved(points, rec) { return shift(points, rec) > MOVED; }
  function when(rec, lang) {
    rec = rec || load();
    if (!rec) return '';
    try {
      return new Date(rec.savedAt).toLocaleString(lang || document.documentElement.lang || 'ru',
        { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return rec.savedAt; }
  }
  global.TableCalibration = { KEY: KEY, load: load, save: save, clear: clear, shift: shift, moved: moved, when: when };
})(window);
