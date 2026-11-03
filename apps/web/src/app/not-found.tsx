export default function GlobalNotFound() {
  return (
    <main id="main-content" className="main">
      <div className="page page--single">
        <div className="empty">
          <h1>Not found</h1>
          <p>The page you are looking for does not exist.</p>
          <a className="btn" href="/">
            Back to Wikihub
          </a>
        </div>
      </div>
    </main>
  );
}
