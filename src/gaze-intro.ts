import { pieceArt } from './smartbots/pieces';
import type { Color, PieceSymbol } from 'chess.js';

// Static, deliberately separate from gaze targets. The example is a legal initial position.
const svg = (type: string, c: Color) => pieceArt(type as PieceSymbol,c);
function exampleBoard(): string {
  const ranks = ['rnbqkbnr','pppppppp','........','........','........','........','PPPPPPPP','RNBQKBNR'];
  const cells = ranks.flatMap((row,r)=>Array.from(row,(p,f)=>{
    const name='abcdefgh'[f]+(8-r);
    return '<span class="sample-square '+((f+r)%2?'walnut':'maple')+(name==='g1'?' source':name==='f3'?' destination':'')+'">'+
      (p==='.'?'':svg(p.toLowerCase(),p===p.toUpperCase()?'w':'b'))+'</span>';
  })).join('');
  return '<figure class="g-sample"><figcaption><span>ДЕМОНСТРАЦИЯ ХОДА</span><b>Ход белых</b></figcaption><div class="g-sample-frame" aria-hidden="true"><div class="g-ranks">87654321</div><div class="g-sample-board">'+cells+'</div><div class="g-files">abcdefgh</div></div><div class="g-sample-foot"><span>Конь</span><b>g1 <i>→</i> f3</b></div></figure>';
}
export function introduction(start:()=>void): HTMLElement {
  const page=document.createElement('main'); page.className='home gaze-intro';
  page.innerHTML='<div class="g-shell"><header class="g-mast"><a href="./academy/" class="g-brand"><span class="g-brand-mark" aria-hidden="true">'+svg('r','w')+'</span>Шахматная академия</a><a class="g-method" href="./academy/methods/sections/gaze.html">О режиме <span aria-hidden="true">↗</span></a></header>'+
    '<section class="g-feature" aria-labelledby="g-title"><div class="g-copy"><p class="g-kicker"><span></span>Доступные шахматы</p><h1 id="g-title">Шахматы<br><em>взглядом</em></h1><p class="g-lead">Рассмотрите позицию в своём темпе. Когда будете готовы ходить, выберите фигуру и поле взглядом. Ход появится на доске после подтверждения.</p>'+
    '<div class="g-actions"><button class="start-big" type="button">Настроить камеру <span aria-hidden="true">→</span></button><a href="?mouse=1">Играть без камеры</a></div><p class="g-private"><span aria-hidden="true">◈</span> Видео обрабатывается на вашем устройстве.</p></div>'+exampleBoard()+'</section>'+
    '<section class="g-steps" aria-label="Как начать партию">'+[
      ['01','Камера','Поставьте экран на уровне глаз. Свет лучше направить на лицо.'],
      ['02','Калибровка','Смотрите на точки, затем следите за светом по рамке.'],
      ['03','Партия','Выберите цвет. После старта можно взять паузу или изменить настройки.']
    ].map(([n,h,p])=>'<div><span class="g-num">'+n+'</span><div><h2>'+h+'</h2><p>'+p+'</p></div></div>').join('')+'</section><footer class="g-foot"><a href="./academy/">← В Академию</a><a href="./academy/gaze/?play=manual">Доска WebEyeTrack <span aria-hidden="true">↗</span></a></footer></div>';
  for(const s of Array.from(page.querySelectorAll('.g-ranks,.g-files'))){const chars=s.textContent!;s.replaceChildren(...Array.from(chars,c=>{const el=document.createElement('span');el.textContent=c;return el;}));}
  page.querySelector<HTMLButtonElement>('.start-big')!.onclick=start;
  return page;
}
