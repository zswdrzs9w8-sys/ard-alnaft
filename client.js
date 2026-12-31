const $ = selector => document.querySelector(selector), app = $('#app');
const oilSound = createGameSound('oil-land-sound');
let audioPhase='', audioSecond='', audioAnswer='';
const R = { oil:{n:'النفط',i:'🛢️'}, gas:{n:'الغاز',i:'🔥'}, gold:{n:'الذهب',i:'🪙'}, iron:{n:'الحديد',i:'⚙️'} };
const PHASES = { lobby:'اللوبي', ship:'اختيار الباخرة',interlude:'المرحلة القادمة', auction:'مزاد الأراضي', auctionResult:'نتائج المزاد', mission:'المهمة السرية', challenge:'تحدي الميناء', challengeResult:'نتائج التحدي',questions:'جولة الأسئلة',questionResult:'نتائج الأسئلة', market:'السوق والمقايضات', stocks:'سوق الأسهم', news:'نشرة الأخبار', finished:'النتيجة' };
const INTRO = [
  { image:'ships.png', title:'اختر باخرتك', text:'كل قبطان يبدأ بـ 5,000 ريال ويختار باخرة واحدة. للفوز عليك جمع جميع الموارد المطلوبة لباخرتك.' },
  { image:'lands.png', title:'مزاد الأراضي السري', text:'أمام الجميع 30 ثانية. اكتب عرضك على أرض أو أرضين، ويُخصم العرض عند تسجيله حتى لو لم تفز.' },
  { image:'lands.png', title:'اكتشف موارد أرضك', text:'بعد رسو المزاد تحصل من أرضك على نفط وغاز وذهب وحديد بكميات مخفية، ثم يقرأ كل قبطان مهمته السرية.' },
  { image:'news.png', title:'المهمة السرية', text:'بعد المزاد يقرأ كل قبطان مهمة خاصة لا يراها غيره. أنجز شرطها لتحصل على المال والموارد وصندوق عشوائي.' },
  { image:'market.png', title:'اختروا التحديات أو الأسئلة', text:'منشئ الغرفة يحدد قبل البداية: ألعاب قصيرة للجميع، أو أسئلة سهل ومتوسط وصعب بجوائز 1,000 و3,000 و5,000 ريال.' },
  { image:'market.png', title:'السوق والمقايضات', text:'اشترِ الموارد أو بِعها، وافتح صندوقًا عشوائيًا، وقدّم عروض مقايضة مباشرة للقباطنة. لا ينتقل أحد حتى ينتهي الجميع.' },
  { image:'news.png', title:'الأسهم والنشرة', text:'استثمر في أسهم النفط والغاز والذهب والحديد. تتغير الأسعار كل لعبة وكل جولة، ثم تعرض النشرة أبرز الأحداث.' },
  { image:'ships.png', title:'كيف تفوز؟', text:'راقب احتياجاتك من زر «باخرتي». عندما تجمع جميع الموارد أرسل الباخرة فورًا؛ أول قبطان يرسلها يفوز وتتوقف اللعبة.' }
];

const IS_DEMO = location.pathname.endsWith('/demo.html');
const DEMO_DIFFICULTY = new URLSearchParams(location.search).get('difficulty') === 'hard' ? 'hard' : 'easy';
const SESSION_KEY = IS_DEMO ? `oil-land-demo-${DEMO_DIFFICULTY}-session` : 'oil-land-session';
const QUESTION_HISTORY_KEY = IS_DEMO ? `oil-land-demo-${DEMO_DIFFICULTY}-used-questions-v2` : 'oil-land-used-questions-v2';
let session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
let menuRevision = 0;
let state = null, poller = null, clock = null, lastRender = '', challengeLocal = null;
const bidDrafts = new Map();
let bidQueue = Promise.resolve();
let requestVersion = 0;
let rewardTimer, currentReward, boxBuying = false;
let modalOpener;
const seenRewards = new Set(readList('oil-land-seen-rewards'));
const fmt = number => new Intl.NumberFormat('ar-SA').format(number || 0);

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const normalizeDigits = text => String(text).replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16));
function readList(key, storage = localStorage) {
  try {
    const values = JSON.parse(storage.getItem(key) || '[]');
    return Array.isArray(values) ? values : [];
  } catch { return []; }
}
function saveHistory(next) {
  if (!next.host || !next.usedQuestionIds?.length) return;
  try {
    const history = new Set([...readList(QUESTION_HISTORY_KEY), ...next.usedQuestionIds]);
    localStorage.setItem(QUESTION_HISTORY_KEY, JSON.stringify([...history]));
  } catch {}
}

function toast(text){const element=$('#toast');element.textContent=text;element.classList.add('show');setTimeout(()=>element.classList.remove('show'),2600)}
async function api(action, extra = {}) {
  const change = action !== 'state';
  if (change) requestVersion++;
  try {
    const payload = { action, ...extra };
    if (session) Object.assign(payload, { code: session.code, token: session.token });
    const response = await fetch('/api/game', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'تعذر تنفيذ الطلب');
    const next = data.state || data;
    saveHistory(next);
    return ['create','join','demo'].includes(action) ? data : next;
  } finally {
    if (change) requestVersion++;
  }
}
function saveSession(value){session=value;localStorage.setItem(SESSION_KEY,JSON.stringify(value))}
function clearSession(){menuRevision++;session=null;state=null;cancelBidDrafts();closeModal();localStorage.removeItem(SESSION_KEY);clearInterval(poller);clearInterval(clock);if(IS_DEMO){location.href=`/demo.html${DEMO_DIFFICULTY==='hard'?'?difficulty=hard':''}`;return}history.replaceState({},'', '/');home()}

function openMainMenu(){
  if(IS_DEMO){location.href='/';return}
  if(state&&state.phase!=='finished'&&!confirm('ترجع للقائمة الرئيسية؟ تقدر تتابع غرفتك من القائمة.'))return;
  menuRevision++;
  clearInterval(poller);clearInterval(clock);
  closeModal();
  state=null;lastRender='';challengeLocal=null;cancelBidDrafts();
  history.replaceState({},'','/');
  home()
}

async function resumeSession(){
  if(!session)return home();
  try{
    app.innerHTML=`<div class="screen direct-start"><div class="noise"></div><div class="waiting-radar"></div><h2>جارٍ العودة إلى الغرفة ${session.code}…</h2></div>`;
    await refresh();
    if(state)startPolling();
  }catch(error){toast(error.message);clearSession()}
}

function home(){
  const code=new URLSearchParams(location.search).get('room')?.toUpperCase();
  app.innerHTML=`<div class="screen oil-home"><div class="noise"></div><div class="oil-home-glow"></div><main class="oil-home-layout"><section class="oil-home-brand"><span class="home-kicker">لعبة الاقتصاد والمغامرة</span><h1>أرض<br><b>النفط</b></h1><p>اجمع الموارد، نافس في المزادات، سيطر على السوق، وأرسل باخرتك قبل الجميع.</p><div class="home-features"><span>🛢️ مزادات</span><span>🚢 بواخر</span><span>📈 أسهم</span><span>🎮 تحديات</span></div></section><section class="home-command"><div class="home-command-head"><small>${code?'دعوة إلى غرفة':'ميناء الانطلاق'}</small><h2>${code?`الغرفة ${code}`:'اختر وجهتك'}</h2></div>${code?`<div class="direct-join"><div class="room-chip">رمز الغرفة ${code}</div><label>اسم القبطان<input id="captainName" class="input" maxlength="20" placeholder="اكتب اسمك هنا"></label><button class="home-action primary" onclick="joinRoom('${code}')"><i>⚓</i><span><b>دخول اللعبة</b><small>الانضمام إلى القباطنة</small></span><em>←</em></button><button class="home-action quiet" onclick="history.replaceState({},'', '/');home()"><i>⌂</i><span><b>العودة للواجهة</b></span></button></div>`:`<div class="home-action-list">${session?`<button class="home-action primary" onclick="resumeSession()"><i>↻</i><span><b>متابعة الغرفة السابقة</b><small>الغرفة ${session.code}</small></span><em>←</em></button>`:''}<button class="home-action ${session?'':'primary'}" onclick="showIntro(0,false)"><i>＋</i><span><b>غرفة جديدة</b><small>شاهد الشرح المصور ثم أنشئ الغرفة</small></span><em>←</em></button><button class="home-action" onclick="showJoin()"><i>⚓</i><span><b>دخول اللعبة</b><small>لديك رمز غرفة جاهز</small></span><em>←</em></button><button class="home-action" type="button" onclick="showBotMode()"><i aria-hidden="true">🤖</i><span><b>العب ضد البوتات</b><small>العب لوحدك ضد ٣ قباطنة آليين</small></span><em aria-hidden="true">←</em></button><button class="home-action" onclick="showIntro(0,true)"><i>؟</i><span><b>كيفية اللعب</b><small>شرح واضح ومصور لجميع المراحل</small></span><em>←</em></button>${session?`<button class="home-action quiet" onclick="clearSession()"><i>×</i><span><b>نسيان الغرفة السابقة</b></span></button>`:''}</div><div id="joinArea"></div>`}</section></main><footer class="oil-home-footer"><a class="jamah-return" href="https://jamah-games.netlify.app/">العودة إلى جَمْعَه</a><span>من 2 إلى 10 قباطنة</span><span>كل لاعب من جواله</span><span>لا يحتاج جهاز عرض</span></footer></div>`;
}
function showBotMode() {
  openModal(`<h2>العب ضد البوتات</h2><p>اختر مستوى المباراة.</p>
    <div class="home-action-list bot-mode-options">
      <a class="home-action" href="/demo.html"><i aria-hidden="true">⚓</i><span><b>سهل</b><small>متطلبات الباخرة الأساسية</small></span><em aria-hidden="true">←</em></a>
      <a class="home-action" href="/demo.html?difficulty=hard"><i aria-hidden="true">🔥</i><span><b>صعب</b><small>متطلبات الباخرة مضاعفة</small></span><em aria-hidden="true">←</em></a>
    </div>`, 'العب ضد البوتات');
}
function showCreate(){$('#joinArea').innerHTML=`<div class="join-box home-join-box"><button class="join-close" onclick="$('#joinArea').innerHTML=''">×</button><h3>إنشاء غرفة جديدة</h3><label>اسم القبطان<input id="creatorName" class="input" maxlength="20" placeholder="اكتب اسمك"></label><p class="create-choice-title">ماذا تريد بين المهمة والسوق؟</p><div class="mode-choice"><label><input type="radio" name="activityMode" value="challenge" checked><span>🎮<b>تحديات الميناء</b><small>ثلاث ألعاب قصيرة جديدة</small></span></label><label><input type="radio" name="activityMode" value="questions"><span>❓<b>أسئلة المعرفة</b><small>سهل ومتوسط وصعب</small></span></label></div><button class="btn" onclick="createRoom()">إنشاء الغرفة والدخول</button></div>`;$('#creatorName')?.focus()}
function showJoin(){$('#joinArea').innerHTML=`<div class="join-box home-join-box"><button class="join-close" onclick="$('#joinArea').innerHTML=''">×</button><h3>دخول غرفة موجودة</h3><label>رمز الغرفة<input id="roomCode" class="input" maxlength="5" placeholder="مثال: A7B3C"></label><label>اسم القبطان<input id="captainName" class="input" maxlength="20" placeholder="اكتب اسمك"></label><button class="btn" onclick="joinRoom()">دخول اللعبة</button></div>`;$('#roomCode')?.focus()}
function showQuickGuide(){openModal(`<span class="step">شرح سريع</span><h2>كيف تلعب أرض النفط؟</h2><div class="quick-guide"><div><i>1</i><span><b>ادخل من جوالك</b><small>منشئ الغرفة لاعب مثل الجميع، ولا تحتاج اللعبة إلى جهاز عرض.</small></span></div><div><i>2</i><span><b>اختر باخرتك وزايد</b><small>اجمع احتياجات باخرتك من الأراضي خلال المزاد السري.</small></span></div><div><i>3</i><span><b>اقرأ مهمتك</b><small>نفّذ هدفك السري لتحصل على مال وموارد وصندوق عشوائي.</small></span></div><div><i>4</i><span><b>نافس في تحدي الميناء</b><small>لعبة قصيرة مختلفة كل جولة؛ الدقة أولًا ثم السرعة تحددان المراكز.</small></span></div><div><i>5</i><span><b>تاجر واستثمر</b><small>لا تنتقل أي مرحلة حتى يصبح الجميع جاهزين، وأول من يرسل باخرته يفوز.</small></span></div></div><button class="btn order-confirm" onclick="closeModal()">فهمت — جاهز للعب</button>`)}
function showIntro(index,viewOnly=false){const slide=INTRO[index];app.innerHTML=`<div class="screen intro-screen"><div class="noise"></div><section class="intro-card"><div class="intro-picture" style="background-image:linear-gradient(180deg,transparent,#07161ddd),url('${slide.image}')"></div><div class="intro-copy"><span class="step">شرح اللعبة ${index+1} من ${INTRO.length}</span><h1>${slide.title}</h1><p>${slide.text}</p><div class="intro-dots">${INTRO.map((_,i)=>`<i class="${i===index?'active':''}"></i>`).join('')}</div><div class="intro-actions">${index?`<button class="btn ghost" onclick="showIntro(${index-1},${viewOnly})">السابق</button>`:'<button class="btn ghost" onclick="home()">رجوع</button>'}${index<INTRO.length-1?`<button class="btn" onclick="showIntro(${index+1},${viewOnly})">التالي</button>`:viewOnly?'<button class="btn" onclick="home()">فهمت</button>':'<button class="btn" onclick="home();setTimeout(showCreate)">إنشاء الغرفة</button>'}</div></div></section></div>`}
async function createRoom(){try{const name=($('#creatorName')?.value||'').trim(),mode=document.querySelector('input[name="activityMode"]:checked')?.value||'challenge';if(!name)return toast('اكتب اسم القبطان');const data=await api('create',{name,mode,usedQuestionIds:readList(QUESTION_HISTORY_KEY)});saveSession({code:data.code,token:data.token,role:'player'});state=data.state;startPolling();render()}catch(error){toast(error.message)}}
async function createDemo(){try{app.innerHTML=`<div class="screen direct-start"><div class="noise"></div><div class="waiting-radar"></div><h2>جارٍ تجهيز ثلاثة قباطنة آليين — المستوى ${DEMO_DIFFICULTY==='hard'?'الصعب':'السهل'}…</h2></div>`;const used=readList(QUESTION_HISTORY_KEY);const data=await api('demo',{usedQuestionIds:used,difficulty:DEMO_DIFFICULTY});saveSession({code:data.code,token:data.token,role:'player',demo:true,difficulty:DEMO_DIFFICULTY});state=data.state;startPolling();render()}catch(error){toast(error.message)}}
async function joinRoom(forced){try{const code=(forced||$('#roomCode')?.value||'').trim().toUpperCase(),name=$('#captainName').value.trim();if(!code||!name)return toast('اكتب الرمز واسم القبطان');session={code,token:'',role:'player'};const data=await api('join',{name});saveSession({code,token:data.token,role:'player'});state=data.state;startPolling();render()}catch(error){session=null;toast(error.message)}}
async function refresh() {
  if (!session) return;
  const revision = menuRevision, version = requestVersion;
  try {
    const next = await api('state');
    if (revision !== menuRevision || version !== requestVersion) return;
    const signature = JSON.stringify(next);
    state = next;
    if (signature !== lastRender) {
      lastRender = signature;
      render();
    }
    updateClock();
  } catch (error) {
    if (revision !== menuRevision) return;
    toast(error.message);
    if (/غير موجودة|رمز/.test(error.message)) clearSession();
  }
}
function startPolling() {
  clearInterval(poller); poller = setInterval(refresh, 750);
  clearInterval(clock); clock = setInterval(updateClock, 250);
}
function updateClock() {
  const element = $('#globalClock');
  if (!element || !state) return;
  const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
  if (state.deadline && left>0 && left<=3 && audioSecond!==state.deadline+':'+left) {
    audioSecond=state.deadline+':'+left;
    oilSound.play('tick');
  }
  const minutes = String(Math.floor(left / 60)).padStart(2, '0');
  const seconds = String(left % 60).padStart(2, '0');
  for (const clock of [element, $('#modalClock')].filter(Boolean)) {
    clock.textContent = state.deadline ? `${minutes}:${seconds}` : '—';
    clock.parentElement.classList.toggle('danger', Boolean(state.deadline) && left <= 10);
  }
  if ($('#phaseCount')) $('#phaseCount').textContent = left;
}
function gameHeader() {
  const tools = state.me && state.phase !== 'lobby' ? `<nav class="oil-game-tools" aria-label="أدوات القبطان">
    <button type="button" onclick="openMyShip()"><span aria-hidden="true">🚢</span>باخرتي</button>
    <button type="button" onclick="openMyMission()"><span aria-hidden="true">📜</span>مهمتي</button>
    <button type="button" onclick="openCalculator()"><span aria-hidden="true">▦</span>آلة حاسبة</button>
  </nav>` : '';
  return `<header class="topbar oil-game-header"><div class="oil-top-line">
    <div class="logo">أرض النفط <small>#${state.code}</small></div>
    <div class="clock-ring" aria-label="الوقت المتبقي"><small>الوقت</small><b dir="ltr" id="globalClock">—</b></div>
    <button class="btn ghost oil-menu" type="button" onclick="openMainMenu()">القائمة الرئيسية</button>
    </div><div class="oil-top-details"><span>${PHASES[state.phase]}</span><span>الجولة ${fmt(state.round)}</span>
    <span>${state.difficulty==='hard'?'صعب':'سهل'}</span>
    ${state.me?`<span>الرصيد <b id="headerCash">${fmt(state.me.cash)}</b></span>`:''}</div>${tools}</header>`;
}
function shell(content,bg=''){app.innerHTML=`<div class="screen online-screen"><div class="noise"></div>${bg}${gameHeader()}<main class="main">${content}</main></div>`;updateClock()}
function progressStatus(player){if(state.phase==='ship')return player.shipChosen?'جاهز':'يختار الباخرة';if(state.phase==='auction')return 'يضع عروضه سرًا';if(state.phase==='auctionResult')return player.auctionSeen?'جاهز':'يراجع النتائج';if(state.phase==='mission')return player.missionRead?'جاهز':'يقرأ المهمة';if(state.phase==='challenge')return player.challengeDone?'أنهى التحدي':'يلعب الآن';if(state.phase==='questions')return player.questionDone?'أجاب':'يختار سؤاله';if(['challengeResult','questionResult','market','stocks','news'].includes(state.phase))return player.stageDone?'جاهز':'لم يجهز';return player.connected?'متصل':'غير متصل'}
function playerList(){return `<div class="online-players">${state.players.map(player=>`<div class="online-player ${player.connected?'':'offline'} ${progressStatus(player).includes('انته')||progressStatus(player).includes('اختار')||progressStatus(player).includes('قرأ')||progressStatus(player).includes('أجاب')||progressStatus(player).includes('امتلك')?'done':''}"><i>${player.bot?'🤖':player.hasLand?'⛽':player.shipChosen?'🚢':'⚓'}</i><b>${esc(player.name)}</b><small>${player.bot?'قبطان آلي • ':''}${progressStatus(player)}</small></div>`).join('')}</div>`}
function waitingCard(title,text){return `<section class="reveal wait-card"><div class="waiting-radar"></div><span class="step">الجميع يتحرك معًا</span><h2>${title}</h2><p>${text}</p>${playerList()}</section>`}
function modeSetting(){return `<section class="difficulty-setting activity-setting"><div><span class="step">نوع الجولة الوسطية</span><h3>تحديات أم أسئلة؟</h3></div><button class="difficulty-option ${state.activityMode==='challenge'?'selected':''}" onclick="setActivityMode('challenge')"><i>🎮</i><span><b>تحديات</b><small>ثلاث ألعاب جديدة</small></span></button><button class="difficulty-option ${state.activityMode==='questions'?'selected':''}" onclick="setActivityMode('questions')"><i>❓</i><span><b>أسئلة</b><small>سهل ووسط وصعب</small></span></button></section>`}

function render() {
  if (!state) { audioPhase=''; audioAnswer=''; return home(); }
  const phaseKey=state.code+':'+state.round+':'+state.phase;
  const answerKey=state.me?.questionDone&&state.me.question?.id;
  if (answerKey && answerKey!==audioAnswer) oilSound.play(state.me.questionCorrect?'success':'miss');
  audioAnswer=answerKey||'';
  if (phaseKey!==audioPhase) {
    const cue={auction:'open',auctionResult:'reveal',mission:'open',questions:'open',market:'lock',news:'reveal',finished:'win'}[state.phase];
    if(cue)oilSound.play(cue);
    audioPhase=phaseKey;
  }
  if (state.phase === 'auction' && $('#liveAuction')?.dataset.auctionRound === String(state.round)) {
    syncAuctionFields();
  } else {
    if (state.phase !== 'auction') cancelBidDrafts();
    if (state.me) renderPlayer(); else renderHost();
  }
  showNextReward();
}
function renderHost(){
  if(state.phase==='lobby')return hostLobby();
  if(state.phase==='auction')return hostAuction();
  if(state.phase==='auctionResult')return auctionResult(true);
  if(state.phase==='news')return newsScreen(true);
  if(state.phase==='finished')return resultScreen();
  const extra=state.phase==='market'?marketBoard():state.phase==='stocks'?stockBoard(true):'';
  shell(`<section class="host-stage"><span class="step">شاشة العرض</span><h1>${PHASES[state.phase]}</h1><p>${esc(state.message)}</p>${playerList()}${extra}<button class="btn host-next" onclick="advance()">إنهاء الوقت والانتقال</button></section>`,['market','stocks'].includes(state.phase)?'<div class="market-bg"></div>':'');
}
function hostLobby(){const joinUrl=`${location.origin}/?room=${state.code}`;shell(`<section class="lobby-layout"><div><span class="step">غرفة جديدة</span><h1>امسح الباركود وانضم</h1><div class="code-big">${state.code}</div><p>${state.players.length} قباطنة متصلون</p><section class="difficulty-setting"><div><span class="step">إعداد اللعبة</span><h3>اختر مستوى الصعوبة</h3></div><button class="difficulty-option ${state.difficulty==='easy'?'selected':''}" onclick="setDifficulty('easy')"><i>🌿</i><span><b>سهل</b><small>متطلبات البواخر الأساسية</small></span></button><button class="difficulty-option hard ${state.difficulty==='hard'?'selected':''}" onclick="setDifficulty('hard')"><i>🔥</i><span><b>صعب</b><small>متطلبات جميع البواخر ×2</small></span></button></section>${playerList()}<button class="btn" ${state.players.length<2?'disabled':''} onclick="startGame()">ابدأ اللعبة للجميع</button><button class="btn ghost" onclick="clearSession()">إغلاق الغرفة</button></div><div class="qr-card"><img src="/api/qr?text=${encodeURIComponent(joinUrl)}" alt="باركود الدخول"><small>${joinUrl}</small></div></section>`,`<div class="lands-bg"></div>`)}
function auctionGrid({ result = false, host = false } = {}) {
  const cards = state.auction.lands.map((land, index) => {
    const outcome = result ? state.auction.results.find(item => item.landIndex === index) : null;
    const sold = outcome && !outcome.skipped;
    const body = result ? sold ? `<div class="land-winner"><small>العرض الفائز</small>
      <strong>${esc(outcome.name)}</strong><b>${fmt(outcome.amount)} ريال</b></div>
      <ul class="land-history" aria-label="جميع المزايدات">${outcome.bids.map((offer, rank) =>
        `<li><span>${esc(offer.name)}${rank === 0 ? ' · الفائز' : ''}</span><b>${fmt(offer.amount)} ريال</b></li>`
      ).join('')}</ul>${outcome.playerId === state.me?.id ? `<div class="won-land-loot">مواردك ${Object.keys(R).map(key => `<span>${R[key].i} +${fmt(outcome.loot[key])}</span>`).join('')}</div>` : ''}`
      : '<div class="land-no-bids">لم يزاود عليها أحد</div>'
      : host ? '' : `<label class="land-bid-field">عرضك بالريال
        <input id="landBid${index}" data-land="${index}" type="text" inputmode="numeric" maxlength="15"
          placeholder="من ٢٠٠ ريال" autocomplete="off" oninput="editLandBid(this)" onblur="flushLandBid(${index})"
          onkeydown="if(event.key==='Enter'){event.preventDefault();flushLandBid(${index});this.blur()}"></label>
        <p class="land-bid-status" id="bidStatus${index}" aria-live="polite"></p>`;
    return `<article class="auction-land ${sold ? 'land-sold' : ''}">
      <div class="land-no">${fmt(index+1)}</div><h3>${esc(land.name)}</h3><p>${esc(land.description)}</p>${body}</article>`;
  });
  return `<div class="simultaneous-auction" ${!result?'id="liveAuction" data-auction-round="'+state.round+'"':''}>${cards.join('')}</div>`;
}
function hostAuction() {
  shell(`<div class="stage-head"><div><h2>مزاد ${fmt(state.auction.lands.length)} أراضٍ</h2>
    <p>تظهر العروض بعد إغلاق المزاد.</p></div></div>${auctionGrid({host:true})}${playerList()}`);
}

function marketBoard(){return `<div class="market-public">${Object.keys(R).map(key=>{const change=state.lastChanges[key],up=change>=0;return `<div><span>${R[key].i} ${R[key].n}</span><b>${fmt(state.prices[key])}</b><small class="market-trend ${up?'up':'down'}">${up?'▲ غلا':'▼ رخص'} ${Math.abs(change).toFixed(1)}%</small></div>`}).join('')}</div>`}

function renderPlayer(){if(state.phase==='lobby')return playerLobby();if(state.phase==='interlude')return interludeScreen();if(state.phase==='ship')return chooseShip();if(state.phase==='auction')return playerAuction();if(state.phase==='auctionResult')return auctionResult(false);if(state.phase==='mission')return secretMission();if(state.phase==='challenge')return challengeGame();if(state.phase==='challengeResult')return challengeResult();if(state.phase==='questions')return questionRound();if(state.phase==='questionResult')return questionResult();if(state.phase==='market')return market();if(state.phase==='stocks')return stocks();if(state.phase==='news')return newsScreen(false);if(state.phase==='finished')return resultScreen()}
function playerLobby(){const joinUrl=`${location.origin}/?room=${state.code}`;shell(`<section class="lobby-layout"><div><span class="step">أهلًا ${esc(state.me.name)}</span><h1>${state.host?'غرفتك جاهزة':'تم انضمامك للغرفة'}</h1><div class="code-big">${state.code}</div><p>${state.players.length} قباطنة متصلون</p>${state.host?`<section class="difficulty-setting"><div><span class="step">إعداد اللعبة</span><h3>اختر مستوى الصعوبة</h3></div><button class="difficulty-option ${state.difficulty==='easy'?'selected':''}" onclick="setDifficulty('easy')"><i>🌿</i><span><b>سهل</b><small>متطلبات البواخر الأساسية</small></span></button><button class="difficulty-option hard ${state.difficulty==='hard'?'selected':''}" onclick="setDifficulty('hard')"><i>🔥</i><span><b>صعب</b><small>متطلبات البواخر ×2</small></span></button></section>${modeSetting()}`:''}${playerList()}${state.host?`<button class="btn" ${state.players.length<2?'disabled':''} onclick="startGame()">ابدأ اللعبة</button>`:'<p class="muted">بانتظار منشئ الغرفة ليبدأ اللعبة.</p>'}<button class="btn ghost" onclick="clearSession()">مغادرة الغرفة</button></div><div class="qr-card"><img src="/api/qr?text=${encodeURIComponent(joinUrl)}" alt="باركود الدخول"><small>${joinUrl}</small></div></section>`,`<div class="lands-bg"></div>`)}
function interludeScreen(){const x=state.interlude||{title:'المرحلة التالية',subtitle:'استعدوا'};shell(`<section class="phase-announcement"><div class="phase-rings"></div><span>بعد لحظات</span><h1>${x.title}</h1><p>${x.subtitle}</p><div class="phase-count" id="phaseCount">3</div>${playerList()}</section>`);const tick=()=>{const e=$('#phaseCount');if(e)e.textContent=Math.max(0,Math.ceil((state.deadline-Date.now())/1000))};tick()}
function chooseShip(){if(state.me.ship)return shell(waitingCard('تم اختيار باخرتك','لن يبدأ المزاد حتى يختار جميع القباطنة.'));shell(`<div class="stage-head"><div><span class="step">${state.difficulty==='hard'?'المستوى الصعب — المتطلبات مضاعفة':'المستوى السهل'}</span><h2>اختر باخرتك</h2><p>اختيارك نهائي، والفوز بإكمال جميع احتياجاتها.</p></div></div><div class="grid ships">${state.ships.map((ship,index)=>`<article class="card"><div class="ship-img s${index+1}"></div><div class="card-body"><h3>${ship.name}</h3><div class="requirements">${Object.entries(ship.need).map(([key,value])=>`<div class="req"><span>${R[key].i}</span>${value} ${R[key].n}</div>`).join('')}</div><button class="btn" onclick="chooseShipAction('${ship.id}')">اختيار هذه الباخرة</button></div></article>`).join('')}</div>`)}
function playerAuction() {
  shell(`<div class="stage-head"><div><h2>مزاد ${fmt(state.auction.lands.length)} أراضٍ</h2>
    <p>اكتب مبلغك على أرض أو أرضين. يُسجّل العرض بعد لحظة من توقف الكتابة ويُخصم من رصيدك. عند رفعه يُخصم الفرق فقط، وتبقى العروض سرية حتى نهاية المزاد.</p>
    <small>العروض المسجّلة لا تُسترد عند الخسارة.</small></div></div>
    <div class="bid-limit-status">عروضك <b id="bidCount">٠ / ٢</b></div>
    ${auctionGrid()}`, '<div class="lands-bg"></div>');
  syncAuctionFields();
}
function auctionResult(host = false) {
  const count = state.auction.results.filter(item => item.playerId === state.me?.id).length;
  const summary = count ? `فزت في ${fmt(count)} من الأراضي المعروضة.` : 'راجع العروض الفائزة والنتائج على كل أرض.';
  shell(`<div class="stage-head"><div><h2>نتائج مزاد الأراضي</h2><p>${summary}</p></div></div>
    ${auctionGrid({result:true,host})}${playerList()}
    ${host ? '' : state.me.auctionSeen ? '<p class="muted result-wait">أنت جاهز — ننتظر بقية القباطنة.</p>' :
      '<button class="btn result-seen" onclick="markAuctionSeen()">شاهدت النتائج — جاهز</button>'}`, '<div class="lands-bg"></div>');
}
function secretMission(){if(state.me.missionRead)return shell(waitingCard('أنت جاهز','تبدأ المرحلة التالية عندما يضغط جميع القباطنة «جاهز».'));const mission=state.me.mission;shell(`<section class="mission-reveal"><div class="mission-seal">!</div><span class="step">سري للغاية</span><h1>${mission.title}</h1><p>${mission.text}</p><div class="mission-reward">المكافأة: <b>${missionReward(mission)}</b></div><button class="btn" onclick="markMissionRead()">قرأت المهمة — جاهز</button></section>`)}
function challengeGame(){const game=state.challenge;if(state.me.challengeDone)return shell(waitingCard('أنهيت تحدي الميناء','ننتظر بقية القباطنة حتى تظهر النتائج والترتيب.'));const instructions={cargoSort:'وصّل كل مادة إلى منشأتها الصحيحة',theft:'احفظ تفاصيل الميناء؛ سيُسرق شيء بعد 10 ثوانٍ'};shell(`<section class="question-box challenge-box"><span class="step">🎮 ${game.title}</span><h3>${instructions[game.type]}</h3><div id="miniGame" class="mini-game"></div><div class="challenge-prizes"><span>🥇 5,000 + صندوق</span><span>🥈 3,000 + صندوق</span><span>🥉 2,000 + صندوق</span><span>✅ البقية 1,000</span></div></section>`);setTimeout(()=>initMiniGame(game),50)}
function initMiniGame(game){challengeLocal={started:Date.now(),game,index:0,correct:0};const box=$('#miniGame');if(!box)return;if(game.type==='cargoSort')return showCargoItem();showTheftScene(false)}
function showCargoItem(){const game=challengeLocal.game;if(challengeLocal.index>=game.items.length)return completeMini(challengeLocal.correct>=10);const key=game.items[challengeLocal.index],icons={oil:'🛢️',gas:'🔥',gold:'🪙',iron:'⚙️'},targets={oil:'خزان النفط',gas:'آلة الحرق',gold:'منجم الذهب',iron:'المصنع'};$('#miniGame').innerHTML=`<div class="cargo-source"><span>${icons[key]}</span><b>${R[key].n}</b><small>اختر المنشأة المناسبة</small></div><div class="facility-grid">${Object.keys(targets).map(k=>`<button onclick="sendCargo('${k}')"><i>${icons[k]}</i><b>${targets[k]}</b></button>`).join('')}</div><div class="mini-score">${challengeLocal.index+1}/${game.items.length} — الصحيح <b>${challengeLocal.correct}</b></div>`}
function sendCargo(target){if(target===challengeLocal.game.items[challengeLocal.index])challengeLocal.correct++;challengeLocal.index++;showCargoItem()}
const theftIcons={مرساة:'⚓', 'برميل نفط':'🛢️',خوذة:'⛑️',بوصلة:'🧭',حبل:'🪢',فانوس:'🏮',صندوق:'📦',مفتاح:'🔑','عجلة قيادة':'☸️',منظار:'🔭',سمكة:'🐟',قارورة:'🧪'};
function showTheftScene(missing){const game=challengeLocal.game,items=game.scene.filter(x=>!missing||x!==game.missing);$('#miniGame').innerHTML=`<div class="theft-scene ${missing?'after':''}">${items.map((x,i)=>`<span style="--n:${i}">${theftIcons[x]}<small>${x}</small></span>`).join('')}</div>${missing?`<h4>تمت سرقة شيء… ما هو؟</h4><div class="theft-answer"><input id="stolenItem" class="input" placeholder="اكتب الشيء المسروق"><button class="btn" onclick="answerTheft()">اعتماد الإجابة</button></div>`:'<div class="memory-countdown">احفظ المشهد جيدًا — سيختفي بعد 10 ثوانٍ</div>'}`;if(!missing)setTimeout(()=>{if(challengeLocal&&!challengeLocal.done)showTheftScene(true)},10000)}
function answerTheft(){const norm=s=>String(s||'').trim().replace(/^ال/,'').replace(/ة/g,'ه'),given=norm($('#stolenItem')?.value),answer=norm(challengeLocal.game.missing);if(!given)return toast('اكتب اسم الشيء المفقود أولًا');completeMini(given===answer||given.includes(answer))}
async function completeMini(success){if(!challengeLocal||challengeLocal.done)return;challengeLocal.done=true;const duration=Date.now()-challengeLocal.started;try{state=await api('submitChallenge',{success,duration});render()}catch(error){toast(error.message)}}
function challengeResult(){const success=state.me.challengeSuccess,rank=state.me.challengeRank,reward=state.me.challengeReward;const title=success?(rank<=3?`المركز ${rank}`:'نجحت في التحدي'):'لم توفّق في التحدي';shell(`<section class="answer-reveal ${success?'correct':'wrong'}"><div class="answer-burst"></div><div class="answer-symbol">${success?(rank===1?'🥇':rank===2?'🥈':rank===3?'🥉':'✓'):'×'}</div><span class="step">نتيجة تحدي الميناء</span><h1>${title}</h1><p>${success?`حصلت على <b>${fmt(reward)} ريال</b>${rank<=3?' وصندوق عشوائي':''}.`:'لم تحصل على جائزة هذه الجولة.'}</p>${playerList()}${state.me.stageDone?'<p class="muted">أنت جاهز — ننتظر بقية القباطنة.</p>':'<button class="btn" onclick="readyPhase()">جاهز للمتابعة</button>'}</section>`)}
function levelDisabled(level) {
  return state.questionLevels.includes(level) ? '' : 'disabled title="انتهت الأسئلة الجديدة في هذا المستوى"';
}
function questionRound(){if(state.me.questionDone)return shell(waitingCard(state.me.question ? 'تم تسجيل إجابتك' : 'لا توجد أسئلة جديدة','ننتظر بقية القباطنة حتى تظهر النتائج.'));if(!state.me.question)return shell(`<section class="question-levels"><span class="step">جولة الأسئلة</span><h1>اختر مستوى واحدًا</h1><p>كلما زادت الصعوبة زادت الجائزة.</p><div><button onclick="chooseQuestion('easy')" ${levelDisabled('easy')}><i>🌿</i><b>سهل</b><strong>1,000 ريال</strong></button><button onclick="chooseQuestion('medium')" ${levelDisabled('medium')}><i>⚓</i><b>متوسط</b><strong>3,000 ريال</strong></button><button onclick="chooseQuestion('hard')" ${levelDisabled('hard')}><i>🔥</i><b>صعب</b><strong>5,000 ريال</strong></button></div></section>`);const q=state.me.question;shell(`<section class="knowledge-question"><span class="step">سؤال ${q.level==='easy'?'سهل':q.level==='medium'?'متوسط':'صعب'}</span><h2>${q.q}</h2><div class="knowledge-answers">${q.a.map((answer,i)=>`<button onclick="answerQuestion(${i})"><b>${i+1}</b>${answer}</button>`).join('')}</div></section>`)}
function questionResult(){const ok=state.me.questionCorrect,reward=state.me.questionReward,q=state.me.question;shell(`<section class="answer-reveal ${ok?'correct':'wrong'}"><div class="answer-burst"></div><div class="answer-symbol">${ok?'✓':'×'}</div><span class="step">نتيجة جولة الأسئلة</span><h1>${ok?'إجابة صحيحة':q?'إجابة خاطئة':'انتهت فرصة السؤال'}</h1><p>${ok?`ربحت <b>${fmt(reward)} ريال</b>`:q?`الإجابة الصحيحة: <b>${q.a[q.c]}</b>`:'لم يُعرض عليك سؤال جديد في هذه الجولة.'}</p>${playerList()}${state.me.stageDone?'<p class="muted">أنت جاهز — ننتظر بقية القباطنة.</p>':'<button class="btn" onclick="readyPhase()">جاهز للمتابعة</button>'}</section>`)}

function resourceBar(){return `<div class="resource-bar"><div>💰 <b>${fmt(state.me.cash)}</b></div>${Object.keys(R).map(key=>`<div>${R[key].i} <b>${state.me.res[key]}</b></div>`).join('')}</div>`}
function phaseFinishButton(){return `<section class="finish-strip"><div><b>خلصت؟</b><span>بعد الضغط تنتظر بقية القباطنة ولا يمكنك تنفيذ عمليات جديدة.</span></div><button class="btn" onclick="finishPhase()">انتهيت من هذه المرحلة</button></section>`}
function market(){if(state.me.stageDone)return shell(`${resourceBar()}${waitingCard('انتهيت من السوق','ننتقل إلى الأسهم عند انتهاء الجميع أو انتهاء الوقت.')}`,'<div class="market-bg"></div>');shell(`${resourceBar()}<div class="stage-head"><div><span class="step">السوق للجميع</span><h2>بيع، اشترِ وقايض</h2><p>راقب ما غلا وما رخص، ثم نفّذ صفقاتك قبل انتهاء الوقت.</p></div></div><div class="market-resource-grid">${Object.keys(R).map(key=>{const change=state.lastChanges[key],up=change>=0;return `<article class="market-resource"><i>${R[key].i}</i><h3>${R[key].n}</h3><div class="market-trend ${up?'up':'down'}">${up?'▲ غلا':'▼ رخص'} ${Math.abs(change).toFixed(1)}%</div><b>${fmt(state.prices[key])}</b><small>للشراء • البيع ${fmt(Math.floor(state.prices[key]*.78))}</small><div><button class="mini" onclick="openMarketOrder('${key}','buy')">شراء</button><button class="mini sell" onclick="openMarketOrder('${key}','sell')">بيع</button></div></article>`}).join('')}</div><article class="mystery-box-card"><div class="mystery-box">?</div><div><span class="step">مخاطرة السوق</span><h2>الصندوق العشوائي</h2><p>قد تحصل على نفط أو غاز أو حديد أو ذهب، أو يكون الصندوق فارغًا.</p></div><div><b>${fmt(state.boxPrice)} ريال</b><button class="btn" onclick="buyMysteryBox()">شراء وفتح الصندوق</button></div></article><section class="captains-council"><div class="council-head"><div><span class="step">مجلس القباطنة</span><h2>المقايضات المباشرة</h2></div><button class="btn propose-btn" onclick="openTrade()">＋ قدّم عرضك</button></div>${tradeInbox()}${state.me.outgoingTrades.length?`<h3>عروضك المرسلة</h3>${state.me.outgoingTrades.map(trade=>`<div class="trade-line">إلى ${esc(state.players.find(player=>player.id===trade.to)?.name)}: ${tradeItem(trade.give,trade.giveQty)} مقابل ${tradeItem(trade.want,trade.wantQty)}<small>بانتظار الرد</small></div>`).join('')}`:''}</section>${phaseFinishButton()}`,`<div class="market-bg"></div>`)}
function tradeInbox(){if(!state.me.incomingTrades.length)return '<p class="muted">لا توجد عروض واردة الآن.</p>';return state.me.incomingTrades.map(trade=>`<div class="trade-line"><b>${esc(trade.fromName)}</b><span>يعطيك ${tradeItem(trade.give,trade.giveQty)} مقابل ${tradeItem(trade.want,trade.wantQty)}</span><div><button class="mini" onclick="respondTrade('${trade.id}',true)">قبول</button><button class="mini sell" onclick="respondTrade('${trade.id}',false)">رفض</button></div></div>`).join('')}
function stocks(){if(state.me.stageDone)return shell(`${resourceBar()}${waitingCard('انتهيت من الأسهم','تبدأ النشرة عند انتهاء الجميع أو انتهاء الوقت.')}`,'<div class="market-bg"></div>');shell(`${resourceBar()}<div class="stage-head"><div><span class="step">البورصة للجميع</span><h2>سوق الأسهم</h2><p>نفّذ استثماراتك ثم اضغط «انتهيت».</p></div></div>${stockBoard(false)}${phaseFinishButton()}`,`<div class="market-bg"></div>`)}
function stockBoard(host){return `<div class="stock-grid">${Object.keys(R).map(key=>{const change=state.lastChanges[key],up=change>=0;return `<article class="stock-card ${up?'stock-up':'stock-down'}"><div class="stock-title"><div class="stock-icon">${R[key].i}</div><div><small>شركة ${R[key].n}</small><h3>سهم ${R[key].n}</h3></div></div><div class="stock-price"><b>${fmt(state.stockPrices[key])}</b><span>ريال للسهم</span></div><div class="stock-change ${up?'up':'down'}"><b>${up?'▲ مرتفع':'▼ منخفض'} ${Math.abs(change).toFixed(1)}%</b></div>${!host?`<div class="stock-owned">تملك <b>${state.me.stocks[key]}</b> سهم</div><div class="stock-actions"><button class="mini" onclick="openStockOrder('${key}','buy')">شراء</button><button class="mini sell" onclick="openStockOrder('${key}','sell')">بيع</button></div>`:''}</article>`}).join('')}</div>`}
function newsScreen() {
  const [lead, ...items] = state.news.length ? state.news : ['الأسواق هادئة والقباطنة يترقبون الجولة القادمة.'];
  const movements = Object.keys(R).map(key => {
    const change = state.lastChanges[key];
    return `<article><span>${R[key].i} ${R[key].n}</span><strong>${fmt(state.stockPrices[key])} ريال للسهم</strong>
      <b class="change ${change >= 0 ? 'up' : 'down'}">${change > 0 ? '+' : change < 0 ? '−' : ''}${fmt(Math.abs(change))}٪</b></article>`;
  });
  shell(`<section class="news-card oil-bulletin"><div class="bulletin-header"><div><span class="step">الجولة ${fmt(state.round)}</span><h1>نشرة أرض النفط</h1></div><span class="breaking">● على الهواء</span></div>
    <p class="headline">${esc(lead)}</p>
    <div class="bulletin-movements" aria-label="أسعار الأسهم">${movements.join('')}</div>
    ${items.length ? `<section class="bulletin-stories"><h2>أخبار الميناء والسوق</h2><ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul></section>` : ''}
    ${playerList()}${!state.me ? '' : state.me.stageDone ? '<p class="muted">أنت جاهز — ننتظر بقية القباطنة.</p>' :
       '<button class="btn" onclick="readyPhase()">جاهز للجولة التالية</button>'}</section>`, '<div class="news-bg"></div>');
}
function resultScreen(){const winner=state.players.find(player=>player.id===state.winner),winning=state.finalStandings.find(player=>player.id===state.winner);shell(`<section class="winner-cinematic"><span class="step">أبحرت الباخرة أولًا</span><div class="winner-crown">⚓</div><h1>الفائز القبطان<br><b>${esc(winner?.name||'القبطان الفائز')}</b></h1><p>${winning?.ship||'الباخرة'} اكتملت حمولتها وانطلقت من الميناء.</p><div class="ship-sail"></div>${winning?`<div class="winner-cargo">${Object.keys(R).map(key=>`<div>${R[key].i}<b>${winning.res[key]}</b><small>المطلوب ${winning.need[key]}</small></div>`).join('')}</div>`:''}</section><section class="final-progress"><h2>تقدم جميع القباطنة عند توقف اللعبة</h2>${state.finalStandings.map((player,index)=>`<article class="final-player ${player.id===state.winner?'champion':''}"><b>${index+1}. ${esc(player.name)}</b><span>${player.ship||''}</span><div class="progress"><i style="width:${player.progress}%"></i></div><strong>${player.progress}%</strong><div class="final-resources">${Object.keys(R).map(key=>`<small>${R[key].i} ${Math.min(player.res[key],player.need[key])}/${player.need[key]}</small>`).join('')}</div></article>`).join('')}<button class="btn" onclick="clearSession()">إنشاء لعبة جديدة</button></section>`,`<div class="news-bg"></div>`)}

async function startGame(){try{state=await api('start');render()}catch(error){toast(error.message)}}
async function setDifficulty(difficulty){try{state=await api('setDifficulty',{difficulty});render();toast(difficulty==='hard'?'تم اختيار المستوى الصعب':'تم اختيار المستوى السهل')}catch(error){toast(error.message)}}
async function setActivityMode(mode){try{state=await api('setActivityMode',{mode});render();toast(mode==='questions'?'تم اختيار جولة الأسئلة':'تم اختيار تحديات الميناء')}catch(error){toast(error.message)}}
async function advance(){try{state=await api('advance');render()}catch(error){toast(error.message)}}
async function chooseShipAction(ship){try{state=await api('chooseShip',{ship});render()}catch(error){toast(error.message)}}
function syncAuctionFields() {
  if (!state.me) return;
  const offers = state.auction.offers;
  if ($('#headerCash')) $('#headerCash').textContent = fmt(state.me.cash);
  if ($('#bidCount')) $('#bidCount').textContent = `${fmt(offers.length)} / ٢`;
  for (const input of document.querySelectorAll('[data-land]')) {
    const index = Number(input.dataset.land);
    const offer = offers.find(item => item.landIndex === index);
    const draft = bidDrafts.get(index);
    input.disabled = !offer && offers.length >= 2;
    if (!draft && document.activeElement !== input) input.value = offer ? String(offer.amount) : '';
    input.closest('.auction-land').classList.toggle('bid-locked', Boolean(offer));
    const status = $('#bidStatus'+index);
    status.textContent = draft?.status || (offer ? `مسجّل: ${fmt(offer.amount)} ريال` :
      input.disabled ? 'وصلت للحد الأعلى: أرضان' : '');
  }
}
function editLandBid(input) {
  const index = Number(input.dataset.land);
  clearTimeout(bidDrafts.get(index)?.timer);
  const value = normalizeDigits(input.value).replace(/[٬,\s]/g, '');
  const amount = /^[0-9]+$/.test(value) ? Number(value) : NaN;
  const previous = state.auction.offers.find(offer => offer.landIndex === index)?.amount || 0;
  const valid = Number.isSafeInteger(amount) && amount >= 200 && amount >= previous;
  const status = !value ? '' : valid ? 'جارٍ تسجيل المبلغ…' : previous ? 'اكتب عرضًا يساوي أو يزيد على عرضك الحالي' : 'الحد الأدنى ٢٠٠ ريال';
  const draft = { amount, valid, status };
  if (valid) draft.timer = setTimeout(() => flushLandBid(index), 750);
  bidDrafts.set(index, draft);
  syncAuctionFields();
}
function flushLandBid(index) {
  const draft = bidDrafts.get(index);
  if (!draft || draft.queued) return;
  clearTimeout(draft.timer);
  if (!draft.valid) {
    bidDrafts.delete(index);
    syncAuctionFields();
    return;
  }
  draft.queued = true;
  const revision = menuRevision, round = state?.round;
  bidQueue = bidQueue.catch(() => {}).then(async () => {
    if (menuRevision !== revision || state?.phase !== 'auction' || state.round !== round ||
        bidDrafts.get(index) !== draft) return;
    try {
      const next = await api('bid', { round, landIndex: index, amount: draft.amount });
      if (revision !== menuRevision) return;
      state = next;
      if (bidDrafts.get(index) === draft) bidDrafts.delete(index);
      render();
    } catch (error) {
      if (revision !== menuRevision || bidDrafts.get(index) !== draft) return;
      bidDrafts.delete(index);
      const input = $('#landBid'+index);
      if (input) input.value = state.auction.offers.find(offer => offer.landIndex === index)?.amount || '';
      syncAuctionFields();
      toast(error.message);
    }
  });
}
function cancelBidDrafts() {
  for (const draft of bidDrafts.values()) clearTimeout(draft.timer);
  bidDrafts.clear();
}
async function markAuctionSeen(){try{state=await api('auctionSeen');render()}catch(error){toast(error.message)}}
async function markMissionRead(){try{state=await api('missionRead');render()}catch(error){toast(error.message)}}
async function chooseQuestion(level){try{state=await api('chooseQuestion',{level});render()}catch(error){toast(error.message)}}
async function answerQuestion(choice){try{state=await api('answerQuestion',{choice});render()}catch(error){toast(error.message)}}
async function readyPhase(){try{state=await api('readyPhase');render()}catch(error){toast(error.message)}}
async function finishPhase(){try{state=await api('finishPhase');render()}catch(error){toast(error.message)}}

function openModal(html, label = 'نافذة اللعبة') {
  const dialog = $('#modal');
  if (!dialog.open) modalOpener = document.activeElement;
  dialog.setAttribute('aria-label', label);
  dialog.innerHTML = `<section class="modal"><div class="modal-top">${state?.deadline ? '<span class="modal-clock">الوقت <b id="modalClock" dir="ltr"></b></span>' : '<span></span>'}<button type="button" class="modal-close" onclick="closeModal()" aria-label="إغلاق">×</button></div>
    <div class="modal-body">${html}</div></section>`;
  if (!dialog.open) dialog.showModal();
  dialog.classList.add('open');
  dialog.querySelector('.modal-close').focus();
  updateClock();
}
function closeModal() {
  const dialog = $('#modal');
  if (!dialog.open) return;
  clearTimeout(rewardTimer);
  if (currentReward) {
    seenRewards.add(currentReward);
    try { localStorage.setItem('oil-land-seen-rewards', JSON.stringify([...seenRewards].slice(-250))); } catch {}
    currentReward = null;
  }
  dialog.classList.remove('open');
  dialog.close();
  dialog.innerHTML = '';
  if (modalOpener?.isConnected) modalOpener.focus();
  queueMicrotask(showNextReward);
}
function missionReward(mission) {
  const freight = Object.entries(mission.cargo).map(([key, amount]) => `${fmt(amount)} ${R[key].n}`);
  return [`${fmt(mission.cash)} ريال`, ...freight, 'صندوق عشوائي'].join(' + ');
}
function openMyMission() {
  const mission = state.me?.mission;
  openModal(`<span class="step">المهمة السرية</span><h2>${esc(mission?.title || 'مهمتي')}</h2>
    <p>${esc(mission?.text || 'ستظهر مهمتك عند بدء اللعبة.')}</p>
    ${mission ? `<p class="reward">${state.me.missionDone ? '✓ تم إنجاز المهمة' : 'المكافأة: '+missionReward(mission)}</p>` : ''}`, 'مهمتي');
}
function showNextReward() {
  const dialog = $('#modal');
  if (dialog.open || !state?.me?.rewards) return;
  const reward = state.me.rewards.find(item => !seenRewards.has(item.id));
  if (!reward) return;
  currentReward = reward.id;
  if (reward.kind === 'mission') {
    oilSound.play('success');
    openModal(`<div class="oil-reward-screen"><span class="reward-emblem" aria-hidden="true">✓</span><h2>تم إنجاز المهمة</h2>
      <p>${esc(reward.title)}</p><strong>تمت إضافة ${fmt(reward.cash)} ريال إلى رصيدك</strong>
      <p>${Object.entries(reward.cargo).map(([key, amount]) => `${R[key].i} ${fmt(amount)} ${R[key].n}`).join(' · ')}</p>
      <button class="btn" type="button" onclick="closeModal()">افتح صندوق المكافأة</button></div>`, 'تم إنجاز المهمة');
    return;
  }
  const prizes = state.boxPrizes;
  const winner = prizes.find(prize => prize.type === reward.type);
  oilSound.play('open');
  const wheel = [...prizes, ...prizes, winner, ...prizes].map((prize, index) =>
    `<span ${index === prizes.length * 2 ? 'id="boxWinner"' : ''}>${R[prize.type]?.i || '◇'} ${esc(prize.text)}</span>`
  ).join('');
  openModal(`<div class="oil-reward-screen"><span class="step">${esc(reward.source)}</span><h2>الصندوق العشوائي</h2>
    <div class="mystery-box">?</div><div class="box-carousel" id="boxCarousel"><div id="boxTrack">${wheel}</div></div>
    <p>الجوائز المحتملة · ${prizes.map(prize => esc(prize.text)).join(' · ')}</p>
    <div id="boxReveal" aria-live="polite"></div></div>`, 'الصندوق العشوائي');
  const track = $('#boxTrack'), slot = $('#boxWinner');
  const stop = ($('#boxCarousel').clientWidth - slot.offsetWidth) / 2 - slot.offsetLeft;
  track.style.setProperty('--box-stop', stop+'px');
  rewardTimer = setTimeout(() => {
    const reveal = $('#boxReveal');
    if (!reveal) return;
    oilSound.play(reward.type==='empty'?'miss':'reveal');
    track.classList.add('box-stopped');
    slot.classList.add('box-winner');
    reveal.innerHTML = `<strong>${reward.type === 'empty' ? 'الصندوق فارغ' : 'حصلت على '+esc(reward.text)}</strong>
      <button class="btn" type="button" onclick="closeModal()">متابعة اللعب</button>`;
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 450 : 2200);
}
function openCalculator() {
  const keys = ['٧','٨','٩','÷','٤','٥','٦','×','١','٢','٣','−','٠','٫','⌫','+'];
  openModal(`<form id="calculator" class="oil-calculator"><h2>آلة حاسبة</h2>
    <label for="calcDisplay">العملية الحسابية</label><input id="calcDisplay" type="text" inputmode="decimal" maxlength="68" dir="ltr" autocomplete="off">
    <div class="calculator-keys">${keys.map(key => `<button type="button" data-key="${key}" aria-label="${key==='⌫'?'حذف':key}">${key}</button>`).join('')}</div>
    <div class="calculator-actions"><button type="reset" class="btn ghost">مسح</button><button type="submit" class="btn">=</button></div>
    <output id="calcResult" dir="ltr" aria-live="polite"></output></form>`, 'آلة حاسبة');
  const form = $('#calculator'), input = $('#calcDisplay'), output = $('#calcResult');
  form.addEventListener('click', event => {
    const key = event.target.closest('[data-key]')?.dataset.key;
    if (!key) return;
    input.value = key === '⌫' ? input.value.slice(0, -1) : (input.value + key).slice(0, 68);
  });
  form.addEventListener('reset', () => { output.textContent = ''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const result = calculate(input.value);
    output.textContent = Number.isFinite(result) ? new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 8 }).format(result) : 'تحقّق من العملية';
  });
}
function calculate(value) {
  const expression = normalizeDigits(value).replace(/\s/g, '').replaceAll('٫','.').replaceAll('×','*').replaceAll('÷','/').replaceAll('−','-');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[+*/-](?:\d+(?:\.\d*)?|\.\d+))*$/.test(expression)) return NaN;
  const terms = expression.match(/[+-]?[^+-]+/g);
  return terms.reduce((sum, term) => {
    const [first, ...rest] = term.split(/([*/])/);
    let subtotal = Number(first);
    for (let index = 0; index < rest.length; index += 2) {
      const number = Number(rest[index + 1]);
      subtotal = rest[index] === '*' ? subtotal * number : subtotal / number;
    }
    return sum + subtotal;
  }, 0);
}
$('#modal').addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
function qtyTicket(title,max,confirm){openModal(`<h2>${title}</h2><label class="qty-label">الكمية<input id="modalQty" type="number" min="1" max="${max}" value="1"></label><button class="btn order-confirm" onclick="${confirm}">إبرام الصفقة</button>`)}
function openMarketOrder(resource,side){const max=side==='buy'?Math.floor(state.me.cash/state.prices[resource]):state.me.res[resource];if(max<1)return toast('لا توجد كمية متاحة');qtyTicket(`${side==='buy'?'شراء':'بيع'} ${R[resource].n}`,max,`marketOrder('${resource}','${side}')`)}
async function marketOrder(resource,side){try{const quantity=Number($('#modalQty').value);state=await api('marketOrder',{resource,side,quantity});closeModal();render();toast('تم إبرام الصفقة')}catch(error){toast(error.message)}}
async function buyMysteryBox() {
  if (boxBuying || !confirm(`شراء صندوق عشوائي مقابل ${fmt(state.boxPrice)} ريال؟`)) return;
  boxBuying = true;
  try { state = await api('buyBox'); render(); }
  catch (error) { toast(error.message); }
  finally { boxBuying = false; }
}
function openStockOrder(resource,side){const max=side==='buy'?Math.floor(state.me.cash/state.stockPrices[resource]):state.me.stocks[resource];if(max<1)return toast('لا توجد كمية متاحة');qtyTicket(`${side==='buy'?'شراء':'بيع'} سهم ${R[resource].n}`,max,`stockOrder('${resource}','${side}')`)}
async function stockOrder(resource,side){try{const quantity=Number($('#modalQty').value);state=await api('stockOrder',{resource,side,quantity});closeModal();render();toast('تم تنفيذ أمر الأسهم')}catch(error){toast(error.message)}}
function tradeItem(key, amount) {
  return key === 'cash' ? `${fmt(amount)} ريال` : `${fmt(amount)} ${R[key].i} ${R[key].n}`;
}
function openTrade() {
  const players = state.players.filter(player => player.id !== state.me.id && !player.stageDone);
  if (!players.length) return toast('لا يوجد قبطان متاح للمقايضة');
  const resourceOptions = Object.keys(R).map(key => `<option value="${key}">${R[key].i} ${R[key].n}</option>`).join('');
  const cash = '<option value="cash">💰 رصيد بالريال</option>';
  openModal(`<h2>قدّم عرض مقايضة</h2><p>اختر المورد أو المبلغ اللي تعطيه واللي تطلبه.</p>
    <label class="qty-label">القبطان<select id="tradeTo">${players.map(player => `<option value="${player.id}">${esc(player.name)}</option>`).join('')}</select></label>
    <div class="offer-builder">
      <div><label for="tradeGive">أعطي</label><select id="tradeGive">${resourceOptions}${cash}</select>
        <input id="tradeGiveQty" aria-label="الكمية أو المبلغ المعروض" type="text" inputmode="numeric" value="1"></div>
      <div class="swap-mark" aria-hidden="true">⇄</div>
      <div><label for="tradeWant">أطلب</label><select id="tradeWant">${cash}${resourceOptions}</select>
        <input id="tradeWantQty" aria-label="الكمية أو المبلغ المطلوب" type="text" inputmode="numeric" value="1"></div>
    </div><button class="btn order-confirm" type="button" onclick="sendTrade()">إرسال العرض</button>`, 'المقايضة');
}
async function sendTrade(){try{state=await api('createTrade',{to:$('#tradeTo').value,give:$('#tradeGive').value,giveQty:Number(normalizeDigits($('#tradeGiveQty').value)),want:$('#tradeWant').value,wantQty:Number(normalizeDigits($('#tradeWantQty').value))});closeModal();render();toast('تم إرسال العرض')}catch(error){toast(error.message)}}
async function respondTrade(tradeId,accept){try{state=await api('respondTrade',{tradeId,accept});render();toast(accept?'تمت الصفقة':'رُفض العرض')}catch(error){toast(error.message)}}
function openMyShip(){const ship=state.ships.find(item=>item.id===state.me.ship);if(!ship)return openModal('<h2>باخرتي</h2><p>اختر باخرتك أولًا لمراجعة حمولتها.</p>', 'باخرتي');openModal(`<span class="step">باخرتي</span><h2>${ship.name}</h2>${Object.entries(ship.need).map(([key,need])=>{const have=state.me.res[key],percent=Math.min(100,Math.round(have/need*100));return `<div class="cargo-line"><div><b>${R[key].i} ${R[key].n}</b><span>${have} من ${need} — المتبقي ${Math.max(0,need-have)}</span></div><div class="progress"><i style="width:${percent}%"></i></div></div>`}).join('')}<section class="my-stock-holdings"><h3>📈 أسهمي</h3>${Object.keys(R).map(key=>`<div><span>${R[key].i} سهم ${R[key].n}</span><b>${state.me.stocks[key]} سهم</b><small>القيمة الحالية ${fmt(state.me.stocks[key]*state.stockPrices[key])} ريال</small></div>`).join('')}</section>${state.me.shipComplete?'<button class="btn send-ship" onclick="sendShip()">🚢 إرسال الباخرة والفوز الآن</button>':'<p class="muted">أكمل جميع المتطلبات ليظهر زر إرسال الباخرة.</p>'}`)}
async function sendShip(){if(!confirm('إرسال الباخرة الآن؟ ستتوقف اللعبة ويُعلن فوزك فورًا.'))return;try{closeModal();state=await api('sendShip');render()}catch(error){toast(error.message)}}

if(IS_DEMO){session?resumeSession():createDemo()}else home();
