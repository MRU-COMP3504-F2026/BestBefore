import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import PageHeader from '../components/PageHeader'
import TextField from '../components/TextField'
import { ListIcon, UserIcon } from '../components/icons'
import { signOut, updateName, useAuthSession } from '../lib/authClient'
import { AUTH_DISABLED } from '../lib/devAuth'
import '../styles/ProfilePage.css'

const nameSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be 100 characters or less'),
})

type NameValues = z.infer<typeof nameSchema>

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
        {/* The emailed reset link is the only way to change a password for now. */}
        <Button variant="secondary" onClick={() => navigate('/forgot-password')} disabled={AUTH_DISABLED}>
          Change Password
        </Button>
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
