'use strict';
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(selected, focus = false) {
  tabs.forEach(tab => {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  });
  if (focus) selected.focus();
}
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const other = tabs.find(item => item !== tab);
    const target = {ArrowLeft:other,ArrowRight:other,Home:tabs[0],End:tabs[1]}[event.key];
    if (!target) return;
    event.preventDefault();
    selectTab(target,true);
  });
}
