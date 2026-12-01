// Instant feedback for a tap in the box score: the page's shape (top bar,
// hero, P-R-A line, section chips, stat grid) while the server renders it.
export default function Loading() {
  return (
    <div className="min-h-dvh" aria-busy="true" aria-label="טוען את עמוד השחקן">
      <div className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] lg:border-b lg:bg-app">
        <div className="mx-auto h-14 max-w-[1040px]" />
      </div>
      <div className="mx-auto max-w-[1040px] lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-7 lg:px-6 lg:pt-3.5">
        <div>
          <div className="-mt-14 bg-surface-2 px-4 pt-[calc(68px+env(safe-area-inset-top))] lg:mt-0 lg:rounded-3xl lg:pt-5">
            <div className="h-4 w-40 rounded animate-shimmer" />
            <div className="mt-3 h-9 w-56 rounded-lg animate-shimmer" />
            <div className="mt-3 h-6 w-44 rounded-full animate-shimmer" />
            <div className="mx-auto aspect-[1040/760] w-[min(100%,430px)]" />
          </div>
          <div className="relative -mt-9 px-4 lg:px-0">
            <div className="grid h-[92px] grid-cols-3 rounded-[18px] border bg-surface" />
          </div>
        </div>
        <div className="min-w-0 px-4 lg:px-0">
          <div className="flex gap-1.5 border-b py-[11px]">
            {[72, 88, 60, 96].map((w) => (
              <div key={w} className="h-9 rounded-full animate-shimmer" style={{ width: w }} />
            ))}
          </div>
          <div className="mt-[18px] mb-2.5 h-6 w-32 rounded animate-shimmer" />
          <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[14px] border bg-line">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="h-[62px] bg-surface" />
            ))}
          </div>
          <div className="mt-[22px] mb-2.5 h-6 w-28 rounded animate-shimmer" />
          <div className="aspect-[508/358] w-full rounded-[18px] animate-shimmer" />
        </div>
      </div>
    </div>
  );
}
