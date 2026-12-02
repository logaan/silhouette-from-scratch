import test from 'node:test';
import assert from 'node:assert/strict';
import {compileJob,prepareJobPreview,previewSegments,operationCount,exportDXF,parseDXF} from '@cut-and-crease/dxf';
const preset={name:'Test paper',cut:{tool:1,force:15,speed:5,depth:4,passes:1},crease:{tool:2,force:33,speed:5,passes:2},pen:{tool:2,force:1,speed:2,passes:1}};
const drawing={paths:[{operation:'crease',points:[[0,0],[10,0]]},{operation:'crease',points:[[20,0],[30,0]]},{operation:'cut',points:[[10,0],[20,0]]},{operation:'ignored',points:[[0,10],[30,10]]}],counts:{ignored:1}};
const options={mat:'12x12',sheetWidth:210,sheetHeight:297,x:10,y:10,rotation:0,order:'crease-first',blueTool:'pen',optimisations:{join:true,reorder:true,collinear:true,reversePasses:true,creaseBridges:true,continuousCreases:true,batching:true}};
test('pen setup uses the observed holder-2 sequence while the AutoBlade remains independent',()=>{
 const job=compileJob(drawing,options,preset),setup=job.steps.find(s=>s.label==='Set pen tool');
 assert.deepEqual(setup.commands,['J2','FX1,2','TJ0','!2,2','APS0','FC0,1,2','FE0,2','FF0,0,2','FF0,0,2','FX1,2','TJ1','BZK1','FC0,1,2','FY1']);
 assert.deepEqual(job.operations.map(o=>[o.operation,o.tool,o.force,o.speed]),[['draw',2,1,2],['cut',1,15,5]]);
 assert(job.steps.find(s=>s.label==='Set cut tool').commands.includes('TF4,1'));
 assert.equal(job.paths.length,3);assert.equal(job.ignored,1);
});
test('pen never adds crease bridges or continuous ink strokes across repeat passes',()=>{
 const job=compileJob(drawing,options,{...preset,pen:{...preset.pen,passes:2}}),steps=job.steps.filter(s=>s.label.startsWith('Draw '));
 assert.equal(job.bridges.length,0);assert.equal(job.operations[0].continuousPasses,false);assert.equal(steps.length,4);assert.equal(operationCount(job),5);
 for(const step of steps){assert(step.commands[0].startsWith('M'));assert.equal(step.bridgeCommands.length,0);}
 assert.equal(steps[0].commands.at(-1).slice(1),steps[1].commands[0].slice(1));
 const segments=previewSegments(job).filter(s=>!s.travel&&s.label.startsWith('Draw '));
 assert.equal(segments.length,4);assert(segments.every(s=>s.operation==='crease'&&!s.bridge));
 const exported=parseDXF(exportDXF(job));assert.equal(exported.counts.cut,1);assert.equal(exported.counts.crease,2);
});
test('pen-only drawings omit blade setup and both operation orders retain the correct tools',()=>{
 const blue={...drawing,paths:drawing.paths.filter(p=>p.operation==='crease')};
 const job=compileJob(blue,options,preset);assert.deepEqual(job.operations.map(o=>o.operation),['draw']);assert(!job.steps.flatMap(s=>s.commands).some(c=>c.startsWith('TF')));
 assert.deepEqual(compileJob(drawing,{...options,order:'cut-first'},preset).operations.map(o=>o.operation),['cut','draw']);
});
test('legacy presets still crease by default and invalid pen selections fail before transmission',()=>{
 const {pen,...legacy}=preset;
 const job=compileJob(drawing,{...options,blueTool:undefined},legacy);assert.equal(job.operations[0].operation,'crease');assert(!job.steps.flatMap(s=>s.commands).includes('BZK1'));
 assert.throws(()=>compileJob(drawing,options,legacy),/Missing pen settings/);
 assert.throws(()=>compileJob(drawing,{...options,blueTool:'unknown'},preset),/Invalid blue-path tool/);
 for(const invalid of [{tool:1},{force:0},{speed:31},{passes:1.5}])assert.throws(()=>compileJob(drawing,options,{...preset,pen:{...pen,...invalid}}));
});

test('preview counts the selected pen passes before optimisation',()=>{
 const preview=prepareJobPreview(drawing,options,preset);
 assert.equal(preview.originalOperationCount,3);
 assert.deepEqual(preview.segments,previewSegments(preview.runnableJob));
});
