'use strict';
/* ============================================================
   Àppats — planificador de menú setmanal per a parelles
   Fitxer 1/2: estat, persistència, menú, receptes, llista compra
   ============================================================ */

/* ---------------- constants & helpers ---------------- */
const DAYS=['dl','dt','dc','dj','dv','ds','dg'];
const DAY_LONG={dl:'dilluns',dt:'dimarts',dc:'dimecres',dj:'dijous',dv:'divendres',ds:'dissabte',dg:'diumenge'};
const SLOTS=[{id:'dinars',l:'Dinar'},{id:'sopars',l:'Sopar'}];

function mondayOf(d){const x=new Date(d);const day=(x.getDay()+6)%7;x.setDate(x.getDate()-day);x.setHours(0,0,0,0);return x;}
function iso(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function todayIso(){return iso(new Date());}
function fmtDate(d){return d.toLocaleDateString('ca-ES',{day:'numeric',month:'short'});}
function uid(){return Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function eur(n){return (Number(n)||0).toLocaleString('ca-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';}
function parseNum(s){if(typeof s==='number')return isFinite(s)?s:null;const n=parseFloat(String(s==null?'':s).replace(',','.'));return isNaN(n)?null:n;}
function debounce(fn,ms){let t;return function(...a){clearTimeout(t);t=setTimeout(()=>fn.apply(this,a),ms);};}
const $=s=>document.querySelector(s);
const $$=s=>Array.from(document.querySelectorAll(s));
function byId(arr,id){return arr.find(x=>x.id===id);}

function download(name,text,mime){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:mime||'application/json'}));
  a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}

/* toast */
function toast(msg,ms){
  const el=document.createElement('div');el.className='toast';el.textContent=msg;
  $('#toastSlot').appendChild(el);
  setTimeout(()=>el.remove(),ms||2600);
}

/* modal */
function openModal(html){
  $('#modalBox').innerHTML='<button class="modal-close" id="modalClose" aria-label="Tanca">✕</button>'+html;
  $('#modalClose').addEventListener('click',closeModal);
  $('#modalBg').classList.remove('hidden');
  /* push history state so Android back button closes modal instead of exiting app */
  if(!window.__modalOpen){
    window.__modalOpen = true;
    history.pushState({modal: true}, '', '#modal');
  }
}
function closeModal(){
  $('#modalBg').classList.add('hidden');
  $('#modalBox').innerHTML='';
  /* clean up history state */
  if(window.__modalOpen){
    window.__modalOpen = false;
    /* if we're at the modal state, go back */
    if(location.hash === '#modal'){
      history.back();
    }
  }
}
$('#modalBg')?.addEventListener('click',e=>{if(e.target.id==='modalBg')closeModal();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
/* Android back button / browser back: close modal if open */
window.addEventListener('popstate',function(e){
  if(window.__modalOpen && location.hash !== '#modal'){
    closeModal();
  }
});

/* ---------------- estat + persistència ---------------- */
const LS_KEY='midweek_v1';
function defaultState(){
  return {
    version:1,
    people:[
          {id:uid(),name:'Roser',color:'#5E8772'},
          {id:uid(),name:'Paolo',color:'#C77D46'}
        ],
    diners:2,
    categories:['Fruita i verdura','Carn i peix','Làctics i ous','Pa i fornats','Despensa','Begudes','Congelats','Neteja','Altres'],
    recipes:[],
    menu:{},                 /* "YYYY-MM-DD|slot" -> [{recipeId,diners}] */
    menuSeries:[],           /* sèries de menús recurrents {id,every,startDate,slot,recipeId|note,diners,by} */
    menuSeriesEx:[],         /* excepcions: ocurrències esborrades d'una sèrie {seriesId,date} */
    absences:[],             /* "No assistiré" {id,key:'YYYY-MM-DD|slot',personId} */
    shopping:{items:[],stale:false},
    currentViewer:'',        /* id de qui mira l'app; '' = sense filtre */
    shoppingLists:[],
    receipts:[],             /* {id,date,store,payerId,total,items:[{name,qty,unit,price}],photo} */
    settlements:[],          /* {date,fromId,toId,amount} */
    settings:{apiKey:(window.APP_AI&&window.APP_AI.key)||'',model:(window.APP_AI&&window.APP_AI.model)||'mimo-v2.6-flash'},
    ui:{tab:'menu',weekStart:null},
    seedDone:false
  };
}

/* ---------- estat inicial ---------- */
let S;
try {
  const raw = localStorage.getItem(LS_KEY);
  S = raw ? JSON.parse(raw) : defaultState();
} catch (e) {
  console.error(e);
  S = defaultState();
}

/* ---------- migracions defensives (estats vells del localStorage) ---------- */
try{
  if(!S.ui || typeof S.ui!=='object') S.ui={tab:'menu',weekStart:null};
  if(!S.shopping || !Array.isArray(S.shopping.items)) S.shopping={items:[],stale:false};
  if(!Array.isArray(S.people)) S.people=defaultState().people;
  if(!Array.isArray(S.categories)||!S.categories.length) S.categories=defaultState().categories;
  if(!Array.isArray(S.recipes)) S.recipes=[];
  if(typeof S.menu!=='object'||!S.menu) S.menu={};
  if(!Array.isArray(S.menuSeries)) S.menuSeries=[];
  if(!Array.isArray(S.menuSeriesEx)) S.menuSeriesEx=[];
  if(!Array.isArray(S.absences)) S.absences=[];
  if(!Array.isArray(S.receipts)) S.receipts=[];
  if(!Array.isArray(S.settlements)) S.settlements=[];
  if(!Array.isArray(S.shoppingLists)) S.shoppingLists=[];
  if(typeof S.anonymous!=='boolean') S.anonymous=true;
  if(S.currentViewer!==undefined){S.currentUser=S.currentViewer||'';delete S.currentViewer;}
  if(!S.settings||typeof S.settings!=='object') S.settings={};
}catch(e){console.error('migration error',e);}

/* ================= GITHUB GIST SYNC ================= */
/* Les credencials van incrustades aquí perquè config.js (amb .gitignore) no es
   publica a GitHub Pages: així la PWA desplegada també sincronitza. Si config.js
   existeix (dev local), s'utilitzen les seves credencials. */
/* Credencials Gist: es desen UN COP per dispositiu a localStorage (Opcions les pregunta).
   En dev local, config.js també funciona. Mai van incrustades al codi (GitHub ho bloqueja). */
/* Netegem el que s'hagi enganxat malament (espais/salts de línia dins del token,
   prefixos "Bearer "/"token " que algun usuari copia del curl): un token amb un
   espai interior dóna 401 a GitHub i sembla "invàlid" estant bé. */
function _normGistCfg(c){
  return {gistId:String(c.gistId).trim(),
          token:String(c.token).replace(/^(bearer|token)\s+/i,'').replace(/\s+/g,'')};
}
/* Empremta visible per comparar dos dispositius sense ensenyar el token sencer:
   "ID fb5e8063… · token ghp_…sKGF" — ha de ser idèntica als dos. */
function cfgFingerprint(cfg){
  if(!cfg||!cfg.gistId||!cfg.token)return '';
  const t=String(cfg.token),id=String(cfg.gistId);
  return 'ID '+id.slice(0,8)+'… · token '+t.slice(0,4)+'…'+t.slice(-4);
}
function getGistCfg(){
  try{
    const ls=JSON.parse(localStorage.getItem('midweek_gist')||'null');
    if(ls&&ls.gistId&&ls.token)return _normGistCfg(ls);
  }catch(e){}
  if(typeof GIST_SYNC!=='undefined'&&GIST_SYNC&&GIST_SYNC.gistId&&GIST_SYNC.token)return _normGistCfg(GIST_SYNC);
  return null;
}
var GIST_CFG=getGistCfg();
var GIST_OK=!!(GIST_CFG&&GIST_CFG.gistId&&GIST_CFG.token&&typeof fetch==='function');
/* La config es RE-LEGEIX abans de cada cicle de sync: abans quedava congelada
   en carregar la pàgina, de manera que si l'usuari enganxava les credencials a
   Opcions i no recarregava, l'app continuava veient GIST_OK=false i no sincronitzava. */
function refreshGistCfg(){
  GIST_CFG=getGistCfg();
  GIST_OK=!!(GIST_CFG&&GIST_CFG.gistId&&GIST_CFG.token&&typeof fetch==='function');
  return GIST_OK;
}

/* còpia lleugera per al gist (límit 1MB/fitxer):
   - les receptes de BIBLIOTECA (Corpus/Arguiñano/Gastroteca) NO viatgen:
     són idèntiques a tot arreu (cada dispositiu les importa de traditional-bank.js)
   - sense fotos ni passos; només dades pròpies de l'usuari */
function syncPayload(state){
  try{
    const p=JSON.parse(JSON.stringify(state));
    delete p.ui;
    delete p.seedDone;
    if(Array.isArray(p.recipes)) p.recipes=p.recipes.filter(r=>!r.book);
    (p.receipts||[]).forEach(r=>{if(r.photo)r.photo=null;});
    (p.recipes||[]).forEach(r=>{if(r.steps)delete r.steps;if(r.photo)r.photo=null;});
    /* mapa id->nom perquè l'altre dispositiu pugui resoldre recipeIds que no té
       (els IDs del banc de biblioteca són aleatoris per dispositiu) */
    p._recipeNames={};
    (state.recipes||[]).forEach(r=>{p._recipeNames[r.id]=r.name;});
    /* identitat LOCAL de cada terminal: no viatja (sinó els dos dispositius
       es disputen el "currentUser" i la comparació de push no convergeix) */
    delete p.currentUser;
    delete p.anonymous;
    return p;
  }catch(e){return state;}
}
/* normalitza: l'ordre de claus NO pot decidir "hi ha canvis" (sinó dos
   dispositius amb el mateix contingut entrarien en bucle de pushes) */
function _stable(v){
  if(Array.isArray(v))return v.map(_stable);
  if(v&&typeof v==='object'){
    const o={};
    Object.keys(v).sort().forEach(k=>{o[k]=_stable(v[k]);});
    return o;
  }
  return v;
}
/* signatura de comparació per decidir "hi ha canvis pendents de puxar".
   Treu _syncedAt (canvia a cada save), _recipeNames (derivat) i settings
   (clau API local): tots tres provocarien un push a cada cicle sense fi. */
function pushSig(o){
  try{
    const p=syncPayload(o);
    delete p._syncedAt;
    delete p._recipeNames;
    delete p.settings;
    return JSON.stringify(_stable(p));
  }catch(e){return String(Math.random());}
}

/* 401 = token invàlid; 403 = permisos insuficients. Abans això quedava en un
   console.warn silenciós i l'usuari creia que sincronitzava: ara AUTH_BROKEN
   ho deixa visible a Opcions i a l'etiqueta de sync. El pull es reintentar
   SENSE token perquè el gist es pot llegir per URL secreta. */
let AUTH_BROKEN=false;
/* Un fetch que mai resol (mòbil, xarxa inestable, tall de cobertura) deixaria
   _syncing=true per sempre i ATURARIA la sincronització fins al següent
   recàrrega de la pàgina. Timeout obligatori. */
function _fetchTO(url,opts,ms,tries){
  /* 3 intents per defecte: GitHub ha tornat 504 en ple push i, sense
     reintent, el canvi local es quedava PERDUT fins al següent save
     (l'usuari veia "he fet un canvi i l'altre no el veu"). Els 4xx són
     definitius (401/403/404/409): no es reintenten. */
  const n=(tries==null)?3:tries;
  const attempt=k=>{
    if(typeof AbortController==='undefined')return fetch(url,opts);
    const c=new AbortController();
    const t=setTimeout(()=>{try{c.abort();}catch(e){}},ms||15000);
    const o=Object.assign({},opts,{signal:c.signal});
    return fetch(url,o).finally(()=>clearTimeout(t)).then(r=>{
      const retryable=r&&(r.status===429||r.status===502||r.status===503||r.status===504);
      if(retryable&&k>0){
        return new Promise(res=>setTimeout(res,600*(n-k+1))).then(()=>attempt(k-1));
      }
      return r;
    }).catch(e=>{
      const net=e&&(e.name==='AbortError'||/network|failed|timeout/i.test(e.message||''));
      if(net&&k>0)return new Promise(res=>setTimeout(res,600*(n-k+1))).then(()=>attempt(k-1));
      throw e;
    });
  };
  return attempt(n);
}
function _markAuthBroken(){
  const was=AUTH_BROKEN;
  AUTH_BROKEN=true;
  try{if(typeof updateGistStatus==='function')updateGistStatus();}catch(e){}
  if(was)return;
  /* l'etiqueta del header ho diu a l'instant, sense esperar un save */
  try{
    const dot=document.getElementById('syncDot'),lab=document.getElementById('syncLabel');
    if(lab)lab.textContent='⚠ Token invàlid';
    if(dot)dot.classList.add('err');
  }catch(e){}
}
function pullFromGist() {
  if(!refreshGistCfg())return Promise.resolve(null);
  const url=`https://api.github.com/gists/${GIST_CFG.gistId}`;
  /* User-Agent: GitHub la REBUTJA (403 "Request forbidden by administrative
     rules") sense aquest header. Els navegadors l'eliminen sols i envien el
     seu; en node/JSDOM (tests) és l'única que arriba. */
  const UA='appats/'+((typeof APP_VERSION!=='undefined')?APP_VERSION:'app');
  const authHeaders={Authorization:`token ${GIST_CFG.token}`,Accept:'application/vnd.github+json','User-Agent':UA};
  const anonHeaders={Accept:'application/vnd.github+json','User-Agent':UA};
  return _fetchTO(url,{headers:authHeaders})
    .then(r=>{
      if(r.status===401||r.status===403||r.status===404){
        /* 401/403: credencial rebutjada. 404: la gist PRIVADA no és visible
           per a aquest token (el token és d'un compte diferent del que la va
           crear) — GitHub no revela l'existència i respon 404. En tots els
           casos es prova SENSE token: la gist es llegeix per URL secreta.
           Si el retry funciona, llegim igualment i deixem AUTH_BROKEN marcat:
           es pot LLEGIR però no ESCRIURE. */
        _markAuthBroken();
        return _fetchTO(url,{headers:anonHeaders}).then(r2=>(r2&&r2.ok)?r2:r);
      }
      return r;
    })
    .then(r=>{
      if(!r.ok){
        const extra=(r.status===404)?' — aquesta ID no existeix, o la gist és privada i el teu token no hi pertany (gist creada amb un altre compte)':'';
        throw new Error(`GitHub error ${r.status}${extra}`);
      }
      return r.json();
    })
    .then(gist=>{
      const content=gist.files['midweek-state.json']?.content;
      try{_lastPulledRev=(gist.history&&gist.history[0]&&gist.history[0].version)||null;}catch(e){}
      try{noteSync(true,'pull');}catch(e){}
      if(!content)return null;   /* gist buit */
      return JSON.parse(content);
    })
    .catch(err=>{
      console.warn('Could not pull from Gist:',err);
      try{noteSync(false,'pull',err&&err.message||String(err));}catch(e){}
      return undefined; /* ERROR de xarxa: diferent de null (gist buit) — el
                           cicle de sync NO farà push cec si no pot pull */
    });
}

function pushToGist(state) {
  if(!refreshGistCfg())return Promise.resolve(null);
  const data=JSON.stringify(syncPayload(state));
  return _fetchTO(`https://api.github.com/gists/${GIST_CFG.gistId}`, {
    method:'PATCH',
    headers:{
      Authorization:`token ${GIST_CFG.token}`,
      Accept:'application/vnd.github+json',
      'Content-Type':'application/json',
      'User-Agent':((typeof APP_VERSION!=='undefined')?'appats/'+APP_VERSION:'appats')
    },
    body:JSON.stringify({files:{'midweek-state.json':{content:data}}})
  })
  .then(r=>{
    if(r.status===401||r.status===403){
      _markAuthBroken();
      throw new Error('GitHub '+r.status+' — token invàlid o sense permisos de gist');
    }
    if(r.status===404){
      _markAuthBroken();
      throw new Error('GitHub 404 — el teu token NO POT EDITAR aquesta gist: la gist és privada i pertany a un compte diferent del del token. Cal un token del compte de la gist, o una gist nova feta amb el teu compte.');
    }
    if(!r.ok)throw new Error(`GitHub error ${r.status}`);
    try{noteSync(true,'push');}catch(e){}
    try{markJoined();}catch(e){}   /* qui escriu a la gist ja n'és partícip */
    return r.json();
  })
  .catch(err=>{
    console.warn('Could not push to Gist:',err);
    try{noteSync(false,'push',err&&err.message||String(err));}catch(e){}
    throw err;
  });
}

/* ===== timestamps per entitat + tombstones =====
   Cada col·lecció porta a S._lm['<coll>:<id>'] l'hora de l'última edició i a
   S._del['<coll>:<id>'] l'hora de l'esborrat. Sense això el merge (unió per
   id) fa reviure tot allò que un dispositiu esborra, i qui fa qualsevol
   save guanya TOTS els camps només per tenir _syncedAt més gran. */
function _lmSet(coll,id){
  S._lm=S._lm||{};S._del=S._del||{};
  S._lm[coll+':'+id]=Date.now();
  delete S._del[coll+':'+id];
}
function _delSet(coll,id){
  S._lm=S._lm||{};S._del=S._del||{};
  S._del[coll+':'+id]=Date.now();
  delete S._lm[coll+':'+id];
}
/* snapshot de les col·leccions compartides (sense fotos) per detectar els
   canvis locals a save() i stampar-los automàticament: cap punt d'edició
   de la UI s'ha de preocupar de marcar res */
function _stripPhoto(a){
  return (a||[]).map(x=>{
    if(!x||!x.photo)return x;
    const c=Object.assign({},x);delete c.photo;return c;
  });
}
function _curCols(){
  return {
    menu:S.menu||{},
    recipes:(S.recipes||[]).filter(r=>!r.book),
    people:S.people||[],
    receipts:_stripPhoto(S.receipts),
    shoppingLists:S.shoppingLists||[],
    deletedLists:S.deletedLists||[],
    items:((S.shopping&&S.shopping.items)||[]),
    categories:S.categories||[],
    settlements:S.settlements||[],
    balanceAdjusts:S.balanceAdjusts||[],
    menuSeries:S.menuSeries||[],
    menuSeriesEx:S.menuSeriesEx||[],
    absences:S.absences||[],
    /* items de les llistes de compra (plans: s'han de poder esborrar de debò) */
    listItems:(S.shoppingLists||[]).reduce((a,l)=>a.concat((l&&l.items)||[]),[]),
    diners:S.diners
  };
}
let _lastSnap=null;
function refreshSnap(){try{_lastSnap=JSON.stringify(_curCols());}catch(e){_lastSnap=null;}}
/* marca _lm als canviats i _del als desapareguts respecte a l'anterior snapshot */
function whoAmI(){
  try{
    if(S.currentUser){const p=personById(S.currentUser);if(p)return p.name;}
    const id=JSON.parse(localStorage.getItem('midweek_identity')||'null');
    if(id&&id.name)return id.name;
  }catch(e){}
  return 'Anònim';
}
function stampLocalChanges(){
  if(_lastSnap===null)return;
  let prev;try{prev=JSON.parse(_lastSnap);}catch(e){return;}
  const now=Date.now();
  S._lm=S._lm||{};S._del=S._del||{};
  /* Abans es comptaven CLAUS NOVES (nDesp>nB4): editar una entitat EXISTENT
     actualitzava _lm[k] però no canviava el comptador → lastEdit NO es
     refrescava → la línia 🌍 d'Opcions quedava amb la data d'una creació
     antiga tot i haver edicions/pujades recents. Ara es compara el CONTINGUT
     d'_lm/_del/_dinersT: qualsevol stamp real (creació, edició o esborrat)
     actualitza l'última actualització global. */
  const _blob=()=>JSON.stringify([S._lm,S._del,S._dinersT||0]);
  const before=_blob();
  /* array per id/nom */
  const cmp=(coll,prevArr,curArr,keyOf)=>{
  if(!Array.isArray(prevArr)||!Array.isArray(curArr))return;
  const cl=a=>a.filter(x=>x&&typeof x==='object'&&keyOf(x)!=null);
  const pm=new Map(cl(prevArr).map(x=>[keyOf(x),x]));
  const cm=new Map(cl(curArr).map(x=>[keyOf(x),x]));
    cm.forEach((v,k)=>{
      const p=pm.get(k);
      if(!p||JSON.stringify(p)!==JSON.stringify(v))_lmSet(coll,k);
    });
    pm.forEach((v,k)=>{if(!cm.has(k))_delSet(coll,k);});
  };
  /* objecte clau->valor (menú) */
  const cmpKV=(coll,prevObj,curObj)=>{
    if(!prevObj||typeof prevObj!=='object'||!curObj||typeof curObj!=='object')return;
    const cm=new Set(Object.keys(curObj));
    Object.keys(curObj).forEach(k=>{
      const p=prevObj[k];
      if(!p||JSON.stringify(p)!==JSON.stringify(curObj[k]))_lmSet(coll,k);
    });
    Object.keys(prevObj).forEach(k=>{if(!cm.has(k))_delSet(coll,k);});
  };
  const c=_curCols();
  cmpKV('menu',prev.menu,c.menu);
  cmp('recipe',prev.recipes,c.recipes,r=>r.id);
  cmp('person',prev.people,c.people,p=>p.id);
  cmp('receipt',prev.receipts,c.receipts,r=>r.id);
  cmp('list',prev.shoppingLists,c.shoppingLists,l=>l.id);
  cmp('trash',prev.deletedLists,c.deletedLists,l=>l.id);
  cmp('item',prev.items,c.items,i=>i.id);
  cmp('cat',prev.categories,c.categories,x=>x);
  cmp('settlement',prev.settlements,c.settlements,s=>JSON.stringify(s));
  cmp('adjust',prev.balanceAdjusts,c.balanceAdjusts,a=>JSON.stringify(a));
  cmp('series',prev.menuSeries,c.menuSeries,r=>r.id);
  cmp('sexc',prev.menuSeriesEx,c.menuSeriesEx,x=>x.seriesId+'|'+x.date);
  cmp('absence',prev.absences,c.absences,x=>x.id);
  cmp('litem',prev.listItems,c.listItems,i=>i.id);
  if(prev.diners!==c.diners)S._dinersT=now;
  if(_blob()!==before){
    /* hi ha hagut un canvi real (creació, EDICIÓ o esborrat) -> qui i quan.
       Camp GLOBAL: viatja al gist i per tant CADA dispositiu veu
       l'última actualització de TOTHOM, no només la seva (el SYNCINFO local
       només informa de la pròpia pujada) */
    S.lastEdit={ts:now,by:whoAmI()};
  }
}

/* merge intel·ligent per claus: cap dispositiu esborra el que l'altre ha afegit */
function mergeStates(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  const rNewer=(remote._syncedAt||0)>=(local._syncedAt||0);
  const out=JSON.parse(JSON.stringify(local));
  /* última actualització GLOBAL: guanya la més recent dels dos, perquè
     a Opcions cada dispositiu vegi també els canvis d'UN ALTRE */
  out.lastEdit=(((remote.lastEdit&&remote.lastEdit.ts)||0)>((local.lastEdit&&local.lastEdit.ts)||0))
    ?remote.lastEdit:(local.lastEdit||remote.lastEdit||null);
  /* _lm / _del fusionats amb max PER CLAU: la memòria d'edicions i
     d'esborrats viatja, i cap dispositiu perd el seu timestamp local
     (Object.assign donaria prioritat al remot i el reversionaria) */
  const _max=(a,b)=>{const o=Object.assign({},a||{});Object.keys(b||{}).forEach(k=>{o[k]=Math.max(o[k]||0,b[k]||0);});return o;};
  out._lm=_max(local._lm,remote._lm);
  out._del=_max(local._del,remote._del);
  out._dinersT=Math.max(local._dinersT||0,remote._dinersT||0);
  const lmOf=(s,k)=>(s._lm&&s._lm[k])||0;
  const delOf=(s,k)=>(s._del&&s._del[k])||0;
  /* decideix QUIN valor sobreviu per a la clau <coll>:<id>:
     - als dos: guanya qui l'ha editat més tard (_lm); sense _lm -> rNewer
     - només local: esborrat remot més recent que la meva edició? -> mort
     - només remot: jo l'he esborrat més tard que la seva edició? -> mort   */
  function pick(coll,id,lHas,rHas,lVal,rVal){
    const k=coll+':'+id;
    const lT=lmOf(local,k),rT=lmOf(remote,k);
    const lD=delOf(local,k),rD=delOf(remote,k);
    if(lHas&&rHas){
      if(lT===0&&rT===0)return rNewer?rVal:lVal;
      return rT>lT?rVal:lVal;
    }
    if(lHas){ if(rD>lT)return undefined; return lVal; }
    if(rHas){ if(lD>rT)return undefined; return rVal; }
    return undefined;
  }
  function mergeArr(coll,lArr,rArr,keyOf,adopt){
    /* defensa: element null/undefined/id absent -> trencaria new Map (i amb
       ell TOTA la sync). Es descarta l'element dolent, no la sincronització. */
    const clean=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==='object'&&keyOf(x)!=null):[];
    const lm=new Map(clean(lArr).map(x=>[keyOf(x),x]));
    const rm=new Map(clean(rArr).map(x=>[keyOf(x),x]));
    const ids=new Set([...lm.keys(),...rm.keys()]);
    const outA=[];
    ids.forEach(id=>{
      const v=pick(coll,id,lm.has(id),rm.has(id),lm.get(id),rm.get(id));
      if(v===undefined)return;
      const o=lm.get(id),r=rm.get(id);
      /* adopt rep (local, remot, GUANYADOR) i només pot enriquir-lo, mai
         substituir-lo: sinó el merge revertiria qui ha guanyat el conflicte */
      outA.push((o&&r&&adopt)?adopt(o,r,v):v);
    });
    return outA;
  }
  /* quan guanya el REMOT, preserva els passos i la foto locals (el gist no
     puja fotos; els passos no viatgen per la línia de1MB) */
  function keepMedia(l,r,v){
    if(v!==r)return v;      /* guanya el local (o no hi ha conflicte) */
    if(!l)return r;
    const o=Object.assign({},r);
    if(!o.photo&&l.photo)o.photo=l.photo;
    if((!o.steps||!o.steps.length)&&l.steps&&l.steps.length)o.steps=l.steps;
    return o;
  }
  function keepList(l,r){
    const base=Object.assign({},(lmNewer('list',l.id,l,r)?r:l));
    const ci=a=>Array.isArray(a)?a.filter(i=>i&&i.id):[];
    const im=new Map(ci(l.items).map(i=>[i.id,i]));
    (r.items||[]).forEach(i=>{
      const ex=im.get(i.id);
      im.set(i.id,ex?Object.assign({},ex,i,{done:!!(ex.done||i.done)}):i);
    });
    base.items=Array.from(im.values());
    return base;
  }
  function lmNewer(coll,id,l,r){
    const k=coll+':'+id;
    return lmOf(remote,k)>lmOf(local,k);
  }
  /* menú: unió de claus resolta per clau */
  const menu={};
  new Set([...Object.keys(local.menu||{}),...Object.keys(remote.menu||{})]).forEach(k=>{
    const v=pick('menu',k,!!(local.menu&&local.menu[k]),!!(remote.menu&&remote.menu[k]),
                local.menu&&local.menu[k],remote.menu&&remote.menu[k]);
    if(v!==undefined)menu[k]=v;
  });
  out.menu=menu;
  /* receptes pròpies: per id; les de biblioteca NO s'importen del gist */
  out.recipes=mergeArr('recipe',(local.recipes||[]), (remote.recipes||[]).filter(r=>!r.book), r=>r.id, keepMedia);
  /* tiquets: per id */
  out.receipts=mergeArr('receipt',local.receipts,remote.receipts,r=>r.id,keepMedia);
  out.receipts.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  /* liquidacions i ajustos: unió (els resets són rars; el balanç es congela igualment) */
  const skey=st=>[st.date,st.fromId,st.toId,st.amount].join('|');
  const skeys=new Set((local.settlements||[]).map(skey));
  const settlements=(local.settlements||[]).slice();
  (remote.settlements||[]).forEach(st=>{if(!skeys.has(skey(st))){settlements.push(st);skeys.add(skey(st));}});
  out.settlements=settlements;
  /* ajustos de balanç: unió per (data|persona|import) — el congelament ha de viatjar */
  const ak=a=>[a.date,a.personId,a.amount].join('|');
  const akeys=new Set((local.balanceAdjusts||[]).map(ak));
  const balAdj=(local.balanceAdjusts||[]).slice();
  (remote.balanceAdjusts||[]).forEach(a=>{if(!akeys.has(ak(a))){balAdj.push(a);akeys.add(ak(a));}});
  out.balanceAdjusts=balAdj;
  /* llistes de compra: per id (_lm/_del) + fusió d'items amb done-union */
  {
    /* defensa: un element null/undefined/d'id absent (array sparse o danyat)
       trencaria TOTA la sincronització dins new Map("… is not an entry
       object"); millor perdre un element corrupte que no sincronitzar res */
    const clean=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==='object'&&x.id):[];
    const lm=new Map(clean(local.shoppingLists).map(l=>[l.id,l]));
    const rm=new Map(clean(remote.shoppingLists).map(l=>[l.id,l]));
    const outL=[];
    new Set([...lm.keys(),...rm.keys()]).forEach(id=>{
      const v=pick('list',id,lm.has(id),rm.has(id),lm.get(id),rm.get(id));
      if(v===undefined)return;
      const L=lm.get(id),R=rm.get(id);
      if(!L||!R){outL.push(v);return;}
      /* els dos la tenen: items amb _lm/_del PER ITEM ('litem') + done-union.
         Abans era una unió simple: els elements esborrats a un dispositiu
         (botó ✕) RESUSCITAVEN a cada cicle de sync — 'la X no funciona'. */
      const base=Object.assign({},v);
      const ci=a=>Array.isArray(a)?a.filter(i=>i&&i.id):[];
      const li=ci(L.items),ri=ci(R.items);
      const lim=new Map(li.map(i=>[i.id,i]));
      const rim=new Map(ri.map(i=>[i.id,i]));
      base.items=mergeArr('litem',li,ri,i=>i.id).map(i=>{
        const a=lim.get(i.id),b=rim.get(i.id);
        /* done-union es manté: marcat a qualsevol dispositiu = marcat */
        return (a&&b)?Object.assign({},i,{done:!!(a.done||b.done)}):i;
      });
      if(R.createdBy&&!base.createdBy)base.createdBy=R.createdBy;
      outL.push(base);
    });
    out.shoppingLists=outL;
    /* PAPERERA (llistes eliminades): unió per id amb _lm/_del — esborrar-la
       a un dispositiu la porta a la paperera de l'altre, i restaurar-la la
       treu d'allà. Els 10 dies es netegen a cada dispositiu amb sweepTrash. */
    {
      const cleanT=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==='object'&&x.id):[];
      const ltm=new Map(cleanT(local.deletedLists).map(l=>[l.id,l]));
      const rtm=new Map(cleanT(remote.deletedLists).map(l=>[l.id,l]));
      const outT=[];
      new Set([...ltm.keys(),...rtm.keys()]).forEach(id=>{
        const v=pick('trash',id,ltm.has(id),rtm.has(id),ltm.get(id),rtm.get(id));
        if(v===undefined)return;
        const L=ltm.get(id),R=rtm.get(id);
        /* els dos la tenen a la paperera: guanya la més recent */
        if(L&&R&&((R.deletedAt||0)>(L.deletedAt||0)))outT.push(R);else outT.push(v);
      });
      out.deletedLists=outT;
    }
  }
  /* llista de la compra: unió per id; done si qualsevol dispositiu la marca */
  const iMap={};
  ((local.shopping&&local.shopping.items)||[]).forEach(i=>iMap[i.id]=i);
  ((remote.shopping&&remote.shopping.items)||[]).forEach(i=>{
    if(!iMap[i.id])iMap[i.id]=i;
    else if(i.done&&!iMap[i.id].done)iMap[i.id].done=true;
  });
  out.shopping={items:Object.values(iMap),stale:!!((local.shopping&&local.shopping.stale)||(remote.shopping&&remote.shopping.stale))};
  /* categories: unió resolta per _lm/_del (esborrar-la a A la treu de B) */
  {
    const cs=new Set([...(local.categories||[]),...(remote.categories||[])]);
    out.categories=Array.from(cs).filter(c=>{
      const k='cat:'+c;
      const lHas=(local.categories||[]).includes(c);
      const rHas=(remote.categories||[]).includes(c);
      return pick('cat',c,lHas,rHas,c,c)!==undefined;
    });
  }
  /* camp simple: guanya qui l'ha editat més tard (_dinersT) */
  out.diners=((remote._dinersT||0)>(local._dinersT||0))?(remote.diners||local.diners):local.diners;
  /* people: merge per ID amb _lm/_del — l'últim editor guanya, i el que un
     dispositiu esborra, esborrat es queda (sense adopt: el guanyador de
     pick ja és l'objecte sencer correcte) */
  out.people=mergeArr('person',local.people,remote.people,p=>p.id);
  /* sèries de menús recurrents: regla per id; excepcions (ocurrències
     esborrades a mà) en unió per sèrie+data, amb _lm/_del */
  out.menuSeries=mergeArr('series',(local.menuSeries||[]),(remote.menuSeries||[]),r=>r.id);
  out.menuSeriesEx=mergeArr('sexc',(local.menuSeriesEx||[]),(remote.menuSeriesEx||[]),x=>x.seriesId+'|'+x.date);
  /* absències ("No assistiré"): per id amb _lm/_del */
  out.absences=mergeArr('absence',(local.absences||[]),(remote.absences||[]),x=>x.id);
  out._syncedAt=Math.max(local._syncedAt||0,remote._syncedAt||0);
  /* mapa de noms: local + remot, per resoldre recipeIds aliens en render */
  const names=Object.assign({},remote._recipeNames||{},local._recipeNames||{});
  out._recipeNames=names;
  return out;
}

/* aplica l'estat remot fusionat; retorna true si hi ha hagut canvi real */
function applyRemote(remote){
  if(!remote)return false;
  const merged=mergeStates(S,remote);
  /* signatura: detecta canvis en TOT el que viatja — people COMPLET (COLOR),
     _lm/_del (edicions i esborrats), llistes, i les receptes pròpies pel seu
     contingut (abans només la longitud: un EDIT no es detectava mai) */
  const sig=o=>JSON.stringify([
    o.menu||{},
    (o.recipes||[]).filter(r=>!r.book).map(r=>r.id+'|'+r.name+'|'+r.category+'|'+r.time+'|'+r.servings+'|'+JSON.stringify(r.ingredients||[])),
    o.receipts||[],o.settlements||[],
    o.shoppingLists||[],
    /* PAPERERA: a la signatura per coherència amb pushSig — la majoria de
       camins ja es detecten via _lm/_del, però si coincideixen i les llistes
       difereixen, applyRemote l'ignoraria i el push local la treuria */
    o.deletedLists||[],
    o.shopping||{},o.categories||[],o.diners,
    (o.people||[]).map(p=>p.id+'|'+p.name+'|'+p.color),
    o.menuSeries||[],o.menuSeriesEx||[],o.absences||[],
    o.balanceAdjusts||[],o._lm||{},o._del||{},o._dinersT||0,
    o.lastEdit||null
  ]);
  if(sig(merged)===sig(S))return false;
  Object.keys(merged).forEach(k=>{if(k!=='ui')S[k]=merged[k];});
  /* persisteix localment sense stampar com a local (els _lm/_del ja venen
     del remot) ni re-programar: el push el fa el runSync que ens ha cridat */
  persistLocal();
  if(!_syncRunning)scheduleSync(); /* crida aïllada (tests/debug): assegura push */
  return true;
}

/* ===== cicle de sync: pull -> merge -> push (mai push a cegues) =====
   Abans save() feia pushToGist(S) directament: si B escrivia sense haver
   rebut l'últim d'A, el blob vell de B ESBOBRAVA els canvis d'A del gist.
   Ara tot passa per runSync, que primer incorpora l'estat remot. */
/* ===== incorporació d'un dispositiu NOU a una gist ja existent =====
   El primer cop que aquest dispositiu sincronitza amb aquesta gist ADOPTA
   l'últim punt d'actualitzacions TAL QUAL. Abans es feia un merge i el seed
   local (usuaris d'exemple "Roser"/"Paolo" + menú de la setmana) s'hi
   barrejava: creava DOS USUARIS NOUS a cada incorporació i trepitjava el
   calendari de menús existent (els timestamps locals del seed eren els més
   recents i guanyaven el merge). La incorporació queda desada per dispositiu
   i per gist a localStorage; els canvis posteriors van pel merge normal. */
const JOIN_KEY='midweek_joined';
function joinedGistId(){try{return localStorage.getItem(JOIN_KEY)||'';}catch(e){return '';}}
function markJoined(id){try{localStorage.setItem(JOIN_KEY,id||((GIST_CFG&&GIST_CFG.gistId)||''));}catch(e){}}
/* MIGRACIÓ: els dispositius que ja sincronitzaven ABANS d'aquesta versió
   (tenen registre d'alguna sincronització correcta) es consideren units —
   si adoptessin de cop perdrien els seus canvis locals encara no pujats. */
try{
  if(getGistCfg()&&!localStorage.getItem(JOIN_KEY)){
    const si=JSON.parse(localStorage.getItem('midweek_syncinfo')||'null');
    if(si&&(si.lastOk||si.lastPushOk))markJoined(getGistCfg().gistId);
  }
}catch(e){}
function adoptRemote(remote){
  /* incorporació EXACTA: res del que aquest dispositiu tingui abans (seed
     d'exemple, proves…) no hi sobreviu, ni es barreja */
  const r=JSON.parse(JSON.stringify(remote));
  delete r.settings;delete r.currentUser;delete r.anonymous;delete r.ui;
  Object.keys(S).forEach(k=>{
    if(k==='settings'||k==='ui'||k==='currentUser'||k==='anonymous')return;
    if(!(k in r))delete S[k];
  });
  Object.keys(r).forEach(k=>{S[k]=r[k];});
  if(!Array.isArray(S.menuSeries))S.menuSeries=[];
  if(!Array.isArray(S.menuSeriesEx))S.menuSeriesEx=[];
  /* un cop incorporat a dades compartides, el seed d'exemple no pot tornar */
  S.seedDone=true;
  persistLocal();
}
let syncIntervalId = null;
let _syncRunning=false, _syncQueued=false, _syncTimer=null;
/* un push que ha fallat (504/xarxa) es re-programa: els canvis locals NO es
   queden perduts esperant que algú faci un altre save */
let PUSH_FAILED=false;
/* revisió del gist vista a l'últim pull (history[0].version): serveix per
   detectar la CARRERA pull→push (algú escriu entre el nostre pull i el
   nostre push: el nostre PATCH el taparia) */
let _lastPulledRev=null;
function runSync(){
  if(!refreshGistCfg())return Promise.resolve(false);
  if(_syncRunning){_syncQueued=true;return Promise.resolve(false);}
  _syncRunning=true;
  return pullFromGist().then(remote=>{
    /* undefined = error de xarxa -> NO push (evita ceguesa); null = gist buit */
    if(remote===undefined)return false;
    let changed=false;
    if(remote&&joinedGistId()!==(GIST_CFG&&GIST_CFG.gistId)){
      /* DISPOSITIU NOU QUE S'INCORPORA: adopta l'últim punt d'actualitzacions
         tal qual (el merge faria reviure el seed local: usuaris "Roser"/
         "Paolo" duplicats i un calendari que trepitjava l'existent) */
      adoptRemote(remote);markJoined();changed=true;
      /* si encara no havia triat identitat (o la triada no existeix a
         l'estat compartit), que es presenti amb la gent de veritat */
      try{
        const u=(typeof getMyIdentity==='function')?getMyIdentity():null;
        const me=(u&&typeof personById==='function')?personById(u.id):null;
        if(!me&&typeof openIdentityModal==='function')openIdentityModal();
      }catch(e){}
    } else if(remote)changed=applyRemote(remote);
    /* push només si el payload local difereix del remot (hi ha canvis
       locals pendents de puxar, o el merge ha produit quelcom nou).
       pushSig ignora _syncedAt: sinó cada cicle empenyia un push buit. */
    const localSig=pushSig(S);
    const remoteSig=remote?pushSig(remote):null;
    if(localSig===remoteSig)return changed;
    /* CARRERA pull→push (demostrada al gist 1/10 16:11:58→16:12:03: el push
       de David va tapar la persona que ella havia pujat 5s abans). El GET
       del pull inclou gist.history[0].version = la revisió que hem LLEGIT.
       Just ABANS de fer PATCH demanem /commits: si history[0].version ja no
       és aquella, algú ha escrit al mig → merge i reintent (màx 3 rondes). */
    const attempt=n=>{
      return fetch('https://api.github.com/gists/'+GIST_CFG.gistId+'/commits?per_page=1',{
        headers:{Authorization:`Bearer ${GIST_CFG.token}`,Accept:'application/vnd.github+json',
                 'User-Agent':((typeof APP_VERSION!=='undefined')?'appats/'+APP_VERSION:'appats')}
      }).then(r=>r.ok?r.json():[]).then(hs=>{
        const head=(Array.isArray(hs)&&hs[0]&&hs[0].version)||null;
        if(head&&_lastPulledRev&&head!==_lastPulledRev&&n>0){
          /* el gist ha canviat des del nostre pull: re-pull + fusió + re-push */
          return pullFromGist().then(r2=>{
            if(r2===undefined){PUSH_FAILED=true;return changed;}
            const ch2=applyRemote(r2);
            return attempt(n-1).then(v=>ch2||v);
          });
        }
        return pushToGist(S).then(()=>changed);
      });
    };
    return attempt(2).catch(()=>{PUSH_FAILED=true;return changed;});
  }).catch(e=>{console.warn('sync error:',e);return false;}).finally(()=>{
    _syncRunning=false;
    if(_syncQueued){_syncQueued=false;scheduleSync(0);}
    else if(PUSH_FAILED){PUSH_FAILED=false;scheduleSync(8000);}
  });
}
function scheduleSync(delay){
  if(!refreshGistCfg())return;
  clearTimeout(_syncTimer);
  _syncTimer=setTimeout(()=>{runSync().then(changed=>{if(changed)try{boot(false);}catch(e){}});},
                       delay==null?600:delay);
}
function startPeriodicSync(intervalMs = 30000) {
  stopPeriodicSync();
  syncIntervalId = setInterval(()=>{
    runSync().then(changed=>{if(changed)try{boot(false);}catch(e){}});
  }, intervalMs);
}
function stopPeriodicSync() {
  if (syncIntervalId) {
    clearInterval(syncIntervalId);
    syncIntervalId = null;
  }
}
async function initialSync() {
  try {
    const changed=await runSync();
    if(changed){try{boot(false);}catch(e){}}
  } catch (e) {
    console.warn('Initial sync failed:', e);
  }
  startPeriodicSync();
}
/* actualització automàtica en tornar a primer pla / obrir l'app:
   el setInterval de 30s pot estar suspès al mòbil; en recuperar l'app cal
   pull immediat (és exactament "quan obres la app") */
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)scheduleSync(0);
});
window.addEventListener('pageshow',()=>scheduleSync(0));

/* ============ estat + persistència ============ */



S.shopping=S.shopping&&Array.isArray(S.shopping.items)?S.shopping:{items:[],stale:false};
S.settings=Object.assign({apiKey:(window.MIDWEEK_OPENROUTER_KEY||''),model:'google/gemini-2.5-flash'},S.settings);
/* v86: la clau i el model d'IA vénen INCLOSOS a l'app (key.js, al repo) —
   són la font única: el que hi hagi desat al navegador NO els pot substituir. */
try{
  if(window.APP_AI&&window.APP_AI.key)S.settings.apiKey=window.APP_AI.key;
  if(window.APP_AI&&window.APP_AI.model)S.settings.model=window.APP_AI.model;
}catch(e){}
/* models trencats/desactualitzats -> el model que ve amb l'app */
if(['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free','google/gemma-4-26b-a4b-it:free','google/gemma-3-27b-it:free','google/gemini-2.5-flash'].indexOf(S.settings.model)>=0){S.settings.model=(window.APP_AI&&window.APP_AI.model)||'mimo-v2.6-flash';}
/* snapshot de referència: sense ell el primer save() no detectaria res */
try{refreshSnap();}catch(e){}

function save(){
  try{
    S._syncedAt=Date.now();
    /* punt de restauració automàtic (com a mínim cada 3 minuts) */
    try{autoBackupIfDue();}catch(e){}
    /* 1) marca els canvis locals (_lm/_del) respecte a l'anterior snapshot */
    stampLocalChanges();
    /* 2) persisteix localment */
    localStorage.setItem(LS_KEY,JSON.stringify(S));
    refreshSnap();
    flashSync(true);
    /* 3) pull -> merge -> push diferit: MAI push a cegues (abans esborrava
          els canvis que l'altre dispositiu hagués pogut fer al gist) */
    scheduleSync();
  }catch(e){console.error(e);try{flashSync(false);}catch(e2){}}
}
/* persisteix localment sense re-programar sync (ús dins d'un runSync) */
function persistLocal(){
  try{
    localStorage.setItem(LS_KEY,JSON.stringify(S));
    refreshSnap();
  }catch(e){console.warn(e);}
}
let flashT=null;
function flashSync(ok){
  const dot=$('#syncDot'),lab=$('#syncLabel');
  if(!dot)return;
  dot.classList.toggle('err',!ok||AUTH_BROKEN);
  lab.textContent=AUTH_BROKEN?'⚠ Token invàlid':(ok?'Desat ✓':'Error!');
  clearTimeout(flashT);
  flashT=setTimeout(()=>{dot.classList.remove('err');lab.textContent='Local';},1400);
}

/* ============ INFO D'ÚLTIMA ACTUALITZACIÓ (Opcions, a baix de tot) ============
   L'usuari ha de poder comprovar si la sincronització ha funcionat i qui
   l'ha feta, sense obrir la consola. */
const SYNCINFO_KEY='midweek_syncinfo';
function noteSync(ok,dir,detail){
  try{
    const prev=JSON.parse(localStorage.getItem(SYNCINFO_KEY)||'{}');
    const who=(S.currentUser&&personById(S.currentUser))?personById(S.currentUser).name:'An\u00f2nim';
    const info={ts:Date.now(),by:who,dir:dir,ok:!!ok,detail:detail||''};
    localStorage.setItem(SYNCINFO_KEY,JSON.stringify({
      lastOk:ok?info:(prev&&prev.lastOk)||null,
      lastPushOk:((ok&&dir==='push')?info:(prev&&prev.lastPushOk))||null,
      last:info
    }));
    if(typeof renderSyncInfo==='function')renderSyncInfo();
  }catch(e){}
}
function fmtDataHora(ts){
  try{return new Date(ts).toLocaleString('ca-ES',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});}
  catch(e){return new Date(ts).toLocaleString();}
}
function renderSyncInfo(){
  const el=document.getElementById('syncInfo');if(!el)return;
  let info=null;try{info=JSON.parse(localStorage.getItem(SYNCINFO_KEY)||'null');}catch(e){}
  let html='';
  /* 0) DIAGNÒSTIC D'AQUEST DISPOSITIU: versió en execució + credencials.
         Sense això no es pot distingir "l'app no sincronitza" de "el gist no
         rep res" a distància (el camp sense credencials abans era silenciós:
         runSync tornava false i cap línia ho deia) */
  html+='📱 <b>Versió:</b> v'+((typeof APP_VERSION!=='undefined')?APP_VERSION:'?')+' · ';
  let _cfg=null;try{_cfg=(typeof getGistCfg==='function')?getGistCfg():null;}catch(e){}
  if(_cfg){
    html+='🔗 <b>Credencials:</b> ✓ desades · '+esc((typeof cfgFingerprint==='function'&&cfgFingerprint(_cfg))||(String(_cfg.gistId).slice(0,6)+'…'))+'<br>';
    if(typeof AUTH_BROKEN!=='undefined'&&AUTH_BROKEN)
      html+='<span style="color:#C77D46">⚠ Token rebutjat per GitHub: aquest dispositiu LLEGEIX però NO pot puxar.<br></span>';
  }else{
    html+='<span style="color:#C77D46"><b>⚠ SENSE CREDENCIALS — aquest dispositiu NO sincronitza.</b> Desa l\'ID i el token a «Sincronització», més amunt.<br></span>';
  }
  /* 1) GLOBAL (viatja al gist): l'última edició de QUALSEVOL dispositiu */
  const g=S.lastEdit;
  if(g&&g.ts){
    html+='🌍 <b>Última actualització (de qualsevol dispositiu):</b> '+fmtDataHora(g.ts)
       +' · feta per <b>'+esc(g.by||'algú')+'</b><br>';
  }else{
    html+='🌍 Encara no hi ha cap canvi registrat a l’estat compartit.<br>';
  }
  /* 2) LOCAL: com ha anat la connexió D'AQUEST dispositiu */
  if(!info){
    html+='<span class="muted tiny">Aquest dispositiu encara no s’ha connectat.</span>';
    el.innerHTML=html;return;
  }
  if(info.lastPushOk)html+='📤 <b>Aquest dispositiu ha pujat:</b> '+fmtDataHora(info.lastPushOk.ts)+' · feta per <b>'+esc(info.lastPushOk.by)+'</b><br>';
  else html+='📤 Aquest dispositiu encara no ha pujat cap canvi.<br>';
  const l=info.last;
  if(l.ok)html+='✅ <b>Última comprovació:</b> '+fmtDataHora(l.ts)+' · '+esc(l.by)+' · '+(l.dir==='push'?'pujada al gist':'baixada del gist');
  else html+='⚠ <b>Últim intent fallit:</b> '+fmtDataHora(l.ts)+' · '+esc(l.detail||'error de xarxa');
  el.innerHTML=html;
}

/* ============ C\u00d2PIES DE SEGURETAT \u2014 5 \u00daltIMS CANVIS ============
   Guarda l'estat ABANS d'una acci\u00f3 destructiva (esborrar llista, recepta,
   tiquet\u2026) i un punt autom\u00e0tic cada 3 minuts. Restaurar neteja _del/_lm:
   si no, les tombstones de l'esborrat tornarien a matar el que recuperem. */
const BACKUP_KEY_UNUSED=null;
function pushBackup(label){/* ELIMINAT: les còpies de seguretat s'han retirat   (es demanava eliminar-les). En el seu lloc, la paperera de llistes. */}
let _lastAutoBackup=0;
function autoBackupIfDue(){/* ELIMINAT (ja no hi ha còpies de seguretat) */}
function restoreBackup(i){toast('Ja no hi ha còpies de seguretat: ara les llistes esborrades van a la paperera.');}
function renderBackups(){try{renderTrash();}catch(e){}}

/* ============ PAPERERA DE LLISTES (soft delete, 10 dies) ============
   Esborrar una llista NO la destrueix: es mou a S.deletedLists amb
   l'hora d'esborrat. La paperera és part de S, per tant VIATJA AL GIST
   (si esborres a un dispositiu, a l'altre desapareix també, i pots
   restaurar-la des de qualsevol). Passats TRASH_DAYS s'esborra sola. */
const TRASH_DAYS=10;
const TRASH_MS=TRASH_DAYS*24*60*60*1000;
function trashLists(){
  if(!Array.isArray(S.deletedLists)) S.deletedLists=[];
  return S.deletedLists;
}
function sweepTrash(){
  /* esborra permanentment les llistes que han passat de 10 dies */
  try{
    const t=trashLists(), now=Date.now();
    const keep=t.filter(l=>l&&now-((l.deletedAt||0))<TRASH_MS);
    if(keep.length!==t.length){S.deletedLists=keep;save();}
  }catch(e){console.warn('sweepTrash',e);}
}
function deleteList(l){
  if(!l)return;
  const t=trashLists();
  if(!t.some(x=>x.id===l.id)){
    const copy=JSON.parse(JSON.stringify(l));
    copy.deletedAt=Date.now();
    t.unshift(copy);
    S.deletedLists=t.slice(0,60); /* sostre de seguretat */
  }
  S.shoppingLists=(S.shoppingLists||[]).filter(x=>x.id!==l.id);
}
function restoreList(id){
  const t=trashLists();
  const i=t.findIndex(x=>x.id===id);
  if(i<0)return null;
  const l=Object.assign({},t[i]);
  delete l.deletedAt;
  t.splice(i,1);
  S.deletedLists=t;
  if(!(S.shoppingLists||[]).some(x=>x.id===l.id))S.shoppingLists.push(l);
  curListId=l.id;
  save();renderLists();updateShopBadge();renderTrash();
  return l;
}
function viewTrashedList(id){
  const l=trashLists().find(x=>x.id===id);
  if(!l)return;
  const left=Math.max(0,TRASH_DAYS-Math.floor((Date.now()-(l.deletedAt||0))/86400000));
  const items=(l.items||[]).map(i=>
    '<li style="list-style:none;padding:3px 0;border-bottom:1px dashed var(--border)">'
    +(i.qty?'<b>'+esc(String(i.qty))+(i.unit?' '+esc(i.unit):'')+'</b> ':'')
    +esc(i.name)+(i.done?' <span class="muted tiny">✓</span>':'')+'</li>').join('');
  openModal('<h3 style="margin-top:0">'+esc(l.name||'Llista')+'</h3>'
    +'<p class="muted tiny" style="margin-top:-6px">Esborrada el '+fmtDataHora(l.deletedAt||Date.now())
    +' · s’esborrarà sola en '+left+' dia'+(left===1?'':'s')+'</p>'
    +(items?('<ul style="margin:8px 0;padding:0">'+items+'</ul>'):'<p class="muted">Llista buida.</p>')
    +'<div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px">'
    +'<button class="btn btn-sm" data-close>Tanca</button>'
    +'<button class="btn btn-sm" data-restore-trash="'+esc(l.id)+'">♻️ Restaurar</button></div>');
}
function renderTrash(){
  const el=document.getElementById('trashList');if(!el)return;
  const t=trashLists();
  if(!t.length){
    el.innerHTML='<p class="muted tiny">No hi ha cap llista esborrada.</p>';
    return;
  }
  el.innerHTML=t.map(l=>{
    const left=Math.max(0,TRASH_DAYS-Math.floor((Date.now()-(l.deletedAt||0))/86400000));
    return '<div class="backup-row"><div class="info"><b>'+esc(l.name||'Llista')+'</b><br>'
      +fmtDataHora(l.deletedAt||Date.now())+' · '+((l.items||[]).length)+' productes'
      +' · queda(n) '+left+' dia'+(left===1?'':'s')+'</div>'
      +'<span class="row" style="gap:6px">'
      +'<button class="btn btn-sm" data-view-trash="'+esc(l.id)+'">👁 Veure</button>'
      +'<button class="btn btn-sm" data-restore-trash="'+esc(l.id)+'">♻️ Restaurar</button></span></div>';
  }).join('');
  applyTrashToggle();
}
/* paperera plegable per defecte (v85) */
let trashOpen=false;
function applyTrashToggle(){
  const el=document.getElementById('trashList');const b=document.getElementById('trashToggleBtn');
  if(!el)return;
  el.classList.toggle('collapsed',!trashOpen);
  if(b){const n=trashLists().length;b.textContent=(trashOpen?'▾ Amaga':'▸ Mostra')+(n?' ('+n+')':'');b.setAttribute('aria-expanded',String(trashOpen));}
}
(function(){
  const tg=document.getElementById('trashToggleBtn');
  if(tg)tg.addEventListener('click',()=>{trashOpen=!trashOpen;applyTrashToggle();});
})();
/* delegació: veure / restaurar (paperera i modal) */
(function(){
  const fire=(e)=>{
    const v=e.target.closest('[data-view-trash]');
    if(v){viewTrashedList(v.dataset.viewTrash);return;}
    const r=e.target.closest('[data-restore-trash]');
    if(r){
      const l=restoreList(r.dataset.restoreTrash);
      if(l){closeModal();toast('Llista «'+l.name+'» restaurada ✓');}
      else toast('Ja no hi és.');
    }
  };
  const box=document.getElementById('trashList');
  if(box)box.addEventListener('click',fire);
  const mb=document.getElementById('modalBg');
  if(mb)mb.addEventListener('click',fire);
})();

/* ============ PALETA DELS \u00c0PATS LLIURES ============
   Per diferenciar visualment tipus de plats (primers, segons, postres\u2026)
   en lloc que totes les pastilles surtin blanques. */
const MEAL_COLORS=[
  ['','Blanc (per defecte)'],
  ['#F5E381','Groc'],
  ['#AAC9B6','Verd clar'],
  ['#5E8772','Salvia (fosc)'],
  ['#C77D46','Taronja (fosc)'],
  ['#7FA8C9','Blau'],
  ['#B18FC9','Lila'],
  ['#E39BB0','Rosa']
];
function isDarkColor(hex){
  const h=String(hex||'').replace('#','');
  if(h.length<6)return false;
  const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);
  if(isNaN(r)||isNaN(g)||isNaN(b))return false;
  return (0.299*r+0.587*g+0.114*b)<150;
}
/* comensals per defecte d'un àpat nou = total d'usuaris d'Àppats */
function defaultDiners(){return (S.people&&S.people.length)||S.diners||2;}

function makeFreeMeal(note,color,diners){
  const m={recipeId:null,note:note,diners:diners};
  if(color)m.color=color;
  if(S.currentUser&&personById(S.currentUser))m.by=S.currentUser;
  return m;
}



/* ============ ETIQUETES MÚLTIPLES DERIVADES DELS INGREDIENTS ============ */
const TAG_RULES=[
  {id:'🐟 Peix i marisc', re:/bacall[aà]|salm[oó]|tonyina|bon[ií]tol|llu[cç]|merlu[çz]|pescadill|rape|llenguado|llobarro|dorada|verat|jurel|sardin|seit[oó]|anxov|truita|gall de mar|galera|llam[aà]ntol|escamarlan|gamb|llagost[ií]n|muscle|clo[iï]ss|calamar|s[ií]pia|pop\b|popet|cigala|navall|berberec|marisc|peix|arengada/i},
  {id:'🍗 Aus i conill', re:/pollastre|conill|\baus\b|[àa]nec|guatlla|gall dindi|perdiu|gallina|pavo/i},
  {id:'🍖 Carn', re:/vedella|ternera|porc\b|llom\b|xai|corder|botifarr|pernil|fuet|salsitx|xori[cç]|morcilla|panceta|cansalada|bac[oó](?![a-zà-ÿ])|costell|xulleta|hamburgues|carn\b|capipota|cua de bou|cervell|fetge|ronyon|callos|llardons|sobrassada/i},
  {id:'🫘 Llegums', re:/cigron|llenti|fesol\b|fesols|monget(es|a) (blanqu|negre|roge|sequ)|jud[ií]a blanca|fava\b|faves\b|p[eè]sol(s)?\b/i},
  {id:'🥬 Verdures', re:/tom[aà]quet|ceb(a|es|olla)|all(s|\b)|pastanag|patat|pebrot|carbass[oó]?|alberg[ií]ni|espinac|bleda|enciam|escarol|end[ií]via|carxof|esp[aà]rrec|br[oò]quil|col\b|coliflor|porro|mongeta verda|jud[ií]a verde|champiny[oó]|xampiny[oó]|bolet|moixernon|cogombr|remolatx|api\b|cal[cç]ot|samfaina|escalivad|pisto|trinxat/i},
  {id:'🍝 Arròs i pasta', re:/arr[oò]s|espaguet|macarr[oó]|fideu|tallar[ií]n|canelon|lasany|cusc[uú]s|quinoa|pasta\b/i},
  {id:'🥔 Tubercles i cereals', re:/patat|moniato|trumfa|polenta|mill\b/i},
  {id:'🥚 Ous', re:/\bou(s)?\b|yema|clara de/i},
  {id:'🍰 Dolç', re:/sucre|xocolat|cacau|mel\b|canela|gelat[ií]|nata muntada|mascarpone|galeta|confitura|alm[ií]bar|van[ií]l|crema catalana/i},
  {id:'🌶️ Picant', re:/cayena|xili|chili|pebrot picant|harissa|tabasc|\bpicant/i},
];
const HEALTHY_FISH=/bacall[aà]|salm[oó]|tonyina|llu[cç]|merlu[çz]|rape|sardin|gamb|muscle|clo[iï]ss|peix|marisc/i;
const HEALTHY_FAT=/frit|arrebossat|panxeta|bacon|cansalada|foie|crema de llet|nata\b|xocolat|brandy|licor/i;
const FRIED=/bunyol|croquet|frit|arrebossat|past[ií]s|carbonara|fullada|brisé/i;

function computeTags(r){
  const ings=(r.ingredients||[]).map(i=>String(i.name||'').toLowerCase()).join(' · ');
  const hay=(r.name||'')+' '+ings;
  const tags=[];
  TAG_RULES.forEach(t=>{ if(t.re.test(hay)) tags.push(t.id); });
  if(!tags.includes('🍰 Dolç')&&/postres|dol[cç]/i.test(r.category||'')) tags.push('🍰 Dolç');
  const isDessert=tags.includes('🍰 Dolç');
  const isFried=FRIED.test(r.name||'');
  const isSauce=/salsa|alioli|alliol|beixamel|maionesa|romesco/i.test(r.name||'');
  const lean=HEALTHY_FISH.test(ings)||tags.includes('🫘 Llegums')||tags.includes('🥬 Verdures');
  const heavyFat=HEALTHY_FAT.test(ings)
    ||(r.ingredients||[]).some(i=>/oli|mantega|maionesa/i.test(i.name||'')&&typeof i.qty==='number'&&i.qty>=100);
  if(!isDessert&&!isFried&&!isSauce&&lean&&!heavyFat) tags.push('🥗 Saludable');
  const meaty=tags.some(t=>['🍖 Carn','🍗 Aus i conill','🐟 Peix i marisc'].includes(t));
  if(!meaty&&!isDessert&&!isSauce) tags.push('🌱 Vegetarià');
  if(r.time&&parseFloat(r.time)<=25) tags.push('⚡ Ràpid');
  return tags;
}
function ensureTags(r){
  if(!Array.isArray(r.tags)||!r.tags.length) r.tags=computeTags(r);
  return r.tags;
}

const recipeById=id=>byId(S.recipes,id);
const personById=id=>byId(S.people,id);
/* resol una recepta d'un àpat: primer per id; si no hi és (banc importat amb IDs
   aleatoris a cada dispositiu), busca-la pel nom recordat a _recipeNames */
function mealRecipe(m){
  if(!m)return null;
  let r=byId(S.recipes,m.recipeId);
  if(r)return r;
  const nm=(S._recipeNames||{})[m.recipeId];
  if(nm){
    r=S.recipes.find(x=>x.name===nm);
    if(r){
      /* re-liga la recepta local per evitar la cerca a cada render */
      m.recipeId=r.id;
      return r;
    }
    /* aquest dispositiu no té la recepta (banc no importat): mostra'n el nom,
       sense extracte ni fitxa; quan importi el banc es re-ligarà sola */
    return {name:nm,ingredients:[],steps:null,_ghost:true};
  }
  return null;
}

/* barra de cerca compacta al fer scroll (amaga filtres de llibre) */
let __stickyCollapsed=false;
window.addEventListener('scroll',()=>{
  const bar=document.querySelector('#tab-recipes .sticky-bar');
  if(!bar)return;
  const collapsed=window.scrollY>40;
  if(collapsed===__stickyCollapsed)return;
  __stickyCollapsed=collapsed;
  bar.classList.toggle('collapsed',collapsed);
}, {passive:true});

/* alçada real del header -> variable CSS per a barres sticky (mobil: 2 files) */
function syncHeaderH(){
  const h=document.querySelector('header.app');
  if(!h||!h.offsetHeight)return;
  document.documentElement.style.setProperty('--headerH', h.offsetHeight+'px');
}
window.addEventListener('resize',syncHeaderH);
window.addEventListener('load',syncHeaderH);
document.addEventListener('DOMContentLoaded',syncHeaderH);
try{syncHeaderH();}catch(e){}
setInterval(syncHeaderH,3000); /* el header pot canviar (tabs wrap a mobil) */

/* ---------------- pestanyes ---------------- */
function initTabs(){
  if(typeof S==='undefined' || !S.ui){
    // S no inicialitzat encara (receipts.js encara no ha cridat boot)
    setTimeout(initTabs, 50);
    return;
  }
  $$('nav.tabs button').forEach(b=>{
    b.style.touchAction = 'manipulation';
    b.addEventListener('click',()=>{
      /* cada pas protegit: cap excepció pot impedir el canvi de pestanya */
      try{S.ui.tab=b.dataset.tab;}catch(e){console.error(e);}
      try{save();}catch(e){console.error('save failed',e);}
      try{renderTabs();}catch(e){console.error('render failed',e);}
      try{window.scrollTo(0,0);}catch(e){}
    });
  });
}
// Assegura't que el DOM està llest (per si SW serveix HTML vell amb JS nou)
if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',initTabs);
}else{
  initTabs();
}
function switchTab(t){S.ui.tab=t;renderTabs();try{syncHeaderH();}catch(e){}}
function renderTabs(){
  $$('nav.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===S.ui.tab));
  ['menu','recipes','shop','receipts','settings'].forEach(t=>{
    const el=document.getElementById('tab-'+t);
    if(el)el.classList.toggle('hidden',S.ui.tab!==t);
  });
  updateShopBadge();
}
function updateShopBadge(){
  let n=0;
  (S.shoppingLists||[]).forEach(l=>{n+=(l.items||[]).filter(i=>!i.done).length;});
  const el=$('#tabShopCount');
  if(el)el.textContent=n?(' '+n):'';
}

/* ============================================================
   MENÚ SETMANAL
   ============================================================ */
let weekStart=mondayOf(new Date()); // sempre setmana actual

function renderWeekBar(){
  const end=new Date(weekStart.getTime()+6*86400000);
  $('#weekLabel').textContent=fmtDate(weekStart)+' – '+fmtDate(end);
  $('#dinersVal').textContent=S.diners;
}

function renderMenu(){
  const tbl=$('#menuTable'),t=todayIso();
  /* amplades de columna explícites: amb <col> el navegador NO pot derivar
     amplades del contingut, així que la taula sempre càpigua dins el que el
     contenidor pot desplaçar (sense marge blanc a la dreta) */
  let html='<colgroup><col style="width:74px">'+Array(7).fill('<col>').join('')+'</colgroup>'
    +'<thead><tr><th style="width:74px"></th>'+DAYS.map((d,i)=>{
    const dt=new Date(weekStart.getTime()+i*86400000);
    const today=iso(dt)===t;
    return '<th class="'+(today?'today-col':'')+'">'+DAY_LONG[d]
      +'<br><span class="muted tiny" style="font-weight:400">'+fmtDate(dt)+'</span>'
      +(today?' 📍':'')+'</th>';
  }).join('')+'</tr></thead><tbody>';
  for(const sl of SLOTS){
    html+='<tr><th style="text-align:left;font-size:14px">'+sl.l+'</th>';
    for(let i=0;i<7;i++){
      const key=iso(new Date(weekStart.getTime()+i*86400000))+'|'+sl.id;
      const meals=S.menu[key]||[];
      let chips='';
      meals.forEach((m,idx)=>{
        const r=mealRecipe(m);
        const name=r?r.name:(m.note||'(àpat lliure)');
        const emo=window.dishEmoji?dishEmoji(r):'🍽️';
        /* color de pastilla: àpats lliures poden diferenciar-se visualment
           (primer plat, segon, postres…) en lloc de tots blancs */
        const cc=m.color||'';
        const chipCls='meal-chip'+(cc?' colorized':'')+(cc&&isDarkColor(cc)?' dark':'');
        const chipStyle=cc?' style="background:'+esc(cc)+'"':'';
        /* extracte: 2 primers ingredients; el nom és un enllaç a la fitxa */
        let excerpt='';
        if(r&&r.ingredients&&r.ingredients.length){
          excerpt=r.ingredients.slice(0,2).map(i=>i.name).join(' · ')
            +(r.ingredients.length>2?' · …':'');
        }
        chips+='<div class="'+chipCls+'"'+chipStyle+' draggable="true" data-key="'+key+'" data-idx="'+idx+'" data-id="open-meal">'
          +'<span class="t">'+emo+' '+((r&&!r._ghost)?'<a class="meal-link" data-recipe="'+r.id+'" title="Obre la fitxa de la recepta">'+esc(name)+'</a>':esc(name))+'</span>'
          +(excerpt?'<span class="x2 tiny muted">'+esc(excerpt)+'</span>':'')
          +'<span class="s">👥 '+mealRealDiners(key,m)+(absencesFor(key).length?' (de '+m.diners+')':'')+(r?'':' · 📝')+(m.seriesId?' · 🔁':'')+'</span>'
          +(m.by&&personById(m.by)?'<span class="by-chip" title="Posat per '+esc(personById(m.by).name)+'"><span class="dotc" style="background:'+esc(personById(m.by).color)+'"></span>'+esc(personById(m.by).name)+'</span>':'')
          +'<button class="x" data-del-key="'+key+'" data-del-idx="'+idx+'" title="Elimina">✕</button></div>';
      });
      html+='<td class="slot'+(meals.length?'':' empty')+'" data-slot="'+sl.l+'" data-drop-key="'+key+'">'+chips
        +'<button class="add-meal" data-add-key="'+key+'" title="Afegeix àpat">+</button></td>';
    }
    html+='</tr>';
  }
  tbl.innerHTML=html+'</tbody>';
}

function pushMeal(key,meal,recur){
  /* marca qui ha posat l'àpat (usuari actiu; anònim queda sense marca) */
  if(S.currentUser){
    const me=personById(S.currentUser);
    if(me){meal.by=S.currentUser;}
  }
  addMealRaw(key,meal,recur);
  save();renderMenu();markStale();
}
/* sense save/render (útil per afegir varis àpats d'un cop) */
function addMealRaw(key,meal,recur){
  if(recur==='week'||recur==='month'){
    const sid=uid();
    meal.seriesId=sid;
    S.menuSeries=S.menuSeries||[];
    S.menuSeries.push({id:sid,every:recur,startDate:key.split('|')[0],slot:key.split('|')[1],
      recipeId:meal.recipeId||null,note:meal.note||'',color:meal.color||'',
      diners:meal.diners,by:meal.by||''});
    (S.menu[key]=S.menu[key]||[]).push(meal);
    ensureSeries(); /* materialitza les properes ocurrències */
  }else{
    (S.menu[key]=S.menu[key]||[]).push(meal);
  }
}
function removeMeal(key,idx){
  const arr=S.menu[key]||[];
  arr.splice(idx,1);
  if(!arr.length)delete S.menu[key];
  save();renderMenu();markStale();
}
/* eliminació des de la UI: si l'àpat pertany a una sèrie recurrent, pregunta
   si vol dir només aquest dia o tota la sèrie */
function confirmRemoveMeal(key,idx){
  const m=(S.menu[key]||[])[idx];
  if(!m||!m.seriesId){pushBackup('Eliminar àpat');removeMeal(key,idx);return;}
  const rule=(S.menuSeries||[]).find(r=>r.id===m.seriesId);
  const rep=(rule&&rule.every==='month')?'el mateix dia de cada mes':'cada setmana';
  openModal('<h2>Eliminar àpat recurrent</h2>'
    +'<p class="muted\">Aquest àpat es repeteix <b>'+rep+'</b>. Què vols eliminar?</p>'
    +'<div class="modal-foot"><button class="btn" id="recCancel">Cancel·la</button>'
    +'<div style="display:flex;gap:8px;flex-wrap:wrap\">'
    +'<button class="btn" id="recOne">Només aquest dia</button>'
    +'<button class="btn btn-danger" id="recAll">Tota la sèrie</button></div></div>');
  $('#recCancel').onclick=closeModal;
  $('#recOne').onclick=()=>{
    exceptSeries(m.seriesId,key.split('|')[0]);
    removeMeal(key,idx);closeModal();toast('Eliminat només d’aquest dia');
  };
  $('#recAll').onclick=()=>{
    pushBackup('Eliminar sèrie recurrent');
    removeSeries(m.seriesId);save();renderMenu();markStale();closeModal();
    toast('Sèrie recurrent eliminada');
  };
}
function markStale(){
  if(S.shopping.items.length){
    S.shopping.stale=true;
  }
  /* les llistes generades des del menú queden desfasades quan el menú canvia */
  let touched=false;
  (S.shoppingLists||[]).forEach(l=>{
    if(l._fromMenu&&(l.items||[]).some(i=>!i.done)){l._stale=true;touched=true;}
  });
  if(touched||S.shopping.stale){save();updateShopStatus();renderLists();}
}

/* ============================================================
   MENÚS RECURRENTS ("cada setmana" / "el mateix dia de cada mes")
   La sèrie es materialitza com a entrades normals del menú (claus
   data|slot) perquè el sync, la llista de compra i la impressió
   funcionin igual; cada ocurrència porta seriesId. Les eliminacions
   puntuals es registren a menuSeriesEx perquè no es regenerin.
   ============================================================ */
function seriesDates(rule,untilIso){
  const out=[];
  const start=rule.startDate;
  if(rule.every==='week'){
    const d=new Date(start+'T00:00:00');
    for(let i=0;i<260;i++){
      const s=iso(d);
      if(s>untilIso)break;
      out.push(s);
      d.setDate(d.getDate()+7);
    }
  }else{ /* month: el mateix dia de cada mes (si el mes no el té, s'omet) */
    const s0=new Date(start+'T00:00:00');
    const day=s0.getDate();
    for(let i=0;i<48;i++){
      const t=new Date(s0.getFullYear(),s0.getMonth()+i,1);
      const dim=new Date(t.getFullYear(),t.getMonth()+1,0).getDate();
      if(day>dim)continue;
      t.setDate(day);
      const s=iso(t);
      if(s>untilIso)break;
      out.push(s);
    }
  }
  return out;
}
/* materialitza les ocurrències FUTURES que manquin (idempotent: el que ja
   existeix o és excepció no es toca). Retorna true si hi ha hagut canvis. */
function ensureSeries(){
  const rules=S.menuSeries||[];
  if(!rules.length)return false;
  const today=todayIso();
  const until=iso(new Date(Date.now()+400*86400000)); /* ≈13 mesos d'horitzó */
  const ex=new Set((S.menuSeriesEx||[]).map(x=>x.seriesId+'|'+x.date));
  let changed=false;
  rules.forEach(rule=>{
    seriesDates(rule,until).forEach(day=>{
      if(day<today)return;          /* el passat ja està escrit: no es regenera */
      if(ex.has(rule.id+'|'+day))return;
      const key=day+'|'+rule.slot;
      const arr=S.menu[key]=S.menu[key]||[];
      if(arr.some(m=>m&&m.seriesId===rule.id))return;
      const m={recipeId:rule.recipeId||null,note:rule.note||'',
               diners:rule.diners||2,seriesId:rule.id};
      if(rule.color)m.color=rule.color;
      if(rule.by)m.by=rule.by;
      arr.push(m);changed=true;
    });
  });
  return changed;
}
/* excepció: aquesta ocurrència s'ha esborrat a mà i no s'ha de regenerar */
function exceptSeries(seriesId,date){
  S.menuSeriesEx=S.menuSeriesEx||[];
  if(!S.menuSeriesEx.some(x=>x.seriesId===seriesId&&x.date===date))
    S.menuSeriesEx.push({seriesId:seriesId,date:date});
}
/* elimina tota la sèrie: regla, ocurrències i excepcions */
function removeSeries(seriesId){
  S.menuSeries=(S.menuSeries||[]).filter(r=>r.id!==seriesId);
  S.menuSeriesEx=(S.menuSeriesEx||[]).filter(x=>x.seriesId!==seriesId);
  Object.keys(S.menu).forEach(k=>{
    S.menu[k]=(S.menu[k]||[]).filter(m=>m&&m.seriesId!==seriesId);
    if(!S.menu[k].length)delete S.menu[k];
  });
}

/* ============================================================
   ASSISTÈNCIA ("No assistiré"): cadascú pot dir que no menja un
   àpat concret i així qui cuina veu el número REAL de persones.
   Registre per id (absences) perquè el sync de dos dispositius
   simultanis no es perdi cap absència.
   ============================================================ */
function absencesFor(key){return (S.absences||[]).filter(a=>a&&a.key===key);}
function mealRealDiners(key,m){return Math.max(0,(m.diners||0)-absencesFor(key).length);}
function isAbsent(key,pid){return !!(pid&&(S.absences||[]).some(a=>a&&a.key===key&&a.personId===pid));}
function toggleAbsent(key){
  const me=S.currentUser||'';
  if(!me){toast('Identifica-t per poder dir que no assistiràs.');return false;}
  if(isAbsent(key,me)){
    S.absences=(S.absences||[]).filter(a=>!(a.key===key&&a.personId===me));
    save();renderMenu();markStale();
    toast('Tornes a apunt 👍');
    return true;
  }
  S.absences=S.absences||[];
  S.absences.push({id:uid(),key:key,personId:me});
  save();renderMenu();markStale();
  toast('Anotat: no assistiràs a aquest àpat');
  return true;
}
/* fila comuna dels modals d'àpat: botó d'assistència + resum real */
function attendanceRow(key,m,btnId){
  const amAbsent=isAbsent(key,S.currentUser);
  const absNames=absencesFor(key).map(a=>{const p=personById(a.personId);return p?p.name:'Algú';});
  return '<div class="row" style="margin-top:10px;align-items:center;gap:10px">'
    +'<button type="button" class="btn btn-sm'+(amAbsent?' btn-primary':'')+'" id="'+btnId+'">'
    +(amAbsent?'✅ Hi assistiré':'🚫 No assistiré')+'</button>'
    +'<span class="muted tiny">Menjaran <b>'+mealRealDiners(key,m)+'</b> persones'
    +(absNames.length?' · no assisteixen: '+esc(absNames.join(', ')):'')+'</span></div>';
}
function updateShopStatus(){
  const el=$('#shopStatus');if(!el)return;
  const staleLists=(S.shoppingLists||[]).filter(l=>l._fromMenu&&l._stale&&(l.items||[]).some(i=>!i.done));
  if(staleLists.length){
    el.textContent='⚠ '+staleLists.length+' llista'+(staleLists.length>1?'s':'')+' desfasada'+(staleLists.length>1?'s':'')+' (el menú ha canviat)';
    el.style.color='var(--danger)';
  }else{el.textContent='';el.style.color='';}
}

/* etiqueta ràpida d'una recepta per als filtres del picker */
function quickTag(r){
  const t=recipeTraits(r);
  if(r.time&&r.time<=20)return '⚡ ràpid';
  if(t.legume)return '🫘 llegums';
  if(t.fish)return '🐟 peix';
  if(/pollastre|conill|ànec|gallina|gall |capó|perdiu/.test((r.name+' '+r.ingredients.map(i=>i.name).join(' ')).toLowerCase()))return '🍗 pollastre/conill';
  if(t.veggie&&!t.fish&&!t.redMeat&&r.ingredients.every(i=>!/carn|pollastre|peix|tonyina|llom|pernil|bacallà/i.test(i.name)))return '🥬 verdures';
  return null;
}

/* picker d'àpat */
function addMealFlow(key){
  openModal('<h2>Afegeix àpat</h2>'
    +'<div class="row" style="margin-bottom:10px">'
    +'<button class="btn btn-sm" id="pickerFree" style="border-style:dashed">📝 Àpat lliure</button>'
    +'<button class="btn btn-sm btn-primary" id="pickerRandom">🎲 Afegeix un àpat aleatori</button>'
    +'<div class="grow" style="min-width:210px"><label>Repeteix</label>'
    +'<select id="recurSel"><option value="">Només aquest dia</option>'
    +'<option value="week">🔁 Cada setmana (mateix dia)</option>'
    +'<option value="month">📅 El mateix dia de cada mes</option></select></div>'
    +'</div>'
    +'<div class="row" style="margin-bottom:8px"><div style="min-width:230px"><label>Filtra per tipus</label>'
    +'<select id="tagSelect"><option value="__all">Totes</option>'
    +'<option value="__healthy">🥗 saludable</option>'
    +'<option value="__fish">🐟 peix i marisc</option>'
    +'<option value="__meat">🍖 carn</option>'
    +'<option value="__poultry">🍗 aus i conill</option>'
    +'<option value="__legume">🫘 llegums</option>'
    +'<option value="__veg">🥬 verdures</option>'
    +'<option value="__rice">🍝 arròs i pasta</option>'
    +'<option value="__vegatarian">🌱 vegetarià</option>'
    +'<option value="__quick">⚡ ràpid</option>'
    +'<option value="__sweet">🍰 dolç</option>'
    +'</select></div></div>'
    +(S.recipes.length?'<input id="pickerSearch" placeholder="Cerca recepta…"><div id="pickerList" style="max-height:44vh;overflow-y:auto;margin-top:10px"></div>'
              :'<p class="muted">Encara no hi ha receptes. Pots afegir un àpat lliure o crear-ne una a la pestanya Receptes.</p>'));
  $('#pickerFree').onclick=()=>openFreeMeal(key,null,recurOf());
  $('#pickerRandom').onclick=()=>{
    if(!S.recipes.length){toast('Encara no hi ha receptes.');return;}
    /* aleatori amb sentit: evita repetir la recepta ja posada al mateix dia (altre àpat) */
    const day=key.split('|')[0], slot=key.split('|')[1];
    const other=(S.menu[day+'|'+(slot==='dinars'?'sopars':'dinars')]||[])[0];
    let pool=S.recipes.filter(r=>!other||r.id!==other.recipeId);
    if(!pool.length)pool=S.recipes;
    const r=pool[Math.floor(Math.random()*pool.length)];
    pushMeal(key,{recipeId:r.id,diners:defaultDiners()},recurOf());
    closeModal();
    toast('🎲 '+r.name);
  };
  let activeTag='__all';
  const tagSel=$('#tagSelect');
  if(tagSel)tagSel.onchange=()=>{
    activeTag=tagSel.value;
    draw($('#pickerSearch')?$('#pickerSearch').value:'');
  };
  if(!S.recipes.length)return;
  const list=$('#pickerList');
  
/* ============ ETIQUETES MÚLTIPLES DERIVADES DELS INGREDIENTS ============ */
const TAG_RULES=[
  {id:'🐟 Peix i marisc', re:/bacall[aà]|salm[oó]|tonyina|bon[ií]tol|llu[cç]|merlu[çz]|pescadill|rape|llenguado|llobarro|dorada|verat|jurel|sardin|seit[oó]|anxov|truita|gall de mar|galera|llam[aà]ntol|escamarlan|gamb|llagost[ií]n|muscle|clo[iï]ss|calamar|s[ií]pia|pop\b|popet|cigala|navall|berberec|mariisc|peix|marisc|arengada|sardina/i},
  {id:'🍗 Aus i conill', re:/pollastre|conill|\baus\b|[àa]nec|guatlla|gall dindi|perdiu|gallina|pavo|pit de pollastre|muslos de pollastre/i},
  {id:'🍖 Carn', re:/vedella|ternera|porc\b|llom\b|xai|corder|cordero|botifarr|pernil|fuet|salchich|salsitx|chorizo|xori[cç]|morcilla|panceta|cansalada|bac[oó]|costell|costill|xulleta|chulet|hamburgues|carn\b|carn picada|cap i pota|capipota|rabo|cua de bou|cervell|fetge|ronyon|callos|llardons|sobrassada/i},
  {id:'🫘 Llegums', re:/cigron|llenti|fesol\b|fesols|monget(es|a) (blanqu|negre|roge|sequ)|jud[ií]a blanca|fava\b|faves\b|p[eè]sol(s)?\b/i},
  {id:'🥬 Verdures', re:/tom[aà]quet|ceb(a|es|olla)|all(s|\b)|pastanag|patat|pebrot|carbass[oó]|carbass|alberg[ií]ni|espinac|bleda|enciam|escarol|end[ií]via|carxof|esp[aà]rrec|br[oò]quil|col\b|coliflor|col llombard|porro|p[eè]sol|mongeta verda|jud[ií]a verde|champiny[oó]|xampiny[oó]|bolet|moixernon|cogombr|remolatx|rave\b|api\b|cal[cç]ot|sugar|carbass|ciurb|ble\b|ortig|samfaina|escalivad|pisto|trinxat/i},
  {id:'🍝 Arròs i pasta', re:/arr[oò]z?|arr[oò]s|espaguet|macarr[oó]|fideu|tallar[ií]n|canelon|lasany|lasa[nñ]|cusc[uú]s|quinoa|noodles|penne|pasta\b/i},
  {id:'🥔 Tubercles i cereals', re:/patat|moniato|boniato|trumfa|polenta|mill\b/i},
  {id:'🥚 Ous', re:/\bou(s)?\b|huevo|yema|clara de/i},
  {id:'🍰 Dolç', re:/sucre|xocolat|cacau|mel\b|canela|gelat[ií]|nata muntada|mascarpone|galeta|melmelada|melmelad|confitura|alm[ií]bar|van[ií]l·l|vanill|llimonada|crema catalana|mat[oó] de monja/i},
  {id:'🌶️ Picant', re:/cayena|xili|chili|pebrot picant|pebre de cayena|harissa|tabasc|\bpicant/i},
];
const HEALTHY_FISH=/bacall[aà]|salm[oó]|tonyina|llu[cç]|merlu[çz]|rape|sardin|gamb|muscle|clo[iï]ss|peix|marisc/i;
const HEALTHY_FAT=/frit|arrebossat|panxeta|bacon|cansalada|foie|crema de llet|nata|xocolat|manteiga|mantega|brandy|licor|alcohol/i;
const FRIED=/bunyol|croquet|frit|arrebossat|pastís|ensalada russa|carbonara|brisé|fullada/i;

function computeTags(r){
  const ings=(r.ingredients||[]).map(i=>String(i.name||'').toLowerCase()).join(' · ');
  const hay=r.name+' '+ings;
  const tags=[];
  TAG_RULES.forEach(t=>{ if(t.re.test(hay)) tags.push(t.id); });
  /* Dolç: també si la categoria ho diu */
  if(!tags.includes('🍰 Dolç')&&/postres|dol[cç]|postre/i.test(r.category||'')) tags.push('🍰 Dolç');
  /* Saludable: proteïna magra o verdura dominant + sense fregits/greixos/postres */
  const isDessert=tags.includes('🍰 Dolç')||/postres|dol[cç]/i.test(r.category||'');
  const isFried=FRIED.test(r.name);
  const lean=HEALTHY_FISH.test(ings)||tags.includes('🫘 Llegums')||tags.includes('🥬 Verdures');
  const heavyFat=HEALTHY_FAT.test(ings)
    ||(r.ingredients||[]).some(i=>/oli|mantega|maionesa/i.test(i.name||'')&&typeof i.qty==='number'&&i.qty>=100);
  const isSauce=/salsa|alioli|alliol|beixamel|bechamel|maionesa|romesco/i.test(r.name);
  if(!isDessert&&!isFried&&!isSauce&&lean&&!heavyFat) tags.push('🥗 Saludable');
  /* Vegetarià: cap carn, cap peix, cap aus */
  const meaty=tags.some(t=>['🍖 Carn','🍗 Aus i conill','🐟 Peix i marisc'].includes(t));
  if(!meaty&&!isDessert&&!isSauce) tags.push('🌱 Vegetarià');
  /* Ràpid: temps <=25 min */
  if(r.time&&parseFloat(r.time)<=25) tags.push('⚡ Ràpid');
  return tags;
}
function ensureTags(r){
  if(!Array.isArray(r.tags)||!r.tags.length) r.tags=computeTags(r);
  return r.tags;
}

const TAGS={__fish:'🐟 Peix i marisc',__meat:'🍖 Carn',__poultry:'🍗 Aus i conill',__legume:'🫘 Llegums',__veg:'🥬 Verdures',__rice:'🍝 Arròs i pasta',__healthy:'🥗 Saludable',__vegatarian:'🌱 Vegetarià',__quick:'⚡ Ràpid',__sweet:'🍰 Dolç',__spicy:'🌶️ Picant'};
  function matchTag(r){
    if(activeTag==='__all')return true;
    const tags=ensureTags(r);
    if(activeTag==='__corpus')return r.book==='CORPUS';
    const map={__fish:'🐟 Peix i marisc',__meat:'🍖 Carn',__poultry:'🍗 Aus i conill',__legume:'🫘 Llegums',
      __veg:'🥬 Verdures',__rice:'🍝 Arròs i pasta',__healthy:'🥗 Saludable',__vegatarian:'🌱 Vegetarià',
      __quick:'⚡ Ràpid',__sweet:'🍰 Dolç',__spicy:'🌶️ Picant'};
    const want=map[activeTag];
    return want?tags.includes(want):true;
  }
  function draw(f){
    f=(f||'').toLowerCase();
    const rs=S.recipes.filter(r=>{
      const okText=!f||r.name.toLowerCase().indexOf(f)>=0
        ||r.ingredients.some(i=>i.name.toLowerCase().indexOf(f)>=0);
      return okText&&matchTag(r);
    });
    list.innerHTML=rs.slice(0,60).map(r=>{
      const tag=quickTag(r);
      return '<div class="shop-item"><div style="flex:1"><b>'+esc(r.name)+'</b>'
      +'<div class="muted tiny">'+(tag?tag+' · ':'')+r.servings+' racions'+(r.time?' · '+r.time+' min':'')
      +(r.category?' · '+esc(r.category):'')+'</div></div>'
      +'<div style="display:flex;gap:6px;align-items:center"><span class="muted tiny">👥</span>'
      +'<input type="number" min="1" max="12" value="'+defaultDiners()+'" style="width:58px;padding:4px" data-diners-input>'
      +'<button class="btn btn-primary btn-sm" data-pick="'+r.id+'">Afegeix</button></div></div>';
    }).join('')+(rs.length>60?'<p class="empty-hint">…i '+(rs.length-60)+' més. Afiltra o cerca.</p>':null)||'<p class="empty-hint">Cap resultat.</p>';
  }
  draw();
  $('#pickerSearch').oninput=debounce(e=>draw(e.target.value),120);
  list.addEventListener('click',e=>{
    const b=e.target.closest('[data-pick]');if(!b)return;
    const diners=Math.max(1,parseInt(b.closest('.shop-item').querySelector('[data-diners-input]').value,10)||defaultDiners());
    pushMeal(key,{recipeId:b.dataset.pick,diners:diners},recurOf());
    closeModal();
  });
}
/* selecció de recurrència del modal d'afegir àpat ('' = només aquest dia) */
function recurOf(){
  const s=document.getElementById('recurSel');
  return s?s.value:'';
}

/* àpat lliure (sense recepta): crear o editar.
   VARIANTS: diversos camps d'un cop (primer plat, segon plat, postres…) i
   color de pastilla per diferenciar-los visualment al menú. */
function freeFieldRow(i,note,color){
  const cur=color||'';
  return '<div class="free-field" data-fi="'+i+'">'
    +(i>0?'<button type="button" class="rm" title="Treu aquest camp">✕</button>':'')
    +'<label>'+(i===0?'Què es menjarà? (ex. Sopar fora, Amanida gran…)':'Camp '+(i+1)+' (ex. postres…)')+'</label>'
    +'<input class="fnote" maxlength="60" value="'+esc(note||'')+'" placeholder="'+(i===0?'Primer plat…':'Segon plat…')+'">'
    +'<div class="sw-row"><span class="muted tiny">Color de la pastilla:</span>'
    +MEAL_COLORS.map(c=>'<button type="button" class="sw'+(c[0]===''?' none':'')+(cur===c[0]?' on':'')
        +'" data-color="'+c[0]+'" title="'+c[1]+'"'+(c[0]?' style="background:'+c[0]+'"':'')+'></button>').join('')
    +'</div></div>';
}
function openFreeMeal(key,idx,recurDefault){
  const editing=idx!=null?(S.menu[key]||[])[idx]:null;
  const first=editing?editing.note||'':'';
  const firstColor=editing?(editing.color||''):'';
  const recurRow=editing?'':
    '<div class="row" style="margin-top:8px"><div class="grow"><label>Repeteix</label>'
    +'<select id="freeRecur">'
    +'<option value="">Només aquest dia</option>'
    +'<option value="week"'+(recurDefault==='week'?' selected':'')+'>🔁 Cada setmana (mateix dia)</option>'
    +'<option value="month"'+(recurDefault==='month'?' selected':'')+'>📅 El mateix dia de cada mes</option>'
    +'</select></div></div>';
  openModal('<h2>'+(editing?'Edita àpat lliure':'Àpat lliure')+'</h2>'
    +'<div id="freeFields">'+freeFieldRow(0,first,firstColor)+'</div>'
    +'<button type="button" class="btn btn-sm" id="freeAdd">＋ Afegir camp</button>'
    +'<div class="row" style="margin-top:10px"><div style="width:120px"><label>Comensals</label>'
    +'<input type="number" min="1" max="12" id="freeDiners" value="'+(editing?editing.diners:defaultDiners())+'"></div></div>'
    +(editing?attendanceRow(key,editing,'attBtn'):'')
    +recurRow
    +'<div class="modal-foot"><span class="muted tiny">No genera ingredients a la llista de compra</span>'
    +'<div style="display:flex;gap:8px">'
    +(editing?'<button class="btn btn-danger btn-sm" id="freeDel">Elimina</button>':'')
    +'<button class="btn btn-primary" id="freeOk">D\'acord</button></div></div>');
  const fields=$('#freeFields');
  const reindex=()=>{[...fields.querySelectorAll('.free-field')].forEach((f,i)=>f.dataset.fi=i);};
  /* seleccionar color (només dins el seu propi camp: sinó, triar color al
     camp 2 li treu el color al camp 1) */
  fields.addEventListener('click',e=>{
    const sw=e.target.closest('.sw');if(!sw)return;
    const field=sw.closest('.free-field');
    if(!field)return;
    field.querySelectorAll('.sw.on').forEach(x=>x.classList.remove('on'));
    sw.classList.add('on');
  });
  /* treure un camp (no el primer) */
  fields.addEventListener('click',e=>{
    const rm=e.target.closest('.rm');if(!rm)return;
    rm.closest('.free-field').remove();reindex();
  });
  $('#freeAdd').onclick=()=>{
    const i=fields.querySelectorAll('.free-field').length;
    fields.insertAdjacentHTML('beforeend',freeFieldRow(i,'',''));
    const inputs=fields.querySelectorAll('.fnote');
    inputs[inputs.length-1].focus();
  };
  $('#freeOk').onclick=()=>{
    const vals=[];
    [...fields.querySelectorAll('.free-field')].forEach(f=>{
      const note=f.querySelector('.fnote').value.trim();
      if(!note)return;
      const on=f.querySelector('.sw.on');
      vals.push({note:note,color:on?(on.dataset.color||''):''});
    });
    if(!vals.length){alert('Escriu què es menjarà (ex. «Sopar fora»).');return;}
    const diners=Math.max(1,parseInt($('#freeDiners').value,10)||defaultDiners());
    if(editing){
      editing.note=vals[0].note;editing.color=vals[0].color;editing.diners=diners;
      vals.slice(1).forEach(v=>{(S.menu[key]=S.menu[key]||[]).push(makeFreeMeal(v.note,v.color,diners));});
      save();renderMenu();markStale();
    }else{
      const recur=$('#freeRecur')?$('#freeRecur').value:'';
      vals.forEach(v=>{addMealRaw(key,makeFreeMeal(v.note,v.color,diners),recur);});
      save();renderMenu();markStale();
    }
    closeModal();
  };
  fields.querySelector('.fnote').addEventListener('keydown',e=>{if(e.key==='Enter')$('#freeOk').click();});
  const att=$('#attBtn');
  if(att)att.onclick=()=>{if(toggleAbsent(key))openFreeMeal(key,idx);};
  const del=$('#freeDel');
  if(del)del.onclick=()=>{closeModal();confirmRemoveMeal(key,idx);};
}

/* editar àpat existent (recepta o lliure) */
function openMealEditor(key,idx){
  const m=(S.menu[key]||[])[idx];if(!m)return;
  if(!m.recipeId){openFreeMeal(key,idx);return;}
  const r=mealRecipe(m);
  openModal('<h2>'+(r?esc(r.name):'Àpat')+'</h2>'
    +'<label>Comensals d\'aquest àpat</label>'
    +'<input type="number" min="1" max="12" id="mealDiners" value="'+m.diners+'" style="max-width:110px">'
    +attendanceRow(key,m,'attBtn')
    +'<details class="steps"><summary>Ingredients ('+(r?r.ingredients.length:0)+')</summary>'
    +(r?'<ul>'+r.ingredients.map(i=>'<li>'+esc(i.qty||'')+' '+esc(i.unit||'')+' '+esc(i.name)+'</li>').join('')+'</ul>':'')
    +(r&&r.steps?'<ol>'+r.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>':'')
    +'</details>'
    +'<div class="modal-foot"><button class="btn btn-danger btn-sm" id="mealDel">Elimina àpat</button>'
    +'<div style="display:flex;gap:8px;flex-wrap:wrap">'
    +(r&&!r._ghost?'<button class="btn" id="mealView">📖 Veure recepta</button>':'')
    +'<button class="btn btn-primary" id="mealOk">D\'acord</button></div></div>');
  $('#mealOk').onclick=()=>{m.diners=Math.max(1,parseInt($('#mealDiners').value,10)||2);save();renderMenu();markStale();closeModal();};
  $('#mealDel').onclick=()=>{closeModal();confirmRemoveMeal(key,idx);};
  $('#attBtn').onclick=()=>{if(toggleAbsent(key))openMealEditor(key,idx);};
  const mv=$('#mealView');
  if(mv)mv.onclick=()=>{closeModal();viewRecipe(r.id);};
}

/* events taula menú (delegació) */
$('#menuTable').addEventListener('click',e=>{
  const del=e.target.closest('[data-del-key]');
  if(del){confirmRemoveMeal(del.dataset.delKey,+del.dataset.delIdx);return;}
  const add=e.target.closest('[data-add-key]');
  if(add){addMealFlow(add.dataset.addKey);return;}
  const mealLink=e.target.closest('.meal-link');
  if(mealLink){viewRecipe(mealLink.dataset.recipe);return;}
  const chip=e.target.closest('.meal-chip');
  if(chip&&!e.target.closest('.x'))openMealEditor(chip.dataset.key,+chip.dataset.idx);
});

/* drag & drop global */
let dragData=null;
document.addEventListener('dragstart',e=>{
  const chip=e.target.closest?e.target.closest('.meal-chip'):null;
  const rc=e.target.closest?e.target.closest('.recipe-card'):null;
  if(chip)dragData={type:'move',key:chip.dataset.key,idx:+chip.dataset.idx};
  else if(rc){dragData={type:'new',recipeId:rc.dataset.id};rc.classList.add('dragging');}
});
document.addEventListener('dragend',()=>{$$('.recipe-card.dragging').forEach(x=>x.classList.remove('dragging'));});
document.addEventListener('dragover',e=>{
  const slot=e.target.closest?e.target.closest('.slot'):null;
  if(slot&&dragData){e.preventDefault();slot.classList.add('dragover');}
});
document.addEventListener('dragleave',e=>{
  const s=e.target.closest?e.target.closest('.slot'):null;
  if(s)s.classList.remove('dragover');
});
document.addEventListener('drop',e=>{
  const slot=e.target.closest?e.target.closest('.slot'):null;
  if(!slot||!dragData)return;
  e.preventDefault();slot.classList.remove('dragover');
  const key=slot.dataset.dropKey;
  if(dragData.type==='new'){
    pushMeal(key,{recipeId:dragData.recipeId,diners:defaultDiners()});
  }else if(dragData.type==='move'&&dragData.key!==key){
    const arr=S.menu[dragData.key]||[];
    const m=arr.splice(dragData.idx,1)[0];
    if(arr&&!arr.length)delete S.menu[dragData.key];
    /* moure una ocurrència recurrent la DESLLIGA de la sèrie (i la seva data
       original queda com a excepció: no s'hi ha de regenerar) */
    if(m&&m.seriesId){exceptSeries(m.seriesId,dragData.key.split('|')[0]);delete m.seriesId;}
    (S.menu[key]=S.menu[key]||[]).push(m);
    save();renderMenu();markStale();
  }
  dragData=null;
});

/* navegació setmanal */
$('#prevWeek').onclick=()=>{weekStart=new Date(weekStart.getTime()-7*86400000);S.ui.weekStart=iso(weekStart);ensureSeries();save();renderWeekBar();renderMenu();};
$('#nextWeek').onclick=()=>{weekStart=new Date(weekStart.getTime()+7*86400000);S.ui.weekStart=iso(weekStart);ensureSeries();save();renderWeekBar();renderMenu();};
$('#todayWeek').onclick=()=>{weekStart=mondayOf(new Date());S.ui.weekStart=iso(weekStart);ensureSeries();save();renderWeekBar();renderMenu();};
$('#dinersBtn').onclick=()=>{
  openModal('<h2>Comensals per defecte</h2><p class="muted">S\'aplica quan afegeixes receptes al menú.</p>'
    +'<input type="number" min="1" max="12" id="dinersInput" value="'+S.diners+'" style="max-width:120px">'
    +'<div class="modal-foot"><span></span><button class="btn btn-primary" id="dinersOk">D\'acord</button></div>');
  $('#dinersOk').onclick=()=>{S.diners=Math.max(1,parseInt($('#dinersInput').value,10)||2);save();renderWeekBar();closeModal();};
};

/* buidar el menu de la setmana visible */
$('#clearMenuBtn').onclick=()=>{
  const mon=mondayOf(weekStart);
  const days=[...Array(7)].map((_,i)=>iso(new Date(mon.getTime()+i*86400000)));
  const n=days.reduce((a,d)=>a+['dinars','sopars'].reduce((b,sl)=>b+((S.menu[d+'|'+sl]||[]).length),0),0);
  if(!n){toast('Aquesta setmana ja està buida.');return;}
  if(!confirm('Esborrar els '+n+' àpats de la setmana del '+fmtDate(mon)+'?'))return;
  pushBackup('Buidar la setmana del '+fmtDate(mon));
  days.forEach(d=>{
    /* les ocurrències recurrents esborrades queden com a excepcions (no es
       regeneren); la sèrie en si continua viva a les altres setmanes */
    (S.menu[d+'|dinars']||[]).concat(S.menu[d+'|sopars']||[]).forEach(m=>{
      if(m&&m.seriesId)exceptSeries(m.seriesId,d);
    });
    delete S.menu[d+'|dinars'];delete S.menu[d+'|sopars'];
  });
  save();renderMenu();markStale();
  toast('Setmana esborrada ('+n+' àpats)');
};

/* imprimir menú */
$('#printMenuBtn').onclick=()=>{
  let rows='';
  for(const sl of SLOTS){
    let cells='';
    for(let i=0;i<7;i++){
      const key=iso(new Date(weekStart.getTime()+i*86400000))+'|'+sl.id;
      const txt=(S.menu[key]||[]).map(m=>{const r=mealRecipe(m);return r?(r.name+' (×'+m.diners+')'):('📝 '+esc(m.note||'Àpat')+' (×'+m.diners+')');}).join('<br>')||'—';
      cells+='<td style="border:1px solid #999;padding:4px 6px;font-size:12px">'+txt+'</td>';
    }
    rows+='<tr><td style="border:1px solid #999;padding:4px 6px;font-weight:bold">'+sl.l+'</td>'+cells+'</tr>';
  }
  $('#printArea').innerHTML='<h2>Àppats — Menú '+fmtDate(weekStart)+' – '+fmtDate(new Date(weekStart.getTime()+6*86400000))+'</h2>'
    +'<table style="border-collapse:collapse;min-width:90%"><tr><th></th>'+DAYS.map(d=>'<th style="padding:4px 6px">'+DAY_LONG[d]+'</th>').join('')+'</tr>'+rows+'</table>';
  window.print();
};

/* ============================================================
   RECEPTES
   ============================================================ */
function renderRecipeFilters(){
  const sel=$('#recipeCatFilter');
  const cur=sel.value;
  sel.innerHTML='<option value="">Totes les categories</option>'
    +S.categories.map(c=>'<option'+(c===cur?' selected':'')+' value="'+esc(c)+'">'+esc(c)+'</option>').join('');

  /* chips de filtre per llibre/col·lecció */
  const wrap=$('#bookFilters');
  if(!wrap)return;
  const books=Object.keys(BOOK_LABEL).filter(b=>S.recipes.some(r=>r.book===b));
  const curB=window.__bookFilter||'';
  wrap.innerHTML=books.map(b=>'<button class="pill book-filter'+(curB===b?' active':'')+'" data-book="'+esc(b)+'">'+BOOK_LABEL[b]+'</button>').join('')
    +(curB?'<button class="pill book-filter" data-book="">✕ Treu el filtre</button>':'');
}
document.addEventListener('click',e=>{
  const bf=e.target.closest('.book-filter');
  if(bf){window.__bookFilter=bf.dataset.book||'';renderRecipes();}
});
function renderRecipes(){
  renderRecipeFilters();
  const q=($('#recipeSearch').value||'').toLowerCase();
  const catF=$('#recipeCatFilter').value;
  const bookF=window.__bookFilter||'';
  const list=S.recipes.filter(r=>{
    if(catF&&r.category!==catF)return false;
    if(bookF&&r.book!==bookF)return false;
    if(!q)return true;
    return r.name.toLowerCase().indexOf(q)>=0||r.ingredients.some(i=>i.name.toLowerCase().indexOf(q)>=0);
  });
  $('#recipesEmpty').classList.toggle('hidden',S.recipes.length>0);
  $('#recipesGrid').innerHTML=list.map(r=>
      '<div class="recipe-card" draggable="true" data-id="'+r.id+'">'
      +(r.image?'<img class="card-thumb" src="'+esc(r.image)+'" alt="" loading="lazy">':'')
      +'<h3>'+esc(r.name)+'</h3>'
      +'<div class="meta"><span class="tag cat">'+esc(r.category||'Altres')+'</span><span class="tag">👥 '+r.servings+'</span>'
          +(r.time?'<span class="tag">⏱ '+esc(r.time)+' min</span>':'')

          +(r.book&&BOOK_LABEL[r.book]?'<span class="tag book-chip">'+BOOK_LABEL[r.book]+'</span>':'')
          +'</div>'
      +'<div class="card-tags">'+(ensureTags(r)||[]).slice(0,3).map(t=>'<span class="tag tag-auto">'+esc(t)+'</span>').join('')+'</div>'
      +'<div class="ings">'+r.ingredients.slice(0,4).map(i=>esc([i.qty,i.unit,i.name].filter(Boolean).join(' '))).join(' · ')
      +(r.ingredients.length>4?' …':'')+'</div>'
      +'<div class="recipe-actions">'
      +'<button class="btn btn-sm" data-view="'+r.id+'">Veure</button>'
      +'<button class="btn btn-sm" data-edit="'+r.id+'">Edita</button>'
      +'</div></div>'
    ).join('');
}

$('#recipesGrid').addEventListener('click',e=>{
  const v=e.target.closest('[data-view]');
  if(v){viewRecipe(v.dataset.view);return;}
  const ed=e.target.closest('[data-edit]');
  if(ed){openRecipeModal(ed.dataset.edit);return;}
});
$('#recipeSearch').oninput=debounce(renderRecipes,150);
$('#recipeCatFilter').onchange=renderRecipes;

const BOOK_LABEL={CORPUS:'🏛️ CORPUS',ARGUIÑANO:'📖 ARGUIÑANO',GASTROTECA:'🌿 GASTROTECA','MASIA LA MORERA':'🏡 MASIA LA MORERA'};
function viewRecipe(id){
  const r=recipeById(id);if(!r)return;
  const bookChip=r.book&&BOOK_LABEL[r.book]?'<span class="tag book-chip">'+BOOK_LABEL[r.book]+'</span>':(r.source?'<span class="tag">'+esc(String(r.source).split('·')[0].trim())+'</span>':'');
  openModal('<h2>'+esc(r.name)+'</h2>'
    +(r.image?'<img class="recipe-photo" src="'+esc(r.image)+'" alt="'+esc(r.name)+'" loading="lazy">':'')
    +'<div class="meta" style="margin:10px 0;flex-wrap:wrap">'
    +(ensureTags(r)||[]).map(t=>'<span class="tag tag-auto">'+esc(t)+'</span>').join('')
    +'<span class="tag">👥 '+r.servings+' racions</span>'+(r.time?'<span class="tag">⏱ '+esc(r.time)+' min</span>':'')+bookChip+'</div>'
    +'<h3>Ingredients</h3><ul>'+r.ingredients.map(i=>'<li>'+esc([i.qty,i.unit,i.name].filter(Boolean).join(' '))+'</li>').join('')+'</ul>'
    +(r.steps&&r.steps.length?'<h3>Preparació</h3><ol>'+r.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>':'')
    +(r.advice?'<div class="ai-banner"><span>💡</span><div>'+esc(r.advice)+'</div></div>':'')
    +(r.youtube?'<a class="btn btn-youtube" href="'+esc(r.youtube)+'" target="_blank" rel="noopener">▶ Veure el vídeo a YouTube</a>':'')
    +(r.url?'<a class="muted tiny" style="display:block;margin-top:6px" href="'+esc(r.url)+'" target="_blank" rel="noopener">Font original ↗</a>':'')
    +'<div class="modal-foot"><button class="btn btn-sm" id="dupR">Duplica</button><button class="btn btn-primary" id="okR">Tanca</button></div>');
  $('#okR').onclick=closeModal;
  $('#dupR').onclick=()=>{
    const c=JSON.parse(JSON.stringify(r));c.id=uid();c.name=r.name+' (còpia)';
    S.recipes.push(c);save();renderRecipes();closeModal();toast('Recepta duplicada');
  };
}

function openRecipeModal(id,onSaved){
  const r=id?recipeById(id):null;
  const cats=S.categories;

  openModal('<h2>'+(r?'Edita recepta':'Recepta nova')+'</h2>'
    +'<div class="row"><div class="grow"><label>Nom</label><input id="rName" value="'+esc(r?r.name:'')+'"></div>'
    +'<div style="width:110px"><label>Racions</label><input type="number" min="1" max="12" id="rServ" value="'+(r?r.servings:S.diners)+'"></div>'
    +'<div style="width:100px"><label>Minuts</label><input type="number" min="0" id="rTime" value="'+(r&&r.time?r.time:'')+'"></div></div>'
    +'<div class="row" style="margin-top:8px"><div style="min-width:180px"><label>Categoria</label>'
    +'<select id="rCat">'+cats.map(c=>'<option'+(r&&r.category===c?' selected':'')+'>'+esc(c)+'</option>').join('')+'</select></div>'
    +'<div style="min-width:190px"><label>Llibre / col·lecció</label>'
    +'<select id="rBook"><option value="">— Cap —</option>'
    +Object.keys(BOOK_LABEL).map(b=>'<option value="'+b+'"'+(r&&r.book===b?' selected':'')+'>'+BOOK_LABEL[b]+'</option>').join('')
    +'</select></div></div>'
    +'<h3 style="margin-top:14px">Ingredients</h3>'
    +'<div id="ingRows"></div>'
    +'<button class="btn btn-sm" id="addIng">+ ingredient</button>'
    +'<details class="steps"><summary>Passos de preparació (opcional)</summary>'
    +'<textarea id="rSteps" rows="5" style="width:100%;margin-top:8px" placeholder="Un pas per línia…">'+esc(r?(r.steps||[]).join('\n'):'')+'</textarea></details>'
    +'<div class="modal-foot"><span class="muted tiny">Arrossegable al menú un cop desada</span>'
    +'<div style="display:flex;gap:8px;flex-wrap:wrap">'
    +(r?'<button class="btn btn-danger btn-sm" id="rDel">🗑 Elimina</button>':'')
    +'<button class="btn" id="rCancel">Cancel·la</button>'
    +'<button class="btn btn-primary" id="rSave">Desa</button></div></div>');

  const rows=$('#ingRows');
  function addIngRow(ing){
    const div=document.createElement('div');
    div.className='frow ing-row';
    div.innerHTML='<input placeholder="Ingredient" value="'+esc(ing?ing.name:'')+'" data-f="name">'
      +'<input placeholder="Qty" value="'+esc(ing&&ing.qty!=null?ing.qty:'')+'" data-f="qty" inputmode="decimal">'
      +'<select data-f="unit">'+['','g','kg','ml','l','unitats','cdsp','cspt','llauna','paquet'].map(u=>'<option'+(ing&&ing.unit===u?' selected':'')+'>'+u+'</option>').join('')+'</select>'
      +'<button class="del-ing" title="Elimina" style="color:var(--danger);background:none;border:none;font-size:15px">✕</button>';
    div.querySelector('.del-ing').onclick=()=>div.remove();
    rows.appendChild(div);
  }
  if(!r||!r.ingredients.length)addIngRow(null);else r.ingredients.forEach(addIngRow);
  $('#addIng').onclick=()=>addIngRow(null);

  $('#rCancel').onclick=closeModal;
  const rDel=$('#rDel');
  if(rDel)rDel.onclick=()=>{
    if(!confirm('Eliminar la recepta «'+r.name+'»? També desapareixerà del menú.'))return;
    pushBackup('Eliminar la recepta «'+r.name+'»');
    S.recipes=S.recipes.filter(x=>x.id!==r.id);
    Object.keys(S.menu).forEach(k=>{S.menu[k]=(S.menu[k]||[]).filter(m=>m.recipeId!==r.id);if(!S.menu[k].length)delete S.menu[k];});
    /* les sèries recurrents d'aquesta recepta també s'han d'eliminar */
    (S.menuSeries||[]).filter(x=>x.recipeId===r.id).forEach(x=>removeSeries(x.id));
    save();renderRecipes();renderMenu();markStale();closeModal();
    toast('Recepta eliminada');
  };
  $('#rSave').onclick=()=>{
    const name=$('#rName').value.trim();
    if(!name){alert('Posa-li un nom a la recepta.');return;}
    const ingredients=$$('#ingRows .ing-row').map(row=>({
      name:row.querySelector('[data-f=name]').value.trim(),
      qty:parseNum(row.querySelector('[data-f=qty]').value),
      unit:row.querySelector('[data-f=unit]').value
    })).filter(i=>i.name);
    if(!ingredients.length){alert('Afegeix com a mínim un ingredient.');return;}
    const steps=$('#rSteps').value.split('\n').map(x=>x.trim()).filter(Boolean);
    const bookSel=$('#rBook');
    const data={
      name:name,
      servings:Math.max(1,parseInt($('#rServ').value,10)||2),
      time:parseInt($('#rTime').value,10)||null,
      category:$('#rCat').value,
      book:$('#rBook').value||null,
      ingredients:ingredients,
      steps:steps
    };
    if(r)Object.assign(r,data);
    else S.recipes.push(Object.assign({id:uid()},data));
    save();renderRecipes();closeModal();
    toast(r?'Recepta actualitzada ✓':'Recepta creada ✓');
    if(onSaved)onSaved();
  };
}
$('#newRecipeBtn').onclick=()=>openRecipeModal(null);

/* ============================================================
   LLISTA DE LA COMPRA
   ============================================================ */
/* acumula ingredients de totes les receptes del menú sencer */

/* ================= MOTOR DE LLISTA v2 =================
   1) Agrupació per ALIMENT BASE: "tomàquet triturat", "tomàquets cherry" i "2 tomàquets"
      es fusionen en una sola entrada "Tomàquets" amb les variants com a nota.
   2) Despensa (ingredients que sempre hi ha a casa): no generen ítem; surten
      en UNA sola línia al final de la llista. */

const PANTRY_DEFAULT=["sal","sucre","oli","pebre","orenga","alfàbrega","llorer","farina","pebre vermell","clau","vinagre"];
function pantryList(){
  if(!S.settings.pantry||!Array.isArray(S.settings.pantry)||!S.settings.pantry.length)
    S.settings.pantry=PANTRY_DEFAULT.slice();
  return S.settings.pantry;
}
/* arrel d'aliment: treu plurals, articles, qualifiers i mapatja sinònims a base canònica */
const FOOD_BASE=[
  /* [regex sobre el nom sencer en minúscula, nom base canònic] — ordre MATTER: primer els específics */
  [/tom[aà]quet[s]?\s+(triturat|frit|ratllat|concentrat|sec|cherry|pera|de penjar)/,'tomàquet'],
  [/tom[aà]quet|tomassada/,'tomàquet'],
  [/ceba\s*(de figuera|tendra|dolça|morada|roja)?/,'ceba'],
  [/all(s|i)?\s*(fresc|tendr|sec|en pols)?/,'all'],
  [/patat(a|es)|patata/,'patata'],
  [/pastanag(a|ues)/,'pastanaga'],
  [/pebrot(s)?\s*(vermell|verd|choricero|piquillo)?/,'pebrot'],
  [/carbass(o|ó|ons)/,'carbassó'],
  [/alberg[ií]ni(a|es)/,'albergínia'],
  [/espinac(s)?/,'espinacs'],
  [/bled(es|a)/,'bledes'],
  [/enciam(s)?/,'enciam'],
  [/ruca|rúcula/,'ruca'],
  [/porro(s)?/,'porro'],
  [/api/,'api'],
  [/carxof(a|es)/,'carxofa'],
  [/bolets|champiny[oó]ns|xampinyons|rossinyols|trompetes|camagrocs|cames de perdiu/,'bolets'],
  [/monget(es|a|es)\s*(verdes|tendres)?|jud[ií]es verdes/,'mongetes tendres'],
  [/monget(es|a|es)\s*(blanques|negres|roges|seques)?/,'mongetes seques'],
  [/p[èe]sol(s)?/,'pèsols'],
  [/llent(i|í)(es|a)s?/,'llenties'],
  [/cigron(s)?/,'cigrons'],
  [/fesol(s)?/,'fesols'],
  [/arr[oò]z?|arr[oò]s/,'arròs'],
  [/esparguetis|macarrons|fideus|tallarins|noodles|penne|pasta\b/,'pasta'],
  [/pa\b|pan\b|molla|brioix|baguet/,'pa'],
  [/llet\b(entera|semidesnatada|desnatada|de coco)?/,'llet'],
  [/mantega/,'mantega'],
  [/formatge\s*(fresc|de cabra|blau|crema|ratllat|manxego|parmesà|mozzarella|mató)?|parmesà|mozzarella|mascarpone/,'formatge'],
  [/iou?rt?|iogurt|yogur/,'iogurt'],
  [/ou(s)?\b|ous/,'ous'],
  [/nata/,'nata'],
  [/pollastre|pit de pollastre|muslos de pollastre|aletes de pollastre/,'pollastre'],
  [/conill/,'conill'],
  [/vedella|ternera|carn picada|hamburguesa/,'vedella'],
  [/porc|llom|xoriço|botifarra|pernil|bacó|panceta|costel·la|xulleta/,'carn de porc'],
  [/xai|corder/,'xai'],
  [/bacallà/,'bacallà'],
  [/salm[oó]/,'salmó'],
  [/tonyina|bon[ií]tol/,'tonyina'],
  [/lluç|merluça|pescadilla/,'lluç'],
  [/gamb(es|a)|llagostins|gambes/,'gambes i llagostins'],
  [/muscle(s)?|mejillones/,'muscles'],
  [/clo[iï]ss(es|a)/,'cloïsses'],
  [/calamar(s)?|s[ií]pia|pop\b/,'calamar i sípia'],
  [/sardin(es|a)|seitons|anxov(es|a)/,'sardines'],
  [/rape|llenguado|llobarro|dorada|verat|jurel|truita|galera|gamba blanca/,'peix blanc i blau'],
  [/ametl·la|ametlla|avellana|nou\b|nous|pinyons|pistatx|llavors/,'fruits secs'],
  [/panses|prunes seques|orejones|figues seques|d[aà]tils/,'fruita seca'],
  [/oli d'?oliva|oli de gira-sol|^oli$|oli vegetal/,'oli'],
  [/vinagre/,'vinagre'],
  [/sucre\s*(blanc|morè|glas)?|^sucre$/,'sucre'],
  [/farina\b/,'farina'],
  [/sal\b/,'sal'],
  [/pebre vermell|paprika/,'pebre vermell'],
  [/pebre\b( negre| blanc)?/,'pebre'],
  [/orenga|farigola|roman[ií]|julivert|alf[aà]brega|llorer|anet|com[ií]|safr[aà]|cura[cç]ao|herbes/,'herbes i espècies'],
  [/caldo|brou|fumet/,'brou'],
  [/vi blanc|vi negre|vi ranci|xerès|cava|cervesa/,'begudes alcohòliques'],
  [/aigua/,'aigua'],
];
function foodBase(rawName){
  const n=String(rawName||'').toLowerCase().trim();
  for(const [re,base] of FOOD_BASE){ if(re.test(n)) return base; }
  /* sense regla: retalla qualifiers freqüents i retorna el substantiu principal */
  const cleaned=n.replace(/\b(fresc|fresca|frescos|fresques|picat|picada|trossejat|ratllat|pelat|en\s+\w+|de\s+la\s+casa|extra)\b/g,'').trim();
  const first=cleaned.split(/[\s,]+/).slice(0,2).join(' ');
  return first||cleaned||n;
}
function isPantryItem(name){
  const base=foodBase(name);
  return pantryList().some(p=>{
    const pb=p.toLowerCase().trim();
    return base===pb||base.indexOf(pb)>=0||pb.indexOf(base)>=0&&base.length>3;
  });
}

function collectMenuIngredients(dayFilter){
  const map=new Map(); /* key base|unit -> {qty total, variants[], recipes[]} */
  Object.keys(S.menu).forEach(key=>{
    if(dayFilter&&dayFilter.length&&!dayFilter.includes(key.split('|')[0]))return;
    (S.menu[key]||[]).forEach(meal=>{
      const r=mealRecipe(meal);if(!r)return; /* àpats lliures: res a comprar */
      const md=mealRealDiners(key,meal);     /* té en compte els "No assistiré" */
      const factor=md/(r.servings||md||2);
      r.ingredients.forEach(ing=>{
        const rawName=ing.name.trim();
        if(isPantryItem(rawName))return; /* despesa: va a la línia final, no és ítem */
        const base=foodBase(rawName);
        const unit=(ing.unit||'').trim();
        const k=base+'|'+unit;
        const cur=map.get(k)||{name:capFirst(base),unit:unit,qty:0,variants:new Map(),from:new Set()};
        const q=(typeof ing.qty==='number'&&isFinite(ing.qty))?ing.qty*factor:0;
        cur.qty+=q;
        if(rawName.toLowerCase()!==base.toLowerCase())cur.variants.set(rawName.toLowerCase(),rawName);
        cur.from.add(r.name);
        map.set(k,cur);
      });
    });
  });
  /* nota de variants: fins a 3 noms originals diferents */
  return Array.from(map.values()).map(c=>({
    name:c.name,unit:c.unit,qty:c.qty,from:c.from,
    note:Array.from(c.variants.values()).slice(0,3)
  }));
}
function capFirst(x){return x?x.charAt(0).toUpperCase()+x.slice(1):x;}

function regenerateShoppingList(){
  /* regenera la llista ACTUAL des de tot el menú (botó legacy/selftest) */
  if(ensureSeries())save();
  let l=curList();
  if(!l)l=ensureList();
  const prev=new Map((l.items||[]).map(i=>[i.name.toLowerCase()+'|'+(i.unit||''),i]));
  const collected=collectMenuIngredients();
  const items=[];
  collected.forEach(c=>{
    const key=c.name.toLowerCase()+'|'+c.unit;
    const old=prev.get(key);
    const cat=guessCategory(c.name);
    items.push({
      id:old?old.id:uid(),
      name:c.name,unit:c.unit,
      qty:roundQty(c.qty),
      category:old?old.category:cat,
      done:old?old.done:false,
      from:Array.from(c.from),
      note:c.note||[]
    });
  });
  const pantryUsed=new Set();
  Object.keys(S.menu).forEach(key=>{
    (S.menu[key]||[]).forEach(meal=>{
      const r=mealRecipe(meal);if(!r)return;
      (r.ingredients||[]).forEach(ing=>{ if(isPantryItem(ing.name)) pantryUsed.add(foodBase(ing.name)); });
    });
  });
  l.pantry=[...pantryUsed];
  (l.items||[]).forEach(o=>{
    if(o.extra){
      const still=items.some(i=>i.id===o.id);
      if(!still)items.push(o);
    }
  });
  l.items=items;l._fromMenu=true;l._stale=false;
  S.shopping.stale=false;
  save();renderLists();updateShopBadge();updateShopStatus();
  toast('Llista «'+l.name+'» generada: '+items.length+' productes');
}
function roundQty(q){
  if(!q)return null;
  if(q>=100)return Math.round(q);
  if(q>=10)return Math.round(q*2)/2;
  return Math.round(q*4)/4;
}
function guessCategory(name){
  const n=name.toLowerCase();
  const rules=[
    [/tomàquet|enciam|ceb|pastanaga|patata|plàtan|poma|pera|tarong|llimona|albercoc|cirera|maduix|espina|bleda|carbass|pebrot|allo|ceba|fruit|verdur|mongeta verda|api|porr|all|iogurt grenc/i,'Fruita i verdura'],
    [/pollastre|vedella|porc|llom|bacallà|salmó|tonyina|lluç|gamb|musclo|carn|peix|truita fuma|hamburgues|botifar|pernil|fuet|xicra/i,'Carn i peix'],
    [/llet|mantega|formatge|iogurt|ou|kefir|nata|mozzarella|ratatouille|parmesà/i,'Làctics i ous'],
    [/pa|croissant|baguet|magdalena|brio|xocolata|galeta|farina|pasta espagueti|macarró|arròs|quinoa|cuscús|llegum|llentia|cigron|fesol sec|café|cafè|sucre|oli|vinagre|sal|espècia|llauna|tomàquet triturat|mel|crema de/i,'Despensa'],
    [/aigua|suc|refresc|vi |vi$|cervesa|cava|tònica|beguda/i,'Begudes'],
    [/congel|gelat|pèsol congel|verdura congel|pizza congel/i,'Congelats'],
    [/paper|detergent|netej|estropall|lavavajilles|rentadora|aixeta|esponja|llençol|gel hidro/i,'Neteja'],
  ];
  for(const [re,cat] of rules)if(re.test(n))return cat;
  return 'Altres';
}

/* ============ QUI LA VEU (multi, v85) — compartit amb receipts.js ============
   Array buit = tothom; 1 o més ids = només aquestes persones (+ qui crea). */
function defaultCreatorName(){try{const n=(typeof whoAmI==='function')?whoAmI():'';return (n&&n!=='Anònim')?n:'';}catch(e){return '';}}
function canSeeList(l,viewerId){
  if(!l||!Array.isArray(l.visibleTo)||!l.visibleTo.length)return true;
  if(!viewerId)return false;
  return l.visibleTo.indexOf(viewerId)>=0;
}
function visSummaryText(sel){
  if(!sel||!sel.length)return 'tothom';
  return sel.map(id=>{const p=personById(id);return p?p.name:'?';}).join(', ');
}
function renderVisOpts(box,sel){
  if(!box)return;
  sel=sel||[];
  box.innerHTML='<label class="vis-opt"><input type="checkbox" data-vis-all'+(sel.length?'':' checked')+'><span>Tothom</span></label>'
    +S.people.map(p=>'<label class="vis-opt"><input type="checkbox" data-vis="'+esc(p.id)+'"'+(sel.indexOf(p.id)>=0?' checked':'')+'><span>'+esc(p.name)+(p.id===(S.currentUser||'')?' (jo)':'')+'</span></label>').join('')
    +'<span class="vis-hint">Per defecte ho veu tothom. En marcar 1 o més persones, el veuran només elles (i qui ho crea).</span>';
}
function bindVisDD(boxId,lblId,getSel,setSel){
  const box=document.getElementById(boxId);if(!box)return null;
  const opts=box.querySelector('.vis-opts');
  const lbl=document.getElementById(lblId);
  const refresh=()=>{const s=(getSel()||[]);renderVisOpts(opts,s);if(lbl)lbl.textContent='Qui la veu: '+visSummaryText(s);};
  box.addEventListener('change',e=>{
    const t=e.target;
    if(t&&t.hasAttribute('data-vis-all')&&t.checked)opts.querySelectorAll('[data-vis]').forEach(c=>{c.checked=false;});
    else if(t&&t.hasAttribute('data-vis')&&t.checked){const a=opts.querySelector('[data-vis-all]');if(a)a.checked=false;}
    const picked=[].slice.call(opts.querySelectorAll('[data-vis]')).filter(c=>c.checked).map(c=>c.getAttribute('data-vis'));
    setSel(picked);
    if(lbl)lbl.textContent='Qui la veu: '+visSummaryText(picked);
  });
  refresh();
  box.__visRefresh=refresh;
  return refresh;
}
/* ============ LLISTES DE COMPRA INDEPENDENTS ============ */
let curListId=null;
function curList(){return byId(S.shoppingLists||[],curListId)||null;}
function ensureList(name,createdBy){
  /* v85: creador per defecte = l'usuari connectat d'aquest dispositiu */
  if(createdBy===undefined||createdBy==='')createdBy=defaultCreatorName();
  const l={id:uid(),name:name||('Llista '+(S.shoppingLists.length+1)),createdBy:createdBy||'',visibleTo:[],items:[],createdAt:Date.now()};
  S.shoppingLists.push(l);curListId=l.id;save();renderLists();return l;
}
function renderLists(){
  const wrap=$('#listsWrap');if(!wrap)return;
  const viewer=S.currentUser||'';
  const all=S.shoppingLists||[];
  const ls=all.filter(l=>canSeeList(l,viewer));   /* v85: només les visibles per a mi */
  if(!ls.length){
    wrap.innerHTML='<div class="card"><p class="empty-hint">'+(all.length?'Cap llista és visible per a tu.':'Encara no hi ha llistes. Crea «+ Llista nova» o «✨ Generar des del menú».')+'</p></div>';
    $('#listDetailCard').classList.add('hidden');
    return;
  }
  wrap.innerHTML=ls.map(l=>{
    const pend=(l.items||[]).filter(i=>!i.done).length;
    const by=l.createdBy?'<span class="src-note">· per '+esc(l.createdBy)+'</span>':'';
    const lock=(l.visibleTo||[]).length?' <span title="Visible només per a persones concretes">🔒</span>':'';
    return '<div class="card list-card'+(l.id===curListId?' sel':'')+'" data-list="'+l.id+'" style="cursor:pointer;display:flex;align-items:center;gap:10px;padding:12px 16px">'
      +'<span class="dotc" style="background:'+(l.id===curListId?'var(--accent)':'var(--line)')+'"></span>'
      +'<div style="flex:1;min-width:0"><b>'+esc(l.name)+'</b>'+lock+' '+by
      +'<div class="tiny muted">'+l.items.length+' productes · '+pend+' pendents</div></div>'
      +'<button class="btn btn-sm" data-openlist="'+l.id+'">'+(l.id===curListId?'✕ Tanca':'Obre')+'</button></div>';
  }).join('');
  const cur=curList();
  const curOk=cur&&canSeeList(cur,viewer);
  $('#listDetailCard').classList.toggle('hidden',!curOk);
  if(curOk){
    $('#listNameInput').value=cur.name;
    fillCreatedBy();
    $('#listCreatedBy').value=cur.createdBy||'';
    const dd=$('#listVisDD');if(dd&&dd.__visRefresh)dd.__visRefresh();
    renderShopping();
  }
}
function fillCreatedBy(){
  const sel=$('#listCreatedBy');
  const cur=curList();
  const meName=defaultCreatorName();
  const opts='<option value="">— creada per —</option>'+S.people.map(p=>'<option value="'+esc(p.name)+'"'+(cur&&cur.createdBy===p.name?' selected':'')+'>'+esc(p.name)+(p.name===meName?' (jo)':'')+'</option>').join('');
  sel.innerHTML=opts;
}
function renderShopping(){
  const cur=curList();
  if(!cur){$('#listDetailCard').classList.add('hidden');return;}
  const wrap=$('#shopList');
  const items=cur.items||[];
  $('#shopEmpty').classList.toggle('hidden',items.length>0);
  updateShopStatus();
  const cats=S.categories.filter(c=>items.some(i=>(i.category||'Altres')===c));
  const otherItems=items.filter(i=>!cats.includes(i.category||'Altres'));
  const groups=[...cats.map(c=>[c,items.filter(i=>(i.category||'Altres')===c)]),...(otherItems.length?[['Altres',otherItems]]:[])];
  wrap.innerHTML=groups.map(([cat,list])=>{
    list.sort((a,b)=>(a.done-b.done)||a.name.localeCompare(b.name));
    return '<div style="break-inside:avoid;margin-bottom:14px"><h3 style="margin:0 0 4px">'+esc(cat)+'</h3>'
      +list.map(i=>
        '<div class="shop-item'+(i.done?' done':'')+'" data-id="'+i.id+'">'
        +'<input type="checkbox"'+(i.done?' checked':'')+' data-check="'+i.id+'">'
        +'<label data-check="'+i.id+'">'+esc(i.name)
        +(i.note&&i.note.length?' <span class="src-note">('+esc(i.note.join(' · '))+')</span>':'')
        +(i.from&&i.from.length?' <span class="src-note">('+esc(i.from.join(', '))+')</span>':'')
        +(i.extra?' <span class="src-note">· extra</span>':'')+'</label>'
        +(i.qty?'<span class="qty-badge">'+fmtQty(i)+(i.unit?' '+esc(i.unit):'')+'</span>':'')
        +'<button class="del-shop" data-delshop="'+i.id+'" title="Elimina" style="color:var(--danger);background:none;border:none;font-size:13px;padding:2px 4px">✕</button>'
        +'</div>').join('')
      +'</div>';
  }).join('');
  const pan=(cur.pantry||[]).filter(Boolean);
  if(pan.length){
    wrap.innerHTML+='<div class="pantry-line"><b>No cal comprar (despensa):</b> '
      +esc(capFirst(pan.join(' · ')))+'</div>';
  }
}
function fmtQty(i){return String(i.qty).replace('.',',');}

$('#listsWrap').addEventListener('click',e=>{
  const open=e.target.closest('[data-openlist]');
  const card=e.target.closest('.list-card');
  const el=open||card;
  if(!el)return;
  const id=el.dataset.list||(card&&card.dataset.list);
  /* v87: prémer la llista OBERTA la tanca — el mateix gest obre i tanca */
  curListId=(id===curListId)?null:id;
  save();renderLists();
});
$('#newListBtn').onclick=()=>{ensureList();toast('Llista creada — posa-li nom');};
$('#listNameInput').oninput=e=>{
  const l=curList();if(!l)return;
  const v=e.target.value.trim();if(!v||v===l.name)return;
  clearTimeout(window.__listNameT);
  window.__listNameT=setTimeout(()=>{l.name=v;save();renderListsCardsOnly(l);},400);
};
/* actualitza només les targetes de llistes, sense repintar l'input en edició */
function renderListsCardsOnly(l){
  const card=document.querySelector('.list-card[data-list="'+l.id+'"] b');
  if(card)card.textContent=l.name;
}
$('#listCreatedBy').onchange=e=>{const l=curList();if(l){l.createdBy=e.target.value;save();renderLists();}};
/* v85: desplegable multi "Qui la veu" de la llista (el creador sempre s'hi suma) */
bindVisDD('listVisDD','listVisLbl',
  function(){const l=curList();return l?(l.visibleTo||[]):[];},
  function(v){
    const l=curList();if(!l)return;
    const me=S.currentUser||'';
    l.visibleTo=v.length?[me].concat(v).filter((x,i,a)=>x&&a.indexOf(x)===i):[];
    save();renderLists();
  });
$('#delListBtn').onclick=()=>{
  const l=curList();if(!l)return;
  if(!confirm('Esborrar la llista «'+l.name+'»?\n\nNo es perddrà: anirà a la paperera (Opcions → Llistes eliminades) durant 10 dies, i des d’allà la pots tornar a posar.'))return;
  deleteList(l);
  curListId=null;save();renderLists();updateShopBadge();renderTrash();
  toast('Llista esborrada · és a la paperera (10 dies)');
};
$('#printListBtn').onclick=()=>{
  const l=curList();if(!l||!l.items.length){toast('La llista és buida.');return;}
  $('#printArea').innerHTML='<h2>Àppats — '+esc(l.name)+'</h2><ul style="font-size:14px;line-height:1.9">'
    +l.items.map(i=>'<li'+(i.done?' style="opacity:.45;text-decoration:line-through"':'')+'>'+(i.qty?'<b>'+fmtQty(i)+(i.unit?' '+esc(i.unit):'')+'</b> ':'')+esc(i.name)+'</li>').join('')+'</ul>';
  window.print();
};
$('#toListBtn').onclick=()=>{
  const l=curList();if(!l)return;
  const pending=(l.items||[]).filter(i=>!i.done);
  if(!pending.length){toast('Marca primer els productes que has comprat.');switchTab('receipts');return;}
  startDraftFromCart(pending,l);
};

$('#shopList').addEventListener('click',e=>{
  const cur=curList();if(!cur)return;
  const chk=e.target.closest('[data-check]');
  if(chk){
    const it=byId(cur.items,chk.dataset.check);
    it.done=!it.done;save();renderShopping();renderLists();updateShopBadge();return;
  }
  const del=e.target.closest('[data-delshop]');
  if(del){
    cur.items=cur.items.filter(i=>i.id!==del.dataset.delshop);
    save();renderShopping();renderLists();updateShopBadge();
  }
});

/* extra manual: nom + quantitat ("2 kg" -> qty 2, unit 'kg'); la categoria
   es dedueix del nom (abans hi havia un desplegable de tipus que molestava) */
function parseQtyText(txt){
  const m=String(txt||'').trim().replace(',','.').match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if(!m)return {qty:null,unit:''};
  return {qty:parseFloat(m[1]),unit:m[2].trim()};
}
$('#addExtraBtn').onclick=()=>{
  const l=curList();
  if(!l){toast('Crea o obre una llista primer.');return;}
  const name=$('#extraName').value.trim();
  if(!name)return;
  const q=parseQtyText($('#extraQty').value);
  l.items.push({id:uid(),name:name,qty:q.qty,unit:q.unit,category:guessCategory(name),done:false,extra:true,from:[]});
  $('#extraName').value='';$('#extraQty').value='';
  save();renderShopping();renderLists();updateShopBadge();
  toast('Afegit a la llista');
};
$('#extraName').addEventListener('keydown',e=>{if(e.key==='Enter')$('#addExtraBtn').click();});
$('#extraQty').addEventListener('keydown',e=>{if(e.key==='Enter')$('#addExtraBtn').click();});

/* ============ GENERAR LLISTA DES DEL MENÚ (setmana o dies) ============ */
function openGenerateListModal(){
  const mon=weekStart;
  const days=DAYS.map((d,i)=>{
    const dt=new Date(mon.getTime()+i*86400000);
    return {iso:iso(dt),label:DAY_LONG[d]+' '+fmtDate(dt)};
  });
  openModal('<h2>✨ Generar llista de compra</h2>'
    +'<p class="muted">Tria els dies del menú que vols comprar. Crea una llista nova independent.</p>'
    +'<label style="margin-top:6px"><input type="checkbox" id="genAll" checked style="accent-color:var(--accent)"> Tota la setmana</label>'
    +'<div id="genDays" style="margin:10px 0">'+days.map((d,i)=>
      '<label style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #EDF2EE">'
      +'<input type="checkbox" class="gen-day" data-iso="'+d.iso+'" checked style="accent-color:var(--accent)">'
      +'<span>'+esc(d.label)+'</span></label>').join('')+'</div>'
    +'<div class="row"><div class="grow"><label>Nom de la llista (opcional)</label><input id="genListName" placeholder="ex. Compra dissabte"></div>'
    +'<div style="min-width:140px"><label>Creada per</label><select id="genListBy"><option value="">— opcional —</option>'+S.people.map(p=>'<option>'+esc(p.name)+'</option>').join('')+'</select></div></div>'
    +'<div class="modal-foot"><span></span><button class="btn btn-primary" id="genOk">Genera la llista</button></div>');
  $('#genAll').onchange=e=>{
    $$('#genDays .gen-day').forEach(cb=>cb.checked=e.target.checked);
  };
  $('#genOk').onclick=()=>{
    const selDays=$$('#genDays .gen-day').filter(cb=>cb.checked).map(cb=>cb.dataset.iso);
    if(!selDays.length){toast('Tria almenys un dia.');return;}
    if(ensureSeries())save(); /* les sèries recurrents han d'estar materialitzades */
    const name=$('#genListName').value.trim()||('Compra '+fmtDate(new Date(mon.getTime()+7*86400000)));
    const by=$('#genListBy').value;
    const l=ensureList(name,by);
    const collected=collectMenuIngredients(selDays);
    const prev=new Map((l.items||[]).map(i=>[i.name.toLowerCase()+'|'+i.unit,i]));
    const items=collected.map(c=>{
      const key=c.name.toLowerCase()+'|'+c.unit;
      const old=prev.get(key);
      return {id:old?old.id:uid(),name:c.name,unit:c.unit,qty:roundQty(c.qty),
        category:old?old.category:guessCategory(c.name),done:false,from:Array.from(c.from),note:c.note||[]};
    });
    const pantry=new Set();
    selDays.forEach(d=>{
      SLOTS.forEach(sl=>{
        (S.menu[d+'|'+sl.id]||[]).forEach(meal=>{
          const r=mealRecipe(meal);if(!r)return;
          (r.ingredients||[]).forEach(ing=>{if(isPantryItem(ing.name))pantry.add(foodBase(ing.name));});
        });
      });
    });
    l.items=items;l.pantry=[...pantry];l._fromMenu=true;l._stale=false;
    curListId=l.id;save();renderLists();updateShopBadge();
    closeModal();
    toast('Llista «'+l.name+'»: '+items.length+' productes de '+selDays.length+' dies');
    switchTab('shop');
  };
}
$('#genShopBtn').onclick=openGenerateListModal;
$('#genListBtn').onclick=openGenerateListModal;
$('#extraName').addEventListener('keydown',e=>{if(e.key==='Enter')$('#addExtraBtn').click();});

initialSync();