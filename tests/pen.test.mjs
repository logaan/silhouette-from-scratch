import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parse} from 'yaml';
import {parseDXF,compileJob,OPTIMISATIONS} from '@cut-and-crease/dxf';
import {DryRunCameo} from '@cut-and-crease/silhouette';
test('every material preset runs generated pen and blade phases in simulation',async()=>{
 const drawing=parseDXF(await fs.readFile('test-files/colour-protocol-test-70mm.dxf','utf8'));
 for(const file of await fs.readdir('apps/web/materials')){
  const preset=parse(await fs.readFile(`apps/web/materials/${file}`,'utf8'));
  for(const order of ['crease-first','cut-first']){
   const job=compileJob(drawing,{mat:'12x12',sheetWidth:210,sheetHeight:297,x:10,y:10,rotation:0,order,blueTool:'pen',prepareTracking:true,optimisations:Object.fromEntries(OPTIMISATIONS.map(key=>[key,true]))},preset);
   const device=new DryRunCameo();await device.connect();device.batchLimit='tool';await device.run(job);
   const transmitted=device.log.filter(e=>e.direction==='simulation').flatMap(e=>e.commands);
   assert.deepEqual(transmitted,job.steps.flatMap(s=>s.commands));assert.equal(device.log.at(-1).type,'job-complete');
   const phases=device.log.filter(e=>e.type==='batch-start'&&['draw','cut'].includes(e.operation));
   assert.deepEqual(phases.map(e=>e.operation),order==='crease-first'?['draw','cut']:['cut','draw']);
   assert.equal(phases.find(e=>e.operation==='draw').indices.length,3*preset.pen.passes);device.disconnect();
  }
 }
});
