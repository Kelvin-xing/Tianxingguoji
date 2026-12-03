"use client";

import { useTranslation } from "react-i18next";
import { Button, Card, Empty, StatePage } from "@/components/ui/standard";

/**
 * Shown when a page throws while rendering. Users see a plain message, a retry and a way
 * home; only Next's opaque digest is shown, never the error message or stack.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useTranslation();
  return (
    <StatePage>
      <Card>
        <Empty title={t("errorPage.title")} detail={t("errorPage.detail")}
          action={<div className="ui-actions">
            <Button variant="primary" onClick={reset}>{t("errorPage.retry")}</Button>
            <a className="ui-button ui-secondary" href="/">{t("errorPage.home")}</a>
          </div>} />
        {error.digest ? <p className="ui-muted">{t("errorPage.reference", { digest: error.digest })}</p> : null}
      </Card>
    </StatePage>
  );
}
