export function passwordTemplateKind(kind:string) {
  if (kind === "password-reset") return "password_reset";
  if (kind === "password-changed") return "password_changed";
  return null;
}
