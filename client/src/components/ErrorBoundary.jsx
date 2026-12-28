import { Component } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * If one screen fails while drawing, only that screen is replaced by a message; the rest of the app keeps working and
 * opening another page starts clean. (React has no hook for this, so it is a class.)
 */
class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <div className="feham-shell">
        <div className="feham-page max-w-xl">
          <div className="feham-panel text-center space-y-4" role="alert">
            <h1 className="feham-title">This page could not be shown</h1>
            <p className="text-gray-600">Something went wrong while opening it. Your saved data is safe.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" className="feham-btn px-4" onClick={() => window.location.reload()}>Try again</button>
              <a className="feham-btn-ghost feham-btn px-4" href="/dashboard">Go to the dashboard</a>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

/** quiet: show nothing instead of the message (for extras such as the chat button). */
export default function ErrorBoundary({ children, quiet = false }) {
  const { pathname, search } = useLocation();
  return <Boundary quiet={quiet} resetKey={`${pathname}${search}`}>{children}</Boundary>;
}
