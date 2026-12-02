import Link from "next/link";

import { TranslatedText } from "@/components/ui/standard";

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
    <main className="min-h-screen flex items-center justify-center p-6" style={{ background: "var(--page-bg)" }}>
      <section className="w-full max-w-md">
        <div className="mb-8">
          <div className="eyebrow"><TranslatedText translationKey="loginUi.eyebrow" /></div>
          <h1 className="text-2xl font-semibold mt-2" style={{ color: "var(--text-primary)" }}>
            <TranslatedText translationKey="loginUi.activate.title" />
          </h1>
          <p className="mt-2 text-sm leading-6" style={{ color: "var(--text-secondary)" }}>
            <TranslatedText translationKey="loginUi.activate.description" />
          </p>
        </div>
        {errorMessage ? (
          <p className="form-error mb-4" role="alert"><TranslatedText translationKey={errorMessage} /></p>
        ) : null}
        <InviteActivationForm />
        <Link className="inline-block mt-6 text-sm" href="/login">
          <TranslatedText translationKey="loginUi.activate.back" />
        </Link>
      </section>
    </main>
  );
}
