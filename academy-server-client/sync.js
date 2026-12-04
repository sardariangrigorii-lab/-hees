// Данные админки живут на сервере (api/). Этот файл грузится первым:
// 1) по токену входа скачивает нужные ключи в localStorage (страницы читают как раньше);
// 2) каждую запись этих ключей сразу отправляет на сервер.
// Нет связи при загрузке → режим «только чтение» (ничего не отправляем, чтобы пустые данные не затёрли сервер).
// <script src="sync.js" data-auth> — страница только для вошедших: без токена уводит на вход.
(function(){
  var me=document.currentScript,TOK='',RO=false;try{TOK=sessionStorage.getItem('chess-tok')||''}catch(e){}
  var DATA=/^chess-(zaly|owners|family-.+)$/,orig=Storage.prototype.setItem;
  var L=(function(){try{return localStorage.getItem('chess-lang')||'ru'}catch(e){return 'ru'}})(),I=['ru','uk','en','de','he'].indexOf(L);if(I<0)I=0;
  function m(s){return s.split('|')[I]||s.split('|')[0]}
  var MSG={ro:'Нет связи с сервером — изменения сейчас не сохраняются. Обновите страницу позже.|Немає зв’язку із сервером — зміни зараз не зберігаються. Оновіть сторінку пізніше.|No connection to the server — changes are not being saved. Reload the page later.|Keine Verbindung zum Server — Änderungen werden nicht gespeichert. Seite später neu laden.|אין חיבור לשרת — השינויים לא נשמרים כרגע. רעננו את הדף מאוחר יותר.',
    net:'Не сохранено: нет связи с сервером. Повторите действие.|Не збережено: немає зв’язку із сервером. Повторіть дію.|Not saved: no connection to the server. Please repeat.|Nicht gespeichert: keine Verbindung zum Server. Bitte wiederholen.|לא נשמר: אין חיבור לשרת. חזרו על הפעולה.',
    auth:'Сессия закончилась — войдите снова.|Сесія закінчилася — увійдіть знову.|Session expired — please sign in again.|Sitzung abgelaufen — bitte neu anmelden.|תם תוקף ההתחברות — היכנסו שוב.',
    limit:'Сервер не принял: достигнут лимит залов. Данные обновлены.|Сервер не прийняв: досягнуто ліміту залів. Дані оновлено.|Not accepted: hall limit reached. Data reloaded.|Nicht angenommen: Club-Limit erreicht. Daten neu geladen.|לא התקבל: הגעתם למגבלת המועדונים. הנתונים רועננו.',
    acc_taken:'Логин {l} уже занят в другом клубе. Создайте вход заново.|Логін {l} уже зайнятий в іншому клубі. Створіть вхід заново.|Login {l} is already used in another club. Create the login again.|Login {l} wird schon in einem anderen Club verwendet. Zugang neu anlegen.|שם המשתמש {l} כבר בשימוש במועדון אחר. צרו כניסה מחדש.',
    big:'Слишком много данных для одной записи.|Забагато даних для одного запису.|Too much data for one save.|Zu viele Daten für eine Speicherung.|יותר מדי נתונים לשמירה אחת.',
    stale:'Этот зал только что изменили на другом устройстве. Данные обновлены — повторите действие.|Цей зал щойно змінили на іншому пристрої. Дані оновлено — повторіть дію.|This club was just changed on another device. Data reloaded — please repeat.|Dieser Club wurde gerade auf einem anderen Gerät geändert. Daten neu geladen — bitte wiederholen.|המועדון שונה הרגע במכשיר אחר. הנתונים רועננו — חזרו על הפעולה.',
    deny:'Сервер не принял изменение (нет прав). Данные обновлены.|Сервер не прийняв зміну (немає прав). Дані оновлено.|The server rejected the change (no rights). Data reloaded.|Der Server hat die Änderung abgelehnt (keine Rechte). Daten neu geladen.|השרת דחה את השינוי (אין הרשאה). הנתונים רועננו.'};
  window.apiTok=function(){return TOK};
  window.api=function(method,path,body){var x=new XMLHttpRequest();x.open(method,'api/'+path,false);x.setRequestHeader('Content-Type','application/json');if(TOK)x.setRequestHeader('x-tok',TOK);
    try{x.send(body?JSON.stringify(body):null)}catch(e){return {status:0,data:null}}var d=null;try{d=JSON.parse(x.responseText)}catch(e){}return {status:x.status,data:d}};
  function banner(t){var b=document.createElement('div');b.textContent=t;b.style.cssText='position:fixed;left:0;right:0;top:0;z-index:99;background:#8A5A2B;color:#fff;font:500 14px Rubik,Arial;padding:8px 14px;text-align:center';
    (document.body?document.body.appendChild(b):addEventListener('DOMContentLoaded',function(){document.body.appendChild(b)}))}
  // Перенос: залы, заведённые раньше только в этом браузере (до сервера). Копии с сервера (метка chess-srv) — не старые залы.
  // Старые залы сохраняем под chess-zaly-legacy (его не трогает очистка) и переносим, когда войдёт владелец.
  try{if(!localStorage.getItem('chess-srv')&&!localStorage.getItem('chess-migrated')){var oz=localStorage.getItem('chess-zaly');if(oz&&oz!='[]')orig.call(localStorage,'chess-zaly-legacy',oz)}}catch(e){}
  var OLD=null;try{if(!localStorage.getItem('chess-migrated')){var lz=JSON.parse(localStorage.getItem('chess-zaly-legacy')||'null');if(Array.isArray(lz)&&lz.length)OLD=lz}}catch(e){}
  // чужие и устаревшие копии из браузера убираем
  // (без входа не трогаем: старые залы этого браузера дождутся входа владельца и переедут на сервер)
  if(TOK)for(var i=localStorage.length-1;i>=0;i--){var k=localStorage.key(i);if(DATA.test(k))localStorage.removeItem(k)}
  var keys=['chess-zaly','chess-owners'];try{var fid=sessionStorage.getItem('chess-fam-id');if(fid)keys.push('chess-family-'+fid)}catch(e){}
  // VER — версия каждого зала с сервера; подставляется при записи, чтобы сервер видел правку поверх чужой (другое устройство)
  var VER=[];
  function pull(){var r=api('GET','kv?keys='+keys.join(','));if(r.status==200&&r.data){for(var key in r.data)orig.call(localStorage,key,JSON.stringify(r.data[key]));
    if(r.data['chess-zaly'])VER=r.data['chess-zaly'].map(function(h){return h&&!h._hidden?(h._v||0):null});
    if(r.data['chess-owners']){OVER={};r.data['chess-owners'].forEach(function(o){if(o&&!o._hidden)OVER[o.id]=o._v||0})}
    try{orig.call(localStorage,'chess-srv','1')}catch(e){}return 200}return r.status}
  var OVER={};
  if(TOK){var st=pull();
    if(st==401){TOK='';try{sessionStorage.removeItem('chess-tok')}catch(e){}}
    else if(st!=200){RO=true;banner(m(MSG.ro))}}
  if(TOK&&!RO&&OLD){var oid='';try{oid=sessionStorage.getItem('chess-owner')||''}catch(e){}
    if(oid){var cur=[];try{cur=JSON.parse(localStorage.getItem('chess-zaly')||'[]')}catch(e){}
      var mine=OLD.filter(function(h){return h&&!h._hidden&&(h.owner||'o1')==oid&&!cur.some(function(c){return c&&!c._hidden&&c.name==h.name&&c.city==h.city})});
      if(mine.length){var val=cur.concat(mine.map(function(h){var c=JSON.parse(JSON.stringify(h));delete c._v;c._new=1;return c}));
        var r0=api('PUT','kv',{key:'chess-zaly',val:val});if(r0.status==200){pull();try{orig.call(localStorage,'chess-migrated','1');localStorage.removeItem('chess-zaly-legacy')}catch(e){}}}
      else{try{orig.call(localStorage,'chess-migrated','1');localStorage.removeItem('chess-zaly-legacy')}catch(e){}}}}
  if(me&&me.hasAttribute('data-auth')&&!TOK){location.replace('./');return}
  Storage.prototype.setItem=function(k,v){orig.call(this,k,v);if(this!==localStorage||!DATA.test(k)||!TOK||RO)return;var val;try{val=JSON.parse(v)}catch(e){return}
    if(k=='chess-owners'&&Array.isArray(val))val.forEach(function(o){if(o&&!o._hidden&&OVER[o.id]!=null)o._v=OVER[o.id]});
    if(k=='chess-zaly'&&Array.isArray(val))val.forEach(function(h,i){if(h&&!h._hidden){if(VER[i]!=null)h._v=VER[i];else h._new=1}});
    var r=api('PUT','kv',{key:k,val:val}),d=r.data||{};
    if(r.status==200){if(d.vers)VER=d.vers;if(d.overs)d.overs.forEach(function(x){OVER[x[0]]=x[1]});if(d.moved){pull();location.reload()}return}
    if(r.status==401){alert(m(MSG.auth));location.replace('./');return}
    if(r.status==0||r.status>=500){alert(m(MSG.net));return}
    if(r.status==413){alert(m(MSG.big));return}
    alert(m(MSG[d.err]||MSG.deny).replace('{l}',d.l||''));pull();location.reload()};
})();
