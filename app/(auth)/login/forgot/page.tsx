import Link from "next/link";

import { Card, Notice, StatePage, TranslatedText } from "@/components/ui/standard";
import { loadAuthMode } from "@/modules/identity/server";

import { PasswordResetRequestForm } from "./PasswordResetRequestForm";

export const dynamic = "force-dynamic";

/** Identity contract §6.1: the request always lands on ?sent=1, whether or not the account exists. */
export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ readonly sent?: string }>;
}) {
  const { sent } = await searchParams;
  let supported = false;
  try {
    supported = loadAuthMode() === "internal-email";
  } catch {
    // A rejected environment shows the unavailable notice instead of a form.
  }

  return (
    <StatePage>
      <Card>
        <p className="ui-muted"><TranslatedText translationKey="loginUi.eyebrow" /></p>
        <h1><TranslatedText translationKey="loginUi.forgot.title" /></h1>
        {!supported ? (
          <Notice warning><TranslatedText translationKey="loginUi.forgot.unavailable" /></Notice>
        ) : sent === "1" ? (
          <Notice><TranslatedText translationKey="loginUi.forgot.sent" /></Notice>
        ) : (
          <>
            <p className="ui-muted"><TranslatedText translationKey="loginUi.forgot.description" /></p>
            <PasswordResetRequestForm />
          </>
        )}
        <Link className="ui-link" href="/login"><TranslatedText translationKey="loginUi.forgot.back" /></Link>
      </Card>
    </StatePage>
  );
}
