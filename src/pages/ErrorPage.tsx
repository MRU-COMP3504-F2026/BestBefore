import { useEffect } from 'react'
import { useRouteError } from 'react-router-dom'
import Button from '../components/Button'
import StatusView from '../components/StatusView'
import '../styles/AppLayout.css'

// Shown instead of React Router's developer error screen when a page throws while rendering.
// Both actions reload the app, since whatever broke may still be in memory.
export default function ErrorPage() {
  const error = useRouteError()

  useEffect(() => {
    document.title = 'BestBefore | Something Went Wrong'
    console.error(error)
  }, [error])

  return (
    <div className="app-layout">
      <main className="app-content">
        <StatusView
          tone="danger"
          title="Something went wrong"
          subtitle="This page couldn't load. Your items are safe."
          actions={
            <>
              <Button onClick={() => window.location.reload()}>Try Again</Button>
              <Button variant="secondary" onClick={() => window.location.assign('/')}>
                Go Home
              </Button>
            </>
          }
        />
      </main>
    </div>
  )
}
