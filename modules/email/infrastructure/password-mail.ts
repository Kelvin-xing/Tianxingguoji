import 'server-only';
import { randomUUID } from 'node:crypto';
import { getApplicationTenantRunner } from '../../shared/server.ts';
import { loadEmailSecretBox } from './secret-box.ts';
import { ResendEmailTransport } from './resend-transport.ts';
import { DeterministicFakeEmailTransport } from './deterministic-fake-transport.ts';
import { passwordTemplates } from '../application/templates.ts';

type Kind = keyof typeof passwordTemplates;

// Called only with the recipient resolved in the credential transaction.
export async function sendPasswordEmail(subject: {org:string;user_id:string;normalized_email:string}, kind:Kind, token?:string) {
  const local = process.env.EMAIL_TRANSPORT === 'deterministic-fake' && process.env.APP_ENV !== 'production';
  if (!local && process.env.EMAIL_TRANSPORT !== 'resend') throw new Error('EMAIL_UNAVAILABLE');
  const config = await getApplicationTenantRunner().run({organizationId:subject.org,actorUserId:subject.user_id},async tx => {
    const template = await tx.query<{subject_template:string;body_text_template:string}>({
      text:'SELECT subject_template,body_text_template FROM email_templates WHERE organization_id=$1 AND template_kind=$2',
      values:[subject.org,kind],
    });
    const content = template.rows[0] ?? passwordTemplates[kind];
    if (local) return {content,from:'local@synthetic.invalid',transport:new DeterministicFakeEmailTransport()};
    const provider = await tx.query<{from_email:string;from_name:string|null;api_key_ciphertext:Buffer;api_key_iv:Buffer;api_key_auth_tag:Buffer;encryption_key_version:string}>({
      text:"SELECT from_email,from_name,api_key_ciphertext,api_key_iv,api_key_auth_tag,encryption_key_version FROM email_provider_settings WHERE organization_id=$1 AND provider='resend'",
      values:[subject.org],
    });
    const p=provider.rows[0];
    if (!p) throw new Error('EMAIL_UNAVAILABLE');
    const key=loadEmailSecretBox().open({organizationId:subject.org,secret:{ciphertext:p.api_key_ciphertext,iv:p.api_key_iv,authTag:p.api_key_auth_tag,keyVersion:p.encryption_key_version}});
    return {content,from:p.from_name ? `${p.from_name} <${p.from_email}>`:p.from_email,transport:new ResendEmailTransport(key)};
  });
  let text=config.content.body_text_template;
  if (kind==='password_reset') {
    if (!token || !/^v1\.[\w-]{43}$/.test(token)) throw new Error('EMAIL_INVALID');
    const link=new URL('/login/reset',process.env.APP_BASE_URL);
    if (!local && link.protocol!=='https:') throw new Error('EMAIL_INVALID');
    link.hash=new URLSearchParams({token}).toString();
    text+='\n\n'+link.href;
  }
  await config.transport.send({idempotencyKey:randomUUID(),to:subject.normalized_email,from:config.from,
    subject:config.content.subject_template,text,html:'<p>'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\n','<br>')+'</p>'});
}
