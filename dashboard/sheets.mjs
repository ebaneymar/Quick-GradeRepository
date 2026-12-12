function esc(s=''){ return String(s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }


function quizLetters(q){
  return (q && +q.choiceCount===5) ? ['A','B','C','D','E'] : ['A','B','C','D'];
}

// ---------- Exact printable OMR layout ----------

const FORM_CODE_BITS=[1,1,0,1,0,0,1,1,0,1,1,1,0,0,1,0,1,1,0,1,0,1,1];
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
  if(code.format==='TS3')return {...code,x:code.x+27*code.module};
  return code.format==='QG2'?{x:590,y:code.y,module:8,h:code.h,format:'QG2'}:{x:620,y:code.y,module:6,h:code.h};
}
function sizeCodeBits(q,code={}){
  const value=(q.n-1)*2+Number(quizLetters(q).length===5),bits=code.format==='QG2'?[1,0,1,1]:[1,1,0,1];
  if(code.format==='TS3'){
    bits.splice(0,4,...({standard:[1,0,0,1],large:[1,1,1,0],economy:[1,0,1,0]})[code.style]);
  }
  for(let shift=6;shift>=0;shift--){
    const bit=(value>>shift)&1;bits.push(bit,1-bit);
  }
  if(code.format==='TS3')return [...bits,...({standard:[1,1],large:[0,1],economy:[1,0]})[code.style]];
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
  out+='<text x="135" y="'+brandY+'" font-size="12" font-weight="700" letter-spacing="1.7">TSEKSUHA</text>'+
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

function drawLetter(q){
  const PAGE_TEMPLATE={w:1000,h:1294};

  let s=`<rect x="0" y="0" width="${PAGE_TEMPLATE.w}" height="${PAGE_TEMPLATE.h}" fill="white"/>`;
  if(q.n<=30){
    s+=`<g transform="translate(0 8)">${formSvg(q,'A')}</g>
      <line x1="24" y1="647" x2="976" y2="647" stroke="#777" stroke-width="1" stroke-dasharray="10 8"/>
      <rect x="442" y="638" width="116" height="18" fill="#fff"/><text x="500" y="651" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#666">CUT HERE</text>
      <g transform="translate(0 656)">${formSvg(q,'B')}</g>`;
  }else s+=formSvg(q,'');
  return s;
}


export {FORM_CODE_BITS,CLEAR_MARKER,CLEAR_COMPACT,CLEAR_FULL,CLEAR_COMPACT_CODE,CLEAR_FULL_CODE,clearBubbleLayout,sizeCodeSpec,sizeCodeBits};
// Units are tenths of a millimetre. The printer and the scanner share this geometry.
// The two guard bits at each end of the size code distinguish print styles.
export function a4Form(q,style){
  const mini=style==='economy',large=style==='large',full=q.n>30;
  const w=mini?1050:full?2100:1485,h=mini?1485:full?2970:2100;
  const inset=mini?102:full?155:122,side=mini?64:full?100:82;
  const markerCenters=[{x:inset,y:inset},{x:w-inset,y:inset},{x:w-inset,y:h-inset},{x:inset,y:h-inset}];
  const unit=mini?14:full?25:19;
  const code={format:'TS3',style,x:(w-47*unit)/2,y:mini?371:full?620:470,module:unit,h:mini?52:full?98:72};
  const cols=mini?2:full&&q.n>40?3:!full&&q.n<=15?1:2;
  const per=Math.ceil(q.n/cols),letters=quizLetters(q);
  const r=mini?23:large?32.5:27.5,gap=mini?73:large?101:91;
  const first=mini?544:full?915:692,last=h-(mini?206:full?290:226);
  const step=Math.min((last-first)/Math.max(1,per-1),mini?126:full?148:143);
  const pitch=(w-2*inset)/cols;
  const layout=Array.from({length:q.n},(_,i)=>{
    const col=Math.floor(i/per),row=i%per;
    const x=inset+pitch*(col+.5)+(mini?30:50)-gap*(letters.length-1)/2;
    return letters.map((label,j)=>({label,x:x+j*gap,y:first+step*row,r}));
  });
  return {style,cols,per,template:{w,h,markerCenters},code,layout,markerSize:side,
    mode:'ts3-'+style,areaRatio:(w-2*inset)*(h-2*inset)/(side*side)};
}
export function a4Choices(q){
  return q.n<=15?['standard','large','economy']:['standard','large'];
}
function portrait(q,form,copy){
  const {code,cols,per,layout,markerSize:side,template:{w,h,markerCenters}}=form;
  const mini=form.style==='economy',full=q.n>30;
  const edge=markerCenters[0].x,body=mini?27:full?42:35;
  let s='<g fill="#111" font-family="Arial, Helvetica, sans-serif">';
  function text(x,y,value,size=body,weight=400,align='start',extra=''){
    s+='<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+align+'" '+extra+'>'+esc(value)+'</text>';
  }
  function rule(x,y,end,bottom=y,color='#888',width=2){
    s+='<line x1="'+x+'" y1="'+y+'" x2="'+end+'" y2="'+bottom+'" stroke="'+color+'" stroke-width="'+width+'"/>';
  }
  for(const p of markerCenters)s+='<rect x="'+(p.x-side/2)+'" y="'+(p.y-side/2)+'" width="'+side+'" height="'+side+'" fill="black"/>';
  const x=edge+side,top=edge+body*.32;
  text(x,top,'TSEKSUHA',body*.91,700,'start','letter-spacing="3"');
  text(w-x,top,q.n+' items  /  A–'+quizLetters(q).slice(-1)[0]+(full?'':'  /  Copy '+copy),body*.88,700,'end');
  const title=String(q.title||'Answer Sheet'),max=w-edge*2;
  const size=Math.max(body,Math.min(body*1.53,max/(title.length*.64)));
  text(w/2,mini?180:full?276:220,title,size,700,'middle',title.length*size*.64>max?'textLength="'+max+'" lengthAdjust="spacingAndGlyphs"':'');
  function field(label,x,y,end,offset){
    text(x,y,label,body,600);
    rule(x+offset*body,y+2,end);
  }
  field('Name',edge,mini?259:full?428:333,w-edge,3.3);
  field('Section',edge,mini?337:full?556:431,w*.58,4.1);
  field('Score',w*.62,mini?337:full?556:431,w-edge,3.2);
  s+=barcodeSvg(code)+barcodeSvg(sizeCodeSpec(code),sizeCodeBits(q,code));
  const topY=layout[0][0].y-(mini?53:full?89:65);
  const endY=layout[per-1][0].y+body;
  for(let c=0;c<cols;c++){
    const head=layout[c*per];
    for(const p of head)text(p.x,topY,p.label,body*1.16,700,'middle');
    if(c)rule(edge+(w-2*edge)*c/cols,topY-body,edge+(w-2*edge)*c/cols,endY,'#ccc',2);
  }
  layout.forEach((row,i)=>{
    const p=row[0],start=p.x-(mini?55:77);
    if(i%per && i%per%5===0)rule(start-body*1.4,p.y-(p.y-layout[i-1][0].y)/2,row[row.length-1].x+p.r,p.y-(p.y-layout[i-1][0].y)/2,'#ccc',1.6);
    text(start,p.y+body*.37,String(i+1),body*1.08,700,'end');
    for(const b of row)s+='<circle cx="'+b.x+'" cy="'+b.y+'" r="'+b.r+'" fill="white" stroke="#444" stroke-width="'+(mini?3.4:4)+'"/>';
  });
  text(w/2,h-edge+body*.33,'Shade one circle per question.',body*.96,600,'middle');
  return s+'</g>';
}
function drawA4(q,style){
  const form=a4Form(q,style),{w,h}=form.template;
  const copies=style==='economy'?4:q.n>30?1:2,landscape=copies===2;
  const width=landscape?2970:2100,height=landscape?2100:2970;
  let svg='<rect width="100%" height="100%" fill="#fff"/>';
  for(let i=0;i<copies;i++){
    svg+='<g transform="translate('+(i%2*w)+' '+Math.floor(i/2)*h+')">'+portrait(q,form,'ABCD'[i])+'</g>';
  }
  function cut(x,y,angle,length){
    const half=length/(copies===4?4:2);
    return '<g transform="translate('+x+' '+y+') rotate('+angle+')"><path d="M80 0H'+(length-80)+'" stroke="#666" stroke-width="2" stroke-dasharray="15 12"/><rect x="'+(half-102)+'" y="-18" width="204" height="36" fill="white"/><text x="'+half+'" y="9" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" letter-spacing="2" fill="#555">CUT HERE</text></g>';
  }
  if(copies>1)svg+=cut(w,0,90,height);
  if(copies===4)svg+=cut(0,h,0,width);
  return {svg,w:width,h:height,copies,landscape,diameter:form.layout[0][0].r/5};
}

export function sheetTools(getQuiz){
  const $=selector=>document.querySelector(selector);
  const select=$('#sheetStyle'),svg=$('#sheetSvg');

  const css=document.getElementById('sheetPrint')||document.createElement('style');
  css.id='sheetPrint';document.head.appendChild(css);
  function renderSheet(){
    const q=getQuiz();
    const economy=select.querySelector('[value="economy"]');
    economy.disabled=economy.hidden=q.n>15;
    if(q.n>15&&select.value==='economy')select.value='standard';
    const style=select.value||'standard',letter=style==='letter';
    const form=letter?{svg:drawLetter(q),w:1000,h:1294,copies:q.n<=30?2:1}:drawA4(q,style);
    const name=letter?'Letter portrait':form.landscape?'A4 landscape':'A4 portrait';
    const width=letter?612:form.w*72/254,height=letter?792:form.h*72/254;
    const stem=String(q.title||'Answer Sheet').trim().replace(/[^a-z0-9._-]+/gi,'_').replace(/^_+|_+$/g,'').slice(0,65)||'Answer';
    const page={...form,name,width,height,style,filename:'TSEKSUHA_'+stem+'_'+q.n+'Q_'+quizLetters(q).join('')+'_'+style};
    svg.setAttribute('viewBox','0 0 '+form.w+' '+form.h);
    svg.innerHTML=form.svg;
    const label=$('#paperLabel');
    label.textContent=name+' · '+(form.copies===1?'1 copy':form.copies+' copies');
    const hints=$('#sheetHint')||$('#hint');
    hints.textContent=(letter?'Classic layout. ':form.diameter+' mm bubbles. ')+
      (form.copies>1?'Cut on the dashed line'+(form.copies===4?'s':'')+' and scan one copy at a time. ':'Keep all four corners in the photo. ')+
      'Print at actual size.';
    css.textContent='@page{size:'+name+';margin:0}@media print{html,body{padding:0!important;margin:0!important;min-height:0!important}body #sheetSvg{display:block!important;position:absolute!important;left:0!important;top:0!important;margin:0!important;width:100%!important;max-width:none!important;height:100%!important;box-shadow:none!important}body .wrap,body .sheet-wrap,body .card,body .preview,body #sheet{position:static!important;overflow:visible!important;box-shadow:none!important;max-width:none!important;}#sheet .card>:not(.sheet-wrap){display:none!important}}';
    return page;
  }
  select.onchange=renderSheet;
  function print(){
    const page=renderSheet();
    if(window.AndroidBridge)window.AndroidBridge.printSheet(page.name);
    else window.print();
  }
  return {renderSheet,print,sheetToCanvas,makeSinglePageJpegPdf,makeSheetDocBlob,canvasBlob,dataUrlBytes};

  function canvasBlob(canvas,type,quality){
    return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not create file')),type,quality));
  }
  async function sheetToCanvas(scale=2.2){
    const format=renderSheet();
    if(format.style!=='letter')scale*=.58;
    const svg=$('#sheetSvg');
    const clone=svg.cloneNode(true);
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
    clone.setAttribute('width',String(format.w));
    clone.setAttribute('height',String(format.h));
    const xml=new XMLSerializer().serializeToString(clone);
    const blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    try{
      const img=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('Could not render answer sheet'));im.src=url;});
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(format.w*scale);
      canvas.height=Math.round(format.h*scale);
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      canvas.format=format;return canvas;
    }finally{URL.revokeObjectURL(url);}
  }
  function dataUrlBytes(dataUrl){
    const b64=dataUrl.split(',')[1]||'';
    const bin=atob(b64),out=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
    return out;
  }
  function makeSinglePageJpegPdf(jpegBytes,imgW,imgH,format){
    const enc=new TextEncoder(),chunks=[];let total=0;const offsets=[0];
    const push=b=>{chunks.push(b);total+=b.length};
    const text=t=>push(enc.encode(t));
    text('%PDF-1.4\n% TSEKSUHA\n');
    offsets[1]=total;text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets[2]=total;text('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    const pageW=format.width,pageH=format.height,drawW=pageW,drawH=pageH,y=0;
    offsets[3]=total;text('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pageW.toFixed(3)+' '+pageH.toFixed(3)+'] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n');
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
    const pw=Math.round(canvas.format.width*20),ph=Math.round(canvas.format.height*20);
    const rtf=`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}${canvas.format.landscape?'\\landscape':''}\\paperw${pw}\\paperh${ph}\\margl0\\margr0\\margt0\\margb0\\pard\\qc\\fs2{\\pict\\pngblip\\picw${canvas.width}\\pich${canvas.height}\\picwgoal${pw-100}\\pichgoal${ph-130}\n${hex.join('\n')}\n}\\par}`;
    return {doc:new Blob([rtf],{type:'application/msword'}),filename:canvas.format.filename};
  }
}
