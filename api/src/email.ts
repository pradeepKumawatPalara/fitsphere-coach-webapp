// Sending email. The invitation is the only email this API sends (sign-up and reset emails are
// Supabase Auth's, with the templates shared with the client app).

export type Email = { to: string; subject: string; text: string; html: string }

export type EmailSender = { send(email: Email): Promise<void> }

/** Sends through Resend's HTTP API. Throws on any failure; the caller decides what to tell the user. */
export function createResendSender(options: { apiKey: string; from: string; fetch?: typeof fetch }): EmailSender {
  const fetchImpl = options.fetch ?? fetch
  return {
    async send(email) {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: options.from, to: [email.to], subject: email.subject, text: email.text, html: email.html }),
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw new Error('email provider refused the message')
    },
  }
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The email a head coach's invitation sends. Names are escaped; the link is ours. */
export function coachInvitationEmail(input: {
  to: string
  invitedName: string | null
  gymName: string
  inviterName: string | null
  acceptUrl: string
  expiresInDays: number
}): Email {
  const hello = input.invitedName ? `Hi ${input.invitedName},` : 'Hi,'
  const who = input.inviterName ? `${input.inviterName} has` : 'You have been'
  const intro = input.inviterName
    ? `${who} invited you to coach at ${input.gymName} on FitSphere Coach.`
    : `You have been invited to coach at ${input.gymName} on FitSphere Coach.`
  const expiry = `This invitation expires in ${input.expiresInDays} days.`
  const ignore = 'If you were not expecting this, you can ignore this email. Nothing happens until you accept.'

  const text = [hello, '', intro, '', `Accept: ${input.acceptUrl}`, '', expiry, ignore].join('\n')
  const html = `<!doctype html><html><body style="font-family:Manrope,Arial,sans-serif;color:#111;max-width:480px;margin:0 auto;padding:24px">
<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(intro)}</p>
<p><a href="${escapeHtml(input.acceptUrl)}" style="display:inline-block;background:#ff6a13;color:#111;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:12px">Accept the invitation</a></p>
<p style="color:#5f5f5a;font-size:13px">${escapeHtml(expiry)}<br>${escapeHtml(ignore)}</p>
</body></html>`
  return { to: input.to, subject: `${input.gymName}: you have been invited to coach`, text, html }
}
