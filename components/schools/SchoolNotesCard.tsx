'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { copy, type Copy } from "@/components/ui/copy";
import { formatHkDateTime } from "@/components/ui/format-date";
import { Button, Card, ConfirmButton, CopyText, Notice, Tag, TextArea } from "@/components/ui/standard";
import { ApiClientError } from "@/lib/api/client";
import {
  createSchoolNote, deleteSchoolNote, listSchoolNotes, updateSchoolNote,
  SCHOOL_NOTE_MAX_LENGTH, type SchoolNote, type SchoolNotesView,
} from "./school-notes-client";

const VISIBLE_RECENT = 5;
type LoadState = "loading" | "ready" | "denied" | "notReady" | "error";

/**
 * Advisor notes on a school (BR-051 v73). Kept apart from the school's directory data:
 * it loads and saves on its own and never locks, or is locked by, the directory edit groups.
 */
export function SchoolNotesCard({ schoolId }: { readonly schoolId: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>("loading");
  const [view, setView] = useState<SchoolNotesView | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ readonly text: Copy; readonly warning: boolean } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  // One key per pending command, so a retry after a lost response is not applied twice.
  const pending = useRef<{ readonly payload: string; readonly key: string } | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    listSchoolNotes(schoolId, signal)
      .then((value) => {
        if (signal?.aborted) return;
        setView(value);
        setState("ready");
      })
      .catch((error: unknown) => {
        if (signal?.aborted) return;
        setState(error instanceof ApiClientError && [401, 403].includes(error.status) ? "denied"
          : error instanceof ApiClientError && error.status === 404 ? "notReady" : "error");
      });
  }, [schoolId]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);

  function keyFor(payload: string): string {
    if (pending.current?.payload !== payload) pending.current = { payload, key: `school-note-${crypto.randomUUID()}` };
    return pending.current.key;
  }

  async function run(payload: string, command: (key: string) => Promise<unknown>, done: Copy): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      await command(keyFor(payload));
      pending.current = null;
      setNotice({ text: done, warning: false });
      load();
      return true;
    } catch (error) {
      if (error instanceof ApiClientError && error.code === "NOTE_PIN_LIMIT") {
        pending.current = null;
        setNotice({ text: copy("schoolNotes.pinLimit", { count: view?.pinnedLimit ?? 3 }), warning: true });
        load();
      } else if (error instanceof ApiClientError && (error.code === "STALE_VERSION" || error.status === 409)) {
        pending.current = null;
        setNotice({ text: copy("schoolNotes.stale"), warning: true });
        load();
      } else if (error instanceof ApiClientError && [400, 422].includes(error.status)) {
        pending.current = null;
        setNotice({ text: copy("schoolNotes.invalid", { max: SCHOOL_NOTE_MAX_LENGTH }), warning: true });
      } else if (error instanceof ApiClientError && [401, 403].includes(error.status)) {
        pending.current = null;
        setNotice({ text: copy("schoolNotes.denied"), warning: true });
      } else {
        // Unknown outcome: keep the key so pressing again retries the same command.
        setNotice({ text: copy("schoolNotes.failed"), warning: true });
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const body = draft.trim();
    if (!body || body.length > SCHOOL_NOTE_MAX_LENGTH) {
      setNotice({ text: copy("schoolNotes.invalid", { max: SCHOOL_NOTE_MAX_LENGTH }), warning: true });
      return;
    }
    // The draft is kept until the server confirms, so nothing typed is lost on failure.
    if (await run(`create:${body}`, key => createSchoolNote(schoolId, body, key), copy("schoolNotes.added"))) setDraft("");
  }

  async function saveEdit(note: SchoolNote) {
    const body = editText.trim();
    if (!body || body.length > SCHOOL_NOTE_MAX_LENGTH) {
      setNotice({ text: copy("schoolNotes.invalid", { max: SCHOOL_NOTE_MAX_LENGTH }), warning: true });
      return;
    }
    if (body === note.body) {
      setEditingId(null);
      return;
    }
    if (await run(`edit:${note.id}:${note.recordVersion}:${body}`, key => updateSchoolNote(schoolId, note, { body }, key), copy("schoolNotes.saved"))) setEditingId(null);
  }

  function submitOnShortcut(event: KeyboardEvent<HTMLTextAreaElement>, action: () => void) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      if (!busy) action();
    }
  }

  const items = view?.items ?? [];
  const pinned = items.filter(note => note.pinned);
  // Pinned first, then newest first; five in total by default (BR-051 v73 K6).
  const ordered = [...pinned, ...items.filter(note => !note.pinned)];
  const shown = showAll ? ordered : ordered.slice(0, VISIBLE_RECENT);
  const pinFull = pinned.length >= (view?.pinnedLimit ?? 3);

  return <Card title={t("schoolNotes.title")} aria-busy={busy || state === "loading"}>
    <p className="ui-muted">{t("schoolNotes.description")}</p>
    {state === "loading" && <p className="ui-muted" role="status">{t("schoolNotes.loading")}</p>}
    {state === "denied" && <Notice warning>{t("schoolNotes.deniedRead")}</Notice>}
    {state === "notReady" && <Notice>{t("schoolNotes.notReady")}</Notice>}
    {state === "error" && <Notice warning>{t("schoolNotes.loadFailed")}<Button className="ui-fit" onClick={() => { setState("loading"); load(); }}>{t("schoolNotes.reload")}</Button></Notice>}
    {state === "ready" && view ? <>
      {view.canCreate && <div className="ui-stack">
        <label className="ui-field"><span>{t("schoolNotes.newLabel")}</span>
          <TextArea value={draft} maxLength={SCHOOL_NOTE_MAX_LENGTH} disabled={busy} placeholder={t("schoolNotes.placeholder")}
            onChange={event => { setDraft(event.target.value); setNotice(null); }}
            onKeyDown={event => submitOnShortcut(event, () => void add())} />
        </label>
        <div className="ui-actions">
          <Button variant="primary" disabled={busy || !draft.trim()} aria-busy={busy} onClick={() => void add()}>{busy ? t("schoolNotes.saving") : t("schoolNotes.add")}</Button>
          <span className="ui-muted">{t("schoolNotes.counter", { count: draft.length, max: SCHOOL_NOTE_MAX_LENGTH })} · {t("schoolNotes.shortcut")}</span>
        </div>
      </div>}
      {notice && <Notice warning={notice.warning}><CopyText value={notice.text} /></Notice>}
      {items.length === 0 ? <p className="ui-muted">{t("schoolNotes.empty")}</p> : <div className="ui-stack">
        {shown.map(note => <article key={note.id} className="ui-inset ui-stack">
          <div className="ui-row">
            {note.pinned && <Tag tone="primary">{t("schoolNotes.pinned")}</Tag>}
            <span className="ui-muted">{note.authorDisplayName} · {formatHkDateTime(note.createdAt)}{note.editedAt ? ` · ${t("schoolNotes.edited", { time: formatHkDateTime(note.editedAt) })}` : ""}</span>
          </div>
          {editingId === note.id ? <>
            <TextArea aria-label={t("schoolNotes.editLabel")} value={editText} maxLength={SCHOOL_NOTE_MAX_LENGTH} disabled={busy}
              onChange={event => setEditText(event.target.value)}
              onKeyDown={event => submitOnShortcut(event, () => void saveEdit(note))} />
            <div className="ui-actions">
              <Button disabled={busy} onClick={() => setEditingId(null)}>{t("ui.cancel")}</Button>
              <Button variant="primary" disabled={busy || !editText.trim()} onClick={() => void saveEdit(note)}>{t("schoolNotes.save")}</Button>
            </div>
          </> : <>
            <p className="ui-preserve-lines">{note.body}</p>
            {(note.canEdit || note.canPin || note.canDelete) && <div className="ui-actions">
              {note.canEdit && <Button variant="text" disabled={busy || editingId !== null} onClick={() => { setEditingId(note.id); setEditText(note.body); setNotice(null); }}>{t("schoolNotes.edit")}</Button>}
              {note.canPin && <Button variant="text" disabled={busy || editingId !== null || (!note.pinned && pinFull)}
                title={!note.pinned && pinFull ? t("schoolNotes.pinLimit", { count: view.pinnedLimit }) : undefined}
                onClick={() => void run(`pin:${note.id}:${note.recordVersion}:${!note.pinned}`, key => updateSchoolNote(schoolId, note, { pinned: !note.pinned }, key), copy(note.pinned ? "schoolNotes.unpinnedDone" : "schoolNotes.pinnedDone"))}>
                {t(note.pinned ? "schoolNotes.unpin" : "schoolNotes.pin")}
              </Button>}
              {note.canDelete && <ConfirmButton variant="text" disabled={busy || editingId !== null} confirmation={t("schoolNotes.deleteConfirm")}
                confirmationDetail={<p className="ui-preserve-lines">{note.body.length > 200 ? `${note.body.slice(0, 200)}…` : note.body}</p>}
                onClick={() => void run(`delete:${note.id}:${note.recordVersion}`, key => deleteSchoolNote(schoolId, note, key), copy("schoolNotes.deleted"))}>
                {t("schoolNotes.delete")}
              </ConfirmButton>}
            </div>}
          </>}
        </article>)}
        {!showAll && ordered.length > VISIBLE_RECENT && <Button className="ui-fit" onClick={() => setShowAll(true)}>{t("schoolNotes.showAll", { count: items.length })}</Button>}
      </div>}
    </> : null}
  </Card>;
}
