import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiError, apiFetch } from '../lib/api'
import ItemsPage from '../pages/ItemsPage'
import { ITEMS, TODAY, renderWithQuery } from './inventoryFixtures'

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  apiFetch: vi.fn(),
}))

function renderItems() {
  renderWithQuery(
    <MemoryRouter initialEntries={['/items']}>
      <Routes>
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/items/new" element={<p>Add Item Form</p>} />
        <Route path="/scan" element={<p>Scan page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ItemsPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(apiFetch).mockReset()
  })

  it('renders every item from the API with formatted dates', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: ITEMS })
    renderItems()

    expect(screen.getByRole('heading', { name: 'My Items' })).toBeInTheDocument()
    expect(await screen.findAllByRole('listitem')).toHaveLength(ITEMS.length)
    expect(screen.getByText('Expires Nov 16, 2026')).toBeInTheDocument()
    expect(apiFetch).toHaveBeenCalledWith('/inventory')
  })

  it('marks expired items red and items expiring within 3 days amber', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: ITEMS })
    renderItems()

    const tone = (name: string) =>
      within(screen.getByRole('button', { name: new RegExp(`^(?!Remove).*${name}`) }))
        .getByText((_, el) => el?.classList.contains('item-card-tile') ?? false)
        .className

    await screen.findAllByRole('listitem')
    expect(tone('Milk')).toContain('red')
    expect(tone('Spinach')).toContain('amber')
    expect(tone('Eggs')).toContain('amber')
    expect(tone('Cheddar')).toContain('green')
    expect(tone('Tomatoes')).toContain('green')
  })

  it('filters Expiring Soon to the amber items and Expired to the red ones', async () => {
    const day = (bestBefore: string, id: number, name: string) => ({ ...ITEMS[0], id, name, bestBefore })
    vi.mocked(apiFetch).mockResolvedValue({
      items: [
        day('2026-10-25', 1, 'Yesterday Bread'),
        day('2026-10-26', 2, 'Today Yogurt'),
        day('2026-10-29', 3, 'Three Days Cream'),
        day('2026-10-30', 4, 'Four Days Butter'),
        day('2026-11-02', 5, 'Week Out Cheese'),
      ],
    })
    renderItems()
    await screen.findAllByRole('listitem')
    const shown = () => screen.getAllByRole('listitem').map((item) => item.textContent)
    const view = async (option: string) => {
      await userEvent.click(screen.getByRole('button', { expanded: false, name: /^(All Items|Expired|Expiring Soon|Expiry|Name|Recently|Oldest)/ }))
      await userEvent.click(screen.getByRole('menuitemradio', { name: option }))
    }

    await view('Expiring Soon')
    expect(shown()).toEqual([expect.stringContaining('Today Yogurt'), expect.stringContaining('Three Days Cream')])

    await view('Expired')
    expect(shown()).toEqual([expect.stringContaining('Yesterday Bread')])
  })

  it('says when an item expired and when the others expire', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: ITEMS })
    renderItems()

    expect(await screen.findByText('Expired on Oct 24, 2026')).toBeInTheDocument()
    expect(screen.getByText('Expires Oct 26, 2026')).toBeInTheDocument()
    expect(screen.getByText('Expires Oct 29, 2026')).toBeInTheDocument()
    expect(screen.queryByText('Expires Oct 24, 2026')).not.toBeInTheDocument()
  })

  it('turns a card red only once its date has passed', async () => {
    const day = (bestBefore: string, id: number, name: string) => ({ ...ITEMS[0], id, name, bestBefore })
    vi.mocked(apiFetch).mockResolvedValue({
      items: [
        day('2026-10-25', 1, 'Yesterday Bread'),
        day('2026-10-26', 2, 'Today Yogurt'),
        day('2026-10-27', 3, 'Tomorrow Cream'),
        day('2026-10-30', 4, 'Later Butter'),
      ],
    })
    renderItems()

    const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^(?!Remove).*${name}`) })
    const tile = (name: string) =>
      within(card(name)).getByText((_, el) => el?.classList.contains('item-card-tile') ?? false).className

    await screen.findAllByRole('listitem')
    expect(tile('Yesterday Bread')).toContain('item-card-tile-red')
    expect(card('Yesterday Bread')).toHaveTextContent('Expired on Oct 25, 2026')
    expect(tile('Today Yogurt')).toContain('item-card-tile-amber')
    expect(card('Today Yogurt')).toHaveTextContent('Expires Oct 26, 2026')
    expect(tile('Tomorrow Cream')).toContain('item-card-tile-amber')
    expect(card('Tomorrow Cream')).toHaveTextContent('Expires Oct 27, 2026')
    expect(tile('Later Butter')).toContain('item-card-tile-green')
    expect(card('Later Butter')).toHaveTextContent('Expires Oct 30, 2026')
  })

  it('shows a loading message while fetching', () => {
    vi.mocked(apiFetch).mockReturnValue(new Promise(() => {}))
    renderItems()

    expect(screen.getByText('Loading your items…')).toBeInTheDocument()
  })

  it('shows an error when the request fails', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('API request failed: 500'))
    renderItems()

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your items.")
  })

  it('shows an empty state with no items', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: [] })
    renderItems()

    expect(await screen.findByText(/No items yet/)).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('marks the current view in the View menu and closes it after a choice', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: ITEMS })
    renderItems()
    await screen.findAllByRole('listitem')

    const toggle = screen.getByRole('button', { name: 'Expiry (Soonest)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menuitemradio', { name: 'Expiry (Soonest)' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menuitemradio', { name: 'Expired' })).toHaveAttribute('aria-checked', 'false')

    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Name (A-Z)' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Name (A-Z)' })).toBeInTheDocument()
  })

  it('opens the scanner from Add Item, not the manual entry form', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: [] })
    renderItems()

    await userEvent.click(screen.getByRole('button', { name: 'Add Item' }))

    expect(screen.getByText('Scan page')).toBeInTheDocument()
    expect(screen.queryByText('Add Item Form')).not.toBeInTheDocument()
  })

  it('tints each whole card by its expiry', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ items: ITEMS })
    renderItems()

    await screen.findAllByRole('listitem')
    expect(screen.getByRole('button', { name: /^Milk/ })).toHaveClass('item-card-red')
    expect(screen.getByRole('button', { name: /^Baby Spinach/ })).toHaveClass('item-card-amber')
    expect(screen.getByRole('button', { name: /^Old Cheddar/ })).toHaveClass('item-card-green')
  })

  describe('Remove on expired items', () => {
    // GET /inventory answers with the list, less anything deleted; DELETE with `deleteResult`.
    function mockApi(deleteResult: () => Promise<{ id: number }>) {
      const deleted = new Set<number>()
      vi.mocked(apiFetch).mockImplementation(async (_path, options) => {
        if (options?.method !== 'DELETE') return { items: ITEMS.filter((i) => !deleted.has(i.id)) }
        const result = await deleteResult()
        deleted.add(result.id)
        return result
      })
    }
    const deleteCalls = () => vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === 'DELETE')

    it('is offered only on cards whose date has passed', async () => {
      mockApi(async () => ({ id: 1 }))
      renderItems()

      await screen.findAllByRole('listitem')
      // expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: /^Remove (?!Items)/ })).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'Remove Milk 2%' })).toBeInTheDocument()
      for (const name of ['Baby Spinach', 'Large Eggs', 'Old Cheddar', 'Diced Tomatoes']) {
        expect(screen.queryByRole('button', { name: `Remove ${name}` })).not.toBeInTheDocument()
      }
    })

    it('asks for confirmation, and Cancel deletes nothing', async () => {
      mockApi(async () => ({ id: 1 }))
      renderItems()

      await userEvent.click(await screen.findByRole('button', { name: 'Remove Milk 2%' }))

      expect(screen.getByRole('alertdialog', { name: 'Delete Milk 2%?' })).toHaveTextContent("can't be undone")
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(deleteCalls()).toHaveLength(0)
      expect(screen.getByRole('button', { name: /^Milk/ })).toBeInTheDocument()
    })

    it("deletes only that item's inventory record and drops it from the list", async () => {
      mockApi(async () => ({ id: 1 }))
      renderItems()

      await userEvent.click(await screen.findByRole('button', { name: 'Remove Milk 2%' }))
      await userEvent.click(screen.getByRole('button', { name: 'Delete item' }))

      await vi.waitFor(() => expect(screen.queryByRole('button', { name: /^Milk/ })).not.toBeInTheDocument())
      expect(deleteCalls()).toEqual([['/inventory/1', { method: 'DELETE' }]])
      // Nothing else is written: every other call is a plain GET.
      expect(vi.mocked(apiFetch).mock.calls.every(([, options]) => !options?.method || options.method === 'DELETE')).toBe(
        true,
      )
      expect(screen.getByRole('button', { name: /^Baby Spinach/ })).toBeInTheDocument()
    })

    it('keeps the item and shows the error when the delete fails', async () => {
      mockApi(async () => {
        throw new ApiError(500, "Couldn't delete your item. Please try again.")
      })
      renderItems()

      await userEvent.click(await screen.findByRole('button', { name: 'Remove Milk 2%' }))
      await userEvent.click(screen.getByRole('button', { name: 'Delete item' }))

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete your item.")
      expect(screen.getByRole('button', { name: /^Milk/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Delete item' })).toBeEnabled()
    })
  })
})
