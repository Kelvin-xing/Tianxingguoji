import { authenticateInternalPortalRequest } from "../handler.ts";
import { portalGrantOperations } from "../operations.ts";
import { createPortalGrantItemHandlers } from "./handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const defaultHandlers = createPortalGrantItemHandlers({
  authenticateInternal: authenticateInternalPortalRequest,
  ...portalGrantOperations,
});
export const DELETE = defaultHandlers.DELETE;
