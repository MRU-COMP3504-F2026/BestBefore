import request from 'supertest'
import { lookupProduct } from '../food/productLookup.js'
import { app } from '../app.js'
import { findItem } from '../food/items.js'
import { LOOKUP_PER_MINUTE, resetLookupLimits } from '../food/rateLimit.js'

// The items table is covered by items.test.ts, against a real Postgres.
vi.mock('../food/items.js', () => ({
  describesRecord: vi.fn(),
  findItem: vi.fn(),
  isShareable: vi.fn(),
  rememberItem: vi.fn(),
  rememberShelfLife: vi.fn(),
}))

// The product databases are always faked: tests never spend their quotas.
const fetchMock = vi.fn()

type Answers = { openFacts?: unknown; upcItemDb?: unknown; goUpc?: unknown }

const OPEN_FACTS_HIT = {
  code: '012345678905',
  result: { id: 'product_found' },
  product: {
    code: '012345678905',
    product_name: 'Whole Milk',
    brands: 'Dairyland',
    quantity: '400.0 g',
    categories: 'Dairies, Milks',
    image_front_url: 'https://images.test/milk.jpg',
    ingredients_text: 'Milk',
  },
}
const OPEN_FACTS_MISS = { result: { id: 'product_not_found' } }
const UPC_HIT = {
  total: 1,
  items: [{ ean: '0012345678905', title: 'Reseller Milk Title', brand: 'Other', images: [] }],
}
const UPC_MISS = { total: 0, items: [] }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

// Answers each database by its URL. An Error rejects, as a dropped connection would.
function answer({ openFacts = OPEN_FACTS_MISS, upcItemDb = UPC_MISS, goUpc = json({}, 404) }: Answers) {
  fetchMock.mockImplementation(async (url: string) => {
    const value = url.includes('openfoodfacts') ? openFacts : url.includes('upcitemdb') ? upcItemDb : goUpc
    if (value instanceof Error) throw value
    return value instanceof Response ? value : json(value)
  })
}

const lookup = (barcode = '012345678905') => request(app).get(`/api/food/barcode/${barcode}`)

describe('GET /api/food/barcode/:barcode', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    resetLookupLimits()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('VITE_DISABLE_AUTH', 'true')
    vi.stubEnv('GO_UPC_API_KEY', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('rejects requests without a token', async () => {
    vi.stubEnv('VITE_DISABLE_AUTH', '')

    const response = await lookup()

    expect(response.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['abc', '1234567', '123456789012345', '12345678a'])('rejects %s without using quota', async (code) => {
    const response = await lookup(code)

    expect(response.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns one hit as the exact normalized record, with `source`', async () => {
    answer({ openFacts: OPEN_FACTS_HIT })

    const response = await lookup()

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      category: 'Dairy',
      product: {
        source: 'Open Facts',
        barcode: '012345678905',
        name: 'Whole Milk',
        brand: 'Dairyland',
        quantity: '400.0 g',
        category: 'Dairies, Milks',
        categoryTags: null,
        imageUrl: 'https://images.test/milk.jpg',
        ingredients: 'Milk',
      },
    })
  })

  it('asks only Open Facts when its record has every needed field', async () => {
    answer({ openFacts: OPEN_FACTS_HIT, upcItemDb: UPC_HIT })

    await lookup()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain('openfoodfacts')
  })

  it('fills only what Open Facts left empty, as a merged record with `sources` and the scanned barcode', async () => {
    const incomplete: Record<string, unknown> = { ...OPEN_FACTS_HIT.product }
    delete incomplete.image_front_url
    delete incomplete.brands
    answer({
      openFacts: { ...OPEN_FACTS_HIT, product: incomplete },
      upcItemDb: {
        total: 1,
        items: [{ ...UPC_HIT.items[0], title: 'Whole Milk 4 L', brand: 'Dairyland', category: 'Food > Milk', images: ['https://images.test/upc.jpg'] }],
      },
    })

    const response = await lookup()

    expect(response.status).toBe(200)
    expect(response.body.product).toEqual({
      barcode: '012345678905',
      sources: ['Open Facts', 'UPCitemdb'],
      // Open Facts' own values stay, even where the listing has one too.
      name: 'Whole Milk',
      brand: 'Dairyland',
      quantity: '400.0 g',
      category: 'Dairies, Milks',
      categoryTags: null,
      imageUrl: 'https://images.test/upc.jpg',
      ingredients: 'Milk',
    })
  })

  it('asks the resellers together, and only after Open Facts answered', async () => {
    const order: string[] = []
    let finishOpenFacts!: () => void
    fetchMock.mockImplementation(async (url: string) => {
      order.push(url.includes('openfoodfacts') ? 'off' : 'reseller')
      if (url.includes('openfoodfacts')) {
        await new Promise<void>((resolve) => (finishOpenFacts = resolve))
        return json(OPEN_FACTS_MISS)
      }
      return json(UPC_MISS)
    })
    vi.stubEnv('GO_UPC_API_KEY', 'key')

    const pending = lookup().then((response) => response)
    await vi.waitFor(() => expect(order).toEqual(['off']))
    finishOpenFacts()

    expect((await pending).status).toBe(404)
    expect(order).toEqual(['off', 'reseller', 'reseller'])
  })

  // #183: a name FoodKeeper can't search is not complete, so a matching English listing names it.
  // No accent or stop word here: only Open Facts' lang says it is French.
  it('names a French Open Facts product from a matching English listing', async () => {
    answer({
      openFacts: { ...OPEN_FACTS_HIT, product: { ...OPEN_FACTS_HIT.product, lang: 'fr', product_name: 'Lait entier', categories_tags: ['en:dairies', 'en:milks'] } },
      upcItemDb: { total: 1, items: [{ title: 'Dairyland Whole Milk 4 L', brand: 'Dairyland', images: [] }] },
    })

    const response = await lookup()

    expect(response.body.product).toMatchObject({ name: 'Dairyland Whole Milk', sources: ['Open Facts', 'UPCitemdb'] })
  })

  it('keeps an English translation Open Facts gave a French product, without asking the resellers', async () => {
    answer({
      openFacts: {
        ...OPEN_FACTS_HIT,
        product: { ...OPEN_FACTS_HIT.product, lang: 'fr', product_name: 'Lait entier', product_name_en: 'Whole Milk' },
      },
    })

    expect((await lookup()).body.product).toMatchObject({ source: 'Open Facts', name: 'Whole Milk' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // #183/#186: localized Open Facts fields in English when there is an English version.
  it('asks Open Facts for English', async () => {
    answer({ openFacts: OPEN_FACTS_HIT })

    await lookup()

    const [url] = fetchMock.mock.calls.find(([called]) => called.includes('openfoodfacts'))!
    expect(new URL(url).searchParams.get('lc')).toBe('en')
  })

  // #186: a French-only category still gets our label, from the English tags.
  it('labels a product whose category text is French from its English tags', async () => {
    answer({
      openFacts: {
        ...OPEN_FACTS_HIT,
        product: { ...OPEN_FACTS_HIT.product, categories: 'Produits laitiers, Laits', categories_tags: ['en:dairies', 'en:milks'] },
      },
    })

    expect((await lookup()).body.category).toBe('Dairy')
  })

  // #186: the saved row is JSONB nobody checks on the way out. A malformed one is answered, not a crash.
  it('answers a saved row whose category is malformed', async () => {
    vi.mocked(findItem).mockResolvedValueOnce({
      barcode: '00012345678905',
      payload: { ...OPEN_FACTS_HIT.product, source: 'Open Facts', category: { fr: 'Laits' }, categoryTags: 'en:milks' },
    } as never)

    const response = await lookup()

    expect(response.status).toBe(200)
    expect(response.body.category).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says not found only when every database answered', async () => {
    answer({})

    const response = await lookup()

    expect(response.status).toBe(404)
    expect(response.body).toEqual({ error: 'No product found for this barcode.' })
    // Go-UPC has no key here, so it is skipped rather than called with a bad one.
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not call a miss "not found" when a database failed', async () => {
    answer({ upcItemDb: json({}, 429) })

    const response = await lookup()

    expect(response.status).toBe(502)
    expect(response.body).toEqual({ error: "Couldn't reach the product databases." })
  })

  it('still returns a product when only one database failed', async () => {
    answer({ openFacts: OPEN_FACTS_HIT, upcItemDb: new Error('connection reset') })

    const response = await lookup()

    expect(response.status).toBe(200)
    expect(response.body.product.source).toBe('Open Facts')
  })

  it('treats an unreadable 200 as a failure, not a miss', async () => {
    answer({ openFacts: new Response('<html>', { status: 200 }) })

    expect((await lookup()).status).toBe(502)
  })

  it('limits lookups per minute, per user', async () => {
    answer({ openFacts: OPEN_FACTS_HIT })
    for (let i = 0; i < LOOKUP_PER_MINUTE; i++) {
      expect((await lookup()).status).toBe(200)
    }
    fetchMock.mockClear()

    const response = await lookup()

    expect(response.status).toBe(429)
    expect(response.body.error).toMatch(/limit reached/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a second lookup while one is running', async () => {
    let finish!: (value: Response) => void
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const first = lookup().then((response) => response)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())

    const second = await lookup()

    expect(second.status).toBe(429)
    expect(second.body).toEqual({ error: 'Already looking up a product.' })
    finish(json(UPC_MISS))
    await first
  })
})

describe('lookupProduct', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('gives up on a source that hangs and reports the timeout', async () => {
    vi.stubEnv('GO_UPC_API_KEY', '')
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
        }),
    )

    const { results, final } = await lookupProduct('012345678905', 20)

    expect(final).toBeNull()
    expect(results.find((result) => result.source === 'Open Facts')?.error).toBe('timed out after 20 ms')
    expect(results.find((result) => result.source === 'Go-UPC')?.skipped).toBe(true)
  })

  it('reads the Go-UPC key when called, not when imported', async () => {
    vi.stubEnv('GO_UPC_API_KEY', 'late-key')
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => json({}, 404))
    vi.stubGlobal('fetch', fetchMock)

    await lookupProduct('012345678905')

    const goUpc = fetchMock.mock.calls.find(([url]) => url.includes('go-upc'))
    expect(goUpc?.[1].headers.Authorization).toBe('Bearer late-key')
  })
})
