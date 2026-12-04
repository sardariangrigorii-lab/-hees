'use strict';
// Кнопка «Калибровка стола» в шапке главной академии: зелёная точка — стол откалиброван.
(function () {
  var L = {ru:'Калибровка стола', en:'Table calibration', de:'Tisch-Kalibrierung', uk:'Калібрування столу', he:'כיול השולחן'};
  var S = {ru:['откалиброван','нужна калибровка'], en:['calibrated','not calibrated'], de:['kalibriert','nicht kalibriert'], uk:['відкалібровано','потрібне калібрування'], he:['מכויל','לא מכויל']};
  var account = document.getElementById('account-entry');
  if (!account) return;
  var a = document.createElement('a');
  a.className = 'account-entry calib-entry'; a.href = 'calibration/'; a.id = 'calib-entry';
  a.innerHTML = '<span class="calib-dot" aria-hidden="true"></span><span class="calib-label"></span>';
  account.before(a);
  var st = document.createElement('style');
  st.textContent = '.calib-dot{width:10px;height:10px;border-radius:50%;background:#ffcd90;flex:none}.calib-entry.ok .calib-dot{background:#7fd8a8}';
  document.head.append(st);
  function render() {
    var lang = L[document.documentElement.lang] ? document.documentElement.lang : 'ru';
    var ok = !!TableCalibration.load();
    a.classList.toggle('ok', ok);
    a.querySelector('.calib-label').textContent = L[lang];
    a.setAttribute('aria-label', L[lang] + ': ' + S[lang][ok ? 0 : 1]);
    a.title = S[lang][ok ? 0 : 1];
  }
  new MutationObserver(render).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});
  window.addEventListener('pageshow', render);
  render();
})();
