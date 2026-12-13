import assert from 'node:assert/strict'
import {keys} from '../seven-core.mjs'
import {eligible,results,countLocks,covered} from '../seven-ranking.mjs'
const t=Date.UTC(2026,1,1),now=t+300000,hash='1'.repeat(64)
const side={confirmed:true,n:11,keepers:1}
const check={status:'ok',hash,at:t-601000,sides:[side,side]}
const locked=Object.fromEntries(keys.map(k=>[k,{source:t-600000,at:t-599999,input:hash,b:[2,1],e:[1,1],r:k==='8'?[1.5,1.3,.4,.3,.3,.5]:[1.5,1.3]}]))
const xiChecks=[{status:'ok',added:keys.filter(k=>/^[67]/.test(k)),checks:[check,check]}]
const fixture={id:'full',status:'finished',result:[2,1],t,locked,xiChecks}
assert.ok(eligible(fixture,now))
assert.equal(countLocks(fixture),57)
const short=structuredClone(fixture)
short.id='short'
for(const k of keys){
 delete short.locked[k]
 assert.equal(eligible(short,now),false)
 assert.equal(covered(short),false)
 short.locked[k]=locked[k]
}
delete short.locked['8']
short.preview={'8':locked['8']}
assert.ok(!eligible(short,now))
assert.ok(!eligible({...fixture,xiChecks:[]},now))
assert.ok(eligible({...fixture,xiChecks:[...xiChecks,{status:'source'}]},now))
for(const update of [{void:true},{status:'postponed'},{status:'missing'},{result:[null,1]},{result:null},{status:'not_started'}])assert.ok(!eligible({...fixture,...update},now))
for(const update of [{at:t},{source:t},{source:null},{b:[2]},{e:null},{input:''},{r:[]}]){
 const locked2={...locked,'3A5':{...locked['3A5'],...update}}
 assert.ok(!eligible({...fixture,locked:locked2},now))
}
assert.ok(!eligible(fixture,t))
const pools=[['nl',{games:[short,fixture,fixture]}],['de',{games:[short,{...fixture,id:'B',result:[1,1]}]}]]
for(const method of ['b','e']){
 const {all,common,rows}=results(pools,method,now)
 assert.equal(all.length,4)
 assert.equal(common.length,2)
 assert.equal(rows.length,57)
 assert.ok(rows.every(q=>q.n===2&&q.pts===10&&q.per===5&&q.macro===5))
 const only=results([pools[0]],method,now)
 assert.ok(only.rows.every(q=>q.n===1&&q.pts===(method==='b'?10:0)))
 assert.equal(results([['nl',{games:[short]}]],method,now).rows.length,0)
}
console.log('Strict coverage passed for each missing model, both modes, separate and combined leagues, timing, XI and duplicates')
