import { isIP } from "node:net";
import { readAuthForm } from "../limited-form.ts";
export async function handleResetRequest(request: Request, deps: {
  enabled: () => boolean;
  defer: (job: () => Promise<void>) => void;
  deliver: (email: string, ip: string) => Promise<void>;
}) {
  try {
    if (deps.enabled()) {
      const email = (await readAuthForm(request)).get("email");
      // The single ingress must overwrite this header and block direct access to the app.
      // Without a trusted ingress all callers share a conservative quota.
      const peer = process.env.PASSWORD_RESET_TRUST_PROXY === "1" ? request.headers.get("x-real-ip") : null;
      const ip = peer && isIP(peer) ? new URL("http://" + (isIP(peer) === 6 ? "["+peer+"]" : peer)).hostname : "shared";
      if (email !== null) deps.defer(async () => {
        try { await deps.deliver(email, ip); }
        catch { console.error("password_reset_background_unavailable"); }
      });
    }
  } catch { console.error("password_reset_request_unavailable"); }
  return new Response(null, {status:303,headers:{location:"/login/forgot?sent=1","cache-control":"no-store"}});
}
