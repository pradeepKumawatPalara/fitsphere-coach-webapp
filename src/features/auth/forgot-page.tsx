import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { AuthLayout, FormNotice } from './auth-layout'
import { useAuth } from './auth-context'
import { forgotSchema, type ForgotValues } from './schemas'

export function ForgotPage() {
  const { service } = useAuth()
  const [sent, setSent] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema) })

  async function onSubmit(values: ForgotValues) {
    await service.requestPasswordReset(values.email.toLowerCase())
    setSent(true)
  }

  return (
    <AuthLayout
      tab="signin"
      title="Reset your password"
      subtitle="We'll email you a link to set a new one."
      footer={
        <Link to="/login" className="font-extrabold text-accent-text">
          ‹ Back to sign in
        </Link>
      }
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
        {/* The same message whether or not the address has an account. */}
        {sent ? (
          <FormNotice>If that email has an account, we sent it a link. Open it in this browser.</FormNotice>
        ) : null}
        <TextField
          variant="auth"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@yourgym.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <Button
          type="submit"
          className="h-[52px] w-full rounded-[14px] text-[15px] font-extrabold"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>
    </AuthLayout>
  )
}
