import { readAuthForm } from "../limited-form";
import { completePasswordReset, loadAuthMode } from "@/modules/identity/server";

export async function POST(request: Request) {
  let location = "/login/reset?error=service_unavailable";
  try {
    if (loadAuthMode() === "internal-email") {
      const form = await readAuthForm(request);
      const value = (name:string) => typeof form.get(name) === "string" ? String(form.get(name)) : "";
      const outcome = await completePasswordReset(value("reset_credential"),value("password"),value("password_confirmation"));
      location = outcome === "success" ? "/login?reset=1" : "/login/reset?error="+outcome;
    }
  } catch { console.error("password_reset_completion_unavailable"); }
  return new Response(null,{status:303,headers:{location,"cache-control":"no-store"}});
}
