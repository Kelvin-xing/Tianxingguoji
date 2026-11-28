import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveTrialStudentAuthorization} from '../../../modules/crm/infrastructure/trial-student-scope.ts';
import type {TenantTransaction} from '../../../modules/shared/server.ts';

function database(level:'l1'|'l2'|'l3'|null, actor='creator', active=true):TenantTransaction {
  return {async query<Row>({text,values}:{text:string;values?:readonly unknown[]}) {
    let rows:Record<string,unknown>[]=[];
    if(text.includes('FROM access_trial_members')) rows=level?[{user_id:actor,organization_id:'org',level,categories:['international_school'],active,record_version:1}]:[];
    else if(text.includes('FROM access_role_bindings')) rows=[{id:'binding'}];
    else if(text.includes('FROM cases_service_cases')) rows=[{student_id:'category-student'}];
    else if(text.includes('FROM crm_students')) {
      assert.deepEqual(values,['org',actor]);
      rows=actor==='creator'?[{id:'own-student'},{id:'category-student'}]:[];
    } else assert.fail('Unexpected scope query');
    return {rows:rows as Row[],rowCount:rows.length};
  }};
}
test('L2 unions own creation with category access without duplicate students or deletion expansion',async()=>{
  const result=await resolveTrialStudentAuthorization(database('l2'),{organizationId:'org',actorUserId:'creator'});
  assert.deepEqual(result.studentIds,['category-student','own-student']);
  assert.deepEqual(result.categoryStudentIds,['category-student']);
});
test('another L2 gains no visibility from another creator or unknown legacy creator',async()=>{
  const result=await resolveTrialStudentAuthorization(database('l2','other'),{organizationId:'org',actorUserId:'other'});
  assert.deepEqual(result.studentIds,['category-student']);
});
test('L1 unrestricted, L3 and disabled denied, historical accounts unchanged',async()=>{
  for(const [level,active,expected] of [['l1',true,null],['l3',true,[]],['l2',false,[]],[null,true,null]] as const){
    const result=await resolveTrialStudentAuthorization(database(level,'creator',active),{organizationId:'org',actorUserId:'creator'});
    assert.deepEqual(result.studentIds,expected);
    assert.equal(result.enrolled,level!==null);
  }
});
