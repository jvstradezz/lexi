import {fsrs,createEmptyCard,generatorParameters} from './fsrs/index.mjs';
import {buildTrainingQuestions,hasSynonym,matchesTrainingAnswer} from './training.mjs';
import {examEffectiveDue,examPlan,parseExamDate,validExamDate} from './exam.mjs';
import seed, {dailySeed} from './words.js';
const $=s=>document.querySelector(s), app=$('#app');
const KEY='lexi-local-v1', DAY=86400000, labels=['','Не вспомнил','С трудом','Вспомнил','Легко'];
const cardGrades=[
 [1,'Не вспомнил'],[1,'Только с подсказкой'],[2,'Вспомнил с трудом'],[3,'Вспомнил'],[4,'Легко']
];
const modes={mix:'Смешанный',translate:'По переводу',cloze:'По контексту',recognize:'Английский → русский'};
const days=['вс','пн','вт','ср','чт','пт','сб'];
const uid=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2);
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const local=(t=new Date())=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
const plus=(n,d=new Date())=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const dayIndex=()=>{const d=new Date();return Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/DAY)};
const fresh=()=>({version:1,decks:[{id:'money',name:'Week 11 · Money'},{id:'nature',name:'Week 4 · Environment'},{id:'mine',name:'Мои слова'}],cards:seed.map(([word,meaning,stress,syn,example,cloze],i)=>({id:'s'+i,deck:i<6?'money':'nature',word,meaning,stress,syn,example,cloze,memory:null})),log:[],maxNew:5,retention:.9});
let db=fresh(), storageIssue='', storedRaw=null, corruptRaw=null;
try{
 storedRaw=localStorage.getItem(KEY);
 if(storedRaw!==null){
  try{const parsed=JSON.parse(storedRaw);if(!isBackup(parsed))throw Error();db=parsed;}
  catch{corruptRaw=storedRaw;storageIssue='Повреждённые данные не перезаписываются. Скачай исходный файл или восстанови исправную копию.';}
 }
}catch{storageIssue='Хранилище браузера недоступно. Скачивай копию, чтобы не потерять изменения.';}
let screen='home', deckFilter='all', search='', session=null, browserSession=null, quizSession=null, toastTimer, editId=null, lastHome='', importTarget='mine', importReturn='decks', importRevision=0, examDraft=null, packDraft=null;
const training={deck:'all',direction:'en-ru',mode:'translate'};
const trainModes={
 translate:['Выбрать перевод','Варианты ответа'],
 type:['Ввести слово','Ответ без подсказки'],
 synonyms:['Синонимы','Английский → английский'],
 scheduled:['По расписанию','Умное повторение']
};
const NEW_DECK='__new__', IMPORT_MAX=160000;
const dates=()=>Array.from({length:7},(_,i)=>plus(i-6));
function toast(s){$('#toast').textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',2900)}
function persist(data=db,restore=false,announce=true){
 if(corruptRaw!==null&&!restore){if(announce)toast('Изменения только в памяти. Скачай копию в «Прогрессе».');return false;}
 try{
  if(localStorage.getItem(KEY)!==storedRaw&&!restore){
   storageIssue='Хранилище обновилось в другой вкладке. Скачай копию этой сессии, затем обнови страницу.';
   if(announce)toast('Изменения только в памяти. Скачай копию в «Прогрессе».');return false;
  }
  const raw=JSON.stringify(data);localStorage.setItem(KEY,raw);storedRaw=raw;corruptRaw=null;storageIssue='';return true;
 }catch{
  storageIssue='Не удалось сохранить данные на устройстве. Скачай копию перед выходом.';
  if(announce)toast(restore?'Копия не восстановлена: хранилище недоступно.':'Изменения только в памяти. Скачай копию в «Прогрессе».');
  return false;
 }
}
const scheduler=()=>fsrs(generatorParameters({request_retention:db.retention,learning_steps:['1m','10m'],relearning_steps:['10m'],enable_fuzz:false}));
function memory(c,now){let m=c.memory;if(!m)return createEmptyCard(now);return {...m,due:new Date(m.due),last_review:m.last_review?new Date(m.last_review):undefined};}
function recordReview(card,grade,now=new Date()){
 const previous=card.memory;
 const next=scheduler().next(memory(card,now),now,grade).card;
 card.memory=next;
 db.log.push({id:card.id,day:local(now),grade,first:!previous});
 if(persist(db,false,false))return true;
 card.memory=previous;
 db.log.pop();
 return false;
}
const seenToday=()=>db.log.filter(x=>x.day===local());
const newRemaining=()=>Math.max(0,db.maxNew-seenToday().filter(x=>x.first).length);
function available(d='all',now=Date.now(),reviewOnly=false){
 const plan=examPlan(db.examDate,now),list=cardsFor(d);
 const due=list.filter(c=>c.memory).map(c=>[c,examEffectiveDue(c,plan,now)])
  .filter(([,at])=>at<=now).sort((a,b)=>a[1]-b[1]).map(([c])=>c);
 const unseen=list.filter(c=>!c.memory);
 return [...due,...(plan.active?unseen:reviewOnly?[]:unseen.slice(0,newRemaining()))];
}
function nextDue(d='all',now=Date.now()){
 const plan=examPlan(db.examDate,now);
 return cardsFor(d).filter(c=>c.memory).reduce((first,c)=>{
  const at=examEffectiveDue(c,plan,now);return at>now?Math.min(first,at):first;
 },Infinity);
}
const when=ms=>Number.isFinite(ms)?new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(ms):'';
const calendarDate=date=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'long'}).format(date);
const streak=()=>{const set=new Set(db.log.map(x=>x.day));let i=set.has(local())?0:1,n=0;while(set.has(local(plus(-i++))))n++;return n};
const btn=(a,t,cl='',attrs='')=>'<button type="button" class="btn '+cl+'" data-act="'+a+'" '+attrs+'>'+t+'</button>';
const svg='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>';
const speakButton=(word)=>'<button class="icon" type="button" data-act="speak" data-word="'+e(word)+'" aria-label="Озвучить слово">'+svg+'</button>';
const head=(a,b,c)=>'<p class="eyebrow">'+a+'</p><h1>'+b+'</h1><p class="summary">'+c+'</p>';
function details(c){return '<p class="trans">'+e(c.meaning)+'</p>'+(c.syn?'<p class="muted sub">Близкое слово: '+e(c.syn)+'</p>':'')+(c.example?'<p class="example" lang="en"><small lang="ru">В контексте</small>'+e(c.example)+'</p>':'');}
function dailyWord(){let i=((dayIndex()%dailySeed.length)+dailySeed.length)%dailySeed.length;let [word,meaning,stress,syn,example,cloze]=dailySeed[i];return {word,meaning,stress,syn,example,cloze};}
const deckName=id=>db.decks.find(d=>d.id===id)?.name;
const wordForms=['слово','слова','слов'];
const countWords=n=>n+' '+wordForms[n%100>=11&&n%100<=14?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];
const weekNumber=name=>Number(name.match(/(?:^|\s)(?:week\s*|недел[яи]\s*)(\d+)\b/i)?.[1]??-1);
function weeklyDecks(){
 const totals=new Map(db.decks.map(d=>[d.id,0]));
 for(const c of db.cards)if(totals.has(c.deck))totals.set(c.deck,totals.get(c.deck)+1);
 const ordered=[...db.decks].sort((a,b)=>weekNumber(b.name)-weekNumber(a.name));
 return '<div class="week-decks">'+ordered.map(d=>{
  return '<button type="button" class="week-deck" data-act="selectdeck" data-id="'+e(d.id)+'"><span><strong class="week-deck-title">'+e(d.name)+'</strong><small>'+countWords(totals.get(d.id))+'</small></span></button>';
 }).join('')+'</div>';
}
const cardsFor=deck=>db.cards.filter(c=>deck==='all'||c.deck===deck);
const scopeText=deck=>deckName(deck)||'Все недели';
function home(){
 const c=dailyWord(),exists=db.cards.some(x=>normalize(x.word)===normalize(c.word)),now=Date.now(),plan=examPlan(db.examDate,now),due=available('all',now,true).length;
 return head('LEXI','Карточки','Листай слова выбранной недели или всей колоды.')+
 '<section class="pane launch section card-launch"><div><strong>Все недели</strong><small>'+countWords(db.cards.length)+'</small></div>'+btn('cards','Все карточки','primary',db.cards.length?'data-scope="all"':'disabled')+
 (due?btn('cardsdue','К повтору: '+due,'card-due-cta'):'')+
 (plan.active?'<p class="exam-plan exam-status">К экзамену · '+e(calendarDate(plan.date))+'</p>':'')+'</section>'+
 '<section class="week-section section" aria-labelledby="week-heading"><div class="row deck-toolbar"><h2 id="week-heading">Твои недели</h2>'+btn('import','+ Импорт','primary import-cta','data-new="true"')+'</div>'+weeklyDecks()+
 '<div class="cluster card-tools">'+btn('opendecks','Список и правка')+btn('add','+ Слово')+'</div></section>'+
 '<article class="glass section"><div class="row"><span class="tag">✦ Слово дня</span>'+speakButton(c.word)+'</div><h2 class="word" lang="en">'+e(c.word)+'</h2><small>'+e(c.stress)+'</small>'+details(c)+'<div class="dock">'+(exists?btn('finddaily','Найти в колодах'):btn('daily','В мои слова','primary'))+'</div></article>';
}
function start(id,mode='translate',kind='scheduled',subset){
 const exam=kind==='exam',practice=kind==='practice'||exam,only=kind==='only';
 const items=practice?db.cards.filter(c=>(id==='all'||c.deck===id)&&(!subset||subset.includes(c.id))):available(id,Date.now(),only);
 if(!items.length){toast(only?'Сейчас нет слов на повторение':'Здесь пока нет карточек для тренировки');return;}
 session={deck:id,queue:items.map(c=>c.id),total:items.length,done:0,show:false,typed:'',mode,exam,practice,only,misses:[],recalled:0,newCount:0};
 route('review');
}
const active=()=>session&&db.cards.find(c=>c.id===session.queue[0]);
function modeFor(c){const m=session.mode==='mix'?(session.done%3===0?'translate':session.done%3===1?'cloze':'recognize'):session.mode;return m==='cloze'&&!c.cloze?'translate':m}
const delta=(due,t=Date.now())=>{let m=Math.max(1,Math.round((new Date(due).getTime()-t)/60000));return m<60?m+' мин':m<1440?Math.round(m/60)+' ч':Math.round(m/1440)+' д'};
const normalize=s=>s.toLowerCase().trim().replace(/[’‘]/g,"'").replace(/[.!?]+$/,'').replace(/\s+/g,' ');
function finished(){
 const due=when(nextDue(session.deck)), nowDue=available(session.deck,Date.now(),true).length;
 return head('Тренировка окончена','Готово','Пройдено карточек: '+session.done+(session.practice?' · интервалы не изменились':' · интервалы обновлены'))+
 '<div class="pane section stack session-finish">'+(session.practice?'<p>'+(session.exam?'Ты прошёл все слова из всех недель. Расписание FSRS не изменилось.':'Свободная практика не меняет расписание.')+'</p>':
 '<div class="pair"><div><p class="stat">'+session.recalled+'</p><small>Вспомнил без подсказки</small></div><div><p class="stat">'+session.newCount+'</p><small>Новых слов попробовал</small></div></div>'+
 '<p class="summary">'+(nowDue?'Уже пора повторить: '+nowDue+'.':due?'Следующее повторение: '+due+'.':'Новых повторений пока нет.')+'</p>')+
 '<div class="cluster">'+btn('exit','К тренировке','primary')+(!session.practice&&session.misses.length?btn('missed','Потренировать ошибки'):'')+'</div></div>';
}
function review(){
 if(!session)return train();const c=active();if(!c)return finished();
 const top='<div class="row"><div><p class="eyebrow">'+(session.exam?'Все слова · экзамен':session.practice?'Свободная практика':session.only?'Только повторение':'Интервальное повторение')+'</p><h1 class="session-heading">Карточка '+(session.done+1)+' из '+session.total+'</h1></div>'+btn('exit','Выйти')+'</div>'+
 '<div class="bar" role="progressbar" aria-label="Прогресс сессии" aria-valuenow="'+session.done+'" aria-valuemax="'+session.total+'"><div style="width:'+100*session.done/session.total+'%"></div></div>';
 const m=modeFor(c),recognize=m==='recognize',q=recognize?c.word:m==='cloze'?c.cloze:c.meaning;
 const front='<div><p class="word" lang="'+(m==='translate'?'ru':'en')+'">'+e(q)+'</p></div>';
 return top+'<article class="review review-flip-shell"><div class="row"><span class="tag">'+modes[m]+'</span><div id="practiceSpeak">'+(session.show||recognize?speakButton(c.word):'')+'</div></div>'+
 '<div class="practice-flip flip-card'+(session.show?' is-flipped':'')+'" id="practiceFlip" data-side="'+(session.show?'back':'front')+'">'+flipFaces(front,session.show?recallAnswer(c):'',session.show,false)+'</div>'+
 '<div id="reviewControls">'+reviewControls(c,m)+'</div></article><p class="summary section rating-help" id="ratingHelp">'+recallGuidance()+'</p>';
}
function recallAnswer(c){
 const expected=modeFor(c)==='recognize'?c.meaning.split(/[;,]/):[c.word];
 return '<div id="recall-answer" tabindex="-1"><h2 class="word" lang="en">'+e(c.word)+'</h2>'+(c.stress?'<small>'+e(c.stress)+'</small>':'')+details(c)+(session.typed?'<p class="example">'+(expected.some(x=>normalize(session.typed)===normalize(x))?'✓ Совпало':'Твой ответ: '+e(session.typed))+'</p>':'')+'</div>';
}
function reviewControls(c,m){
 if(session.show){
  if(session.practice)return btn('next',session.done+1===session.total?'Завершить':'Следующая карточка','primary wide');
  const t=new Date(), model=scheduler(),state=memory(c,t);
  return '<div class="ratings">'+[1,2,3,4].map(g=>btn('rate',labels[g]+'<small>'+delta(model.next(state,t,g).card.due,t.getTime())+'</small>','','data-grade="'+g+'"')).join('')+'</div>';
 }
 return '<form id="answerForm" class="stack"><label class="field"><span>Твой ответ (необязательно)</span><input id="typed" lang="'+(m==='recognize'?'ru':'en')+'" type="text" maxlength="160" placeholder="Напиши по памяти" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label><button class="btn primary wide" type="submit">Показать ответ</button></form>';
}
function recallGuidance(){
 if(session.show)return session.practice?'Сравни свой ответ с карточкой.':'Не ответил сам? Выбери «Не вспомнил». Ответил, но долго подбирал слово? «С трудом».';
 return session.exam?'Вспомни английское слово до переворота. Лимитов нет, интервалы FSRS не меняются.':'Попробуй вспомнить до того, как откроешь ответ.';
}
function flipFaces(front,back,flipped,inline){
 const tag=inline?'span':'div';
 return '<'+tag+' class="flip-inner"><'+tag+' class="glass flip-face flip-front" aria-hidden="'+flipped+'">'+front+'</'+tag+'><'+tag+' class="glass flip-face flip-back" aria-hidden="'+(!flipped)+'">'+back+'</'+tag+'></'+tag+'>';
}
function turnFlip(stage,back,backContent){
 const frontNode=stage?.querySelector('.flip-front'),backNode=stage?.querySelector('.flip-back');
 if(!frontNode||!backNode)return false;
 if(back&&!backNode.firstElementChild)backNode.innerHTML=backContent;
 stage.dataset.side=back?'back':'front';stage.classList.toggle('is-flipped',back);
 frontNode.setAttribute('aria-hidden',String(back));backNode.setAttribute('aria-hidden',String(!back));
 return true;
}
function options(sel){return db.decks.map(x=>'<option value="'+e(x.id)+'" '+(x.id===sel?'selected':'')+'>'+e(x.name)+'</option>').join('')}
const field=(name,title,value='',placeholder='',req=false)=>'<label class="field"><span>'+title+'</span><input name="'+name+'" value="'+e(value)+'" placeholder="'+e(placeholder)+'" maxlength="'+(name==='word'?100:260)+'" '+(req?'required':'')+'></label>';
function decks(){
 const name=deckName(deckFilter),cards=db.cards.filter(c=>deckFilter==='all'||c.deck===deckFilter),scope=deckFilter==='all'?'Все недели':e(name);
 return head('Твой словарь',scope,countWords(cards.length)+' · здесь можно найти и отредактировать слово.')+
 '<div class="cluster section deck-toolbar">'+btn('gohome','К карточкам')+btn('import','+ Импорт','primary import-cta')+btn('add','+ Слово')+'</div>'+
 '<div class="pane section stack"><label class="field"><span>Неделя</span><select id="deckFilter"><option value="all" '+(deckFilter==='all'?'selected':'')+'>Все недели</option>'+options(deckFilter)+'</select></label></div>'+
 '<div class="section"><label class="field"><span>Поиск по словам</span><input id="search" value="'+e(search)+'" type="search" placeholder="Например, yield"></label><p class="muted sub" id="matches"></p><div class="list" id="matches-list"></div></div>'}
function train(){
 const cards=cardsFor(training.deck),synCount=cards.filter(hasSynonym).length;
 const isSyn=training.mode==='synonyms',isScheduled=training.mode==='scheduled';
 const total=isScheduled?available(training.deck).length:isSyn?synCount:cards.length;
 const exam=examPlan(db.examDate).active;
 const help=isScheduled?(total?(exam?'Повторения к экзамену и новые слова без дневного лимита.':'Слова к повтору и в пределах дневного лимита. Ответы обновят расписание.'):'По расписанию сейчас нет слов. Выбери другой режим для свободной тренировки.'):
  isSyn?(synCount?'В тренировку попадут только слова с синонимами.':'В этой неделе нет синонимов. Добавь их через «Список и правка» в карточках.'):'Без лимита, вне расписания.';
 return head('LEXI','Тренировка','Выбери слова и формат проверки.')+
 '<section class="pane section stack training-setup"><div class="training-controls">'+
 '<label class="field"><span>Неделя</span><select id="trainDeck"><option value="all" '+(training.deck==='all'?'selected':'')+'>Все недели</option>'+options(training.deck)+'</select></label>'+
 '<label class="field"><span>Направление</span><select id="trainDirection" '+(isSyn?'disabled':'')+'>'+(isSyn?'<option value="en-en">EN → EN</option>':'<option value="en-ru" '+(training.direction==='en-ru'?'selected':'')+'>EN → RU</option><option value="ru-en" '+(training.direction==='ru-en'?'selected':'')+'>RU → EN</option>')+'</select></label></div>'+
 '<div class="training-modes" role="group" aria-label="Формат тренировки">'+Object.entries(trainModes).map(([id,[label,detail]])=>btn('trainmode','<strong>'+label+'</strong><small>'+(id==='synonyms'&&!synCount?'Нет синонимов в выбранных словах':detail)+'</small>','training-mode','data-mode="'+id+'" aria-pressed="'+(training.mode===id)+'" aria-label="'+label+'"')).join('')+'</div>'+
 '<p class="summary" id="trainingCount">'+countWords(total)+' · '+help+'</p>'+
 btn('trainstart','Начать','primary wide',total?'':'disabled')+'</section>';
}
function openTraining(){
 const {deck,direction,mode}=training,cards=cardsFor(deck);
 if(mode==='scheduled')return start(deck,direction==='en-ru'?'recognize':'translate');
 const questions=buildTrainingQuestions(cards,{mode,direction,pool:trainingPool(cards,mode)});
 if(!questions.length){toast(mode==='synonyms'?'В выбранной неделе нет слов с синонимами':'Добавь слова и попробуй снова');return;}
 quizSession={deck,mode,direction,questions,index:0,correct:0,misses:[],status:null};
 route('quiz');
}
const trainingPool=(cards,mode)=>mode==='translate'&&cards.length<4?db.cards:cards;
const quizQuestion=()=>quizSession?.questions[quizSession.index];
function quiz(){
 const s=quizSession,q=quizQuestion();if(!s)return train();if(!q)return quizResults(s);
 const n=s.questions.length,a=s.status,isChoice=q.options.length>0,answerLang=q.promptLang==='ru'||s.mode==='synonyms'?'en':'ru';
 const top='<div class="row"><div><p class="eyebrow">'+e(scopeText(s.deck))+' · '+trainModes[s.mode][0]+'</p><h1 class="session-heading">Вопрос '+(s.index+1)+' из '+n+'</h1></div>'+btn('quizexit','Выйти')+'</div>'+
  '<div class="bar" role="progressbar" aria-label="Прогресс тренировки" aria-valuenow="'+s.index+'" aria-valuemax="'+n+'"><div style="width:'+100*s.index/n+'%"></div></div>';
 const prompt='<section class="glass quiz-prompt"><span class="tag">'+(s.mode==='synonyms'?'Вспомни синоним':'Вспомни перевод')+'</span><h2 class="word" lang="'+q.promptLang+'">'+e(q.prompt)+'</h2>'+
  (q.fallback==='insufficient-options'?'<small>В этой колоде мало разных вариантов, поэтому ответ нужно ввести.</small>':'')+'</section>';
 const choices=isChoice?'<div class="test-choices" role="group" aria-label="Варианты ответа">'+q.options.map((x,i)=>{
  const right=a&&matchesTrainingAnswer(q,x.value),wrong=a&&!a.correct&&a.choice===i&&!right;
  return btn('quizchoice','<span lang="'+answerLang+'">'+e(x.label)+'</span>'+(right?'<small>Верный ответ</small>':wrong?'<small>Твой ответ</small>':''),'test-choice'+(right?' is-correct':wrong?' is-wrong':''),'data-index="'+i+'" '+(a?'disabled':''));
 }).join('')+'</div>':'';
 const typed=!a&&!isChoice?'<form id="quizForm" class="stack"><label class="field"><span>'+ (s.mode==='synonyms'?'Синоним':'Ответ')+'</span><input id="quizAnswer" name="answer" lang="'+answerLang+'" maxlength="260" required autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Напиши по памяти"></label><button class="btn primary wide" type="submit">Проверить</button></form>'+btn('quizskip','Не знаю'):'';
 const result=a?'<div class="answer-feedback pane '+(a.correct?'is-correct':'is-wrong')+'" id="quizFeedback" tabindex="-1" role="status"><strong>'+(a.correct?'✓ Верно':'× Не совпало')+'</strong>'+
  (!a.correct?'<p>Правильный ответ: <span lang="'+answerLang+'">'+e(q.answer)+'</span></p>'+(a.choice===null?'<small>'+(a.value?'Твой ответ: '+e(a.value):'Ответ пропущен')+'</small>':''):'')+'</div>'+
  btn('quiznext',s.index+1===n?'Результат':'Дальше','primary wide'):'';
 return '<div class="quiz-shell stack">'+top+prompt+choices+typed+result+'</div>';
}
function scoreQuiz(value,choice=null,skip=false){
 const s=quizSession,q=quizQuestion();if(screen!=='quiz'||!s||!q||s.status)return;
 const input=clean(value);if(!input&&!skip)return toast('Введи ответ перед проверкой');
 const correct=!skip&&matchesTrainingAnswer(q,input);
 s.status={correct,value:input,choice};
 if(correct)s.correct++;else s.misses.push({question:q,value:input});
 draw();$('#quizFeedback')?.focus({preventScroll:true});
}
function quizResults(s){
 const n=s.questions.length;
 return head('Тренировка окончена','Результат',s.correct+' из '+n+' верно · расписание не изменилось')+
 '<section class="pane section stack quiz-results"><div class="pair"><div><p class="stat">'+s.correct+'</p><small>Верно</small></div><div><p class="stat">'+s.misses.length+'</p><small>Ошибок</small></div></div>'+
 (s.misses.length?'<details><summary>Посмотреть ошибки</summary><ul>'+s.misses.slice(0,20).map(({question:q})=>'<li>'+e(q.prompt)+' · '+e(q.answer)+'</li>').join('')+'</ul>'+(s.misses.length>20?'<small>Показаны первые 20. Повторить можно все ошибки.</small>':'')+'</details>':'')+
 '<div class="cluster">'+(s.misses.length?btn('quizretry','Повторить ошибки','primary'):'')+btn('quizexit','К тренировке',s.misses.length?'':'primary')+'</div></section>';
}
function retryQuiz(){
 const s=quizSession;if(!s?.misses.length||quizQuestion())return;
 const ids=new Set(s.misses.map(x=>x.question.id)),cards=cardsFor(s.deck);
 const questions=buildTrainingQuestions(cards.filter(c=>ids.has(c.id)),{mode:s.mode,direction:s.direction,pool:trainingPool(cards,s.mode)});
 if(!questions.length)return route('train');
 quizSession={deck:s.deck,mode:s.mode,direction:s.direction,questions,index:0,correct:0,misses:[],status:null};
 route('quiz');
}
function openCards(dueOnly=false){
 const deck=dueOnly?'all':deckFilter;
 const items=dueOnly?available('all',Date.now(),true):cardsFor(deck);
 if(!items.length){toast(dueOnly?'Сейчас нет слов к повтору':'В этой неделе пока нет карточек');return;}
 browserSession={deck,dueOnly,items,index:0,back:false,rated:new Map(),ratingError:null};
 route('browse');
}
function browse(){
 const s=browserSession;if(!s)return decks();
 const c=s.items[s.index],n=s.items.length,back=s.back,scope=s.dueOnly?'К повтору':scopeText(s.deck);
 return '<div class="browse-shell"><div class="row deck-toolbar"><div><p class="eyebrow">'+e(scope)+'</p><h1 class="session-heading">Карточки</h1></div>'+btn('deckback','К карточкам')+'</div>'+
 '<div class="row browse-meta"><p class="browse-progress" id="browsePosition" aria-live="polite">'+(s.index+1)+' / '+n+'</p>'+speakButton(c.word)+'</div>'+
 '<button type="button" class="browse-card flip-card'+(back?' is-flipped':'')+'" data-act="flip" data-browse-card data-side="'+(back?'back':'front')+'" aria-describedby="browseHint">'+flipFaces(browseFace(c,false),back?browseFace(c,true):'',back,true)+'</button>'+
 '<section class="pane card-rate" id="cardRating" aria-label="Оценка запоминания" aria-live="polite" '+(back?'':'hidden')+'>'+(back?ratingContent(s,c):'')+'</section>'+
 '<div class="browse-controls cluster">'+btn('cardprev','Назад','',s.index===0?'disabled':'')+btn('cardnext','Дальше','primary',s.index===n-1?'disabled':'')+'</div>'+
 '<p class="summary swipe-hint" id="browseHint">Коснись карточки для переворота. Листай свайпом или кнопками. Только оценка звёздами меняет расписание.</p></div>';
}
const dueAt=(c,now=Date.now())=>examEffectiveDue(c,db.examDate,now);
const canRate=(c,now=Date.now())=>!c.memory||dueAt(c,now)<=now;
function ratingContent(s,c){
 const given=s.rated.get(c.id),now=Date.now();
 if(!canRate(c,now)){
  const saved=given?'Сохранено · '+given+'/5':'Ещё не пора повторять';
  return '<p class="card-rate-heading" id="cardRatingStatus" tabindex="-1">'+saved+'</p><p class="card-rate-note">Следующее повторение: '+e(when(dueAt(c,now)))+'</p>';
 }
 return '<p class="card-rate-heading" id="cardRatingStatus" tabindex="-1">Как вспомнил?</p>'+
 '<div class="card-stars" role="group" aria-label="Оценка от одной до пяти звёзд">'+cardGrades.map(([,label],i)=>{
  const n=i+1,text=n+' из 5: '+label;
  return btn('cardrate','<span class="card-star-icon" aria-hidden="true">★</span><span class="card-star-number" aria-hidden="true">'+n+'</span>','card-star','data-stars="'+n+'" data-card-id="'+e(c.id)+'" aria-label="'+e(text)+'" title="'+e(text)+'"');
 }).join('')+'</div>'+
 '<p class="card-rate-scale"><small>1 — не вспомнил</small><small>5 — легко</small></p>'+
 (s.ratingError===c.id?'<p class="card-rate-note" role="status">Оценка не сохранена. Можно попробовать ещё раз.</p>':'');
}
function updateCardRating(s,c,focus=false,redrawIfMissing=true){
 const pane=app.querySelector('#cardRating');
 if(!pane){if(redrawIfMissing)draw();}
 else{pane.hidden=!s.back;pane.innerHTML=s.back?ratingContent(s,c):'';}
 if(focus)app.querySelector('#cardRatingStatus')?.focus({preventScroll:true});
}
function rateCard(stars,id){
 const s=browserSession,c=s?.items[s.index],level=cardGrades[stars-1];
 if(screen!=='browse'||!s?.back||!c||(id&&id!==c.id)||!Number.isInteger(stars)||!level||!canRate(c))return;
 if(!recordReview(c,level[0])){
  s.ratingError=c.id;updateCardRating(s,c);
  app.querySelector('[data-act="cardrate"][data-stars="'+stars+'"]')?.focus({preventScroll:true});
  toast('Не удалось сохранить оценку. Расписание не изменилось.');return;
 }
 s.ratingError=null;s.rated.set(c.id,stars);updateCardRating(s,c,true);
}
function browseFace(c,back){
 return '<span class="browse-side"><span class="tag">'+(back?'Перевод':'Английский')+'</span>'+
 (back?'<span class="word" lang="ru">'+e(c.meaning)+'</span>'+(c.syn?'<span class="muted sub">Близкое слово: '+e(c.syn)+'</span>':'')+(c.example?'<span class="example" lang="en">'+e(c.example)+'</span>':''):'<span class="word" lang="en">'+e(c.word)+'</span>'+(c.stress?'<small>'+e(c.stress)+'</small>':''))+
 '</span><span class="browse-meta">'+(back?'Показать слово':'Показать перевод')+'</span>';
}
function shiftBrowser(shift,focus=''){
 const s=browserSession;if(!s||screen!=='browse')return false;
 const next=s.index+shift;if(next<0||next>=s.items.length)return false;
 s.index=next;s.back=false;draw();
 if(focus){const target=app.querySelector('[data-act="'+focus+'"]:not([disabled])')||app.querySelector('[data-browse-card]');target?.focus({preventScroll:true});}
 return true;
}
function showMatches(){
 const target=$('#matches-list');if(!target)return;
 const data=cardsFor(deckFilter).filter(c=>!search||[c.word,c.meaning,c.example].some(x=>x?.toLowerCase().includes(search.toLowerCase()))),now=Date.now(),plan=examPlan(db.examDate,now);
 $('#matches').textContent=data.length+' карточек';
 target.innerHTML=data.map(c=>{
  const at=examEffectiveDue(c,plan,now);
  return '<div class="pane row"><div><strong lang="en">'+e(c.word)+'</strong><p class="muted wrap">'+e(c.meaning)+'</p><small>'+(!c.memory?'Новая':at<=now?'Пора повторить':'Повтор через '+delta(at,now))+'</small></div>'+btn('edit','Править','','data-id="'+e(c.id)+'"')+'</div>';
 }).join('')||'<p class="pane">Ничего не нашлось.</p>';
}
function editor(){const c=db.cards.find(x=>x.id===editId)||{};return head('Твой словарь',editId?'Правка':'Новое слово','Перевод обязателен. Пример и ударение помогут вспомнить слово.')+'<form class="pane stack section" id="wordForm">'+field('word','Слово или фраза',c.word,'reliable',true)+field('meaning','Перевод',c.meaning,'надёжный',true)+'<label class="field"><span>Колода</span><select name="deck">'+options(c.deck||(deckFilter==='all'?'mine':deckFilter))+'</select></label>'+field('stress','Ударение или IPA',c.stress,'re-LI-a-ble')+field('syn','Синоним',c.syn,'dependable')+field('example','Пример',c.example,'She is a reliable friend.')+field('cloze','Отдельный пример с пропуском (необязательно)',c.cloze,'He needs a ___ partner.')+'<div class="cluster"><button type="submit" class="btn primary">Сохранить</button>'+btn('cancel','Отмена')+(editId?btn('remove','Удалить','danger'):'')+'</div></form>'}
function addDeck(){return head('Твой словарь','Новая колода','Например, «Пары», «Квизы» или «Слова из сериала».')+'<form class="pane stack section" id="deckForm">'+field('name','Название','','Week 12',true)+'<div class="cluster"><button type="submit" class="btn primary">Создать</button>'+btn('cancel','Отмена')+'</div></form>'}
function importer(){
 if(packDraft){
  const {added,skipped,counts}=packDraft;
  return head('Твой словарь','Импорт нескольких недель','Текущие колоды, оценки и расписание останутся на месте.')+
   '<section class="pane section stack"><h2>Готово к импорту: '+added+'</h2><p class="summary">Уже есть: '+skipped+'</p>'+
   '<ul>'+counts.map(([name,total])=>'<li>'+e(name)+' · '+countWords(total)+'</li>').join('')+'</ul>'+
   '<div class="cluster">'+btn('savepack','Добавить недели','primary',added?'':'disabled')+btn('cancel','Отмена')+'</div></section>';
 }
 const newWeek=importTarget===NEW_DECK;
 return head('Твой словарь','Импорт недели','Вставь список из Quizlet или открой файл. Одна карточка на строку.')+
 '<form class="pane stack section" id="importForm"><label class="field"><span>Куда добавить</span><select name="deck" id="importDeck"><option value="'+NEW_DECK+'" '+(newWeek?'selected':'')+'>Создать новую неделю</option>'+options(importTarget)+'</select></label>'+
 '<div class="import-new" id="importNew" '+(newWeek?'':'hidden')+'><label class="field"><span>Название новой недели</span><input id="importDeckName" name="deckName" maxlength="120" placeholder="Week 12 · Humour" '+(newWeek?'required':'')+'></label></div>'+
 '<label class="field"><span>Список слов</span><textarea name="words" id="importWords" maxlength="'+IMPORT_MAX+'" placeholder="reliable&#9;надёжный&#10;yield&#9;давать результат" required aria-describedby="importHelp importPreview"></textarea></label>'+
 '<small id="importHelp">В Quizlet выбери разделитель Tab между термином и переводом. Пакет недель LEXI (.json) добавляется целиком. Файлы остаются на устройстве.</small>'+
 '<details><summary>Как добавить синонимы</summary><small>Порядок столбцов через Tab: слово, перевод, ударение, синоним, пример. Нет ударения? Оставь третий столбец пустым. Синонимы можно добавить и позже через «Список и правка».</small></details>'+
 '<div class="cluster">'+btn('pickimport','Выбрать файл')+'<input class="hide" id="importFile" type="file" accept=".txt,.tsv,.csv,.json,text/plain,text/tab-separated-values,text/csv,application/json">'+
 '<label class="field"><span>Разделитель</span><select name="sep" id="importSep"><option value="auto">Авто</option><option value="tab">Tab (Quizlet)</option><option value="semicolon">Точка с запятой</option><option value="comma">Запятая</option></select></label></div>'+
 '<p class="import-preview" id="importPreview" aria-live="polite">Готово к импорту: 0. Вставь первую пару «слово — перевод».</p>'+
 '<div class="cluster"><button class="btn primary" type="submit" id="importSubmit" disabled>Добавить карточки</button>'+btn('cancel','Отмена')+'</div></form>';
}
function startImport(preferNew=false){
 packDraft=null;importReturn=screen==='home'?'home':'decks';
 importTarget=preferNew?NEW_DECK:deckName(deckFilter)?deckFilter:deckName('mine')?'mine':db.decks[0]?.id||NEW_DECK;
 importRevision++;route('import');
}
function importRows(raw,choice,target){
 const result={cards:[],skip:0,bad:0};
 const known=new Set(target===NEW_DECK?[]:db.cards.filter(c=>c.deck===target).map(c=>normalize(c.word)));
 let first=true;
 for(const line of String(raw??'').slice(0,IMPORT_MAX).split(/\r\n|\n|\r/)){
  if(!line.trim())continue;
  const sep=choice==='tab'?'\t':choice==='semicolon'?';':choice==='comma'?',':autoSeparator(line);
  const [word,meaning,stress='',syn='',example='']=parseLine(line,sep).map(clean);
  if(first){
   first=false;
   if(/^(?:words?|terms?|слово|термин)$/i.test(word)&&/^(?:translation|definition|meaning|перевод|определение|значение)$/i.test(meaning))continue;
  }
  if(!word||!meaning||word.length>100||[meaning,stress,syn,example].some(x=>x.length>260)){result.bad++;continue;}
  const key=normalize(word);if(!key){result.bad++;continue;}
  if(known.has(key)){result.skip++;continue;}
  known.add(key);result.cards.push({word,meaning,stress,syn,example,cloze:autoCloze(example,word),memory:null});
 }
 return result;
}
function prepareWeekPack(raw){
 const value=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(value?.format!=='lexi-week-pack-v1'||!Array.isArray(value.weeks)||!value.weeks.length||value.weeks.length>32)throw Error();
 const next={...db,decks:[...db.decks],cards:[...db.cards]},names=new Set(),counts=[];
 let added=0,skipped=0;
 for(const entry of value.weeks){
  if(typeof entry?.name!=='string'||typeof entry?.tsv!=='string'||entry.tsv.length>IMPORT_MAX||entry.tsv.includes('\u0000'))throw Error();
  const name=entry.name.trim(),key=normalize(name);
  if(!key||name.length>120||names.has(key))throw Error();names.add(key);
  const number=weekNumber(name);
  const sameWeek=number>0?db.decks.filter(d=>weekNumber(d.name)===number):[];
  let deck=db.decks.find(d=>normalize(d.name)===key)||(sameWeek.length===1?sameWeek[0]:null);
  if(deck&&counts.some(([, ,id])=>id===deck.id))throw Error();
  const parse=importRows(entry.tsv,'tab',deck?.id??NEW_DECK);
  if(parse.bad||(!parse.cards.length&&!parse.skip))throw Error();
  if(!deck){deck={id:uid(),name};next.decks.push(deck);}
  next.cards.push(...parse.cards.map(c=>({id:uid(),deck:deck.id,...c})));
  counts.push([deck.name,parse.cards.length,deck.id]);
  added+=parse.cards.length;skipped+=parse.skip;
 }
 if(!isBackup(next))throw Error();
 return {base:db,next,counts,added,skipped};
}
function autoSeparator(line){
 let quote=false,first='';
 for(let i=0;i<line.length;i++){
  const c=line[i];
  if(c==='"'){if(quote&&line[i+1]==='"')i++;else quote=!quote;continue;}
  if(quote)continue;
  if(c==='\t')return '\t';
  if(!first&&(c===';'||c===','))first=c;
 }
 return first||',';
}
function validImportName(name){return name.length>0&&name.length<=120&&!db.decks.some(d=>normalize(d.name)===normalize(name));}
function updateImportPreview(){
 const target=$('#importDeck'),preview=$('#importPreview'),input=$('#importDeckName'),box=$('#importNew'),submit=$('#importSubmit');
 if(!target||!preview||!input||!box||!submit)return;
 const isNew=target.value===NEW_DECK;box.hidden=!isNew;input.required=isNew;input.disabled=!isNew;
 const raw=$('#importWords')?.value||'',count=importRows(raw,$('#importSep')?.value,target.value);
 const name=clean(input.value),nameIssue=isNew&&!validImportName(name);
 const added='Готово к импорту: '+count.cards.length, notes=' · Дубли: '+count.skip+' · Некорректные: '+count.bad;
 let msg=added+(raw.trim()?notes:'. Вставь первую пару «слово — перевод».');
 if(isNew&&name&&nameIssue)msg+=' Название уже занято или слишком длинное.';
 else if(isNew&&!name&&raw.trim())msg+=' Укажи название недели.';
 preview.textContent=msg;submit.disabled=!count.cards.length||nameIssue;
}
function examSettings(){
 const plan=examPlan(db.examDate),draftPlan=examDraft?examPlan(examDraft):null;
 const upcoming=draftPlan?.active?draftPlan:plan;
 return '<section class="pane section stack exam-panel"><h3>Режим к экзамену</h3>'+
 (plan.active?'<p class="exam-plan">Экзамен · '+e(calendarDate(plan.date))+'</p>':plan.date?'<p class="summary">Дата прошла. Работает обычное расписание.</p>':'')+
 (draftPlan?.active?'<p class="summary">Дата из ссылки не сохранена. Проверь и нажми «Сохранить дату».</p>':'')+
 '<form class="stack" id="examForm"><div class="exam-date-row"><label class="field"><span>Дата экзамена</span><input id="examDate" name="examDate" type="date" min="'+local(plus(1))+'" value="'+e(examDraft??db.examDate??'')+'" required></label>'+
 '<button type="submit" class="btn primary">Сохранить дату</button></div></form>'+
 (upcoming.active?'<small>Контрольные повторения: '+upcoming.checkpoints.map(d=>e(calendarDate(d))).join(' и ')+'.</small>':'')+
 '<small>Все новые слова попадают в «К повтору» без лимита. Обычные интервалы сохраняются.</small>'+
 (plan.date?'<div>'+btn('examremove','Отключить режим')+'</div>':'')+'</section>';
}
function setExamDate(date){
 const next={...db};
 if(date===null)delete next.examDate;
 else if(validExamDate(date))next.examDate=date;
 else return toast('Выбери дату позже сегодняшней');
 if(!persist(next,false,false)){toast('Не удалось сохранить дату. Режим не изменился.');return;}
 db=next;examDraft=null;route('stats');toast(date===null?'Режим к экзамену отключён':'Дата сохранена');
}
function openExamLink(){
 const loc=window.location;
 if(typeof loc?.hash!=='string'||!loc.hash.startsWith('#exam='))return false;
 const date=loc.hash.slice(6);
 try{window.history?.replaceState(window.history.state,'',loc.pathname+(loc.search||''));}catch{/* Date setup still works if browser history is unavailable. */}
 if(!validExamDate(date)){toast('В ссылке нет будущей даты экзамена');return false;}
 examDraft=date;route('stats');return true;
}
function stats(){const count=d=>db.log.filter(x=>x.day===local(d)).length,ds=dates(),top=Math.max(1,...ds.map(count));return head('Твой темп','Прогресс','Учитываются только ответы с интервальным повторением.')+examSettings()+'<div class="pair section"><div class="pane"><p class="stat">'+streak()+'</p><small>Дней подряд</small></div><div class="pane"><p class="stat">'+seenToday().length+'</p><small>Ответов сегодня</small></div></div><div class="pane section"><h3>Последние 7 дней</h3><div class="chart">'+ds.map(d=>'<div><small>'+count(d)+'</small><div class="col" style="height:'+Math.max(5,60*count(d)/top)+'px"></div><small>'+days[d.getDay()]+'</small></div>').join('')+'</div></div>'+
 '<div class="pane settings section stack"><h3>Настройки</h3><label class="field"><span>Новых слов в день</span><select id="maxNew">'+[0,3,5,8,10,15,20].map(v=>'<option '+(db.maxNew===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label class="field"><span>Целевая вероятность вспомнить</span><select id="retention">'+[.85,.9,.95].map(v=>'<option value="'+v+'" '+(db.retention===v?'selected':'')+'>'+Math.round(v*100)+'%</option>').join('')+'</select></label><small>90% по умолчанию. Выше цель — чаще повторения. Изменение действует при следующих ответах.</small><details><summary>Как это устроено</summary><p>FSRS подбирает дату следующего повторения по истории карточки. Вспоминай слово до ответа, затем оцени результат.</p><p><a href="https://doi.org/10.1126/science.1152408" target="_blank" rel="noopener">Исследование активного вспоминания</a> · <a href="https://open-spaced-repetition.github.io/ts-fsrs/guide/" target="_blank" rel="noopener">Документация FSRS</a></p></details><details><summary>Установить на iPhone</summary><p>Открой сайт в Safari. Нажми «Поделиться» → «На экран “Домой”» → «Добавить». Если пункт «Открывать как веб‑приложение» доступен, оставь его включённым.</p><p>Если уже начал учить в Safari, скачай копию, затем восстанови её в приложении: хранилища могут отличаться.</p></details><details><summary>Перенести слова и прогресс</summary><p>В старом LEXI открой «Прогресс» и нажми «Скачать копию». Открой эту версию и выбери «Восстановить» здесь. Подойдёт тот же JSON, повторно добавлять колоды не нужно.</p></details><p class="summary">Колоды и прогресс хранятся на этом устройстве, без аккаунта и синхронизации. Скачай резервную копию перед переносом или очисткой данных сайта.</p><div class="cluster">'+btn('backup','Скачать копию')+btn('restore','Восстановить')+(corruptRaw!==null?btn('backupraw','Скачать исходный файл'):'')+'</div><input class="hide" id="backupFile" type="file" accept=".json,application/json"></div>'}
function draw(){
 const fn={home,train,quiz,decks,stats,review,browse,editor,adddeck:addDeck,import:importer}[screen]||home;
 app.innerHTML=(storageIssue?'<p class="pane storage-notice" role="status">'+e(storageIssue)+'</p>':'')+fn();
 const tab=screen==='stats'?'stats':['train','quiz','review'].includes(screen)?'train':'home';
 document.querySelectorAll('nav button').forEach(b=>b.dataset.nav===tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 if(screen==='decks')showMatches();if(screen==='home')lastHome=homeStamp();if(screen==='import')updateImportPreview();
}
function route(s){
 if(s!=='review')session=null;if(s!=='browse')browserSession=null;if(s!=='quiz')quizSession=null;screen=s;draw();window.scrollTo(0,0);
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
 if(x?.version!==1||!Array.isArray(x.decks)||!x.decks.length||x.decks.length>=3000||!x.decks.every(d=>d&&id(d.id)&&d.id!=='all'&&d.id!=='__new__'&&str(d.name)&&d.name.trim()))return false;
 if(x.examDate!=null&&!parseExamDate(x.examDate))return false;
 const deckIds=new Set(x.decks.map(d=>d.id));
 return deckIds.size===x.decks.length&&Array.isArray(x.cards)&&x.cards.length<50000&&
 x.cards.every(c=>c&&id(c.id)&&str(c.word)&&c.word.trim()&&str(c.meaning)&&c.meaning.trim()&&deckIds.has(c.deck)&&['stress','syn','example','cloze'].every(k=>c[k]==null||str(c[k]))&&(c.memory===null||(date(c.memory?.due)&&date(c.memory?.last_review)&&[c.memory.stability,c.memory.difficulty,c.memory.scheduled_days,c.memory.reps,c.memory.lapses,c.memory.learning_steps].every(Number.isFinite)&&[1,2,3].includes(c.memory.state))))&&
 new Set(x.cards.map(c=>c.id)).size===x.cards.length&&Array.isArray(x.log)&&x.log.every(l=>l&&id(l.id)&&/^\d{4}-\d{2}-\d{2}$/.test(l.day)&&[1,2,3,4].includes(l.grade)&&typeof l.first==='boolean')&&[0,3,5,8,10,15,20].includes(x.maxNew)&&[.85,.9,.95].includes(x.retention);
}
let swipe=null, ignoreFlipUntil=0;
document.addEventListener('click',ev=>{const nav=ev.target.closest('[data-nav]');if(nav){if(nav.dataset.nav==='decks')search='';route(nav.dataset.nav);return}const b=ev.target.closest('[data-act]');if(!b)return;const action=b.dataset.act;
 if(action==='speak')return speak(b.dataset.word);
 if(action==='start')return start('all');
 if(action==='homeonly')return start('all','translate','only');
 if(action==='homepractice')return start('all','mix','practice');
 if(action==='allpractice')return start('all','translate','exam');
 if(action==='opendecks'){search='';return route('decks');}
 if(action==='selectdeck'&&deckName(b.dataset.id)){search='';deckFilter=b.dataset.id;return openCards();}
 if(action==='cards'){if(screen==='home'||b.dataset.scope==='all')deckFilter='all';return openCards();}
 if(action==='cardsdue')return openCards(true);
 if(action==='deckback'&&browserSession){deckFilter=browserSession.deck;return route('home');}
 if(action==='trainmode'&&Object.hasOwn(trainModes,b.dataset.mode)){training.mode=b.dataset.mode;draw();app.querySelector('[data-mode="'+training.mode+'"]')?.focus({preventScroll:true});return;}
 if(action==='trainstart')return openTraining();
 if(action==='quizchoice'){
  const index=Number(b.dataset.index),choice=quizQuestion()?.options[index];if(choice)return scoreQuiz(choice.value,index);return;
 }
 if(action==='quizskip')return scoreQuiz('',null,true);
 if(action==='quiznext'&&quizSession?.status){quizSession.index++;quizSession.status=null;return route('quiz');}
 if(action==='quizretry')return retryQuiz();
 if(action==='quizexit')return route('train');
 if(action==='flip'&&browserSession){
  if(Date.now()<ignoreFlipUntil&&ev.detail!==0)return;
  const c=browserSession.items[browserSession.index],back=!browserSession.back;browserSession.back=back;
  const stage=app.querySelector('[data-browse-card]');
  if(turnFlip(stage,back,browseFace(c,true)))updateCardRating(browserSession,c,false,false);
  else draw();
  return;
 }
 if(action==='cardrate')return rateCard(Number(b.dataset.stars),b.dataset.cardId);
 if(action==='examremove')return setExamDate(null);
 if(action==='cardprev'||action==='cardnext')return shiftBrowser(action==='cardprev'?-1:1,action);
 if(action==='deckstart'||action==='deckonly'||action==='practice')return start(deckFilter,$('#mode')?.value||'translate',action==='practice'?'practice':action==='deckonly'?'only':'scheduled');
 if(action==='gohome')return route('home');
 if(action==='exit')return route('train');
 if(action==='missed'&&session)return start(session.deck,'translate','practice',session.misses);
 if(action==='finddaily'){deckFilter='all';search=dailyWord().word;return route('decks')}
 if(action==='daily'){const into=db.decks.some(d=>d.id==='mine')?'mine':db.decks[0].id;const ok=addCard({...dailyWord(),deck:into});draw();if(ok)return toast('Добавлено в колоду');return;}
 if(action==='add'||action==='edit'){editId=action==='edit'?b.dataset.id:null;return route('editor')}
 if(action==='cancel'){packDraft=null;return route(screen==='import'?importReturn:'decks');}
 if(action==='import'||action==='importnew')return startImport(action==='importnew'||b.dataset.new==='true');
 if(action==='savepack'&&screen==='import'&&packDraft?.added){
  if(packDraft.base!==db||!persist(packDraft.next,false,false))return toast('Импорт не сохранён. Колоды не изменились.');
  const added=packDraft.added;db=packDraft.next;packDraft=null;deckFilter='all';search='';
  route('home');return toast('Добавлено карточек: '+added);
 }
 if(action==='pickimport')return $('#importFile')?.click();
 if(action==='adddeck')return route(action);
 if(action==='remove'){if(!confirm('Удалить эту карточку?'))return;db.cards=db.cards.filter(c=>c.id!==editId);const ok=persist();route('decks');if(ok)return toast('Карточка удалена');return;}
 if(action==='rate'||action==='next'){
  if(!session?.show)return;const c=active();if(!c)return;
  if(!session.practice){
   const now=new Date(),g=Number(b.dataset.grade),first=!c.memory;
   if(action!=='rate'||![1,2,3,4].includes(g))return;
   if(!recordReview(c,g,now)){toast('Не удалось сохранить оценку. Расписание не изменилось.');return;}
   if(g===1)session.misses.push(c.id);else session.recalled++;
   if(first)session.newCount++;
  }
  session.queue.shift();session.done++;session.show=false;session.typed='';return route('review');
 }
 if(action==='backup')return backup();
 if(action==='backupraw'&&corruptRaw!==null)return backup(true);
 if(action==='restore')return $('#backupFile').click();
});
document.addEventListener('pointerdown',ev=>{
 if(screen!=='browse'||!ev.target.closest('[data-browse-card]')||ev.isPrimary===false||ev.button!==0)return;
 swipe={id:ev.pointerId,x:ev.clientX,y:ev.clientY};
});
document.addEventListener('pointercancel',ev=>{if(swipe?.id===ev.pointerId)swipe=null;});
document.addEventListener('pointerup',ev=>{
 if(!swipe||swipe.id!==ev.pointerId)return;
 const point=swipe;swipe=null;if(screen!=='browse')return;
 const dx=ev.clientX-point.x,dy=ev.clientY-point.y;
 if(Math.abs(dx)<42||Math.abs(dx)<1.5*Math.abs(dy))return;
 ignoreFlipUntil=Date.now()+320;shiftBrowser(dx<0?1:-1);
});
document.addEventListener('keydown',ev=>{
 if(screen!=='browse'||ev.altKey||ev.ctrlKey||ev.metaKey||!['ArrowLeft','ArrowRight'].includes(ev.key))return;
 if(shiftBrowser(ev.key==='ArrowLeft'?-1:1,'flip'))ev.preventDefault();
});
document.addEventListener('submit',ev=>{ev.preventDefault();const f=ev.target,fd=new FormData(f);
 if(f.id==='examForm')return setExamDate(clean(fd.get('examDate')));
 if(f.id==='quizForm')return scoreQuiz(fd.get('answer')??$('#quizAnswer')?.value);
 if(f.id==='answerForm'){
  const c=active();if(!c||session.show)return;
  session.typed=$('#typed')?.value.trim()||'';session.show=true;
  const stage=app.querySelector('#practiceFlip');
  if(turnFlip(stage,true,recallAnswer(c))){
   $('#reviewControls').innerHTML=reviewControls(c,modeFor(c));$('#practiceSpeak').innerHTML=speakButton(c.word);$('#ratingHelp').textContent=recallGuidance();
  }else draw();
  $('#recall-answer')?.focus({preventScroll:true});return;
 }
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
 if(f.id==='importForm'){
  let d=fd.get('deck'),name=clean(fd.get('deckName')),raw=String(fd.get('words')??''),newWeek=d===NEW_DECK;
  if(!newWeek&&!deckName(d))return toast('Выбери неделю для импорта');
  if(raw.length>IMPORT_MAX)return toast('Список слишком длинный. Раздели его на части.');
  const {cards,skip,bad}=importRows(raw,fd.get('sep'),d),good=cards.length;
  if(!good)return toast('Нет новых карточек · Дубли: '+skip+' · Некорректные: '+bad);
  if(newWeek&&!validImportName(name))return toast(name?'Выбери другое название недели':'Укажи название недели');
  if(newWeek){d=uid();db.decks.push({id:d,name});}
  db.cards.push(...cards.map(c=>({id:uid(),deck:d,...c})));
  const ok=persist();search='';deckFilter=d;route('decks');
  if(ok)return toast('Добавлено: '+good+' · Дубли: '+skip+' · Некорректные: '+bad);return;
 }
});
document.addEventListener('input',ev=>{
 if(ev.target.id==='search'){search=ev.target.value;showMatches();}
 if(['importWords','importDeckName'].includes(ev.target.id))updateImportPreview();
});
document.addEventListener('change',async ev=>{
 const x=ev.target;
 if(x.id==='trainDeck'||x.id==='trainDirection'){
  if(x.id==='trainDeck'&&(x.value==='all'||deckName(x.value)))training.deck=x.value;
  if(x.id==='trainDirection'&&['en-ru','ru-en'].includes(x.value))training.direction=x.value;
  draw();$('#'+x.id)?.focus({preventScroll:true});return;
 }
 if(x.id==='deckFilter'){
  deckFilter=x.value;draw();$('#deckFilter')?.focus({preventScroll:true});
 }
 if(x.id==='importDeck'||x.id==='importSep')updateImportPreview();
 if(x.id==='importFile'&&x.files?.[0]){
  const revision=++importRevision;
  try{
   const file=x.files[0];if(file.size>1100000||!/\.(txt|tsv|csv|json)$/i.test(file.name))throw Error();
   const raw=await file.text();
   if(revision!==importRevision||screen!=='import')return;
   if(/\.json$/i.test(file.name)){packDraft=prepareWeekPack(raw);draw();return;}
   if(raw.length>IMPORT_MAX||raw.includes('\u0000'))throw Error();
   const target=$('#importWords');if(!target)return;
   target.value=raw;updateImportPreview();target.focus();
  }catch{if(revision===importRevision&&screen==='import')toast('Не удалось прочитать файл. Выбери .txt, .tsv, .csv или пакет недель LEXI (.json).');}finally{x.value='';}
 }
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
    db=newDb;deckFilter='all';training.deck='all';search='';examDraft=null;route('home');toast('Копия восстановлена');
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
if(!openExamLink())draw();window.addEventListener('hashchange',openExamLink);
document.addEventListener('visibilitychange',refreshHome);setInterval(refreshHome,60000);
if('serviceWorker' in navigator){navigator.serviceWorker.register('./sw.js').catch(()=>{});}
