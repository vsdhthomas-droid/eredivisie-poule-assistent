// Confirmed starting-XI trial. Keep separate from automatic/default models.
export const LINEUP_VERSION='lineups-v1';
export const LINEUP_LABEL='Opstellingenmodel';
const ARCHIVED_VERSION='lineups-trial-2026-12-05';
const iso=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===(s.includes('.')?s:s.replace('Z','.000Z'));
const officialURL=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&u.pathname!=='/'&&!/(?:^|\.)chatgpt\.com$/i.test(u.hostname)}catch{return false}};
const validSource=(s,recordedAt)=>s&&officialURL(s.url)&&iso(s.observedAt)&&Date.parse(s.observedAt)<=Date.parse(recordedAt);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const val=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const ident=x=>typeof x==='string'&&/^[a-zA-Z0-9._:-]{1,100}$/.test(x);
const fmt=x=>x===5?'5+':x;
export const scoreText=q=>q?fmt(q.a)+' – '+fmt(q.b):'—';
export function lineupKey(m){return [m.h,m.a,new Date(m.date).toLocaleDateString('sv-SE',{timeZone:'Europe/Amsterdam'})].join('|')}
function validTeam(s,recordedAt) {
  return s&&val(s.teamXg)&&count(s.teamMatches)&&s.teamMatches>0&&val(s.teamXga)&&validSource(s.lineupSource,recordedAt)
    &&validSource(s.statsSource,recordedAt)&&iso(s.statsCutoff)&&Date.parse(s.statsCutoff)<=Date.parse(s.statsSource.observedAt)
    &&Array.isArray(s.players)&&s.players.length===10
    &&s.players.every(p=>p&&ident(p.id)&&[p.minutes,p.xg,p.xgot].every(x=>x===null||val(x))&&(p.goals===null||count(p.goals))
      &&(p.minutes===null||p.minutes<=s.teamMatches*130)&&(p.minutes!==0||!(p.xg||p.xgot||p.goals)))
    &&s.players.filter(p=>val(p.minutes)&&val(p.xg)).length>=7
    &&s.keeper&&ident(s.keeper.id)&&[s.keeper.minutes,s.keeper.xgotAgainst].every(x=>x===null||val(x))
    &&(s.keeper.goalsConceded===null||count(s.keeper.goalsConceded))
    &&(s.keeper.goalsPrevented===null||Number.isFinite(s.keeper.goalsPrevented))
    &&(s.keeper.minutes===null||s.keeper.minutes<=s.teamMatches*130)
    &&(s.keeper.minutes!==0||!(s.keeper.goalsPrevented||s.keeper.xgotAgainst||s.keeper.goalsConceded))
    &&new Set([...s.players.map(p=>p.id),s.keeper.id]).size===11;
}
const pickValid=p=>Array.isArray(p)&&p.length===2&&p.every(v=>count(v)&&v<=5);
function isRecord(row) {
  if(!row||typeof row.match!=='string'||!/^.+\|.+\|\d{4}-\d\d-\d\d$/.test(row.match)||!iso(row.scheduledKickoff)||!iso(row.recordedAt))return false;
  const [h,a,date]=row.match.split('|');
  if(h===a||lineupKey({h,a,date:Date.parse(row.scheduledKickoff)})!==row.match)return false;
  if(row.actualKickoff!=null&&(!iso(row.actualKickoff)||Date.parse(row.actualKickoff)<Date.parse(row.scheduledKickoff)
     ||Date.parse(row.actualKickoff)-Date.parse(row.scheduledKickoff)>3*3600000||!officialURL(row.kickoffSource)))return false;
  if(Date.parse(row.recordedAt)>=Date.parse(row.actualKickoff??row.scheduledKickoff)||Date.parse(row.recordedAt)<Date.parse(row.scheduledKickoff)-120*60000)return false;
  if(row.kind==='archived')return row.version===ARCHIVED_VERSION&&typeof row.evidence==='string'&&row.evidence.trim().length>0&&row.evidence.length<=200&&pickValid(row.pick);
  if(row.kind==='forecast'){
    const c=row.coverage;
    return row.version===LINEUP_VERSION&&[row.homeXg,row.awayXg].every(v=>val(v)&&v>=.15&&v<=5)
      &&c&&[c.home,c.away].every(v=>count(v)&&v>=7&&v<=10)&&count(c.complete)&&c.complete<=c.home+c.away
      &&count(c.keepers)&&c.keepers<=2&&/^[a-f0-9]{64}$/.test(row.evidenceSha256)
      &&Array.isArray(row.sources)&&row.sources.length>=2&&row.sources.every(src=>validSource(src,row.recordedAt));
  }
  const teams=validTeam(row.home,row.recordedAt)&&validTeam(row.away,row.recordedAt);
  return row.kind==='snapshot'&&row.version===LINEUP_VERSION&&teams&&new Set([row.home,row.away].flatMap(s=>[...s.players.map(p=>p.id),s.keeper.id])).size===22;
}
export function readLineupSnapshots(data) {
  if(data?.schemaVersion!==1||!Array.isArray(data.records))throw Error('Ongeldig opstellingenbestand');
  const records=new Map();
  for(const row of data.records){
    if(!isRecord(row))throw Error('Ongeldige opstellingsinvoer: '+(row?.match??'?'));
    if(records.has(row.match))throw Error('Dubbele opstellingsinvoer: '+row.match);
    records.set(row.match,row);
  }
  return records;
}
export function lineupPoints(t,a,b,h,k) {
  if(a===5&&b===5)return h>=t&&k>=t?10:h===k?6:0;
  if((a===5?h>=5:h===a)&&(b===5?k>=5:k===b))return 10;
  if(h-k===a-b)return 6;
  if(a===5&&h>=5&&h-k>=a-b)return 6;
  if(b===5&&k>=5&&k-h>=b-a)return 6;
  return Math.sign(a-b)===Math.sign(h-k)?4:0;
}
const bound=(x,min,max)=>Math.min(max,Math.max(min,x));
function teamInput(team) {
  const average=team.teamXg/team.teamMatches, prior=average/10;
  let withXg=0, complete=0;
  const sum=team.players.reduce((total,p)=>{
    if(!val(p.minutes)||!val(p.xg))return total+prior;
    withXg++;
    const denominator=p.minutes/90+3;
    const rxg=(p.xg+3*prior)/denominator;
    if(!val(p.xgot)||!count(p.goals))return total+rxg;
    complete++;
    return total+Math.max(0,rxg+(.2*(p.xgot-p.xg)+.1*(p.goals-p.xgot))/denominator);
  },0);
  const kp=team.keeper, keeperUsed=val(kp.minutes)&&Number.isFinite(kp.goalsPrevented);
  return {attack:.8*sum+.2*average, defence:.5+.5*(team.teamXga/team.teamMatches/1.45),
    keeper:keeperUsed?bound(.5*kp.goalsPrevented/(kp.minutes/90+6),-.3,.3):0,
    withXg,complete,keeperUsed};
}
const pois=l=>{const values=[Math.exp(-l)];for(let i=1;i<=35;i++)values.push(values[i-1]*l/i);return values;};
export function lineupForecast(records,m,t,now=Date.now(),allowArchived=false) {
  const row=records?.get(lineupKey(m));
  if(!row||Date.parse(row.recordedAt)>now)return null;
  if(row.kind==='archived'){
    if(!allowArchived||Date.parse(row.actualKickoff??row.scheduledKickoff)>now)return null;
    return {a:row.pick[0],b:row.pick[1],kind:row.kind,recordedAt:row.recordedAt};
  }
  // Reject a snapshot captured for a different kickoff, including moved fixtures.
  if(Date.parse(row.scheduledKickoff)!==m.date)return null;
  return row.kind==='forecast'?pickFromMeans(row,row.homeXg,row.awayXg,row.coverage,t):predictLineup(row,t);
}
export function predictLineup(row,t){
  const H=teamInput(row.home), A=teamInput(row.away);
  const home=bound(1.1*H.attack*A.defence-A.keeper,.15,5);
  const away=bound(.9*A.attack*H.defence-H.keeper,.15,5);
  const coverage={home:H.withXg,away:A.withXg,complete:H.complete+A.complete,keepers:Number(H.keeperUsed)+Number(A.keeperUsed)};
  return pickFromMeans(row,home,away,coverage,t);
}
function pickFromMeans(row,home,away,coverage,t) {
  const p=pois(home),q=pois(away),cells=[];
  let norm=0;
  for(let h=0;h<p.length;h++)for(let k=0;k<q.length;k++){
    const z=p[h]*q[k];
    if(z>1e-12){norm+=z;cells.push([h,k,z]);}
  }
  let best=null;
  for(let a=0;a<=5;a++)for(let b=0;b<=5;b++){
    let e=0,exact=0;
    for(const [h,k,z] of cells){const pts=lineupPoints(t,a,b,h,k);e+=z*pts;if(pts===10)exact+=z;}
    if(!best||e>best.e||e===best.e&&(exact>best.exact||exact===best.exact&&a+b<best.a+best.b))best={a,b,e,exact};
  }
  return {...best,e:best.e/norm,exact:best.exact/norm,kind:row.kind,recordedAt:row.recordedAt,homeXg:home,awayXg:away,coverage};
}

// The published final is sourced from the app's normal result archive, not from snapshot inputs.
export function lineupRanking(records, fixtures, auditLedger, t, now=Date.now()) {
  const results=new Map();
  for(const m of fixtures){
    if(m.date>=now||!Array.isArray(m.result)||m.result.length!==2||!m.result.every(count))continue;
    const q=lineupForecast(records,m,t,now,true);
    if(q)results.set(lineupKey(m),{m,q,points:lineupPoints(t,q.a,q.b,...m.result)});
  }
  const rows=[...results.values()];
  const audited=new Map((auditLedger||[]).filter(v=>Number.isFinite(v.generated)&&Number.isFinite(v.kickoff)&&v.generated<v.kickoff).map(v=>[v.match,v]));
  const paired=rows.map(({m,q,points})=>{
    const f=audited.get(lineupKey(m))?.forecasts?.[t];
    return {f,points,result:m.result};
  });
  const archived=rows.filter(v=>v.q.kind==='archived');
  return {rows, archived:archived.length, total:rows.reduce((n,v)=>n+v.points,0),
    compare:(models)=>models.map(key=>{
      const same=paired.filter(v=>v.f?.[key]&&pickValid([v.f[key].a,v.f[key].b]));
      return {key, matches:same.length,
        lineup:same.reduce((n,v)=>n+v.points,0),
        baseline:same.reduce((n,v)=>n+lineupPoints(t,v.f[key].a,v.f[key].b,...v.result),0)};
    })};
}
