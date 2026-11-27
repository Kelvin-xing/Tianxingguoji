import { NotificationsWorkspace } from '@/components/notifications/NotificationsWorkspace';
import { Page, PageHeader } from '@/components/ui/standard';

export default function NotificationsPage() {
  return <Page><PageHeader title="通知" description="查看需要你處理的提醒。" /><NotificationsWorkspace /></Page>;
}
