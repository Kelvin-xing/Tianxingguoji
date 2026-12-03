'use client'

import { useEffect } from "react";

import { forgetResetToken } from "./PasswordResetForm";

/** Rendered once a reset link is dead or the reset has succeeded, so the tab drops the kept token. */
export function ForgetResetToken() {
  useEffect(() => forgetResetToken(), []);
  return null;
}
