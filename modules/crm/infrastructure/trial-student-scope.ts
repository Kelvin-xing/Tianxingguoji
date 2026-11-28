import 'server-only';
import {loadTrialPrincipal} from '../../access/server.ts';
import {readCategoryStudentIds} from '../../cases/server.ts';
import type {TenantTransaction} from '../../shared/server.ts';

interface StudentAuthorization {
  enrolled: boolean;
  /** null means unrestricted; [] means no visible students. */
  studentIds: readonly string[] | null;
  /** Existing category scope for mutations not expanded by creator visibility. */
  categoryStudentIds?: readonly string[];
}

export async function resolveTrialStudentScope(
  tx: TenantTransaction,
  input: {organizationId: string; actorUserId: string},
): Promise<readonly string[] | null> {
  return (await resolveTrialStudentAuthorization(tx,input)).studentIds;
}

/** Disabled enrolled members never fall back to historical role permissions. */
export async function resolveTrialStudentAuthorization(
  tx: TenantTransaction,
  input: {organizationId: string; actorUserId: string; actorRole?: string},
): Promise<StudentAuthorization> {
  const principal = await loadTrialPrincipal({
    query: <R extends Record<string,unknown>>(text: string,values?: readonly unknown[]) => tx.query<R>({text,values}),
  }, {organizationId:input.organizationId,userId:input.actorUserId,lock:true});
  if (principal === null) return {enrolled:false,studentIds:null};
  if (!principal.active || principal.level === 'l3'
      || (input.actorRole !== undefined && input.actorRole !== principal.level)) {
    return {enrolled:true,studentIds:[]};
  }
  const bindings = await tx.query({
    text: `SELECT id FROM access_role_bindings
      WHERE organization_id=$1 AND user_id=$2 AND role=$3 AND status='active' FOR SHARE`,
    values:[input.organizationId,input.actorUserId,principal.level],
  });
  if (bindings.rows.length !== 1) return {enrolled:true,studentIds:[]};
  if (principal.level === 'founder' || principal.level === 'l1') return {enrolled:true,studentIds:null};
  const categoryStudentIds = await readCategoryStudentIds(tx, {
    organizationId:input.organizationId,categories:principal.categories,
  });
  const created = await tx.query<{id:string}>({
    text: `SELECT id FROM crm_students WHERE organization_id=$1 AND created_by_user_id=$2`,
    values:[input.organizationId,input.actorUserId],
  });
  return {
    enrolled:true,
    categoryStudentIds,
    studentIds:[...new Set([...categoryStudentIds,...created.rows.map(row=>row.id)])],
  };
}
