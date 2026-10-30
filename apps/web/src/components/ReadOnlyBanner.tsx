// M22: banner shown while GitHub is unreachable (NF-08). Announced as a live
// region so screen readers pick up the read-only state change (NF-09).
export function ReadOnlyBanner() {
  return (
    <div className="wikihub-readonly" role="status">
      GitHub is temporarily unreachable. Wikihub is showing the last saved version read-only; saving
      is disabled until the connection recovers.
    </div>
  );
}
