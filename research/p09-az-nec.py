"""P09. Only build a local source snapshot. No remote IO or credentials."""
from pathlib import Path
import hashlib
def verified(name, digest):
    b=Path(name).read_bytes()
    if hashlib.sha256(b).hexdigest()!=digest:raise SystemExit('unexpected source '+name)
    return b.decode('utf-8')
def emit(name,data):
    f=Path('offline',name)
    f.parent.mkdir(parents=True,exist_ok=True)
    with f.open('x',encoding='utf-8') as fp:
        fp.write(data)
Path('offline/input').mkdir(parents=True)
# Only attach is required from the publisher. Never stage the network or publication code.
original=verified('lineup-model.mjs','2131dd4af9c53969e219fdc6138528f21d3b8a25f058066d1a15cd20e1eb1390')
emit('main/lineup-model.mjs',original)
candidate=original
emit('candidate/lineup-model.mjs',candidate)
original=verified('seven-ranking.mjs','93eeb56422a0680d4be81870a690812e2b5f9db5a47c58b9c58a1fce41ac746b')
emit('main/seven-ranking.mjs',original)
candidate=original
emit('candidate/seven-ranking.mjs',candidate)
original=verified('scripts/seven-keeper.mjs','60499923b967e259d38f9c998a523bbb6eb3888f6e75f7621ccd6bd1a56c6291')
emit('main/scripts/seven-keeper.mjs',original)
candidate=original
candidate=candidate.replace('// Model 5 only. A derived zero never replaces a measurement in the player cache.\n','// Models 5 and 7, team-level history only. A derived zero never replaces a measurement in the player cache.\n',1)
if hashlib.sha256(candidate.encode()).hexdigest()!='4f38cbe7e172c9d3ff9b23ab56e9d2bd7c25c28b03e1326161b55284537d35d7':raise SystemExit('candidate mismatch')
emit('candidate/scripts/seven-keeper.mjs',candidate)
original=verified('scripts/protected-data.mjs','14fdccf0625fa241b4654baae9fd46def471cd3f666100e55437369bd3569b87')
emit('main/scripts/protected-data.mjs',original)
candidate=original
emit('candidate/scripts/protected-data.mjs',candidate)
original=verified('scripts/seven-publish.mjs','e4fd8145e5ac5b742bc46e5aebad2af669bc12b1c71b89edeaf845f0feeb6047')
start=original.index('export function attach')
original="import {zeroEvidence} from './seven-keeper.mjs'\n"+original[start:original.index('\n}',start)+2]+'\n'
emit('main/scripts/seven-publish.mjs',original)
candidate=original
emit('candidate/scripts/seven-publish.mjs',candidate)
original=verified('seven-core.mjs','f1003c2d17d913cb605e89a3fe8f6df7cc062ad0d9198ab30ced8f1d4f5d489b')
emit('main/seven-core.mjs',original)
candidate=original
candidate=candidate.replace('    add(7,t.map((p,i)=>strength[i]+p.atk-p.normal+strength[i]*(t[1-i].def-t[1-i].normalDef)-(t[1-i].stop-t[1-i].normalKeeper)))\n','    add(7,t.map((p,i)=>strength[i]+p.atk-p.normal+strength[i]*(t[1-i].def-t[1-i].normalDef)-(t[1-i].stop-t[1-i].normalKeeper)))\n   if(out.rates[7])out.keeper7=items.map(v=>v.filter(({r,i})=>verifiedKeeperZero(r,i)).length)\n',1)
candidate=candidate.replace("  normal:typical('atk')==null?null:10*typical('atk'),normalDef:typical('def'),normalKeeper:keeper(items),\n","  normal:typical('atk')==null?null:10*typical('atk'),normalDef:typical('def'),normalKeeper:keeper(items,verifiedKeeperZero),\n",1)
candidate=candidate.replace(" const stats=a.map(v=>[values(v,'g'),values(v,'x'),values(v,'ot'),keeper(v,true)])\n"," const stats=a.map(v=>[values(v,'g'),values(v,'x'),values(v,'ot'),keeper(v,inferZero)])\n",1)
candidate=candidate.replace('function keeper(items,model5=false){\n const kp=items.map(({r,i})=>model5&&inferZero(r,i)?0:r.keepers?.[i])\n',"export function verifiedKeeperZero(r,i){\n const z=r.zero5?.[i]\n return inferZero(r,i)&&z.rule==='full-match-zero-1'&&!!z.player&&Number.isSafeInteger(z.at)&&z.at>r.t&&\n  /^[a-f0-9]{64}$/.test(z.hash)&&r.players?.some(p=>p[0]===z.player&&p[1]===(i?r.a:r.h)&&p[2]===90&&p[6]==null)\n}\nfunction keeper(items,accept){\n const kp=items.map(({r,i})=>accept(r,i)?0:r.keepers?.[i])\n",1)
candidate=candidate.replace('// The lineup model uses the original keeper series, without the model 5 exception.\n','// Verified full-match zeros are allowed for team-level keeper history only (models 5 and 7). Individual player profiles remain unchanged.\n',1)
if hashlib.sha256(candidate.encode()).hexdigest()!='6efd45d2c372fbb868a852f5d50582d1d793e0b082ab38583ebdde5cfde59f57':raise SystemExit('candidate mismatch')
emit('candidate/seven-core.mjs',candidate)
emit('checks/availability.mjs',r'''// Diagnostic only, after validating original snapshot binding. No data replacement.
import {context,codes,size} from '../main/seven-core.mjs'
export function inspectProfiles(rows,teams,fixture,xi){
 const tally={short:0,unavailableRows:0,noAppearance:0,missingPlayerXG:0,missingTeamXG:0,
              onlyRecordedZeroShots:0,positiveShots:0,unknownShots:0,missingCurrentKeeper:0,
              historicalProof:0,unprovedHistory:0}
 for(const code of codes){
  const ctx=context(rows,code,teams)
  const flags=new Set()
  for(const [i,team] of [fixture.home,fixture.away].entries()){
   const items=ctx.sets.get(ctx.lookup(team,i))??[]
   if(items.length<size(code))flags.add('short')
   if(items.some(({r})=>!r.players))flags.add('unavailableRows')
   const apps=id=>items.flatMap(({r})=>(r.players??[]).filter(p=>p[0]===id&&p[1]===team&&p[2]>0))
   if(!apps(xi[i][0]).some(p=>Number.isFinite(p[6])))flags.add('missingCurrentKeeper')
   if(items.some(({r,i})=>r.zero5?.[i]))flags.add('historicalProof')
   if(items.some(({r,i})=>!Number.isFinite(r.keepers?.[i])&&!r.zero5?.[i]))flags.add('unprovedHistory')
   if(items.some(({r})=>!r.x?.every(Number.isFinite)))flags.add('missingTeamXG')
   for(const id of xi[i].slice(1)){
    const lines=apps(id)
    if(!lines.length){flags.add('noAppearance');continue}
    if(lines.some(p=>Number.isFinite(p[3])))continue
    flags.add('missingPlayerXG')
    if(lines.every(p=>p[7]===0))flags.add('onlyRecordedZeroShots')
    else if(lines.some(p=>Number.isFinite(p[7])&&p[7]>0))flags.add('positiveShots')
    else flags.add('unknownShots')
   }
  }
  for(const f of flags)tally[f]++
 }
 return tally
}
''')
emit('checks/compare.mjs',r'''import {inspectProfiles} from './availability.mjs'
// Read-only comparator. Invoked with in-memory data only. Never writes, fetches or logs payloads.
import {createHash} from 'node:crypto'
import * as A from '../main/seven-core.mjs'
import * as B from '../candidate/seven-core.mjs'
import {attach as attachA} from '../main/scripts/seven-publish.mjs'
import {attach as attachB} from '../candidate/scripts/seven-publish.mjs'
import {lock,countLocks} from '../candidate/seven-ranking.mjs'
export const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const good=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const requireOk=(condition,tag)=>{if(!condition)throw Error(tag)}
export function compare(bundle,cache,game,anchor,teamCount){
 const beginning=digest([bundle,game,cache])
 const q=lock(game,anchor)
 requireOk(q&&game.status==='not_started'&&!game.result&&!game.void,'anchor')
 const {base,evidence}=bundle
 const items=evidence.filter(x=>x.input===q.input&&x.details.fixture.id===game.id)
 requireOk(items.length===1,'identity')
 const {details,locks,input}=items[0],{fixture,audit,sheet,market}=details
 requireOk(digest(base)===details.batchHash&&digest(details)===input&&same(locks,game.locked),'binding')
 requireOk(base.league==='nl'&&base.version===A.version&&A.version===B.version&&base.rule5==='full-match-zero-1','revision')
 requireOk(['id','t','home','away','h','a'].every(k=>fixture[k]===game[k]),'fixture')
 const actual=game.xiChecks.find(a=>a.run===audit.run&&a.added.includes(anchor))
 requireOk(audit.status==='ok'&&actual?.status==='ok'&&audit.at===actual.at&&same(actual.checks,audit.checks)&&audit.checks.length===2,'XI')
 const [one,two]=audit.checks
 requireOk(one.at<two.at&&two.at===sheet.at&&two.at<=audit.at&&audit.at<=q.at&&one.at>=game.t-35*60000&&q.at<game.t,'XI-clock')
 requireOk(audit.checks.every((c,i)=>good(c.hash)&&sheet.hashes[i]===c.hash&&c.status==='ok'&&
   c.sides.length===2&&c.sides.every(s=>s.confirmed===true&&s.n===11&&s.keepers===1&&[null,'','standard'].includes(s.label))),'XI-check')
 requireOk(sheet.xi.length===2&&sheet.xi.every(s=>s.length===11&&s.every(Boolean))&&new Set(sheet.xi.flat()).size===22,'XI-distinct')
 const times=[sheet.at]
 const source=(t,h)=>{requireOk(Number.isSafeInteger(t)&&t>0&&t<=q.source&&good(h),'as-of');times.push(t)}
 for(const o of base.observed)source(o.at,o.hash)
 if(market){requireOk(market.at>0&&market.at<=q.source&&market.date===game.t,'odds-time');times.push(market.at)}
 requireOk(base.data.length===base.inputs.length&&new Set(base.data.map(x=>x.id)).size===base.data.length,'history-count')
 let proofs=0
 const clean=base.data.map((r,j)=>{
  const {id,t,h,a,g,year}=r,d=cache[id]
  requireOk(id!==game.id&&t<q.source&&t<game.t&&h!==a&&g.length===2,'history')
  const [key,st,sh,pt,ph]=base.inputs[j]
  requireOk(key===id,'snapshot-id')
  for(const [tm,hash,obs] of [[st,sh,d?.s],[pt,ph,d?.p]]){
   if(tm===null&&hash===null){requireOk(!obs,'unexpected-data');continue}
   requireOk(tm===obs?.at&&hash===obs?.hash,'snapshot')
   source(tm,hash)
  }
  for(const i of [0,1]){
   const z=r.zero5?.[i]
   if(!z)continue
   const side=d.xi5?.sides?.[i]
   requireOk(z.rule==='full-match-zero-1'&&z.minutes===90&&d.s.v[1-i][1]===0&&g[1-i]===0&&d.xi5?.at===z.at&&d.xi5?.hash===z.hash&&
     z.at>t&&side?.starter===z.player&&B.verifiedKeeperZero(r,i),'zero-proof')
   source(z.at,z.hash);proofs++
  }
  return {id,t,h,a,g,year}
 })
 requireOk(Math.max(...times)===q.source,'source-bound')
 const rowsA=attachA(clean,cache),rowsB=attachB(clean,cache)
 requireOk(same(rowsA,base.data)&&same(rowsA,rowsB),'raw-parity')
 const year=base.observed[0].season
 const teams=new Set(clean.filter(r=>r.year===year).flatMap(r=>[r.h,r.a]))
 requireOk(teams.size===teamCount&&teams.has(game.home)&&teams.has(game.away),'league-membership')
 const evaluate=(engine,rows)=>{
  const rates={}
  for(const c of engine.codes){
   const ctx=engine.context(rows,c,teams),out=engine.forecasts(ctx,game.home,game.away,sheet.xi,year)
   requireOk(same([...out.count,...out.prev],game.windows[c]),'window-parity')
   for(const [i,v] of Object.entries(out.rates))rates[i+c]=v
  }
  const r=engine.marketParams(market?.market)
  if(r)rates['8']=r
  return rates
 }
 const before=evaluate(A,rowsA),after=evaluate(B,rowsB)
 for(const k of A.keys){
  if(k[0]!=='7')requireOk(same(before[k],after[k]),'other-model')
  if(locks[k]?.input===input){
   requireOk(same(before[k],locks[k].r)&&locks[k].source===q.source,'baseline-parity')
   const v=A.choose(before[k]),w=B.choose(after[k])
   for(const choice of [v,w])requireOk(same(choice.best.slice(0,2),locks[k].b)&&same(choice.exact.slice(0,2),locks[k].e),'decision-parity')
  }
  if(!locks[k])requireOk(!before[k],'unexpected-baseline')
  if(before[k]&&k[0]==='7')requireOk(same(before[k],after[k]),'old-seven')
 }
 const count=rates=>Array.from({length:8},(_,i)=>Object.keys(rates).filter(k=>Number(k[0])===i+1).length)
 const profiles=inspectProfiles(rowsA,teams,fixture,sheet.xi)
 requireOk(beginning===digest([bundle,game,cache]),'mutation')
 return {before:count(before),after:count(after),proofs,profiles,existingLocks:countLocks(game),addedLocks:0}
}
''')
emit('checks/protected.mjs',r'''// Pure in-memory interface. No CLI, no credentials, no files, no Actions operations.
// The trusted operator must verify the downloaded archive digest before extracting nl.enc.
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {compare} from './compare.mjs'
const blocked=Object.freeze({status:'blocked'})
export function inspectBinding(feedBytes,metadata){
 if(metadata?.cacheKey!=='seven-history-v2-49126033285-1'||
    metadata.artifactId!=='16680998500'||metadata.entry!=='nl.enc'||
    metadata.verifiedArchiveSha256!=='a3b1fb0be56501c12f2f5a72bcd6a43df1b62f604dd636c7e7b3a515cd4d01fc'||
    metadata.commit!=='21d45de5a3ef53ebf737bc9de4fef036d4a5574f')return false
 const h=createHash('sha1').update('blob '+feedBytes.length+'\0').update(feedBytes).digest('hex')
 if(h!=='ccd897637013f33da4e717d058a39ccce3066c24')return false
 const game=JSON.parse(feedBytes).leagues.nl.games.find(g=>g.id==='m_1IbtoV')
 if(game.locked['6A15'].input!=='d625f4a5b8ec09979d3e18f7f1cdbfa73587dcc838b3b2e423294c119b4c1919')return false
 return true
}
export function decodeAndReview(proofBytes,cacheBytes,unseal,game,teamCount){
 try{
  const bundle=JSON.parse(gunzipSync(unseal(proofBytes,'seven-v2-proof')))
  const cache=JSON.parse(unseal(cacheBytes,'seven-v2-history'))
  return {status:'ok',...compare(bundle,cache,game,'6A15',teamCount)}
 }catch{return blocked}
}
export function reviewAZ(feedBytes,metadata,proofBytes,cacheBytes,unseal){
 try{
  if(!inspectBinding(feedBytes,metadata))return blocked
  const game=JSON.parse(feedBytes).leagues.nl.games.find(g=>g.id==='m_1IbtoV')
  return decodeAndReview(proofBytes,cacheBytes,unseal,game,18)
 }catch{return blocked}
}
''')
emit('checks/measure.mjs',r'''import {readFileSync} from 'node:fs'
import {unseal} from '../main/scripts/protected-data.mjs'
import {reviewAZ} from './protected.mjs'
import assert from 'node:assert/strict'
import net from 'node:net'
const meta={cacheKey:'seven-history-v2-49126033285-1',artifactId:'16680998500',entry:'nl.enc',
 verifiedArchiveSha256:'a3b1fb0be56501c12f2f5a72bcd6a43df1b62f604dd636c7e7b3a515cd4d01fc',
 commit:'21d45de5a3ef53ebf737bc9de4fef036d4a5574f'}
try{
 assert.equal(process.permission.has('fs.write'),false)
 assert.equal(process.permission.has('child'),false)
 assert.equal(process.permission.has('worker'),false)
 assert.equal(process.permission.has('fs.read','/etc/passwd'),false)
 assert.ok(Object.keys(process.env).every(k=>['TZ','LC_ALL','PITCHAPI_KEY'].includes(k)))
 await new Promise((ok,fail)=>{
  const s=new net.Socket()
  s.once('error',e=>e.code==='EPERM'?ok():fail())
  s.connect(1,'127.0.0.1',()=>{s.destroy();fail()})
 })
 if(process.argv[2]==='guard'){
  assert.ok(!process.env.PITCHAPI_KEY)
  console.log('P09 guards passed: no network, writes, child or worker')
 }else{
  assert.ok(process.env.PITCHAPI_KEY)
  const result=reviewAZ(readFileSync('input/feed'),meta,readFileSync('input/nl.enc'),readFileSync('input/cache.enc'),unseal)
  delete process.env.PITCHAPI_KEY
  if(result.status!=='ok')throw Error('blocked')
  assert.equal(result.existingLocks,42)
  assert.equal(result.addedLocks,0)
  assert.ok([result.before,result.after].every(v=>v.length===8&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=(i===7?1:8))))
  const numbers=[...Object.values(result.profiles),result.proofs]
  assert.ok(numbers.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=1000))
  console.log('P09 Historical only. Both XI, input, cache, source time, choices, direct zeros, lock immutability and parity passed.')
  console.log('P09 AZ-NEC 6A15 computed M1-M8 original',result.before.join(','),'candidate',result.after.join(','))
  console.log('P09 history confirmed zero team records',result.proofs,'existing 42/57, added 0, eligible false')
  console.log('P09 overlapping input gaps (8 windows)',JSON.stringify(result.profiles))
 }
}catch{
 delete process.env.PITCHAPI_KEY
 console.log('P09 blocked: no result released')
 process.exitCode=1
}
''')
emit('checks/isolate.py',r'''"""Linux, libseccomp.so.2, Node 24. Only stdout from a read-only child. No repo checkout credentials."""
import os,sys,ctypes as C,shutil,errno,pathlib
root=pathlib.Path(__file__).resolve().parent.parent
os.chdir(root)
node=shutil.which('node')
if not node or len(sys.argv)!=2 or sys.argv[1] not in ('guard','measure'):sys.exit('invalid invocation')
env={'TZ':'Europe/Amsterdam','LC_ALL':'C.UTF-8'}
if sys.argv[1]=='measure':
 if not os.environ.get('PITCHAPI_KEY'):sys.exit('missing local decryption permission')
 env['PITCHAPI_KEY']=os.environ['PITCHAPI_KEY']
lib=C.CDLL('libseccomp.so.2')
lib.seccomp_init.restype=C.c_void_p
ctx=C.c_void_p(lib.seccomp_init(0x7fff0000))
if not ctx:sys.exit('no filter')
for syscall in 'socket connect bind listen accept accept4 sendto sendmsg sendmmsg'.split():
 nr=lib.seccomp_syscall_resolve_name(syscall.encode())
 if nr>=0 and lib.seccomp_rule_add(ctx,0x50000|errno.EPERM,nr,0):sys.exit('filter failed')
if lib.seccomp_load(ctx):sys.exit('unable to disable network')
args=[node,'--permission']+['--allow-fs-read='+str(root/p) for p in ['main','candidate','input','checks']]
os.execve(node,args+['checks/measure.mjs',sys.argv[1]],env)
''')
