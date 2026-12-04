'use strict';

const translations = {
  ru: ['Шахматная академия', 'Чем займёмся сегодня?', 'Язык',
    ['Обучение', 'Освой правила и развивай игру урок за уроком.', 'Открыть уроки'],
    ['Играть с ботом', 'Выбери уровень соперника и сыграй партию.', 'Играть'],
    ['Тренажёр', 'Решай задачи и отрабатывай тактику, дебюты и эндшпиль.', 'Выбрать упражнение'],
    ['Партии и разбор', 'Разбери свои партии или попробуй найти ход чемпиона.', 'Открыть партии']],
  de: ['Schachakademie', 'Was möchtest du heute machen?', 'Sprache',
    ['Schach lernen', 'Lerne die Regeln und verbessere dein Spiel Schritt für Schritt.', 'Lektionen öffnen'],
    ['Gegen den Bot spielen', 'Wähle die Spielstärke und starte eine Partie.', 'Partie starten'],
    ['Training', 'Löse Aufgaben zu Taktik, Eröffnung und Endspiel.', 'Übung wählen'],
    ['Partien und Analyse', 'Analysiere eigene Partien oder finde die Züge der Meister.', 'Partien öffnen']],
  en: ['Chess Academy', 'What would you like to do today?', 'Language',
    ['Learn chess', 'Learn the rules and build your skills one lesson at a time.', 'Open lessons'],
    ['Play the bot', 'Choose your opponent’s strength and start a game.', 'Start a game'],
    ['Practice', 'Solve puzzles and practise tactics, openings and endgames.', 'Choose an exercise'],
    ['Games and analysis', 'Review your games or try to find a champion’s move.', 'Open games']],
  uk: ['Шахова академія', 'Чим займемося сьогодні?', 'Мова',
    ['Навчання', 'Опануй правила й удосконалюй гру від уроку до уроку.', 'Відкрити уроки'],
    ['Грати з ботом', 'Вибери рівень суперника й зіграй партію.', 'Почати партію'],
    ['Тренажер', 'Розв’язуй задачі й відпрацьовуй тактику, дебюти та ендшпіль.', 'Вибрати вправу'],
    ['Партії та аналіз', 'Проаналізуй свої партії або спробуй знайти хід чемпіона.', 'Відкрити партії']],
  he: ['אקדמיית השחמט', 'מה בא לך לעשות היום?', 'שפה',
    ['ללמוד שחמט', 'לומדים את הכללים ומשפרים את המשחק משיעור לשיעור.', 'לפתיחת השיעורים'],
    ['לשחק נגד הבוט', 'בוחרים את רמת היריב ומתחילים משחק.', 'להתחלת משחק'],
    ['אימון', 'פותרים תרגילים ומתרגלים טקטיקה, פתיחות וסיומים.', 'לבחירת תרגיל'],
    ['משחקים וניתוח', 'מנתחים משחקים ששיחקתם או מנסים למצוא את המהלך של האלוף.', 'לפתיחת המשחקים']]
};

const buttons = [...document.querySelectorAll('button[data-lang]')];
const cards = [...document.querySelectorAll('.card')];

function setLanguage(language) {
  const [brand, heading, languageLabel, ...labels] = translations[language];
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr';
  document.title = brand;
  document.getElementById('brand').textContent = brand;
  document.getElementById('heading').textContent = heading;
  document.getElementById('languages').setAttribute('aria-label', languageLabel);
  buttons.forEach(button => button.setAttribute('aria-pressed', button.dataset.lang === language));
  cards.forEach((card, index) => {
    card.querySelectorAll('h2, p, .cta').forEach((element, item) => {
      element.textContent = labels[index][item];
    });
  });
  try { localStorage.setItem('chess-academy-start-language', language); } catch {}
}

let language = 'ru';
try {
  const savedLanguage = localStorage.getItem('chess-academy-start-language');
  if (Object.hasOwn(translations, savedLanguage)) language = savedLanguage;
} catch {}
buttons.forEach(button => button.addEventListener('click', () => setLanguage(button.dataset.lang)));
setLanguage(language);
