import assert from 'node:assert/strict'
import {standings,pointsFor} from '../seven-standings.mjs'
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

// A missing or estimated choice is absent, a genuine zero is a measured result.
const picks=(id,entries,result=[2,1])=>({...fixture,id,result,locked:Object.fromEntries(entries.map(([k,b])=>[k,{...locked[k],b}]))})
const a=picks('one',[['1A5',[2,1]],['2A5',[1,1]],['6A5',[2,1]]])
const b=picks('two',[['1A5',[1,0]],['2A5',[2,1]],['8',[1,2]]])
const c=picks('three',[['1A5',[2,1]],['6A5',[1,0]]])
const d=picks('four',[['2A5',[5,5]]],[7,6])
a.locked['6A5'].estimate={side:1,peers:3,position:'aanval'}
d.locked['1A5']={...locked['1A5'],at:t}
d.preview={'1A5':locked['1A5']}
const sample=[['nl',{games:[a,b,c,d,a,{...fixture,id:'later',status:'postponed'},
 {...fixture,id:'waiting',result:null},{...fixture,id:'void',void:true}]}]]
const before=JSON.stringify(sample)
assert.deepEqual(standings(pools,'b','general',[],now),results(pools,'b',now))
assert.equal(standings(sample,'b','general',[],now).rows.length,0)
const paired=standings(sample,'b','models',['1A5','2A5'],now)
assert.deepEqual(paired.common.map(g=>g.id),['one','two'])
assert.deepEqual(paired.rows.map(r=>[r.k,r.pts,r.n,r.per,r.exact,r.draws]),[['1A5',16,2,8,1,0],['2A5',10,2,5,1,1]])
assert.equal(paired.withoutBest,-4)
assert.equal(standings(sample,'e','models',['2A5','1A5'],now).rows[0].pts,0)
assert.equal(standings(sample,'b','models',['1A5','1A5'],now).rows.length,0)
assert.equal(standings(sample,'b','models',['1A5','6A5','8'],now).rows.length,0)
assert.equal(standings(sample,'b','models',['1A5','2A5','8'],now).common.length,1)
const individual=standings(sample,'b','individual',[],now)
assert.equal(individual.all.length,4)
assert.equal(individual.rows.length,4)
assert.equal(individual.missing.length,53)
assert.deepEqual(individual.rows.map(r=>[r.k,r.n,r.pts]),[['1A5',3,26],['2A5',3,20],['6A5',1,6],['8',1,0]])
assert.equal(pointsFor(a,'6A5','b',now),null)
assert.equal(pointsFor(d,'1A5','b',now),null)
assert.equal(pointsFor(a,'2A5','b',now),0)
assert.equal(pointsFor(d,'2A5','b',now),10)
assert.equal(pointsFor({...c,xiChecks:[]},'6A5','b',now),null)
assert.equal(standings([],'b','individual',[],now).rows.length,0)
assert.equal(JSON.stringify(sample),before)
console.log('Three rankings passed: strict parity, intersection, independent coverage, missing vs zero, no mutations')
