import {DryRunCameo} from '@cut-and-crease/silhouette';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {parseDXF,positioned,bounds,RED,BLUE} from '@cut-and-crease/dxf';import {compileJob,prepareJobPreview,previewSegments} from '@cut-and-crease/dxf';import {parse} from 'yaml';
const example=fs.readFileSync('test-files/colour-protocol-test-70mm.dxf','utf8'),drawing=parseDXF(example);
const material=parse(fs.readFileSync('apps/web/materials/quill-100gsm-tracing-paper.yaml','utf8'));
const options={mat:'12x12',sheetWidth:210,sheetHeight:297,x:10,y:10,rotation:0,order:'crease-first'};
function tiny(entities,layers=''){return `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n${layers}0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;}
function line(handle,colour,more=''){return `0\nLINE\n5\n${handle}\n8\n0\n62\n${colour}\n${more}10\n0\n20\n0\n11\n10\n21\n10\n`;}
test('DXF fixture preserves full bounds and exact colours',()=>{assert.deepEqual(drawing.counts,{cut:3,crease:3,draw:0,ignored:3});assert.equal(drawing.width,70);assert.equal(drawing.height,70);});
test('true colour overrides indexed red; near red is ignored and black draws',()=>{const d=parseDXF(tiny(line('A',1,'420\n16711679\n')+line('B',5)+line('C',1,'420\n0\n')));assert.deepEqual(d.counts,{cut:0,crease:1,draw:1,ignored:1});});
test('layer true colour overrides layer ACI including nearly-blue',()=>{const layers='0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n1\n0\nLAYER\n2\n0\n70\n0\n62\n1\n420\n254\n0\nENDTAB\n0\nENDSEC\n';const d=parseDXF(tiny(line('A',256)+line('B',5),layers));assert.equal(d.counts.ignored,1);assert.equal(d.counts.crease,1);});
test('missing units requires an explicit choice',()=>{const text=example.replace(/\$INSUNITS\r?\n\s*70\r?\n\s*4/, '$INSUNITS\n70\n0');assert.throws(()=>parseDXF(text),/units/);assert.equal(parseDXF(text,'mm').width,70);});
test('compiler never outputs ignored geometry; tools and passes are distinct',()=>{const j=compileJob(drawing,options,material);assert.equal(j.paths.length,6);assert.deepEqual(j.operations.map(o=>[o.tool,o.passes]),[[2,2],[1,1]]);assert.equal(j.steps.filter(s=>s.label.startsWith('Crease ')).length,6);assert.equal(j.steps.filter(s=>s.label.startsWith('Cut ')).length,3);assert(j.steps.flatMap(s=>s.commands).includes('TF8,1'));assert(!j.steps.flatMap(s=>s.commands).includes('D1600,1600'));});
test('order changes without changing geometry',()=>{const a=compileJob(drawing,options,material),b=compileJob(drawing,{...options,order:'cut-first'},material);assert.deepEqual([...a.paths].sort((x,y)=>x.handle.localeCompare(y.handle)),[...b.paths].sort((x,y)=>x.handle.localeCompare(y.handle)));assert.deepEqual(b.operations.map(o=>o.tool),[1,2]);});
test('bounds reject oversize sheet, drawing, NaN and illegal presets',()=>{assert.throws(()=>compileJob(drawing,{...options,sheetHeight:420},material),/mat/);assert.throws(()=>compileJob(drawing,{...options,x:200},material),/edges/);assert.throws(()=>compileJob(drawing,{...options,x:NaN},material),/placement/);assert.throws(()=>compileJob(drawing,options,{...material,cut:{...material.cut,force:99}}),/force/);});
test('rotation preserves dimensions and wire coordinates stay inside sheet',()=>{const rotated=positioned(drawing,{...options,rotation:90});assert(Math.abs(bounds(rotated).width-70)<1e-6);const j=compileJob(drawing,{...options,rotation:90},material);for(const cmd of j.steps.flatMap(s=>s.commands).filter(c=>/^[MD]/.test(c))){const[y,x]=cmd.slice(1).split(',').map(Number);assert(x>=0&&x<=210*20);assert(y>=0&&y<=297*20);}});
test('bulge polylines are flattened instead of straightened',()=>{const d=parseDXF(tiny('0\nLWPOLYLINE\n5\nA\n62\n1\n90\n2\n70\n0\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n'));assert(d.paths[0].points.length>10);assert(d.height>4.9);});
test('unsupported red text fails instead of silently omitting',()=>{assert.throws(()=>parseDXF(tiny('0\nTEXT\n5\nA\n62\n1\n10\n0\n20\n0\n40\n10\n1\nHello\n')),/unsupported/i);});
test('generated paths round trip through commands with only 0.05 mm quantization',()=>{const j=compileJob(drawing,options,material);const actual=j.steps.filter(s=>s.label.startsWith('Cut ')).map(s=>s.commands.map(c=>{const[y,x]=c.slice(1).split(',').map(Number);return[x/20,y/20];}));const expected=j.paths.filter(p=>p.operation==='cut');assert.equal(actual.length,expected.length);for(let i=0;i<actual.length;i++)for(const p of actual[i])assert(expected[i].points.some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<0.036));});
function cubicSpline(handle,colour,controls,closed=false){
 const spans=(controls.length-1)/3;
 const knots=[0,0,0,0];
 for(let span=1;span<spans;span++)knots.push(span,span,span);
 knots.push(spans,spans,spans,spans);
 return ['0','SPLINE',5,handle,62,colour,70,closed?11:8,71,3,
  ...knots.flatMap(knot=>[40,knot]),...controls.flatMap(([x,y])=>[10,x,20,y])].join('\n')+'\n';
}
test('mixed CR and CRLF exports preserve cubic Bézier spans and exact colours',()=>{
 const controls=[[0,0],[0,10],[10,10],[10,0],[10,-10],[0,-10],[0,0]];
 const spline=cubicSpline('A',5,controls,true);
 const source=tiny(spline+line('B',1,'420\n15863053\n')).replaceAll('\n','\r').replace('A\r','A\r\n');
 const d=parseDXF(source);
 assert.deepEqual(d.counts,{cut:0,crease:1,draw:0,ignored:1});
 const points=d.paths[0].points;
 assert.deepEqual(points[0],points.at(-1));
 assert(points.length>8);
 assert(points.some(([x,y])=>x===5&&y===2.5));
 assert(points.some(([x,y])=>x===5&&y===17.5));
 for(const bad of [spline.replace('71\n3','71\n2'),spline.replace('40\n1','40\n0.5'),spline+'41\n0.5\n',spline+'30\n1\n']){
  assert.throws(()=>parseDXF(tiny(bad)),/Unsupported SPLINE/);
 }
});

test('edge geometry previews at its true placement and requires clearance to run',()=>{
 const edge={...options,x:200};
 const preview=prepareJobPreview(drawing,edge,material);
 assert.match(preview.placementError,/3 mm/);
 assert.equal(preview.runnableJob,null);
 assert(preview.steps.every(step=>!step.commands));
 assert(preview.segments.length>0);
 assert.throws(()=>compileJob(drawing,edge,material),/3 mm/);
 const valid=prepareJobPreview(drawing,options,material);
 const job=compileJob(drawing,options,material);
 assert.deepEqual(valid.runnableJob,job);
 assert.deepEqual(valid.segments,previewSegments(job));
});

test('red spline cuts join, route and repeat through the normal buffered cut phase',async()=>{
 const loop=cubicSpline('A',1,[[90,0],[90,10],[75,10],[75,0],[75,-10],[90,-10],[90,0]],true);
 const curve=cubicSpline('B',1,[[25,10],[20,15],[15,15],[10,10]]);
 const drawing=parseDXF(tiny(loop+curve+line('C',1)));
 const preset={...material,cut:{...material.cut,passes:2}};
 const original=compileJob(drawing,options,preset);
 const preview=prepareJobPreview(drawing,{...options,optimisations:{join:true,reorder:true,collinear:true,reversePasses:true,batching:true}},preset);
 const job=preview.runnableJob;
 assert.equal(original.operations[0].pathCount,3);
 assert.equal(job.operations[0].pathCount,2);
 const cuts=segments=>segments.filter(s=>!s.travel).map(s=>[s.from.join(','),s.to.join(',')].sort().join('|')).sort();
 const travel=segments=>segments.filter(s=>s.travel).reduce((mm,s)=>mm+Math.hypot(s.to[0]-s.from[0],s.to[1]-s.from[1]),0);
 const baseline=previewSegments(original);
 assert.deepEqual(cuts(preview.segments),cuts(baseline));
 assert(travel(preview.segments)<travel(baseline));
 const steps=job.steps.filter(step=>step.sourceOperation==='cut');
 assert.equal(steps.length,4);
 assert(steps.every(step=>step.commands.filter(c=>c.startsWith('M')).length===1));
 assert.deepEqual(steps[0].commands.map(c=>c.slice(1)).reverse(),steps[1].commands.map(c=>c.slice(1)));
 const device=new DryRunCameo();
 await device.connect();
 device.batchLimit='tool';
 await device.run(job);
 const batches=device.log.filter(e=>e.type==='batch-start'&&e.operation==='cut');
 assert.equal(batches.length,1);
 assert.equal(batches[0].indices.length,steps.length);
 device.disconnect();
});
