import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import OrdersPage from './OrdersPage.tsx'

// fetch is mocked: these tests check what the screen does with each kind of
// response. The API itself is tested in backend/test.

const order = (id: number, status = 'open') => ({
  id,
  supplier: { id: 1, name: 'Alpha Components' },
  amount: 15000,
  status,
  order_date: '2026-11-01',
  due_date: '2026-11-20',
  delivered_date: null,
})
const page = (data: object[]) => ({
  data,
  pagination: { page: 1, page_size: 10, total: data.length, total_pages: 1 },
})
const json = (body: object, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const mockFetch = () => {
  const fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows a loading state, then the orders', async () => {
  mockFetch().mockReturnValue(json(page([order(103)])))
  render(<OrdersPage />)

  expect(screen.getByRole('status').textContent).toBe('Loading orders…')
  expect(await screen.findByRole('cell', { name: 'Alpha Components' })).toBeTruthy()
  expect(screen.getByRole('cell', { name: '15,000.00' })).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
  expect(fetch).toHaveBeenCalledWith('/api/orders?page=1&page_size=10', expect.anything())
})

it('shows the API error and recovers with "Try again"', async () => {
  mockFetch()
    .mockReturnValueOnce(json({ message: 'Internal server error' }, 500))
    .mockReturnValueOnce(json(page([order(103)])))
  render(<OrdersPage />)

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('500: Internal server error')

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('cell', { name: '103' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('shows an empty state when the filter matches nothing', async () => {
  mockFetch()
    .mockReturnValueOnce(json(page([order(103)])))
    .mockReturnValueOnce(json(page([])))
  render(<OrdersPage />)
  await screen.findByRole('cell', { name: '103' })

  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'cancelled' } })

  expect(await screen.findByText('No orders with status "cancelled".')).toBeTruthy()
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/orders?page=1&page_size=10&status=cancelled',
    expect.anything(),
  )
})

it('never shows a slow, outdated response over a newer one', async () => {
  let answerFirst!: (r: Response) => void
  mockFetch()
    // The "All" request is slow and answers last...
    .mockReturnValueOnce(new Promise<Response>((resolve) => (answerFirst = resolve)))
    // ...after the "open" request the user made next.
    .mockReturnValueOnce(json(page([order(109)])))
  render(<OrdersPage />)

  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'open' } })
  await screen.findByRole('cell', { name: '109' })

  answerFirst(new Response(JSON.stringify(page([order(101, 'delivered')]))))
  await new Promise((r) => setTimeout(r, 0))

  expect(screen.getByRole('cell', { name: '109' })).toBeTruthy()
  expect(screen.queryByRole('cell', { name: '101' })).toBeNull()
})
