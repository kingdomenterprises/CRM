import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';

test('staff management UI and navigation restricted to verified owner and administrators',async()=>{
  const script=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
  const handlers={};
  const ctx=createContext({location:{pathname:'/sales'},document:{querySelector:()=>({}),addEventListener:(name,fn)=>{handlers[name]=fn}},console});
  runInContext(script,ctx);
  const setRole=(role,isStaff,isGuest)=>runInContext('live={...base,role:'+JSON.stringify(role)+'};dataset=live;sales='+isStaff+';guest='+isGuest+';',ctx);
  for(const role of ['manager','administrator']){
    setRole(role,false,false);
    assert.equal(runInContext('canManageStaff()',ctx),true);
    assert.match(runInContext('sidebar()',ctx),/Employees/);
    assert.match(runInContext('sidebar()',ctx),/Staff access/);
    assert.match(runInContext('employees()',ctx),/Add employee/);
  }
  for(const [role,isStaff,isGuest] of [['salesman',true,false],['telecaller',true,false],['unknown',false,false],['manager',false,true],[null,false,false]]){
    setRole(role,isStaff,isGuest);
    assert.equal(runInContext('canManageStaff()',ctx),false);
    assert.doesNotMatch(runInContext('sidebar()',ctx),/Employees|Staff access/);
    assert.equal(runInContext('employees()',ctx),'');
    assert.equal(runInContext('portal()',ctx),'');
    for(const action of ['employees','add-employee','employee:test','sales','credentials:test','access:test','issue:test']){
      await handlers.click({target:{closest:()=>({dataset:{action}})}});
    }
  }
});
