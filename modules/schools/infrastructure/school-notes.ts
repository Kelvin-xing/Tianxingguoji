import "server-only";
import { randomUUID } from "node:crypto";
import { insertAudit } from "../../audit/server.ts";
import { loadTrialPrincipal } from "../../access/server.ts";
import { createApiError, hashRequestPayload } from "../../shared/public.ts";
import { runIdempotentTransaction, type TenantTransaction, type TenantTransactionRunner } from "../../shared/server.ts";

type Actor = { organizationId: string; actorUserId: string };
type Command = { kind: "create"; body: string } | { kind: "edit"; body: string; version: number } |
  { kind: "pin"; pinned: boolean; version: number } | { kind: "delete"; version: number };
type Item = { id: string; body: string; pinned: boolean; author_display_name: string; created_at: string;
  edited_at: string | null; record_version: number; can_edit: boolean; can_delete: boolean; can_pin: boolean };
type Reply = Item | { id: string; deleted: true };

export function parseNoteCommand(method: string, data: unknown): Command {
  const invalid = () => createApiError("VALIDATION_FAILED");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid();
  const row = data as Record<string, unknown>;
  function body() {
    if (typeof row.body !== "string") throw invalid();
    const value = row.body.trim();
    if (!value || [...value].length > 2000 || value.includes("\0")) throw invalid();
    return value;
  }
  const keys = Object.keys(row).length;
  if (method === "POST" && keys === 1) return { kind: "create", body: body() };
  const version = row.expected_record_version;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) throw invalid();
  if (method === "DELETE" && keys === 1) return { kind: "delete", version };
  if (method === "PATCH" && keys === 2) {
    if (typeof row.pinned === "boolean") return { kind: "pin", pinned: row.pinned, version };
    return { kind: "edit", body: body(), version };
  }
  throw invalid();
}

async function authorize(tx: TenantTransaction, actor: Actor) {
  const principal = await loadTrialPrincipal({ query: (text, values) => tx.query({text, values}) },
    { organizationId: actor.organizationId, userId: actor.actorUserId, lock: true });
  if (!principal?.active) throw createApiError("FORBIDDEN");
  return principal.level === "founder";
}
async function requireSchool(tx: TenantTransaction, school: string) {
  const result = await tx.query({text: "SELECT id FROM schools_directory_schools WHERE id=$1", values: [school]});
  if (!result.rows.length) throw createApiError("NOT_FOUND");
}
async function items(tx: TenantTransaction, school: string, actor: Actor, founder: boolean, note: string | null) {
  const result = await tx.query<Omit<Item,"created_at"|"edited_at"> & {created_at: Date; edited_at: Date | null}>({text: `
    SELECT n.id,n.body,n.pinned,coalesce(nullif(btrim(p.display_name),''),u.normalized_email) AS author_display_name,
      n.created_at,n.edited_at,n.record_version,n.author_user_id=$2 AS can_edit,
      (n.author_user_id=$2 OR $3) AS can_delete,(n.author_user_id=$2 OR $3) AS can_pin
    FROM schools_directory_notes n JOIN identity_users u ON u.id=n.author_user_id
    LEFT JOIN access_organization_memberships m ON m.organization_id=n.organization_id AND m.user_id=u.id
    LEFT JOIN access_employee_profiles p ON p.organization_id=m.organization_id AND p.membership_id=m.id
    WHERE n.school_id=$1 AND n.deleted_at IS NULL AND ($4::uuid IS NULL OR n.id=$4)
    ORDER BY n.pinned DESC,n.created_at DESC,n.id`, values:[school,actor.actorUserId,founder,note]});
  return result.rows.map((row): Item => ({...row,created_at:row.created_at.toISOString(),edited_at:row.edited_at?.toISOString() ?? null}));
}

export class SchoolNotesRepository {
  constructor(privateRunner: TenantTransactionRunner) { this.runner = privateRunner; }
  private readonly runner: TenantTransactionRunner;

  list(actor: Actor, school: string) {
    return this.runner.run(actor, async tx => {
      const founder = await authorize(tx,actor);
      await requireSchool(tx,school);
      return {items:await items(tx,school,actor,founder,null),can_create:true,pinned_limit:3};
    });
  }

  async write(actor: Actor, school: string, note: string | null, command: Command, key: string, requestId: string) {
    const stamp = new Date().toISOString();
    let founder = false;
    const result = await runIdempotentTransaction({
      runner:this.runner, context:actor,
      claim:{ id:randomUUID(), organizationId:actor.organizationId, actorKind:"user", actorOpaqueId:actor.actorUserId,
        operation:"schools.directory.note", key, requestHash:hashRequestPayload({school,note,command}), createdAt:stamp },
      revalidate:async tx => {
        founder = await authorize(tx,actor);
        await requireSchool(tx,school);
      },
      execute:async (tx,receipt) => {
        // Serialize note writers per school without taking the school edit/version lock.
        await tx.query({text:"SELECT pg_advisory_xact_lock(hashtextextended('school.notes:' || $1,0))",values:[school]});
        const id = note ?? randomUUID();
        const user = actor.actorUserId;
        if (command.kind === "create") {
          await tx.query({text:`INSERT INTO schools_directory_notes(id,organization_id,school_id,author_user_id,body)
            VALUES($1,$2,$3,$4,$5)`,values:[id,actor.organizationId,school,user,command.body]});
        } else {
          const current = (await items(tx,school,actor,founder,id))[0];
          if (!current) throw createApiError("NOT_FOUND");
          if (!(command.kind === "edit" ? current.can_edit : current.can_delete)) throw createApiError("FORBIDDEN");
          if (current.record_version !== command.version) throw createApiError("STALE_VERSION");
          if (command.kind === "pin" && command.pinned && !current.pinned) {
            const count = await tx.query<{total:number}>({text:`SELECT count(*)::int AS total FROM schools_directory_notes
              WHERE school_id=$1 AND deleted_at IS NULL AND pinned`,values:[school]});
            if (count.rows[0]!.total >= 3) throw createApiError("NOTE_PIN_LIMIT");
          }
          const field = command.kind === "edit" ? "edited_at=CASE WHEN body <> $2 THEN clock_timestamp() ELSE edited_at END,body=$2" :
            command.kind === "pin" ? "pinned=$2" : "deleted_at=clock_timestamp(),deleted_by_user_id=$2";
          const value = command.kind === "edit" ? command.body : command.kind === "pin" ? command.pinned : user;
          await tx.query({text:`UPDATE schools_directory_notes SET ${field},updated_at=clock_timestamp(),
            record_version=record_version+1 WHERE id=$1`,values:[id,value]});
        }
        const action = command.kind === "pin" && !command.pinned ? "unpin" : command.kind;
        await insertAudit(tx, {
          id:randomUUID(),organizationId:actor.organizationId,actorUserId:user,actorKind:"user",
          eventType:"schools.note."+action,eventVersion:1,action,resourceType:"school_note",resourceId:id,
          outcome:"succeeded",requestId,occurredAt:stamp,beforeHashSha256:null,afterHashSha256:null,
          metadata:{school_id:school}
        });
        const value: Reply = command.kind === "delete" ? {id,deleted:true} : (await items(tx,school,actor,founder,id))[0]!;
        await tx.query({
          text: "INSERT INTO schools_directory_note_receipts(id,organization_id,actor_user_id,note_id,operation) VALUES($1,$2,$3,$4,$5)",
          values: [receipt.id, actor.organizationId, user, id, action],
        });
        return {state:"completed",resultReference:receipt.id,responseHash:hashRequestPayload(value),updatedAt:stamp,value};
      }
    });
    if (result.status === "executed") return result.value;
    return this.runner.run(actor, async tx => {
      const isFounder = await authorize(tx, actor);
      const receipt = await tx.query<{note_id: string}>({
        text: "SELECT note_id FROM schools_directory_note_receipts WHERE id=$1",
        values: [result.resultReference],
      });
      const id = receipt.rows[0]?.note_id;
      if (!id) throw createApiError("SERVICE_UNAVAILABLE");
      const [current] = await items(tx, school, actor, isFounder, id);
      return current ?? { id, deleted: true } as const;
    });
  }
}
