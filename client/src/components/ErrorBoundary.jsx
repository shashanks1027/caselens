import { Component } from 'react';

// Keeps a crash in one part of the page from blanking the whole app
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('UI error:', error, info.componentStack);
  }

  componentDidUpdate(prev) {
    // Moving to another tab or page clears the error
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card" role="alert">
        <h2>Something went wrong here</h2>
        <p className="muted">This part of the page hit an error. Other tabs should still work.</p>
        <button className="btn btn-ghost" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </div>
    );
  }
}
