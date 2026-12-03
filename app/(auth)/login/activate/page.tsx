import Link from "next/link";

import { Card, Notice, StatePage, TranslatedText } from "@/components/ui/standard";

import { InviteActivationForm } from "./InviteActivationForm";

const errorMessages: Readonly<Record<string, string>> = {
  invalid_invite: "loginUi.activate.error.invalid_invite",
  service_unavailable: "loginUi.activate.error.service_unavailable",
  configuration: "loginUi.activate.error.configuration",
};

export default async function InviteActivationPage({
  searchParams,
}: {
  searchParams: Promise<{ readonly error?: string }>;
}) {
  const { error } = await searchParams;
  const errorMessage = error ? errorMessages[error] : undefined;

  return (
    <StatePage>
      <Card>
        <p className="ui-muted"><TranslatedText translationKey="loginUi.eyebrow" /></p>
        <h1><TranslatedText translationKey="loginUi.activate.title" /></h1>
        <p className="ui-muted"><TranslatedText translationKey="loginUi.activate.description" /></p>
        {errorMessage ? <Notice warning><TranslatedText translationKey={errorMessage} /></Notice> : null}
        <InviteActivationForm />
        <Link className="ui-link" href="/login"><TranslatedText translationKey="loginUi.activate.back" /></Link>
      </Card>
    </StatePage>
  );
}
