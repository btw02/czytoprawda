import { POLICY } from "@/lib/policy";

const P = POLICY;
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function MethodologyPl() {
  return (
    <>
      <p>Czytoprawda pokazuje trzy oddzielne spojrzenia na każde twierdzenie. Nigdy nie łączymy ich w jeden „procent prawdy”.</p>
      <h2>1. Dowody i ocena AI</h2>
      <ol>
        <li><strong>Interpretacja.</strong> Model językowy ustala jedno konkretne twierdzenie i okres, którego dotyczy. Pytanie albo cytowanie czyjejś wypowiedzi nie jest jej poparciem. Gdy sens zależy od daty, osoby lub zdarzenia, prosimy o doprecyzowanie. Z artykułu sprawdzamy jedno, wyraźnie wskazane twierdzenie, a nie cały tekst.</li>
        <li><strong>Wyszukiwanie.</strong> Szukamy źródeł polskich i w języku oryginału, także sprzecznych z twierdzeniem; preferujemy źródła pierwotne (statystyki, akty prawne, orzeczenia, oryginalne publikacje).</li>
        <li><strong>Pobranie.</strong> Pobieramy publicznie dostępne strony HTML i PDF z tekstem, z limitami czasu i rozmiaru. Zapisujemy adres, datę publikacji i pobrania oraz odcisk treści. Źródła niedostępne są pokazywane jako luka w pokryciu.</li>
        <li><strong>Ocena.</strong> Model ocenia twierdzenie wyłącznie na podstawie pobranych tekstów i podaje cytaty.</li>
        <li><strong>Walidacja.</strong> Każdy cytat musi dosłownie występować w pobranym tekście; zmyślone cytaty są usuwane. Wynik bez poparcia w poprawnych cytatach jest obniżany do „za mało dowodów”. Kopie tego samego tekstu (np. depesze agencyjne) liczą się jako jedno niezależne źródło.</li>
      </ol>
      <p>Walidacja strukturalna nie dowodzi, że interpretacja jest trafna. Dlatego ocena AI jest zawsze oznaczona jako wstępna, ma datę „stan na” i podlega recenzji oraz zakwestionowaniu.</p>
      <h3>Możliwe wyniki</h3>
      <ul>
        <li><strong>Potwierdzone</strong> – dowody potwierdzają twierdzenie w tym brzmieniu.</li>
        <li><strong>Sprzeczne z dowodami</strong> – dowody pokazują, że twierdzenie w tym brzmieniu jest nieprawdziwe.</li>
        <li><strong>Brak kontekstu / wprowadza w błąd</strong> – pominięty kontekst zmienia sens.</li>
        <li><strong>Za mało dowodów</strong> – nie da się rozstrzygnąć. Brak wyników wyszukiwania nie oznacza fałszu.</li>
        <li><strong>Obecnie nie do sprawdzenia</strong> – opinia, prognoza lub sformułowanie zbyt ogólne.</li>
      </ul>
      <p>Nieprawdziwe twierdzenie nie dowodzi celowego kłamstwa. Oświadczenia instytucji dowodzą tego, co zostało powiedziane; szersze tezy wymagają dalszych dowodów. Istniejące oceny wiarygodności wydawców nie przesądzają nowych werdyktów.</p>
      <h2>2. Opinia społeczności</h2>
      <p>Każde konto ma jedną aktualną opinię na wersję twierdzenia; zmiana opinii nie zwiększa liczby uczestników. Liczymy konta, a nie osoby. Pokazujemy rozkład z przedziałami niepewności (Wilson, 95%) i podziałem uczestników. Uczestnicy sami się wybierają – to nie jest sondaż reprezentatywny. Popularność nie zmienia ocen wiarygodności ani decyzji recenzentów.</p>
      <h2>3. Oficjalna recenzja</h2>
      <p>Recenzenci (właściciel i zaproszone osoby, z obowiązkowym uwierzytelnianiem dwuskładnikowym) wypełniają ustrukturyzowany formularz: twierdzenie, dowody, dowody przeciwne, wynik, uzasadnienie. <strong>Decyzja wpływa na oceny dopiero, gdy zgodzi się {P.review.agreeingReviewersRequired} niezależnych recenzentów.</strong> Pojedyncza recenzja jest widoczna z takim właśnie statusem. Recenzent nie ocenia własnych wkładów (opublikowanie, dowody, przypisane wypowiedzi, zakwestionowania) ani odwołań od własnych decyzji.</p>
      <h2>Zakwestionowania i odwołania (zasady próbne {P.version})</h2>
      <p>Każdy może zakwestionować decyzję z uzasadnieniem i dowodami. Automatyczne skierowanie do niezależnej recenzji następuje, gdy:</p>
      <ul>
        <li>co najmniej {P.challenge.minEligibleSupporters} uprawnionych kont popiera zakwestionowanie,</li>
        <li>co najmniej {pct(P.challenge.minSupportShare)} uprawnionych głosujących w tym zakwestionowaniu je popiera,</li>
        <li>zakwestionowanie zawiera wyjaśnienie i dowody.</li>
      </ul>
      <p>Uprawnienie: zweryfikowany e-mail, co najmniej {P.eligibility.minAccountAgeDays} dni historii konta i {P.eligibility.minAcceptedEvidence} przyjętych dowodów w co najmniej {P.eligibility.minDistinctChecks} różnych sprawdzeniach (albo – gdy będzie dostępna – zatwierdzona weryfikacja tożsamości).</p>
      <p>Po osiągnięciu progu decyzja zostaje oznaczona jako sporna, jej wpływ na oceny jest wstrzymany, otwiera się niezależna recenzja, a pierwotne dowody i historia decyzji są zachowane. Odwołanie rozstrzygają recenzenci spoza pierwotnej decyzji. Jeśli brak niezależnych recenzentów albo się nie zgadzają, sprawa pozostaje sporna, a wpływ na oceny – wstrzymany. Recenzent może też samodzielnie otworzyć niezależną recenzję dla mocnych dowodów mniejszości poniżej progu. To zasady próbne do testów, a nie sprawdzona ochrona przed skoordynowanymi grupami.</p>
      <h2>Oceny wiarygodności</h2>
      <p>Ocena opisuje wyłącznie twierdzenia sprawdzone w czytoprawda, z widoczną liczbą, okresem, tematami, korektami i decyzjami.</p>
      <ul>
        <li>Poniżej {P.grades.minResolvedAssertions} różnych rozstrzygniętych i zrecenzowanych twierdzeń: za krótka historia (brak oceny).</li>
        <li>Nie liczą się sprawy nierozstrzygnięte, niefaktograficzne i sporne. Powtórzenie tego samego twierdzenia liczy się raz.</li>
        <li>{pct(P.grades.mostlySupportedFrom)} lub więcej potwierdzonych: głównie potwierdzone; od {pct(P.grades.mixedFrom)} do poniżej {pct(P.grades.mostlySupportedFrom)}: mieszane; poniżej {pct(P.grades.mixedFrom)}: częste nieścisłości w sprawdzonych twierdzeniach.</li>
      </ul>
      <p>Oceny nie dają uprawnień recenzenckich ani większej wagi głosu. Wydawców oceniamy tylko na podstawie wyraźnie przypisanych im twierdzeń po niezależnej weryfikacji przypisania; cytowanie medium jako źródła go nie ocenia, a sprawdzone twierdzenia mogą nie reprezentować całej jego pracy.</p>
      <h2>Manipulacje</h2>
      <p>Trafność faktów i ustalenia o manipulacji są oddzielne. Automatycznie oznaczamy do zbadania: powielone dowody, skoordynowane fale aktywności nowych kont, źródła bez cytowanego fragmentu i obchodzenie limitów. Limity działają automatycznie; publiczne ustalenia i trwałe sankcje wymagają zgody dwóch recenzentów. Wspólny adres IP, poglądy polityczne czy popularność same w sobie nie są dowodem.</p>
      <h2>Koszty</h2>
      <p>Badania korzystają z płatnego modelu i wyszukiwarki. Przed każdym płatnym krokiem rezerwujemy maksymalny możliwy koszt; nowe badania są wstrzymywane, gdy wydatki i rezerwacje osiągną {P.budget.admissionCapUsd} USD z zatwierdzonych {P.budget.initialLimitUsd} USD. Zapytania o niepewnym wyniku liczymy po koszcie maksymalnym i nie powtarzamy ich automatycznie.</p>
      <p className="text-sm">Wersja zasad: {P.version}.</p>
    </>
  );
}

export function MethodologyEn() {
  return (
    <>
      <p>Czytoprawda shows three separate views of every claim. They are never blended into a single “truth percentage”.</p>
      <h2>1. Evidence and AI assessment</h2>
      <ol>
        <li><strong>Interpretation.</strong> A language model states one concrete claim and its time period. Asking a question or quoting an allegation is not endorsing it. When the meaning depends on a date, person or event, we ask for clarification. For an article we check one clearly identified claim, not the whole text.</li>
        <li><strong>Search.</strong> We look for Polish and original-language sources, including contrary evidence, preferring primary sources.</li>
        <li><strong>Retrieval.</strong> Public HTML pages and text PDFs are retrieved within time and size limits, recording URL, publication and retrieval dates and a content fingerprint. Inaccessible sources are shown as coverage gaps.</li>
        <li><strong>Assessment.</strong> The model assesses the claim only from the retrieved texts, with quotations.</li>
        <li><strong>Validation.</strong> Every quotation must appear verbatim in the retrieved text; invented quotes are removed. A result not backed by valid quotations is downgraded to “insufficient evidence”. Copies of the same text count as one independent source.</li>
      </ol>
      <p>Structural validation does not prove the interpretation is right, so AI assessments are always provisional, dated and open to review and challenge.</p>
      <h3>Outcomes</h3>
      <ul>
        <li><strong>Supported</strong>, <strong>Contradicted</strong>, <strong>Missing or misleading context</strong>, <strong>Insufficient evidence</strong> (a failed search does not establish falsity), <strong>Not presently fact-checkable</strong> (opinions, predictions, vague statements).</li>
      </ul>
      <p>A false statement does not prove deliberate lying. Official statements establish what was stated. Existing publisher grades never decide new verdicts.</p>
      <h2>2. Community opinion</h2>
      <p>One current opinion per account per claim version; changing it does not add participants. We count accounts, not people, and show the distribution with 95% Wilson intervals. Participants are self-selected. Popularity never changes grades or reviewer decisions.</p>
      <h2>3. Official review</h2>
      <p>Reviewers (the owner and invited reviewers, with mandatory two-factor authentication) use a structured form. <strong>A decision affects grades only when {P.review.agreeingReviewersRequired} unconflicted reviewers agree.</strong> Reviewers never judge their own contributions or appeals against their own decisions.</p>
      <h2>Challenges and appeals (trial rules {P.version})</h2>
      <p>Anyone can submit a sourced challenge. It escalates automatically when at least {P.challenge.minEligibleSupporters} eligible accounts support it, at least {pct(P.challenge.minSupportShare)} of eligible participants in that challenge support it, and it has an explanation and evidence. Eligibility: verified e-mail, {P.eligibility.minAccountAgeDays} days of account history and {P.eligibility.minAcceptedEvidence} accepted evidence contributions across {P.eligibility.minDistinctChecks} checks (or approved identity verification once available). Escalation marks the decision disputed, pauses its reputation effects, opens independent review and preserves history. Reviewers outside the original decision resolve the appeal publicly; without agreement the case stays disputed and paused. These are trial rules, not proven protection against coordinated groups.</p>
      <h2>Reliability grades</h2>
      <p>Grades describe claims checked here only. Fewer than {P.grades.minResolvedAssertions} distinct resolved, reviewed assertions: insufficient history. Unresolved, non-factual and disputed cases are excluded; repeated assertions count once. {pct(P.grades.mostlySupportedFrom)}+: mostly supported; {pct(P.grades.mixedFrom)} to below {pct(P.grades.mostlySupportedFrom)}: mixed; below {pct(P.grades.mixedFrom)}: frequent inaccuracies in checked claims. Grades grant no powers or extra voting weight.</p>
      <h2>Manipulation</h2>
      <p>Accuracy and manipulation findings are separate. Duplicate evidence, coordinated bursts, fabricated sources and limit evasion are flagged for investigation; public findings and lasting sanctions need two reviewers.</p>
      <h2>Costs</h2>
      <p>Each paid step first reserves its maximum cost; new research pauses when spending plus reservations reach US${P.budget.admissionCapUsd} of the approved US${P.budget.initialLimitUsd}. Requests with uncertain outcome are charged at their maximum and never repeated automatically.</p>
      <p className="text-sm">Policy version: {P.version}.</p>
    </>
  );
}
