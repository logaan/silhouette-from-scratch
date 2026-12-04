import assert from 'node:assert/strict';
import test from 'node:test';
import {compileJob, stepsFromOperation, exportDXF, parseDXF, prepareJobPreview} from '@cut-and-crease/dxf';

const drawing = {
  counts: {cut: 1, crease: 1, ignored: 0},
  paths: [
    {operation: 'cut', points: [[5, 5], [15, 5]]},
    {operation: 'crease', points: [[0, 0], [300, 0], [300, 300], [0, 300], [0, 0]]}
  ]
};
const options = {mat: '12x12', sheetWidth: 300, sheetHeight: 300, x: 0, y: 0, order: 'crease-first', optimise: true, creaseBridges: true};
const preset = {
  cut: {tool: 1, depth: 4, force: 15, speed: 30, passes: 1},
  crease: {tool: 2, force: 10, speed: 10, passes: 2},
  pen: {tool: 2, force: 1, speed: 5, passes: 1}
};

test('cut-only skips the blue border before checking margins and keeps the red path in place', () => {
  assert.equal(prepareJobPreview(drawing, options, preset).runnableJob, null);
  const preview = prepareJobPreview(drawing, {...options, enabledOperations: ['cut']}, preset);
  const job = preview.runnableJob;
  assert.deepEqual(job.paths, [drawing.paths[0]]);
  assert.deepEqual(job.operations.map(op => op.operation), ['cut']);
  assert.deepEqual(job.bridges, []);
  assert.equal(preview.originalOperationCount, 1);
  assert(preview.segments.filter(s => !s.travel).every(s => s.operation === 'cut'));
  assert(!job.steps.flatMap(s => s.commands).includes('J2'));
  assert.deepEqual(parseDXF(exportDXF(job)).counts, {cut: 1, crease: 0, draw: 0, ignored: 0});
});

test('disabling cuts omits the blade and red crease connections with either blue tool', () => {
  const mixed = {counts: {ignored: 0}, paths: [
    {operation: 'crease', points: [[0, 0], [5, 0]]},
    {operation: 'cut', points: [[5, 0], [10, 0]]},
    {operation: 'crease', points: [[10, 0], [15, 0]]}
  ]};
  for (const blueTool of ['emboss', 'pen']) {
    const job = compileJob(mixed, {...options, x: 5, y: 5, blueTool, enabledOperations: ['crease']}, preset);
    assert.deepEqual(job.operations.map(op => op.operation), [blueTool === 'pen' ? 'draw' : 'crease']);
    assert.deepEqual(job.bridges, []);
    assert.equal(job.paths.length, 2);
    assert(job.paths.every(p => p.operation === 'crease'));
    assert(!job.steps.flatMap(s => s.commands).some(c => c.startsWith('TF')));
  }
});

test('an empty selection cannot compile a job or schedule tracking movement', () => {
  for (const build of [compileJob, prepareJobPreview]) {
    assert.throws(() => build(drawing, {...options, prepareTracking: true, enabledOperations: []}, preset), /Select at least one operation/);
  }
});

test('a fresh partial run keeps mat preparation, the selected tool and the remaining path passes',()=>{
 const mixed={counts:{ignored:0},paths:[
  {operation:'crease',points:[[0,0],[5,0]]},{operation:'cut',points:[[5,0],[10,0]]}
 ]};
 for(const prepareTracking of [false,true]){
  const job=compileJob(mixed,{...options,x:5,y:5,prepareTracking},preset);
  const firstSetup=job.steps.findIndex(step=>step.toolSetup);
  for(const [start,step] of job.steps.entries()){
   if(!step.sourceOperation){assert.throws(()=>stepsFromOperation(job,start));continue;}
   const setup=job.steps.slice(0,start).findLast(s=>s.toolSetup);
   assert.deepEqual(stepsFromOperation(job,start),[...job.steps.slice(0,firstSetup),setup,...job.steps.slice(start)]);
  }
 }
});
