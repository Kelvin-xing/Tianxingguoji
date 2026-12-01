"use client";

import { useTranslation } from "react-i18next";
import { Card, Empty, StatePage } from "@/components/ui/standard";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <StatePage>
      <Card>
        <Empty title={t("notFound.title")} detail={t("notFound.detail")}
          action={<a className="ui-button ui-secondary" href="/today">{t("notFound.home")}</a>} />
      </Card>
    </StatePage>
  );
}
