import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import PageHeader from '../components/PageHeader'
import TextField from '../components/TextField'
import { ListIcon, UserIcon } from '../components/icons'
import { changePassword, signOut, updateName, useAuthSession } from '../lib/authClient'
import { AUTH_DISABLED } from '../lib/devAuth'
import '../styles/ProfilePage.css'

const nameSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be 100 characters or less'),
})

type NameValues = z.infer<typeof nameSchema>

// Same rules as registration and the reset page, plus Neon Auth's 128-character limit.
const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be 128 characters or less'),
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    message: 'Choose a password different from your current one',
    path: ['newPassword'],
  })

type PasswordValues = z.infer<typeof passwordSchema>

const BUG_REPORT_URL =
  'https://github.com/MRU-COMP3504-F2026/BestBefore/issues/new?template=bug_report.yml'

export default function ProfilePage() {
  useEffect(() => {
    document.title = 'BestBefore | My Profile'
  }, [])
  const navigate = useNavigate()
  const { data: session } = useAuthSession()
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const user = {
    name: session?.user.name ?? '',
    email: session?.user.email ?? '',
  }

  const [isEditingName, setIsEditingName] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<NameValues>({ resolver: zodResolver(nameSchema) })

  const editName = () => {
    reset({ name: user.name })
    setNameError(null)
    setIsEditingName(true)
  }

  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordChanged, setPasswordChanged] = useState(false)
  const passwordForm = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema) })
  const passwordErrors = passwordForm.formState.errors
  const isSavingPassword = passwordForm.formState.isSubmitting

  const editPassword = () => {
    passwordForm.reset({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setPasswordError(null)
    setPasswordChanged(false)
    setIsChangingPassword(true)
  }

  const onSavePassword = async ({ currentPassword, newPassword }: PasswordValues) => {
    setPasswordError(null)
    const result = await changePassword(currentPassword, newPassword)
    if (result.ok) {
      passwordForm.reset()
      setIsChangingPassword(false)
      setPasswordChanged(true)
    } else {
      setPasswordError(result.error)
    }
  }

  const onSaveName = async ({ name }: NameValues) => {
    setNameError(null)
    const result = await updateName(name)
    if (result.ok) {
      setIsEditingName(false)
    } else {
      setNameError(result.error)
    }
  }

  const onLogout = async () => {
    setIsLoggingOut(true)
    const result = await signOut()
    if (result.ok) {
      navigate('/login', { replace: true })
    } else {
      setIsLoggingOut(false)
    }
  }

  return (
    <div className="profile">
      <PageHeader title="Profile" backTo="/" />

      <section className="profile-identity">
        <div className="profile-avatar">
          <UserIcon />
        </div>
        {isEditingName ? (
          <form className="profile-name-form" onSubmit={handleSubmit(onSaveName)} noValidate>
            <TextField
              label="Name"
              autoComplete="name"
              autoFocus
              disabled={isSubmitting}
              error={errors.name?.message}
              {...register('name')}
            />
            {nameError && (
              <p className="profile-error" role="alert">
                {nameError}
              </p>
            )}
            <div className="profile-name-actions">
              <Button variant="secondary" disabled={isSubmitting} onClick={() => setIsEditingName(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </form>
        ) : (
          <p className="profile-name">{user.name}</p>
        )}
        <p className="profile-email">{user.email}</p>
      </section>

      <nav className="profile-actions" aria-label="Account">
        <Button icon={<ListIcon />} onClick={() => navigate('/items')}>
          My Items
        </Button>
        {/* The dev auth bypass has no real account to rename. */}
        <Button variant="secondary" onClick={editName} disabled={isEditingName || AUTH_DISABLED}>
          Change Name
        </Button>
        {/* The dev auth bypass has no real password to change. */}
        <Button variant="secondary" onClick={editPassword} disabled={isChangingPassword || AUTH_DISABLED}>
          Change Password
        </Button>
        {passwordChanged && (
          <p className="profile-success" role="status">
            Password changed. Any other devices you were signed in on have been signed out.
          </p>
        )}
        {isChangingPassword && (
          <form
            className="profile-password-form"
            aria-label="Change password"
            onSubmit={passwordForm.handleSubmit(onSavePassword)}
            noValidate
          >
            <TextField
              label="Current password"
              type="password"
              autoComplete="current-password"
              autoFocus
              disabled={isSavingPassword}
              error={passwordErrors.currentPassword?.message}
              {...passwordForm.register('currentPassword')}
            />
            <TextField
              label="New password"
              type="password"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              disabled={isSavingPassword}
              error={passwordErrors.newPassword?.message}
              {...passwordForm.register('newPassword')}
            />
            <TextField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              disabled={isSavingPassword}
              error={passwordErrors.confirmPassword?.message}
              {...passwordForm.register('confirmPassword')}
            />
            {passwordError && (
              <p className="profile-error" role="alert">
                {passwordError}
              </p>
            )}
            <div className="profile-name-actions">
              <Button variant="secondary" disabled={isSavingPassword} onClick={() => setIsChangingPassword(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingPassword}>
                {isSavingPassword ? 'Saving…' : 'Save'}
              </Button>
            </div>
            {/* Someone who has forgotten the current password still has the emailed reset link. */}
            <button type="button" className="profile-forgot" onClick={() => navigate('/forgot-password')}>
              Forgot your current password?
            </button>
          </form>
        )}
        {/* Nothing to log out of while the dev auth bypass is on. */}
        <Button variant="secondary" onClick={onLogout} disabled={isLoggingOut || AUTH_DISABLED}>
          Log out
        </Button>
        <a
          href={BUG_REPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#2b5329', fontWeight: 600, textDecoration: 'underline', fontSize: '15px' }}
        >
          Report a Bug ↗
        </a>
      </nav>
    </div>
  )
}
