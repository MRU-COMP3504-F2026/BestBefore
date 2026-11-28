import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import PageHeader from '../components/PageHeader'
import { ListIcon, UserIcon } from '../components/icons'
import { signOut, useAuthSession } from '../lib/authClient'
import { AUTH_DISABLED } from '../lib/devAuth'
import '../styles/ProfilePage.css'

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
        <p className="profile-name">{user.name}</p>
        <p className="profile-email">{user.email}</p>
      </section>

      <nav className="profile-actions" aria-label="Account">
        <Button icon={<ListIcon />} onClick={() => navigate('/items')}>
          My Items
        </Button>
        {/* The emailed reset link is the only way to change a password for now. */}
        <Button variant="secondary" onClick={() => navigate('/forgot-password')} disabled={AUTH_DISABLED}>
          Change Password
        </Button>
        <a
          href={BUG_REPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#2b5329', fontWeight: 600, textDecoration: 'underline', fontSize: '15px' }}
        >
          Report a Bug ↗
        </a>
        {/* Nothing to log out of while the dev auth bypass is on. */}
        <Button variant="secondary" onClick={onLogout} disabled={isLoggingOut || AUTH_DISABLED}>
          Log out
        </Button>
      </nav>
    </div>
  )
}
