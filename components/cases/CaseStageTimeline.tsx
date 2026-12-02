"use client";

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { casePersonName } from "./case-person-name";
import { useEffect, useState } from "react";

import { Card, Progress, DataList, TranslatedText } from "@/components/ui/standard";
import type { CaseWorkspaceStage } from "@/modules/cases/client";
import { listTasks, type CaseWorkspaceTask } from "@/modules/tasks/client";

const stages = (): ReadonlyArray<{ readonly key: CaseWorkspaceStage; readonly label: string }> => [
  { key: "signed", label: i18n.t("caseUi.stage.signed") },
  { key: "background_collection", label: i18n.t("caseUi.stageShort.background_collection") },
  { key: "school_selection_confirmed", label: i18n.t("caseUi.stageShort.school_selection_confirmed") },
  { key: "application_in_progress", label: i18n.t("caseUi.stageShort.application_in_progress") },
  { key: "closed", label: i18n.t("caseUi.stage.closed") },
];

const TERMINAL_TASK_STATES = new Set(["completed", "cancelled", "rejected"]);

interface CaseStageTimelineProps {
  readonly caseId: string;
  readonly stage: CaseWorkspaceStage;
  readonly primaryOwnerLabel: string;
}

/**
 * The case record owns the primary Advisor binding. Application and interview
 * ownership is task data, so this component refreshes that small projection
 * without changing the case API contract.
 */
export function CaseStageTimeline({
  caseId,
  stage,
  primaryOwnerLabel,
}: CaseStageTimelineProps) {
  useTranslation();
  const [tasks, setTasks] = useState<readonly CaseWorkspaceTask[]>([]);
  const stageIndex = stages().findIndex((item) => item.key === stage);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    void listTasks(caseId, controller.signal)
      .then((result) => {
        if (mounted && result.audience === "case_workspace") setTasks(result.tasks);
      })
      .catch(() => {
        // The primary Advisor remains the truthful fallback when task data is
        // unavailable; the timeline itself must not become a blocking screen.
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [caseId]);

  const applicationOwners = activeTaskOwners(tasks, ["application_prepare_submit", "interview_support"]);

  return <Card title={i18n.t("caseUi.list.stageFilter")}>
    <Progress steps={stages().map((item, index) => ({
      label: item.label,
      state: index < stageIndex ? 'complete' : index === stageIndex ? 'current' : 'future',
    }))} />
    <details className="ui-history"><summary><TranslatedText translationKey="caseUi.stageOwners" /></summary>
      <DataList items={stages().map(item => ({ label: item.label, value: i18n.t("caseUi.timeline.owner", { name: ownerForStage(item.key, casePersonName(primaryOwnerLabel), applicationOwners.map(casePersonName)) }) }))} />
    </details>
  </Card>;

}

function ownerForStage(
  stage: CaseWorkspaceStage,
  primaryOwnerLabel: string,
  applicationOwners: readonly string[],
): string {
  if (stage === "school_selection_confirmed") return i18n.t("caseUi.timeline.selectionOwners", { owner: primaryOwnerLabel });
  if (stage === "application_in_progress" && applicationOwners.length > 0) return applicationOwners.join(i18n.t("caseUi.timeline.separator"));
  if (stage === "closed") return "Founder";
  return primaryOwnerLabel;
}

function activeTaskOwners(
  tasks: readonly CaseWorkspaceTask[],
  kinds: readonly CaseWorkspaceTask["task_kind"][],
): readonly string[] {
  const owners: string[] = [];
  for (const task of tasks) {
    if (!kinds.includes(task.task_kind) || TERMINAL_TASK_STATES.has(task.state)) continue;
    if (!owners.includes(task.assignee.label)) owners.push(task.assignee.label);
  }
  return owners;
}
