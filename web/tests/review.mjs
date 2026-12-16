import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compute,extras} from '../src/lib/review-engine.ts'

test('empty day has no invented executions',()=>{
 assert.deepEqual(compute([], '2026-01-01'),{pulse:[],events:[],incomplete:false})
})
test('repeatable study comments remain separate from coaching',()=>{
 assert.deepEqual(extras({plays:JSON.stringify([['','A'],['','B']]),coach:'C'}).map(x=>x[1]),['A','B','C'])
})
// Private fixture: {fills: Fill[], day: string, expected: [symbol, status][]}
test('statement replay is idempotent and cutoff-aware',{skip:!process.env.REVIEW_FIXTURE},()=>{
 const {fills,day,expected}=JSON.parse(readFileSync(process.env.REVIEW_FIXTURE,'utf8'))
 const out=compute(fills,day)
 assert.deepEqual(compute([...fills,...fills],day),out)
 assert.deepEqual(out.pulse.map(l=>[l.symbol,l.status]),expected)
 const sell=fills.find(f=>f.qty<0)
 if(sell && sell.stamp.slice(0,10)<day){
 const orphan=compute([{...sell,closing:true}],day)
 assert.equal(orphan.incomplete,true)
 assert.equal(orphan.pulse.length,0)
 }
})

