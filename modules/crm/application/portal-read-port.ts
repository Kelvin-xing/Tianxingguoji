import type { TenantTransaction } from "../../shared/server.ts";
export interface CrmPortalRelationshipFacts {
    readonly active: boolean;
    readonly studentId: string;
}
export interface CrmPortalGuardianLabel {
    readonly displayName: string | null;
    readonly relationshipType: string | null;
    readonly relationshipDescription: string | null;
}
export interface CrmPortalReadPort {
    readGuardianLabel?(transaction: TenantTransaction, input: Readonly<{
        organizationId: string;
        relationshipId: string;
        studentId: string;
    }>): Promise<CrmPortalGuardianLabel | null>;
    readGuardianRelationship(transaction: TenantTransaction, input: Readonly<{
        organizationId: string;
        relationshipId: string;
        studentId: string;
    }>): Promise<CrmPortalRelationshipFacts | null>;
}
