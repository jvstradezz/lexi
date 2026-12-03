import {fsrs,createEmptyCard,generatorParameters} from './fsrs/index.mjs';
import seed, {dailySeed} from './words.js';
const $=s=>document.querySelector(s), app=$('#app');
const KEY='lexi-local-v1', DAY=86400000, labels=['','Не вспомнил','С трудом','Вспомнил','Легко'];
const modes={mix:'Смешанный',translate:'По переводу',cloze:'По контексту',recognize:'Английский → русский'};
const tips=[
 ['Сначала вспомни','Перед переворотом карточки ответь вслух или напечатай слово. Узнать слово и вспомнить его с нуля — не одно и то же.'],
 ['Запоминай сочетания','Вместо одного слова запомни короткое сочетание: не просто effort, а sustained effort.'],
 ['Придумай свой пример','Напиши одно короткое предложение про свою жизнь. Не пытайся зубрить пять примеров сразу.'],
 ['Проговори слово','Нажми «Озвучить», послушай ударение и повтори слово вместе с короткой фразой.'],
 ['Честно оцени ответ','«С трудом» означает, что ты всё-таки вспомнил. Если не вспомнил без подсказки, жми «Не вспомнил».'],
 ['Лучше понемногу','Сначала разгреби слова, которые пора повторить. Новых на сегодня хватит пяти.'],
 ['Смена направления','Попробуй вспомнить английское слово по русскому переводу, а не только узнать его при чтении.']
];
const days=['вс','пн','вт','ср','чт','пт','сб'];
const uid=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2);
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const local=(t=new Date())=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
const plus=(n,d=new Date())=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const dayIndex=()=>{const d=new Date();return Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/DAY)};
const nice=x=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'long'}).format(x);
const fresh=()=>({version:1,decks:[{id:'money',name:'Week 11 · Money'},{id:'nature',name:'Week 4 · Environment'},{id:'mine',name:'Мои слова'}],cards:seed.map(([word,meaning,stress,syn,example,cloze],i)=>({id:'s'+i,deck:i<6?'money':'nature',word,meaning,stress,syn,example,cloze,memory:null})),log:[],maxNew:5,retention:.9});
let db=fresh(), storageIssue='', storedRaw=null, corruptRaw=null;
try{
 storedRaw=localStorage.getItem(KEY);
 if(storedRaw!==null){
  try{const parsed=JSON.parse(storedRaw);if(!isBackup(parsed))throw Error();db=parsed;}
  catch{corruptRaw=storedRaw;storageIssue='Повреждённые данные не перезаписываются. Скачай исходный файл или восстанови исправную копию.';}
 }
}catch{storageIssue='Хранилище браузера недоступно. Скачивай копию, чтобы не потерять изменения.';}
let screen='home', deckFilter='all', search='', session=null, toastTimer, editId=null, lastHome='';
const dates=()=>Array.from({length:7},(_,i)=>plus(i-6));
function toast(s){$('#toast').textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',2900)}
function persist(data=db,restore=false){
 if(corruptRaw!==null&&!restore){toast('Изменения только в памяти. Скачай копию в «Прогрессе».');return false;}
 try{
  if(localStorage.getItem(KEY)!==storedRaw&&!restore){
   storageIssue='Хранилище обновилось в другой вкладке. Скачай копию этой сессии, затем обнови страницу.';
   toast('Изменения только в памяти. Скачай копию в «Прогрессе».');return false;
  }
  const raw=JSON.stringify(data);localStorage.setItem(KEY,raw);storedRaw=raw;corruptRaw=null;storageIssue='';return true;
 }catch{
  storageIssue='Не удалось сохранить данные на устройстве. Скачай копию перед выходом.';
  toast(restore?'Копия не восстановлена: хранилище недоступно.':'Изменения только в памяти. Скачай копию в «Прогрессе».');
  return false;
 }
}
const scheduler=()=>fsrs(generatorParameters({request_retention:db.retention,learning_steps:['1m','10m'],relearning_steps:['10m'],enable_fuzz:false}));
function memory(c,now){let m=c.memory;if(!m)return createEmptyCard(now);return {...m,due:new Date(m.due),last_review:m.last_review?new Date(m.last_review):undefined};}
const seenToday=()=>db.log.filter(x=>x.day===local());
const newRemaining=()=>Math.max(0,db.maxNew-seenToday().filter(x=>x.first).length);
const available=(d='all',now=Date.now(),reviewOnly=false)=>{const list=db.cards.filter(c=>d==='all'||d===c.deck);return [...list.filter(c=>c.memory&&Date.parse(c.memory.due)<=now).sort((a,b)=>Date.parse(a.memory.due)-Date.parse(b.memory.due)),...(reviewOnly?[]:list.filter(c=>!c.memory).slice(0,newRemaining()))];};
const nextDue=(d='all',now=Date.now())=>db.cards
 .filter(c=>(d==='all'||d===c.deck)&&c.memory&&Date.parse(c.memory.due)>now)
 .reduce((first,c)=>Math.min(first,Date.parse(c.memory.due)),Infinity);
const when=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(ms):'';
const streak=()=>{const set=new Set(db.log.map(x=>x.day));let i=set.has(local())?0:1,n=0;while(set.has(local(plus(-i++))))n++;return n};
const btn=(a,t,cl='',attrs='')=>'<button type="button" class="btn '+cl+'" data-act="'+a+'" '+attrs+'>'+t+'</button>';
const svg='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>';
const speakButton=(word)=>'<button class="icon" type="button" data-act="speak" data-word="'+e(word)+'" aria-label="Озвучить слово">'+svg+'</button>';
const head=(a,b,c)=>'<p class="eyebrow">'+a+'</p><h1>'+b+'</h1><p class="summary">'+c+'</p>';
function week(){return '<div class="week" aria-label="Последние семь дней">'+dates().map((d,i)=>'<div class="'+(i===6?'today ':'')+(db.log.some(x=>x.day===local(d))?'hit':'')+'"><small>'+days[d.getDay()]+'</small><b>'+d.getDate()+'</b></div>').join('')+'</div>'}
function details(c){return '<p class="trans">'+e(c.meaning)+'</p>'+(c.syn?'<p class="muted sub">Близкое слово: '+e(c.syn)+'</p>':'')+(c.example?'<p class="example" lang="en"><small lang="ru">В контексте</small>'+e(c.example)+'</p>':'');}
function dailyWord(){let i=((dayIndex()%dailySeed.length)+dailySeed.length)%dailySeed.length;let [word,meaning,stress,syn,example,cloze]=dailySeed[i];return {word,meaning,stress,syn,example,cloze};}
function home(){const c=dailyWord(),tip=tips[dayIndex()%tips.length],queue=available(),old=queue.filter(x=>x.memory).length,exists=db.cards.some(x=>normalize(x.word)===normalize(c.word)),due=when(nextDue());
 return head(nice(new Date())+' · английский','Твои слова<br>на сегодня','Несколько минут сейчас, чтобы вспомнить завтра.')+week()+
 '<section class="pane launch"><div><strong>'+(queue.length?queue.length+' к тренировке':'На сегодня всё')+'</strong><small>'+(queue.length?old+' повторить · '+(queue.length-old)+' новых':due?'Следующее повторение: '+due:db.cards.some(x=>!x.memory)?'Можно изменить лимит новых слов в «Прогрессе».':'Добавь слово в колоду, чтобы начать.')+'</small></div>'+
 (queue.length?btn('start','Начать','primary'):db.cards.length?btn('homepractice','Свободная практика'):btn('opendecks','Открыть колоды','primary'))+
 (old&&old<queue.length?'<div class="session-actions">'+btn('homeonly','Только повторение')+'</div>':'')+'</section>'+
 '<article class="glass section"><div class="row"><span class="tag">✦ Слово дня</span>'+speakButton(c.word)+'</div><h2 class="word" lang="en">'+e(c.word)+'</h2><small>'+e(c.stress)+'</small>'+details(c)+'<div class="dock">'+(exists?btn('finddaily','Найти в колодах'):btn('daily','В мои слова','primary'))+'</div></article>'+
 '<article class="pane section"><p class="eyebrow">Приём дня</p><h3>'+tip[0]+'</h3><p class="summary">'+tip[1]+'</p></article>'}
function start(id,mode='translate',kind='scheduled',subset){
 const practice=kind==='practice',only=kind==='only';
 const items=practice?db.cards.filter(c=>(id==='all'||c.deck===id)&&(!subset||subset.includes(c.id))):available(id,Date.now(),only);
 if(!items.length){toast(only?'Сейчас нет слов на повторение':'Здесь пока нет карточек для тренировки');return;}
 session={deck:id,queue:items.map(c=>c.id),total:items.length,done:0,show:false,typed:'',mode,practice,only,introduced:new Set(),misses:[],recalled:0,newCount:0,unsaved:false};
 route('review');
}
const active=()=>session&&db.cards.find(c=>c.id===session.queue[0]);
const previewNeeded=c=>c&&!session.practice&&!c.memory&&!session.introduced.has(c.id);
function modeFor(c){const m=session.mode==='mix'?(session.done%3===0?'translate':session.done%3===1?'cloze':'recognize'):session.mode;return m==='cloze'&&!c.cloze?'translate':m}
const delta=(due,t=Date.now())=>{let m=Math.max(1,Math.round((new Date(due).getTime()-t)/60000));return m<60?m+' мин':m<1440?Math.round(m/60)+' ч':Math.round(m/1440)+' д'};
const normalize=s=>s.toLowerCase().trim().replace(/[’‘]/g,"'").replace(/[.!?]+$/,'').replace(/\s+/g,' ');
function finished(){
 const due=when(nextDue(session.deck)), nowDue=available(session.deck,Date.now(),true).length;
 return head('Тренировка окончена','Готово','Пройдено карточек: '+session.done+(session.practice?' · интервалы не изменились':session.unsaved&&storageIssue?' · часть ответов только в памяти':' · интервалы обновлены'))+
 '<div class="pane section stack session-finish">'+(session.practice?'<p>Свободная практика не меняет расписание.</p>':
 '<div class="pair"><div><p class="stat">'+session.recalled+'</p><small>Вспомнил без подсказки</small></div><div><p class="stat">'+session.newCount+'</p><small>Новых слов попробовал</small></div></div>'+
 '<p class="summary">'+(nowDue?'Уже пора повторить: '+nowDue+'.':due?'Следующее повторение: '+due+'.':'Новых повторений пока нет.')+'</p>')+
 '<div class="cluster">'+btn('gohome','На сегодня','primary')+(!session.practice&&session.misses.length?btn('missed','Потренировать ошибки'):'')+'</div></div>';
}
function review(){
 if(!session)return home();const c=active();if(!c)return finished();
 const preview=previewNeeded(c);
 const top='<div class="row"><div><p class="eyebrow">'+(session.practice?'Свободная практика':session.only?'Только повторение':'Интервальное повторение')+'</p><h1 class="session-heading">Карточка '+(session.done+1)+' из '+session.total+'</h1></div>'+btn('exit','Выйти')+'</div>'+
 '<div class="bar" role="progressbar" aria-label="Прогресс сессии" aria-valuenow="'+session.done+'" aria-valuemax="'+session.total+'"><div style="width:'+100*session.done/session.total+'%"></div></div>';
 if(preview)return top+'<article class="glass review new-card"><div><div class="row"><span class="tag">Новое слово</span>'+speakButton(c.word)+'</div><h2 class="word" lang="en">'+e(c.word)+'</h2>'+(c.stress?'<small>'+e(c.stress)+'</small>':'')+details(c)+'</div>'+btn('learn',session.queue.length>1?'Запомнить':'Закрыть и вспомнить','primary wide')+'</article>'+
 '<p class="summary section">'+(session.queue.length>1?'Прочитай или послушай слово. Оно вернётся в этой тренировке, и тогда попробуешь вспомнить его сам.':'Прочитай или послушай слово. Затем закрой подсказку и попробуй воспроизвести его по памяти.')+'</p>';
 const m=modeFor(c),recognize=m==='recognize',q=recognize?c.word:m==='cloze'?c.cloze:c.meaning, t=new Date();
 const reveal=session.show?'<div id="recall-answer" tabindex="-1">'+(!recognize?'<h2 class="word" lang="en">'+e(c.word)+'</h2>':'')+(c.stress?'<small>'+e(c.stress)+'</small>':'')+details(c)+(session.typed?'<p class="example">'+(normalize(session.typed)===normalize(c.word)?'✓ Совпало':'Твой ответ: '+e(session.typed))+'</p>':'')+'</div>':'';
 let controls=session.show?(session.practice?btn('next','Следующая карточка','primary wide'):'<div class="ratings">'+[1,2,3,4].map(g=>btn('rate',labels[g]+'<small>'+delta(scheduler().next(memory(c,t),t,g).card.due,t.getTime())+'</small>','','data-grade="'+g+'"')).join('')+'</div>'):
 '<form id="answerForm" class="stack">'+(!recognize?'<label class="field"><span>Твой ответ (необязательно)</span><input id="typed" lang="en" type="text" maxlength="160" placeholder="Напиши по памяти" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>':'')+'<button class="btn primary wide" type="submit">Показать ответ</button></form>';
 return top+'<article class="glass review"><div><div class="row"><span class="tag">'+modes[m]+'</span>'+(session.show||recognize?speakButton(c.word):'')+'</div><p class="'+(session.show?'example':'word')+'" lang="'+(m==='translate'?'ru':'en')+'">'+e(q)+'</p>'+reveal+'</div>'+controls+'</article><p class="summary section rating-help">'+(session.show?(session.practice?'Сравни свой ответ с карточкой.':'Не ответил сам? Выбери «Не вспомнил». Ответил, но долго подбирал слово? «С трудом».'):'Попробуй вспомнить до того, как откроешь ответ.')+'</p>';
}
function options(sel){return db.decks.map(x=>'<option value="'+e(x.id)+'" '+(x.id===sel?'selected':'')+'>'+e(x.name)+'</option>').join('')}
const field=(name,title,value='',placeholder='',req=false)=>'<label class="field"><span>'+title+'</span><input name="'+name+'" value="'+e(value)+'" placeholder="'+e(placeholder)+'" maxlength="'+(name==='word'?100:260)+'" '+(req?'required':'')+'></label>';
function decks(){return head('Твой словарь','Колоды','Добавляй слова или переноси список из Quizlet.')+'<div class="cluster section">'+btn('add','+ Слово','primary')+btn('adddeck','+ Колода')+btn('import','Импорт')+'</div><div class="pane section stack"><label class="field"><span>Колода</span><select id="deckFilter"><option value="all">Все колоды</option>'+options(deckFilter)+'</select></label><label class="field"><span>Режим тренировки</span><select id="mode">'+Object.entries(modes).map(([v,n])=>'<option value="'+v+'" '+(v==='translate'?'selected':'')+'>'+n+'</option>').join('')+'</select></label><div class="cluster">'+btn('deckstart','По сроку','primary')+btn('deckonly','Только повторение')+btn('practice','Все слова')+'</div><small>«По сроку» включает новые слова. «Все слова» — практика без изменения интервалов.</small></div>'+
 '<div class="section"><label class="field"><span>Поиск по словам</span><input id="search" value="'+e(search)+'" type="search" placeholder="Например, yield"></label><p class="muted sub" id="matches"></p><div class="list" id="matches-list"></div></div>'}
function showMatches(){let target=$('#matches-list');if(!target)return;const data=db.cards.filter(c=>(deckFilter==='all'||c.deck===deckFilter)&&(!search||[c.word,c.meaning,c.example].some(x=>x?.toLowerCase().includes(search.toLowerCase()))));$('#matches').textContent=data.length+' карточек';target.innerHTML=data.map(c=>'<div class="pane row"><div><strong lang="en">'+e(c.word)+'</strong><p class="muted wrap">'+e(c.meaning)+'</p><small>'+(!c.memory?'Новая':Date.parse(c.memory.due)<=Date.now()?'Пора повторить':'Повтор через '+delta(c.memory.due))+'</small></div>'+btn('edit','Править','','data-id="'+e(c.id)+'"')+'</div>').join('')||'<p class="pane">Ничего не нашлось.</p>'}
function editor(){const c=db.cards.find(x=>x.id===editId)||{};return head('Твой словарь',editId?'Правка':'Новое слово','Перевод обязателен. Пример и ударение помогут вспомнить слово.')+'<form class="pane stack section" id="wordForm">'+field('word','Слово или фраза',c.word,'reliable',true)+field('meaning','Перевод',c.meaning,'надёжный',true)+'<label class="field"><span>Колода</span><select name="deck">'+options(c.deck||(deckFilter==='all'?'mine':deckFilter))+'</select></label>'+field('stress','Ударение или IPA',c.stress,'re-LI-a-ble')+field('syn','Синоним',c.syn,'dependable')+field('example','Пример',c.example,'She is a reliable friend.')+field('cloze','Отдельный пример с пропуском (необязательно)',c.cloze,'He needs a ___ partner.')+'<div class="cluster"><button type="submit" class="btn primary">Сохранить</button>'+btn('cancel','Отмена')+(editId?btn('remove','Удалить','danger'):'')+'</div></form>'}
function addDeck(){return head('Твой словарь','Новая колода','Например, «Пары», «Квизы» или «Слова из сериала».')+'<form class="pane stack section" id="deckForm">'+field('name','Название','','Week 12',true)+'<div class="cluster"><button type="submit" class="btn primary">Создать</button>'+btn('cancel','Отмена')+'</div></form>'}
function importer(){return head('Твой словарь','Импорт слов','Вставь текст из Quizlet или таблицы. Одна карточка на строку.')+'<form class="pane stack section" id="importForm"><label class="field"><span>Колода</span><select name="deck">'+options(deckFilter==='all'?'mine':deckFilter)+'</select></label><label class="field"><span>Разделитель между словом и переводом</span><select name="sep"><option value="auto">Авто: Tab, ; или запятая</option><option value="tab">Tab (Quizlet)</option><option value="semicolon">Точка с запятой</option><option value="comma">Запятая</option></select></label><label class="field"><span>Список слов</span><textarea name="words" maxlength="160000" placeholder="reliable&#9;надёжный&#10;yield&#9;давать результат" required></textarea></label><p><small>После перевода можно добавить через тот же разделитель ударение, синоним и пример. Дубликаты в той же колоде пропускаются.</small></p><div class="cluster"><button class="btn primary" type="submit">Добавить карточки</button>'+btn('cancel','Отмена')+'</div></form>'}
function stats(){const count=d=>db.log.filter(x=>x.day===local(d)).length,ds=dates(),top=Math.max(1,...ds.map(count));return head('Твой темп','Прогресс','Учитываются только ответы с интервальным повторением.')+'<div class="pair section"><div class="pane"><p class="stat">'+streak()+'</p><small>Дней подряд</small></div><div class="pane"><p class="stat">'+seenToday().length+'</p><small>Ответов сегодня</small></div></div><div class="pane section"><h3>Последние 7 дней</h3><div class="chart">'+ds.map(d=>'<div><small>'+count(d)+'</small><div class="col" style="height:'+Math.max(5,60*count(d)/top)+'px"></div><small>'+days[d.getDay()]+'</small></div>').join('')+'</div></div>'+
 '<div class="pane settings section stack"><h3>Настройки</h3><label class="field"><span>Новых слов в день</span><select id="maxNew">'+[0,3,5,8,10,15,20].map(v=>'<option '+(db.maxNew===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label class="field"><span>Целевая вероятность вспомнить</span><select id="retention">'+[.85,.9,.95].map(v=>'<option value="'+v+'" '+(db.retention===v?'selected':'')+'>'+Math.round(v*100)+'%</option>').join('')+'</select></label><small>90% по умолчанию. Выше цель — чаще повторения. Изменение действует при следующих ответах.</small><details><summary>Как это устроено</summary><p>FSRS подбирает дату следующего повторения по истории карточки. Вспоминай слово до ответа, затем оцени результат.</p><p><a href="https://doi.org/10.1126/science.1152408" target="_blank" rel="noopener">Исследование активного вспоминания</a> · <a href="https://open-spaced-repetition.github.io/ts-fsrs/guide/" target="_blank" rel="noopener">Документация FSRS</a></p></details><details><summary>Установить на iPhone</summary><p>Открой сайт в Safari. Нажми «Поделиться» → «На экран “Домой”» → «Добавить». Если пункт «Открывать как веб‑приложение» доступен, оставь его включённым.</p><p>Если уже начал учить в Safari, скачай копию, затем восстанови её в приложении: хранилища могут отличаться.</p></details><details><summary>Перенести слова и прогресс</summary><p>В старом LEXI открой «Прогресс» и нажми «Скачать копию». Открой эту версию и выбери «Восстановить» здесь. Подойдёт тот же JSON, повторно добавлять колоды не нужно.</p></details><p class="summary">Колоды и прогресс хранятся на этом устройстве, без аккаунта и синхронизации. Скачай резервную копию перед переносом или очисткой данных сайта.</p><div class="cluster">'+btn('backup','Скачать копию')+btn('restore','Восстановить')+(corruptRaw!==null?btn('backupraw','Скачать исходный файл'):'')+'</div><input class="hide" id="backupFile" type="file" accept=".json,application/json"></div>'}
function draw(){
 const fn={home,decks,stats,review,editor,adddeck:addDeck,import:importer}[screen]||home;
 app.innerHTML=(storageIssue?'<p class="pane storage-notice" role="status">'+e(storageIssue)+'</p>':'')+fn();
 document.querySelectorAll('nav button').forEach(b=>b.dataset.nav===(['editor','adddeck','import'].includes(screen)?'decks':screen)?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 if(screen==='decks')showMatches();if(screen==='home')lastHome=homeStamp();
}
function route(s){
 if(s!=='review')session=null;screen=s;draw();window.scrollTo(0,0);
 const heading=app.querySelector('h1');if(heading){heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});}
}
function addCard(c){db.cards.push({id:uid(),memory:null,...c});return persist();}
function autoCloze(example,word){if(!example)return '';const pos=example.toLowerCase().indexOf(word.toLowerCase());if(pos<0)return '';const left=example[pos-1]||'',right=example[pos+word.length]||'';return /[a-z]/i.test(left+right)?'':example.slice(0,pos)+'___'+example.slice(pos+word.length);}
function speak(word){if(!('speechSynthesis' in window)){toast('Озвучка не поддерживается браузером');return;}const utterance=new SpeechSynthesisUtterance(word);utterance.lang='en-US';utterance.rate=.86;utterance.onerror=(x)=>{if(!['interrupted','canceled'].includes(x.error))toast('Не удалось воспроизвести системный голос')};speechSynthesis.cancel();speechSynthesis.speak(utterance);}
const duplicate=(word,d,id)=>db.cards.some(c=>c.deck===d&&normalize(c.word)===normalize(word)&&c.id!==id);
const clean=x=>String(x??'').trim();
function parseLine(line,sep){if(sep==='\t')return line.split(sep);const arr=[];let s='',quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'&&(quoted||!s.trim())){if(quoted&&line[i+1]==='"'){s+='"';i++;}else quoted=!quoted;}else if(ch===sep&&!quoted){arr.push(s);s=''}else s+=ch;}arr.push(s);return arr;}
function backup(raw=false){let a=document.createElement('a');let url=URL.createObjectURL(new Blob([raw?corruptRaw:JSON.stringify(db,null,2)],{type:raw?'text/plain':'application/json'}));a.href=url;a.download='lexi-'+local()+(raw?'-source.txt':'.json');document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function isBackup(x){
 const str=y=>typeof y==='string', date=v=>str(v)&&Number.isFinite(Date.parse(v)), id=v=>str(v)&&v.length>0&&v.length<=200;
 if(x?.version!==1||!Array.isArray(x.decks)||!x.decks.length||x.decks.length>=3000||!x.decks.every(d=>d&&id(d.id)&&d.id!=='all'&&str(d.name)&&d.name.trim()))return false;
 const deckIds=new Set(x.decks.map(d=>d.id));
 return deckIds.size===x.decks.length&&Array.isArray(x.cards)&&x.cards.length<50000&&
 x.cards.every(c=>c&&id(c.id)&&str(c.word)&&c.word.trim()&&str(c.meaning)&&c.meaning.trim()&&deckIds.has(c.deck)&&['stress','syn','example','cloze'].every(k=>c[k]==null||str(c[k]))&&(c.memory===null||(date(c.memory?.due)&&date(c.memory?.last_review)&&[c.memory.stability,c.memory.difficulty,c.memory.scheduled_days,c.memory.reps,c.memory.lapses,c.memory.learning_steps].every(Number.isFinite)&&[1,2,3].includes(c.memory.state))))&&
 new Set(x.cards.map(c=>c.id)).size===x.cards.length&&Array.isArray(x.log)&&x.log.every(l=>l&&id(l.id)&&/^\d{4}-\d{2}-\d{2}$/.test(l.day)&&[1,2,3,4].includes(l.grade)&&typeof l.first==='boolean')&&[0,3,5,8,10,15,20].includes(x.maxNew)&&[.85,.9,.95].includes(x.retention);
}
document.addEventListener('click',ev=>{const nav=ev.target.closest('[data-nav]');if(nav){if(nav.dataset.nav==='decks'){search='';deckFilter='all'}route(nav.dataset.nav);return}const b=ev.target.closest('[data-act]');if(!b)return;const action=b.dataset.act;
 if(action==='speak')return speak(b.dataset.word);
 if(action==='start')return start('all');
 if(action==='homeonly')return start('all','translate','only');
 if(action==='homepractice')return start('all','mix','practice');
 if(action==='opendecks'){search='';deckFilter='all';return route('decks');}
 if(action==='deckstart'||action==='deckonly'||action==='practice')return start(deckFilter,$('#mode').value,action==='practice'?'practice':action==='deckonly'?'only':'scheduled');
 if(action==='gohome')return route('home');
 if(action==='exit')return route('home');
 if(action==='missed'&&session)return start(session.deck,'translate','practice',session.misses);
 if(action==='learn'){
  const c=active();if(!previewNeeded(c))return;
  session.introduced.add(c.id);session.queue.shift();session.queue.splice(Math.min(3,session.queue.length),0,c.id);return route('review');
 }
 if(action==='finddaily'){deckFilter='all';search=dailyWord().word;return route('decks')}
 if(action==='daily'){const into=db.decks.some(d=>d.id==='mine')?'mine':db.decks[0].id;const ok=addCard({...dailyWord(),deck:into});draw();if(ok)return toast('Добавлено в колоду');return;}
 if(action==='add'||action==='edit'){editId=action==='edit'?b.dataset.id:null;return route('editor')}
 if(action==='cancel')return route('decks');
 if(action==='adddeck'||action==='import')return route(action);
 if(action==='remove'){if(!confirm('Удалить эту карточку?'))return;db.cards=db.cards.filter(c=>c.id!==editId);const ok=persist();route('decks');if(ok)return toast('Карточка удалена');return;}
 if(action==='rate'||action==='next'){
  if(!session?.show)return;const c=active();if(!c)return;
  if(!session.practice){
   const now=new Date(),g=Number(b.dataset.grade),first=!c.memory;
   if(action!=='rate'||![1,2,3,4].includes(g))return;
   c.memory=scheduler().next(memory(c,now),now,g).card;db.log.push({id:c.id,day:local(now),grade:g,first});
   if(g===1)session.misses.push(c.id);else session.recalled++;
   if(first)session.newCount++;
   session.unsaved=!persist();
  }
  session.queue.shift();session.done++;session.show=false;session.typed='';return route('review');
 }
 if(action==='backup')return backup();
 if(action==='backupraw'&&corruptRaw!==null)return backup(true);
 if(action==='restore')return $('#backupFile').click();
});
document.addEventListener('submit',ev=>{ev.preventDefault();const f=ev.target,fd=new FormData(f);
 if(f.id==='answerForm'){if(!session||previewNeeded(active()))return;session.typed=$('#typed')?.value.trim()||'';session.show=true;draw();$('#recall-answer')?.focus();return;}
 if(f.id==='wordForm'){
  let c=Object.fromEntries([...fd].map(([k,v])=>[k,clean(v)]));
  if(!c.word||!c.meaning)return toast('Введи слово и перевод');
  if(c.cloze&&!c.cloze.includes('___'))return toast('Для пропуска используй три подчёркивания: ___');
  if(duplicate(c.word,c.deck,editId))return toast('Это слово уже есть в колоде');
  c.cloze=c.cloze||autoCloze(c.example,c.word);let ok;
  if(editId){Object.assign(db.cards.find(x=>x.id===editId),c);ok=persist();}else ok=addCard(c);
  search='';deckFilter=c.deck;route('decks');if(ok)return toast('Слово сохранено');return;
 }
 if(f.id==='deckForm'){let name=clean(fd.get('name'));if(!name)return toast('Укажи название');if(db.decks.some(d=>normalize(d.name)===normalize(name)))return toast('Колода уже есть');deckFilter=uid();db.decks.push({id:deckFilter,name});const ok=persist();search='';route('decks');if(ok)return toast('Колода создана');return;}
 if(f.id==='importForm'){let d=fd.get('deck'),choice=fd.get('sep'),good=0,skip=0,bad=0;
 for(const l of String(fd.get('words')).split(/\r?\n/)){if(!l.trim())continue;const sep=choice==='tab'?'\t':choice==='semicolon'?';':choice==='comma'?',':l.includes('\t')?'\t':l.includes(';')?';':',';
 const [word,meaning,stress='',syn='',example='']=parseLine(l,sep).map(clean);if(!word||!meaning||word.length>100||[meaning,stress,syn,example].some(x=>x.length>260)){bad++;continue;}if(duplicate(word,d)){skip++;continue;}db.cards.push({id:uid(),deck:d,word,meaning,stress,syn,example,cloze:autoCloze(example,word),memory:null});good++;}
 const ok=!good||persist();search='';deckFilter=d;route('decks');if(ok)return toast('Добавлено: '+good+' · Дубли: '+skip+' · Некорректные: '+bad);return;}
});
document.addEventListener('input',ev=>{if(ev.target.id==='search'){search=ev.target.value;showMatches();}});
document.addEventListener('change',async ev=>{
 const x=ev.target;
 if(x.id==='deckFilter'){deckFilter=x.value;showMatches();}
 if(x.id==='maxNew'||x.id==='retention'){
  const v=Number(x.value);if(x.id==='maxNew')db.maxNew=v;else db.retention=v;
  if(persist())toast(x.id==='maxNew'?'Лимит сохранён':'Цель сохранена');else draw();
 }
 if(x.id==='backupFile'&&x.files?.[0]){
  try{
   const file=x.files[0];if(file.size>8000000)throw Error();
   const newDb=JSON.parse(await file.text());if(!isBackup(newDb))throw Error();
   if(confirm('Заменить текущие колоды и прогресс данными из этой копии?')){
    if(!persist(newDb,true)){draw();return;}
    db=newDb;deckFilter='all';search='';route('home');toast('Копия восстановлена');
   }
  }catch{toast('Не удалось прочитать резервную копию LEXI');}finally{x.value='';}
 }
});
const homeStamp=()=>local()+':'+available().map(c=>c.id).join(',');
const refreshHome=()=>{
 if(screen!=='home'||document.hidden||lastHome===homeStamp())return;
 const focus=document.activeElement;
 if(app.contains(focus)&&focus?.matches?.('button,a,input,select,textarea,summary'))return;
 draw();
};
draw();document.addEventListener('visibilitychange',refreshHome);setInterval(refreshHome,60000);
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js').catch(()=>{});}
