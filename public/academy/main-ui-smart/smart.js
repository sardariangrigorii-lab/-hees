'use strict';

const smartCopy = {
  ru: ['Смарт-шахматы с искусственным интеллектом','От первых ходов до мастерской игры. Осваивайте шахматы шаг за шагом, закрепляйте изученное в упражнениях и партиях. ИИ поможет разобрать ошибки и понять, над чем работать дальше.'],
  de: ['Smart-Schach mit künstlicher Intelligenz','Von den ersten Zügen bis zum meisterhaften Spiel. Lerne Schach Schritt für Schritt, festige dein Wissen mit Übungen und Partien. Die KI hilft dir, Fehler zu analysieren und gezielt weiterzulernen.'],
  en: ['Smart chess with artificial intelligence','From your first moves to advanced play. Learn step by step and build on each lesson with exercises and games. AI helps you analyse mistakes and see what to work on next.'],
  uk: ['Смарт-шахи зі штучним інтелектом','Від перших ходів до майстерної гри. Вивчайте шахи крок за кроком, закріплюйте вивчене у вправах і партіях. ШІ допоможе розібрати помилки й зрозуміти, над чим працювати далі.'],
  he: ['שחמט חכם עם בינה מלאכותית','מהמהלכים הראשונים ועד למשחק ברמה גבוהה. לומדים צעד אחר צעד ומתרגלים במשימות ובמשחקים. הבינה המלאכותית עוזרת לנתח טעויות ולהבין מה כדאי לתרגל בהמשך.']
};
function renderSmartCopy() {
  const [title, body] = smartCopy[document.documentElement.lang] || smartCopy.ru;
  document.getElementById('smart-title').textContent = title;
  document.getElementById('smart-copy').textContent = body;
}
new MutationObserver(renderSmartCopy).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
renderSmartCopy();
