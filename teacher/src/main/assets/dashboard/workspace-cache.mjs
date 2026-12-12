import {groups,recordValue} from './record-format.mjs';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export class WorkspaceCache {
  constructor(account,storage) {
    this.account=account; this.storage=storage; this.root='quickgrade.teacher.v1.'+account+'.';
    this.rowPrefix=this.root+'row.'; this.view=new Map();
  }
  get(kind,id) {
    return JSON.parse(this.storage.getItem(this.rowPrefix+kind+'.'+id) || 'null') ||
      {kind,id,seq:0,base:null,local:null,conflict:false};
  }
  store(row) { this.storage.setItem(this.rowPrefix+row.kind+'.'+row.id,JSON.stringify(row)); }
  rows() {
    return Object.keys(this.storage).filter(k=>k.startsWith(this.rowPrefix))
      .map(k=>JSON.parse(this.storage.getItem(k))).filter(Boolean);
  }
  set(kind,id,value) {
    const row=this.get(kind,id);
    row.local=recordValue(kind,id,value);
    if(equal(row.local,row.base)) row.conflict=false;
    this.store(row);
  }
  pending() {return this.rows().filter(r=>!equal(r.base,r.local));}
  receive(item,sent) {
    const row=this.get(item.kind,item.id);
    if(item.seq < row.seq) return;
    const remote=recordValue(item.kind,item.id,item.value);
    if(item.seq===row.seq && sent===undefined) return;
    if(sent!==undefined) {
      // A newer local edit may have arrived while the earlier edit was in flight.
      if(equal(row.local,sent)) row.local=remote;
      row.conflict=false;
    } else if(equal(row.local,row.base) || equal(row.local,remote)) {
      row.local=remote;row.conflict=false;
    } else if(!equal(row.base,remote)) {
      row.conflict=true;
    }
    row.seq=item.seq;row.base=remote;this.store(row);
  }
  resolve(kind,id,useRemote) {
    const row=this.get(kind,id);
    if(useRemote) row.local=row.base;
    row.conflict=false;this.store(row);
  }
  snapshot(state) {
    const map=new Map();
    for(const [kind,group] of Object.entries(groups)) for(const value of state[group]) {
      const id=kind==='student'?value.uid:value.id;
      map.set(kind+'.'+id,recordValue(kind,id,value));
    }
    return map;
  }
  capture(state) {
    const next=this.snapshot(state);
    for(const key of new Set([...this.view.keys(),...next.keys()])) {
      const value=next.get(key)??null;
      if(!equal(this.view.get(key)??null,value)) {
        const [kind,id]=key.split('.');
        this.set(kind,id,value);
      }
    }
    this.view=next;this.storage.setItem(this.root+'active',state.activeQuizId);
  }
  hydrate(state,defaultQuiz) {
    const data={quizzes:[],students:[],history:[]};
    for(const r of this.rows()) if(r.local!==null) {
      const value={...r.local};
      if(r.kind==='scan') value.hasImage=this.hasPhoto(r.id);
      data[groups[r.kind]].push(value);
    }
    data.quizzes.sort((a,b)=>a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
    data.history.sort((a,b)=>b.ts.localeCompare(a.ts));
    data.students.sort((a,b)=>a.name.localeCompare(b.name));
    if(!data.quizzes.length) data.quizzes=[{...defaultQuiz(),id:'quiz_starter',created:'',title:'My first quiz',n:30,key:Array(30).fill(null)}];
    const active=state.activeQuizId || this.storage.getItem(this.root+'active');
    state.activeQuizId=data.quizzes.some(q=>q.id===active)?active:data.quizzes[0].id;
    Object.assign(state,data);this.view=this.snapshot(state);
  }
  markPhoto(id) {this.storage.setItem(this.root+'photo.'+id,'1');}
  clearPhoto(id) {this.storage.removeItem(this.root+'photo.'+id);}
  hasPhoto(id) {return this.storage.getItem(this.root+'photo.'+id)==='1';}
  get cursor(){return Number(this.storage.getItem(this.root+'cursor') || 0);}
  set cursor(value){this.storage.setItem(this.root+'cursor',String(Math.max(this.cursor,value)));}
}
