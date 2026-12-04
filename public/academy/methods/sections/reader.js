'use strict';

const reader = document.querySelector('.prose');
const articles = [...reader.querySelectorAll('article')];
const toolbar = document.createElement('nav');
toolbar.className = 'reader-toolbar';
toolbar.setAttribute('aria-label','Перелистывание методик');
toolbar.innerHTML = '<button type="button" data-step="-1">← Назад</button><span role="status"></span><button type="button" data-step="1">Дальше →</button>';
const labels = {
  1:'Работа рукой после инсульта',2:'Поиск на доске после инсульта',3:'Внимание после травмы головы',
  4:'Паркинсон и тремор',5:'Детский церебральный паралич',6:'Память при рассеянном склерозе',
  7:'Управление переключателем',8:'Возрастные изменения памяти',9:'Незрячие и слабовидящие',
  10:'Глухие участники',11:'Слуховой аппарат или имплант',12:'Аутизм',13:'СДВГ'
};
const rail = document.createElement('nav');
rail.className = 'reader-rail';
rail.setAttribute('aria-label','Методики раздела');
const railTitle = document.createElement('p');
railTitle.textContent = 'Методики раздела';
rail.append(railTitle);
const links = articles.map((article,index) => {
  const number = Number(article.id.replace('program-',''));
  const link = document.createElement('a');
  link.href = '#' + article.id;
  const badge = document.createElement('span');
  badge.className = 'reader-number';
  badge.textContent = String(number).padStart(2,'0');
  const label = document.createElement('span');
  label.textContent = labels[number] || article.querySelector('h2').textContent;
  link.append(badge,label);
  link.addEventListener('click',event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(index);
  });
  rail.append(link);
  return link;
});
const counter = toolbar.querySelector('[role=status]');
const viewport = document.createElement('div');
viewport.className = 'reader-scroll';
viewport.tabIndex = 0;
viewport.setAttribute('role','region');
viewport.setAttribute('aria-label','Текст выбранной методики');
const toc = reader.querySelector('.toc');
if (toc) toc.hidden = true;
const layout = document.createElement('div');
layout.className = 'reader-layout';
const content = document.createElement('div');
content.className = 'reader-content';
if (articles.length > 1) {
  layout.append(rail);
  content.append(toolbar);
} else {
  layout.classList.add('reader-single');
}
content.append(viewport);
layout.append(content);
reader.insertBefore(layout,articles[0]);
articles.forEach(article => viewport.append(article));
reader.classList.add('reader');
let active = 0;
function render() {
  const match = articles.findIndex(article => article.id && '#' + article.id === location.hash);
  active = match < 0 ? 0 : match;
  articles.forEach((article,index) => {article.hidden = active !== index;});
  counter.textContent = (active + 1) + ' из ' + articles.length;
  links.forEach((link,index) => {
    if (index === active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  toolbar.querySelectorAll('button').forEach(button => {
    button.disabled = !articles[active + Number(button.dataset.step)];
  });
  viewport.scrollTop = 0;
}
function go(index) {
  const target = articles[index];
  if (!target?.id || index === active) return;
  history.pushState(null,'','#' + target.id);
  render();
  if (matchMedia('(max-width:739px)').matches) toolbar.scrollIntoView({block:'nearest'});
}
toolbar.querySelectorAll('button').forEach(button => button.addEventListener('click',() => go(active + Number(button.dataset.step))));
window.addEventListener('hashchange',render);
window.addEventListener('popstate',render);
document.addEventListener('keydown',event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.closest('input,textarea,select,.t,[contenteditable]')) return;
  const step = {ArrowLeft:-1,ArrowRight:1}[event.key];
  if (!step || !articles[active + step]) return;
  event.preventDefault();
  go(active + step);
});
let start;
viewport.addEventListener('touchstart',event => {
  const touch=event.touches[0];
  start=event.touches.length===1 && !event.target.closest('.t,a,button') ? [touch.clientX,touch.clientY] : null;
},{passive:true});
viewport.addEventListener('touchcancel',() => {start=null;});
viewport.addEventListener('touchend',event => {
  if (!start) return;
  const touch=event.changedTouches[0];
  const dx=touch.clientX-start[0], dy=touch.clientY-start[1];
  start=null;
  if (Math.abs(dx)>=55 && Math.abs(dx)>Math.abs(dy)*1.5) go(active+(dx<0?1:-1));
},{passive:true});
render();
