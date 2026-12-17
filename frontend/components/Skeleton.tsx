/** Grey bars in the place of a list or form that is still loading. */
export function Skeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, n) => <span key={n} />)}
    </div>
  );
}
