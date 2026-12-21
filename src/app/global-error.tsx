"use client";

/** Last-resort error page (the root layout itself failed, for example the database is down). */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="pl">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "40rem", margin: "0 auto" }}>
        <h1>Serwis jest chwilowo niedostępny / Service temporarily unavailable</h1>
        <p>Nie udało się wczytać strony. Spróbuj ponownie za chwilę. / The page could not be loaded. Please try again shortly.</p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 1rem" }}>
          Spróbuj ponownie / Try again
        </button>
      </body>
    </html>
  );
}
