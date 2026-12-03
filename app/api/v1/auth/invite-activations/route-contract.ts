import { readAuthForm } from '../limited-form.ts'
export const INVITE_ACTIVATION_BODY_MAX_BYTES = 8 * 1024

export class InviteActivationRequestError extends Error {
  constructor() {
    super('Invite activation request is invalid.')
    this.name = 'InviteActivationRequestError'
  }
}

export async function readInviteActivationRequest(request: Request): Promise<Readonly<{
  activationCredential: string
  displayName: string
  password: string
  passwordConfirmation: string
}>> {
  const fields = await readAuthForm(request).catch(() => { throw new InviteActivationRequestError() })
  const expected = ['activation_credential', 'display_name', 'password', 'password_confirmation']
  const keys = [...fields.keys()]
  if (keys.length !== expected.length || expected.some((key) => keys.filter((candidate) => candidate === key).length !== 1)) {
    throw new InviteActivationRequestError()
  }
  return Object.freeze({
    activationCredential: fields.get('activation_credential') ?? '',
    displayName: fields.get('display_name') ?? '',
    password: fields.get('password') ?? '',
    passwordConfirmation: fields.get('password_confirmation') ?? '',
  })
}
