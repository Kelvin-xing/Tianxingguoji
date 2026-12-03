import { after } from "next/server";
import { loadAuthMode, requestPasswordReset } from "@/modules/identity/server";
import { handleResetRequest } from "./request-handler.ts";

export function POST(request: Request) {
  return handleResetRequest(request, {
    enabled: () => loadAuthMode() === "internal-email",
    defer: after,
    deliver: requestPasswordReset,
  });
}
