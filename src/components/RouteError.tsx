export function RouteError() {
  return (
    <div translate="no" className="notranslate flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="max-w-sm text-sm opacity-70">
        The page hit an unexpected problem. This can happen if the browser's page translation is turned on. Reload, and turn translation off if it keeps happening.
      </p>
      <button type="button" className="rounded-md bg-brand px-4 py-2 text-brand-fg hover:bg-brand-hover" onClick={() => window.location.assign('/')}>
        Reload
      </button>
    </div>
  )
}
