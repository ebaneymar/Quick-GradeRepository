export const groups = { quiz: 'quizzes', student: 'students', scan: 'history' };
export function validId(id) { return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id); }
const fail = () => { throw new Error('The record contains an unsupported value.'); };
function text(value, limit=500) {
  if (typeof value !== 'string' || value.length > limit) return fail();
  return value;
}
function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) return fail();
  return value;
}
function marks(values, max, choices, multiple=false) {
  if (!Array.isArray(values) || values.length > max) return fail();
  return values.map(v => v == null || v === '' ? null :
    choices.includes(v) || (multiple && v === 'MULTI') ? v : fail());
}
export function recordValue(kind, id, value) {
  if (!Object.hasOwn(groups, kind) || !validId(id)) return fail();
  if (value === null) return null;
  if (!value || typeof value !== 'object' || (kind === 'student' ? value.uid : value.id) !== id) return fail();
  if (kind === 'quiz') {
    const n = integer(value.n,1,60), choiceCount = integer(value.choiceCount ?? 4,4,5);
    const key = marks(value.key,n,choiceCount === 5 ? ['A','B','C','D','E'] : ['A','B','C','D']);
    if (key.length !== n) return fail();
    return {id,title:text(value.title),subject:text(value.subject ?? value.title),n,choiceCount,
      passing:integer(value.passing ?? 75,1,100),key,created:text(value.created ?? '',64)};
  }
  if (kind === 'student') return {uid:id,id:text(value.id ?? '',160),name:text(value.name),grade:text(value.grade ?? '',100),section:text(value.section ?? '',100)};
  if (!validId(value.quizId)) return fail();
  const total=integer(value.total,0,60), score=integer(value.score,0,total), choices=['A','B','C','D','E'];
  const answers=marks(value.answers,60,choices,true), key=marks(value.key,60,choices);
  if (answers.length !== key.length) return fail();
  return {id,ts:text(value.ts,64),quizId:value.quizId,quizTitle:text(value.quizTitle),student:text(value.student),
    score,total,pct:integer(value.pct,0,100),answers,key};
}
