'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useRef, useState, type FormEvent } from "react";

import { Button, Input } from "@/components/ui/standard";

export function PasswordResetRequestForm() {
  useTranslation();
  const locked = useRef(false);
  const [pending, setPending] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (locked.current) {
      event.preventDefault();
      return;
    }
    locked.current = true;
    setPending(true);
  }

  return (
    <form action="/api/v1/auth/password-resets" method="post" encType="application/x-www-form-urlencoded" className="ui-stack" onSubmit={handleSubmit}>
      <Input label={i18n.t("loginUi.email")} id="email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
      <Button className="ui-full" type="submit" variant="primary" disabled={pending} aria-busy={pending}>
        {pending ? i18n.t("loginUi.forgot.sending") : i18n.t("loginUi.forgot.submit")}
      </Button>
    </form>
  );
}
