export function OwnershipPl({ owner }: { owner: string | null }) {
  return (
    <>
      <p>Ta instancja czytoprawda służy do <strong>lokalnej oceny</strong> przed decyzją o publicznym uruchomieniu.</p>
      <ul>
        <li>Operator: właściciel instancji {owner ? <>(konto <strong>@{owner}</strong>)</> : "(nie utworzono jeszcze konta właściciela)"}.</li>
        <li>Finansowanie: koszty zapytań do dostawcy AI pokrywa operator; obowiązuje zatwierdzony budżet testowy. Serwis nie wyświetla reklam i nie przyjmuje płatności.</li>
        <li>Niezależność: zasady oceny są publiczne i wersjonowane; oceny wydawców nie zależą od ich zgody ani finansowania.</li>
      </ul>
      <p><strong>Przed publicznym uruchomieniem</strong> ta strona musi wskazać podmiot prawny prowadzący serwis, dane kontaktowe, źródła finansowania i powiązania.</p>
    </>
  );
}

export function OwnershipEn({ owner }: { owner: string | null }) {
  return (
    <>
      <p>This czytoprawda instance is for <strong>local evaluation</strong> before any decision about public launch.</p>
      <ul>
        <li>Operator: the instance owner {owner ? <>(account <strong>@{owner}</strong>)</> : "(no owner account created yet)"}.</li>
        <li>Funding: the operator pays for AI provider requests within an approved test budget. No advertising or payments.</li>
        <li>Independence: assessment rules are public and versioned; publisher grades do not depend on consent or funding.</li>
      </ul>
      <p><strong>Before public launch</strong> this page must name the legal operator, contact details, funding and affiliations.</p>
    </>
  );
}

export function CorrectionsPolicyPl() {
  return (
    <>
      <p>Błędy poprawiamy jawnie. Każda korekta ma zapisane wyjaśnienie, datę i autora, a historia pozostaje widoczna.</p>
      <ul>
        <li><strong>Brzmienie twierdzenia:</strong> poprawki bez zmiany sensu zachowują głosy i recenzje; istotna zmiana tworzy nową wersję, która zaczyna bez odziedziczonych głosów i recenzji.</li>
        <li><strong>Nowe dowody:</strong> ponowne zbadanie tworzy nową wersję oceny; poprzednie pozostają dostępne.</li>
        <li><strong>Odwrócenie decyzji:</strong> po niezależnym odwołaniu poprzednia decyzja jest oznaczana jako odwrócona, a oceny wiarygodności przeliczane.</li>
        <li><strong>Korekta przez autora wypowiedzi:</strong> zapisujemy ją przy wypowiedzi; historia nie jest usuwana.</li>
        <li><strong>Recenzenci:</strong> powołania i odwołania recenzentów mają publiczne uzasadnienia. Samo odmienne zdanie nie jest naruszeniem.</li>
      </ul>
      <p>Aby zgłosić błąd, użyj „Zakwestionuj decyzję” przy sprawdzeniu albo „Zgłoś”.</p>
    </>
  );
}

export function CorrectionsPolicyEn() {
  return (
    <>
      <p>Errors are corrected openly. Every correction records an explanation, date and author, and history remains visible.</p>
      <ul>
        <li><strong>Wording:</strong> non-material fixes keep votes and reviews; a material change creates a new version without inherited votes or reviews.</li>
        <li><strong>New evidence:</strong> re-investigation creates a new assessment version; earlier ones remain available.</li>
        <li><strong>Reversals:</strong> after an independent appeal the earlier decision is marked reversed and grades are recalculated.</li>
        <li><strong>Speaker corrections:</strong> recorded next to the statement; history is not deleted.</li>
        <li><strong>Reviewers:</strong> appointments and removals carry public explanations. Disagreement alone is not misconduct.</li>
      </ul>
    </>
  );
}

export function PrivacyPl() {
  return (
    <>
      <h2>Co przechowujemy</h2>
      <ul>
        <li>Konto: adres e-mail (niepubliczny), publiczny pseudonim, skrót hasła, sesje (z adresem IP i przeglądarką – do bezpieczeństwa), ustawienia, sekret uwierzytelniania dwuskładnikowego.</li>
        <li>Prywatne badania: Twoje pytanie, przebieg i wyniki – widoczne tylko dla Ciebie, dopóki ich nie opublikujesz. Publikacja ujawnia wyłącznie zinterpretowane twierdzenie, ocenę i źródła; Twoje pierwotne pytanie, koszty i dziennik przebiegu pozostają prywatne.</li>
        <li>Treści publiczne: opinie, komentarze, dowody, zakwestionowania, recenzje – podpisane pseudonimem.</li>
      </ul>
      <h2>Co otrzymuje dostawca AI</h2>
      <p>Dla nowego badania wysyłamy do OpenAI (Responses API, model i wyszukiwarka internetowa): treść pytania lub twierdzenia, tekst artykułu (gdy podasz link), zinterpretowane twierdzenie i fragmenty pobranych dokumentów. Nie wysyłamy adresu e-mail ani pseudonimu. Żądania mają ustawione <code>store: false</code>, ale nie obiecujemy, że dostawca nie przechowuje danych wcale – obowiązują jego zasady.</p>
      <h2>Poczta</h2>
      <p>Lokalnie e-maile (weryfikacja, odzyskiwanie hasła) trafiają do lokalnej skrzynki testowej Mailpit i nigdzie nie są wysyłane.</p>
      <h2 id="retention">Usunięcie konta i przechowywanie</h2>
      <ul>
        <li><strong>Usuwane od razu:</strong> prywatne badania i ich przebieg, opinie, głosy w zakwestionowaniach, zapisane sprawdzenia, powiadomienia, blokady, sesje i dane logowania.</li>
        <li><strong>Treść komentarzy</strong> jest usuwana; w dyskusji zostaje informacja o usuniętej treści.</li>
        <li><strong>Zachowywane bez powiązania z kontem:</strong> opublikowane sprawdzenia, przyjęte dowody (publiczne źródła), zakwestionowania, oficjalne recenzje (opisane jako „konto usunięte”) i historia ocen – bo są częścią publicznego zapisu decyzji.</li>
        <li><strong>Rejestr kosztów</strong> płatnych zapytań zostaje bez treści badania, aby rozliczenia były kompletne.</li>
      </ul>
      <h2>Weryfikacja tożsamości</h2>
      <p>Opcjonalna weryfikacja (np. mObywatel) <strong>nie jest dostępna</strong>. Nie symulujemy jej. Przed uruchomieniem wymaga potwierdzenia uprawnień, dokumentacji, zakresu danych i testów prawdziwej integracji. Docelowo przechowywalibyśmy tylko status, daty i identyfikator właściwy dla usługi – bez imienia, zdjęć dokumentów i numeru PESEL.</p>
      <h2>Pliki cookie</h2>
      <p>Używamy wyłącznie niezbędnych plików cookie: sesji logowania i wybranego języka. Strony prywatne nie są zapisywane w pamięci podręcznej ani indeksowane.</p>
      <h2>Dzienniki</h2>
      <p>Dzienniki techniczne nie zawierają treści prywatnych badań, haseł, tokenów ani sekretów.</p>
    </>
  );
}

export function PrivacyEn() {
  return (
    <>
      <h2>What we store</h2>
      <ul>
        <li>Account: e-mail (not public), public pseudonym, password hash, sessions (IP and browser, for security), settings, two-factor secret.</li>
        <li>Private research: your question, progress and results – visible only to you until you publish. Publication reveals only the interpreted claim, assessment and sources.</li>
        <li>Public contributions: opinions, comments, evidence, challenges, reviews – signed with your pseudonym.</li>
      </ul>
      <h2>What the AI provider receives</h2>
      <p>For new research we send OpenAI (Responses API with web search): the question or statement, article text (for links), the interpreted claim and excerpts of retrieved documents – never your e-mail or pseudonym. Requests use <code>store: false</code>; we do not promise zero provider retention.</p>
      <h2>E-mail</h2>
      <p>Locally, e-mails go to the Mailpit test inbox and are not delivered anywhere.</p>
      <h2 id="retention">Account deletion and retention</h2>
      <ul>
        <li><strong>Deleted immediately:</strong> private research, opinions, challenge votes, bookmarks, notifications, blocks, sessions and credentials.</li>
        <li><strong>Comment texts</strong> are erased; a placeholder remains in the thread.</li>
        <li><strong>Kept without the account link:</strong> published checks, accepted evidence, challenges, official reviews (shown as “deleted account”) and grade history, as part of the public decision record.</li>
        <li><strong>Paid-usage records</strong> remain without research text so spending stays accounted.</li>
      </ul>
      <h2>Identity verification</h2>
      <p>Optional verification (e.g. mObywatel) is <strong>not available</strong> and is never simulated.</p>
      <h2>Cookies</h2>
      <p>Only essential cookies: sign-in session and language. Private pages are not cached or indexed.</p>
    </>
  );
}
