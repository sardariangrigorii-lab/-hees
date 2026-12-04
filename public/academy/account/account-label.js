'use strict';
const accountLabels={ru:'Личный кабинет',de:'Mein Konto',en:'My account',uk:'Особистий кабінет',he:'החשבון שלי'};
const refreshAccountLabel=()=>{document.querySelector('#account-label').textContent=accountLabels[document.documentElement.lang]||accountLabels.ru};
new MutationObserver(refreshAccountLabel).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
refreshAccountLabel();
