import { useEffect, useState } from 'react'

type Status = 'open' | 'delivered' | 'cancelled'

interface Order {
  id: number
  supplier: { id: number; name: string }
  amount: number
  status: Status
  order_date: string
  due_date: string
  delivered_date: string | null
}

interface OrdersPage {
  data: Order[]
  pagination: { page: number; page_size: number; total: number; total_pages: number }
}

// A finished request, tagged with the filter/page it was made for.
type Response =
  | { key: string; kind: 'error'; message: string }
  | { key: string; kind: 'loaded'; result: OrdersPage }

const PAGE_SIZE = 10

export default function OrdersPage() {
  const [status, setStatus] = useState<Status | ''>('')
  const [page, setPage] = useState(1)
  const [attempt, setAttempt] = useState(0) // bumped by "Try again"
  const [response, setResponse] = useState<Response | null>(null)

  // "Loading" is derived, not stored: until a response for the current
  // filter/page arrives, we are loading. An older response is never shown.
  const requestKey = `${status}|${page}|${attempt}`
  const state = response?.key === requestKey ? response : { kind: 'loading' as const }

  useEffect(() => {
    // Cancel the previous request when the filter or page changes; its
    // result is ignored below even if it still arrives.
    const controller = new AbortController()
    const key = `${status}|${page}|${attempt}`

    const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) })
    if (status) params.set('status', status)

    fetch(`/api/orders?${params}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          // API errors look like { message: string | string[] }
          const message = body?.message ? [body.message].flat().join(', ') : res.statusText
          throw new Error(`${res.status}: ${message}`)
        }
        return body as OrdersPage
      })
      // A request replaced by a newer one is ignored, even if its answer
      // arrives anyway (abort does not stop a response already being read).
      .then((result) => {
        if (!controller.signal.aborted) setResponse({ key, kind: 'loaded', result })
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResponse({ key, kind: 'error', message: error.message })
      })

    return () => controller.abort()
  }, [status, page, attempt])

  return (
    <main>
      <h1>Purchase orders</h1>

      <label>
        Status{' '}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as Status | '')
            setPage(1) // a new filter starts from the first page
          }}
        >
          <option value="">All</option>
          <option value="open">Open</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>

      {state.kind === 'loading' && <p role="status">Loading orders…</p>}

      {state.kind === 'error' && (
        <div role="alert">
          <p>Could not load orders ({state.message}).</p>
          <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}

      {state.kind === 'loaded' && state.result.data.length === 0 && (
        <p>No orders{status && ` with status "${status}"`}.</p>
      )}

      {state.kind === 'loaded' && state.result.data.length > 0 && (
        <>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Supplier</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Order date</th>
                <th>Due date</th>
                <th>Delivered</th>
              </tr>
            </thead>
            <tbody>
              {state.result.data.map((order) => (
                <tr key={order.id}>
                  <td>{order.id}</td>
                  <td>{order.supplier.name}</td>
                  <td>{order.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td>{order.status}</td>
                  <td>{order.order_date}</td>
                  <td>{order.due_date}</td>
                  <td>{order.delivered_date ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p>
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>{' '}
            Page {state.result.pagination.page} of {state.result.pagination.total_pages} (
            {state.result.pagination.total} orders){' '}
            <button
              disabled={page >= state.result.pagination.total_pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </p>
        </>
      )}
    </main>
  )
}
