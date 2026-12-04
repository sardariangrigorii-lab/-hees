'use strict';

const options = [...document.querySelectorAll('.choice')];
const art = document.querySelector('.feature-art');
const title = document.querySelector('.feature h2');
const who = document.querySelector('.feature-who');
const what = document.querySelector('.feature-what');
const open = document.querySelector('.feature-link');
const panel = document.querySelector('.feature');

for (const option of options) {
  option.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    options.forEach(item => item.removeAttribute('aria-current'));
    option.setAttribute('aria-current', 'true');
    art.className = 'feature-art ' + option.dataset.art;
    title.textContent = option.querySelector('strong').textContent;
    who.textContent = option.querySelector('span').textContent;
    what.textContent = option.dataset.what;
    open.href = option.href;
    if (matchMedia('(max-width:700px)').matches) {
      panel.scrollIntoView({block:'nearest'});
    }
  });
}
