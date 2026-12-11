import {aesKey,bytes,checkPassword,decryptBytes,digest,encode,encryptBytes,normalizeUsername,open,protect,random,seal,unlock,validateProfile} from './crypto.mjs';
import {WorkspaceCache} from './workspace-cache.mjs';

const database=new Promise((resolve,reject)=>{
  const r=indexedDB.open('quickgrade.github.private.v1',1);
  r.onupgradeneeded=()=>{
    for(const name of ['accounts','state','photos','settings']) r.result.createObjectStore(name);
  };
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
async function transaction(stores,mode,operation) {
  const db=await database;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,mode);
    let result, failure;
    const set=value=>{result=value;};
    const fail=error=>{failure=error;tx.abort();};
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||tx.error||Error('Device storage is unavailable.'));
    try{operation(tx,set,fail);}catch(error){fail(error);}
  });
}
function read(store,id){
  return transaction([store],'readonly',(tx,set)=>{
    const req=tx.objectStore(store).get(id);req.onsuccess=()=>set(req.result);
  });
}
const handleFor=username=>digest('quickgrade.github.login:'+normalizeUsername(username));
export async function hasMaster(){return Boolean(await read('settings','master'));}
export async function newAccount(profile,password) {
  checkPassword(password);
  const handle=await handleFor(profile.username);
  await validateProfile(profile);
  const credential={profile,dataKey:encode(random(32))};
  const wrap=await protect(password,credential,'account:'+handle);
  try {
    await transaction(['accounts','settings'],'readwrite',tx=>{
      tx.objectStore('accounts').add(wrap,handle);
      if(profile.role==='master')tx.objectStore('settings').add(handle,'master');
    });
  } catch(error){
    if(error.name==='ConstraintError')throw Error('This account already exists on this browser. Sign in with the password you set here.');
    throw error;
  }
  return {handle,credential};
}
export async function signIn(username,password){
  const handle=await handleFor(username), row=await read('accounts',handle);
  if(!row) throw Error('Check your username and password. On a new device, open your invitation or set up the master first.');
  let credential;
  try{credential=await unlock(password,row,'account:'+handle);}
  catch{throw Error('Check your username and password.');}
  await validateProfile(credential.profile);
  if(credential.profile.username!==normalizeUsername(username))throw Error('The account registration is invalid.');
  return {handle,credential};
}
export async function changePassword(session,current,next){
  checkPassword(next);
  const row=await read('accounts',session.handle),label='account:'+session.handle;
  let credential;
  try{credential=await unlock(current,row,label);}catch{throw Error('The current password is incorrect.');}
  const wrap=await protect(next,credential,label);
  await transaction(['accounts'],'readwrite',(tx,set,fail)=>{
    const store=tx.objectStore('accounts'),r=store.get(session.handle);
    r.onsuccess=()=>{if(r.result?.data!==row.data)return fail(Error('The password changed in another tab. Sign in again.'));
      store.put(wrap,session.handle);};
  });
}
class MemoryStorage {
  getItem(key){return Object.hasOwn(this,key)?this[key]:null;}
  setItem(key,value){this[key]=String(value);}
  removeItem(key){delete this[key];}
}
class Photos {
  constructor(id,key){this.id=id;this.key=key;}
  label(id){return 'photo:'+this.id+':'+id;}
  async put(id,blob){
    const encrypted=await encryptBytes(this.key,await blob.arrayBuffer(),this.label(id));
    await transaction(['photos'],'readwrite',tx=>tx.objectStore('photos').put({...encrypted,type:blob.type},[this.id,id]));
  }
  async get(id){
    const row=await read('photos',[this.id,id]);
    return row?new Blob([await decryptBytes(this.key,row,this.label(id))],{type:row.type}):null;
  }
  remove(id){return transaction(['photos'],'readwrite',tx=>tx.objectStore('photos').delete([this.id,id]));}
  range(){return IDBKeyRange.bound([this.id],[this.id,[]]);}
  clear(){return transaction(['photos'],'readwrite',tx=>tx.objectStore('photos').delete(this.range()));}
  async entries(){
    const keys=await transaction(['photos'],'readonly',(tx,set)=>{
      const r=tx.objectStore('photos').getAllKeys(this.range());r.onsuccess=()=>set(r.result);
    });
    const entries=[];
    for(const [,id] of keys)entries.push([id,await this.get(id)]);
    return entries;
  }
}
export class LocalWorkspace {
  static async load(session){
    const account=session.credential.profile,key=await aesKey(bytes(session.credential.dataKey));
    const wrap=await read('state',account.id);
    const value=wrap?await open(key,wrap,'workspace:'+account.id):{rows:{},teachers:[]};
    return new LocalWorkspace(account,key,wrap?.revision||0,value);
  }
  constructor(account,key,revision,value){
    this.account=account;this.key=key;this.revision=revision;this.teachers=value.teachers||[];
    this.memory=new MemoryStorage();this.cache=new WorkspaceCache(account.id,this.memory);
    for(const [k,v] of Object.entries(value.rows)) if(k.startsWith(this.cache.root)) this.memory.setItem(k,v);
    this.photos=new Photos(account.id,key);
    this.writer=null;this.dirty=false;this.status=()=>{};
  }
  changed(){
    this.dirty=true;this.status('Saving on this device…');
    if(!this.writer){
      this.writer=this.drain().finally(()=>{this.writer=null;});
      this.writer.catch(error=>{this.dirty=true;this.status(error.message||'Could not save on this device.',true);});
    }
    return this.writer;
  }
  async drain(){
    while(this.dirty){
      this.dirty=false;
      const revision=this.revision,id=this.account.id;
      const wrap=await seal(this.key,{rows:this.memory,teachers:this.teachers},'workspace:'+id);
      await transaction(['state'],'readwrite',(tx,set,fail)=>{
        const store=tx.objectStore('state'),request=store.get(id);
        request.onsuccess=()=>{
          if((request.result?.revision||0)!==revision)return fail(Error('Another tab saved changes. Export a backup here, then reopen this dashboard.'));
          store.put({...wrap,revision:revision+1},id);
        };
      });
      this.revision++;
    }
    this.status('Saved on this device');
  }
  async flush(){if(this.writer)await this.writer;if(this.dirty)await this.changed();}
}
