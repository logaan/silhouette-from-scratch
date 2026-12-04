import test from 'node:test';import assert from 'node:assert/strict';import {CameoBluetooth} from '@cut-and-crease/silhouette';
test('larger acknowledged writes preserve bytes and wait for each acknowledgement',async()=>{const c=new CameoBluetooth();c.device={gatt:{connected:true}};const writes=[];let pending=false;c.write={writeValueWithResponse:async b=>{assert.equal(pending,false);pending=true;await new Promise(resolve=>setImmediate(resolve));writes.push([...b]);pending=false;}};const data=Uint8Array.from({length:203},(_,i)=>i%256);await c.send(data);assert.deepEqual(writes.map(w=>w.length),[94,94,15]);assert.deepEqual(writes.flat(),[...data]);});
test('uncertain failed writes are never retried',async()=>{const c=new CameoBluetooth();c.device={gatt:{connected:true}};let attempts=0;c.write={writeValueWithResponse:async()=>{attempts++;throw Error('GATT error');}};await assert.rejects(c.send(new Uint8Array(203)),/GATT/);assert.equal(attempts,1);});
test('stop prevents further writes',async()=>{const c=new CameoBluetooth();c.device={gatt:{connected:true}};let attempts=0;c.write={writeValueWithResponse:async()=>{attempts++;c.stop();}};await assert.rejects(c.send(new Uint8Array(203)),/stopped/);assert.equal(attempts,1);});
test('only read notifications resolve responses, including split notifications',async()=>{const c=new CameoBluetooth();c.send=async()=>{c.receive(new Uint8Array([67,65]));c.receive(new Uint8Array([77,69,79,3]));};assert.equal(await c.query(new Uint8Array([1])),'CAMEO');});
test('unloaded mat refuses job before commands',async()=>{const c=new CameoBluetooth();c.connected=true;c.query=async()=> '2';let writes=0;c.send=async()=>writes++;await assert.rejects(c.run({steps:[{commands:['M0,0']}]}),/Load the mat/);assert.equal(writes,0);assert.equal(c.busy,false);});
test('job executes in order with readiness barriers and final progress',async()=>{const c=new CameoBluetooth();c.connected=true;const events=[];c.ready=async()=>events.push('ready');c.send=async bytes=>events.push(new TextDecoder().decode(bytes));await c.run({steps:[{label:'Crease',commands:['J2','M10,20'],wait:true},{label:'Cut',commands:['J1','M30,40'],wait:true}]},(progress,label,detail)=>{if(detail.phase==='complete')events.push('complete');});assert.deepEqual(events,['ready','J2\x03M10,20\x03','ready','J1\x03M30,40\x03','ready','complete']);assert.equal(c.busy,false);});
test('failed send skips subsequent tool operation and releases busy state',async()=>{const c=new CameoBluetooth();c.connected=true;c.ready=async()=>{};const commands=[];c.send=async b=>{commands.push([...b]);throw Error('write failed');};await assert.rejects(c.run({steps:[{label:'First',commands:['J2'],wait:true},{label:'Second',commands:['J1'],wait:true}]}),/write failed/);assert.equal(commands.length,1);assert.equal(c.busy,false);});
test('query timeout clears pending state',async()=>{const c=new CameoBluetooth();c.send=async()=>{};await assert.rejects(c.query(new Uint8Array([27,5]),5),/No response/);assert.equal(c.pending,null);});
test('reconnect uses previously authorised Cameo without showing a chooser',async()=>{
 const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator'),originalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const remembered={id:'saved',name:'CAMEO 5 ALPHA'};let connected;
 try{
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{bluetooth:{getDevices:async()=>[remembered],requestDevice:()=>{throw Error('Unexpected chooser');}}}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>remembered.id}});
  const device=new CameoBluetooth();device.connect=async target=>{connected=target;};
  assert.equal(await device.reconnect(),true);assert.equal(connected,remembered);
  navigator.bluetooth.getDevices=undefined;assert.equal(await device.reconnect(),false);
 }finally{if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;if(originalStorage)Object.defineProperty(globalThis,'localStorage',originalStorage);else delete globalThis.localStorage;}
});
test('operation completion is only reported after readiness and records timing',async()=>{
 const c=new CameoBluetooth();c.connected=true;let release,readyCalls=0;
 c.ready=async()=>{if(readyCalls++===1)await new Promise(resolve=>release=resolve);};c.send=async()=>{};
 const phases=[];const run=c.run({build:{commit:'test'},steps:[{label:'Cut 1/1 · pass 1/1',commands:['M0,0','D1,1'],wait:true}]},(p,label,detail)=>phases.push(detail.phase));
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(phases,['sending','waiting']);assert(!c.log.some(e=>e.type==='step-complete'));
 release();await run;assert.deepEqual(phases,['sending','waiting','completed','complete']);assert.equal(c.log[0].build.commit,'test');assert(c.log.find(e=>e.type==='step-complete').duration_ms>=0);assert.equal(c.log.at(-1).type,'job-complete');
});
test('failed operations remain unconfirmed and are recorded with their index',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.ready=async()=>{};c.send=async()=>{throw Error('lost connection');};const phases=[];
 await assert.rejects(c.run({steps:[{label:'Cut',commands:['M0,0'],wait:true}]},(p,label,d)=>phases.push(d.phase)),/lost connection/);
 assert.deepEqual(phases,['sending','failed']);assert.equal(c.log.at(-1).type,'job-failed');assert.equal(c.log.at(-1).stepIndex,0);assert(!c.log.some(e=>e.type==='step-complete'));
});
test('pause finishes the current step and resumes remaining steps once after checking readiness',async()=>{
 const c=new CameoBluetooth();c.connected=true;const writes=[];let checks=0;
 c.ready=async()=>{checks++;};c.send=async bytes=>writes.push(new TextDecoder().decode(bytes));
 let paused;const reached=new Promise(resolve=>paused=resolve);
 const running=c.run({steps:[{label:'Cut 1',commands:['M0,0','D1,1'],wait:true},{label:'Cut 2',commands:['M2,2','D3,3'],wait:true}]},(p,label,d)=>{
  if(d.phase==='sending'&&d.stepIndex===0)c.pause();
  if(d.phase==='paused')paused();
 });
 await reached;assert.equal(writes.length,1);assert.equal(checks,2);assert(c.busy);
 c.resume();await running;assert.equal(writes.length,2);assert.equal(checks,4);
 assert.deepEqual(c.log.filter(e=>['sending-paused','sending-resumed'].includes(e.type)).map(e=>e.type),['sending-paused','sending-resumed']);
});
test('disconnect during a pause fails the job and cannot send remaining steps',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.ready=async()=>{};let writes=0;c.send=async()=>writes++;
 let paused;const reached=new Promise(resolve=>paused=resolve);
 const running=c.run({steps:[{label:'Cut 1',commands:['D1,1'],wait:true},{label:'Cut 2',commands:['D2,2'],wait:true}]},(p,label,d)=>{
  if(d.phase==='sending')c.pause();if(d.phase==='paused')paused();
 });
 const rejected=assert.rejects(running,/Connection closed/);await reached;c.disconnect();await rejected;c.resume();assert.equal(writes,1);assert.equal(c.busy,false);
});

test('status 3 holds a sent cut batch through an app pause without replay',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.simulated=true;c.batchLimit='tool';
 const statuses=['0','0','3','3','1','0','0','0','0','0','0'];
 c.query=async bytes=>{assert.deepEqual([...bytes],[27,5]);assert(statuses.length);return statuses.shift();};
 const ready=c.ready.bind(c);
 c.ready=(...args)=>{c.pollClock={wait:async()=>{},close(){}};return ready(...args);};
 const writes=[];
 c.send=async bytes=>writes.push(new TextDecoder().decode(bytes));
 const steps=['Cut 1','Cut 2','Return to origin'].map((label,i)=>({label,commands:['M'+i+',0'],wait:true}));
 let reached;
 const held=new Promise(resolve=>{reached=resolve;});
 const run=c.run({steps},(p,l,d)=>{
  if(d.phase==='waiting'&&d.outstanding.length===2&&c.log.every(e=>e.type!=='pause-requested'))c.pause();
  if(d.phase==='device-paused'){
   assert.deepEqual(d.outstanding,[0,1]);assert.equal(writes.length,2);
   assert(!c.log.some(e=>e.type==='step-complete'));assert(c.busy);
  }
  if(d.phase==='paused')reached();
 });
 await held;
 assert.deepEqual(writes,['M0,0\x03','M1,0\x03']);
 c.resume();await run;
 assert.deepEqual(writes,['M0,0\x03','M1,0\x03','M2,0\x03']);
 assert.equal(statuses.length,0);
 for(const type of ['pause-requested','device-paused','device-pause-cleared','resume-requested','job-complete'])
  assert.equal(c.log.filter(e=>e.type===type).length,1,type);
});

test('a long device pause suspends the readiness deadline and resets consecutive ready replies',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100});
 const c=new CameoBluetooth(),statuses=['0','3','3','0','0'],transitions=[];
 c.query=async()=>statuses.shift();
 c.pollClock={wait:async()=>{t.mock.timers.tick(statuses.length===3?10000:1);}};
 await c.ready(100,state=>transitions.push(state));
 assert.deepEqual(transitions,[true,false]);assert.deepEqual(statuses,[]);
});

test('paused preflight sends no job and loss of connection during a device pause stays terminal',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.simulated=true;c.query=async()=>'3';
 let writes=0;c.send=async()=>writes++;
 await assert.rejects(c.run({steps:[]}),/reports paused/);assert.equal(writes,0);
 const statuses=['0','0','3'];c.query=async()=>{if(statuses.length)return statuses.shift();throw Error('Cameo disconnected');};
 const job={steps:[{label:'Cut 1',commands:['D1,2'],wait:true},{label:'Cut 2',commands:['D1,3'],wait:true}]};
 await assert.rejects(c.run(job),/disconnected/);assert.equal(writes,1);
 assert(!c.log.some(e=>e.type==='step-complete'));
});

test('resuming from an earlier pen path restores its tool and repeats the suffix after the batch drains',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.batchLimit='tool';
 const writes=[];c.ready=async()=>{};c.send=async bytes=>writes.push(new TextDecoder().decode(bytes).slice(0,-1));
 const steps=[
  {label:'Prepare',commands:['INIT']},{label:'Set pen tool',toolSetup:true,commands:['J2']},
  {label:'Draw 1',commands:['M1,1'],sourceOperation:'draw'},{label:'Draw 2',commands:['M2,2'],sourceOperation:'draw'},
  {label:'Set cut tool',toolSetup:true,commands:['J1']},{label:'Cut 1',commands:['M3,3'],sourceOperation:'cut'},
  {label:'Return to origin',commands:['END']}
 ].map(step=>({...step,wait:true}));
 let passes=0;
 await c.run({steps},(p,label,d)=>{
  if(d.phase==='waiting'&&d.stepIndex===5&&passes===0){
   c.pause();assert.throws(()=>c.resume(3),/confirmed operation/);
  }
  if(d.phase==='paused'){
   assert.equal(d.nextStepIndex,6);
   for(const index of [-1,0,1,6,3.5])assert.throws(()=>c.resume(index),/confirmed operation/);
   passes++;c.resume(3);
  }
  if(d.phase==='resuming')assert.equal(d.completed,2);
 });
 assert.equal(passes,1);
 assert.deepEqual(writes,['INIT','J2','M1,1','M2,2','J1','M3,3','J2','M2,2','J1','M3,3','END']);
});

test('control pause during a write holds the next path until polled ready and explicitly resumed',async()=>{
 const c=new CameoBluetooth();c.connected=true;c.simulated=true;c.batchLimit='tool';
 const ready=c.ready.bind(c);
 c.ready=(...args)=>{c.pollClock={wait:async()=>{},close(){}};return ready(...args);};
 const statuses=['0','0','3','1','0','0','0','0','0','0'];
 const phases=[],writes=[];
 c.query=async()=>{
  const status=statuses.shift();
  if(status==='1')c.receiveControl(Uint8Array.of(49,3));
  assert.ok(status);return status;
 };
 c.send=async bytes=>{
  writes.push(new TextDecoder().decode(bytes));
  if(writes.length===1){
   c.receiveControl(Uint8Array.of(51,3));
   assert.equal(phases.at(-1),'device-paused');
   c.receiveControl(Uint8Array.of(51,3));
  }
 };
 const steps=['Cut 1','Cut 2'].map((label,i)=>({label,commands:['M'+i+',0'],wait:true}));
 await c.run({steps},(p,l,d)=>{
  phases.push(d.phase);
  if(d.phase==='paused'){
   assert.equal(writes.length,1);assert.equal(statuses.length,4);c.resume();
  }
 });
 assert.equal(phases.filter(p=>p==='device-paused').length,1);
 assert.equal(c.log.filter(e=>e.type==='device-pause-cleared').length,1);
 assert.deepEqual(writes,['M0,0\x03','M1,0\x03']);assert.equal(statuses.length,0);
});
