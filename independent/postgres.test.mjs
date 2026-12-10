import test from 'node:test';
import assert from 'node:assert/strict';
import {translate,adapter} from './postgres.mjs';
test('quotes case-sensitive identifiers and binds parameters',()=>{
  assert.deepEqual(translate("SELECT employeeId,followUp FROM leads WHERE owner=? ORDER BY name COLLATE NOCASE"),{text:'SELECT "employeeId","followUp" FROM leads WHERE owner=$1 ORDER BY lower(name)',count:1});
});
test('preserves SQL string literals',()=>{
  assert.deepEqual(translate("SELECT 'employeeId?','it''s' FROM financeDocuments WHERE requestId=?"),{text:`SELECT 'employeeId?','it''s' FROM "financeDocuments" WHERE "requestId"=$1`,count:1});
});
test('returns numeric finance totals and rejects extra parameters',async()=>{
  const db=adapter(async (q,p)=>{assert.equal(q,'SELECT "totalPaise" FROM "financeDocuments" WHERE owner=$1');assert.deepEqual(p,['a']);return [{totalPaise:'1200'}];});
  assert.deepEqual(await db.prepare('SELECT totalPaise FROM financeDocuments WHERE owner=?').bind('a').first(),{totalPaise:1200});
  assert.throws(()=>db.prepare('SELECT ?').bind('a','b'));
});
