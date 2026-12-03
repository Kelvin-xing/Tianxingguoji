import { passwordTemplateKind } from "./path-kind.ts";
import { requireApiRequestAccessContext } from '@/app/api/v1/request-access'
import {
  EmailTemplateRequestError,
  readSaveEmailTemplateRequest,
} from '@/app/api/v1/email/templates/internal-user-invitation/route-contract'
import {
  passwordTemplates,
  EmailTemplateRuntimeUnavailable,
  getEmailTemplateRuntime,
  isEmailTemplateError,
} from '@/modules/email/server'
import { createApiError, handleApiRequest } from '@/modules/shared/public'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{kind:string}> };
function templateKind(slug:string) {
  const kind = passwordTemplateKind(slug);
  if (!kind) throw createApiError("NOT_FOUND");
  return kind;
}
export async function GET(request: Request, ctx: Context): Promise<Response> {
  return handleApiRequest(request, async () => {
    try {
      const actor = await requireApiRequestAccessContext()
      const kind=templateKind((await ctx.params).kind);
      const template = await getEmailTemplateRuntime().service.get(actor,kind)
      return {
        template_kind: template.kind,
        template_name: passwordTemplates[kind].subject_template,
        subject: template.subject,
        body_text: template.bodyText,
        customized: template.customized,
        record_version: template.recordVersion,
        updated_at: template.updatedAt,
        default_subject: passwordTemplates[kind].subject_template,
        default_body_text: passwordTemplates[kind].body_text_template,
      }
    } catch (error) {
      throw mapEmailTemplateError(error)
    }
  })
}

export async function PUT(request: Request, ctx: Context): Promise<Response> {
  return handleApiRequest(request, async (requestContext) => {
    try {
      const command = await readSaveEmailTemplateRequest(request)
      const actor = await requireApiRequestAccessContext()
      const receipt = await getEmailTemplateRuntime().service.save({
        actor,kind:templateKind((await ctx.params).kind),
        command: { ...command, requestId: requestContext.requestId },
      })
      return {
        template_kind: receipt.templateKind,
        record_version: receipt.recordVersion,
        updated_at: receipt.updatedAt,
        replayed: receipt.replayed,
      }
    } catch (error) {
      throw mapEmailTemplateError(error)
    }
  })
}

function mapEmailTemplateError(error: unknown): Error {
  if (error instanceof EmailTemplateRequestError) return createApiError('INVALID_REQUEST')
  if (error instanceof EmailTemplateRuntimeUnavailable) return createApiError('SERVICE_UNAVAILABLE')
  if (isEmailTemplateError(error, 'FORBIDDEN')) return createApiError('FORBIDDEN')
  if (isEmailTemplateError(error, 'INVALID')) return createApiError('INVALID_REQUEST')
  if (isEmailTemplateError(error, 'STALE_VERSION')) return createApiError('STALE_VERSION')
  if (isEmailTemplateError(error, 'IDEMPOTENCY_CONFLICT')) return createApiError('CONFLICT')
  if (isEmailTemplateError(error, 'UNAVAILABLE')) return createApiError('SERVICE_UNAVAILABLE')
  return error instanceof Error ? error : new Error('Email template failed.')
}
