import {exportDXF} from '@cut-and-crease/dxf';
import {PreviewTimeline} from './preview-timeline.js';
import {bufferNotice} from './buffer-status.js';
import {isDryRun} from './dry-run.js';
import {DryRunCameo} from '@cut-and-crease/silhouette';
import {previewSegments} from '@cut-and-crease/dxf';
import {RISK_KEY,acknowledgementState,acknowledge} from './acknowledgement.js';
import {panView,zoomView} from './viewport.js';
import {parseDXF,positioned,bounds} from '@cut-and-crease/dxf';
import {prepareJobPreview,stepsFromOperation,MATS,optimisationSettings,operationCount} from '@cut-and-crease/dxf';
import {CameoBluetooth} from '@cut-and-crease/silhouette';
const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
const sourceOperations=['cut','crease','draw'];
let view=null,viewMat=null;
let config,drawing=null,job=null,reviewed=null,rawText='',importError='',busy=false,hasRun=false,liveRun=null;
let dryRun=isDryRun(),connecting=false;
const connectionChanged=state=>{$('connection').textContent=state;$('connect').textContent=dryRun?'Connect real Cameo ↗':device.connected?'Disconnect':'Connect Cameo ↗';updateRun();};
let device=new (dryRun?DryRunCameo:CameoBluetooth)(connectionChanged);

function toast(message){$('toast').textContent=message;$('toast').hidden=false;setTimeout(()=>$('toast').hidden=true,10000);}
function node(tag,attrs,parent){const el=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))el.setAttribute(k,v);parent.appendChild(el);return el;}
function options(){const size=config.sizes.find(s=>s.id===$('sheet').value);return {enabledOperations:sourceOperations.filter(op=>$('include-'+op).checked),mat:$('mat').value,sheetWidth:$('landscape').checked?size.height_mm:size.width_mm,sheetHeight:$('landscape').checked?size.width_mm:size.height_mm,x:Number($('x').value),y:Number($('y').value),rotation:Number($('rotation').value),order:$('order').value,blueTool:$('blue-tool').value,prepareTracking:$('prepare-tracking').checked,optimisations:{join:$('join-paths').checked,reorder:$('optimise').checked,collinear:$('collinear').checked,reversePasses:$('reverse-passes').checked,creaseBridges:$('crease-bridges').checked,continuousCreases:$('continuous-creases').checked,batching:$('batch-operations').checked}};}
function preset(){const p=structuredClone(config.materials.find(p=>p.id===$('material').value));for(const op of ['cut','crease','pen'])for(const key of ['force','speed','passes',...(op==='cut'?['depth']:[])])p[op][key]=Number($(`${op}-${key}`).value);return p;}
function loadPreset(){const p=config.materials.find(p=>p.id===$('material').value);$('mat').value=p.mat;$('sheet').value=p.size;$('landscape').checked=false;$('blue-tool').value='emboss';for(const op of ['cut','crease','pen'])for(const key of ['force','speed','passes',...(op==='cut'?['depth']:[])])$(`${op}-${key}`).value=p[op][key];render();}
function render(){
 if(!config)return;reviewed=null;job=null;const pen=$('blue-tool').value==='pen';$('crease-settings').hidden=pen;$('blue-title').textContent=pen?'Draw':'Crease';$('blue-holder').textContent=pen?'Pen · holder 2':'Emboss tool · holder 2';$('blue-legend').textContent=pen?'Blue draws':'Blue creases';$('order').options[0].textContent=pen?'Draw, then cut':'Draw / crease, then cut';$('order').options[1].textContent=pen?'Cut, then draw':'Cut, then draw / crease';$('bridge-note').textContent=pen?'Crease connections and continuous crease passes are disabled for pens to avoid extra ink.':$('order').value!=='crease-first'?'Available when creasing before cutting.':'Follows short red sections to join blue creases without lifting. Added creasing is shown in teal.';
 $('include-blue-label').textContent=pen?'Draw blue':'Crease blue';
 for(const op of sourceOperations)$('include-'+op).closest('label').hidden=!drawing?.counts[op];
 const creaseEnabled=$('include-crease').checked&&!!drawing?.counts.crease;
 const cutEnabled=$('include-cut').checked&&!!drawing?.counts.cut;
 $('continuous-creases').disabled=busy||pen||!creaseEnabled;
 $('crease-bridges').disabled=busy||pen||!creaseEnabled||!cutEnabled||$('order').value!=='crease-first';
 const o=screen==='run'&&liveRun?liveRun.job.options:options(),mat=MATS[o.mat],art=$('mat-art'),draw=$('drawing-art');art.replaceChildren();draw.replaceChildren();
 if(viewMat!==o.mat){viewMat=o.mat;view={x:-18,y:-18,width:mat.width+36,height:mat.height+36};$('canvas').style.aspectRatio=`${mat.width+36} / ${mat.height+36}`;}
 applyView();$('mat-label').textContent=mat.name;
 node('rect',{x:-10,y:-10,width:mat.width+20,height:mat.height+20,rx:5,fill:'#e0e8da'},art);
 node('rect',{width:mat.width,height:mat.height,fill:'#f1f5ed',stroke:'#b0c4a6','stroke-width':.5},art);
 node('rect',{width:o.sheetWidth,height:o.sheetHeight,fill:'#fff',stroke:'#b4bdac','stroke-width':.5},art);
 node('rect',{width:mat.width,height:mat.height,fill:'url(#fine-grid)'},art);node('rect',{width:mat.width,height:mat.height,fill:'url(#grid)'},art);
 node('rect',{x:3,y:3,width:Math.max(0,o.sheetWidth-6),height:Math.max(0,o.sheetHeight-6),fill:'none',stroke:'#aebbaa','stroke-width':.35,'stroke-dasharray':'2 2'},art);
 for(let i=0;i<=mat.width/25.4;i++){const t=node('text',{x:i*25.4,y:-4,'text-anchor':'middle','font-size':3.5,fill:'#81917a'},art);t.textContent=i;}
 for(let i=1;i<=mat.height/25.4;i++){const t=node('text',{x:-5,y:i*25.4,'text-anchor':'middle','font-size':3.5,fill:'#81917a'},art);t.textContent=i;}
 $('empty').hidden=!!drawing;$('counts').textContent=drawing?`${drawing.counts.cut} cut · ${drawing.counts.crease} blue ${pen?'draw':'crease'} · ${drawing.counts.draw} black draw · ${drawing.counts.ignored} ignored`:'Red cuts · blue creases · black draws.';
 let valid=false;
 try{
  if(!drawing)throw Error(importError||'Import a drawing to prepare a job.');
  const paths=positioned(drawing,o),b=bounds(paths);
  if(screen==='design')node('rect',{x:b.minX-1,y:b.minY-1,width:b.width+2,height:b.height+2,fill:'transparent',stroke:'#6a997f','stroke-width':.3,'stroke-dasharray':'2 2'},draw);
  for(const p of paths){if(screen==='preview'&&p.operation!=='ignored'&&!o.enabledOperations.includes(p.operation))continue;if(p.operation==='ignored'&&!$('show-ignored').checked)continue;node('polyline',{points:p.points.map(pt=>pt.join(',')).join(' '),fill:'none',stroke:p.operation==='cut'?'#ed3c34':p.operation==='crease'?'#294ff0':p.operation==='draw'?'#202622':'#b3b7af','stroke-width':1.2,'vector-effect':'non-scaling-stroke','stroke-linejoin':'round'},draw);}
  $('dimensions').textContent=`Drawing: ${b.width.toFixed(1)} × ${b.height.toFixed(1)} mm. Drag to position.`;
  job=prepareJobPreview(drawing,o,preset());valid=!!job.runnableJob;
  $('validation').textContent=job.placementError||`Fits your material. ${job.operations.map(op=>`${op.pathCount} ${op.operation} paths × ${op.passes} pass${op.passes>1?'es':''}`).join(' · ')}.`;
 }catch(err){$('validation').textContent=err.message;}
 $('validation').classList.toggle('invalid',!!importError||!!drawing&&!valid);$('review').disabled=!drawing||busy;$('download-dxf').disabled=!valid||busy;updateRun();if(screen==='preview')review();if(screen==='run')paintRun();
}
async function importText(text,name,resetOperations=true){importError='';try{const parsed=parseDXF(text,$('units').value==='auto'?null:$('units').value);if(resetOperations)for(const op of sourceOperations)$('include-'+op).checked=true;rawText=text;drawing=parsed;$('filename').textContent=name;centreDrawing();}catch(err){drawing=null;importError=err.message;$('dimensions').textContent='';rawText=text;$('filename').textContent=name;render();toast(err.message);}}
async function importFile(file){if(screen!=='design'||busy)return;if(!file)return;if(file.size>10_000_000)return toast('File exceeds 10 MB');await importText(await file.text(),file.name);}
function download(name,data,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function review(){
 if(!drawing)return;
 if(screen!=='preview'){navigate('preview');return;}
 reviewed=job?.runnableJob?structuredClone(job.runnableJob):null;
 $('ready-check').checked=false;
 updateRun();
 preparePreview();
 configureStartPicker();
 const content=$('review-content');content.replaceChildren();
 if(!job)return;
 const p=document.createElement('p');p.textContent=`${job.material} · ${MATS[job.mat].name} mat · ${job.sheet.width} × ${job.sheet.height} mm material`;content.appendChild(p);
 const table=document.createElement('table'),tr=document.createElement('tr');for(const h of ['Operation','Tool','Force','Speed','Depth','Passes']){const th=document.createElement('th');th.textContent=h;tr.appendChild(th);}table.appendChild(tr);
 for(const op of job.operations){const row=document.createElement('tr');for(const value of [op.operation,`${op.operation==='draw'?'Pen':op.operation==='cut'?'AutoBlade':'Emboss'} · holder ${op.tool}`,op.force,op.speed,op.depth??'—',op.passes]){const td=document.createElement('td');td.textContent=value;row.appendChild(td);}table.appendChild(row);}content.appendChild(table);
 if(job.preparation.enabled){const preparation=document.createElement('p');preparation.textContent=`Before the first operation: feed the mat ${job.preparation.feedMm} mm and return to prepare tracking.`;content.appendChild(preparation);}
 const note=document.createElement('p');note.textContent=`${job.ignored} ignored entities excluded. Placement: ${job.options.x}, ${job.options.y} mm.`;content.appendChild(note);
}
let riskRecord=null;
function readRisk(){
 try{const raw=localStorage.getItem(RISK_KEY);riskRecord=raw?JSON.parse(raw):null;}catch{}
 return riskRecord;
}
function saveRisk(record){riskRecord=record;try{localStorage.setItem(RISK_KEY,JSON.stringify(record));}catch{}}
function refreshRisk(){
 const state=acknowledgementState(readRisk());
 $('risk-form').hidden=!state.needsPhrase;$('risk-checkbox-label').hidden=state.needsPhrase;$('risk-check').checked=state.accepted;
 return state;
}
$('risk-form').addEventListener('submit',e=>{e.preventDefault();try{saveRisk(acknowledge(readRisk(),{phrase:$('risk-phrase').value}));$('risk-phrase').value='';$('risk-error').textContent='';updateRun();}catch(err){$('risk-error').textContent=err.message;}});
$('risk-check').addEventListener('change',()=>{try{saveRisk(acknowledge(readRisk(),{checked:$('risk-check').checked}));$('risk-error').textContent='';}catch(err){$('risk-error').textContent=err.message;}updateRun();});
window.addEventListener('storage',e=>{if(e.key===RISK_KEY||e.key===null)updateRun();});
window.addEventListener('focus',()=>updateRun());
document.addEventListener('visibilitychange',()=>{if(busy)device.log.push({time:new Date().toISOString(),direction:'event',type:'visibility-change',visibility:document.visibilityState});if(!document.hidden)updateRun();});
setInterval(()=>{if(screen==='preview')updateRun();},30000);
function updateRun(){const risk=refreshRisk();$('connect-next').disabled=!device.connected;$('wizard-next').disabled=busy||(screen==='connect'&&!device.connected)||(screen==='design'&&!drawing);$('run').disabled=!risk.accepted||!reviewed||!device.connected||!$('ready-check').checked||busy;$('run-note').textContent=screen==='preview'&&!reviewed?$('validation').textContent:device.connected?(dryRun?'Dry run only. No commands will be sent to hardware.':'Run sends this reviewed job to the Cameo.'):'Connect the Cameo using Chrome to continue.';}
function showPauseState(){
 const held=device.transmission.requested;
 $('stop').hidden=held;
 $('stop').disabled=!busy;
 $('resume').hidden=!held;
 $('resume').disabled=!busy||liveRun.phase!=='paused';
 $('resume-picker').hidden=!held||!liveRun.resumeChoices?.length;
 if(!held)$('resume-confirm').hidden=true;
 if(liveRun.phase==='device-paused'){
  $('run-title').textContent='Cameo paused.';
  $('run-description').textContent='Check alignment, then clear the pause on the Cameo so buffered operations can finish.';
  $('progress-label').textContent=held?'Sending is on hold. The app is monitoring the Cameo.':'Waiting for the Cameo to leave pause and confirm readiness.';
 }else if(held){
  $('run-title').textContent='Sending on hold.';
  $('run-description').textContent='Operations already sent to the Cameo may still move the machine.';
  $('progress-label').textContent=liveRun.outstanding.length?'Waiting for the Cameo to confirm the operations already sent.':'Resume sending when you are ready to continue.';
 }else{
  $('run-title').textContent=dryRun?'Simulating your job.':'Job in progress.';
  $('run-description').textContent=dryRun?'The simulated Cameo accepts every command without moving hardware.':'Keep the machine attended while it works.';
  $('progress-label').textContent=liveRun.label;
 }
}
function setBusy(value){busy=value;$('repeat-job').hidden=value;if(!value){$('resume-picker').hidden=true;$('resume').hidden=true;$('resume-confirm').hidden=true;$('stop').hidden=false;}for(const el of document.querySelectorAll('main input,main select,main button,#connect'))el.disabled=value;$('stop').disabled=!value;$('reset-view').disabled=false;$('save-log').disabled=false;if(!value){render();$('connect').disabled=false;showScreen('run');}updateRun();}
async function run(){if(!reviewed||busy||!device.connected||!$('ready-check').checked)return;if(!refreshRisk().accepted){updateRun();return;}const snapshot=reviewed;
 if(Number($('start-position').value)>1)snapshot.steps=stepsFromOperation(snapshot,startChoices[Number($('start-position').value)-1]);
 snapshot.build={commit:document.querySelector('.build-footer a').title,url:document.querySelector('.build-footer a').href};liveRun={job:snapshot,segments:previewSegments(snapshot),completed:-1,active:-1,phase:'starting',outstanding:[],label:'Starting the job.'};$('run-title').textContent=dryRun?'Simulating your job.':'Your job is in motion.';$('run-description').textContent=dryRun?'The simulated Cameo accepts every command without moving hardware.':'Keep the machine attended while it works.';hasRun=true;navigate('run');setBusy(true);
 try{device.batchLimit=optimisationSettings(snapshot.options).batching?'tool':1;await device.run(snapshot,(p,label,detail={})=>{liveRun.label=label;liveRun.phase=detail.phase;liveRun.outstanding=detail.outstanding||[];liveRun.active=detail.stepIndex??-1;if(detail.completed!==undefined)liveRun.completed=detail.completed;
 if(detail.phase==='completed')liveRun.completed=detail.stepIndex;
 if(detail.phase==='paused'){
  liveRun.resumeChoices=snapshot.steps.flatMap((step,index)=>index<detail.nextStepIndex&&step.sourceOperation?[index]:[]);
  liveRun.pausePoint=detail.nextStepIndex;
  $('resume-position').max=liveRun.resumeChoices.length;
  $('resume-position').disabled=false;
  selectResume(liveRun.resumeChoices.length);
 }else liveRun.resumeChoices=null;
 showPauseState();paintRun();});$('run-title').textContent=dryRun?'Dry run complete.':'Your job is complete.';$('run-description').textContent=dryRun?'The full job was accepted by the simulated Cameo. No hardware commands were sent.':'The Cameo reports ready. Your activity log is available below.';}
 catch(err){$('run-title').textContent='Job stopped.';$('run-description').textContent=liveRun.outstanding.length?'The Cameo has not confirmed the outstanding operations. Check the machine before starting another job.':'See the machine activity below.';$('progress-label').textContent=err.message;toast(err.message);}finally{setBusy(false);}}
$('file').addEventListener('change',e=>importFile(e.target.files[0]));
$('drop').addEventListener('dragover',e=>e.preventDefault());$('drop').addEventListener('drop',e=>{e.preventDefault();importFile(e.dataTransfer.files[0]);});
$('example').onclick=async()=>{try{const response=await fetch('./example.dxf');if(!response.ok)throw Error('Example unavailable');await importText(await response.text(),'Colour protocol test · 70 mm');}catch(err){toast(err.message);}};
$('units').onchange=()=>{if(rawText)importText(rawText,$('filename').textContent,false);};
for(const id of ['mat','sheet','landscape','prepare-tracking','x','y','rotation','order','show-ignored','cut-force','cut-speed','cut-depth','cut-passes','crease-force','crease-speed','crease-passes','blue-tool','pen-force','pen-speed','pen-passes'])$(id).addEventListener('input',render);
$('material').onchange=loadPreset;$('reset').onclick=loadPreset;
function centreDrawing(){if(!drawing)return;const o=options(),b=bounds(positioned(drawing,{...o,x:0,y:0}));$('x').value=((o.sheetWidth-b.width)/2).toFixed(2);$('y').value=((o.sheetHeight-b.height)/2).toFixed(2);render();}
$('center').onclick=centreDrawing;
$('review').onclick=review;$('ready-check').onchange=updateRun;$('run').onclick=run;
$('download-dxf').onclick=()=>{if(!job?.runnableJob||busy)return;try{const stem=$('filename').textContent.replace(/\.dxf$/i,'').replace(/[<>:"/\\|?*]/g,'-').slice(0,100)||'design';download(stem+'-optimised.dxf',exportDXF(job.runnableJob),'application/dxf');}catch(error){toast(error.message);}};
$('save-log').onclick=()=>download('silhouette-activity.json',JSON.stringify({version:2,build:{commit:document.querySelector('.build-footer a').title,url:document.querySelector('.build-footer a').href},mode:dryRun?'dry-run':'hardware',identity:device.identity||null,events:device.log},null,2));
$('choose-dry-run').onclick=async()=>{if(busy||connecting)return;device.disconnect();dryRun=true;device=new DryRunCameo(connectionChanged);$('dry-run-banner').hidden=false;await device.connect();navigate('material');};
$('connect').onclick=async()=>{if(busy||connecting)return;if(dryRun){device.disconnect();dryRun=false;device=new CameoBluetooth(connectionChanged);$('dry-run-banner').hidden=true;}if(device.connected){device.disconnect();return;}try{connecting=true;$('choose-dry-run').disabled=true;$('connect').disabled=true;$('connection').textContent='Choosing device…';await device.connect();navigate('material');}catch(err){toast(err.message);$('connection').textContent='Not connected';}finally{connecting=false;$('choose-dry-run').disabled=false;$('connect').disabled=false;updateRun();}};
$('repeat-job').onclick=()=>{if(!busy)navigate('preview');};
$('stop').onclick=()=>{device.pause();showPauseState();};
function selectResume(position){
 const choices=liveRun.resumeChoices;
 $('resume-position').value=position;
 liveRun.repeatStep=choices[position];
 const selected=liveRun.repeatStep!==undefined;
 const label=selected?`Repeat from operation ${position+1} · ${liveRun.job.steps[liveRun.repeatStep].label}`:`Original pause point · next: ${liveRun.job.steps[liveRun.pausePoint].label}`;
 $('resume-selection').textContent=label;
 $('resume-position').setAttribute('aria-valuetext',label);
 $('reset-resume').disabled=!selected;
 $('resume-summary').textContent=selected?label+'?':'Resume from the original pause point?';
 $('resume-confirm').hidden=true;
}
$('resume-position').oninput=e=>{selectResume(Number(e.target.value));paintRun();};
$('reset-resume').onclick=()=>{selectResume(liveRun.resumeChoices.length);paintRun();};
$('resume').onclick=()=>{$('resume-confirm').hidden=false;$('confirm-resume').disabled=false;$('cancel-resume').disabled=false;};
$('cancel-resume').onclick=()=>{$('resume-confirm').hidden=true;};
$('confirm-resume').onclick=()=>{device.resume(liveRun.repeatStep);liveRun.resumeChoices=null;showPauseState();paintRun();};
let drag=null;
function coord(e){const p=new DOMPoint(e.clientX,e.clientY);return p.matrixTransform($('canvas').getScreenCTM().inverse());}
$('canvas').addEventListener('click',e=>{
 const preview=screen==='preview'&&reviewed;
 const choices=preview?startChoices:screen==='run'&&busy?liveRun?.resumeChoices:null;
 if(!choices?.length)return;
 const p=coord(e),eligible=new Set(choices);
 let nearest,limit=10/$('canvas').getScreenCTM().a;
 for(const s of preview?segments:liveRun.segments){
  if(s.travel||!eligible.has(s.stepIndex))continue;
  const [x,y]=s.from,dx=s.to[0]-x,dy=s.to[1]-y;
  const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.y-y)*dy)/(dx*dx+dy*dy)||0));
  const distance=Math.hypot(p.x-x-t*dx,p.y-y-t*dy);
  if(distance<=limit){limit=distance;nearest=s.stepIndex;}
 }
 if(nearest===undefined)return;
 const position=choices.indexOf(nearest);
 if(preview)selectStart(position+1);
 else{selectResume(position);paintRun();}
});
function applyView(){if(view)$('canvas').setAttribute('viewBox',`${view.x} ${view.y} ${view.width} ${view.height}`);}
$('reset-view').onclick=()=>{const mat=MATS[viewMat];view={x:-18,y:-18,width:mat.width+36,height:mat.height+36};applyView();};
$('canvas').addEventListener('wheel',e=>{
 if(!view)return;e.preventDefault();
 const multiplier=e.deltaMode===1?16:e.deltaMode===2?$('canvas').clientHeight:1;
 if(e.ctrlKey){const mat=MATS[$('mat').value];view=zoomView(view,{width:mat.width+36,height:mat.height+36},e.deltaY*multiplier,coord(e));}
 else{const matrix=$('canvas').getScreenCTM();view=panView(view,e.deltaX*multiplier,e.deltaY*multiplier,view.width*matrix.a,view.height*matrix.d);}
 applyView();
},{passive:false});
$('drawing-art').addEventListener('pointerdown',e=>{if(screen!=='design'||busy||!drawing)return;e.preventDefault();const p=coord(e);drag={px:p.x,py:p.y,x:Number($('x').value),y:Number($('y').value)};$('canvas').setPointerCapture(e.pointerId);});
$('canvas').addEventListener('pointermove',e=>{if(!drag)return;const p=coord(e);$('x').value=Math.max(0,Math.round((drag.x+p.x-drag.px)*2)/2);$('y').value=Math.max(0,Math.round((drag.y+p.y-drag.py)*2)/2);render();});
$('canvas').addEventListener('pointerup',()=>drag=null);$('canvas').addEventListener('pointercancel',()=>drag=null);
$('canvas').addEventListener('keydown',e=>{if(screen!=='design'||busy||!drawing)return;const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(delta){e.preventDefault();$('x').value=Math.max(0,Number($('x').value)+delta[0]*(e.shiftKey?10:1));$('y').value=Math.max(0,Number($('y').value)+delta[1]*(e.shiftKey?10:1));render();}});

const screens=['connect','material','design','preview','run'];
let screen='connect',animation=null,segments=[],timeline=null,previewLines=[],previewRate=0,lastFrame=0;
const canvasPanel=document.querySelector('.canvas-panel');
function showScreen(next){
 if(!screens.includes(next))next='connect';
 if(!device.connected&&next!=='connect'&&!busy)next='connect';
 if(next==='preview'&&!drawing)next='design';
 if(next==='run'&&!busy&&!hasRun)next='design';
 stopPreview();screen=next;window.scrollTo(0,0);document.body.classList.toggle('previewing',screen==='preview');document.body.classList.toggle('running-view',screen==='run');document.body.dataset.screen=screen;
 for(const id of screens)$('screen-'+id).hidden=id!==screen;
 if(screen==='material')$('material-canvas').append(canvasPanel);else if(screen==='preview')$('preview-canvas').append(canvasPanel);else if(screen==='run')$('run-canvas').append(canvasPanel);else $('design-canvas').append(canvasPanel);
 $('canvas-playback').hidden=!['preview','run'].includes(screen);$('preview-playback').hidden=screen!=='preview';$('run-playback').hidden=screen!=='run';
 $('wizard-nav').replaceChildren(...screens.map((id,i)=>{const item=document.createElement('button');item.type='button';item.disabled=busy||i>=screens.indexOf(screen);item.onclick=()=>{if(!busy&&i<screens.indexOf(screen))navigate(id);};item.className='wizard-step'+(id===screen?' current':i<screens.indexOf(screen)?' completed':'');if(id===screen)item.setAttribute('aria-current','step');const number=document.createElement('span');number.className='step-number';number.textContent=String(i+1).padStart(2,'0');item.append(number,document.createTextNode(id[0].toUpperCase()+id.slice(1)));return item;}));
 $('wizard-back').disabled=screen==='connect'||busy;
 $('wizard-next').hidden=screen==='preview'||screen==='run';
 $('connect-next').hidden=screen!=='connect';
 $('wizard-next').hidden=screen!=='material';$('wizard-next').textContent='Arrange design →';
 $('preview-art').replaceChildren();
 if(screen!=='connect'&&config)render();
 updateRun();
}
function navigate(next){showScreen(next);history.pushState({screen},'',`#${screen}`);}
window.addEventListener('popstate',()=>{showScreen(busy?'run':location.hash.slice(1));history.replaceState({screen},'',`#${screen}`);});
$('wizard-back').onclick=()=>{if(!busy)history.back();};
$('connect-next').onclick=()=>{if(device.connected)navigate('material');};
$('wizard-next').onclick=()=>{if(busy)return;if(screen==='design')review();else navigate(screens[screens.indexOf(screen)+1]);};
$('box-example').onclick=async()=>{try{const response=await fetch('./box.dxf');if(!response.ok)throw Error('Example unavailable');await importText(await response.text(),'Eight-compartment box');}catch(err){toast(err.message);}};
function paintBridges(current){
 const art=$('bridge-art');art.replaceChildren();
 for(const p of current?.bridges||[])node('polyline',{points:p.points.map(pt=>pt.join(',')).join(' '),fill:'none',stroke:'#00877f','stroke-width':2,'stroke-dasharray':'3 2','vector-effect':'non-scaling-stroke'},art);
}
function highlightOperation(art,allSegments,stepIndex){
  const selected=allSegments.filter(s=>s.stepIndex===stepIndex&&!s.travel);
  for(const s of selected)node('line',{x1:s.from[0],y1:s.from[1],x2:s.to[0],y2:s.to[1],stroke:'#a35000','stroke-width':4,'vector-effect':'non-scaling-stroke'},art);
  if(selected.length)node('circle',{cx:selected[0].from[0],cy:selected[0].from[1],r:2,fill:'#a35000',stroke:'white','stroke-width':.6},art);
}
function paintRun(){
 if(!liveRun)return;
 const art=$('run-art');
 if(!liveRun.pathLayers){
  art.replaceChildren();
  const layers=[.5,.75,1].map(opacity=>node('g',{opacity},art));
  const selection=node('g',{},art),steps=new Map();
  for(const s of liveRun.segments){
   let group=steps.get(s.stepIndex);
   if(!group){group=node('g',{},layers[0]);steps.set(s.stepIndex,group);}
   const color=s.bridge?'#00877f':s.travel?'#82907d':s.operation==='cut'?'#d64036':s.operation==='draw'?'#202622':'#304cdd';
   node('line',{x1:s.from[0],y1:s.from[1],x2:s.to[0],y2:s.to[1],stroke:color,'stroke-width':s.travel?.6:1.5,'stroke-dasharray':s.travel?'2 2':'none','vector-effect':'non-scaling-stroke'},group);
  }
  liveRun.pathLayers={layers,steps,selection};
 }
 const {layers,steps,selection}=liveRun.pathLayers;
 const buffered=new Set(liveRun.outstanding);
 for(const [index,group] of steps){
  const layer=index<=liveRun.completed?layers[2]:buffered.has(index)?layers[1]:layers[0];
  if(group.parentNode!==layer)layer.appendChild(group);
 }
 layers[1].classList.toggle('unconfirmed-error',liveRun.phase==='failed');
 selection.replaceChildren();
 if(liveRun.resumeChoices&&liveRun.repeatStep!==undefined)highlightOperation(selection,liveRun.segments,liveRun.repeatStep);
 $('buffer-status').textContent=bufferNotice(liveRun,dryRun);
 paintOperationProgress(liveRun.job,liveRun.completed,liveRun.outstanding||[]);
 const total=liveRun.job.steps.filter(s=>s.sourceOperation).length,completed=liveRun.job.steps.slice(0,liveRun.completed+1).filter(s=>/^(Cut|Crease|Draw) /.test(s.label)).length;
 $('live-note').textContent=`${completed} of ${total} operations confirmed complete. `+(liveRun.phase==='failed'?'The amber path was not confirmed complete.':liveRun.phase==='complete'?'All operations completed.':'Paths are 100% opaque when confirmed, 75% while sending or buffered, and 50% before sending.');
}
function paintOperationProgress(current,completed,outstanding=[],fraction=0,active=-1){
 const operations=(current?.steps??[]).map((s,index)=>({index,operation:/^(Cut|Crease|Draw) /.exec(s.label)?.[1]})).filter(s=>s.operation),total=operations.length;
 const done=operations.filter(s=>s.index<=completed).length,buffered=operations.filter(s=>s.index>completed&&outstanding.includes(s.index)).length;
 const shown=done+(operations.some(s=>s.index===active)?Math.max(0,Math.min(1,fraction)):0);
 $('confirmed-progress').style.width=`${total?shown/total*100:0}%`;$('buffered-progress').style.width=`${total?(done+buffered)/total*100:0}%`;
 $('operation-progress').setAttribute('aria-valuenow',String(total?Math.round(shown/total*100):0));
 const text=screen==='run'?`${done} of ${total} operations confirmed · ${buffered} sent or sending, not yet confirmed`:`${Math.floor(shown)} of ${total} operations previewed`;
 $('operation-progress-label').textContent=text;$('operation-progress').setAttribute('aria-valuetext',text);
 $('tool-markers').replaceChildren();
 for(let i=1;i<total;i++)if(operations[i].operation!==operations[i-1].operation){const marker=document.createElement('span');marker.className='tool-marker';marker.style.left=`${i/total*100}%`;marker.title=`Switch to ${operations[i].operation.toLowerCase()} after operation ${i}`;marker.textContent='◆';$('tool-markers').append(marker);}
 $('operation-progress-label').textContent+=operations.some((s,i)=>i&&s.operation!==operations[i-1].operation)?' · ◆ Tool change':'';
}
function updateTransport(){
 const playing=animation!==null,play=$('play-preview');
 play.setAttribute('aria-label',playing?'Pause preview':'Play preview');play.title=playing?'Pause preview':'Play preview';
 play.querySelector('.play-icon').toggleAttribute('hidden',playing);play.querySelector('.pause-icon').toggleAttribute('hidden',!playing);
 $('rewind-preview').setAttribute('aria-pressed',String(playing&&previewRate<0));$('forward-preview').setAttribute('aria-pressed',String(playing&&previewRate>200));
}
function stopPreview(){if(animation!==null)cancelAnimationFrame(animation);animation=null;lastFrame=0;previewRate=0;updateTransport();}
let startChoices=[];
function configureStartPicker(){
 startChoices=reviewed?.steps.flatMap((step,index)=>step.sourceOperation?[index]:[])??[];
 $('start-picker').hidden=!startChoices.length;
 $('start-position').max=startChoices.length;
 selectStart(1);
}
function selectStart(position){
 $('start-position').value=position;
 $('reset-start').disabled=position===1;
 $('ready-check').checked=false;
 $('run').textContent=position===1?'Run job':`Run from operation ${position}`;
 $('start-highlight')?.remove();
 const step=startChoices[position-1];
 if(step!==undefined){
  const label=`Operation ${position} of ${startChoices.length} · ${reviewed.steps[step].label}`;
  $('start-selection').textContent=label;
  $('start-position').setAttribute('aria-valuetext',label);
  if(position>1)highlightOperation(node('g',{id:'start-highlight'},$('preview-art')),segments,step);
 }
 updateRun();
}
$('start-position').oninput=e=>selectStart(Number(e.target.value));
$('reset-start').onclick=()=>selectStart(1);
function preparePreview(){
 stopPreview();segments=job?.segments||[];timeline=new PreviewTimeline(segments);$('preview-art').replaceChildren();
 previewLines=segments.map(s=>node('line',{x1:s.from[0],y1:s.from[1],x2:s.to[0],y2:s.to[1],stroke:s.bridge?'#00877f':s.travel?'#747b76':s.operation==='cut'?'#a90000':s.operation==='draw'?'#202622':'#001aa9','stroke-width':s.travel?.5:1.5,'stroke-dasharray':s.travel?'2 2':'none',display:'none'},$('preview-art')));
 if(job)node('circle',{id:'preview-marker',r:2,fill:'#1d352a',stroke:'#fff','stroke-width':.5},$('preview-art'));
 const travel=segments.filter(s=>s.travel).reduce((n,s)=>n+Math.hypot(s.to[0]-s.from[0],s.to[1]-s.from[1]),0);const total=job?operationCount(job):0,enabled=job&&Object.values(optimisationSettings(job.options)).some(Boolean),before=job?.originalOperationCount??total;
 $('play-preview').disabled=$('restart-preview').disabled=!segments.length;
 $('preview-count').textContent=!job?$('validation').textContent:enabled?`${total} operations · ${before} before optimisation`:`${total} operations`;
 $('bridge-stats').textContent=job?.bridges.length?`${job.bridges.length} cut-line connections · ${job.bridges.reduce((n,b)=>n+b.length,0).toFixed(1)} mm extra creasing per pass (teal).`:job?.bridgeLimited?'Cut-line joining skipped: this drawing exceeds the analysis limit.':job&&!$('crease-bridges').disabled&&optimisationSettings(job.options).creaseBridges?'No short cut-line connections found.':'';

 $('preview-stats').textContent=`Each uninterrupted tool-down path counts as one operation, including joined repeat crease passes. ${travel.toFixed(0)} mm travel. Step buttons move one operation; rewind and fast forward play at 4×. Animation is illustrative, not an estimated run time.`;
 paintBridges(job);paintPreview();
}
function paintPreview(){
 if(!timeline)return;const state=timeline.state();
 const current=segments[state.index]?.stepIndex??-1,indices=segments.map((s,i)=>s.stepIndex===current?i:-1).filter(i=>i>=0),start=timeline.starts[indices[0]]||0,end=indices.length?timeline.starts[indices.at(-1)]+timeline.lengths[indices.at(-1)]:0;
 paintOperationProgress(job,current-1,[],end>start?(timeline.position-start)/(end-start):0,current);
 for(let i=0;i<previewLines.length;i++){
  const line=previewLines[i],s=segments[i],visible=i<=state.index&&timeline.position>0;
  if(line.getAttribute('display')!==(visible?'inline':'none'))line.setAttribute('display',visible?'inline':'none');
  const end=i===state.index?state.point:s.to;
  if(line.getAttribute('x2')!==String(end[0]))line.setAttribute('x2',end[0]);
  if(line.getAttribute('y2')!==String(end[1]))line.setAttribute('y2',end[1]);
 }
 const marker=$('preview-marker');if(marker){marker.setAttribute('cx',state.point[0]);marker.setAttribute('cy',state.point[1]);}
 const s=segments[state.index],steps=[...new Set(segments.filter(s=>/^(Cut|Crease|Draw) /.test(s.label)).map(s=>s.stepIndex))],operation=steps.indexOf(s?.stepIndex)+1;
 const mode=previewRate<0?'Rewinding · ':previewRate>200?'Fast forward · ':'';
 $('preview-status').textContent=!job?'':timeline.position===0?'Ready to preview':timeline.position===timeline.total?'Preview complete':`${mode}${operation?'Operation '+operation+' of '+steps.length+' · ':''}${s?.travel?'Travel · ':''}${s?.label||''}`;
 $('back-preview').disabled=timeline.position<=0;$('rewind-preview').disabled=timeline.position<=0;
 $('next-preview').disabled=timeline.position>=timeline.total;$('forward-preview').disabled=timeline.position>=timeline.total;
}
function frame(time){
 if(lastFrame)timeline.advance(Math.min(time-lastFrame,100)/1000*previewRate);lastFrame=time;paintPreview();
 if(previewRate>0&&timeline.position>=timeline.total||previewRate<0&&timeline.position<=0){stopPreview();paintPreview();}else animation=requestAnimationFrame(frame);
}
function playPreview(rate){
 stopPreview();if(!timeline?.total)return;
 if(rate>0&&timeline.position>=timeline.total)timeline.seek(0);
 previewRate=rate;animation=requestAnimationFrame(frame);updateTransport();paintPreview();
}
$('play-preview').onclick=()=>{if(animation!==null){stopPreview();paintPreview();}else playPreview(200);};
$('restart-preview').onclick=()=>{stopPreview();timeline?.seek(0);paintPreview();};
$('back-preview').onclick=()=>{stopPreview();timeline?.step(-1);paintPreview();};
$('next-preview').onclick=()=>{stopPreview();timeline?.step(1);paintPreview();};
$('rewind-preview').onclick=()=>playPreview(-800);
$('forward-preview').onclick=()=>playPreview(800);
for(const id of ['include-cut','include-crease','include-draw','optimise','join-paths','collinear','reverse-passes','crease-bridges','continuous-creases','batch-operations'])$(id).onchange=render;
history.replaceState({screen:'connect'},'','#connect');showScreen('connect');
try{const res=await fetch('./config.json');if(!res.ok)throw Error('Material configuration unavailable. Run npm run build.');config=await res.json();for(const [id,items]of [['material',config.materials],['sheet',config.sizes]])for(const item of items){const op=document.createElement('option');op.value=item.id;op.textContent=item.name;$(id).appendChild(op);}$('sheet').value='a3';$('material').value='makr-180gsm-paper-cardstock';loadPreset();$('choose-dry-run').disabled=false;$('connect').disabled=false;if(dryRun){$('dry-run-banner').hidden=false;await device.connect();navigate('material');}else if(!navigator.bluetooth)$('connection').textContent='Chrome required for Bluetooth';else{try{connecting=true;$('choose-dry-run').disabled=true;$('connect').disabled=true;$('connection').textContent='Checking saved connection…';if(await device.reconnect())navigate('material');else $('connection').textContent='Not connected';}catch{$('connection').textContent='Could not reconnect. Turn on your Cameo and connect below.';}finally{connecting=false;$('choose-dry-run').disabled=false;$('connect').disabled=false;}}}catch(err){toast(err.message);}
