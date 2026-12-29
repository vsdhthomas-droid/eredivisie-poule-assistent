import {standings,pointsFor} from './seven-standings.mjs?v=2.1.8'
import {earlyChoice,lock,eligible,countLocks,covered} from './seven-ranking.mjs?v=2.1.8'
import {version,codes,models,keys,keyFor,choose,shown,fmt,size} from './seven-core.mjs'
const leagues={nl:['Eredivisie','Nederland'],de:['Bundesliga','Duitsland'],en:['Premier League','Engeland'],ch:['Championship','Engeland'],es:['La Liga','Spanje'],it:['Serie A','Italië'],fr:['Ligue 1','Frankrijk']}
const icons={
 games:'M3 5h18v15H3z M3 10h18 M8 3v4 M16 3v4 M8 15h1 M14 15h1',
 compare:'M4 20v-8h4v8z M10 20V4h4v16z M16 20V8h4v12z',
 rank:'M7 3h10v6a5 5 0 0 1-10 0z M7 5H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5 M12 14v6 M8 20h8',
 info:'M12 3a9 9 0 1 1-9 9 9 9 0 0 1 9-9 M12 11v5 M12 7v.5',
 refresh:'M20 5v6h-6 M4 19v-6h6 M20 11a8 8 0 0 0-14-4 M4 13a8 8 0 0 0 14 4',
 arrow:'M9 5l7 7-7 7',close:'M5 5l14 14 M19 5L5 19',down:'M6 9l6 6 6-6',
 copy:'M9 9h11v12H9z M5 15H3V3h11v2'}
const icon=(name)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
const host=document.getElementById('v2'),shadow=host.attachShadow({mode:'open'}),root=document.createElement('div')
shadow.innerHTML='<link rel="stylesheet" href="./seven.css?v=2.1.4">'
shadow.appendChild(root)
const $=q=>root.querySelector(q),esc=s=>String(s).replace(/[&<>"']/g,v=>'&#'+v.charCodeAt(0)+';')
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem('pa2.'+k))??d}catch{return d}}
const write=(k,v)=>{try{localStorage.setItem('pa2.'+k,JSON.stringify(v))}catch{}}
let fetchedAt=0
let state=read('feed',null),cached=!!state,problem='',busy=false
let league=read('league','nl'),model=read('model',1),code=read('code','A10'),method=read('method','b'),tab='games',view='next',rankScope='league',selected=0
if(!Object.hasOwn(leagues,league))league='nl'
if(!models[model-1])model=1
if(!codes.includes(code))code='A10'
if(!['b','e'].includes(method))method='b'
let rankType='models',rankPeriod=code
const compared=new Set([1,2])
const label={b:'Poulepunten',e:'Exacte stand'},tabs={games:'Wedstrijden',compare:'Vergelijk',rank:'Ranking',info:'Modellen'}
const stamp=(t,opts)=>new Date(t).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',...opts})
const hour=t=>stamp(t,{hour:'2-digit',minute:'2-digit'}),day=t=>stamp(t,{day:'numeric',month:'short'}),date=t=>stamp(t,{weekday:'long',day:'numeric',month:'long'})
const dec=(n,k=2)=>n.toFixed(k).replace('.',','),perc=n=>dec(n*100,1)+'%'
const memory=new Map()
function calc(row){
 const k=row.r.join()
 if(!memory.has(k)){if(memory.size>600)memory.clear();memory.set(k,choose(row.r))}
 return memory.get(k)
}
function pick(out,v){
 const q=method==='b'?out.best:out.exact
 return v?.at?[...v[method],...q.slice(2)]:q
}
const key=()=>keyFor(model,code),leagueData=()=>state?.leagues?.[league]
function row(g,k){
 const v=g.preview?.[k]
 const frozen=lock(g,k),now=Date.now()
 if(frozen)return frozen
 if(g.void||g.result||g.t<=now||g.status!=='not_started')return null
 if(v?.early)return earlyChoice(g,k,now)
 return !v?.provisional||v.until>now?v:null
}
function alternative(g,k){
 if(g.result||g.void||g.t<=Date.now()||g.status!=='not_started'||row(g,k))return ''
 const shorter={W:['10','5'],15:['10','5'],10:['5']}
 const choices=(shorter[k.slice(2)]||[]).map(c=>k.slice(0,2)+c)
 if(/^[67]/.test(k)){
  const same=codes.filter(c=>c[0]===k[1]),other=codes.filter(c=>c[0]!==k[1])
  for(const c of [...new Set([...choices.map(v=>v.slice(1)),...same,...other])]){
   const alt=k[0]+c
   if(alt===k)continue
   const q=lock(g,alt)
   if(!q||q.estimate||q.provisional)continue
   return '<span data-alternative>Alternatief · M'+k[0]+' '+c+' · <b>'+shown(q[method])+'</b> · vastgelegd '+hour(q.at)+'</span>'
  }
  return ''
 }
 for(const alt of [...choices,'1A10','1A5']){
  const v=row(g,alt)
  if(!v||v.estimate||v.provisional)continue
  const label='M'+alt[0]+' · '+(alt[1]==='T'?'Thuis/uit':'Alle duels')+' · '+alt.slice(2)
  return '<span data-alternative>Alternatief · '+label+' · <b>'+shown(v.at?v[method]:pick(calc(v),v))+'</b> · '+
   (v.at?'vastgelegd '+(day(v.at)===day(g.t)?'':day(v.at)+' ')+hour(v.at):'voorlopig')+'</span>'
 }
 return ''
}
const games=()=>leagueData()?.games||[]
function group(){
 const live=games().filter(g=>!g.void&&g.status!=='missing')
 const next=live.filter(g=>g.t>Date.now()&&g.status==='not_started').sort((a,b)=>a.t-b.t)
 const played=live.filter(g=>g.t<=Date.now()||g.result)
 for(let g of leagueData()?.last||[])if(!played.some(m=>m.id===g.id))played.push(g)
 return {next,played:played.sort((a,b)=>b.t-a.t)}
}
function lineupStatus(g){
 const now=Date.now(),past=g.t<=now||g.result,check=g.xiChecks?.at(-1)
 if(!check){
  if(past)return 'Geen opstellingscontrole vastgelegd'
  if(g.t-now>3600000)return 'Controle vanaf '+hour(g.t-3600000)
  return 'Opstellingen nog niet gecontroleerd'
 }
 const at=' · '+hour(check.at)
 if(check.status==='ok'){
  const pair={'pitch+bzz':'PitchAPI + Bzzoiro','pitch+espn':'PitchAPI + ESPN','bzz+espn':'Bzzoiro + ESPN'}[check.checks?.[0]?.cross?.provider]
  const shirts=check.checks?.[0]?.cross?.shirts
  const via=pair?pair+(shirts?' · 22/22 rugnummers en beide keepers · '+shirts+' alleen op nummer':' · 22/22 spelers en beide keepers'):check.verification==='cross-v1'?'PitchAPI + Bzzoiro · 22/22 spelers en beide keepers':'PitchAPI · dubbel gecontroleerd'
  if(check.phase!=='early')return 'Beide opstellingen bevestigd · '+via+at
  return 'Vroeg bevestigd · '+via+at+(past?' · Eindcontrole ontbreekt':now<g.t-1800000?' · Eindcontrole rond '+hour(g.t-1800000):' · Eindcontrole vertraagd')
 }
 if(check.status==='unconfirmed'&&check.crossReason){
  if(check.crossReason==='mismatch'){
   const v=check.conflict
   const issue={identity:'spelers-ID',number:'rugnummer',role:'positie',name:'spelersnaam',structure:'opstelling'}[v?.reason]
   return 'Geen overeenstemming'+(issue?' · '+esc(v.side==='home'?g.h:g.a)+' · '+issue+(Number.isInteger(v.number)?' nr. '+v.number:''):'')+at
  }
  if(check.crossReason==='single')return 'Wacht op twee bevestigde bronnen'+at
  if(check.crossReason==='pending')return 'Nog geen tweede bevestiging'+at
  if(['league','event'].includes(check.crossReason))return 'Geen unieke wedstrijd bij Bzzoiro · geen bevestiging via ESPN'+at
  return 'Tweede bron niet beschikbaar'+at
 }
 const messages={unconfirmed:'Nog niet beide opstellingen bevestigd',changed:'Opstelling gewijzigd',
  type_conflict:'Type opstelling afgewezen',incomplete:'Opstelling onvolledig',keeper:'Keeper niet eenduidig',
  identity:'Wedstrijdgegevens wijken af',budget:'Controlelimiet bereikt',http_429:'Bronlimiet bereikt'}
 return (messages[check.status]||'Opstellingscontrole mislukt')+at
}
function nearGame(){
 return games().some(g=>!g.void&&!g.result&&g.status==='not_started'&&g.t>Date.now()&&g.t-Date.now()<=3600000)
}
function fetchStatus(){
 return problem|| (fetchedAt?'Publicatie opgehaald om '+stamp(fetchedAt,{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'')
}
function missingHistory(g,n,c,check){
 const gaps=(n===7?check?.historyGaps:g.historyGaps)?.[c]
 if(!gaps)return ''
 const labels=n===5?[['xg','xG'],['xgot','xGOT'],['keeper5','keeperwaarde']]:
  [['xg','xG'],['players','spelersgegevens'],['keeper7','gemeten keeperwaarde']]
 const parts=gaps.flatMap((side,i)=>{
  const missing=labels.filter(([k])=>side[k]>0).map(([k,label])=>label+' in '+side[k]+(side[k]===1?' duel':' duels'))
  return missing.length?[esc(i?g.a:g.h)+' mist '+missing.join(' en ')]:[]
 })
 return parts.join(' · ')
}
function reason(g,k){
 const n=+k[0],c=k.slice(1),past=g.t<=Date.now()||!!g.result
 const missing=past?'Geen tijdige keuze':'Onvoldoende gegevens'
 if(n===8)return g.odds===3?'Over/under 2,5 ontbreekt':past?'Geen tijdige oddskeuze':'Geen volledige odds'
 const totals=g.windows?.[c]
 if(totals?.slice(0,2).length===2&&totals.slice(0,2).every(Number.isInteger)&&Math.min(...totals.slice(0,2))<size(c))
  return 'Te weinig duels ('+totals.slice(0,2).join(' / ')+')'
 if(n===6||n===7){
  const check=g.xiChecks?.at(-1)
  if(!check||check.status!=='ok'||check.phase==='early')return lineupStatus(g)
  const coverage=check.coverage?.[c]
  if(Array.isArray(coverage)){
   if(coverage.some(s=>s?.missingGames>0))return 'Basiself bevestigd · spelershistorie ontbreekt'
   if(coverage.some(s=>s?.keeper===false))return 'Basiself bevestigd · gegevens van de basiskeeper ontbreken'
   if(n===7){
    const missing=missingHistory(g,n,c,check)
    if(missing)return 'Basiself bevestigd · '+missing
    const refs=coverage.flatMap((s,i)=>s?.references<10?[esc(i?g.a:g.h)+' '+s.references+'/10 veldspelerprofielen']:[])
    if(refs.length)return 'Referentie voor model 7 · '+refs.join(' · ')
    if(lock(g,'6'+c))return 'Basiself bevestigd · onvoldoende referentiegegevens voor model 7'
   }
   const gaps=coverage.reduce((a,s)=>a+10-s.usable,0)
   if(gaps>0)return 'Basiself bevestigd · '+gaps+(gaps===1?' veldspelerprofiel ontbreekt':' veldspelersprofielen ontbreken')
  }
  return 'Basiself bevestigd · '+missing.toLowerCase()
 }
 if(n===5)return missingHistory(g,n,c)||(!past?'Onvoldoende schot- of keepersgegevens':missing)
 return missing
}
const segment=(type,opts,val)=>'<div class="seg">'+opts.map(([k,n])=>'<button data-'+type+'="'+k+'" aria-pressed="'+(k===val)+'">'+n+'</button>').join('')+'</div>'
const select=(field,items,current,title)=>'<label class="select"><select aria-label="'+title+'" data-field="'+field+'">'+items.map(([k,s])=>'<option value="'+k+'" '+(String(current)===String(k)?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select>'+icon('down')+'</label>'
const modelsSelect=()=>select('model',models.map(([s],i)=>[i+1,(i+1)+' · '+s]),model,'Model')
const methods=()=>segment('method',Object.entries(label),method)
function period(){
 return segment('scope',[['A','Alle duels'],['T','Thuis / uit']],code[0])+segment('size',[['5','5'],['10','10'],['15','15'],['W','50/30/20']],code.slice(1))
}
function filters(){
 return '<div class="filters">'+modelsSelect()+(model===8?'<div class="muted hint">Alleen 1X2 en over/under 2,5. Geen periode nodig.</div>':period())+methods()+'</div>'
}
function crest(g,i){
 let url=g.logos?.[i],name=i?g.a:g.h
 let id=[...name].reduce((a,c)=>a+c.charCodeAt(0),11)
 return '<span class="crest" style="--h:'+id%360+'"><span>'+esc(name.replace(/^(FC |SC |AC |AS )/i,'').slice(0,2).toUpperCase())+'</span>'+
 (url&&/^https:\/\/a\.espncdn\.com\//.test(url)?'<img alt="" src="'+esc(url)+'" loading="lazy">':'')+'</span>'
}
function fieldNote(g,v){
 const notes=[]
 if(v?.provisional)notes.push(v.early?'Voorlopige keuze · buiten ranking':'Voorlopige opstelling · PitchAPI · buiten ranking')
 if(v?.prices)notes.push('Bron · '+esc(v.prices.via)+(v.prices.book?' · '+esc(v.prices.book):v.prices.via==='ESPN'?'':' · marktgemiddelde')+
  ' · opgehaald '+hour(v.prices.at)+(v.prices.updated?' · bron '+day(v.prices.updated)+' '+hour(v.prices.updated):''))
 if(v?.secondary?.some(Boolean))notes.push('Keeperwaarde gecontroleerd via Bzzoiro en schoten')
 if(v?.derived?.some(Boolean))notes.push('Bewezen keepernul · '+v.derived.join(' / ')+' duels')
 if(v?.field?.extended?.some(Boolean))notes.push('Langere spelershistorie · '+v.field.extended.join(' / ')+' veldspelers')
 if(v?.estimate){
  const e=v.estimate
  notes.push('Schatting · '+esc(e.side?g.a:g.h)+' · '+esc(e.position)+' · 1 speler op basis van '+e.peers+' medespeler'+(e.peers===1?'':'s')+' · buiten ranking')
 }
 if(v?.field?.bzz)notes.push('Spelergegevens aangevuld via Bzzoiro')
 if(v?.field?.zero)notes.push('0 xG bij bewezen nul schoten')
 return notes.join(' · ')
}
function card(g,i){
 const k=key(),v=row(g,k),f=v&&g.result?v[method]:v?pick(calc(v),v):null,result=g.result,p=result||f,locked=lock(g,k)
 const points=pointsFor(g,k,method)
 const line=result?(points!=null?'Keuze '+shown(f)+' · '+points+' pt':locked?.estimate?'Schatting · buiten ranking':'Geen tijdige keuze'):g.t<=Date.now()?'Wacht op eindstand':!f?reason(g,k):locked?'Vastgelegd · '+hour(locked.at):v?.early?'Voorlopig · '+hour(v.observed??g.xiChecks.at(-1).at):v?.provisional?'Voorlopige opstelling':'Voorlopig'
 return '<button class="card" data-open="'+i+'"><div class="time">'+(result?'EIND':hour(g.t))+'</div><div class="teams">'+[g.h,g.a].map((s,j)=>'<div>'+crest(g,j)+'<span>'+esc(s)+'</span><b>'+(result?result[j]:f?fmt(f[j]):'–')+'</b></div>').join('')+'</div>'+icon('arrow')+
 '<div class="caption"><span class="'+(locked?'green':'')+'">'+line+'</span>'+(v&&!result&&g.t>Date.now()?'<span>'+dec(f[2])+' verw. pt</span>':'')+'</div>'+
 (!v&&alternative(g,k)?'<div class="caption">'+alternative(g,k)+'</div>':'')+
 (fieldNote(g,v)?'<div class="caption" data-field-note>'+fieldNote(g,v)+'</div>':'')+
 (g.t>Date.now()&&g.t-Date.now()<=3600000&&line!==lineupStatus(g)?'<div class="caption" data-xi>'+lineupStatus(g)+'</div>':'')+'</button>'
}
let current=[]
function schedule(){
 const {next,played}=group()
 current=view==='next'?next:played
 let last='',html=segment('view',[['next','Komend · '+next.length],['played','Archief · '+played.length]],view)
 const skipped=games().filter(g=>g.void||g.status==='missing')
 if(skipped.length)html+='<details><summary>Uitgesteld of ontbrekend · '+skipped.length+'</summary>'+skipped.map(g=>'<p>'+esc(g.h)+' – '+esc(g.a)+' · '+day(g.t)+' · '+(g.void?'Gewijzigd of vervallen':'Ontbreekt bij de bron')+'</p>').join('')+'<small>Deze duels zijn uitgesloten van de ranking.</small></details>'
 if(!current.length)return html+'<div class="blank">'+(!leagueData()?'Deze competitie heeft nog geen gegevens.':view==='next'?'Geen geplande duels in de komende zeven dagen.':'Geen gespeelde duels beschikbaar.')+'</div>'
 let n=current.filter(g=>row(g,key())).length
 if(model===8){
  const confirmed=current.filter(g=>lock(g,'8')).length
  html+='<p class="muted" data-odds-coverage>M8 · '+confirmed+' vastgelegd'+(n>confirmed?' · '+(n-confirmed)+' voorlopig':'')+' · '+(current.length-n)+' zonder volledige markt</p>'
 }
 html+='<div class="meta"><span>'+n+' van '+current.length+' met keuze</span>'+(n&&view==='next'?'<button data-copy="1">'+icon('copy')+' Kopieer</button>':'')+'</div>'
 for(let [i,g] of current.entries()){
  if(last!==date(g.t)){if(last)html+='</div>';last=date(g.t);html+='<h3>'+last+'</h3><div class="grid">'}
  html+=card(g,i)
 }
 return html+'</div><small>Alle tijden zijn Nederlands. Tik op een wedstrijd voor de kansen en modelvergelijking.</small>'
}
function detail(g,k){
 const v=row(g,k)
 if(!v)return '<div class="blank">'+reason(g,k)+(alternative(g,k)?'<p>'+alternative(g,k)+'</p>':'')+'</div>'
 const q=calc(v),p=pick(q,v),points=pointsFor(g,k,method)
 return '<div class="focus"><small>'+models[+k[0]-1][0]+' · '+(k.slice(1)||'markt')+'</small><div class="number">'+shown(p)+'</div><div>'+label[method]+' · '+dec(p[2])+' verwachte punten</div>'+
 (points!=null?'<p>Eindstand '+g.result.join(' – ')+' · '+points+' pt</p>':'')+'</div>'+
 '<div class="bar">'+q.probs.map((v,i)=>'<span style="width:'+100*v+'%"></span>').join('')+'</div><div class="probs">'+q.probs.map((v,i)=>'<span>'+['Thuis','Gelijk','Uit'][i]+' <b>'+perc(v)+'</b></span>').join('')+'</div>'+
 '<div class="stats">'+[['Verwachte goals',q.goals.map(n=>dec(n)).join(' – ')],['Meest waarschijnlijke stand',q.mode.slice(0,2).join(' – ')+' · '+perc(q.mode[2])],['Hoogste verwachte punten',shown(q.best)+' · '+dec(q.best[2])+' pt'],['Verwachte punten bij modus',dec(q.exact[2])+' pt'],['Status',v.at?'Vastgelegd '+day(v.at)+' '+hour(v.at):'Voorlopig']].map(([l,s])=>'<div><span>'+l+'</span><b>'+s+'</b></div>').join('')+'</div>'+
 (v.prev?'<p class="muted">Uit het vorige seizoen · '+v.prev[0]+' duels thuisploeg en '+v.prev[1]+' duels uitploeg.</p>':'')+
 (v.derived?.some(n=>n>0)?'<p class="muted">Voorkomen doelpunten · aantal afgeleide nulwaarden per ploeg (thuis / uit) '+v.derived.join(' / ')+'. Alleen bij 90 minuten voor de basiskeeper, 0,00 xGOT tegen en geen tegendoelpunten.</p>':'')+
 (fieldNote(g,v)?'<p data-field-note>'+fieldNote(g,v)+'</p>':'')+
 (v.partial?'<p>Onvolledige schotgegevens. Voor die minuten telt alleen xG.</p>':'')+
 '<details><summary>Scorekansen bekijken</summary><div class="matrix"><b>T / U</b>'+[0,1,2,3,4,5].map(x=>'<b>'+fmt(x)+'</b>').join('')+
 Array.from({length:6},(_,h)=>'<b>'+fmt(h)+'</b>'+Array.from({length:6},(_,a)=>{
 let prob=q.cells.reduce((n,[x,y,z])=>n+(Math.min(5,x)===h&&Math.min(5,y)===a?z:0),0)
 return '<span style="background:rgba(60,221,167,'+Math.min(.6,prob*4)+')">'+dec(prob*100,1)+'</span>'
 }).join('')).join('')+'</div><small>Percentages · thuis in de rijen, uit in de kolommen. Voor de puntentelling blijven de afzonderlijke uitslagen boven vijf behouden.</small></details>'+
 (v.input?'<details><summary>Bewijs vóór aftrap</summary><p>Bronmoment '+day(v.source)+' '+hour(v.source)+' · Aftrap '+day(g.t)+' '+hour(g.t)+' · v'+version+(v.field?' · veldspelers '+esc(v.field.method):'')+'</p><small>SHA-256 van de invoer</small><code>'+esc(v.input)+'</code></details>':'')
}
function archiveDetail(g){
 const v=lock(g,key()),points=pointsFor(g,key(),method)
 return v?'<div class="focus"><small>'+models[model-1][0]+' · '+(model===8?'Markt':code)+'</small><div class="number">'+shown(v[method])+'</div>'+(points!=null?'<p>'+points+' pt · individuele ranking</p>':'')+'<small>Vastgelegd '+day(v.at)+' '+hour(v.at)+'</small><p>'+fieldNote(g,v)+'</p></div>':'<div class="blank">'+reason(g,key())+'</div>'
}
function comparison(g){
 let all=keys.filter(k=>row(g,k)).length,previews=all-keys.filter(k=>lock(g,k)).length
 return '<h3>Alle modellen</h3>'+(previews?'<p class="muted">'+previews+' voorlopig. Deze keuzes tellen nog niet mee.</p>':'')+'<div class="compare">'+models.map(([name],i)=>{
  let ks=i===7?['8']:codes.map(c=>keyFor(i+1,c))
  return '<div><b>'+(i+1)+' · '+name+'</b><small>Vastgelegd · '+ks.filter(k=>lock(g,k)).length+'/'+ks.length+'</small><div class="variants">'+ks.map(k=>{
    const v=row(g,k),q=v?.at?v[method]:v?pick(calc(v),v):null
    return '<button data-variant="'+k+'" aria-pressed="'+(k===key())+'"><small>'+(k.slice(1)||'Markt')+'</small>'+(q?shown(q):'–')+(v?.estimate?'<small>Schatting</small>':'')+(pointsFor(g,k,method)!=null?'<small>'+pointsFor(g,k,method)+' pt</small>':'')+'</button>'
  }).join('')+'</div></div>'}).join('')+'</div>'
}
function match(g){
 const excluded=g.t<=Date.now()&&!eligible(g)
 const status=eligible(g)?'Alle rankings':g.result?'Buiten de algemene ranking':excluded?'Wacht op eindstand':'Voor de aftrap'
 const estimated=keys.filter(k=>lock(g,k)?.estimate).length
 const at=(estimated?' · '+estimated+' met schatting buiten ranking':'')+'<br>'+lineupStatus(g)
 const info='<p class="muted" data-coverage>'+status+' · '+countLocks(g)+'/57 tijdig vastgelegd zonder schatting'+at+'</p><div class="meta"><small role="status" data-fetch>'+fetchStatus()+'</small><button data-refresh="1" aria-label="Ververs wedstrijd">Ververs</button></div>'
 return '<h2>'+esc(g.h)+' – '+esc(g.a)+'</h2><p class="muted">'+date(g.t)+' · '+hour(g.t)+(g.result?' · Eindstand '+g.result.join(' – '):'')+'</p>'+info+methods()+(excluded?archiveDetail(g):detail(g,key()))+comparison(g)
}
function compare(){
 const {next,played}=group()
 current=[...next.filter(covered),...played.filter(g=>eligible(g))]
 if(selected>=current.length)selected=0
 return !current.length?'<div class="blank">Hier staan duels met 57/57. Ga naar Ranking → Modellen om modellen op gedeelde duels te vergelijken.</div>':select('selected',current.map((g,i)=>[i,day(g.t)+' · '+g.h+' – '+g.a]),selected,'Wedstrijd')+match(current[selected])
}
function emptyRanking(all){
 const best=all.reduce((max,g)=>Math.max(max,countLocks(g)),0)
 return '<div class="blank"><b>Nog geen duel met 57/57</b><p>'+
  (all.length?'Bij het meest complete duel zijn '+best+' van de 57 keuzes tijdig vastgelegd.':'Er zijn nog geen afgeronde duels in deze selectie.')+
  '</p>Een duel telt pas mee als alle 57 keuzes zonder schatting vóór de aftrap zijn vastgelegd en de eindstand bekend is. Een ontbrekende keuze kost geen punten.</div>'
}
const rankTypes=[['general','Alle 57'],['models','Modellen'],['individual','Individueel']]
const periods=codes.map(c=>[c,(c[0]==='A'?'Alle duels':'Thuis / uit')+' · '+(c.endsWith('W')?'50/30/20':c.slice(1)+' wedstrijden')])
const rankName=k=>'M'+k[0]+' · '+models[+k[0]-1][0]+(k==='8'?'':' · '+k.slice(1))
function modelPicker(){
 return '<div class="picker"><h3>Kies minstens twee modellen</h3><div class="modelset">'+
 models.map(([name],i)=>'<button data-include="'+(i+1)+'" aria-pressed="'+compared.has(i+1)+'"><b>M'+(i+1)+'</b> '+name+'</button>').join('')+
 '</div>'+select('period',periods,rankPeriod,'Periode voor modelranking')+
 (compared.has(8)?'<small>M8 gebruikt de markt en heeft geen vaste periode.</small>':'')+'</div>'
}
function rankTable(rows,total){
 let place=0
 return '<div class="sheet standings">'+rows.map((r,i)=>{
  if(!i||r.pts*rows[i-1].n!==rows[i-1].pts*r.n)place=i+1
  const coverage=r.n+' van '+total+' duels · '+perc(r.n/total)+' dekking'
  return '<div class="rank"><strong>'+place+'</strong><div><b>'+rankName(r.k)+'</b><small>'+coverage+'</small>'+
   '<small>'+r.pts+' pt · '+r.exact+'× 10 pt · '+r.draws+' gelijk voorspeld'+(rankScope==='all'?' · gem. per competitie '+dec(r.macro):'')+'</small></div>'+
   '<b>'+dec(r.per)+'<small>pt/duel</small></b></div>'
 }).join('')+'</div>'
}
function sharedList(common,rows){
 return '<details><summary>Gedeelde duels bekijken ('+common.length+')</summary>'+
 common.map((g,i)=>'<div class="shared"><small>'+day(g.t)+' · '+esc(leagues[g.idLeague]?.[0]??g.idLeague)+'</small><b>'+
 esc(g.h)+' – '+esc(g.a)+' · '+g.result.join(' – ')+'</b><small>'+
 rows.map(r=>'M'+r.k[0]+' '+shown(g.locked[r.k][method])+' ('+r.scores[i]+' pt)').join(' · ')+'</small></div>').join('')+'</details>'
}
function ranking(){
 const pools=Object.entries(state.leagues).filter(([id])=>rankScope==='all'||id===league)
 const wanted=[...compared].map(n=>keyFor(n,rankPeriod))
 const {all,common,rows,missing,withoutBest}=standings(pools,method,rankType,wanted)
 const total=all.length
 let html='<h2>Ranking</h2>'+segment('ranking',rankTypes,rankType)+
  segment('rank',[['league',leagues[league][0]],['all','Alle competities']],rankScope)+methods()
 if(rankType==='models'){
  html+=modelPicker()
  if(wanted.length<2)return html+'<div class="blank">Selecteer minimaal twee modellen voor de vergelijking.</div>'
 }
 const note='<small>Alleen afgeronde duels met geldige keuzes van vóór de aftrap. Schattingen en ontbrekende keuzes tellen niet mee. De 5+-regel geldt voor beide scorekeuzes.</small>'
 if(!total)return html+'<div class="blank">Nog geen afgeronde duels in deze selectie. Probeer Alle competities.</div>'+note
 if(rankType==='general'){
  html+='<p class="muted">Alle 57 varianten op dezelfde wedstrijden · '+common.length+' van '+total+' duels.</p>'
  if(!rows.length)return html+emptyRanking(all)+'<button class="jump" data-ranking="individual">Bekijk individuele prestaties →</button>'+note
 }else if(rankType==='models'){
  html+='<p class="muted">'+common.length+' van '+total+' duels met een keuze voor elk geselecteerd model.</p>'
  if(!common.length)return html+'<div class="blank">Geen gedeelde duels. Kies andere modellen, een andere periode of alle competities.</div>'+note
 }else{
  html+='<p class="muted">'+rows.length+' van 57 varianten met een keuze in '+total+' afgeronde duels. Volgorde op punten per duel. Het aantal wedstrijden verschilt per variant.</p>'
 }
 if(rows.length)html+=rankTable(rows,total)
 if(rankType==='models'){
  if(withoutBest!=null)html+='<p class="muted">Zonder het duel met het grootste voordeel voor M'+rows[0].k[0]+
   (withoutBest===0?' staan de modellen gelijk.':withoutBest>0?' blijft M'+rows[0].k[0]+' voor met '+withoutBest+' pt.':' leidt M'+rows[1].k[0]+' met '+(-withoutBest)+' pt.')+'</p>'
  html+=sharedList(common,rows)
 }
 if(rankType==='individual'&&missing.length)html+='<details><summary>Geen geldige keuze · '+missing.length+' varianten</summary><p class="muted">0 van '+total+' duels · 0% dekking · geen gemiddelde</p>'+
  missing.map(k=>'<small>'+rankName(k)+'</small>').join('')+'</details>'
 return html+note
}
function info(){
 return '<h2>De acht modellen</h2><p>7 modellen × 8 uitvoeringen en één onafhankelijk oddsmodel. Kies een model om de wedstrijden te bekijken.</p><div class="compare">'+models.map(([name,desc],i)=>'<button data-model="'+(i+1)+'"><b>'+(i+1)+' · '+name+'</b><small>'+desc+'</small></button>').join('')+'</div>'+
 '<h3>Periodes</h3><p>A gebruikt alle competitieduels. T gebruikt alleen thuisduels van de thuisclub en uitduels van de uitclub. Kies 5, 10 of 15 wedstrijden. Bij W wegen de laatste vijf voor 50% mee, de vijf daarvoor voor 30% en de oudste vijf voor 20%.</p>'+
 '<p>Bij te weinig wedstrijden vullen we aan uit het vorige seizoen van dezelfde competitie. Is dat onvoldoende, dan blijft de keuze open. Bij A corrigeren we voor thuisvoordeel. Bij T zit de locatie in de selectie.</p>'+
 '<h3>Opstellingen</h3><p>Twee bevestigde bronnen moeten bij twee controles in het laatste halfuur dezelfde basiself geven. Bij afwijkende namen gebruiken we de unieke rugnummers per team en wedstrijd. Beide keepers moeten overeenkomen. Voor spelersstatistieken gebruiken we de spelers-ID. Een vroeg bevestigde keuze blijft voorlopig zichtbaar tot een nieuwe controle of de aftrap. Voorlopige keuzes en schattingen blijven buiten de ranking.</p>'+
 '<h3>Keeperhistorie van model 5 en 7</h3><p>De app controleert ontbrekende keeperwaarden opnieuw bij PitchAPI. Model 5 en de historische teamreferentie van model 7 mogen een nul afleiden als de bevestigde keeper 90 minuten zonder wissel speelde, geen doelpunt tegen kreeg en de tegenstander rechtstreeks 0,00 xGOT rapporteerde. Het individuele keeperprofiel vereist een meting. Een aanvullende Bzzoiro-waarde vereist ook een volledige, aansluitende schotlijst.</p>'+
 '<h3>Veldspelers in model 6 en 7</h3><p>Bij ontbrekende profielen kijken we voor de betreffende veldspeler tot vijftien duels terug binnen dezelfde selectie voordat we een schatting gebruiken. Bij ontbrekende xG gebruiken we binnen dezelfde periode ook Bzzoiro. Nul schoten geeft 0 xG. Ontbreekt daarna precies één veldspelerprofiel bij beide teams samen, dan gebruiken we het naar minuten gewogen gemiddelde van basisspelers van dezelfde ploeg in dezelfde linie. Deze keuze krijgt het label Schatting en telt niet mee voor de 57. Keepers worden nooit geschat.</p>'+
 '<h3>Van kansen naar punten</h3><p>Exacte stand kiest de waarschijnlijkste afzonderlijke uitslag. Poulepunten kiest de stand met de hoogste verwachte opbrengst onder 0/4/6/10 en de 5+-regel. Alle 57 vereist 57 van 57 geldige keuzes. Modellen vergelijkt de gekozen modellen op hun gedeelde duels. Individueel toont per variant het gemiddelde en de dekking over de afgeronde duels in het archief. Een ontbrekende keuze kost geen punten. Schattingen blijven buiten alle rankings. De eerste geldige keuze binnen 24 uur voor aftrap wordt vastgelegd. Voor M6 en M7 controleert de app in het laatste halfuur tweemaal dezelfde basiself en keepers. Twee bevestigde bronnen moeten overeenkomen. Een voorlopige opstelling telt nooit mee. Bij uitval staat een beschikbare andere keuze afzonderlijk als alternatief vermeld. Bij verschil of ontbrekende gegevens tussen PitchAPI en Bzzoiro raadpleegt de app ESPN. Binnen een ploeg koppelen we op uniek rugnummer en herkenbare naamdelen. Voor de statistieken gebruiken we het spelers-ID.</p>'+
 '<p>De competitiegegevens komen van PitchAPI, odds van ESPN met Bzzoiro en Football-Data.co.uk als reserves. M8 gebruikt telkens één volledige set van vijf prijzen. Beschikbaarheid kan per wedstrijd verschillen. De klassieke app bevat de oorspronkelijke modellen, instellingen en schaduwtest.</p><a class="classic" href="?classic=1">Klassieke app openen →</a>'
}
const leaguePicker=()=>'<div class="league"><div class="field"><div></div></div><small>Competitie</small>'+select('league',Object.entries(leagues).map(([id,[n,c]])=>[id,n+' · '+c]),league,'Competitie')+'<span>'+leagues[league][1]+' · '+(leagueData()?leagueData().year+'/'+String(leagueData().year+1).slice(-2):'Laden')+'</span></div>'
function render(){
 let ld=leagueData(),last=ld?.at,stale=last&&Date.now()-last>(nearGame()?7:90)*60000
 let content=tab==='info'?info():!state?'<div class="blank">'+(problem?'Wedstrijdgegevens niet bereikbaar. Probeer opnieuw.':'Wedstrijden laden…')+'</div>':tab==='rank'?ranking():tab==='compare'?compare():filters()+schedule()
 root.innerHTML='<main><header><img src="./icon.svg" width="36" height="36" alt=""><b>Poule Assistent</b><a href="?classic=1">Klassiek</a><button data-refresh="1" aria-label="Ververs" '+(busy?'disabled':'')+'>'+icon('refresh')+'</button></header>'+
 leaguePicker()+'<div role="status" class="update '+(stale||problem?'warning':'')+'">'+(cached?'Bewaarde versie · ':'')+(last?'Bijgewerkt '+day(last)+' om '+hour(last):'')+(stale?' · Verouderd':'')+(fetchStatus()?'<br>'+fetchStatus():'')+'</div>'+content+
 '<footer>Gemaakt door Thomas van Santen de Hoog · app 2.1.9 · modellen '+version+'</footer></main><nav>'+Object.entries(tabs).map(([id,n])=>'<button aria-pressed="'+(tab===id)+'" data-tab="'+id+'">'+icon(id)+n+'</button>').join('')+'</nav><dialog aria-label="Wedstrijdinformatie"></dialog>'
 const opt=$('[data-field=league] option:checked')
 if(opt)opt.textContent=leagues[league][0]
 root.querySelectorAll('.crest img').forEach(im=>im.onerror=()=>im.remove())
}
let opened=null
function open(g,keep=false){
 opened=g
 let dlg=$('dialog')
 const top=dlg.scrollTop
 dlg.innerHTML='<button data-close="1" aria-label="Sluiten">'+icon('close')+'</button>'+match(g)
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=keep?top:0
 dlg.onclose=()=>{opened=null;render()}
}
function change(){
 for(let [k,v] of Object.entries({league,code,model,method}))write(k,v)
 if(opened)open(opened);else render()
}
root.addEventListener('change',ev=>{
 const name=ev.target.dataset.field,v=ev.target.value
 if(name==='league'){league=v;selected=0;rankScope='league'}
 if(name==='model')model=+v
 if(name==='selected')selected=+v
 if(name==='period')rankPeriod=v
 change()
})
root.addEventListener('click',async ev=>{
 const b=ev.target.closest('button');if(!b)return
 const d=b.dataset
 if(d.close){$('dialog').close();return}
 if(d.refresh){await refresh(true);return}
 if(d.open!=null){open(current[+d.open]);return}
 if(d.copy){
  const txt=current.flatMap(g=>{const v=row(g,key());return v?[g.h+' – '+g.a+'  '+shown(pick(calc(v),v))+(v.estimate?' (schatting)':'')+(v.early?' (voorlopige keuze)':v.provisional?' (voorlopige opstelling)':'')]:[]}).join('\n')
  try{await navigator.clipboard.writeText(txt);b.textContent='Gekopieerd'}catch{window.prompt('Kopieer de voorspellingen',txt)}
  return
 }
 if(d.tab){tab=d.tab;window.scrollTo(0,0)}
 if(d.model){model=+d.model;tab='games';window.scrollTo(0,0)}
 if(d.variant){model=+d.variant[0];code=d.variant.slice(1)||code;if(!opened)window.scrollTo(0,0)}
 if(d.scope)code=d.scope+code.slice(1)
 if(d.size)code=code[0]+d.size
 if(d.method)method=d.method
 if(d.view)view=d.view
 if(d.rank)rankScope=d.rank
 if(d.ranking)rankType=d.ranking
 if(d.include){
  const n=+d.include
  if(compared.has(n))compared.delete(n)
  else compared.add(n)
 }
 change()
})
async function refresh(manual=false){
 if(busy)return
 busy=true
 root.querySelectorAll('[data-refresh]').forEach(b=>b.disabled=true)
 const msg=$('[data-fetch]')||$('.update')
 if(msg&&(!fetchedAt||opened||manual))msg.textContent='Laatste publicatie ophalen…'
 let loaded=false
 const previous=state?.updated
 for(const prefix of ['./','https://raw.githubusercontent.com/vsdhthomas-droid/eredivisie-poule-assistent/main/']){
  try{
   const r=await fetch(prefix+'seven.json?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(9000)})
   if(!r.ok)continue
   const d=await r.json()
   if(d.version!==version||!d.leagues||!d.updated||d.updated<(state?.updated||0))continue
   state=d;write('feed',state);cached=false;problem='';loaded=true
   if((!manual||d.updated!==previous)&&Date.now()-d.updated<2*60000)break
  }catch{}
 }
 if(!loaded)problem='Verversen mislukt'
 busy=false
 if(loaded)fetchedAt=Date.now()
 if(opened){
  const fresh=games().find(g=>g.id===opened.id&&g.t===opened.t&&!g.void&&g.status!=='missing')
  if(fresh)open(fresh,true)
  else $('dialog').close()
 }else render()
}
render()
refresh()
let lastPoll=Date.now()
setInterval(()=>{
 if(!document.hidden&&Date.now()-lastPoll>=(nearGame()?30000:120000)){
  lastPoll=Date.now()
  refresh()
 }
},15000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
