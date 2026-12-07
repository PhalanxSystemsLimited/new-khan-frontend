import { Component } from "react";

/**
 * Parts of the site downloaded on demand (the admin panel, the booking steps...) have file names that change with
 * every deploy, and the old files are gone once a new version is live. A visitor whose tab was opened before a
 * deploy would then fail to load the next part, and could also fail on a bad connection.
 *
 * loadPart wraps such an import(): if it fails, the page reloads once (which brings the new version); if it fails
 * again soon after, the error is passed on and PartBoundary shows a message with a Reload button instead of a
 * blank page.
 */
const KEY = "nk-part-reload";
const RETRY_WINDOW_MS = 30_000;

export function loadPart(importer) {
  return importer().then(
    (m) => m,
    (err) => {
      let last = 0;
      try {
        last = Number(sessionStorage.getItem(KEY)) || 0;
      } catch {
        /* storage blocked: no automatic reload */
        last = Date.now();
      }
      if (Date.now() - last > RETRY_WINDOW_MS) {
        try {
          sessionStorage.setItem(KEY, String(Date.now()));
        } catch {
          /* ignore */
        }
        window.location.reload();
        return new Promise(() => {}); // the page is reloading: keep showing the loading state
      }
      throw err;
    },
  );
}

/** Catches a part that could not be loaded (after loadPart's reload) and offers a reload instead of a blank page. */
export class PartBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // resetKey (the page address): moving to another page clears the message without remounting the page.
  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const ur = this.props.lang === "ur";
    return (
      <div role="alert" className="mx-auto my-10 max-w-md rounded-2xl border-2 border-[#1b1e21] bg-white p-6 text-center">
        <p className="font-bold">{ur ? "یہ صفحہ لوڈ نہیں ہو سکا۔" : "This page could not be loaded."}</p>
        <p className="mt-2 text-sm text-mute">
          {ur ? "اپنا انٹرنیٹ کنکشن چیک کریں اور دوبارہ کوشش کریں۔" : "Check your internet connection and try again."}
        </p>
        <button type="button" className="btn btn-gold mt-4" onClick={() => window.location.reload()}>
          {ur ? "دوبارہ لوڈ کریں" : "Reload"}
        </button>
      </div>
    );
  }
}
