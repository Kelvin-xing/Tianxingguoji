import Link from "next/link";

import { Card, Notice, StatePage, TranslatedText } from "@/components/ui/standard";

import { ForgetResetToken } from "./ForgetResetToken";
import { PasswordResetForm } from "./PasswordResetForm";

const errorMessages: Readonly<Record<string, string>> = {
  invalid_link: "loginUi.reset.error.invalid_link",
  password: "loginUi.reset.error.password",
  service_unavailable: "loginUi.reset.error.service_unavailable",
};

/** Identity contract §6.1: the server redirects back here with ?error=<code> on failure. */
export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ readonly error?: string }>;
}) {
  const { error } = await searchParams;
  const errorMessage = error ? errorMessages[error] ?? errorMessages.service_unavailable : undefined;
  // A used or expired link cannot be retried; offer a new request instead of the form.
  const linkDead = error === "invalid_link";

  return (
    <StatePage>
      <Card>
        <p className="ui-muted"><TranslatedText translationKey="loginUi.eyebrow" /></p>
        <h1><TranslatedText translationKey="loginUi.reset.title" /></h1>
        {errorMessage ? <Notice warning><TranslatedText translationKey={errorMessage} /></Notice> : null}
        {linkDead ? null : <p className="ui-muted"><TranslatedText translationKey="loginUi.reset.description" /></p>}
        {linkDead ? <ForgetResetToken /> : <PasswordResetForm />}
        <Link className="ui-link" href="/login/forgot"><TranslatedText translationKey="loginUi.reset.requestAgain" /></Link>
        <Link className="ui-link" href="/login"><TranslatedText translationKey="loginUi.reset.back" /></Link>
      </Card>
    </StatePage>
  );
}
