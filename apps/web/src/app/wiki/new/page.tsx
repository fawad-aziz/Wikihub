/** New top-level page; the editor lands in M12. */
export default function NewPageAtRoot() {
  return (
    <main id="main-content" className="wikihub-main">
      <h1>New page</h1>
      <p>
        Create a top-level page. The editor (Markdown, live preview, conflict handling) lands in
        milestone M12.
      </p>
      <p>
        <a href="/">Browse the wiki</a>
      </p>
    </main>
  );
}
