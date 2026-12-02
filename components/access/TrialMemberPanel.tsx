'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { Page, Card, PageHeader, Button, ConfirmButton, FieldInput, FieldSelect, Table, Tag, SystemData, CopyText } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, expectArray, expectRecord, expectString, requestApi } from '@/lib/api/client';
import { isK12BusinessCategory, isTrialLevel, type K12BusinessCategory, type TrialLevel } from '@/modules/access/public';
type Member = Readonly<{
    userId: string;
    name: string;
    email: string;
    level: TrialLevel | null;
    categories: readonly K12BusinessCategory[];
    status: 'active' | 'disabled' | null;
    version: number | null;
}>;
type Directory = Readonly<{
    currentUserId: string;
    bootstrapRequired: boolean;
    members: readonly Member[];
}>;
const levelNames = (): Record<TrialLevel, string> => ({ founder: i18n.t("accessUi.level.founder"), l1: i18n.t("accessUi.level.l1"), l2: i18n.t("accessUi.level.l2"), l3: i18n.t("accessUi.level.l3") });
const categoryNames = (): Record<K12BusinessCategory, string> => ({ international_school: i18n.t("accessUi.category.international_school"), local_school: i18n.t("accessUi.category.local_school") });
export function TrialMemberPanel() {
    const { t } = useTranslation();
    const [directory, setDirectory] = useState<Directory | null>(null);
    const [selected, setSelected] = useState<Member | null>(null);
    const [message, setMessage] = useState<Copy | null>(null);
    const [loading, setLoading] = useState(true);
    const [denied, setDenied] = useState(false);
    const load = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setMessage(null);
        try {
            setDirectory(await requestApi({ path: '/api/v1/auth/users/trial-access', signal }, decodeDirectory));
            setDenied(false);
        }
        catch (error) {
            if (signal?.aborted)
                return;
            setDenied(error instanceof ApiClientError && error.code === 'FORBIDDEN');
            setMessage(errorMessage(error));
        }
        finally {
            if (!signal?.aborted)
                setLoading(false);
        }
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        queueMicrotask(() => {
            if (!controller.signal.aborted)
                void load(controller.signal);
        });
        return () => controller.abort();
    }, [load]);
    return <Page>
    <PageHeader title={i18n.t("accessUi.member.title")} description={i18n.t("accessUi.member.description")}/>
    {message && <div role="alert" className="form-error"><CopyText value={message} /></div>}
    {loading && <p role="status">{i18n.t("accessUi.member.loading")}</p>}
    {!loading && !denied && !directory && <Button variant="secondary" onClick={() => void load()}>{i18n.t("accessUi.reload")}</Button>}
    {!loading && !denied && directory && <>
      {directory.bootstrapRequired && <Card>
        <h3 className="ui-card-title">{i18n.t("accessUi.member.bootstrapTitle")}</h3><p className="mt-2 text-sm">{i18n.t("accessUi.member.bootstrapDetail")}</p>
        <Button variant="secondary" onClick={() => setSelected(directory.members.find((m) => m.userId === directory.currentUserId) ?? null)}>{i18n.t("accessUi.member.bootstrap")}</Button>
      </Card>}
      <Card>
        <div className="flex flex-wrap justify-between gap-3 mb-4"><h3 className="ui-card-title">{i18n.t("accessUi.member.list")}</h3><Button variant="secondary" onClick={() => void load()}>{i18n.t("accessUi.reload")}</Button></div>
        {directory.members.length === 0 && <p>{i18n.t("accessUi.member.empty")}</p>}
        <Table headings={[i18n.t("accessUi.member.userColumn"), i18n.t("accessUi.member.levelColumn"), i18n.t("accessUi.member.scopeColumn"), i18n.t("accessUi.member.actionsColumn")]}>{directory.members.map(member => <tr key={member.userId}>
          <td><strong>{member.name || member.email}</strong><p className="ui-muted">{member.email}</p></td>
          <td><Tag tone={member.status === 'disabled' || !member.level ? 'warning' : 'primary'}>{member.status === 'disabled' ? i18n.t("accessUi.member.disabled") : member.level ? levelNames()[member.level] : i18n.t("accessUi.member.noLevel")}</Tag></td>
          <td>{member.level === 'l2' ? member.categories.map(c => categoryNames()[c]).join(i18n.t('accessUi.listSeparator')) || i18n.t("accessUi.member.noCategories") : member.level === 'l3' ? i18n.t("accessUi.member.taskScoped") : member.level ? i18n.t("accessUi.member.allScope") : i18n.t("accessUi.member.awaitingFounder")}</td>
          <td><Button variant="text" disabled={directory.bootstrapRequired && member.userId !== directory.currentUserId} onClick={() => setSelected(member)}>{i18n.t('accessUi.member.configure', { name: member.name })}</Button></td>
        </tr>)}</Table>
        <p className="ui-muted">{t('adminUi.memberCount', { count: directory.members.length })}</p>
      </Card>
      {selected && <LevelEditor key={selected.userId} member={selected} bootstrap={directory.bootstrapRequired} onCancel={() => setSelected(null)} onSaved={() => { setSelected(null); void load(); }}/>}
    </>}
  </Page>;
}
function LevelEditor({ member, bootstrap, onCancel, onSaved }: {
    member: Member;
    bootstrap: boolean;
    onCancel: () => void;
    onSaved: () => void;
}) {
  useTranslation();
    const [level, setLevel] = useState<TrialLevel>(bootstrap ? 'founder' : member.level ?? 'l3');
    const [categories, setCategories] = useState<readonly K12BusinessCategory[]>(member.categories);
    const [enabled, setEnabled] = useState(member.status !== 'disabled');
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
    const attempt = useRef<{
        signature: string;
        key: string;
    } | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => { heading.current?.focus(); }, []);
    async function save() {
        if (saving)
            return;
        const body = { level, categories: level === 'l2' ? [...categories].sort() : [], status: enabled ? 'active' : 'disabled', expected_record_version: member.version };
        const signature = JSON.stringify(body);
        if (attempt.current?.signature !== signature)
            attempt.current = { signature, key: `trial-member-${crypto.randomUUID()}` };
        setSaving(true);
        setMessage(null);
        try {
            await requestApi({ path: `/api/v1/auth/users/${member.userId}/trial-access`, method: 'PATCH', body, idempotencyKey: attempt.current.key }, (value) => {
                const receipt = expectRecord(value);
                expectString(receipt.receipt_id);
                return receipt;
            });
            onSaved();
        }
        catch (error) {
            setMessage(errorMessage(error));
        }
        finally {
            setSaving(false);
        }
    }
    return <Card editing aria-labelledby="level-editor-title">
    <h3 id="level-editor-title" tabIndex={-1} ref={heading} className="ui-card-title">{i18n.t('accessUi.member.configure', { name: member.name })}</h3>
    <label className="block mt-4">{i18n.t("accessUi.member.levelColumn")}<FieldSelect className="block w-full mt-2" value={level} disabled={saving || bootstrap} onChange={(e) => { setLevel(e.target.value as TrialLevel); setMessage(null); }}>
      {Object.entries(levelNames()).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</FieldSelect></label>
    {level === 'l2' && <fieldset className="mt-4"><legend>{i18n.t("accessUi.member.categoriesLegend")}</legend><div className="flex flex-wrap gap-4 mt-2">{Object.entries(categoryNames()).map(([key, name]) => <label key={key} className="flex items-center gap-2"><FieldInput type="checkbox" checked={categories.includes(key as K12BusinessCategory)} disabled={saving} onChange={(e) => setCategories(e.target.checked ? [...categories, key as K12BusinessCategory] : categories.filter((c) => c !== key))}/>{name}</label>)}</div>
      {categories.length === 0 && <p className="text-sm mt-2">{i18n.t("accessUi.member.categoriesHint")}</p>}</fieldset>}
    {!bootstrap && <label className="flex items-center gap-2 mt-4"><FieldInput type="checkbox" checked={enabled} disabled={saving || member.status === "disabled"} onChange={(e) => setEnabled(e.target.checked)}/>{i18n.t("accessUi.member.enable")}</label>}
    <SystemData><p>{member.userId}</p><p>{member.version}</p></SystemData>
    {message && <p role="alert" className="form-error mt-4"><CopyText value={message} /></p>}
    <div className="flex flex-wrap justify-end gap-2 mt-5"><Button variant="secondary" disabled={saving} onClick={onCancel}>{i18n.t("accessUi.member.cancel")}</Button><ConfirmButton confirmation={i18n.t("accessUi.member.save")} confirmationDetail={<><p>{member.name || member.email}</p><p>{levelNames()[level]} · {enabled ? i18n.t("accessUi.member.enable") : i18n.t("accessUi.member.disabled")}</p>{level === 'l2' && <p>{categories.map(category => categoryNames()[category]).join(i18n.t('accessUi.listSeparator')) || i18n.t("accessUi.member.noCategories")}</p>}</>} variant="primary" disabled={saving} onClick={() => void save()}>{saving ? i18n.t("accessUi.member.saving") : i18n.t("accessUi.member.save")}</ConfirmButton></div>
  </Card>;
}
function errorMessage(error: unknown): Copy {
    if (!(error instanceof ApiClientError))
        return copy("accessUi.member.notice.failed");
    if (error.code === 'FORBIDDEN')
        return copy("accessUi.member.notice.founderOnly");
    if (error.code === 'STALE_VERSION')
        return copy("accessUi.member.notice.stale");
    if (error.code === 'CONFLICT')
        return copy("accessUi.member.notice.lastFounder");
    if (error.code === 'VALIDATION_FAILED')
        return copy("accessUi.member.notice.validation");
    return copy("accessUi.member.notice.unavailable");
}
function decodeDirectory(value: unknown): Directory {
    const root = expectRecord(value);
    if (typeof root.bootstrap_required !== 'boolean')
        throw new TypeError('Invalid member directory');
    return { currentUserId: expectString(root.current_user_id), bootstrapRequired: root.bootstrap_required,
        members: expectArray(root.members, (value): Member => {
            const row = expectRecord(value);
            if (row.level !== null && !isTrialLevel(row.level))
                throw new TypeError('Invalid member level');
            if (row.status !== null && row.status !== 'active' && row.status !== 'disabled')
                throw new TypeError('Invalid member status');
            if (row.record_version !== null && (!Number.isSafeInteger(row.record_version) || Number(row.record_version) < 1))
                throw new TypeError('Invalid member version');
            return { userId: expectString(row.user_id), name: expectString(row.display_name), email: expectString(row.email), level: row.level,
                status: row.status, version: row.record_version as number | null, categories: expectArray(row.categories, (category) => {
                    if (!isK12BusinessCategory(category))
                        throw new TypeError('Invalid member category');
                    return category;
                }) };
        }) };
}
