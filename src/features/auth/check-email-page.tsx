import { useState } from 'react'
import { Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { AuthLayout, FormError, FormNotice } from './auth-layout'
import { useAuth } from './auth-context'

// Shown after sign-up: the emailed link does the rest (it opens /verified).
export function CheckEmailPage({ email }: { email: string }) {
  const { service } = useAuth()
  const [notice, setNotice] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  async function resend() {
    setNotice(null)
    setFailure(null)
    try {
      await service.resendSignupEmail(email)
      setNotice('We sent the link again. It can take a minute to arrive.')
    } catch {
      setFailure('We could not send it again right now. Try again in a moment.')
    }
  }

  return (
    <AuthLayout
      title="Check your email"
      subtitle={
        email
          ? `We sent a link to ${email}. Open it in this browser to confirm your address.`
          : 'We sent you a link. Open it in this browser to confirm your address.'
      }
      footer={
        <>
          Wrong address?{' '}
          <Link to="/signup" className="font-bold text-foreground underline">
            Start again
          </Link>
        </>
      }
    >
      <div className="space-y-3">
        <FormError>{failure}</FormError>
        <FormNotice>{notice}</FormNotice>
        {email ? (
          <Button type="button" variant="outline" className="w-full" onClick={() => void resend()}>
            Send the link again
          </Button>
        ) : null}
        <p className="text-center text-sm">
          Already confirmed?{' '}
          <Link to="/login" className="font-bold underline">
            Log in
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
