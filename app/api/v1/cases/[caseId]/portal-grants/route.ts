import { portalGrantOperations } from "./operations.ts";
import {
  authenticateInternalPortalRequest,
  createPortalGrantCollectionHandlers,
  type PortalGrantRouteDependencies,
} from "./handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const defaultHandlers = createPortalGrantCollectionHandlers({
  authenticateInternal: authenticateInternalPortalRequest,
  ...portalGrantOperations,
} as PortalGrantRouteDependencies);

export const GET = defaultHandlers.GET;
export const POST = defaultHandlers.POST;
