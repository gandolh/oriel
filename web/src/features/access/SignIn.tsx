export function SignIn({ refused = false }: { refused?: boolean }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-page content-center justify-items-center gap-4 p-6 text-center">
      <img src="/mark-32.png" alt="" width={64} height={64} className="size-16 pixelated" />
      <h1 translate="no" className="m-0 text-heading">
        Oriel
      </h1>
      {refused ? (
        <>
          <p role="alert" className="m-0 text-danger">
            This sign-in link didn't work. It may be old or cut short.
          </p>
          <p className="m-0 text-ink-muted">
            Run <code translate="no">npm run link</code> for a new one.
          </p>
        </>
      ) : (
        <p className="m-0 text-ink-muted">
          Open the link that <code translate="no">npm run link</code> prints.
        </p>
      )}
    </main>
  );
}
