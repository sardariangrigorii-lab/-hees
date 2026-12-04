'use strict';

const rehabLinkCopy = {
  ru: ['Реабилитационные шахматы','Управление взглядом, подсказки голосом и адаптированные упражнения.','Открыть направления'],
  de: ['Schach und Rehabilitation','Blicksteuerung, Sprachausgabe und angepasste Übungen.','Angebote ansehen'],
  en: ['Chess and rehabilitation','Eye control, spoken cues and adapted exercises.','Explore available modes'],
  uk: ['Шахи та реабілітація','Керування поглядом, голосові підказки й адаптовані вправи.','Відкрити напрями'],
  he: ['שחמט ושיקום','שליטה במבט, הנחיות קוליות ותרגילים מותאמים.','לאפשרויות המשחק']
};
const renderRehabLink = () => {
  const copy = rehabLinkCopy[document.documentElement.lang] || rehabLinkCopy.ru;
  ['access-title','access-teaser','access-cta'].forEach((id,index) => {
    document.getElementById(id).textContent = copy[index];
  });
};
new MutationObserver(renderRehabLink).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
renderRehabLink();
