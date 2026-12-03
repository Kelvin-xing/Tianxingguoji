import { isIP } from "node:net";
import { loadAuthMode, requestPasswordReset } from "@/modules/identity/server";

export async function POST(request: Request) {
  try {
    if (loadAuthMode() === "internal-email" && request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
      const email = (await request.formData()).get("email");
      // The single ingress must overwrite this header and block direct access to the app.
      // Without a trusted ingress all callers share a conservative quota.
      const peer = process.env.PASSWORD_RESET_TRUST_PROXY === "1" ? request.headers.get("x-real-ip") : null;
      const ip = peer && isIP(peer) ? new URL("http://" + (isIP(peer) === 6 ? "["+peer+"]" : peer)).hostname : "shared";
      if (typeof email === "string") await requestPasswordReset(email, ip);
    }
  } catch { console.error("password_reset_request_unavailable"); }
  return new Response(null, {status:303,headers:{location:"/login/forgot?sent=1","cache-control":"no-store"}});
}
