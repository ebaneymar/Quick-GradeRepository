export function startQuickGrade(workspace){
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const DEFAULT_LETTERS = ['A','B','C','D'];
function quizLetters(q){
  return (q && +q.choiceCount===5) ? ['A','B','C','D','E'] : ['A','B','C','D'];
}
const state = {
  quizzes: [],
  activeQuizId: null,
  history: [],
  students: [],
  stream: null,
  scanSession: 0,
  currentScan: null,
  liveScanBusy: false,
  liveScanTimer: null,
  liveFrames: [],
  deferredInstall: null
};

function uid(prefix='id'){ return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8); }
function esc(s=''){ return String(s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

function defaultQuiz(){
  return {id:uid('quiz'), title:'My Quiz', subject:'Subject', n:30, choiceCount:4, passing:75, key:Array(30).fill(null), created:new Date().toISOString()};
}
function loadMeta(){workspace.cache.hydrate(state,defaultQuiz);}
function saveMeta(){workspace.cache.capture(state);const saved=workspace.changed();homeSummary();return saved;}
function homeSummary(){
  $('#quizStat').textContent=state.quizzes.length;$('#studentStat').textContent=state.students.length;$('#scanStat').textContent=state.history.length;
  const target=$('#recentScores');target.replaceChildren();
  if(!state.history.length){target.textContent='Your first saved scan will appear here.';return;}
  state.history.slice(0,4).forEach(row=>{
    const entry=document.createElement('div'),name=document.createElement('b'),quiz=document.createElement('span'),score=document.createElement('b');
    name.textContent=row.student;quiz.textContent=row.quizTitle;score.textContent=row.score+' / '+row.total;entry.append(name,quiz,score);target.append(entry);
  });
}
function getQuiz(id=state.activeQuizId){ return state.quizzes.find(q=>q.id===id) || state.quizzes[0]; }

function fillQuizSelect(sel, value){
  const s=$(sel); if(!s)return;
  s.innerHTML=state.quizzes.map(q=>`<option value="${q.id}">${esc(q.title)}</option>`).join('');
  s.value=value || state.activeQuizId;
}
function refreshSelectors(){
  if(state.currentScan && state.currentScan.quizId!==state.activeQuizId)resetScan();
  ['#activeQuiz','#keyQuizSelect','#scanQuiz','#analysisQuiz'].forEach(s=>fillQuizSelect(s));
  $('#activeQuiz').value=state.activeQuizId;
  $('#keyQuizSelect').value=state.activeQuizId;
  $('#scanQuiz').value=state.activeQuizId;
  $('#analysisQuiz').value=state.activeQuizId;
}
function switchPage(id){
  if(id!=='scan' && ($('#cameraOverlay').classList.contains('open') || $('#scan').classList.contains('active')))stopCamera();
  $$('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===id));
  $$('.page').forEach(p=>p.classList.toggle('active',p.id===id));
  if(id==='students') renderStudents();
  if(id==='key') renderKeyEditor();
  if(id==='sheet') renderSheet();
  if(id==='history') renderHistory();
  if(id==='reports') renderReports();
}
$$('.nav button').forEach(b=>b.onclick=()=>switchPage(b.dataset.page));

$('#activeQuiz').onchange=e=>{
  resetScan();state.activeQuizId=e.target.value; saveMeta(); refreshSelectors();
};
$('#goScan').onclick=()=>{
  state.activeQuizId=$('#activeQuiz').value;
  $('#scanQuiz').value=state.activeQuizId;
  $('#scanStudent').value=$('#homeStudent').value;
  saveMeta(); switchPage('scan');
};

function renderKeyEditor(){
  const q=getQuiz($('#keyQuizSelect').value || state.activeQuizId);
  $('#quizTitle').value=q.title;
  $('#quizSubject').value=q.subject||q.title;
  $('#questionCount').value=String(q.n);
  $('#choiceCount').value=String(q.choiceCount||4);
  $('#passingPct').value=q.passing||75;
  const g=$('#keyGrid'); g.innerHTML='';
  for(let i=0;i<q.n;i++){
    const row=document.createElement('div'); row.className='key-item';
    row.innerHTML=`<div class="key-num">${i+1}</div><div class="bubbles">${
      quizLetters(q).map(c=>`<button class="bubble-btn ${q.key[i]===c?'on':''}" data-i="${i}" data-c="${c}">${c}</button>`).join('')
    }</div>`;
    g.appendChild(row);
  }
  g.querySelectorAll('.bubble-btn').forEach(b=>b.onclick=()=>{
    q.key[+b.dataset.i]=b.dataset.c; saveMeta(); renderKeyEditor();
  });
  const done=q.key.filter(Boolean).length;
  $('#keyProgress').textContent=`${done}/${q.n} correct answers recorded${done<q.n?' · '+(q.n-done)+' blank':''}`;
}
for(const [input,field] of [['#quizTitle','title'],['#quizSubject','subject']]){
  $(input).addEventListener('input',()=>{const q=getQuiz();q[field]=$(input).value.trim()||'Untitled';saveMeta();refreshSelectors();});
}
$('#keyQuizSelect').onchange=e=>{state.activeQuizId=e.target.value;saveMeta();refreshSelectors();renderKeyEditor();renderSheet();}
$('#questionCount').onchange=e=>{
  const q=getQuiz($('#keyQuizSelect').value);
  const n=+e.target.value, old=q.key.slice();
  q.n=n;q.key=Array(n).fill(null);
  for(let i=0;i<Math.min(old.length,n);i++)q.key[i]=old[i];
  saveMeta();renderKeyEditor();renderSheet();
};
$('#choiceCount').onchange=e=>{
  const q=getQuiz($('#keyQuizSelect').value);
  q.choiceCount=+e.target.value===5?5:4;
  const allowed=quizLetters(q);
  q.key=q.key.map(a=>allowed.includes(a)?a:null);
  saveMeta();renderKeyEditor();renderSheet();
};
$('#saveQuizBtn').onclick=()=>{
  const q=getQuiz($('#keyQuizSelect').value);
  q.title=$('#quizTitle').value.trim()||'Untitled Quiz';
  q.subject=$('#quizSubject').value.trim()||q.title;
  q.choiceCount=+$('#choiceCount').value===5?5:4;
  q.passing=Math.max(1,Math.min(100,+$('#passingPct').value||75));
  state.activeQuizId=q.id;saveMeta();refreshSelectors();renderKeyEditor();
  $('#saveQuizBtn').textContent='Saved ✓';setTimeout(()=>$('#saveQuizBtn').textContent='Save Quiz',1000);
};
$('#newQuizBtn').onclick=()=>{
  const q=defaultQuiz();q.title='New Quiz';q.subject='Subject';q.choiceCount=4;state.quizzes.push(q);state.activeQuizId=q.id;saveMeta();refreshSelectors();renderKeyEditor();renderSheet();
};
$('#deleteQuizBtn').onclick=()=>{
  if(state.quizzes.length===1)return alert('Keep at least one quiz.');
  const q=getQuiz($('#keyQuizSelect').value);
  if(!confirm(`Delete "${q.title}"? This removes the quiz on this device. Its existing scores are kept.`))return;
  state.quizzes=state.quizzes.filter(x=>x.id!==q.id);state.activeQuizId=state.quizzes[0].id;saveMeta();refreshSelectors();renderKeyEditor();renderSheet();
};


// ---------- Student roster ----------
function renderStudentDatalist(){
  const dl=$('#studentList'); if(!dl)return;
  dl.innerHTML=state.students.map(s=>`<option value="${esc(s.name)}">${esc(s.id||'')} ${esc(s.section||'')}</option>`).join('');
}
function renderStudents(){
  renderStudentDatalist();
  const body=$('#studentBody'),count=$('#studentCount');
  count.textContent=`${state.students.length} learner${state.students.length===1?'':'s'} saved locally`;
  body.innerHTML=state.students.length?state.students.map(s=>`
    <tr><td>${esc(s.id||'')}</td><td><b>${esc(s.name)}</b></td><td>${esc(s.grade||'')}</td><td>${esc(s.section||'')}</td>
    <td><button class="btn danger deleteStudent" data-id="${s.uid}" style="padding:6px 8px">×</button></td></tr>`).join(''):
    '<tr><td colspan="5" class="muted">No learners yet. Add manually or paste from Excel.</td></tr>';
  body.querySelectorAll('.deleteStudent').forEach(b=>b.onclick=()=>{
    state.students=state.students.filter(s=>s.uid!==b.dataset.id);saveMeta();renderStudents();
  });
}
function addStudentRecord(id,name,grade,section){
  name=(name||'').trim(); if(!name)return false;
  const existing=state.students.find(s=>(id&&s.id===id.trim()) || s.name.toLowerCase()===name.toLowerCase());
  if(existing){
    existing.id=(id||existing.id||'').trim(); existing.name=name;
    existing.grade=(grade||existing.grade||'').trim();existing.section=(section||existing.section||'').trim();
  }else{
    state.students.push({uid:uid('stu'),id:(id||'').trim(),name,grade:(grade||'').trim(),section:(section||'').trim()});
  }
  return true;
}
$('#addStudentBtn').onclick=()=>{
  if(!addStudentRecord($('#studentIdEntry').value,$('#studentNameEntry').value,$('#studentGradeEntry').value,$('#studentSectionEntry').value))
    return alert('Enter the learner name.');
  $('#studentIdEntry').value='';$('#studentNameEntry').value='';saveMeta();renderStudents();$('#studentNameEntry').focus();
};
$('#importPasteBtn').onclick=()=>{
  const raw=$('#bulkStudents').value.trim();if(!raw)return alert('Paste rows copied from Excel first.');
  let added=0;
  raw.split(/\r?\n/).forEach(line=>{
    if(!line.trim())return;
    const cells=line.includes('\t')?line.split('\t'):line.split(',');
    const c=cells.map(x=>x.trim().replace(/^"|"$/g,''));
    if(/student id/i.test(c[0]||'') || /learner name/i.test(c[1]||''))return;
    if(addStudentRecord(c[0],c[1],c[2]||'Grade 2',c[3]||'JAA'))added++;
  });
  saveMeta();renderStudents();$('#bulkStudents').value='';alert(`${added} learner row(s) imported/updated.`);
};
$('#downloadCsvRosterBtn').onclick=()=>{
  const csv='Student ID,Learner Name,Grade Level,Section,Sex (Optional),Active\r\n001,Juan Dela Cruz,Grade 2,JAA,,Yes\r\n';
  downloadBlob(new Blob([csv],{type:'text/csv'}),'QuickGrade_Student_Roster_Template.csv');
};
$('#clearStudentsBtn').onclick=()=>{
  if(confirm('Clear the entire roster from this account on this device?')){state.students=[];saveMeta();renderStudents();}
};

// ---------- Exact printable OMR layout ----------
const PAGE_TEMPLATE={w:1000,h:1294};
const COMPACT_TEMPLATE={w:1000,h:630,markerCenters:[
  {x:42,y:42},{x:958,y:42},{x:958,y:588},{x:42,y:588}
]};
const FULL_TEMPLATE={w:1000,h:1294,markerCenters:[
  {x:42,y:42},{x:958,y:42},{x:958,y:1252},{x:42,y:1252}
]};
const V13_TEMPLATE={w:1000,h:1400,markerCenters:[
  {x:37,y:37},{x:963,y:37},{x:963,y:1363},{x:37,y:1363}
]};
const FORM_CODE_BITS=[1,1,0,1,0,0,1,1,0,1,1,1,0,0,1,0,1,1,0,1,0,1,1];
const COMPACT_CODE={x:408,y:112,module:8,h:32};
const FULL_CODE={x:408,y:160,module:8,h:38};

function compactBubbleLayout(q){
  const n=q.n,letters=quizLetters(q),per=Math.ceil(n/2),rows=[];
  const maxRows=Math.max(per,n-per),startY=208,endY=522;
  const step=maxRows>1?(endY-startY)/(maxRows-1):0;
  for(let i=0;i<n;i++){
    const col=i<per?0:1,r=col===0?i:i-per,y=startY+r*step,baseX=col===0?164:620,gap=33;
    rows.push(letters.map((label,j)=>({x:baseX+j*gap,y,label,r:9})));
  }
  return rows;
}
function fullLetterBubbleLayout(q){
  const n=q.n,letters=quizLetters(q),per=Math.ceil(n/2),rows=[];
  const maxRows=Math.max(per,n-per),startY=272,endY=1165;
  const step=maxRows>1?(endY-startY)/(maxRows-1):0,radius=Math.max(6.5,Math.min(10.5,step*.36));
  for(let i=0;i<n;i++){
    const col=i<per?0:1,r=col===0?i:i-per,y=startY+r*step,baseX=col===0?180:625,gap=34;
    rows.push(letters.map((label,j)=>({x:baseX+j*gap,y,label,r:radius})));
  }
  return rows;
}
function v13BubbleLayout(q){
  const n=q.n,letters=quizLetters(q),per=Math.ceil(n/2),rows=[];
  const maxRows=Math.max(per,n-per),startY=270,endY=1195,step=maxRows>1?(endY-startY)/(maxRows-1):0;
  for(let i=0;i<n;i++){
    const col=i<per?0:1,r=col===0?i:i-per,y=startY+r*step,baseX=col===0?185:628,gap=35;
    rows.push(letters.map((label,j)=>({x:baseX+j*gap,y,label,r:11.5})));
  }
  return rows;
}
function legacyBubbleLayout(q,gap=35,radius=11.5){
  const n=q.n,letters=quizLetters(q),per=Math.ceil(n/2),rows=[];
  for(let i=0;i<n;i++){
    const col=i<per?0:1,r=col===0?i:i-per,y=255+r*39,baseX=col===0?185:628;
    rows.push(letters.map((label,j)=>({x:baseX+j*gap,y,label,r:radius})));
  }
  return rows;
}
const CLEAR_MARKER=32;
function clearTemplate(half){
  const top=half?58:68,bottom=half?574:1226;
  return {w:1000,h:half?630:1294,markerCenters:[{x:84,y:top},{x:916,y:top},{x:916,y:bottom},{x:84,y:bottom}]};
}
const CLEAR_COMPACT=clearTemplate(true),CLEAR_FULL=clearTemplate(false);
const CLEAR_COMPACT_CODE={x:320,y:108,module:9,h:34,format:'QG2'};
const CLEAR_FULL_CODE={x:320,y:148,module:9,h:38,format:'QG2'};
function clearBubbleLayout(q){
  const half=q.n<=30,per=Math.ceil(q.n/2),start=half?192:263,end=half?541:1170;
  const step=per>1?(end-start)/(per-1):0,r=per>1?Math.min(half?13.5:15,step*(half ? .415 : .395)):12;
  const letters=quizLetters(q);
  return Array.from({length:q.n},(_,i)=>{
    const y=start+i%per*step,x=i<per?206:625;
    return letters.map((label,j)=>({x:x+j*44,y,r,label}));
  });
}

function sizeCodeSpec(code){
  return code.format==='QG2'?{x:590,y:code.y,module:8,h:code.h,format:'QG2'}:{x:620,y:code.y,module:6,h:code.h};
}
function sizeCodeBits(q,code={}){
  const value=(q.n-1)*2+Number(quizLetters(q).length===5),bits=code.format==='QG2'?[1,0,1,1]:[1,1,0,1];
  for(let shift=6;shift>=0;shift--){
    const bit=(value>>shift)&1;bits.push(bit,1-bit);
  }
  return code.format==='QG2'?[...bits,1,0]:[...bits,0,1];
}
function barcodeSvg(code,bits=FORM_CODE_BITS){
  const width=bits.length*code.module;
  return `<rect x="${code.x-3}" y="${code.y-3}" width="${width+6}" height="${code.h+6}" rx="2" fill="#fff" stroke="#aaa" stroke-width="1"/>`+
    bits.map((bit,i)=>bit?`<rect x="${code.x+i*code.module}" y="${code.y}" width="${code.module}" height="${code.h}" fill="#000"/>`:'').join('');
}
function formSvg(q,copyLabel){
  const half=q.n<=30,template=half?CLEAR_COMPACT:CLEAR_FULL,code=half?CLEAR_COMPACT_CODE:CLEAR_FULL_CODE;
  const rows=clearBubbleLayout(q),letters=quizLetters(q),per=Math.ceil(q.n/2);
  const title=String(q.title||'Answer Sheet'),titleSize=Math.min(27,Math.max(17,Math.floor(830/Math.max(title.length,1))));
  const squeeze=title.length*titleSize*.58>534?' textLength="534" lengthAdjust="spacingAndGlyphs"':'';
  const brandY=half?39:46,titleY=half?68:80,fieldsY=half?94:119,headingY=half?169:232;
  let out='<g font-family="Arial, Helvetica, sans-serif" fill="#182520">';
  for(const p of template.markerCenters){
    out+='<rect x="'+(p.x-CLEAR_MARKER/2)+'" y="'+(p.y-CLEAR_MARKER/2)+'" width="'+CLEAR_MARKER+'" height="'+CLEAR_MARKER+'" fill="#000"/>';
  }
  out+='<text x="135" y="'+brandY+'" font-size="12" font-weight="700" letter-spacing="1.7">QUICKGRADE</text>'+
    '<text x="135" y="'+titleY+'" font-size="'+titleSize+'" font-weight="700"'+squeeze+'>'+esc(title)+'</text>'+
    '<text x="862" y="'+brandY+'" text-anchor="end" font-size="11" font-weight="700">'+(half?'COPY '+copyLabel:'ANSWER SHEET')+'</text>'+
    '<text x="862" y="'+titleY+'" text-anchor="end" font-size="14" font-weight="700">'+q.n+' items · A–'+letters[letters.length-1]+'</text>';
  for(const [label,x,start,end] of [['Name',135,182,467],['Section',492,553,708],['Score',731,778,864]]){
    out+='<text x="'+x+'" y="'+fieldsY+'" font-size="13">'+label+'</text>'+
      '<line x1="'+start+'" y1="'+(fieldsY+1)+'" x2="'+end+'" y2="'+(fieldsY+1)+'" stroke="#64726c" stroke-width="1"/>';
  }
  out+='<text x="135" y="'+(code.y+code.h*.65)+'" font-size="12" fill="#52625b">Sheet code</text>'+
    barcodeSvg(code)+barcodeSvg(sizeCodeSpec(code),sizeCodeBits(q,code))+
    '<text x="862" y="'+(code.y+code.h*.65)+'" text-anchor="end" font-size="12" font-weight="700" fill="#52625b">QG2</text>'+
    '<line x1="500" x2="500" y1="'+(headingY-7)+'" y2="'+(rows[per-1][0].y+12)+'" stroke="#c1c9c5" stroke-width="1"/>';
  for(const base of [206,625])for(const [i,letter] of letters.entries()){
    out+='<text x="'+(base+i*44)+'" y="'+headingY+'" font-size="17" font-weight="700" text-anchor="middle">'+letter+'</text>';
  }
  rows.forEach((row,i)=>{
    out+='<text x="'+(i<per?160:579)+'" y="'+(row[0].y+4.8)+'" font-size="15" font-weight="700" text-anchor="end">'+(i+1)+'</text>';
    for(const p of row)out+='<circle cx="'+p.x+'" cy="'+p.y+'" r="'+p.r+'" fill="#fff" stroke="#46554d" stroke-width="1.8"/>';
  });
  const footer=half?582:1231;
  return out+'<text x="500" y="'+footer+'" font-size="14" text-anchor="middle">Fill one circle completely for each answer.</text></g>';
}

function renderSheet(){
  const q=getQuiz(),svg=$('#sheetSvg');
  svg.setAttribute('viewBox',`0 0 ${PAGE_TEMPLATE.w} ${PAGE_TEMPLATE.h}`);
  let s=`<rect x="0" y="0" width="${PAGE_TEMPLATE.w}" height="${PAGE_TEMPLATE.h}" fill="white"/>`;
  if(q.n<=30){
    s+=`<g transform="translate(0 8)">${formSvg(q,'A')}</g>
      <line x1="24" y1="647" x2="976" y2="647" stroke="#777" stroke-width="1" stroke-dasharray="10 8"/>
      <rect x="442" y="638" width="116" height="18" fill="#fff"/><text x="500" y="651" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#666">CUT HERE</text>
      <g transform="translate(0 656)">${formSvg(q,'B')}</g>`;
  }else s+=formSvg(q,'');
  svg.innerHTML=s;
}

// ---------- Answer-sheet downloads ----------
function sheetFileStem(){
  const q=getQuiz();
  const title=String(q.title||'Answer_Sheet').trim().replace(/[^a-z0-9._-]+/gi,'_').replace(/^_+|_+$/g,'')||'Answer_Sheet';
  return `QuickGrade_${title}_${q.n}Q_${quizLetters(q).join('')}`;
}
function canvasBlob(canvas,type,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not create file')),type,quality));
}
async function sheetToCanvas(scale=2.2){
  renderSheet();
  const svg=$('#sheetSvg');
  const clone=svg.cloneNode(true);
  clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
  clone.setAttribute('width',String(PAGE_TEMPLATE.w));
  clone.setAttribute('height',String(PAGE_TEMPLATE.h));
  const xml=new XMLSerializer().serializeToString(clone);
  const blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  try{
    const img=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('Could not render answer sheet'));im.src=url;});
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(PAGE_TEMPLATE.w*scale);
    canvas.height=Math.round(PAGE_TEMPLATE.h*scale);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{URL.revokeObjectURL(url);}
}
function dataUrlBytes(dataUrl){
  const b64=dataUrl.split(',')[1]||'';
  const bin=atob(b64),out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
}
function makeSinglePageJpegPdf(jpegBytes,imgW,imgH){
  const enc=new TextEncoder(),chunks=[];let total=0;const offsets=[0];
  const push=b=>{chunks.push(b);total+=b.length};
  const text=t=>push(enc.encode(t));
  text('%PDF-1.4\n% QuickGrade\n');
  offsets[1]=total;text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offsets[2]=total;text('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  const pageW=612,pageH=792,drawW=pageW,drawH=pageH,y=0;
  offsets[3]=total;text('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n');
  const content=`q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} 0 ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`;
  const contentBytes=enc.encode(content);
  offsets[4]=total;text(`4 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);push(contentBytes);text('endstream\nendobj\n');
  offsets[5]=total;text(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);push(jpegBytes);text('\nendstream\nendobj\n');
  const xref=total;
  let x=`xref\n0 6\n0000000000 65535 f \n`;
  for(let i=1;i<=5;i++)x+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  x+=`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  text(x);
  return new Blob(chunks,{type:'application/pdf'});
}
async function makeSheetDocBlob(){
  // Word opens RTF content saved with a .doc extension. The PNG is embedded, so the sheet is self-contained.
  const canvas=await sheetToCanvas(1.8);
  const png=await canvasBlob(canvas,'image/png');
  const bytes=new Uint8Array(await png.arrayBuffer());
  const hex=[];let line='';
  for(let i=0;i<bytes.length;i++){
    line+=bytes[i].toString(16).padStart(2,'0');
    if(line.length>=128){hex.push(line);line='';}
  }
  if(line)hex.push(line);
  const rtf=`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\paperw12240\\paperh15840\\margl0\\margr0\\margt0\\margb0\\pard\\qc{\\pict\\pngblip\\picw${canvas.width}\\pich${canvas.height}\\picwgoal12240\\pichgoal15840\n${hex.join('\n')}\n}\\par}`;
  return new Blob([rtf],{type:'application/msword'});
}
async function runSheetDownload(btn,job){
  const old=btn.textContent;btn.disabled=true;btn.textContent='Preparing…';
  try{await job();}catch(e){console.error(e);alert('Could not create the answer-sheet file: '+(e?.message||e));}
  finally{btn.disabled=false;btn.textContent=old;}
}
$('#printSheetBtn').onclick=()=>window.print();
$('#downloadSheetPngBtn').onclick=e=>runSheetDownload(e.currentTarget,async()=>{
  const canvas=await sheetToCanvas(2.4);
  const blob=await canvasBlob(canvas,'image/png');
  downloadBlob(blob,sheetFileStem()+'.png');
});
$('#downloadSheetPdfBtn').onclick=e=>runSheetDownload(e.currentTarget,async()=>{
  const canvas=await sheetToCanvas(2.1);
  const jpegBytes=dataUrlBytes(canvas.toDataURL('image/jpeg',0.96));
  const pdf=makeSinglePageJpegPdf(jpegBytes,canvas.width,canvas.height);
  downloadBlob(pdf,sheetFileStem()+'.pdf');
});
$('#downloadSheetDocBtn').onclick=e=>runSheetDownload(e.currentTarget,async()=>{
  const doc=await makeSheetDocBlob();
  downloadBlob(doc,sheetFileStem()+'.doc');
});

const dbPut=(id,blob)=>workspace.photos.put(id,blob);
const dbGet=id=>workspace.photos.get(id);
const dbDelete=id=>workspace.photos.remove(id);
const dbClear=()=>workspace.photos.clear();
const dbEntries=()=>workspace.photos.entries();

// ---------- Camera/photo ----------
$('#scanQuiz').onchange=e=>{resetScan();state.activeQuizId=e.target.value;saveMeta();refreshSelectors()};
$('#photoInput').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';resetScan();
  const session=state.scanSession;setStatus('Reading the sheet…');
  try{
    const img=await blobToImage(file);if(session!==state.scanSession)return;
    const result=analyzeImage(img);
    if(!result.ok){setStatus(scanMessages[result.reason],true);return}
    await showScan(result.scan,file);
  }catch(error){
    if(session===state.scanSession)setStatus('This photo could not be read. Choose a clear photo of one complete sheet.',true);
  }
};
function blobToImage(blob){
  return new Promise((resolve,reject)=>{
    const img=new Image();const u=URL.createObjectURL(blob);
    img.onload=()=>{URL.revokeObjectURL(u);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(u);reject(new Error('Unreadable photo'))};img.src=u;
  });
}
function androidCall(name,...args){
  try{
    if(window.AndroidBridge && typeof window.AndroidBridge[name]==='function') window.AndroidBridge[name](...args);
  }catch(e){}
}
function setCameraStatus(text,kind=''){
  const el=$('#cameraStatus'); if(!el)return;
  el.textContent=text;el.className='camera-status'+(kind?' '+kind:'');
}
function clearLiveDetection(){
  const c=$('#scannerDetectCanvas');if(!c)return;
  const g=c.getContext('2d');g.clearRect(0,0,c.width,c.height);
}
function drawLiveDetection(result){
  const c=$('#scannerDetectCanvas'),v=$('#video');
  if(!c||!v||!result?.markers||!result?.work)return clearLiveDetection();
  const bw=c.clientWidth||innerWidth,bh=c.clientHeight||innerHeight,dpr=Math.max(1,devicePixelRatio||1);
  if(c.width!==Math.round(bw*dpr)||c.height!==Math.round(bh*dpr)){c.width=Math.round(bw*dpr);c.height=Math.round(bh*dpr)}
  const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,bw,bh);
  const sw=v.videoWidth||result.work.width,sh=v.videoHeight||result.work.height,fit=Math.min(bw/sw,bh/sh),ox=(bw-sw*fit)/2,oy=(bh-sh*fit)/2;
  const point=p=>({x:ox+p.x*(sw/result.work.width)*fit,y:oy+p.y*(sh/result.work.height)*fit});
  const corners=result.markers.map(point);
  g.strokeStyle='#00e676';g.fillStyle='#00e676';g.lineWidth=3;g.shadowColor='rgba(0,230,118,.75)';g.shadowBlur=10;
  g.beginPath();corners.forEach((p,i)=>i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y));g.closePath();g.stroke();
  corners.forEach(p=>{g.beginPath();g.arc(p.x,p.y,14,0,Math.PI*2);g.stroke();g.beginPath();g.arc(p.x,p.y,4,0,Math.PI*2);g.fill()});
  if(result.codeRect&&result.H){
    const r=result.codeRect,code=[mapH(result.H,r.x,r.y),mapH(result.H,r.x+r.w,r.y),mapH(result.H,r.x+r.w,r.y+r.h),mapH(result.H,r.x,r.y+r.h)].map(point);
    g.lineWidth=4;g.beginPath();code.forEach((p,i)=>i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y));g.closePath();g.stroke();
    const x=Math.min(...code.map(p=>p.x)),y=Math.min(...code.map(p=>p.y));
    g.shadowBlur=0;g.font='800 13px Arial';const label=result.barcodeFound?'FORM CODE FOUND':'SHEET FOUND',tw=g.measureText(label).width;
    g.fillStyle='rgba(0,120,60,.92)';g.fillRect(x,Math.max(4,y-27),tw+18,23);g.fillStyle='#fff';g.fillText(label,x+9,Math.max(20,y-10));
  }
  g.setTransform(1,0,0,1,0,0);
}
function openCameraOverlay(){
  const o=$('#cameraOverlay');o.classList.add('open');o.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';androidCall('enterScannerFullscreen');
}
function closeCameraOverlay(){
  const o=$('#cameraOverlay');o.classList.remove('open');o.setAttribute('aria-hidden','true');
  document.body.style.overflow='';androidCall('exitScannerFullscreen');
}
$('#liveCameraBtn').onclick=startLiveScanner;
async function startLiveScanner(){
  const quiz=getQuiz($('#scanQuiz').value);
  if(quiz.key.every(x=>!x)){setStatus(scanMessages['no-key'],true);return}
  if(!navigator.mediaDevices?.getUserMedia){
    setStatus('Live camera is unavailable here. Choose an existing photo to scan.',true);return;
  }
  resetScan();
  const session=state.scanSession;
  $('#scanHint').textContent=quiz.n<=30?'Center one copy in the yellow guide':'Center the full sheet in the yellow guide';
  $('#scannerGuide').style.aspectRatio=quiz.n<=30?'1000 / 647':'1000 / 1294';
  openCameraOverlay();setCameraStatus('Starting rear camera…');
  try{
    const stream=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false
    });
    if(session!==state.scanSession){stream.getTracks().forEach(t=>t.stop());return}
    state.stream=stream;
    const video=$('#video');video.srcObject=stream;await video.play();
    if(session!==state.scanSession)return;
    setCameraStatus(quiz.n<=30?'Aim the yellow guide at one copy. Keep its barcode visible.':'Keep the whole sheet and its barcode in view.');
    scheduleLiveScan(300);
  }catch(error){
    if(session!==state.scanSession)return;
    stopCamera();setStatus('The camera could not start. Check camera permission or choose an existing photo.',true);
  }
}
function scheduleLiveScan(delay=330){
  clearTimeout(state.liveScanTimer);
  if(state.stream)state.liveScanTimer=setTimeout(runLiveScanFrame,delay);
}
function liveGuideFocus(video){
  const view=video.getBoundingClientRect(),guide=$('#scannerGuide').getBoundingClientRect();
  const fit=Math.min(view.width/video.videoWidth,view.height/video.videoHeight);
  const width=video.videoWidth*fit,height=video.videoHeight*fit;
  return {x:(guide.left+guide.width/2-view.left-(view.width-width)/2)/width,
          y:(guide.top+guide.height/2-view.top-(view.height-height)/2)/height};
}
function previewReading(result){
  return {mode:result.scan.layoutMode,rows:result.scan.confidence,
    corners:result.markers.map(p=>({x:p.x/result.work.width,y:p.y/result.work.height}))};
}
function sameLiveSheet(a,b){
  if(!a||a.mode!==b.mode||a.rows.length!==b.rows.length)return false;
  const tolerance=distance(a.corners[0],a.corners[2])*.045;
  if(a.corners.some((p,i)=>distance(p,b.corners[i])>tolerance))return false;
  const changes=a.rows.filter((r,i)=>r.level==='high'&&b.rows[i].level==='high'&&r.answer!==b.rows[i].answer);
  return changes.length<=Math.max(1,Math.floor(a.rows.length*.08));
}
function confirmLiveRows(rows,frames){
  rows.forEach((row,i)=>{
    if(row.level!=='high')return;
    const observations=frames.map(f=>f.rows[i]);
    const agrees=observations.filter(r=>r.level==='high'&&r.answer===row.answer).length;
    if(agrees<2 || observations.some(r=>(r.level==='high'||r.level==='multi')&&r.answer!==row.answer))row.level='low';
  });
}
async function runLiveScanFrame(){
  if(!state.stream||state.liveScanBusy)return;
  const video=$('#video'),session=state.scanSession;
  if(video.readyState<2||!video.videoWidth){scheduleLiveScan();return}
  state.liveScanBusy=true;
  try{
    const frame=document.createElement('canvas');
    frame.width=video.videoWidth;frame.height=video.videoHeight;
    frame.getContext('2d').drawImage(video,0,0);
    const focus=liveGuideFocus(video),result=analyzeImage(frame,{silent:true,focus});
    if(!result.ok){
      state.liveFrames=[];
      clearLiveDetection();setCameraStatus(scanMessages[result.reason]);scheduleLiveScan();return;
    }
    drawLiveDetection(result);
    const reading=previewReading(result);
    if(!sameLiveSheet(state.liveFrames[state.liveFrames.length-1],reading))state.liveFrames=[];
    state.liveFrames.push(reading);
    if(state.liveFrames.length<3){setCameraStatus('Sheet found. Hold still…','found');scheduleLiveScan();return}
    const final=analyzeImage(frame,{focus});
    if(!final.ok || !sameLiveSheet(reading,previewReading(final))){
      state.liveFrames=[];setCameraStatus('Move closer and hold the sheet steady.');scheduleLiveScan();return;
    }
    confirmLiveRows(final.scan.confidence,state.liveFrames);
    const blob=await canvasBlob(frame,'image/jpeg',.94);
    if(session!==state.scanSession)return;
    stopCamera();await showScan(final.scan,blob);
  }catch(error){
    if(session===state.scanSession){setCameraStatus('Hold the sheet steady and try again.');scheduleLiveScan()}
  }finally{
    if(session===state.scanSession)state.liveScanBusy=false;
  }
}
$('#stopCamBtn').onclick=()=>stopCamera();
function stopCamera(){
  state.scanSession++;clearTimeout(state.liveScanTimer);state.liveScanTimer=null;state.liveScanBusy=false;
  state.liveFrames=[];
  if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null}
  $('#video').srcObject=null;clearLiveDetection();closeCameraOverlay();
}
function resetScan(){
  stopCamera();state.currentScan=null;
  $('#resultArea').replaceChildren();$('#resultCard').style.display='none';
}

function setStatus(t,bad=false,good=false){
  const el=$('#scanStatus');el.textContent=t;el.className='notice'+(bad?' bad':good?' good':'');
}

// ---------- OMR scanner ----------
function makeCanvas(img,maxDim=1500){
  const iw=img.naturalWidth||img.width, ih=img.naturalHeight||img.height;
  const scale=Math.min(1,maxDim/Math.max(iw,ih));
  const c=document.createElement('canvas');c.width=Math.round(iw*scale);c.height=Math.round(ih*scale);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;
}
function grayscale(data){
  const pixels=new Uint8Array(data.width*data.height),rgba=data.data;
  for(let i=0,j=0;i<pixels.length;i++,j+=4){
    pixels[i]=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2])>>8;
  }
  return {pixels,w:data.width,h:data.height};
}

function printedComponents(image){
  const {pixels,w,h}=image,stride=w+1;
  const sums=new Uint32Array(stride*(h+1));
  for(let y=0;y<h;y++){
    let row=0;
    for(let x=0;x<w;x++){
      row+=pixels[y*w+x];
      const index=(y+1)*stride+x+1;
      sums[index]=row+sums[index-stride];
    }
  }
  // A black square must be darker than the paper close to it, even in shadow.
  const radius=Math.max(12,Math.round(Math.min(w,h)*.045)),mask=new Uint8Array(pixels.length);
  for(let y=0;y<h;y++){
    const top=Math.max(0,y-radius),bottom=Math.min(h,y+radius+1);
    for(let x=0;x<w;x++){
      const left=Math.max(0,x-radius),right=Math.min(w,x+radius+1);
      const sum=sums[bottom*stride+right]-sums[top*stride+right]-sums[bottom*stride+left]+sums[top*stride+left];
      if((pixels[y*w+x]+8)*(bottom-top)*(right-left)<sum*.74)mask[y*w+x]=1;
    }
  }
  const queue=new Int32Array(pixels.length),candidates=[];
  const shortest=Math.min(w,h),maxSide=shortest*.16;
  for(let start=0;start<mask.length;start++){
    if(!mask[start])continue;
    let count=1,head=0,sumX=0,sumY=0,minX=w,minY=h,maxX=0,maxY=0;
    queue[0]=start;mask[start]=0;
    while(head<count){
      const i=queue[head++],y=Math.floor(i/w),x=i-y*w;
      sumX+=x;sumY+=y;
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      if(x>0&&mask[i-1]){mask[i-1]=0;queue[count++]=i-1}
      if(x<w-1&&mask[i+1]){mask[i+1]=0;queue[count++]=i+1}
      if(y>0&&mask[i-w]){mask[i-w]=0;queue[count++]=i-w}
      if(y<h-1&&mask[i+w]){mask[i+w]=0;queue[count++]=i+w}
    }
    const width=maxX-minX+1,height=maxY-minY+1,fill=count/(width*height);
    if(minX===0||minY===0||maxX===w-1||maxY===h-1)continue;
    if(Math.min(width,height)<2||Math.max(width,height)>maxSide||count<7||fill<.31)continue;
    // Moments give a stripe's or corner's width along the sheet, including when rotated.
    const x=sumX/count,y=sumY/count;
    let xx=0,xy=0,yy=0;
    for(let j=0;j<count;j++){
      const py=Math.floor(queue[j]/w),dx=queue[j]-py*w-x,dy=py-y;
      xx+=dx*dx;xy+=dx*dy;yy+=dy*dy;
    }
    candidates.push({x,y,count,width,height,fill,xx:xx/count,xy:xy/count,yy:yy/count});
  }
  return candidates.sort((a,b)=>b.count-a.count);
}
function markerCandidates(image,parts=printedComponents(image)){
  const side=Math.min(image.w,image.h);
  return parts.filter(p=>Math.min(p.width,p.height)>=Math.max(5,side*.005)&&
    Math.max(p.width,p.height)<=side*.12&&p.width/p.height>=.50&&p.width/p.height<=2&&p.fill>=.44).slice(0,32);
}

function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}

function markerQuads(image,definitions,parts){
  const pool=markerCandidates(image,parts),ranked=definitions.map(()=>[]);
  for(let a=0;a<pool.length-3;a++)for(let b=a+1;b<pool.length-2;b++)
    for(let c=b+1;c<pool.length-1;c++)for(let d=c+1;d<pool.length;d++){
      if(pool[d].count<pool[a].count*.27)break;
      const points=[pool[a],pool[b],pool[c],pool[d]];
      const cx=points.reduce((s,p)=>s+p.x,0)/4,cy=points.reduce((s,p)=>s+p.y,0)/4;
      points.sort((p,q)=>Math.atan2(p.y-cy,p.x-cx)-Math.atan2(q.y-cy,q.x-cx));
      const sides=points.map((p,i)=>distance(p,points[(i+1)%4]));
      const opposite=Math.min(sides[0],sides[2])/Math.max(sides[0],sides[2])*
                     Math.min(sides[1],sides[3])/Math.max(sides[1],sides[3]);
      if(opposite<.40)continue;
      let twiceArea=0,convex=true;
      for(let i=0;i<4;i++){
        const p=points[i],q=points[(i+1)%4],r=points[(i+2)%4];
        if((q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x)<=0){convex=false;break}
        twiceArea+=p.x*q.y-p.y*q.x;
      }
      if(!convex||twiceArea<image.w*image.h*.09)continue;
      // Ratios of printed area to marker ink are stable across camera distance and rotation.
      const ink=points.reduce((sum,p)=>sum+p.count,0)/4;
      const density=twiceArea/(2*ink);
      definitions.forEach((def,i)=>{
        const logError=Math.abs(Math.log(density/def.areaRatio));
        if(logError>.54)return;
        const score=opposite+.45*(pool[d].count/pool[a].count)-2.6*logError;
        const list=ranked[i];
        if(list.length===10 && score<=list[9].score)return;
        list.push({points,score,cx,cy});
        list.sort((x,y)=>y.score-x.score);
        if(list.length>10)list.pop();
      });
    }
  return ranked;
}

function solve(A,b){
  const n=b.length;
  for(let i=0;i<n;i++){
    let m=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[m][i]))m=r;
    [A[i],A[m]]=[A[m],A[i]];[b[i],b[m]]=[b[m],b[i]];
    const p=A[i][i];if(Math.abs(p)<1e-11)return null;
    for(let c=i;c<n;c++)A[i][c]/=p;b[i]/=p;
    for(let r=0;r<n;r++)if(r!==i){
      const f=A[r][i];for(let c=i;c<n;c++)A[r][c]-=f*A[i][c];b[r]-=f*b[i];
    }
  }return b;
}
function homography(src,dst){
  const A=[],b=[];
  for(let i=0;i<4;i++){
    const {x,y}=src[i],u=dst[i].x,v=dst[i].y;
    A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);
    A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v);
  }
  const h=solve(A,b);return h?[...h,1]:null;
}
function mapH(H,x,y){
  const z=H[6]*x+H[7]*y+H[8];return {x:(H[0]*x+H[1]*y+H[2])/z,y:(H[3]*x+H[4]*y+H[5])/z};
}
function grayAt(image,H,x,y){
  const z=H[6]*x+H[7]*y+1;
  const u=(H[0]*x+H[1]*y+H[2])/z,v=(H[3]*x+H[4]*y+H[5])/z;
  if(!(u>=0&&v>=0&&u<image.w-1&&v<image.h-1))return NaN;
  const ix=Math.floor(u),iy=Math.floor(v),fx=u-ix,fy=v-iy,j=iy*image.w+ix,d=image.pixels;
  return (1-fy)*(d[j]*(1-fx)+d[j+1]*fx)+fy*(d[j+image.w]*(1-fx)+d[j+image.w+1]*fx);
}
const ringDirections=Array.from({length:12},(_,i)=>{
  const angle=(i+.5)*Math.PI/6;return {x:Math.cos(angle),y:Math.sin(angle)};
});
function contrast(paper,ink){return Math.max(0,(paper-ink)/Math.max(32,paper))}

function printedCircle(image,H,p){
  let edges=0;
  for(const dir of ringDirections){
    const sample=r=>grayAt(image,H,p.x+dir.x*r,p.y+dir.y*r);
    const paper=sample(p.r*1.48),ink=Math.min(sample(p.r-1),sample(p.r),sample(p.r+1));
    if(contrast(paper,ink)>.048)edges++;
  }
  return edges>=7;
}
function gridSupport(image,H,layout){
  // Empty printed outlines establish the layout independently of the pupil's answers.
  let hits=0;
  const rows=Math.min(16,layout.length);
  for(let i=0;i<rows;i++){
    const row=layout[rows===1?0:Math.round(i*(layout.length-1)/(rows-1))];
    for(const p of [row[0],row[row.length-1]])if(printedCircle(image,H,p))hits++;
  }
  return hits/(2*rows);
}
function extraBubbles(image,H,def,q){
  // Sheets printed before the layout code can still show a fifth column or extra rows.
  const layout=def.layout;
  if(quizLetters(q).length===4){
    const fifth=layout.map(row=>{
      const p=row[3];return [{...p,x:p.x+(p.x-row[2].x)}];
    });
    if(gridSupport(image,H,fifth)>.72)return true;
  }
  const firstColumn=layout.slice(0,Math.ceil(q.n/2));
  for(const count of [10,20,30,40,50,60]){
    if(count<=q.n || (def.code && (q.n<=30)!==(count<=30)))continue;
    const rows=def.makeLayout({...q,n:count}).slice(0,count/2);
    const extra=rows.filter(row=>firstColumn.every(r=>Math.abs(r[0].y-row[0].y)>row[0].r*1.24));
    if(extra.length>=2 && gridSupport(image,H,extra)>.78)return true;
  }
  return false;
}

function stripeSamples(image,H,code,length){
  return Array.from({length},(_,i)=>{
    let total=0;
    for(const x of [.34,.66])for(const y of [.28,.5,.72]){
      total+=grayAt(image,H,code.x+(i+x)*code.module,code.y+y*code.h);
    }
    return total/6;
  });
}
function readFormCode(image,H,code){
  const values=stripeSamples(image,H,code,FORM_CODE_BITS.length);
  let white=0,black=0,ones=0;
  FORM_CODE_BITS.forEach((bit,i)=>{if(bit){black+=values[i];ones++}else white+=values[i]});
  black/=ones;white/=values.length-ones;
  if(white-black<25)return null;
  const boundary=(white+black)/2;
  const errors=values.filter((v,i)=>Number(v<boundary)!==FORM_CODE_BITS[i]).length;
  return errors<=2?{quality:(1-errors/values.length)*contrast(white,black)}:null;
}
function sizeCodeStatus(image,H,code,q){
  const spec=sizeCodeSpec(code),expected=sizeCodeBits(q,code),values=stripeSamples(image,H,spec,expected.length);
  // Old v1.4 forms have plain paper here. New forms use a guard and complementary bit pairs.
  const range=Math.max(...values)-Math.min(...values);
  if(range<25)return 'absent';
  const mid=(Math.min(...values)+Math.max(...values))/2,bits=values.map(v=>Number(v<mid));
  const transitions=bits.slice(1).filter((v,i)=>v!==bits[i]).length;
  if(transitions<3)return 'absent'; // Smooth illumination changes on older, unprinted paper.
  return bits.every((v,i)=>v===expected[i])?'match':'mismatch';
}
function bubbleInk(image,H,p){
  const ink=[];
  for(const dir of ringDirections){
    const sample=r=>grayAt(image,H,p.x+dir.x*p.r*r,p.y+dir.y*p.r*r);
    // Extrapolate a darkening edge from two paper samples outside the printed ring.
    const near=sample(1.30),far=sample(1.62);
    const paper=near-Math.max(0,Math.min(near*.14,(far-near)*1.5));
    ink.push(contrast(paper,sample(.42)),contrast(paper,sample(.68)));
  }
  ink.sort((a,b)=>a-b);
  // A printed letter only darkens a few pixels. Broad pencil shading changes the whole disk.
  let sum=0;
  for(let i=3;i<ink.length-4;i++)sum+=ink[i];
  return sum/(ink.length-7);
}
function readRow(image,H,row){
  const ranked=row.map(p=>({label:p.label,ink:bubbleInk(image,H,p)})).sort((a,b)=>b.ink-a.ink);
  const [first,second]=ranked;
  if(first.ink<.07)return {answer:null,level:'blank'};
  if(second.ink>=.19)return {answer:'MULTI',level:'multi'};
  const clear=first.ink>=.225 && second.ink<.095 && first.ink-second.ink>=.15;
  return {answer:first.label,level:clear?'high':'low'};
}

function scanLayouts(q){
  const half=q.n<=30;
  const clear=half?CLEAR_COMPACT:CLEAR_FULL;
  const definitions=[
    {template:clear,code:half?CLEAR_COMPACT_CODE:CLEAR_FULL_CODE,markerSize:CLEAR_MARKER,
     mode:half?'qg2-half':'qg2-letter',makeLayout:clearBubbleLayout,
     areaRatio:832*(clear.markerCenters[2].y-clear.markerCenters[0].y)/(CLEAR_MARKER*CLEAR_MARKER)},
    {template:half?COMPACT_TEMPLATE:FULL_TEMPLATE,code:half?COMPACT_CODE:FULL_CODE,
     mode:half?'compact-v1.4':'letter-v1.4',makeLayout:half?compactBubbleLayout:fullLetterBubbleLayout,
     areaRatio:916*(half?546:1210)/(24*24)},
    {template:V13_TEMPLATE,makeLayout:v13BubbleLayout,mode:'adaptive-v1.3',areaRatio:926*1326/(22*22)},
    {template:V13_TEMPLATE,makeLayout:legacyBubbleLayout,mode:'legacy-v1.2',areaRatio:926*1326/(22*22)},
    {template:V13_TEMPLATE,makeLayout:quiz=>legacyBubbleLayout(quiz,43,13.5),mode:'legacy-wide',areaRatio:926*1326/(22*22)}
  ];
  return definitions.map(def=>({...def,layout:def.makeLayout(q)}));
}
// A margin-clipped print can keep its two barcodes and most of each corner.
// The uneven stripe spacing supplies sheet orientation and scale independently of corner area.
function codeRunCenters(){
  const runs=[];
  for(let i=0;i<FORM_CODE_BITS.length;){
    if(!FORM_CODE_BITS[i]){i++;continue}
    const start=i;while(FORM_CODE_BITS[i])i++;
    runs.push({at:(i+start)/2,width:i-start});
  }
  return runs;
}
const codeRuns=codeRunCenters();
function stripeAnchors(parts,image,code){
  const stripes=parts.filter(p=>p.fill>=.36&&Math.max(p.width,p.height)>=7).slice(0,280);
  const ends=stripes.slice(0,150),anchors=[];
  const start=codeRuns[0].at,end=codeRuns[codeRuns.length-1].at,span=end-start;
  for(const a of ends)for(const b of ends){
    if(a===b || b.count<a.count*.55 || b.count>a.count*1.80)continue;
    const vx=(b.x-a.x)/span,vy=(b.y-a.y)/span,unit=Math.hypot(vx,vy);
    if(unit<1.45 || unit>Math.min(image.w,image.h)*.033)continue;
    const perUnit=(a.count+b.count)/4;
    const density=perUnit/(unit*unit*code.h/code.module);
    if(density<.48 || density>1.85)continue;
    // Check the distinctive three-module stripe before searching for all the other bars.
    const center=codeRuns.find(r=>r.width===3);
    const closest=run=>{
      const x=a.x+(run.at-start)*vx,y=a.y+(run.at-start)*vy;
      const size=perUnit*run.width,limit=(unit*.66+1)**2;
      let best=null,dist=limit;
      for(const p of stripes){
        if(p.count>size*1.65 || p.count<size*.53)continue;
        const d=(p.x-x)**2+(p.y-y)**2;
        if(d<dist){dist=d;best=p;}
      }
      return best;
    };
    if(!closest(center))continue;
    const samples=codeRuns.map((r,i)=>i===0?a:i===codeRuns.length-1?b:closest(r));
    if(samples.filter(Boolean).length<7)continue;
    let t=0,x=0,y=0,n=0;
    samples.forEach((p,i)=>{if(p){t+=codeRuns[i].at;x+=p.x;y+=p.y;n++;}});
    t/=n;x/=n;y/=n;
    let tt=0,tx=0,ty=0;
    samples.forEach((p,i)=>{if(p){const d=codeRuns[i].at-t;tt+=d*d;tx+=d*(p.x-x);ty+=d*(p.y-y);}});
    const dx=tx/tt,dy=ty/tt;
    const at=v=>({x:x+(v-t)*dx,y:y+(v-t)*dy});
    anchors.push({at,dx:dx/code.module,dy:dy/code.module,count:n});
  }
  return anchors.sort((a,b)=>b.count-a.count).slice(0,12);
}
function projectedWidth(p,ux,uy){
  return Math.sqrt(Math.max(1,12*(p.xx*ux*ux+2*p.xy*ux*uy+p.yy*uy*uy)+1));
}
function refineBubbleGrid(image,H,layout){
  // Use the faint printed outlines around several neighboring choices. Do not use an answer key.
  const split=Math.ceil(layout.length/2),source=[],target=[];
  for(const group of [layout.slice(0,split),layout.slice(split)]){
    if(group.length<2)return H;
    for(const rows of [group.slice(0,2),group.slice(-2)]){
      const sample=rows.flatMap(row=>[row[0],row[Math.floor(row.length/2)],row[row.length-1]]);
      const center={x:sample.reduce((sum,p)=>sum+p.x,0)/sample.length,y:sample.reduce((sum,p)=>sum+p.y,0)/sample.length};
      const radius=sample[0].r;
      let best=-Infinity,bx=0,by=0;
      for(const fy of [0,-.32,.32,-.65,.65])for(const fx of [0,-.32,.32,-.65,.65]){
        let strength=0;
        for(const p of sample){
          const x=p.x+fx*radius,y=p.y+fy*radius;
          for(let k=0;k<ringDirections.length;k+=2){
            const dir=ringDirections[k],dx=radius*dir.x,dy=radius*dir.y;
            const outside=grayAt(image,H,x+dx*1.46,y+dy*1.46),inside=grayAt(image,H,x+dx*.62,y+dy*.62);
            const ring=grayAt(image,H,x+dx,y+dy);
            strength+=Math.max(0,Math.min(.30,(Math.min(outside,inside)-ring)/Math.max(32,outside)));
          }
        }
        strength=strength/sample.length-(fx*fx+fy*fy)*.018;
        if(strength>best){best=strength;bx=fx*radius;by=fy*radius;}
      }
      source.push(center);target.push(mapH(H,center.x+bx,center.y+by));
    }
  }
  return homography(source,target)||H;
}
function fitsPrintedGrid(image,H,layout,minSupport){
  const support=gridSupport(image,H,layout);
  if(support<minSupport)return 0;
  // Require visible rings in both columns, including at their bottom ends where drift is largest.
  const half=Math.ceil(layout.length/2);
  for(const group of [layout.slice(0,half),layout.slice(half)]){
    if(group.length && gridSupport(image,H,group.slice(-Math.max(2,Math.ceil(group.length/3))))<.50)return 0;
  }
  return support;
}
function locateByStripes(image,q,def,parts){
  const {code,template,layout}=def,src=template.markerCenters,matches=[];
  let wrongSize=false;
  const barsMid=code.y+code.h/2,mid=FORM_CODE_BITS.length/2;
  const leftAt=codeRuns[0].at,rightAt=codeRuns[codeRuns.length-1].at;
  const lineSrc=[leftAt,rightAt].map(t=>({x:code.x+code.module*t,y:barsMid}));
  for(const anchor of stripeAnchors(parts,image,code)){
    const {dx,dy}=anchor,scale=Math.hypot(dx,dy),ux=dx/scale,uy=dy/scale;
    const midPoint=anchor.at(mid),midX=code.x+mid*code.module;
    const predicted=src.map(p=>({x:midPoint.x+dx*(p.x-midX)-dy*(p.y-barsMid),y:midPoint.y+dy*(p.x-midX)+dx*(p.y-barsMid)}));
    const side=scale*(def.markerSize||24);
    const near=predicted.map((pos,i)=>{
      const reach=scale*(i<2?105:Math.max(125,(src[i].y-barsMid)*.32));
      const list=[];
      for(const p of parts){
        const dist=distance(pos,p);
        if(dist>reach || p.count<side*side*.20 || p.count>side*side*1.75 || p.fill<.42)continue;
        const width=projectedWidth(p,ux,uy),height=projectedWidth(p,-uy,ux);
        if(width<side*.24 || width>side*1.50 || height<side*.40 || height>side*1.55)continue;
        // On narrow printer margins only the inward half of a corner may survive.
        const sx=width<side*.80 ? (i===0||i===3?-1:1)*(side-width)/2 : 0;
        const sy=height<side*.73 ? (i<2?-1:1)*(side-height)/2 : 0;
        list.push({x:p.x+sx*ux-sy*uy,y:p.y+sx*uy+sy*ux,rank:dist/side+Math.abs(Math.log(height/side))});
      }
      return list.sort((a,b)=>a.rank-b.rank).slice(0,4);
    });
    if(near.filter(arr=>arr.length).length<3)continue;
    const ends=[anchor.at(leftAt),anchor.at(rightAt)];
    function consider(H){
      if(!H)return;
      const markers=src.map(p=>mapH(H,p.x,p.y));
      const tolerance=side*.85;
      if(markers.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return;
      if(near.filter((list,i)=>list.some(point=>distance(point,markers[i])<tolerance)).length<3)return;
      if(lineSrc.some((p,i)=>distance(mapH(H,p.x,p.y),ends[i])>scale*2.6))return;
      const signature=readFormCode(image,H,code);if(!signature)return;
      const status=sizeCodeStatus(image,H,code,q);
      if(status==='mismatch'){wrongSize=true;return}
      if(code.format==='QG2'&&status!=='match')return;
      const fine=refineBubbleGrid(image,H,layout);
      const minimum=status==='match' ? .62 : .80;
      const baseSupport=fitsPrintedGrid(image,H,layout,minimum);
      const fineSupport=fitsPrintedGrid(image,fine,layout,minimum);
      const support=Math.max(baseSupport,fineSupport);
      if(!support)return;
      if(fineSupport>=baseSupport)H=fine;
      if(status==='absent'&&extraBubbles(image,H,def,q))return;
      const cx=markers.reduce((a,p)=>a+p.x/4,0),cy=markers.reduce((a,p)=>a+p.y/4,0);
      const hit={def,H,markers,cx,cy,sizeStatus:status,score:support+signature.quality};
      const old=matches.findIndex(other=>Math.hypot(other.cx-cx,other.cy-cy)<side*3);
      if(old<0)matches.push(hit);else if(hit.score>matches[old].score)matches[old]=hit;
    }
    // Prefer the long baseline between the header and bottom corners.
    for(const bl of near[3])for(const br of near[2])
      consider(homography([...lineSrc,src[2],src[3]],[...ends,br,bl]));
    if(matches.some(m=>distance(mapH(m.H,midX,barsMid),midPoint)<side))continue;
    for(const tl of near[0])for(const tr of near[1])for(const i of [2,3])for(const bottom of near[i])
      consider(homography([src[0],src[1],src[i],{x:midX,y:barsMid}],[tl,tr,bottom,midPoint]));
  }
  return {matches,wrongSize};
}

function containsGuide(markers,point){
  if(!point)return true;
  return markers.every((p,i)=>{
    const b=markers[(i+1)%4];
    return (b.x-p.x)*(point.y-p.y)-(b.y-p.y)*(point.x-p.x)>=0;
  });
}
function locateForm(image,q,focus=null){
  const definitions=scanLayouts(q),parts=printedComponents(image),quads=markerQuads(image,definitions,parts);
  let matches=[];let invalidSize=false,foundCode=false;
  const point=focus&&{x:focus.x*image.w,y:focus.y*image.h};
  definitions.forEach((def,di)=>{
    const {template,layout,code}=def,src=template.markerCenters;
    const aspect=distance(src[0],src[1])/distance(src[0],src[3]);
    for(const quad of quads[di]){
      for(let turn=0;turn<4;turn++){
        const markers=quad.points.map((_,i)=>quad.points[(i+turn)%4]);
        const observed=(distance(markers[0],markers[1])+distance(markers[2],markers[3]))/
                       (distance(markers[1],markers[2])+distance(markers[3],markers[0]));
        if(Math.abs(Math.log(observed/aspect))>.42)continue;
        const H=homography(src,markers);if(!H)continue;
        let codeQuality=0,sizeStatus='absent';
        if(code){
          const signature=readFormCode(image,H,code);
          if(!signature)continue;
          foundCode=true;
          sizeStatus=sizeCodeStatus(image,H,code,q);
          if(sizeStatus==='mismatch'){invalidSize=true;continue}
          if(code.format==='QG2'&&sizeStatus!=='match')continue;
          codeQuality=signature.quality;
        }else if(foundCode)continue;
        const support=gridSupport(image,H,layout);
        if(support<(code ? .72 : .80))continue;
        matches.push({def,markers,H,sizeStatus,cx:quad.cx,cy:quad.cy,score:support+.08*quad.score+codeQuality});
      }
    }
  });
  if(!matches.some(m=>containsGuide(m.markers,point))){
    for(const def of definitions.filter(d=>d.code)){
      const recovered=locateByStripes(image,q,def,parts);
      matches.push(...recovered.matches);invalidSize=invalidSize||recovered.wrongSize;
    }
  }
  if(invalidSize&&!matches.length)return {ok:false,reason:'layout'};
  if(point && matches.length){
    matches=matches.filter(m=>containsGuide(m.markers,point));
    if(!matches.length)return {ok:false,reason:'aim'};
  }
  matches.sort((a,b)=>b.score-a.score);
  const best=matches[0];
  if(!best)return {ok:false,reason:foundCode?'layout':quads.some(arr=>arr.length)?'alignment':'markers'};
  for(const other of matches.slice(1)){
    if(best.def.code&&other.def.code&&Math.hypot(best.cx-other.cx,best.cy-other.cy)>distance(best.markers[0],best.markers[2])*.24){
      return {ok:false,reason:'multiple-sheets'};
    }
    // Symmetric legacy forms get their direction from the printed grid. Refuse a genuine tie.
    if(!best.def.code && best.score-other.score<.025 &&
       (best.def.mode!==other.def.mode||distance(best.markers[0],other.markers[0])>8)){
      return {ok:false,reason:'alignment'};
    }
  }
  if(best.sizeStatus==='absent'&&extraBubbles(image,best.H,best.def,q))return {ok:false,reason:'layout'};
  const {layout}=best.def;
  for(const row of [layout[0],layout[layout.length-1]]){
    const p=row[0],center=mapH(best.H,p.x,p.y);
    if(Math.min(distance(center,mapH(best.H,p.x+p.r,p.y)),distance(center,mapH(best.H,p.x,p.y+p.r)))<3){
      return {ok:false,reason:'small'};
    }
  }
  return {ok:true,...best};
}
const scanMessages={
  'no-key':'Record the answer key before scanning.',
  markers:'Keep all four black squares visible and move closer to one sheet.',
  small:'Move closer so individual bubbles are clear. Keep the four squares in view.',
  aim:'Center the yellow guide on the copy you want to scan.',
  alignment:'Keep the printed barcode and both bubble columns in view. Hold steady or use a photo.',
  layout:'Check the quiz length and answer choices. Keep the printed form code clear when you retake the photo.',
  'multiple-sheets':'Two answer sheets are visible. Crop the photo to the copy you want to grade.'
};
function analyzeImage(img,{silent=false,focus=null,quiz=getQuiz($('#scanQuiz').value)}={}){
  if(quiz.key.every(x=>!x))return {ok:false,reason:'no-key'};
  const work=makeCanvas(img,silent?1080:1650),ctx=work.getContext('2d',{willReadFrequently:true});
  const image=grayscale(ctx.getImageData(0,0,work.width,work.height));
  const found=locateForm(image,quiz,focus);if(!found.ok)return found;
  const {def,markers,H}=found,confidence=def.layout.map(row=>readRow(image,H,row));
  const scan={quizId:quiz.id,quiz:{...quiz,key:quiz.key.slice()},answers:confidence.map(r=>r.answer),confidence,H,layout:def.layout,work,layoutMode:def.mode};
  const codeRect=def.code?{x:def.code.x-3,y:def.code.y-3,w:FORM_CODE_BITS.length*def.code.module+6,h:def.code.h+6}:null;
  return {ok:true,scan,markers,H,work,barcodeFound:!!def.code,codeRect};
}

async function showScan(scan,blob){
  scan.blob=blob;state.currentScan=scan;
  renderResult();
  if(pendingItems(scan).length){
    setStatus('Check the highlighted items before saving this score.');
  }else{
    setStatus('Sheet read. Your result is below.',false,true);
    if($('#autoSave').checked)await saveCurrentScan(true);
  }
  if(state.currentScan===scan)$('#resultCard').scrollIntoView({behavior:'smooth',block:'start'});
}
function pendingItems(scan){
  const key=getQuiz(scan.quizId).key;
  return scan.confidence.flatMap((r,i)=>key[i] && r.level!=='high' && !r.reviewed ? [i] : []);
}
function drawItemCrop(canvas,scan,index){
  // Three nearby points map the photographed row into an upright, magnified strip.
  const row=scan.layout[index],left=row[0].x-row[0].r*1.7,right=row[row.length-1].x+row[0].r*1.7;
  const top=row[0].y-row[0].r*1.5,bottom=row[0].y+row[0].r*1.5;
  const a=mapH(scan.H,left,top),b=mapH(scan.H,right,top),c=mapH(scan.H,left,bottom);
  canvas.width=Math.round((right-left)*2);canvas.height=Math.round((bottom-top)*2);
  const ctx=canvas.getContext('2d');
  const transform=new DOMMatrix([(b.x-a.x)/canvas.width,(b.y-a.y)/canvas.width,
    (c.x-a.x)/canvas.height,(c.y-a.y)/canvas.height,a.x,a.y]).inverse();
  ctx.setTransform(transform);ctx.drawImage(scan.work,0,0);
}

function gradeCurrent(){
  const s=state.currentScan,q=s.quiz||getQuiz(s.quizId);let score=0,total=0;
  const items=s.answers.map((a,i)=>{
    const key=q.key[i];if(!key)return {i,status:'unkeyed',key,ans:a};
    total++;const ok=a===key;if(ok)score++;
    return {i,status:ok?'correct':(!a||a==='MULTI'?'blank':'wrong'),key,ans:a};
  });
  return {score,total,pct:total?Math.round(score/total*100):0,items,q};
}
function renderResult(){
  const scan=state.currentScan;if(!scan)return;
  const g=gradeCurrent(),pending=pendingItems(scan),i=pending[0],letters=quizLetters(g.q);
  const reasons={blank:'No clear mark',multi:'More than one mark',low:'Faint or uncertain mark'};
  const decisionButtons=[...letters,'Blank','Multiple'];
  const review=pending.length?`
    <div class="scan-review">
      <strong>Review item ${i+1} · ${reasons[scan.confidence[i].level]}</strong>
      <div class="small">${pending.length} item${pending.length===1?'':'s'} left. Choose what is on the paper.</div>
      <div class="row-crop"><canvas id="itemCrop" role="img" aria-label="Photo of the bubbles for item ${i+1}, left to right ${letters.join(', ')}"></canvas></div>
      <div class="review-choices">${decisionButtons.map(choice=>`<button class="btn soft" data-decision="${choice}">${choice}</button>`).join('')}</div>
    </div>`:'';
  const label=pending.length?'Provisional score':g.pct>=g.q.passing?'Passed':'Below '+g.q.passing+'%';
  const saveText=scan.saving?'Saving…':scan.savedId&&!scan.dirty?'Saved ✓':scan.dirty?'Save reviewed score':'Save now';
  $('#resultCard').style.display='block';
  $('#resultArea').innerHTML=`
    <div class="scan-success-card">
      <div class="small muted">${esc($('#scanStudent').value.trim()||'Student')} · ${esc(g.q.title)}</div>
      <div>${label}</div><div class="score">${g.score}<span style="font-size:24px">/${g.total}</span></div>
      <div class="stat">${g.pct}%</div>
    </div>
    ${review}
    <div class="toolbar" style="justify-content:center">
      <button class="btn dark" id="saveResultBtn" ${pending.length||scan.saving?'disabled':''}>${saveText}</button>
      <button class="btn soft" id="reviewResultBtn">${scan.detailsOpen?'Hide answers':'Review answers'}</button>
      <button class="btn primary" id="nextStudentBtn" ${pending.length||scan.dirty||scan.saving?'disabled':''}>Next student</button>
    </div>
    <div id="resultDetails" ${scan.detailsOpen?'':'hidden'}>
      <div class="result-grid">${g.items.map(it=>`
        <div class="result-item ${it.status}">
          <b>#${it.i+1}</b><div>${it.ans||'—'} <span class="small muted">/ ${it.key||'—'}</span></div>
          <div class="answer-edit">${letters.map(c=>`<button data-i="${it.i}" data-c="${c}" class="${it.ans===c?'on':''}">${c}</button>`).join('')}</div>
        </div>`).join('')}</div>
      <div class="small muted" style="margin-top:9px">The first value is the reading, followed by the answer key. Save after editing.</div>
    </div>`;
  if(pending.length)drawItemCrop($('#itemCrop'),scan,i);
  function record(index,value){
    scan.answers[index]=value;scan.confidence[index].reviewed=true;scan.dirty=true;
    renderResult();
    setStatus(pendingItems(scan).length?'Review the next highlighted item.':'Review complete. Save the score to record it.');
  }
  $('#resultArea').querySelectorAll('[data-decision]').forEach(b=>b.onclick=()=>{
    const choice=b.dataset.decision;
    record(i,choice==='Blank'?null:choice==='Multiple'?'MULTI':choice);
  });
  $('#resultArea').querySelectorAll('.answer-edit button').forEach(b=>b.onclick=()=>{
    if(scan.saving)return;
    const index=Number(b.dataset.i),choice=b.dataset.c;
    record(index,scan.answers[index]===choice?null:choice);
  });
  $('#reviewResultBtn').onclick=()=>{scan.detailsOpen=!scan.detailsOpen;renderResult()};
  $('#saveResultBtn').onclick=()=>saveCurrentScan(false);
  $('#nextStudentBtn').onclick=nextStudent;
}
async function saveCurrentScan(auto=false){
  const scan=state.currentScan;
  if(!scan||scan.saving||pendingItems(scan).length||(auto&&scan.savedId))return;
  const g=gradeCurrent(),id=scan.id||(scan.id=uid('scan'));
  const entry={
    id,ts:new Date().toISOString(),quizId:g.q.id,quizTitle:g.q.title,student:$('#scanStudent').value.trim()||'Unnamed Student',
    score:g.score,total:g.total,pct:g.pct,answers:scan.answers.slice(),key:g.q.key.slice(),hasImage:!!scan.blob
  };
  scan.saving=true;renderResult();
  try{
    if(scan.blob&&!scan.savedId){await dbPut(id,scan.blob);workspace.cache.markPhoto(id);}
    const old=state.history;
    state.history=old.some(h=>h.id===id)?old.map(h=>h.id===id?entry:h):[entry,...old];
    try{await saveMeta()}catch(error){state.history=old;throw error}
    scan.savedId=id;scan.dirty=false;renderHistory();updateStorage();
    if(state.currentScan===scan)setStatus(auto?'Score and scan saved automatically.':'Reviewed score saved.',false,true);
  }catch(error){
    if(state.currentScan===scan)setStatus('Could not save the score on this device. Make room and tap Save again.',true);
  }finally{
    scan.saving=false;if(state.currentScan===scan)renderResult();
  }
}
function nextStudent(){
  resetScan();$('#scanStudent').value='';$('#homeStudent').value='';$('#photoInput').value='';
  setStatus('Next student ready. Enter the name, then tap Start Full-Screen Scan.');
  $('#scanStudent').focus();
}

// ---------- History ----------
function renderHistory(){
  fillQuizSelect('#analysisQuiz',$('#analysisQuiz').value||state.activeQuizId);
  const b=$('#historyBody');
  if(!state.history.length){b.innerHTML='<tr><td colspan="6" class="muted">No saved scans yet.</td></tr>';renderAnalysis();return}
  b.innerHTML=state.history.map(h=>`
    <tr>
      <td>${new Date(h.ts).toLocaleString()}</td><td>${esc(h.student)}</td><td>${esc(h.quizTitle)}</td>
      <td><b>${h.score}/${h.total}</b></td><td>${h.pct}%</td>
      <td>${h.hasImage?`<button class="btn soft viewScan" data-id="${h.id}" style="padding:7px 9px">View</button>`:'—'}</td>
    </tr>`).join('');
  b.querySelectorAll('.viewScan').forEach(x=>x.onclick=()=>showImage(x.dataset.id));
  renderAnalysis();
}
async function showImage(id){
  const blob=await dbGet(id);if(!blob)return alert('The locally saved image is unavailable.');
  const u=URL.createObjectURL(blob);$('#modalImg').src=u;$('#imageModal').classList.add('open');
  $('#modalImg').onload=()=>setTimeout(()=>URL.revokeObjectURL(u),1000);
}
$('#closeModal').onclick=()=>$('#imageModal').classList.remove('open');
$('#imageModal').onclick=e=>{if(e.target===$('#imageModal'))$('#imageModal').classList.remove('open')};
$('#analysisQuiz').onchange=renderAnalysis;
function renderAnalysis(){
  const id=$('#analysisQuiz').value||state.activeQuizId, scans=state.history.filter(h=>h.quizId===id),box=$('#analysisBox');
  if(!scans.length){box.innerHTML='No saved scans for this quiz.';return}
  const q=state.quizzes.find(x=>x.id===id),miss=Array(q?.n||0).fill(0),attempt=Array(q?.n||0).fill(0);
  scans.forEach(h=>h.answers.forEach((a,i)=>{if(h.key[i]){attempt[i]++;if(a!==h.key[i])miss[i]++}}));
  const rows=miss.map((m,i)=>({i,m,n:attempt[i],p:attempt[i]?Math.round(m/attempt[i]*100):0})).sort((a,b)=>b.p-a.p);
  const avg=Math.round(scans.reduce((s,h)=>s+h.pct,0)/scans.length);
  box.innerHTML=`<div class="notice good"><b>${scans.length}</b> scans · average <b>${avg}%</b></div>`+
  rows.slice(0,10).map(r=>`<div style="margin:10px 0"><div class="row"><b>#${r.i+1}</b><span class="right">${r.p}% missed</span></div><div class="storagebar"><div style="width:${r.p}%"></div></div></div>`).join('');
}
$('#csvBtn').onclick=()=>{
  if(!state.history.length)return alert('No saved scans yet.');
  const rows=[['Date','Student','Quiz','Score','Total','Percent','Answers']];
  state.history.forEach(h=>rows.push([h.ts,h.student,h.quizTitle,h.score,h.total,h.pct,h.answers.map(a=>a||'').join(' ')]));
  downloadBlob(new Blob([rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\r\n')],{type:'text/csv'}),'QuickGrade_Scores.csv');
};
$('#clearHistoryBtn').onclick=async()=>{
  if(!confirm('Delete all scores from this account on this device? Scan photos on this device will also be deleted.'))return;
  for(const h of state.history) workspace.cache.clearPhoto(h.id);state.history=[];await saveMeta();await dbClear();renderHistory();updateStorage();
};


// ---------- MPS / Mean / SD Word report ----------
function statsForQuiz(q){
  const scans=state.history.filter(h=>h.quizId===q.id && Number.isFinite(+h.score));
  if(!scans.length)return {n:0,mean:null,mps:null,sd:null};
  const scores=scans.map(h=>+h.score);
  const mean=scores.reduce((a,b)=>a+b,0)/scores.length;
  const variance=scores.reduce((s,x)=>s+(x-mean)*(x-mean),0)/scores.length;
  const sd=Math.sqrt(variance);
  const mps=q.n?mean/q.n*100:0;
  return {n:scores.length,mean,mps,sd};
}
function renderReports(){
  const checks=$('#reportQuizChecks');
  checks.innerHTML=state.quizzes.map(q=>{
    const st=statsForQuiz(q);
    return `<label class="checkline"><input type="checkbox" class="reportQuizCheck" value="${q.id}" ${st.n?'checked':''}>
      <span><b>${esc(q.subject||q.title)}</b><br><span class="small muted">${esc(q.title)} · ${st.n} saved scan(s)</span></span></label>`;
  }).join('');
  checks.querySelectorAll('input').forEach(x=>x.onchange=renderReportSummary);
  renderReportSummary();
}
function selectedReportQuizzes(){
  const ids=[...document.querySelectorAll('.reportQuizCheck:checked')].map(x=>x.value);
  return state.quizzes.filter(q=>ids.includes(q.id));
}
function fmt2(v){return v==null?'—':Number(v).toFixed(2)}
function renderReportSummary(){
  const qs=selectedReportQuizzes(),box=$('#reportSummary');
  if(!qs.length){box.innerHTML='<div class="empty">Select at least one subject/quiz.</div>';return}
  box.innerHTML=`<table><thead><tr><th>Subject</th><th>Scans</th><th>MPS</th><th>Mean</th><th>SD</th></tr></thead><tbody>${
    qs.map(q=>{const s=statsForQuiz(q);return `<tr><td><b>${esc(q.subject||q.title)}</b></td><td>${s.n}</td><td>${fmt2(s.mps)}</td><td>${fmt2(s.mean)}</td><td>${fmt2(s.sd)}</td></tr>`}).join('')
  }</tbody></table>`;
}
$('#refreshReportBtn').onclick=renderReports;
function wordEscape(s=''){return String(s).replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]))}
$('#downloadWordBtn').onclick=()=>{
  const qs=selectedReportQuizzes();if(!qs.length)return alert('Select at least one subject/quiz.');
  const rows=qs.map(q=>{const s=statsForQuiz(q);return `
    <tr><td>${wordEscape(q.subject||q.title)}</td><td>${fmt2(s.mps)}</td><td>${fmt2(s.mean)}</td><td>${fmt2(s.sd)}</td></tr>`}).join('');
  const html=`<!DOCTYPE html><html><head><meta charset="utf-8">
  <style>
  @page{size:A4;margin:0.7in}body{font-family:Arial,sans-serif;color:#111}
  .center{text-align:center}.dep{font-size:18pt;font-weight:bold}.school{font-weight:bold;font-size:10pt}
  hr{border:0;border-top:1.5pt solid #000;margin:8pt 0 34pt}
  h2{font-family:"Times New Roman",serif;font-size:14pt;margin:0;text-align:center}
  table{width:100%;border-collapse:collapse;margin-top:18pt;font-family:"Times New Roman",serif;font-size:12pt}
  th,td{border:1pt solid #333;padding:5pt;text-align:center}th{font-weight:bold}
  td:first-child{text-align:left;font-weight:bold}
  .sign{margin-top:70pt;width:100%;font-family:"Times New Roman",serif;font-size:12pt}
  .left{width:48%;float:left}.right{width:40%;float:right;margin-top:90pt}
  .name{font-weight:bold;margin-top:20pt}.role{text-align:center}
  </style></head><body>
  <div class="center">Republic of the Philippines</div>
  <div class="center dep">Department of Education</div>
  <div class="center school">Region IV-A CALABARZON<br>SCHOOLS DIVISION OF QUEZON PROVINCE<br>SAN PABLO SUHA ELEMENTARY SCHOOL<br>CATANAUAN, QUEZON</div>
  <hr>
  <h2>${wordEscape($('#reportHeading').value)}</h2>
  <h2>${wordEscape($('#reportAssessment').value)}</h2>
  <h2>${wordEscape($('#reportGradeSection').value)}</h2>
  <table><thead><tr><th>Subject</th><th>MPS</th><th>MEAN</th><th>SD</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sign">
    <div class="left">Prepared by:<div class="name">${wordEscape($('#reportPrepared').value)}</div><div class="role">${wordEscape($('#reportPreparedRole').value)}</div></div>
    <div class="right">Noted by:<div class="name">${wordEscape($('#reportNoted').value)}</div><div class="role">${wordEscape($('#reportNotedRole').value)}</div></div>
  </div>
  </body></html>`;
  downloadBlob(new Blob(['\ufeff',html],{type:'application/msword'}),'QuickGrade_MPS_Mean_SD_Report.doc');
};

// ---------- Full backup / restore ----------
function blobToDataURL(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)})}
function dataURLToBlob(dataURL){
  const [head,b64]=dataURL.split(','),mime=(head.match(/data:(.*?);/)||[])[1]||'image/jpeg';
  const bin=atob(b64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
  return new Blob([arr],{type:mime});
}
$('#backupBtn').onclick=async()=>{
  try {
  const entries=await dbEntries(),images={};
  for(const [id,blob] of entries)images[id]=await blobToDataURL(blob);
  const backup={version:4,exportedAt:new Date().toISOString(),meta:{quizzes:state.quizzes,activeQuizId:state.activeQuizId,history:state.history,students:state.students},images};
  await workspace.exportBackup(backup);
  } catch(error){$('#importStatus').textContent=error.message;}
};
$('#restoreInput').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const backup=await workspace.importBackup(JSON.parse(await file.text())),meta=backup.meta;
    if(!meta||!Array.isArray(meta.quizzes)||!Array.isArray(meta.students)||!Array.isArray(meta.history))throw Error('Choose a QuickGrade full backup.');
    const normalized=workspace.cache.snapshot(meta);
    let count=0;
    for(const [key,value] of normalized){
      const [kind,id]=key.split('.');
      const existing=workspace.cache.get(kind,id);
      if(!existing.local&&!existing.seq){workspace.cache.set(kind,id,value);count++;}
    }
    for(const [id,data] of Object.entries(backup.images||{})){
      const current=workspace.cache.get('scan',id);
      if(!current.local||JSON.stringify(current.local)!==JSON.stringify(normalized.get('scan.'+id))||workspace.cache.hasPhoto(id)||typeof data!=='string'||!/^data:image\/(jpeg|png|webp);base64,/.test(data))continue;
      await dbPut(id,dataURLToBlob(data));workspace.cache.markPhoto(id);
    }
    workspace.refresh(true);await workspace.changed();$('#importStatus').textContent=count+' new records imported. Existing records were kept.';
  }catch(err){$('#importStatus').textContent=err.message||'Import failed. Choose the backup from the QuickGrade app.';}
  e.target.value='';
};
function downloadBlob(blob,name){
  const bridge=window.AndroidBridge && typeof window.AndroidBridge.saveDataUrl==='function'
    ? window.AndroidBridge
    : window.IOSBridge && typeof window.IOSBridge.saveDataUrl==='function' ? window.IOSBridge : null;
  if(bridge){
    const reader=new FileReader();
    reader.onload=()=>{ try{ bridge.saveDataUrl(reader.result,name,blob.type||'application/octet-stream'); }catch(e){ console.warn(e); } };
    reader.readAsDataURL(blob);
    return;
  }
  const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1200);
}

// ---------- Storage + install ----------
async function updateStorage(){
  const el=$('#storageText'),bar=$('#storageFill');
  try{
    let txt=`${state.history.length} saved scan${state.history.length===1?'':'s'}`;
    if(navigator.storage?.estimate){
      const e=await navigator.storage.estimate(),used=(e.usage||0)/1048576,quota=(e.quota||0)/1048576;
      txt+=` · ${used.toFixed(1)} MB used`;
      if(quota){bar.style.width=Math.min(100,used/quota*100)+'%'}
    }
    if(navigator.storage?.persisted && await navigator.storage.persisted())txt+=' · persistent storage enabled';
    el.textContent=txt;
  }catch(e){el.textContent=`${state.history.length} saved scans · local device storage`}
}
// ---------- Init ----------
loadMeta();refreshSelectors();renderStudents();renderKeyEditor();renderSheet();renderHistory();updateStorage();homeSummary();
$('#homeSheet').onclick=()=>switchPage('sheet');$('#homeScores').onclick=()=>switchPage('history');
$('#homeKeys').onclick=e=>{e.preventDefault();switchPage('key');};
$('#homeNew').onclick=()=>{switchPage('key');$('#newQuizBtn').click();$('#quizTitle').focus();$('#quizTitle').select();};
window.quickGradeStop=stopCamera;
workspace.refresh=function(force=false){
  const prior=JSON.stringify([state.quizzes,state.students,state.history]);
  const fresh={...state};workspace.cache.hydrate(fresh,defaultQuiz);
  if(!force&&prior===JSON.stringify([fresh.quizzes,fresh.students,fresh.history]))return;
  Object.assign(state,{quizzes:fresh.quizzes,students:fresh.students,history:fresh.history,activeQuizId:fresh.activeQuizId});
  refreshSelectors();renderStudents();renderKeyEditor();renderSheet();renderHistory();
  if($('#reports').classList.contains('active'))renderReports();
  homeSummary();updateStorage();
};
};
