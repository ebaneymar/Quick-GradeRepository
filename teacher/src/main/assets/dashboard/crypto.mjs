const utf8 = new TextEncoder();
const decode = new TextDecoder();
const curve = { name: 'ECDSA', namedCurve: 'P-256' };
const signature = { name: 'ECDSA', hash: 'SHA-256' };
const rounds = 600000;
export const random = size => crypto.getRandomValues(new Uint8Array(size));
export function encode(bytes) {
  const raw=new Uint8Array(bytes), chunks=[];
  for(let start=0;start<raw.length;start+=32768) chunks.push(String.fromCharCode(...raw.subarray(start,start+32768)));
  return btoa(chunks.join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}
export function bytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error('Invalid file or invitation.');
  const binary=atob(value.replaceAll('-','+').replaceAll('_','/')), result=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)result[i]=binary.charCodeAt(i);
  return result;
}
export const pack = value => encode(utf8.encode(JSON.stringify(value)));
export const unpack = value => JSON.parse(decode.decode(bytes(value)));
export const hex = value => Array.from(new Uint8Array(value), b => b.toString(16).padStart(2,'0')).join('');
export async function digest(value) { return hex(await crypto.subtle.digest('SHA-256',utf8.encode(value))); }
export function normalizeUsername(value) {
  const name = String(value).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(name)) throw Error('Use 3–40 letters, numbers, periods, underscores, or hyphens for the username.');
  return name;
}
export function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw Error('Use a password with 12–128 characters.');
}
export const aesKey = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
async function passwordKey(password,salt) {
  const material = await crypto.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptBytes(key, value, label) {
  const iv=random(12);
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(label)},key,value);
  return {iv:encode(iv),data};
}
export function decryptBytes(key,envelope,label) {
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(envelope.iv),additionalData:utf8.encode(label)},key,envelope.data);
}
export async function seal(key,value,label) {
  const {iv,data}=await encryptBytes(key,utf8.encode(JSON.stringify(value)),label);
  return {iv,data:encode(data)};
}
export async function open(key,envelope,label) {
  return JSON.parse(decode.decode(await decryptBytes(key,{iv:envelope.iv,data:bytes(envelope.data)},label)));
}
export async function protect(password,value,label) {
  checkPassword(password);
  const salt=random(16);
  return {salt:encode(salt),...await seal(await passwordKey(password,salt),value,label)};
}
export async function unlock(password,envelope,label) {
  return open(await passwordKey(password,bytes(envelope.salt)),envelope,label);
}
let authorityPromise;
async function authority() {
  if (!authorityPromise) authorityPromise=(async()=>{
    const response=await fetch(new URL('../master/authority.json',import.meta.url));
    if(!response.ok) throw Error('Open QuickGrade once while online to load the master verification key.');
    const data=await response.json();
    const {kty,crv,x,y}=data.publicKey;
    const publicKey={kty,crv,x,y};
    const key=await crypto.subtle.importKey('jwk',publicKey,curve,false,['verify']);
    return {publicKey,key,id:await digest('QuickGrade master '+x+'.'+y)};
  })().catch(error=>{authorityPromise=undefined;throw error;});
  return authorityPromise;
}
export async function masterSecret(input) {
  const match=String(input).match(/\bQGM1-([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/);
  if (!match) throw Error('Select your QuickGrade GitHub master key file or paste its QGM1 key.');
  const {id}=await authority();
  try {
    const profile={role:'master',id,privateKey:match[1]};
    await validateProfile(profile);
    return profile;
  } catch { throw Error('This key does not match the QuickGrade master account.'); }
}
async function signingKey(secret) {
  const {publicKey}=await authority();
  return crypto.subtle.importKey('jwk',{...publicKey,d:secret},curve,false,['sign']);
}
function validTeacher(claim) {
  return claim?.version===1 && claim.role==='teacher' && /^[a-f0-9]{64}$/.test(claim.id) && typeof claim.name==='string' && claim.name.trim() && claim.name.length<=80 && normalizeUsername(claim.username)===claim.username;
}
export async function registerTeacher(master,name,username,temporary) {
  if(master.role!=='master') throw Error('Sign in as master to register a teacher.');
  name=name.trim(); username=normalizeUsername(username); checkPassword(temporary);
  const claim={version:1,role:'teacher',id:hex(random(32)),name,username};
  if(!validTeacher(claim)) throw Error('Enter the teacher’s name.');
  const body=pack(claim);
  const sig=encode(await crypto.subtle.sign(signature,await signingKey(master.privateKey),utf8.encode(body)));
  const certificate={body,sig};
  const ticket=pack(await protect(temporary,certificate,'QuickGrade teacher invitation v1'));
  return {name,username,id:claim.id,ticket,certificate};
}
export async function verifyTeacher(certificate) {
  const {key}=await authority();
  if(!certificate || typeof certificate.body!=='string' || certificate.body.length>1800 ||
    !await crypto.subtle.verify(signature,key,bytes(certificate.sig),utf8.encode(certificate.body))) throw Error('This invitation was not issued by your QuickGrade master.');
  const claim=unpack(certificate.body);
  if(!validTeacher(claim)) throw Error('Invalid teacher account.');
  return claim;
}
export async function readInvitation(ticket,password) {
  if(typeof ticket!=='string' || ticket.length>6000) throw Error('Invalid invitation link.');
  let certificate;
  try{certificate=await unlock(password,unpack(ticket),'QuickGrade teacher invitation v1');}
  catch{throw Error('Check the temporary password and open the full invitation link your master sent.');}
  return {...await verifyTeacher(certificate),certificate};
}
export async function validateProfile(profile) {
  if(profile.role==='teacher') {
    const claim=await verifyTeacher(profile.certificate);
    if(claim.id!==profile.id || claim.username!==profile.username || claim.name!==profile.name) throw Error('The account registration is invalid.');
    return;
  }
  const {id,key}=await authority();
  if(profile.role!=='master'||profile.id!==id) throw Error('Invalid master account.');
  const challenge=random(24);
  const proof=await crypto.subtle.sign(signature,await signingKey(profile.privateKey),challenge);
  if(!await crypto.subtle.verify(signature,key,proof,challenge)) throw Error('The master key could not be verified.');
}
