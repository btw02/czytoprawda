export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-8 text-slate-700">
      <span className="inline-block size-5 animate-spin rounded-full border-2 border-slate-400 border-t-blue-800" aria-hidden="true" />
      <span>Wczytywanie… / Loading…</span>
    </div>
  );
}
