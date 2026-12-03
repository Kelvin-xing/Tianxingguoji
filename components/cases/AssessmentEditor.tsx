"use client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { CaseSystemDataEntry } from "./CaseSystemData";
import { useTranslation } from "react-i18next";
import { MissingCount, DataList, CopyText } from "@/components/ui/standard";
import { Card, FieldSelect, Button, FieldInput } from "@/components/ui/standard";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/workspace/Icon";
import { ApiClientError, expectRecord, requestApi, type ApiRequestBody } from "@/lib/api/client";
type SemanticState = "provided" | "unknown" | "not_applicable" | "declined_to_provide";
type AssessmentValueType = "text" | "date" | "integer" | "enum" | "enum_set";
export interface AssessmentEditorView {
    readonly assessment_id: string;
    readonly manifest_id: string;
    readonly record_version: number;
    readonly status: "draft" | "background_complete" | "selection_ready";
    readonly access: {
        readonly mode: "full" | "education_profile";
        readonly can_edit: boolean;
        readonly editable_field_ids: readonly string[];
        readonly can_complete_background: boolean;
    };
    readonly schema: {
        readonly manifest_id: string;
        readonly composition_version: "k12-structural-v1" | "k12-catalogue-v1";
        readonly fields: readonly {
            readonly field_id: string;
            readonly label?: string;
            readonly layer: "base" | "education_stage" | "school_system" | "admission_route";
            readonly module_id?: string;
            readonly module_version?: string;
            readonly value_type: AssessmentValueType;
            readonly enum_values?: readonly string[];
            readonly visibility: string;
            readonly blocking_stages: readonly string[];
        }[];
    };
    readonly answers: readonly {
        readonly field_id: string;
        readonly semantic_state: SemanticState;
        readonly value: {
            readonly type: string;
            readonly value: unknown;
        } | null;
        readonly value_type: string | null;
        readonly record_version: number;
    }[];
}
interface DraftAnswer {
    readonly semanticState: SemanticState;
    readonly value: string | readonly string[];
    readonly recordVersion: number;
}
interface ConflictState {
    readonly fieldId: string;
    readonly current: DraftAnswer;
    readonly draft: DraftAnswer;
}
/**
 * The editor renders only server-supplied fields. It keeps failed drafts in
 * local state so a stale response cannot discard an operator's changes.
 */
export function AssessmentEditor({ endpoint, initialView, }: {
    readonly endpoint: string;
    readonly initialView: AssessmentEditorView;
}) {
    const router = useRouter();
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [view, setView] = useState(initialView);
    const [drafts, setDrafts] = useState(() => createDrafts(initialView));
    const [dirtyFieldIds, setDirtyFieldIds] = useState<ReadonlySet<string>>(() => new Set());
    const [savingAll, setSavingAll] = useState(false);
    const [completing, setCompleting] = useState(false);
    const [notice, setNotice] = useState<Copy | null>(null);
    const [conflict, setConflict] = useState<ConflictState | null>(null);
    const answeredFieldIds = new Set(view.answers
        .filter((answer) => answer.semantic_state === "provided")
        .map((answer) => answer.field_id));
    const blockingFieldIds = view.schema.fields
        .filter((field) => field.blocking_stages.includes("background_collection"))
        .map((field) => field.field_id);
    const completedBlockers = blockingFieldIds.filter((fieldId) => answeredFieldIds.has(fieldId)).length;
    const canComplete = view.access.can_complete_background &&
        view.status === "draft" && completedBlockers === blockingFieldIds.length;
    const editableFields = view.schema.fields.filter((field) => view.access.can_edit && view.access.editable_field_ids.includes(field.field_id));
    const dirtyEditableFields = editableFields.filter((field) => dirtyFieldIds.has(field.field_id));
    async function save(field: AssessmentEditorView["schema"]["fields"][number]): Promise<boolean> {
        const draft = drafts[field.field_id];
        if (!draft)
            return false;
        setNotice(null);
        try {
            const typedValue = draft.semanticState === "provided" ? toTypedValue(field, draft.value) : null;
            const payload = await requestApi({
                path: endpoint as `/${string}`,
                method: "PATCH",
                idempotencyKey: globalThis.crypto.randomUUID(),
                body: {
                    field_id: field.field_id,
                    semantic_state: draft.semanticState,
                    value: typedValue,
                    value_type: draft.semanticState === "provided" ? field.value_type : null,
                    expected_record_version: draft.recordVersion,
                } as ApiRequestBody,
            }, expectRecord);
            if (!payload.record_version) {
                throw new Error("UPDATE_FAILED");
            }
            const savedRecordVersion = Number(payload.record_version);
            const savedAnswer = {
                field_id: typeof payload.field_id === "string" ? payload.field_id : field.field_id,
                semantic_state: payload.semantic_state as SemanticState ?? draft.semanticState,
                value: payload.value as {
                    readonly type: string;
                    readonly value: unknown;
                } | null ??
                    typedValue,
                value_type: (payload.value_type as string | null | undefined) ??
                    (draft.semanticState === "provided" ? field.value_type : null),
                record_version: savedRecordVersion,
            };
            setView((current) => ({
                ...current,
                answers: [
                    ...current.answers.filter((answer) => answer.field_id !== field.field_id),
                    savedAnswer,
                ],
            }));
            setDrafts((current) => ({
                ...current,
                [field.field_id]: { ...draft, recordVersion: savedRecordVersion },
            }));
            setDirtyFieldIds((current) => {
                const next = new Set(current);
                next.delete(field.field_id);
                return next;
            });
            setConflict(null);
            setNotice(copy("assessmentUi.saved"));
            return true;
        }
        catch (error) {
            if (error instanceof ApiClientError && error.code === "STALE_VERSION") {
                try {
                    const latestView = await fetchCurrentView(endpoint);
                    const latestAnswer = latestView.answers.find((answer) => answer.field_id === field.field_id);
                    if (latestAnswer) {
                        setView(latestView);
                        setConflict({ fieldId: field.field_id, current: toDraft(latestAnswer), draft });
                    }
                }
                catch { /* preserve the local draft when refresh is unavailable */ }
                setNotice(copy("assessmentUi.fieldStale"));
            }
            else {
                setNotice(copy("assessmentUi.saveFailed"));
            }
            return false;
        }
    }
    async function saveAll(): Promise<void> {
        if (savingAll || dirtyEditableFields.length === 0)
            return;
        setNotice(null);
        setSavingAll(true);
        let allSaved = true;
        for (const field of dirtyEditableFields) {
            const saved = await save(field);
            if (!saved) {
                allSaved = false;
                break;
            }
        }
        setSavingAll(false);
        if (allSaved) setEditing(false);
    }
    async function completeBackgroundCollection() {
        if (!canComplete)
            return;
        setNotice(null);
        setCompleting(true);
        try {
            const payload = await requestApi({
                path: `${endpoint}/background-completion` as `/${string}`,
                method: "POST",
                idempotencyKey: globalThis.crypto.randomUUID(),
                body: { expected_record_version: view.record_version },
            }, expectRecord);
            if (payload.id !== view.assessment_id || typeof payload.record_version !== "number") {
                throw new Error("COMPLETION_FAILED");
            }
            setView((current) => ({
                ...current,
                status: "background_complete",
                record_version: Number(payload.record_version),
            }));
            setNotice(copy("assessmentUi.backgroundDone"));
            router.refresh();
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === "STALE_VERSION" || error.code === "VALIDATION_FAILED")) {
                try {
                    const latestView = await fetchCurrentView(endpoint);
                    setView(latestView);
                    setDrafts((current) => mergeDrafts(current, latestView));
                }
                catch { /* retain current state */ }
                setNotice(error.code === "STALE_VERSION" ? copy("assessmentUi.statusStale") : copy("assessmentUi.backgroundIncomplete"));
                return;
            }
            setNotice(copy("assessmentUi.completeFailed"));
        }
        finally {
            setCompleting(false);
        }
    }
    return (<><Card className="ui-standard" editing={editing} aria-labelledby="assessment-editor-title">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
        <div>
          <h3 id="assessment-editor-title" tabIndex={-1} className="ui-card-title">{i18n.t("assessmentUi.title")}</h3>
          <p className="ui-muted">{i18n.t("assessmentUi.fieldCount", { count: 15 })} · {assessmentStatusLabel(view.status)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view.access.can_edit && <Button variant="text" disabled={savingAll} onClick={() => setEditing(!editing)}>{t(editing ? "caseUi.read" : "caseUi.edit")}</Button>}
          <span className="ui-tag">{i18n.t("assessmentUi.savedCount", { saved: view.answers.length, total: view.schema.fields.length })}</span>
          <span className={`ui-tag ${canComplete || view.status !== "draft" ? "primary" : "warning"}`}>
            {i18n.t("assessmentUi.requiredCount", { done: completedBlockers, total: blockingFieldIds.length })}
          </span>
        </div>
      </div>
      {!view.access.can_edit ? (<div className="ui-notice" role="status">{i18n.t("assessmentUi.readOnly")}</div>) : null}
      {notice && <div className="ui-notice mb-4" role="status"><Icon name="activity" size={15}/><span><CopyText value={notice} /></span></div>}
      {!editing && <><DataList items={view.schema.fields.flatMap(field => {
        const answer = view.answers.find(item => item.field_id === field.field_id);
        return answer && answer.semantic_state !== 'unknown' ? [{ label: fieldLabel(field), value: describeDraft(toDraft(answer)) }] : [];
      })} /><MissingCount count={view.schema.fields.filter(field => !view.answers.some(answer => answer.field_id === field.field_id && answer.semantic_state !== 'unknown')).length} label={count => t('caseUi.missing', { count })} /></>}
      {editing && <div className="space-y-4">
        {view.schema.fields.map((field) => {
            const draft = drafts[field.field_id];
            if (!draft)
                return null;
            const editable = view.access.can_edit && view.access.editable_field_ids.includes(field.field_id);
            const dirty = dirtyFieldIds.has(field.field_id);
            return (<div key={field.field_id} className="border-b pb-4 last:border-b-0 last:pb-0">
              <div className="grid grid-cols-1 md:grid-cols-[minmax(12rem,.38fr)_minmax(0,1fr)] gap-x-6 gap-y-2 items-start max-w-4xl">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{fieldLabel(field)}</div>
                  <div className="mt-1 ui-muted">
                    {layerLabel(field.layer)}
                    {field.blocking_stages.includes("background_collection") ? i18n.t("assessmentUi.requiredSuffix") : i18n.t("assessmentUi.laterSuffix")}
                  </div>
                  <div className="mt-1 ui-muted">
                    {dirty ? i18n.t("assessmentUi.unsaved") : null}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(150px,12rem)] gap-2 max-w-xl">
                  <AssessmentValueControl field={field} draft={draft} disabled={!editable || savingAll} onChange={(value) => {
                    setDrafts((current) => ({
                        ...current,
                        [field.field_id]: { ...draft, value },
                    }));
                    setDirtyFieldIds((current) => new Set(current).add(field.field_id));
                }}/>
                  <FieldSelect aria-label={`${field.field_id} semantic state`} className="ui-control" disabled={!editable || savingAll} value={draft.semanticState} onChange={(event) => {
                    setDrafts((current) => ({
                        ...current,
                        [field.field_id]: {
                            ...draft,
                            semanticState: event.target.value as SemanticState,
                        },
                    }));
                    setDirtyFieldIds((current) => new Set(current).add(field.field_id));
                }}>
                    <option value="provided">{i18n.t("assessmentUi.semantic.provided")}</option>
                    <option value="unknown">{i18n.t("assessmentUi.semantic.unknown")}</option>
                    <option value="not_applicable">{i18n.t("assessmentUi.semantic.not_applicable")}</option>
                    <option value="declined_to_provide">{i18n.t("assessmentUi.semantic.declined_to_provide")}</option>
                  </FieldSelect>
                </div>
              </div>
              {conflict?.fieldId === field.field_id && (<div className="ui-notice warning mt-3" role="alert">
                  <Icon name="clock" size={15}/>
                  <div className="min-w-0 flex-1">
                    <div>{i18n.t("assessmentUi.currentValue")}{describeDraft(conflict.current)}</div>
                    <div className="mt-1">{i18n.t("assessmentUi.yourDraft")}{describeDraft(conflict.draft)}</div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <Button type="button" className="" onClick={() => {
                        setDrafts((current) => ({ ...current, [field.field_id]: conflict.current }));
                        setDirtyFieldIds((current) => {
                            const next = new Set(current);
                            next.delete(field.field_id);
                            return next;
                        });
                        setConflict(null);
                    }} variant="secondary">
                        {i18n.t("assessmentUi.useCurrent")}
                      </Button>
                      <Button type="button" className="" onClick={() => {
                        setDrafts((current) => ({
                            ...current,
                            [field.field_id]: {
                                ...conflict.draft,
                                recordVersion: conflict.current.recordVersion,
                            },
                        }));
                        setDirtyFieldIds((current) => new Set(current).add(field.field_id));
                        setConflict(null);
                    }} variant="secondary">
                        {i18n.t("assessmentUi.keepDraft")}
                      </Button>
                    </div>
                  </div>
                </div>)}
            </div>);
        })}
      </div>}
      {view.access.can_edit && editing ? (<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-6 pt-5 border-t">
          <div className="ui-muted">
            {dirtyEditableFields.length > 0 ? i18n.t("assessmentUi.unsavedCount", { count: dirtyEditableFields.length }) : i18n.t("assessmentUi.saveTogether")}
          </div>
          <Button type="button" className="justify-center" disabled={dirtyEditableFields.length === 0 || savingAll} aria-busy={savingAll} onClick={() => void saveAll()} variant="primary">
            <Icon name={savingAll ? "clock" : "check"} size={15}/>
            {savingAll ? i18n.t("assessmentUi.saving") : i18n.t("assessmentUi.saveAll")}
          </Button>
        </div>) : null}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-6 pt-5 border-t">
        <div>
          <div className="text-sm font-semibold">{i18n.t("assessmentUi.backgroundTitle")}</div>
          <div className="mt-1 ui-muted">
            {view.status === "draft"
            ? i18n.t("assessmentUi.remaining", { count: blockingFieldIds.length - completedBlockers })
            : i18n.t("assessmentUi.currentStatus", { status: assessmentStatusLabel(view.status) })}
          </div>
        </div>
        {view.access.can_complete_background ? (<Button type="button" className="ui-fit" disabled={!canComplete || completing || savingAll} onClick={() => void completeBackgroundCollection()} variant="secondary">
            <Icon name={completing ? "clock" : "check-circle"} size={15}/>
            {completing ? i18n.t("assessmentUi.processing") : view.status === "draft" ? i18n.t("assessmentUi.complete") : i18n.t("assessmentUi.completed")}
          </Button>) : null}
      </div>
    </Card><CaseSystemDataEntry><DataList items={[
      { label: i18n.t("assessmentUi.assessmentId"), value: view.assessment_id },
      { label: i18n.t("assessmentUi.manifestId"), value: view.manifest_id },
      { label: i18n.t("assessmentUi.recordVersion"), value: view.record_version },
      ...view.schema.fields.map(field => ({label: i18n.t("assessmentUi.fieldVersion", { field: fieldLabel(field) }), value: drafts[field.field_id]?.recordVersion ?? 0})),
    ]} /></CaseSystemDataEntry></>);
}
async function fetchCurrentView(endpoint: string): Promise<AssessmentEditorView> {
    return requestApi({ path: endpoint as `/${string}` }, (value) => {
        const payload = expectRecord(value);
        if (!Array.isArray(payload.answers))
            throw new Error("CURRENT_VIEW_UNAVAILABLE");
        return payload as unknown as AssessmentEditorView;
    });
}
function createDrafts(view: AssessmentEditorView): Record<string, DraftAnswer> {
    const answerMap = new Map(view.answers.map((answer) => [answer.field_id, answer]));
    return Object.fromEntries(view.schema.fields.map((field) => {
        const answer = answerMap.get(field.field_id);
        return [
            field.field_id,
            {
                semanticState: answer?.semantic_state ?? "unknown",
                value: answer ? toDraft(answer).value : defaultDraftValue(field),
                recordVersion: answer?.record_version ?? 0,
            },
        ];
    }));
}
function mergeDrafts(current: Record<string, DraftAnswer>, latestView: AssessmentEditorView): Record<string, DraftAnswer> {
    const latest = createDrafts(latestView);
    return Object.fromEntries(latestView.schema.fields.map((field) => {
        const local = current[field.field_id];
        const server = latest[field.field_id]!;
        return [
            field.field_id,
            local ? { ...local, recordVersion: server.recordVersion } : server,
        ];
    }));
}
function toDraft(answer: AssessmentEditorView["answers"][number]): DraftAnswer {
    return {
        semanticState: answer.semantic_state,
        value: answer.semantic_state === "provided" ? toDraftValue(answer.value?.value) : "",
        recordVersion: answer.record_version,
    };
}
function describeDraft(draft: DraftAnswer): string {
    if (draft.semanticState !== "provided")
        return semanticStateLabel(draft.semanticState);
    return typeof draft.value === "string"
        ? enumValueLabel(draft.value) || i18n.t("assessmentUi.notFilled")
        : draft.value.map(enumValueLabel).join("、") || i18n.t("assessmentUi.notFilled");
}
function AssessmentValueControl({ field, draft, disabled: readOnly, onChange, }: {
    readonly field: AssessmentEditorView["schema"]["fields"][number];
    readonly draft: DraftAnswer;
    readonly disabled: boolean;
    readonly onChange: (value: string | readonly string[]) => void;
}) {
  useTranslation();
    const disabled = readOnly || draft.semanticState !== "provided";
    if (field.value_type === "enum") {
        return (<FieldSelect className="ui-control" aria-label={`${field.field_id} value`} disabled={disabled} value={asText(draft.value)} onChange={(event) => onChange(event.target.value)}>
        <option value="">{i18n.t("assessmentUi.choose")}</option>
        {(field.enum_values ?? []).map((value) => <option key={value} value={value}>{enumValueLabel(value)}</option>)}
      </FieldSelect>);
    }
    if (field.value_type === "enum_set") {
        const selected = typeof draft.value === "string" ? [] : draft.value;
        return (<fieldset aria-label={`${field.field_id} values`} disabled={disabled} className="ui-control grid grid-cols-2 gap-x-3 gap-y-2">
        {(field.enum_values ?? []).map((value) => (<label key={value} className="flex min-w-0 items-center gap-2 ui-muted">
            <FieldInput type="checkbox" checked={selected.includes(value)} onChange={(event) => onChange(event.target.checked
                    ? [...selected, value]
                    : selected.filter((entry) => entry !== value))}/>
            <span>{enumValueLabel(value)}</span>
          </label>))}
      </fieldset>);
    }
    return (<FieldInput className="ui-control" type={field.value_type === "date" ? "date" : field.value_type === "integer" ? "number" : "text"} step={field.value_type === "integer" ? "1" : undefined} aria-label={`${field.field_id} value`} disabled={disabled} value={asText(draft.value)} placeholder={field.value_type === "text" ? i18n.t("assessmentUi.enter") : undefined} onChange={(event) => onChange(event.target.value)} onInput={(event) => onChange(event.currentTarget.value)} onBlur={(event) => onChange(event.currentTarget.value)}/>);
}
function toTypedValue(field: AssessmentEditorView["schema"]["fields"][number], value: DraftAnswer["value"]): {
    readonly type: AssessmentValueType;
    readonly value: unknown;
} {
    if (field.value_type === "enum_set") {
        return { type: field.value_type, value: Array.isArray(value) ? value : [] };
    }
    if (field.value_type === "integer") {
        return { type: field.value_type, value: Number(asText(value)) };
    }
    return { type: field.value_type, value: asText(value) };
}
function defaultDraftValue(field: AssessmentEditorView["schema"]["fields"][number]): DraftAnswer["value"] {
    return field.value_type === "enum_set" ? [] : "";
}
function toDraftValue(value: unknown): DraftAnswer["value"] {
    if (Array.isArray(value) && value.every((entry) => typeof entry === "string"))
        return value;
    if (typeof value === "string")
        return value;
    if (typeof value === "number")
        return String(value);
    return "";
}
function asText(value: DraftAnswer["value"]): string {
    return typeof value === "string" ? value : "";
}
function fieldLabel(field: AssessmentEditorView["schema"]["fields"][number]): string {
    const key = `assessmentUi.field.${field.field_id}`;
    return i18n.exists(key) ? i18n.t(key) : field.label ?? field.field_id;
}
function enumValueLabel(value: string): string {
    const key = `assessmentUi.enum.${value}`;
    return i18n.exists(key) ? i18n.t(key) : value;
}
function layerLabel(layer: AssessmentEditorView["schema"]["fields"][number]["layer"]): string {
    switch (layer) {
        case "base": return i18n.t("assessmentUi.layer.base");
        case "education_stage": return i18n.t("assessmentUi.layer.education_stage");
        case "school_system": return i18n.t("assessmentUi.layer.school_system");
        case "admission_route": return i18n.t("assessmentUi.layer.admission_route");
    }
}
function semanticStateLabel(state: SemanticState): string {
    switch (state) {
        case "provided": return i18n.t("assessmentUi.semantic.provided");
        case "unknown": return i18n.t("assessmentUi.semantic.unknown");
        case "not_applicable": return i18n.t("assessmentUi.semantic.not_applicable");
        case "declined_to_provide": return i18n.t("assessmentUi.semantic.declined_to_provide");
    }
}
function assessmentStatusLabel(status: AssessmentEditorView["status"]): string {
    switch (status) {
        case "draft": return i18n.t("assessmentUi.status.draft");
        case "background_complete": return i18n.t("assessmentUi.status.background_complete");
        case "selection_ready": return i18n.t("assessmentUi.status.selection_ready");
    }
}
