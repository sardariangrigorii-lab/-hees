// Ядро робота-доски (этап 2): геометрия, план расстановки, маршруты, G-code, оценка времени.
// Один код для симулятора (robot.html), пульта (Web Serial) и потом планшета. Форматы — FORMATY.md, план — SINHRON.md §2.
// Числа скоростей и пауз — ОЦЕНКА до замеров на железе (этап 3).
var ROBOT=(function(){
  var FILES='abcdefgh';
  var PRESET={
    proto:{P:30,cols:[-1,8],travel:[330,330],F:{empty:9000,carry:4800},grab:150,drop:100,label:'Прототип: клетка 30 мм, склад 1×8 с каждой стороны (16)'},
    prod:{P:50,cols:[-2,-1,8,9],travel:[600,380],F:{empty:9000,carry:4800},grab:150,drop:100,label:'Продукт: клетка 50 мм, склад 2×8 с каждой стороны (32)'}
  };
  // калибровка: магнит под a1, h1, a8 → X,Y машины (мм). По умолчанию — без поворота, a1 в (cx0, cy0).
  function calib(cfg,pts){
    var P=cfg.P;pts=pts||{a1:[ (cfg.cols[0]<-1?2:1)*P+P/2, P/2 ],h1:null,a8:null};
    var a1=pts.a1,h1=pts.h1||[a1[0]+7*P,a1[1]],a8=pts.a8||[a1[0],a1[1]+7*P];
    // аффинное: [X;Y]=a1 + A·[u-P/2; v-P/2], столбцы A — шаг по файлу и по ряду
    var ax=[(h1[0]-a1[0])/(7*P),(h1[1]-a1[1])/(7*P)],ay=[(a8[0]-a1[0])/(7*P),(a8[1]-a1[1])/(7*P)];
    return function(u,v){var du=u-P/2,dv=v-P/2;return [a1[0]+ax[0]*du+ay[0]*dv,a1[1]+ax[1]*du+ay[1]*dv]}
  }
  // ячейка сетки: c (−2..9), r (0..7). Клетка поля "e4" ↔ {c:4,r:3}; гнездо склада "L3"/"R12".
  function sq2cr(s){return {c:FILES.indexOf(s[0]),r:+s[1]-1}}
  function cr2sq(c,r){return c>=0&&c<8?FILES[c]+(r+1):null}
  function slots(cfg){ // порядок заполнения: сначала дальние столбцы, ближний остаётся коридором
    var L=[],R=[];cfg.cols.filter(function(c){return c<0}).sort(function(a,b){return a-b}).forEach(function(c){for(var r=0;r<8;r++)L.push({c:c,r:r,id:'L'+(L.length+1)})});
    cfg.cols.filter(function(c){return c>7}).sort(function(a,b){return b-a}).forEach(function(c){for(var r=0;r<8;r++)R.push({c:c,r:r,id:'R'+(R.length+1)})});
    return {L:L,R:R};
  }
  function key(c,r){return c+','+r}
  function parseFen(fen){var b={},rows=fen.split(' ')[0].split('/');rows.forEach(function(row,i){var c=0;for(var j=0;j<row.length;j++){var ch=row[j];if(/\d/.test(ch))c+=+ch;else{b[FILES[c]+(8-i)]=ch;c++}}});return b}
  // состояние: occ[key(c,r)] = фигура (поле и склад вместе)
  function stateFromFen(fen){var occ={},b=parseFen(fen);for(var s in b){var p=sq2cr(s);occ[key(p.c,p.r)]=b[s]}return occ}
  var START='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  // --- маршрут: прямо, если клетки по пути пусты; иначе по линиям между клетками (u=k·P, v=k·P)
  function route(cfg,occ,a,b){
    var P=cfg.P,ca=[(a.c+.5)*P,(a.r+.5)*P],cb=[(b.c+.5)*P,(b.r+.5)*P];
    var dc=b.c-a.c,dr=b.r-a.r;
    if(dc==0||dr==0||Math.abs(dc)==Math.abs(dr)){var n=Math.max(Math.abs(dc),Math.abs(dr)),sc=Math.sign(dc),sr=Math.sign(dr),free=true;
      for(var i=1;i<n;i++)if(occ[key(a.c+sc*i,a.r+sr*i)])free=false;
      if(free)return {pts:[ca,cb],kind:'direct'}}
    // угол клетки A в сторону B, по горизонтальной линии, затем по вертикальной, в угол клетки B, в центр B
    var maxV=Math.min(8*P,cfg.travel[1]-0),minV=0;  // внешние линии v=0 и v=8P могут быть недоступны (ход Y)
    var reachEdge=cfg.travel[1]>=8*P+P; // оценка: нужен запас ≥ P/2 с каждой стороны
    function corner(cell,toward){var u=(cell.c+(toward[0]>=0?1:0))*P,v=(cell.r+(toward[1]>=0?1:0))*P;
      if(!reachEdge){if(v<=0)v=P;if(v>=8*P)v=7*P}return [u,v]}
    var k1=corner(a,[dc,dr]),k2=corner(b,[-dc,-dr]);
    var pts=[ca,k1,[k2[0],k1[1]],k2,cb].filter(function(p,i,a){return !i||p[0]!=a[i-1][0]||p[1]!=a[i-1][1]});
    return {pts:pts,kind:'lines'};
  }
  function dist(pts){var d=0;for(var i=1;i<pts.length;i++)d+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);return d}
  // --- план: из occ (текущее) в target (поле: клетка→фигура). Возвращает список переносов {from,to,piece,why}
  function plan(cfg,occ0,targetFen){
    var occ=Object.assign({},occ0),tgt=stateFromFen(targetFen),S=slots(cfg),moves=[],guard=0;
    var storage=S.L.concat(S.R);
    function isField(k){var c=+k.split(',')[0];return c>=0&&c<8}
    function freeSlot(piece){ // белые — налево, чёрные — направо (предложение); если сторона полна — любая
      var side=piece===piece.toUpperCase()?S.L:S.R,other=side===S.L?S.R:S.L;
      for(var i=0;i<side.length;i++)if(!occ[key(side[i].c,side[i].r)])return side[i];
      for(i=0;i<other.length;i++)if(!occ[key(other[i].c,other[i].r)])return other[i];return null}
    function cell(k){var p=k.split(',');return {c:+p[0],r:+p[1]}}
    function doMove(fk,tk,why){var a=cell(fk),b=cell(tk),rt=route(cfg,occ,a,b),p=occ[fk];delete occ[fk];occ[tk]=p;
      moves.push({from:a,to:b,piece:p,why:why,pts:rt.pts,kind:rt.kind,mm:dist(rt.pts)})}
    function wrongAt(k){return occ[k]&&isField(k)&&occ[k]!==tgt[k]}
    while(guard++<500){
      var progress=false;
      // 1) пустая нужная клетка: взять такую фигуру — с поля (где она лишняя) или из склада
      for(var tk in tgt){if(occ[tk])continue;var want=tgt[tk],src=null;
        for(var k in occ)if(occ[k]===want&&isField(k)&&occ[k]!==tgt[k]){src=k;break}
        if(!src)for(k in occ)if(occ[k]===want&&!isField(k)){src=k;break}
        if(src){doMove(src,tk,isField(src)?'переставить':'из склада');progress=true}}
      if(progress)continue;
      // 2) нужная клетка занята чужой фигурой — увезти её (в её нужную пустую клетку или в склад)
      var blk=null;for(tk in tgt)if(wrongAt(tk)){blk=tk;break}
      if(blk){var p=occ[blk],dest=null;for(tk in tgt)if(!occ[tk]&&tgt[tk]===p){dest=tk;break}
        if(!dest){var sl=freeSlot(p);if(sl)dest=key(sl.c,sl.r)}
        if(!dest){for(var c=0;c<8&&!dest;c++)for(var r=0;r<8&&!dest;r++){var kk=key(c,r);if(!occ[kk]&&!tgt[kk])dest=kk}} // временная стоянка
        if(!dest)return {ok:false,err:'нет места: склад полон',moves:moves,occ:occ};
        doMove(blk,dest,'освободить');continue}
      // 3) лишние фигуры на поле — в склад
      var ex=null;for(k in occ)if(isField(k)&&!tgt[k]){ex=k;break}
      if(ex){var sl2=freeSlot(occ[ex]);if(!sl2)return {ok:false,err:'склад полон: нельзя убрать '+occ[ex],moves:moves,occ:occ};doMove(ex,key(sl2.c,sl2.r),'в склад');continue}
      break}
    for(tk in tgt)if(occ[tk]!==tgt[tk])return {ok:false,err:'нет фигуры '+tgt[tk]+' для '+cr2sq(cell(tk).c,cell(tk).r)+' (нет в комплекте/складе)',moves:moves,occ:occ};
    return {ok:true,moves:moves,occ:occ};
  }
  // ход по UCI (взятие → сначала битая в склад; превращение — пешку в склад, фигуру из склада)
  function uciMove(cfg,occ0,uci){
    var occ=Object.assign({},occ0),S=slots(cfg),out=[],a=sq2cr(uci.slice(0,2)),b=sq2cr(uci.slice(2,4)),ka=key(a.c,a.r),kb=key(b.c,b.r),p=occ[ka];
    if(!p)return {ok:false,err:'нет фигуры на '+uci.slice(0,2)};
    function mv(fk,tk,why){var f=fk.split(','),t=tk.split(','),A={c:+f[0],r:+f[1]},B={c:+t[0],r:+t[1]},rt=route(cfg,occ,A,B),q=occ[fk];delete occ[fk];occ[tk]=q;out.push({from:A,to:B,piece:q,why:why,pts:rt.pts,kind:rt.kind,mm:dist(rt.pts)})}
    function slotFor(q){var side=q===q.toUpperCase()?S.L:S.R,all=side.concat(side===S.L?S.R:S.L);for(var i=0;i<all.length;i++)if(!occ[key(all[i].c,all[i].r)])return key(all[i].c,all[i].r);return null}
    if(occ[kb]){var s=slotFor(occ[kb]);if(!s)return {ok:false,err:'склад полон'};mv(kb,s,'битая в склад')}
    if(p.toLowerCase()=='p'&&a.c!=b.c&&!occ0[kb]){var ep=key(b.c,a.r);if(occ[ep]){var s2=slotFor(occ[ep]);if(!s2)return {ok:false,err:'склад полон'};mv(ep,s2,'взятие на проходе')}}
    if(p.toLowerCase()=='k'&&Math.abs(b.c-a.c)==2){var rc=b.c>a.c?7:0,rt2=b.c>a.c?5:3;mv(ka,kb,'рокировка: король');mv(key(rc,a.r),key(rt2,a.r),'рокировка: ладья');return {ok:true,moves:out,occ:occ}}
    // превращение: запасную фигуру ищем ДО хода — иначе пешка уедет в склад, а поле останется пустым
    var want=uci.length==5?(p===p.toUpperCase()?uci[4].toUpperCase():uci[4]):null,src=null;
    if(want){for(var k in occ){var cc=+k.split(',')[0];if(occ[k]===want&&(cc<0||cc>7)){src=k;break}}if(!src)return {ok:false,err:'нет запасной фигуры '+want+' в складе',moves:out,occ:occ}}
    mv(ka,kb,'ход');
    if(want){var sp=slotFor(occ[kb]);if(!sp)return {ok:false,err:'склад полон'};mv(kb,sp,'превращение: пешку в склад');mv(src,kb,'превращение: фигуру из склада')}
    return {ok:true,moves:out,occ:occ};
  }
  // G-code для списка переносов (Marlin, прототип). Возвращает строки.
  function gcode(cfg,moves,cal){cal=cal||calib(cfg);var g=['G90'],F=cfg.F;
    function xy(p){var m=cal(p[0],p[1]);return 'X'+m[0].toFixed(1)+' Y'+m[1].toFixed(1)}
    moves.forEach(function(m){g.push('; '+m.piece+' '+lbl(m.from)+'→'+lbl(m.to)+' ('+m.why+')');
      g.push('G1 '+xy(m.pts[0])+' F'+F.empty,'M400','M106 S255','G4 P'+cfg.grab);
      for(var i=1;i<m.pts.length;i++)g.push('G1 '+xy(m.pts[i])+' F'+F.carry);
      g.push('M400','M107','G4 P'+cfg.drop)});
    g.push('M400');return g}
  function lbl(x){return x.c<0?'L'+((x.c==-1?0:8)+x.r+1):x.c>7?'R'+((x.c==8?0:8)+x.r+1):cr2sq(x.c,x.r)}
  // время: подъезд пустым к началу + перенос с фигурой + захват/отпускание (ОЦЕНКА)
  function timeOf(cfg,moves,startXY){var t=0,cur=startXY||[0,0],F=cfg.F;
    moves.forEach(function(m){t+=Math.hypot(m.pts[0][0]-cur[0],m.pts[0][1]-cur[1])/(F.empty/60)+m.mm/(F.carry/60)+(cfg.grab+cfg.drop)/1000+0.2;cur=m.pts[m.pts.length-1]});
    return t}
  // следующая задача: из окна ±win рейтинга к текущей — та, что ближе всего к позиции на доске (меньше клеток менять).
  // Так время расстановки падает примерно вдвое (оценка на симуляторе 09.11). items — [{fen,r,…}], used — Set индексов.
  function pickNext(occ,items,r,used,win){win=win||150;var best=-1,bd=1e9;
    items.forEach(function(it,i){if(used&&used.has(i)||Math.abs(it.r-r)>win)return;var t=stateFromFen(it.fen),d=0;
      for(var c=0;c<8;c++)for(var q=0;q<8;q++){var k=key(c,q);if((occ[k]||'')!==(t[k]||''))d++}if(d<bd){bd=d;best=i}});return best}
  // позиция на поле + остальной комплект (16+16) в складе, сколько поместится (прототип: 16 гнёзд — часть фигур вне доски)
  function withStorage(cfg,fen){var occ=stateFromFen(fen),S=slots(cfg),have={},full={K:1,Q:1,R:2,B:2,N:2,P:8};
    for(var k in occ)have[occ[k]]=(have[occ[k]]||0)+1;
    var rest=[];for(var t in full)['W','B'].forEach(function(col){var p=col=='W'?t:t.toLowerCase();for(var i=(have[p]||0);i<full[t];i++)rest.push(p)});
    rest.forEach(function(p){var side=p===p.toUpperCase()?S.L:S.R,all=side.concat(side===S.L?S.R:S.L);for(var i=0;i<all.length;i++){var kk=key(all[i].c,all[i].r);if(!occ[kk]){occ[kk]=p;return}}});
    return occ}
  // Практика за отведённое время (решение владельца 09.11: «ставить, пока решает»).
  // Доска одна: пока ученик думает над позицией на ней, переставлять её нельзя. Поэтому режим 'alt' — чередование:
  // задача на экране планшета (робот в это время ставит следующую на доске) → задача на доске → снова экран.
  // 'board' — все задачи на доске, ребёнок ждёт каждую расстановку. solve — время решения одной задачи (ОЦЕНКА).
  // Возвращает {n, onBoard, onScreen, wait} — сколько задач успели, сколько ждали робота (с).
  function practice(cfg,items,opt){opt=opt||{};var T=opt.sec||900,solve=opt.solve||40,mode=opt.mode||'alt';
    var o=withStorage(cfg,items[0].fen),used=new Set([0]),cur=items[0],t=0,n=0,nb=0,ns=0,wait=0;
    // первая задача стоит на доске заранее (её ставят во время объяснения темы) — решаем её
    if(solve>T)return {n:0,onBoard:0,onScreen:0,wait:0};t+=solve;n++;nb++;
    while(true){var i=pickNext(o,items,cur.r,used,150);if(i<0)break;var res=plan(cfg,o,items[i].fen);if(!res.ok)break;
      var setup=timeOf(cfg,res.moves),start=t;used.add(i);cur=items[i];o=res.occ;
      if(mode=='alt'){if(t+solve>T)break;t+=solve;n++;ns++}        // пока робот ставит — задача на экране
      var ready=start+setup;if(ready>t){wait+=ready-t;t=ready}       // ждём робота, если не успел
      if(t+solve>T)break;t+=solve;n++;nb++}
    return {n:n,onBoard:nb,onScreen:ns,wait:Math.round(wait)}}
  return {PRESET:PRESET,START:START,pickNext:pickNext,withStorage:withStorage,practice:practice,calib:calib,stateFromFen:stateFromFen,plan:plan,uciMove:uciMove,gcode:gcode,timeOf:timeOf,lbl:lbl,sq2cr:sq2cr,cr2sq:cr2sq,slots:slots,key:key};
})();
if(typeof module!=='undefined')module.exports=ROBOT;
