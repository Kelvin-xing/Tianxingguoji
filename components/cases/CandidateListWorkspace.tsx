"use client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { guardianConfirmationDefault, guardianConfirmationTimeError } from "./guardian-confirmation-time";
import { Button, Card, TextArea, FieldInput, FieldSelect, CopyText } from "@/components/ui/standard";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/workspace/Icon";
import { CandidateListIdempotencyAttempt, classifyCandidateListFailure, createCandidateList, getGuardianConfirmationOptions, listCandidateLists, listCandidateSchoolOptions, recordGuardianCandidateListDecision, reviewCandidateList, type CandidateListFailure, type CandidateListGuardianReceipt, type CandidateListReceipt, type CandidateListVersion, type CandidateSchoolOption, type FounderDecision, type GuardianChannel, type GuardianConfirmationOption, type GuardianDecision, } from "./candidate-list-client";
type ReadState = "loading" | "ready" | "empty" | "denied" | "unavailable";
type SupportingState = "idle" | "loading" | "ready" | "denied" | "unavailable";
type CommandFeedback = Readonly<{
    kind: "success" | "stale" | "validation" | "conflict" | "denied" | "unavailable";
    message: Copy;
}> | null;
interface CandidateListWorkspaceProps {
    readonly caseId: string;
    readonly initialCaseRecordVersion: number;
    readonly initialCaseStage: string;
    readonly initialWorkflowStatus: string;
    readonly selectionReady: boolean;
    readonly canManageCandidateLists: boolean;
    readonly canReviewCandidateLists: boolean;
}
export function CandidateListWorkspace({ caseId, initialCaseRecordVersion, initialCaseStage, initialWorkflowStatus, selectionReady, canManageCandidateLists, canReviewCandidateLists, }: CandidateListWorkspaceProps) {
    const { t } = useTranslation();
    const router = useRouter();
    const [editing, setEditing] = useState(false);
    const mounted = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const createAttempt = useRef(new CandidateListIdempotencyAttempt());
    const [readState, setReadState] = useState<ReadState>("loading");
    const [schoolState, setSchoolState] = useState<SupportingState>("loading");
    const [guardianState, setGuardianState] = useState<SupportingState>(canManageCandidateLists ? "loading" : "idle");
    const [versions, setVersions] = useState<readonly CandidateListVersion[]>([]);
    const [schools, setSchools] = useState<readonly CandidateSchoolOption[]>([]);
    const [guardians, setGuardians] = useState<readonly GuardianConfirmationOption[]>([]);
    const [selectedSchoolIds, setSelectedSchoolIds] = useState<readonly string[]>([]);
    const [applicationDeadlines, setApplicationDeadlines] = useState<Readonly<Record<string, string>>>({});
    const [applicationDeadlineRisks, setApplicationDeadlineRisks] = useState<Readonly<Record<string, boolean>>>({});
    const [schoolQuery, setSchoolQuery] = useState("");
    const [changeSummary, setChangeSummary] = useState("");
    const [creating, setCreating] = useState(false);
    const [writeDenied, setWriteDenied] = useState(false);
    const [feedback, setFeedback] = useState<CommandFeedback>(null);
    const applyCandidateLists = useCallback((items: readonly CandidateListVersion[]) => {
        setVersions(items);
        setReadState(items.length > 0 ? "ready" : "empty");
    }, []);
    const load = useCallback(async () => {
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setReadState("loading");
        setSchoolState("loading");
        if (canManageCandidateLists)
            setGuardianState("loading");
        const [listsResult, schoolsResult, guardiansResult] = await Promise.allSettled([
            listCandidateLists(caseId, nextController.signal),
            listCandidateSchoolOptions(nextController.signal),
            canManageCandidateLists
                ? getGuardianConfirmationOptions(caseId, nextController.signal)
                : Promise.resolve(Object.freeze([] as GuardianConfirmationOption[])),
        ]);
        if (!mounted.current || nextController.signal.aborted)
            return;
        if (listsResult.status === "fulfilled") {
            applyCandidateLists(listsResult.value.items);
        }
        else {
            const failure = classifyCandidateListFailure(listsResult.reason);
            setVersions([]);
            if (failure === "unauthenticated") {
                router.replace("/login");
            }
            setReadState(failure === "denied" || failure === "unauthenticated" ? "denied" : "unavailable");
        }
        if (schoolsResult.status === "fulfilled") {
            setSchools(schoolsResult.value);
            setSchoolState("ready");
        }
        else {
            setSchools([]);
            const failure = classifyCandidateListFailure(schoolsResult.reason);
            setSchoolState(failure === "denied" || failure === "unauthenticated" ? "denied" : "unavailable");
        }
        if (canManageCandidateLists) {
            if (guardiansResult.status === "fulfilled") {
                setGuardians(guardiansResult.value);
                setGuardianState("ready");
            }
            else {
                setGuardians([]);
                const failure = classifyCandidateListFailure(guardiansResult.reason);
                setGuardianState(failure === "denied" || failure === "unauthenticated" ? "denied" : "unavailable");
            }
        }
        if (controller.current === nextController)
            controller.current = null;
    }, [applyCandidateLists, canManageCandidateLists, caseId, router]);
    useEffect(() => {
        mounted.current = true;
        queueMicrotask(() => { if (mounted.current)
            void load(); });
        return () => {
            mounted.current = false;
            controller.current?.abort();
        };
    }, [load]);
    const latestVersion = versions[0] ?? null;
    const hasDecisionPending = latestVersion?.status === "submitted" || latestVersion?.status === "awaiting_guardian";
    const advisorAuthorized = canManageCandidateLists && guardianState === "ready" && !writeDenied;
    const canCreateVersion = advisorAuthorized && schoolState === "ready" && selectionReady &&
        initialWorkflowStatus === "active" && initialCaseStage === "background_collection" && !hasDecisionPending;
    const selectedDeadlinesValid = selectedSchoolIds.length > 0 && selectedSchoolIds.every((schoolId) => validLocalDateTime(applicationDeadlines[schoolId]));
    const filteredSchools = useMemo(() => {
        const query = schoolQuery.trim().toLocaleLowerCase("zh-HK");
        return query.length === 0
            ? schools
            : schools.filter((school) => school.display_name.toLocaleLowerCase("zh-HK").includes(query));
    }, [schoolQuery, schools]);
    const schoolNames = useMemo(() => new Map(schools.map((school) => [school.school_id, school.display_name])), [schools]);
    async function createVersion(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canCreateVersion || creating)
            return;
        const summary = changeSummary.trim();
        const chosen = selectedSchoolIds
            .map((id) => schools.find((school) => school.school_id === id))
            .filter((school): school is CandidateSchoolOption => school !== undefined);
        if (summary.length < 1 || summary.length > 1000 || chosen.length < 1 ||
            chosen.length > 50 || !selectedDeadlinesValid) {
            setFeedback({ kind: "validation", message: copy("candidateUi.validation") });
            return;
        }
        const input = {
            previous_version_id: latestVersion?.id ?? null,
            expected_case_record_version: initialCaseRecordVersion,
            change_summary: summary,
            items: chosen.map((school, index) => ({
                school_id: school.school_id,
                pinned_resolved_revision_id: school.resolved_revision_id,
                pinned_resolution_sha256: school.resolution_sha256,
                ordinal: index + 1,
                application_deadline: new Date(applicationDeadlines[school.school_id]!).toISOString(),
            })),
        } as const;
        setCreating(true);
        setFeedback(null);
        try {
            const receipt = await createCandidateList(caseId, input, createAttempt.current.keyFor(JSON.stringify(input)));
            await reloadAfterCommand(receipt);
            createAttempt.current.complete();
            setSelectedSchoolIds([]);
            setApplicationDeadlines({});
            setApplicationDeadlineRisks({});
            setChangeSummary("");
            setFeedback({ kind: "success", message: copy("candidateUi.submitted") });
        }
        catch (error: unknown) {
            if (!(await refreshChangedSchools(error, chosen)))
                await handleCommandFailure(error);
        }
        finally {
            setCreating(false);
        }
    }
    /**
     * A submitted list pins each school's directory reference. When the directory changed after the
     * options were loaded, the server rejects the stale pin with CONFLICT; resubmitting the same pins
     * would fail again, so reload the options and keep the advisor's draft for review.
     */
    async function refreshChangedSchools(error: unknown, chosen: readonly CandidateSchoolOption[]): Promise<boolean> {
        if (classifyCandidateListFailure(error) !== "conflict")
            return false;
        let latest: readonly CandidateSchoolOption[];
        try {
            latest = await listCandidateSchoolOptions();
        }
        catch {
            return false;
        }
        const current = new Map(latest.map((school) => [school.school_id, school]));
        const changed = chosen.some((school) => {
            const now = current.get(school.school_id);
            return !now || now.resolved_revision_id !== school.resolved_revision_id || now.resolution_sha256 !== school.resolution_sha256;
        });
        if (!changed)
            return false;
        setSchools(latest);
        setSelectedSchoolIds((ids) => ids.filter((id) => current.has(id)));
        createAttempt.current.complete();
        try {
            applyCandidateLists((await listCandidateLists(caseId)).items);
        }
        catch {
            // The draft is still valid to review; the version list reloads with the next read.
        }
        setFeedback({ kind: "conflict", message: copy("candidateUi.schoolsChanged") });
        return true;
    }
    async function reloadAfterCommand(receipt: CandidateListReceipt): Promise<void> {
        const authoritative = await listCandidateLists(caseId);
        const saved = authoritative.items.find((version) => version.id === receipt.id);
        if (!saved || saved.record_version !== receipt.record_version) {
            throw new TypeError("CandidateList receipt does not match authoritative read.");
        }
        applyCandidateLists(authoritative.items);
        router.refresh();
    }
    async function reloadAfterGuardianDecision(receipt: CandidateListGuardianReceipt): Promise<void> {
        await reloadAfterCommand(receipt);
        setFeedback(receipt.automation.application_tasks === "pending"
            ? { kind: "success", message: copy("candidateUi.guardianSavedPending") }
            : { kind: "success", message: copy("candidateUi.guardianSaved", { count: receipt.automation.provisioned_count }) });
    }
    async function handleCommandFailure(error: unknown): Promise<void> {
        const failure = classifyCandidateListFailure(error);
        if (failure === "stale" || failure === "conflict") {
            try {
                const authoritative = await listCandidateLists(caseId);
                applyCandidateLists(authoritative.items);
                router.refresh();
            }
            catch {
                setFeedback({ kind: "unavailable", message: copy("candidateUi.reloadFailed") });
                return;
            }
        }
        if (failure === "denied" || failure === "unauthenticated")
            setWriteDenied(true);
        setFeedback(feedbackForFailure(failure));
    }
    function toggleSchool(schoolId: string) {
        setSelectedSchoolIds((current) => current.includes(schoolId)
            ? current.filter((id) => id !== schoolId)
            : current.length >= 50 ? current : [...current, schoolId]);
        setFeedback(null);
    }
    function setApplicationDeadline(schoolId: string, value: string) {
        setApplicationDeadlines((current) => ({ ...current, [schoolId]: value }));
        setApplicationDeadlineRisks((current) => ({
            ...current,
            [schoolId]: validLocalDateTime(value) && new Date(value).valueOf() < Date.now(),
        }));
        setFeedback(null);
    }
    if (readState === "loading") {
        return <CandidateListState busy title={t("candidateUi.loadingTitle")} detail={t("candidateUi.loadingDetail")}/>;
    }
    if (readState === "denied") {
        return <CandidateListState title={t("candidateUi.readOnlyTitle")} detail={t("candidateUi.readOnlyDetail")}/>;
    }
    if (readState === "unavailable") {
        return (<CandidateListState title={t("candidateUi.unavailableTitle")} detail={t("candidateUi.unavailableDetail")}>
        <Button type="button" className="mt-3 ui-fit" onClick={() => void load()} variant="weak">
          <Icon name="rotate-ccw" size={15}/>{t("candidateUi.reload")}
        </Button>
      </CandidateListState>);
    }
    return (<Card className="ui-standard" editing={editing} aria-labelledby="candidate-lists-title" aria-busy={creating}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="candidate-lists-title" className="ui-card-title">{t("candidateUi.title")}</h3>
          <p className="ui-muted">{t("candidateUi.versionCount", { count: versions.length })}</p>
        </div>
        {canCreateVersion && <Button variant="text" onClick={() => setEditing(!editing)}>{t("candidateUi.createVersion")}</Button>}
        <Button type="button" className="shrink-0 ui-fit" onClick={() => void load()} variant="weak">
          <Icon name="rotate-ccw" size={15}/>{t("candidateUi.reload")}
        </Button>
      </div>

      {feedback ? <FeedbackNotice feedback={feedback}/> : null}
      {writeDenied ? (<div className="ui-notice mt-4" role="status">
          <Icon name="shield" size={15}/><span>{t("candidateUi.failure.denied")}</span>
        </div>) : null}
      {canManageCandidateLists && guardianState === "loading" ? (<div className="ui-notice mt-4"><Icon name="clock" size={15}/><span>{t("candidateUi.checkingAccess")}</span></div>) : null}
      {canManageCandidateLists && (guardianState === "denied" || guardianState === "unavailable") ? (<div className="ui-notice mt-4" role="status">
          <Icon name="shield" size={15}/><span>{t("candidateUi.advisorBlocked")}</span>
        </div>) : null}
      {schoolState === "denied" || schoolState === "unavailable" ? (<div className="ui-notice mt-4" role="status">
          <Icon name="shield" size={15}/><span>{t("candidateUi.schoolsUnavailable")}</span>
        </div>) : null}

      {canCreateVersion && editing ? (<form className="mt-5 border-t pt-5 space-y-4" onSubmit={createVersion}>
          <div>
            <h4 className="text-sm font-semibold">{t("candidateUi.createVersion")}</h4>
            <p className="ui-muted">{t("candidateUi.previousVersion", { version: latestVersion ? `v${latestVersion.version_number}` : t("candidateUi.none") })}</p>
          </div>
          <label className="block text-sm font-medium" htmlFor="candidate-list-change-summary">
            {t("candidateUi.changeSummary")}
            <TextArea id="candidate-list-change-summary" className="ui-control mt-1 min-h-20 w-full" value={changeSummary} minLength={1} maxLength={1000} required disabled={creating} onChange={(event) => { setChangeSummary(event.target.value); setFeedback(null); }}/>
          </label>
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <label className="block min-w-0 flex-1 text-sm font-medium" htmlFor="candidate-school-search">
                {t("candidateUi.school")}
                <FieldInput id="candidate-school-search" type="search" className="ui-control mt-1 w-full" value={schoolQuery} placeholder={t("candidateUi.searchSchools")} onChange={(event) => setSchoolQuery(event.target.value)}/>
              </label>
              <span className="ui-tag shrink-0">{t("candidateUi.selectedCount", { count: selectedSchoolIds.length })}</span>
            </div>
            {schoolState === "ready" && schools.length === 0 ? (<div className="ui-empty mt-3">{t("candidateUi.noSchools")}</div>) : (<div className="ui-choice-grid mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 max-h-72 overflow-y-auto" role="group" aria-label={t("candidateUi.schoolsGroup")}>
                {filteredSchools.map((school) => {
                    const selected = selectedSchoolIds.includes(school.school_id);
                    return (
                      <label key={school.school_id} className={`ui-choice-card ${selected ? "selected" : ""}`}>
                        <FieldInput type="checkbox" checked={selected} disabled={creating || (!selected && selectedSchoolIds.length >= 50)} onChange={() => toggleSchool(school.school_id)}/>
                        <span className="ui-choice-copy">
                          <strong>{school.display_name}{school.is_closed ? t("candidateUi.closedSuffix") : ""}</strong>
                          {selected && <small>{t("caseUi.referencePending")}</small>}
                        </span>
                      </label>
                    );
                })}
              </div>)}
            {selectedSchoolIds.length > 0 && (
              <div className="ui-inset ui-stack mt-4">
                {schools.filter(school => selectedSchoolIds.includes(school.school_id)).map(school => {
                  const deadline = applicationDeadlines[school.school_id] ?? "";
                  const overdue = applicationDeadlineRisks[school.school_id] === true;
                  return (
                    <label key={school.school_id} className="ui-muted font-medium" htmlFor={`application-deadline-${school.school_id}`}>
                      {t("candidateUi.deadlineLabel", { name: school.display_name })}
                      <FieldInput id={`application-deadline-${school.school_id}`} type="datetime-local" className="ui-control mt-1 w-full" value={deadline} required disabled={creating} aria-describedby={overdue ? `application-deadline-risk-${school.school_id}` : undefined} onChange={(event) => setApplicationDeadline(school.school_id, event.target.value)} onInput={(event) => setApplicationDeadline(school.school_id, event.currentTarget.value)} onBlur={(event) => setApplicationDeadline(school.school_id, event.currentTarget.value)}/>
                      {overdue && <span id={`application-deadline-risk-${school.school_id}`} className="mt-1 block">{t("candidateUi.overdueRisk")}</span>}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex justify-end">
            <Button type="submit" className="justify-center min-w-36" disabled={creating || !selectedDeadlinesValid || changeSummary.trim().length < 1} variant="primary">
              <Icon name={creating ? "clock" : "arrow-right"} size={15}/>
              {t(creating ? "candidateUi.submitting" : "candidateUi.submitVersion")}
            </Button>
          </div>
        </form>) : null}

      {readState === "empty" ? (<div className="ui-empty mt-5" aria-live="polite">
          <Icon name="clipboard" size={20}/><strong>{t("candidateUi.emptyTitle")}</strong><span>{t("candidateUi.emptyDetail")}</span>
        </div>) : (<div className="mt-5 border-t">
          {versions.map((version) => (<CandidateListVersionView key={version.id} version={version} caseId={caseId} caseRecordVersion={initialCaseRecordVersion} schoolNames={schoolNames} guardians={guardians} canReview={canReviewCandidateLists && !writeDenied} canRecordGuardian={advisorAuthorized} onSaved={reloadAfterCommand} onGuardianSaved={reloadAfterGuardianDecision} onFailure={handleCommandFailure}/>))}
        </div>)}
    </Card>);
}
function CandidateListVersionView({ version, caseId, caseRecordVersion, schoolNames, guardians, canReview, canRecordGuardian, onSaved, onGuardianSaved, onFailure, }: {
    readonly version: CandidateListVersion;
    readonly caseId: string;
    readonly caseRecordVersion: number;
    readonly schoolNames: ReadonlyMap<string, string>;
    readonly guardians: readonly GuardianConfirmationOption[];
    readonly canReview: boolean;
    readonly canRecordGuardian: boolean;
    readonly onSaved: (receipt: CandidateListReceipt) => Promise<void>;
    readonly onGuardianSaved: (receipt: CandidateListGuardianReceipt) => Promise<void>;
    readonly onFailure: (error: unknown) => Promise<void>;
}) {
    const { t } = useTranslation();
    return (<article className="py-5 border-b last:border-b-0">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold">{t("candidateUi.version", { number: version.version_number })}</h4>
            <span className={`ui-tag ${statusTone(version.status)}`}>{statusLabel(version.status)}</span>
            <span className="ui-tag">{t("candidateUi.recordVersion", { number: version.record_version })}</span>
          </div>
          <p className="mt-2 text-sm break-words">{version.change_summary}</p>
        </div>
        <time className="ui-muted shrink-0" dateTime={version.created_at}>
          {formatDateTime(version.created_at)}
        </time>
      </div>

      <ol className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-2" aria-label={t("candidateUi.versionSchools", { number: version.version_number })}>
        {version.items.map((item) => (<li key={item.id} className="flex min-w-0 items-start gap-2 text-sm">
            <span className="ui-muted tabular-nums mt-0.5">{item.ordinal}.</span>
            <span className="min-w-0 break-words">
              <span className="block">{item.school_name ?? t("candidateUi.schoolFallback", { id: item.school_id })}{item.is_closed ? t("candidateUi.closedSuffix") : ""}</span>
              {item.pinned_resolved_revision_id && item.pinned_resolution_sha256 && (
                <FixedSchoolReferenceLabel />
              )}
              <span className="mt-1 block ui-muted">
                {t("candidateUi.deadline", { value: item.application_deadline ? formatDateTime(item.application_deadline) : t("candidateUi.deadlineMissing") })}
              </span>
            </span>
          </li>))}
      </ol>

      <div className="ui-history mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        <DecisionSummary title={t("candidateUi.reviewDecision")} value={version.founder_approval
            ? `${t(version.founder_approval.decision === "approved" ? "candidateUi.approve" : "candidateUi.reject")} · ${version.founder_approval.reason}`
            : t("candidateUi.pending")} timestamp={version.founder_approval?.decided_at ?? null}/>
        <DecisionSummary title={t("candidateUi.guardianDecision")} value={version.guardian_decision
            ? `${t(version.guardian_decision.decision === "confirmed" ? "candidateUi.status.confirmed" : "candidateUi.notConfirmedState")} · ${channelLabel(version.guardian_decision.channel)}`
            : t("candidateUi.pending")} timestamp={version.guardian_decision?.decided_at ?? null}/>
      </div>

      {canReview && version.status === "submitted" ? (<FounderReviewForm version={version} caseId={caseId} onSaved={onSaved} onFailure={onFailure}/>) : null}
      {canRecordGuardian && version.status === "awaiting_guardian" &&
            version.founder_approval?.decision === "approved" ? (<GuardianDecisionForm version={version} caseId={caseId} caseRecordVersion={caseRecordVersion} guardians={guardians} onSaved={onGuardianSaved} onFailure={onFailure}/>) : null}
    </article>);
}
function FounderReviewForm({ version, caseId, onSaved, onFailure, }: {
    readonly version: CandidateListVersion;
    readonly caseId: string;
    readonly onSaved: (receipt: CandidateListReceipt) => Promise<void>;
    readonly onFailure: (error: unknown) => Promise<void>;
}) {
    const { t } = useTranslation();
    const attempt = useRef(new CandidateListIdempotencyAttempt());
    const [decision, setDecision] = useState<FounderDecision>("approved");
    const [reason, setReason] = useState("");
    const [pending, setPending] = useState(false);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const normalizedReason = reason.trim();
        if (pending || normalizedReason.length < 1 || normalizedReason.length > 1000)
            return;
        const input = { decision, expected_record_version: version.record_version, reason: normalizedReason } as const;
        setPending(true);
        try {
            const receipt = await reviewCandidateList(caseId, version.id, input, attempt.current.keyFor(JSON.stringify(input)));
            await onSaved(receipt);
            attempt.current.complete();
            setReason("");
        }
        catch (error: unknown) {
            await onFailure(error);
        }
        finally {
            setPending(false);
        }
    }
    return (<form className="mt-5 border-t pt-4 space-y-3" onSubmit={submit}>
      <fieldset disabled={pending}>
        <legend className="text-sm font-semibold">{t("candidateUi.reviewTitle")}</legend>
        <div className="mt-2 flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm"><FieldInput type="radio" name={`founder-${version.id}`} value="approved" checked={decision === "approved"} onChange={() => setDecision("approved")}/>{t("candidateUi.approve")}</label>
          <label className="flex items-center gap-2 text-sm"><FieldInput type="radio" name={`founder-${version.id}`} value="rejected" checked={decision === "rejected"} onChange={() => setDecision("rejected")}/>{t("candidateUi.rejectForChanges")}</label>
        </div>
      </fieldset>
      <label className="block text-sm font-medium" htmlFor={`founder-reason-${version.id}`}>
        {t("candidateUi.reason")}
        <TextArea id={`founder-reason-${version.id}`} className="ui-control mt-1 min-h-20 w-full" value={reason} minLength={1} maxLength={1000} required disabled={pending} onChange={(event) => setReason(event.target.value)}/>
      </label>
      <div className="flex justify-end"><Button type="submit" className="justify-center min-w-32" disabled={pending || reason.trim().length < 1} variant="primary"><Icon name={pending ? "clock" : "check"} size={15}/>{t(pending ? "candidateUi.submitting" : "candidateUi.submitReview")}</Button></div>
    </form>);
}
function GuardianDecisionForm({ version, caseId, caseRecordVersion, guardians, onSaved, onFailure, }: {
    readonly version: CandidateListVersion;
    readonly caseId: string;
    readonly caseRecordVersion: number;
    readonly guardians: readonly GuardianConfirmationOption[];
    readonly onSaved: (receipt: CandidateListGuardianReceipt) => Promise<void>;
    readonly onFailure: (error: unknown) => Promise<void>;
}) {
    const attempt = useRef(new CandidateListIdempotencyAttempt());
    const [relationshipId, setRelationshipId] = useState(guardians[0]?.guardian_relationship_id ?? "");
    const [decision, setDecision] = useState<GuardianDecision>("confirmed");
    const [channel, setChannel] = useState<GuardianChannel>("phone");
    const { t } = useTranslation();
    const approvedAt = version.founder_approval!.decided_at;
    const [decidedAt, setDecidedAt] = useState(() => guardianConfirmationDefault(approvedAt));
    const [timeError, setTimeError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const founderHash = version.founder_approval?.decision_sha256 ?? null;
    const selectedGuardian = guardians.find((guardian) => guardian.guardian_relationship_id === relationshipId);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (pending || !selectedGuardian || founderHash === null)
            return;
        const error = guardianConfirmationTimeError(decidedAt, approvedAt);
        setTimeError(error);
        if (error) return;
        const timestamp = new Date(decidedAt);
        const input = {
            bound_founder_decision_sha256: founderHash,
            channel,
            decision,
            expected_case_record_version: caseRecordVersion,
            expected_list_record_version: version.record_version,
            guardian_decided_at: timestamp.toISOString(),
            guardian_id: selectedGuardian.guardian_id,
            guardian_relationship_id: selectedGuardian.guardian_relationship_id,
        } as const;
        setPending(true);
        try {
            const receipt = await recordGuardianCandidateListDecision(caseId, version.id, input, attempt.current.keyFor(JSON.stringify(input)));
            await onSaved(receipt);
            attempt.current.complete();
        }
        catch (error: unknown) {
            await onFailure(error);
        }
        finally {
            setPending(false);
        }
    }
    if (guardians.length === 0) {
        return (<div className="ui-notice warning mt-5" role="status">
        <Icon name="users" size={15}/><span>{t("candidateUi.noGuardians")}</span>
      </div>);
    }
    return (<form className="mt-5 border-t pt-4 space-y-3" onSubmit={submit}>
      <div><h5 className="text-sm font-semibold">{t("candidateUi.guardianTitle")}</h5><p className="ui-muted">{t("candidateUi.guardianDetail")}</p></div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block text-sm font-medium" htmlFor={`guardian-${version.id}`}>
          {t("candidateUi.guardianRelationship")}
          <FieldSelect id={`guardian-${version.id}`} className="ui-control mt-1 w-full" value={relationshipId} disabled={pending} required onChange={(event) => setRelationshipId(event.target.value)}>
            {guardians.map((guardian) => <option key={guardian.guardian_relationship_id} value={guardian.guardian_relationship_id}>{guardian.display_name} · {relationshipLabel(guardian)}</option>)}
          </FieldSelect>
        </label>
        <label className="block text-sm font-medium" htmlFor={`guardian-channel-${version.id}`}>
          {t("candidateUi.channel")}
          <FieldSelect id={`guardian-channel-${version.id}`} className="ui-control mt-1 w-full" value={channel} disabled={pending} onChange={(event) => setChannel(event.target.value as GuardianChannel)}><option value="phone">{t("candidateUi.channels.phone")}</option><option value="wechat">{t("candidateUi.channels.wechat")}</option><option value="in_person">{t("candidateUi.channels.in_person")}</option></FieldSelect>
        </label>
        <label className="block text-sm font-medium" htmlFor={`guardian-decided-at-${version.id}`}>
          {t("candidateUi.confirmedAt")}
          <FieldInput id={`guardian-decided-at-${version.id}`} type="datetime-local" className="ui-control mt-1 w-full" value={decidedAt} step="0.001" aria-describedby={`guardian-time-error-${version.id}`} required disabled={pending} onChange={(event) => setDecidedAt(event.target.value)} onInput={(event) => setDecidedAt(event.currentTarget.value)} onBlur={(event) => setDecidedAt(event.currentTarget.value)}/>
        </label>
        <fieldset disabled={pending}>
          <legend className="text-sm font-medium">{t("candidateUi.decision")}</legend>
          <div className="mt-3 flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm"><FieldInput type="radio" name={`guardian-decision-${version.id}`} value="confirmed" checked={decision === "confirmed"} onChange={() => setDecision("confirmed")}/>{t("candidateUi.confirm")}</label>
            <label className="flex items-center gap-2 text-sm"><FieldInput type="radio" name={`guardian-decision-${version.id}`} value="not_confirmed" checked={decision === "not_confirmed"} onChange={() => setDecision("not_confirmed")}/>{t("candidateUi.notConfirm")}</label>
          </div>
        </fieldset>
      </div>
      <div id={`guardian-time-error-${version.id}`} role="alert">{timeError ? t(timeError) : null}</div>
      <div className="flex justify-end"><Button type="submit" className="justify-center min-w-32" disabled={pending || !selectedGuardian || !decidedAt} variant="primary"><Icon name={pending ? "clock" : "check"} size={15}/>{t(pending ? "candidateUi.submitting" : "candidateUi.saveConfirmation")}</Button></div>
    </form>);
}
function DecisionSummary({ title, value, timestamp }: {
    readonly title: string;
    readonly value: string;
    readonly timestamp: string | null;
}) {
    return <div className="min-w-0"><div className="ui-muted font-semibold">{title}</div><div className="mt-1 text-sm break-words">{value}</div>{timestamp ? <time className="mt-1 block ui-muted" dateTime={timestamp}>{formatDateTime(timestamp)}</time> : null}</div>;
}
function CandidateListState({ busy = false, title, detail, children }: {
    readonly busy?: boolean;
    readonly title: string;
    readonly detail: string;
    readonly children?: ReactNode;
}) {
    return <Card className="ui-standard" aria-busy={busy}><div className="ui-empty"><Icon name={busy ? "clock" : "clipboard"} size={20}/><strong>{title}</strong><span>{detail}</span>{children}</div></Card>;
}
function FeedbackNotice({ feedback }: {
    readonly feedback: NonNullable<CommandFeedback>;
}) {
    return <div className={`ui-notice mt-4 ${feedback.kind === "success" ? "" : "warning"}`} role={feedback.kind === "success" ? "status" : "alert"}><Icon name={feedback.kind === "success" ? "check-circle" : "activity"} size={15}/><span><CopyText value={feedback.message} /></span></div>;
}
function feedbackForFailure(failure: CandidateListFailure): NonNullable<CommandFeedback> {
    if (failure === "stale")
        return { kind: "stale", message: copy("candidateUi.failure.stale") };
    if (failure === "validation")
        return { kind: "validation", message: copy("candidateUi.failure.validation") };
    if (failure === "conflict")
        return { kind: "conflict", message: copy("candidateUi.failure.conflict") };
    if (failure === "denied" || failure === "unauthenticated")
        return { kind: "denied", message: copy("candidateUi.failure.denied") };
    return { kind: "unavailable", message: copy("candidateUi.failure.unavailable") };
}
function statusLabel(status: CandidateListVersion["status"]): string {
    return i18n.t(`candidateUi.status.${status}`);
}
function statusTone(status: CandidateListVersion["status"]): string {
    if (status === "confirmed")
        return "primary";
    if (status === "returned")
        return "warning";
    if (status === "submitted" || status === "awaiting_guardian")
        return "warning";
    return "";
}
function channelLabel(channel: GuardianChannel): string {
    return i18n.t(`candidateUi.channels.${channel}`);
}
function relationshipLabel(guardian: GuardianConfirmationOption): string {
    const description = guardian.relationship_description ? ` · ${guardian.relationship_description}` : "";
    const primary = guardian.is_primary_contact ? i18n.t("candidateUi.primaryContactSuffix") : "";
    const legal = guardian.is_legal_guardian ? i18n.t("candidateUi.legalGuardianSuffix") : "";
    return `${guardianRelationshipTypeLabel(guardian.relationship_type)}${description}${primary}${legal}`;
}
function guardianRelationshipTypeLabel(value: string): string {
    const key = `guardianRelationshipType.${value}`;
    return i18n.exists(key) ? i18n.t(key) : i18n.t("portalAccessUi.relationshipFallback");
}
function formatDateTime(value: string): string {
    return new Intl.DateTimeFormat(i18n.language === "en" ? "en-GB" : "zh-HK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Hong_Kong" }).format(new Date(value));
}
function toLocalDateTime(value: Date): string {
    const offset = value.getTimezoneOffset() * 60000;
    return new Date(value.getTime() - offset).toISOString().slice(0, 16);
}
function validLocalDateTime(value: string | undefined): boolean {
    return typeof value === "string" && value.length > 0 && Number.isFinite(new Date(value).valueOf());
}

function FixedSchoolReferenceLabel() {
  const { t } = useTranslation();
  return <small className="block ui-muted">{t("caseUi.referenceFixed")}</small>;
}
