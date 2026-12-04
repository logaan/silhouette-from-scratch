import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDXF,compileJob,prepareJobPreview,exportDXF,previewSegments,BLACK} from '@cut-and-crease/dxf';
const wrap=(entities,tables='',blocks='')=>`0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n${tables}${blocks}0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;
const line=(handle,tags='')=>`0\nLINE\n5\n${handle}\n${tags}10\n0\n20\n0\n11\n10\n21\n10\n`;
const layers=(colour)=>`0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n1\n0\nLAYER\n5\n10\n2\nMARK\n70\n0\n62\n7\n${colour}0\nENDTAB\n0\nENDSEC\n`;
const preset={name:'Paper',cut:{tool:1,depth:4,force:15,speed:5,passes:1},crease:{tool:2,force:22,speed:5,passes:2},pen:{tool:2,force:1,speed:2,passes:2}};
const options={mat:'12x12',sheetWidth:210,sheetHeight:297,x:10,y:10,order:'crease-first',optimisations:{join:true,reorder:true,collinear:true,reversePasses:true,creaseBridges:true,continuousCreases:true,batching:true}};
test('black true colour and indexed black/white draw, while white and near-black remain ignored',()=>{
 const drawing=parseDXF(wrap(line('A','62\n1\n420\n0\n')+line('B','62\n7\n')+line('C','62\n7\n420\n16777215\n')+line('D','62\n7\n420\n1\n')));
 assert.equal(BLACK,0);assert.deepEqual(drawing.counts,{cut:0,crease:0,draw:2,ignored:2});
});
test('ByLayer and ByBlock resolve indexed black and honour explicit true-colour overrides',()=>{
 for(const extra of ['', '420\n0\n']){
  const drawing=parseDXF(wrap(line('A','8\nMARK\n62\n256\n'),layers(extra)));assert.equal(drawing.counts.draw,1);
 }
 const explicit=parseDXF(wrap(line('A','8\nMARK\n62\n256\n')+line('B','62\n7\n'),layers('420\n16777215\n')));assert.deepEqual(explicit.counts,{cut:0,crease:0,draw:1,ignored:1});
 const block=`0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nLETTER\n10\n0\n20\n0\n${line('B','62\n0\n')}0\nENDBLK\n0\nENDSEC\n`;
 const insert='0\nINSERT\n5\nA\n2\nLETTER\n8\nMARK\n62\n256\n10\n0\n20\n0\n';
 assert.equal(parseDXF(wrap(insert,layers(''),block)).counts.draw,1);
});
test('black pen geometry runs before red cuts by default, with separate lifted passes and black export',()=>{
 const drawing=parseDXF(wrap(line('A','62\n7\n')+line('B','62\n1\n'))),job=compileJob(drawing,options,preset);
 assert.deepEqual(job.operations.map(o=>[o.operation,o.tool]),[['draw',2],['cut',1]]);assert.equal(job.bridges.length,0);
 const draws=job.steps.filter(s=>s.sourceOperation==='draw');assert.equal(draws.length,2);assert(draws.every(s=>s.commands[0].startsWith('M')&&!s.bridgeCommands.length));
 assert(previewSegments(job).filter(s=>s.label.startsWith('Draw ')).every(s=>s.operation==='draw'));
 assert.deepEqual(parseDXF(exportDXF(job)).counts,{cut:1,crease:0,draw:1,ignored:0});
 assert.deepEqual(prepareJobPreview(drawing,options,preset).runnableJob,job);
 assert.deepEqual(compileJob(drawing,{...options,order:'cut-first'},preset).operations.map(o=>o.operation),['cut','draw']);
});
test('operation selection excludes pen motion and holder conflicts before setup',()=>{
 const drawing=parseDXF(wrap(line('A','62\n7\n')+line('B','62\n1\n')+line('C','62\n5\n')));
 assert.throws(()=>compileJob(drawing,options,preset),/both need holder 2/);
 const cut=compileJob(drawing,{...options,enabledOperations:['cut']},preset);assert(!cut.steps.flatMap(s=>s.commands).includes('J2'));
 const pen=compileJob(drawing,{...options,enabledOperations:['draw']},preset);assert(!pen.steps.flatMap(s=>s.commands).some(s=>s.startsWith('TF')));
 const both=compileJob(drawing,{...options,blueTool:'pen'},preset);assert(both.operations.filter(o=>o.operation!=='cut').every(o=>o.operation==='draw'));
 const {pen:unused,...legacy}=preset;assert.throws(()=>compileJob(drawing,{...options,enabledOperations:['draw']},legacy),/Missing pen settings/);
});
test('unsupported black text is rejected and hidden black paths never become pen operations',()=>{
 assert.throws(()=>parseDXF(wrap('0\nTEXT\n5\nA\n62\n7\n10\n0\n20\n0\n40\n10\n1\nHello\n')),/unsupported/i);
 const drawing=parseDXF(wrap(line('A','62\n7\n60\n1\n')+line('B','62\n1\n')));assert.equal(drawing.counts.draw,0);assert.equal(drawing.counts.ignored,1);
});
