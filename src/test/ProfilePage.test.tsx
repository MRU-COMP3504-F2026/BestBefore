import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ProfilePage from '../pages/ProfilePage'
import { signOut, updateName } from '../lib/authClient'

const devAuth = vi.hoisted(() => ({ AUTH_DISABLED: false }))

vi.mock('../lib/devAuth', () => ({
  get AUTH_DISABLED() {
    return devAuth.AUTH_DISABLED
  },
}))

vi.mock('../lib/authClient', () => ({
  useAuthSession: () => ({
    data: { user: { name: 'Your Name', email: 'you@example.com' } },
    isPending: false,
  }),
  signOut: vi.fn(async () => ({ ok: true })),
  updateName: vi.fn(async () => ({ ok: true })),
}))

function renderProfile() {
  render(
    <MemoryRouter initialEntries={['/profile']}>
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/login" element={<p>Login</p>} />
        <Route path="/items" element={<p>Items</p>} />
        <Route path="/forgot-password" element={<p>Forgot password</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProfilePage', () => {
  afterEach(() => {
    devAuth.AUTH_DISABLED = false
    vi.mocked(updateName).mockClear()
  })

  describe('changing the name', () => {
    async function openNameForm() {
      renderProfile()
      await userEvent.click(screen.getByRole('button', { name: 'Change Name' }))
      return screen.getByLabelText('Name')
    }

    it('starts from the current name and saves the trimmed new one', async () => {
      const field = await openNameForm()
      expect(field).toHaveValue('Your Name')

      await userEvent.clear(field)
      await userEvent.type(field, '  Brian Nguyen  {Enter}')

      expect(updateName).toHaveBeenCalledWith('Brian Nguyen')
      expect(await screen.findByRole('button', { name: 'Change Name' })).toBeEnabled()
      expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    })

    it('rejects a blank name without saving', async () => {
      const field = await openNameForm()

      await userEvent.clear(field)
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))

      expect(await screen.findByText('Name is required')).toBeInTheDocument()
      expect(updateName).not.toHaveBeenCalled()
    })

    it('keeps the form open and shows the error when saving fails', async () => {
      vi.mocked(updateName).mockResolvedValueOnce({ ok: false, error: 'Too many attempts. Please try again later.' })
      const field = await openNameForm()

      await userEvent.type(field, '!{Enter}')

      expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts')
      expect(screen.getByLabelText('Name')).toBeInTheDocument()
    })

    it('closes on Cancel without saving', async () => {
      await openNameForm()

      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
      expect(screen.getByText('Your Name')).toBeInTheDocument()
      expect(updateName).not.toHaveBeenCalled()
    })
  })

  it('renders the user details and log out, with no household placeholder', () => {
    renderProfile()

    expect(screen.getByRole('heading', { name: 'Profile' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/')
    expect(screen.getByText('Your Name')).toBeInTheDocument()
    expect(screen.getByText('you@example.com')).toBeInTheDocument()
    expect(screen.queryByText(/Household/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  it('signs out and returns to login', async () => {
    renderProfile()

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

    expect(signOut).toHaveBeenCalled()
    expect(await screen.findByText('Login')).toBeInTheDocument()
  })

  it('opens the inventory from My Items', async () => {
    renderProfile()

    await userEvent.click(screen.getByRole('button', { name: 'My Items' }))

    expect(await screen.findByText('Items')).toBeInTheDocument()
  })

  it('opens the password reset from Change Password', async () => {
    renderProfile()

    await userEvent.click(screen.getByRole('button', { name: 'Change Password' }))

    expect(await screen.findByText('Forgot password')).toBeInTheDocument()
  })

  it('disables log out while auth is disabled', () => {
    devAuth.AUTH_DISABLED = true
    renderProfile()

    expect(screen.getByRole('button', { name: 'Log out' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Change Password' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Change Name' })).toBeDisabled()
  })
})
