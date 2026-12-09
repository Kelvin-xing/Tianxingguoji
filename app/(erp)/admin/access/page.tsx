'use client';
import { isValidEmail } from "@/modules/shared/client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { StateNotice, Page, Card, PageHeader, Button, ConfirmButton, Confirm, FieldInput, FieldSelect, Table, Tag, SystemData, CopyText, Notice, Empty } from '@/components/ui/standard';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { ApiClientError, requestApi } from '@/lib/api/client';
import { formatHkDate } from "@/components/ui/format-date";
type InvitationModel = 'trial' | 'legacy';
type Category = 'international_school' | 'local_school';
type Role = 'founder' | 'admin' | 'advisor' | 'contractor' | 'l1' | 'l2' | 'l3';
type UserStatus = 'invited' | 'active' | 'disabled';
type MembershipStatus = 'invited' | 'active' | 'disabled';
type EmploymentType = 'FULL_TIME' | 'PART_TIME';
interface UserDirectoryRole {
    readonly role: Role;
    readonly status: 'active';
}
interface UserDirectoryEntry {
    readonly user_id: string;
    readonly trial_level: 'founder' | 'l1' | 'l2' | 'l3' | null;
    readonly email: string;
    readonly user_status: UserStatus;
    readonly membership_status: MembershipStatus;
    readonly display_name: string | null;
    readonly employment_type: EmploymentType | null;
    readonly profile_record_version: number | null;
    readonly access_version: string;
    readonly pending_invite_id: string | null;
    readonly pending_invite_expires_at: string | null;
    readonly roles: readonly UserDirectoryRole[];
    readonly updated_at: string;
}
const EDITABLE_ROLES: readonly Role[] = ['founder', 'admin', 'advisor', 'contractor'];
export default function AccessPage() {
  useTranslation();
    const [users, setUsers] = useState<readonly UserDirectoryEntry[]>([]);
    const [total, setTotal] = useState(0);
    const [selected, setSelected] = useState<UserDirectoryEntry | null>(null);
    const [inviteOpen, setInviteOpen] = useState(false);
    const [invitationModel, setInvitationModel] = useState<InvitationModel>('legacy');
    const [canInviteUsers, setCanInviteUsers] = useState(false);
    const resendKeys = useRef(new Map<string, string>());
    const [uncertainResends, setUncertainResends] = useState<readonly string[]>([]);
    const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
    const [inviteMessage, setInviteMessage] = useState<Copy | null>(null);
    const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'denied' | 'unavailable' | 'error'>('loading');
    const handleUsers = useCallback((result: {
        readonly invitation_model: InvitationModel;
        readonly can_invite_users: boolean;
        readonly total: number;
        readonly users: readonly UserDirectoryEntry[];
    }) => {
        setUsers(result.users);
        setTotal(result.total);
        setCanInviteUsers(result.can_invite_users);
        setInvitationModel(result.invitation_model);
        setState(result.users.length > 0 ? 'ready' : 'empty');
    }, []);
    const handleUsersError = useCallback((error: unknown) => {
        setUsers([]);
        setSelected(null);
        setInviteOpen(false);
        setCanInviteUsers(false);
        if (error instanceof ApiClientError && error.code === 'FORBIDDEN')
            setState('denied');
        else if (error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE')
            setState('unavailable');
        else
            setState('error');
    }, []);
    const loadUsers = useCallback(() => {
        setState('loading');
        void requestApi({ path: '/api/v1/auth/users' }, decodeUserDirectory)
            .then(handleUsers)
            .catch(handleUsersError);
    }, [handleUsers, handleUsersError]);
    useEffect(() => {
        void requestApi({ path: '/api/v1/auth/users' }, decodeUserDirectory)
            .then(handleUsers)
            .catch(handleUsersError);
    }, [handleUsers, handleUsersError]);
    async function resendInvite(inviteId: string) {
        setResendingInviteId(inviteId);
        setInviteMessage(null);
        try {
            const key = resendKeys.current.get(inviteId) ?? `invite-resend-${crypto.randomUUID()}`;
            resendKeys.current.set(inviteId, key);
            const receipt = await requestApi({ path: `/api/v1/auth/invites/${inviteId}/resend`, method: 'POST', idempotencyKey: key }, decodeInviteReceipt);
            resendKeys.current.delete(inviteId);
            setUncertainResends(current => current.filter(id => id !== inviteId));
            setInviteMessage(receipt.delivery_status === 'sent' ? copy("accessUi.users.resent") : copy("accessUi.users.resendUnconfirmed"));
            loadUsers();
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === 'FORBIDDEN' || error.code === 'UNAUTHENTICATED')) {
                resendKeys.current.delete(inviteId);
                handleUsersError(error);
            }
            else if (error instanceof ApiClientError && error.code === 'CONFLICT')
                setInviteMessage(copy("accessUi.users.inviteGone"));
            else {
                setUncertainResends(current => [...new Set([...current, inviteId])]);
                setInviteMessage(copy("accessUi.users.resendUnknown"));
            }
        }
        finally {
            setResendingInviteId(null);
        }
    }
    return (<Page>
      <PageHeader title={i18n.t("accessUi.users.title")} description={i18n.t("accessUi.users.description")} action={canInviteUsers ? <Button variant="primary" onClick={() => setInviteOpen(true)}>{i18n.t("accessUi.users.invite")}</Button> : undefined}/>

      {canInviteUsers && <Card><h3 className="ui-card-title">{i18n.t("accessUi.users.levelsTitle")}</h3><p className="ui-muted mt-2">{i18n.t("accessUi.users.levelsDetail")}</p><div className="ui-actions"><Link className="ui-button ui-secondary" href="/admin/access/levels">{i18n.t("accessUi.users.manageLevels")}</Link></div></Card>}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="ui-card-title">{i18n.t("accessUi.users.list")}</h3>
            <p className="ui-muted">{invitationModel === 'trial' ? i18n.t("accessUi.users.founderOnly") : i18n.t("accessUi.users.legacyRoles")}</p>
          </div>
          <div className="flex flex-wrap gap-2">

            <Button type="button" variant="secondary" onClick={loadUsers} disabled={state === 'loading'}><Icon name="rotate-ccw" size={15}/>{i18n.t("accessUi.reload")}</Button>
          </div>
        </div>
        {inviteMessage && <Notice><CopyText value={inviteMessage} /></Notice>}
        {state === 'loading' && <StateNotice title={i18n.t("accessUi.users.loading")} detail={i18n.t("accessUi.users.wait")}/>}
        {state === 'denied' && <StateNotice warning title={i18n.t("accessUi.users.denied")} detail={i18n.t("accessUi.users.deniedDetail")}/>}
        {state === 'unavailable' && <StateNotice warning title={i18n.t("accessUi.users.unavailable")} detail={i18n.t("accessUi.users.retryLater")} onRetry={loadUsers}/>}
        {state === 'error' && <StateNotice warning title={i18n.t("accessUi.users.loadFailed")} detail={i18n.t("accessUi.users.retryDetail")} onRetry={loadUsers}/>}
        {state === 'empty' && <Empty title={i18n.t("accessUi.users.empty")} />}
        {state === 'ready' && <UserTable uncertainResends={uncertainResends} users={users} total={total} onEdit={setSelected} canInviteUsers={canInviteUsers} resendingInviteId={resendingInviteId} onResend={(inviteId) => void resendInvite(inviteId)}/>}
      </Card>

      <Card>
        <h3 className="ui-card-title">{invitationModel === 'trial' ? i18n.t("accessUi.users.levelRules") : i18n.t("accessUi.users.roleRules")}</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2 text-sm">
          {invitationModel === 'trial' ? <><p>{i18n.t("accessUi.users.ruleFounder")}</p><p>{i18n.t("accessUi.users.ruleL2")}</p></> : <><p><strong>{i18n.t("accessUi.employment.FULL_TIME")}</strong><br />{i18n.t("accessUi.users.ruleFullTime")}</p>
          <p><strong>{i18n.t("accessUi.employment.PART_TIME")}</strong><br />{i18n.t("accessUi.users.rulePartTime")}</p></>}
        </div>
      </Card>

      {selected && selected.trial_level === null && <MemberEditor user={selected} onClose={() => setSelected(null)} onSaved={() => { setSelected(null); loadUsers(); }}/>}
      {inviteOpen && <InviteUserEditor model={invitationModel} onClose={() => setInviteOpen(false)} onSaved={(status) => { setInviteOpen(false); setInviteMessage(status === 'sent' ? copy("accessUi.users.invited") : copy("accessUi.users.inviteUnconfirmed")); loadUsers(); }}/>}
    </Page>);
}
function InviteUserEditor({ model, onClose, onSaved }: {
    readonly model: InvitationModel;
    readonly onClose: () => void;
    readonly onSaved: (status: 'sent' | 'unconfirmed') => void;
}) {
  useTranslation();
    const [email, setEmail] = useState('');
    const [displayName, setDisplayName] = useState('');
    const [role, setRole] = useState<Role>(model === 'trial' ? 'l3' : 'advisor');
    const [categories, setCategories] = useState<readonly Category[]>([]);
    const [employmentType, setEmploymentType] = useState<EmploymentType>('FULL_TIME');
    const operation = useRef<{
        key: string;
        body: Record<string, string | readonly Category[]>;
    } | null>(null);
    const [uncertain, setUncertain] = useState(false);
    const [denied, setDenied] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
    const emailInvalid = !isValidEmail(email);
    const invalid = emailInvalid || (model === 'legacy' && ((employmentType === 'FULL_TIME' && role === 'contractor') || (employmentType === 'PART_TIME' && (role === 'founder' || role === 'advisor'))));
    async function save() {
        if (saving || denied)
            return;
        if (invalid && !operation.current) {
            setMessage(copy("accessUi.users.inviteValidation"));
            return;
        }
        setSaving(true);
        setMessage(null);
        try {
            const body: Record<string, string | readonly Category[]> = { normalized_email: email.trim().toLowerCase(), role, employment_type: employmentType };
            if (model === 'trial')
                body.trial_categories = role === 'l2' ? [...categories].sort() : [];
            if (displayName.trim())
                body.display_name = displayName.trim();
            operation.current ??= { key: `invite-${crypto.randomUUID()}`, body };
            const receipt = await requestApi({ path: '/api/v1/auth/invites', method: 'POST', idempotencyKey: operation.current.key, body: operation.current.body }, decodeInviteReceipt);
            onSaved(receipt.delivery_status);
        }
        catch (error) {
            if (error instanceof ApiClientError && ['FORBIDDEN', 'UNAUTHENTICATED'].includes(error.code)) {
                operation.current = null;
                setUncertain(false);
                setDenied(true);
                setEmail('');
                setDisplayName('');
                setCategories([]);
                setMessage(copy("accessUi.users.inviteDenied"));
            }
            else if (error instanceof ApiClientError && ['CONFLICT', 'VALIDATION_FAILED', 'INVALID_REQUEST'].includes(error.code)) {
                operation.current = null;
                setUncertain(false);
                setMessage(error.code === 'CONFLICT' ? copy("accessUi.users.inviteConflict") : copy("accessUi.users.inviteCheck"));
            }
            else {
                setUncertain(true);
                setMessage(copy("accessUi.users.inviteUnknown"));
            }
        }
        finally {
            setSaving(false);
        }
    }
    return <Confirm title={i18n.t("accessUi.users.invite")} onCancel={onClose} onConfirm={() => void save()} cancelDisabled={saving} confirmDisabled={saving || denied || (!uncertain && invalid)} confirmLabel={saving ? i18n.t("accessUi.users.processing") : uncertain ? i18n.t("accessUi.users.checkInvite") : i18n.t("accessUi.users.sendInvite")}>
    <p>{i18n.t("accessUi.users.inviteHint")}</p>
      <fieldset disabled={saving || uncertain || denied} className="mt-5 space-y-4"><label className="block"><span className="text-sm font-medium">{i18n.t("accessUi.users.email")}</span><FieldInput className="mt-2 w-full" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(email.trim() && emailInvalid)}/>{email.trim() && emailInvalid ? <span role="alert" className="ui-muted text-red-700 block mt-1">{i18n.t("accessUi.users.emailInvalid")}</span> : null}</label><label className="block"><span className="text-sm font-medium">{i18n.t("accessUi.users.nicknameOptional")}</span><FieldInput className="mt-2 w-full" value={displayName} maxLength={100} onChange={(event) => setDisplayName(event.target.value)}/></label><label className="block"><span className="text-sm font-medium">{model === 'trial' ? i18n.t("accessUi.users.level") : i18n.t("accessUi.users.role")}</span><FieldSelect aria-label={model === 'trial' ? i18n.t("accessUi.users.level") : i18n.t("accessUi.users.role")} className="mt-2 w-full" value={role} onChange={(event) => { setRole(event.target.value as Role); setCategories([]); }}>{(model === 'trial' ? ['founder', 'l1', 'l2', 'l3'] as const : EDITABLE_ROLES).map((item) => <option key={item} value={item}>{roleLabel(item)}</option>)}</FieldSelect></label>{model === 'trial' && role === 'l2' && <fieldset><legend className="text-sm font-medium">{i18n.t("accessUi.users.categories")}</legend><div className="mt-2 grid gap-2">{(['international_school', 'local_school'] as const).map(category => <label key={category} className="ui-choice-card"><FieldInput type="checkbox" checked={categories.includes(category)} onChange={() => setCategories(current => current.includes(category) ? current.filter(item => item !== category) : [...current, category])}/><span>{category === 'international_school' ? i18n.t("accessUi.category.international_school") : i18n.t("accessUi.category.local_school")}</span></label>)}</div><p className="ui-muted">{i18n.t("accessUi.users.categoriesHint")}</p></fieldset>}<fieldset><legend className="text-sm font-medium">{i18n.t("accessUi.users.employment")}</legend><div className="mt-2 grid grid-cols-2 gap-2">{(['FULL_TIME', 'PART_TIME'] as const).map((value) => <label key={value} className={`ui-choice-card ${employmentType === value ? 'selected' : ''}`}><FieldInput type="radio" name="invite-employment-type" checked={employmentType === value} onChange={() => setEmploymentType(value)}/><span><strong>{value === 'FULL_TIME' ? i18n.t("accessUi.employment.FULL_TIME") : i18n.t("accessUi.employment.PART_TIME")}</strong></span></label>)}</div></fieldset>{message && <Notice warning><CopyText value={message} /></Notice>}</fieldset>
  </Confirm>;
}
function UserTable({ uncertainResends, users, total, onEdit, canInviteUsers, resendingInviteId, onResend }: {
    readonly uncertainResends: readonly string[];
    readonly users: readonly UserDirectoryEntry[];
    readonly total: number;
    readonly onEdit: (user: UserDirectoryEntry) => void;
    readonly canInviteUsers: boolean;
    readonly resendingInviteId: string | null;
    readonly onResend: (inviteId: string) => void;
}) {
  useTranslation();
    return (<div className="min-w-0">

      <Table headings={[i18n.t("accessUi.member.userColumn"), i18n.t("accessUi.users.status"), i18n.t("accessUi.users.employment"), i18n.t("accessUi.users.currentRoles"), i18n.t("accessUi.users.updated"), i18n.t("accessUi.member.actionsColumn")]}>
            {users.map((user) => (<tr key={user.user_id}>
                <td><div className="font-semibold">{user.display_name ?? i18n.t("accessUi.users.noNickname")}</div><div className="ui-muted">{user.email}</div></td>
                <td><StatusPill value={user.user_status}/></td>
                <td className="ui-muted">{employmentLabel(user.employment_type)}</td>
                <td><div className="flex flex-wrap gap-1">{user.roles.length > 0 ? user.roles.map((role) => <RolePill key={role.role} role={role.role}/>) : <span className="ui-muted">{i18n.t("accessUi.users.noRoles")}</span>}</div></td>
                <td className="ui-muted">{formatDate(user.updated_at)}</td>
        <td><div className="flex items-center justify-end gap-2">{canInviteUsers && user.pending_invite_id ? <ConfirmButton confirmation={i18n.t("accessUi.users.resend")} confirmationDetail={<p>{user.display_name || user.email} · {user.email}</p>} type="button" variant="secondary" onClick={() => onResend(user.pending_invite_id!)} disabled={resendingInviteId === user.pending_invite_id}><Icon name="mail" size={15}/>{resendingInviteId === user.pending_invite_id ? i18n.t("accessUi.users.sending") : uncertainResends.includes(user.pending_invite_id!) ? i18n.t("accessUi.users.checkResend") : i18n.t("accessUi.users.resend")}</ConfirmButton> : null}<Button type="button" variant="text" title={i18n.t("accessUi.users.editTitle")} aria-label={i18n.t('accessUi.users.editNamed', { name: user.display_name ?? user.email })} disabled={user.trial_level !== null} onClick={() => onEdit(user)}><Icon name="settings" size={16}/></Button></div></td>
              </tr>))}
      </Table>
      <p className="ui-muted">{i18n.t('accessUi.users.total', { count: total })}</p>
    </div>);
}
function MemberEditor({ user, onClose, onSaved }: {
    readonly user: UserDirectoryEntry;
    readonly onClose: () => void;
    readonly onSaved: () => void;
}) {
  useTranslation();
    const [displayName, setDisplayName] = useState(user.display_name ?? '');
    const [employmentType, setEmploymentType] = useState<EmploymentType>(() => user.employment_type ?? inferredEmploymentType(user.roles.map((item) => item.role)));
    const [roles, setRoles] = useState<readonly Role[]>(() => user.roles.map((item) => item.role));
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
    const validation = validateMemberSelection(displayName, employmentType, roles);
    function toggleRole(role: Role) {
        setMessage(null);
        setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
    }
    async function save() {
        if (validation) {
            setMessage(validation);
            return;
        }
        setSaving(true);
        setMessage(null);
        try {
            await requestApi({
                path: `/api/v1/auth/users/${user.user_id}/access`,
                method: 'PATCH',
                idempotencyKey: `member-access-${crypto.randomUUID()}`,
                body: { display_name: displayName.trim(), employment_type: employmentType, expected_access_version: user.access_version, roles },
            }, decodeMutationReceipt);
            onSaved();
        }
        catch (error) {
            if (error instanceof ApiClientError && error.code === 'STALE_VERSION')
                setMessage(copy("accessUi.users.editStale"));
            else if (error instanceof ApiClientError && error.code === 'CONFLICT')
                setMessage(copy("accessUi.users.editConflict"));
            else if (error instanceof ApiClientError && error.code === 'FORBIDDEN')
                setMessage(copy("accessUi.users.editDenied"));
            else
                setMessage(copy("accessUi.users.editFailed"));
        }
        finally {
            setSaving(false);
        }
    }
    return <Confirm title={user.display_name ?? user.email} onCancel={onClose} onConfirm={() => void save()} cancelDisabled={saving} confirmDisabled={saving || validation !== null} confirmLabel={saving ? i18n.t("accessUi.users.saving") : i18n.t("accessUi.users.saveChanges")}>
    <p className="ui-muted">{user.email}</p>
        <div className="mt-5 space-y-5">
          <label className="block"><span className="text-sm font-medium">{i18n.t("accessUi.users.nickname")}</span><FieldInput className="mt-2 w-full" value={displayName} maxLength={100} onChange={(event) => { setDisplayName(event.target.value); setMessage(null); }}/></label>

          <fieldset><legend className="text-sm font-medium">{i18n.t("accessUi.users.employment")}</legend><div className="mt-2 grid grid-cols-2 gap-2">
            {(['FULL_TIME', 'PART_TIME'] as const).map((value) => <label key={value} className={`ui-choice-card ${employmentType === value ? 'selected' : ''}`}><FieldInput type="radio" name="employment-type" checked={employmentType === value} onChange={() => { setEmploymentType(value); setMessage(null); }}/><span><strong>{value === 'FULL_TIME' ? i18n.t("accessUi.employment.FULL_TIME") : i18n.t("accessUi.employment.PART_TIME")}</strong></span></label>)}
          </div></fieldset>

          <fieldset><legend className="text-sm font-medium">{i18n.t("accessUi.users.currentRoles")}</legend><div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {EDITABLE_ROLES.map((role) => <label key={role} className={`ui-choice-card min-w-0 ${roles.includes(role) ? 'selected' : ''}`}><FieldInput type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={roles.includes(role)} onChange={() => toggleRole(role)}/><span className="min-w-0"><strong className="break-words">{roleLabel(role)}</strong></span></label>)}
          </div></fieldset>

          {(message || validation) && <Notice warning><CopyText value={(message ?? validation)!} /></Notice>}
        </div>

    <SystemData><p>{user.user_id}</p><p>{user.access_version}</p></SystemData>
  </Confirm>;
}
function StatusPill({ value }: {
    readonly value: UserStatus | MembershipStatus;
}) { const label = value === 'active' ? i18n.t("accessUi.status.active") : value === 'invited' ? i18n.t("accessUi.status.invited") : i18n.t("accessUi.member.disabled"); return <Tag tone={value === 'active' ? 'primary' : 'warning'}>{label}</Tag>; }
function RolePill({ role }: {
    readonly role: Role;
}) { return <Tag tone="primary">{roleLabel(role)}</Tag>; }
function roleLabel(role: Role): string {
    if (role === 'l1' || role === 'l2' || role === 'l3')
        return role.toUpperCase();
    return role === 'founder' ? i18n.t("accessUi.level.founder") : role === 'admin' ? 'Admin' : role === 'advisor' ? 'Advisor' : 'Contractor';
}
function employmentLabel(value: EmploymentType | null): string { return value === 'FULL_TIME' ? i18n.t("accessUi.employment.FULL_TIME") : value === 'PART_TIME' ? i18n.t("accessUi.employment.PART_TIME") : i18n.t("accessUi.employment.unset"); }
function inferredEmploymentType(roles: readonly Role[]): EmploymentType { return roles.includes('contractor') ? 'PART_TIME' : 'FULL_TIME'; }
function formatDate(value: string): string { return formatHkDate(value); }
function validateMemberSelection(displayName: string, employmentType: EmploymentType, roles: readonly Role[]): Copy | null {
    if (displayName.trim().length < 1)
        return copy("accessUi.users.nicknameRequired");
    if (roles.includes('contractor') && roles.length > 1)
        return copy("accessUi.users.contractorAlone");
    if (employmentType === 'FULL_TIME' && roles.includes('contractor'))
        return copy("accessUi.users.fullTimeNoContractor");
    if (employmentType === 'PART_TIME' && (roles.includes('founder') || roles.includes('advisor')))
        return copy("accessUi.users.partTimeLimits");
    return null;
}
function decodeUserDirectory(value: unknown): {
    readonly invitation_model: InvitationModel;
    readonly can_invite_users: boolean;
    readonly total: number;
    readonly users: readonly UserDirectoryEntry[];
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid user directory response.');
    const root = value as Record<string, unknown>;
    if ((root.invitation_model !== 'trial' && root.invitation_model !== 'legacy') || typeof root.can_invite_users !== 'boolean' || !Number.isSafeInteger(root.total) || (root.total as number) < 0 || !Array.isArray(root.users))
        throw new TypeError('Invalid user directory response.');
    return { invitation_model: root.invitation_model, can_invite_users: root.can_invite_users, total: root.total as number, users: Object.freeze(root.users.map(decodeUser)) };
}
function decodeUser(value: unknown): UserDirectoryEntry {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid user directory entry.');
    const row = value as Record<string, unknown>;
    if ((row.trial_level !== null && !['founder', 'l1', 'l2', 'l3'].includes(String(row.trial_level))) || typeof row.user_id !== 'string' || typeof row.email !== 'string' || !isUserStatus(row.user_status) || !isMembershipStatus(row.membership_status) || (row.display_name !== null && typeof row.display_name !== 'string') || (row.employment_type !== null && !isEmploymentType(row.employment_type)) || (row.profile_record_version !== null && (!Number.isSafeInteger(row.profile_record_version) || Number(row.profile_record_version) < 1)) || typeof row.access_version !== 'string' || (row.pending_invite_id !== null && typeof row.pending_invite_id !== 'string') || (row.pending_invite_expires_at !== null && typeof row.pending_invite_expires_at !== 'string') || typeof row.updated_at !== 'string' || !Array.isArray(row.roles))
        throw new TypeError('Invalid user directory entry.');
    return { user_id: row.user_id, trial_level: row.trial_level as UserDirectoryEntry['trial_level'], email: row.email, user_status: row.user_status, membership_status: row.membership_status, display_name: row.display_name, employment_type: row.employment_type, profile_record_version: row.profile_record_version as number | null, access_version: row.access_version, pending_invite_id: row.pending_invite_id as string | null, pending_invite_expires_at: row.pending_invite_expires_at as string | null, roles: Object.freeze(row.roles.map(decodeRole)), updated_at: row.updated_at };
}
function decodeRole(value: unknown): UserDirectoryRole {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid user directory role.');
    const row = value as Record<string, unknown>;
    if (!isRole(row.role) || row.status !== 'active')
        throw new TypeError('Invalid user directory role.');
    return { role: row.role, status: 'active' };
}
function decodeMutationReceipt(value: unknown): {
    readonly user_id: string;
    readonly receipt_id: string;
    readonly replayed: boolean;
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid mutation receipt.');
    const row = value as Record<string, unknown>;
    if (typeof row.user_id !== 'string' || typeof row.receipt_id !== 'string' || typeof row.replayed !== 'boolean')
        throw new TypeError('Invalid mutation receipt.');
    return { user_id: row.user_id, receipt_id: row.receipt_id, replayed: row.replayed };
}
function decodeInviteReceipt(value: unknown): {
    readonly invite_id: string;
    readonly target_user_id: string;
    readonly delivery_status: 'sent' | 'unconfirmed';
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid invite receipt.');
    const row = value as Record<string, unknown>;
    if ((row.delivery_status !== 'sent' && row.delivery_status !== 'unconfirmed') || typeof row.invite_id !== 'string' || typeof row.target_user_id !== 'string')
        throw new TypeError('Invalid invite receipt.');
    return { invite_id: row.invite_id, target_user_id: row.target_user_id, delivery_status: row.delivery_status };
}
function isRole(value: unknown): value is Role { return value === 'founder' || value === 'admin' || value === 'advisor' || value === 'contractor' || value === 'l1' || value === 'l2' || value === 'l3'; }
function isUserStatus(value: unknown): value is UserStatus { return value === 'invited' || value === 'active' || value === 'disabled'; }
function isMembershipStatus(value: unknown): value is MembershipStatus { return value === 'invited' || value === 'active' || value === 'disabled'; }
function isEmploymentType(value: unknown): value is EmploymentType { return value === 'FULL_TIME' || value === 'PART_TIME'; }
