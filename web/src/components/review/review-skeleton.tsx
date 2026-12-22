// Shown at once while a review page loads: the outline of the real page, so
// nothing jumps when the content arrives.
export function ReviewSkeleton({ label }: { label: string }) {
  return (
    <div className="rv-skeleton" role="status" aria-label={`${label} wird geladen`}>
      <i style={{ width: "16rem", height: "1.9rem" }} />
      <i style={{ width: "8rem", height: "1rem" }} />
      <i style={{ height: "5.5rem", marginTop: "1rem" }} />
      <i style={{ height: "13rem" }} />
      <i style={{ height: "3.6rem" }} />
      <i style={{ height: "3.6rem" }} />
    </div>
  );
}
