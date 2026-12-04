// Бот «как человек» (Maia, сети CSSLab, формат Lc0 → ONNX). Работает в браузере планшета без интернета (onnxruntime-web).
// Вход: история позиций партии (до 8, с точки зрения стороны, которая ходит), выход — вероятности легальных ходов; ход = самый вероятный.
(function (G) {
  var POL = null, IDX = null, SESS = {}, PIECES = 'pnbrqk';
  function sq(s) { return (s.charCodeAt(0) - 97) + (s.charCodeAt(1) - 49) * 8 }
  function flipU(u) { return u[0] + (9 - +u[1]) + u[2] + (9 - +u[3]) + u.slice(4) }
  // FEN → массив 64 клеток (a1=0) с символом фигуры или ''
  function board(fen) { var b = [], rows = fen.split(' ')[0].split('/'); for (var r = 0; r < 8; r++) { var f = 0; for (var i = 0; i < rows[r].length; i++) { var ch = rows[r][i];
    if (/\d/.test(ch)) f += +ch; else { b[(7 - r) * 8 + f] = ch; f++ } } } return b }
  function encode(fens) {          // fens[0] — текущая позиция, дальше — предыдущие
    var P = new Float32Array(112 * 64), cur = fens[0].split(' '), black = cur[1] == 'b', cast = cur[2], key = function (f) { return f.split(' ').slice(0, 4).join(' ') };
    for (var h = 0; h < 8 && h < fens.length; h++) { var b = board(fens[h]), base = h * 13 * 64, k = key(fens[h]);
      for (var s = 0; s < 64; s++) { var ch = b[s]; if (!ch) continue; var white = ch == ch.toUpperCase(), ours = white != black, t = PIECES.indexOf(ch.toLowerCase()),
        r = s >> 3, f = s & 7, ts = (black ? 7 - r : r) * 8 + f; P[base + (ours ? t : 6 + t) * 64 + ts] = 1 }
      for (var j = h + 1; j < fens.length; j++) if (key(fens[j]) == k) { P.fill(1, base + 12 * 64, base + 13 * 64); break } }
    var A = 104 * 64, fill = function (pl, v) { P.fill(v, A + pl * 64, A + pl * 64 + 64) };
    if (cast.indexOf(black ? 'q' : 'Q') >= 0) fill(0, 1); if (cast.indexOf(black ? 'k' : 'K') >= 0) fill(1, 1);
    if (cast.indexOf(black ? 'Q' : 'q') >= 0) fill(2, 1); if (cast.indexOf(black ? 'K' : 'k') >= 0) fill(3, 1);
    if (black) fill(4, 1); fill(5, +cur[4] || 0); fill(7, 1); return P }
  function nnIndex(u, black) { if (black) u = flipU(u); if (u.length == 5 && u[4] == 'n') u = u.slice(0, 4);
    return IDX[u] != null ? IDX[u] : null }
  // moves: [{uci, castle}] — легальные ходы; возвращает [{uci, p}] по убыванию
  async function probs(ort, model, fens, moves) {
    var s = SESS[model] || (SESS[model] = await ort.InferenceSession.create(model));
    var out = await s.run({ '/input/planes': new ort.Tensor('float32', encode(fens), [1, 112, 8, 8]) }), lg = out['/output/policy'].data, black = fens[0].split(' ')[1] == 'b';
    var L = moves.map(function (m) { var i = nnIndex(m.uci, black), j = m.castle ? nnIndex(m.castle, black) : null, v = i == null ? -1e9 : lg[i]; if (j != null && lg[j] > v) v = lg[j]; return { uci: m.uci, v: v } });
    var mx = Math.max.apply(null, L.map(function (x) { return x.v })), z = 0; L.forEach(function (x) { x.p = Math.exp(x.v - mx); z += x.p }); L.forEach(function (x) { x.p /= z; delete x.v });
    return L.sort(function (a, b) { return b.p - a.p }) }
  G.Maia = { warm: function (ort, model) { return SESS[model] ? Promise.resolve() : ort.InferenceSession.create(model).then(function (s) { SESS[model] = SESS[model] || s }) }, init: function (pol) { POL = pol; IDX = {}; pol.forEach(function (u, i) { IDX[u] = i }) }, probs: probs, encode: encode,
    // ходы chess.js 0.10.3 → вход для probs (рокировка: e1g1 и вариант «король берёт ладью» e1h1)
    movesOf: function (g) { return g.moves({ verbose: true }).map(function (m) { var u = m.from + m.to + (m.promotion || ''), c = null;
      if (m.flags.indexOf('k') >= 0) c = m.from + 'h' + m.from[1]; if (m.flags.indexOf('q') >= 0) c = m.from + 'a' + m.from[1]; return { uci: u, castle: c } }) },
    fensOf: function (g, Chess) { var c = new Chess(); c.load_pgn(g.pgn()); var f = [c.fen()]; for (var i = 0; i < 7 && c.undo(); i++) f.push(c.fen()); return f } };
})(typeof window != 'undefined' ? window : globalThis);
