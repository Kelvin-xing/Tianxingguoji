'use client';
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { NotificationsWorkspace } from '@/components/notifications/NotificationsWorkspace';
import { Page, PageHeader } from '@/components/ui/standard';

export default function NotificationsPage() {
  useTranslation();
  return <Page><PageHeader title={i18n.t("notificationUi.title")} description={i18n.t("notificationUi.description")} /><NotificationsWorkspace /></Page>;
}
