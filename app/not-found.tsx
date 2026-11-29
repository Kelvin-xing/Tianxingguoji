"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Card, Empty, Page } from "@/components/ui/standard";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <Page>
      <Card>
        <Empty title={t("notFound.title")} detail={t("notFound.detail")}
          action={<Link className="ui-button ui-secondary" href="/">{t("notFound.home")}</Link>} />
      </Card>
    </Page>
  );
}
