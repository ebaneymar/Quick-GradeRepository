import {checkPassword,encode,masterSecret,normalizeUsername,protect,random,readInvitation,registerTeacher,unlock,verifyTeacher} from './crypto.mjs';
import {changePassword,hasMaster,LocalWorkspace,newAccount,signIn} from './vault.mjs';
import {startQuickGrade} from './grading.mjs';

const $=id=>document.getElementById(id);
const get=(form,name)=>form.elements.namedItem(name).value;
const isMasterPage=location.pathname.split('/').includes('master');
const fragment=new URLSearchParams(location.hash.slice(1));
let ticket=fragment.get('invite');
if(ticket || location.hash==='#setup')history.replaceState(null,'',location.pathname+location.search);
let workspace,releaseTab;
const cleanPath=()=>new URL(isMasterPage?'../master/':'../dashboard/',location.href);
const passwordMatch=form=>{
  const password=get(form,'password');checkPassword(password);
  if(password!==get(form,'confirm'))throw Error('The two passwords must match.');
  return password;
};
function runForm(form,notice,handler){
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('[type="submit"]');
    if(button.disabled)return;
    button.disabled=true;notice.textContent='';
    try{await handler(form);}catch(error){notice.textContent=error.message||'QuickGrade could not complete that action.';}
    finally{button.disabled=false;}
  });
}
function showGate(mode){
  $('loginForm').hidden=mode!=='login';$('setupForm').hidden=mode!=='setup';$('inviteForm').hidden=mode!=='invite';
  $('switchSetup').hidden=!isMasterPage||mode==='setup'||document.body.dataset.master==='yes';
  $('switchLogin').hidden=mode==='login';$('gateNotice').textContent='';
  $('gateTitle').textContent=mode==='invite'?'Activate teacher account':mode==='setup'?'Set up your master account':isMasterPage?'Master account':'Teacher sign-in';
  const help=mode==='setup'?'Use your private master key file, then choose the username and password for this device.':
    mode==='invite'?'Use the temporary password your master gave you. Keep this invitation for any other device you want to use.':
    isMasterPage?'Sign in to register teachers and copy their invitations.':'Enter your username and password. First time here? Tap Use invitation.';
  $('gateText').textContent=help;
  if($('switchInvite'))$('switchInvite').hidden=mode!=='login';
  $('ticketField').hidden=!!ticket;
  $('inviteForm').elements.link.required=mode==='invite'&&!ticket;
}
async function claimTab(id){
  if(!navigator.locks)return;
  await new Promise((resolve,reject)=>{
    navigator.locks.request('quickgrade.github.account.'+id,{ifAvailable:true},async lock=>{
      if(!lock){reject(Error('This account is open in another tab. Sign out or close that tab first.'));return;}
      await new Promise(done=>{releaseTab=done;resolve();});
    }).catch(reject);
  });
}
let shellPromise;
async function addWorkspace(){
  if(!shellPromise)shellPromise=Promise.all(['workspace.html','dialogs.html'].map(async file=>{
    const r=await fetch(new URL(file,import.meta.url));
    if(!r.ok)throw Error('Close and reopen QuickGrade to load the dashboard.');
    return r.text();
  })).then(parts=>{for(const html of parts)document.body.insertAdjacentHTML('beforeend',html);})
    .catch(error=>{shellPromise=undefined;throw error;});
  await shellPromise;
}
function inviteURL(ticket){
  const url=new URL('https://ebaneymar.github.io/Quick-GradeRepository/account/');url.hash=new URLSearchParams({invite:ticket});return url.href;
}
function handover(teacher,temporary){
  $('handover').hidden=false;$('inviteLink').value=inviteURL(teacher.ticket);
  $('handoverPassword').textContent=temporary?'Temporary password: '+temporary:'Use the temporary password originally provided.';
}
function teacherList(){
  const list=$('teacherList');list.replaceChildren();
  if(!workspace.teachers.length){const li=document.createElement('li');li.textContent='Your registered teachers will appear here.';list.append(li);return;}
  for(const teacher of [...workspace.teachers].sort((a,b)=>a.name.localeCompare(b.name))){
    const li=document.createElement('li'),label=document.createElement('span'),button=document.createElement('button');
    label.textContent=teacher.name+' · '+teacher.username;button.type='button';button.className='outline-btn';button.textContent='Show invitation';
    button.onclick=()=>handover(teacher);li.append(label,button);list.append(li);
  }
}
function configureManagement(){
  const dialog=$('management'),form=$('registerForm');
  $('manageTeachersButton').hidden=false;
  $('manageTeachersButton').onclick=()=>{teacherList();dialog.showModal();};
  $('generate').onclick=()=>{const field=form.elements.temporary;field.type='text';field.value=encode(random(16));};
  dialog.addEventListener('close',()=>{
    form.reset();form.elements.temporary.type='password';$('handover').hidden=true;$('inviteLink').value='';$('handoverPassword').textContent='';$('manageNotice').textContent='';
  });
  runForm(form,$('manageNotice'),async f=>{
    const username=normalizeUsername(get(f,'username'));
    if(username===workspace.account.username||workspace.teachers.some(t=>t.username===username))throw Error('That username is already in use on this device.');
    const temporary=get(f,'temporary');
    const teacher=await registerTeacher(workspace.account,get(f,'name'),username,temporary);
    workspace.teachers.push(teacher);
    try{await workspace.changed();}
    catch(error){workspace.teachers=workspace.teachers.filter(t=>t.id!==teacher.id);throw error;}
    f.reset();f.elements.temporary.type='password';teacherList();handover(teacher,temporary);
    $('manageNotice').textContent='Teacher registered. Give them the link and temporary password separately.';
  });
  $('copyInvite').onclick=async()=>{
    try{await AndroidBridge.copyInvitation($('inviteLink').value);$('manageNotice').textContent='Invitation link copied.';}
    catch{$('inviteLink').focus();$('inviteLink').select();$('manageNotice').textContent='Select and copy the invitation link.';}
  };
}
let backupRequest;
function requestBackupPassword(writing){
  const dialog=$('transferDialog'),form=$('transferForm');
  form.reset();$('transferNotice').textContent='';
  $('transferTitle').textContent=writing?'Protect your backup':'Open protected backup';
  $('transferText').textContent=writing?'Choose a backup password. You will need it to import this file on another device.':'Enter the password chosen when this backup was exported.';
  $('transferConfirm').hidden=!writing;form.elements.confirm.required=writing;
  form.elements.password.autocomplete=writing?'new-password':'current-password';
  $('transferAction').textContent=writing?'Download backup':'Open backup';
  dialog.showModal();
  return new Promise((resolve,reject)=>{backupRequest={resolve,reject,writing};});
}
function configureBackup(){
  const dialog=$('transferDialog');
  dialog.addEventListener('close',()=>{
    if(backupRequest){backupRequest.reject(Error('Backup cancelled.'));backupRequest=null;}
    $('transferForm').reset();
  });
  runForm($('transferForm'),$('transferNotice'),async form=>{
    if(!backupRequest)return;
    const pass=backupRequest.writing?passwordMatch(form):get(form,'password');
    const {resolve}=backupRequest;backupRequest=null;dialog.close();resolve(pass);
  });
  workspace.exportBackup=async backup=>{
    const pass=await requestBackupPassword(true);
    const value={owner:workspace.account.id,backup};
    if(workspace.account.role==='master')value.teachers=workspace.teachers;
    const envelope=await protect(pass,value,'QuickGrade class backup v1');
    const blob=new Blob([JSON.stringify({format:'quickgrade-protected-v1',...envelope})],{type:'application/json'});
    const name='QuickGrade_'+new Date().toISOString().slice(0,10)+'_Backup.json';
    const saved=await window.saveAndroidFile(blob,name);
    $('importStatus').textContent=saved?'Backup saved. Keep the file and its password.':'Backup was not saved.';
  };
  workspace.importBackup=async file=>{
    if(file.format!=='quickgrade-protected-v1')return file;
    const pass=await requestBackupPassword(false);
    let value;
    try{value=await unlock(pass,file,'QuickGrade class backup v1');}
    catch{throw Error('Check the backup password and try again.');}
    if(value.owner!==workspace.account.id)throw Error('This protected backup belongs to a different QuickGrade account.');
    if(workspace.account.role==='master' && Array.isArray(value.teachers)){
      const restored=[];
      for(const t of value.teachers){const c=await verifyTeacher(t.certificate);
        if(c.id===t.id&&c.username===t.username&&c.name===t.name&&typeof t.ticket==='string'&&t.ticket.length<=6000)restored.push(t);}
      for(const t of restored)if(!workspace.teachers.some(existing=>existing.username===t.username))workspace.teachers.push(t);
    }
    return value.backup;
  };
}
async function enter(session,openTeachers=false){
  const account=session.credential.profile;
  if(isMasterPage&&account.role!=='master')throw Error('This username belongs to a teacher. Use Teacher sign-in.');
  await claimTab(account.id);
  try{await addWorkspace();workspace=await LocalWorkspace.load(session);}
  catch(error){releaseTab?.();throw error;}
  workspace.status=(message,error=false)=>{
    const status=$('cloudStatus');status.textContent=message;status.toggleAttribute('data-error',error);
    if(error && !$('retrySave')){
      const button=document.createElement('button');button.id='retrySave';button.className='outline-btn';button.textContent='Retry save';
      button.onclick=()=>workspace.changed().catch(()=>{});status.after(button);
    } else if(!error)$('retrySave')?.remove();
  };
  for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>button.closest('dialog').close();
  configureBackup();
  startQuickGrade(workspace);
  $('accountName').textContent=account.name+(account.role==='master'?' · Master':' · '+account.username);
  $('passwordButton').onclick=()=>{$('passwordNotice').textContent='';$('passwordDialog').showModal();};
  $('passwordDialog').addEventListener('close',()=>$('passwordForm').reset());
  runForm($('passwordForm'),$('passwordNotice'),async form=>{
    await changePassword(session,get(form,'current'),passwordMatch(form));$('passwordDialog').close();workspace.status('Password updated on this device');
  });
  if(account.role==='master')configureManagement();
  document.body.classList.add('authorized');
  for(const form of document.querySelectorAll('#gate form'))form.reset();
  ticket=null;
  if(account.role==='master')document.querySelector('#home .pagehead h1').textContent='Master dashboard';
  if(openTeachers) $('manageTeachersButton').click();
  if(!isMasterPage)history.replaceState(null,'',new URL('../dashboard/',location.href));
  document.title=(account.role==='master'?'Master dashboard':'Teacher dashboard')+' · QuickGrade';
  $('accountExit').onclick=async()=>{
    try{await workspace.flush();}
    catch(error){workspace.status(error.message,true);return;}
    window.quickGradeStop?.();document.body.classList.remove('authorized');releaseTab?.();
    location.replace(cleanPath());
  };
  window.addEventListener('beforeunload',event=>{if(workspace.dirty||workspace.writer){event.preventDefault();event.returnValue='';}});
  window.addEventListener('pagehide',()=>{document.body.classList.remove('authorized');window.quickGradeStop?.();});
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
}
function parseLink(text){
  let url;
  try {url=new URL(text.trim());} catch {throw Error('Paste the full invitation link from your master.');}
  const code=new URLSearchParams(url.hash.slice(1)).get('invite');
  if(url.origin!=='https://ebaneymar.github.io' || url.pathname!=='/Quick-GradeRepository/account/' || !code){
    throw Error('Use the QuickGrade invitation link your master sent you.');
  }
  return code;
}
async function boot(){
  if(!window.isSecureContext || !window.crypto?.subtle)throw Error('Update Android System WebView, then reopen QuickGrade.');
  if(window.top!==window.self)throw Error('Open this QuickGrade address in its own browser tab to sign in.');
  if($('switchInvite'))$('switchInvite').onclick=()=>showGate('invite');
  document.body.dataset.master=(await hasMaster())?'yes':'no';
  $('switchSetup').onclick=()=>showGate('setup');$('switchLogin').onclick=()=>showGate('login');
  showGate(ticket?'invite':isMasterPage&&document.body.dataset.master!=='yes'?'setup':'login');
  runForm($('loginForm'),$('gateNotice'),async f=>enter(await signIn(get(f,'username'),get(f,'password'))));
  runForm($('setupForm'),$('gateNotice'),async f=>{
    const file=f.elements.keyFile.files[0];
    if(file?.size>8192)throw Error('Select the small QuickGrade GitHub master key text file.');
    const value=get(f,'ownerKey').trim()||(file?await file.text():'');
    const name=get(f,'name').trim();if(!name)throw Error('Enter your name.');
    const username=normalizeUsername(get(f,'username')),password=passwordMatch(f);
    const profile={...await masterSecret(value),name,username};
    const session=await newAccount(profile,password);document.body.dataset.master='yes';
    showGate('login');await enter(session,true);
  });
  runForm($('inviteForm'),$('gateNotice'),async f=>{
    const temporary=get(f,'temporary'),password=passwordMatch(f);
    if(temporary===password)throw Error('Choose a personal password different from the temporary password.');
    const invitation=ticket || parseLink(get(f,'link'));
    const profile=await readInvitation(invitation,temporary);
    await enter(await newAccount(profile,password));
  });
}
boot().catch(error=>{for(const f of document.querySelectorAll('#gate form'))f.hidden=true;$('gateNotice').textContent=error.message||'Allow this site to use browser storage, then reload QuickGrade.';});
