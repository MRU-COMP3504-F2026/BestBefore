import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { routes } from '../router'

// Make every page throw, so the router's error handling is what's under test.
vi.mock('../pages/HomePage', () => ({
  default: () => {
    throw new Error('render failed')
  },
}))
vi.mock('../pages/Login', () => ({
  default: () => {
    throw new Error('render failed')
  },
}))
vi.mock('../lib/authClient', () => ({
  useAuthSession: () => ({ data: { user: { id: 'u1' } }, isPending: false }),
}))

describe('ErrorPage', () => {
  const reload = vi.fn()

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('location', { ...window.location, reload, assign: vi.fn() })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(['/', '/login'])('shows a BestBefore error page when %s throws, not the router default', async (path) => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)

    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.queryByText(/Unexpected Application Error/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(reload).toHaveBeenCalled()
  })
})
