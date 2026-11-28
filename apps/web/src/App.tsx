export function App() {
  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        maxWidth: 880,
        margin: '3rem auto',
        padding: '0 1rem',
        color: '#111827',
      }}
    >
      <h1>linzer-examples-telemetry</h1>
      <p>Real-Time Telemetry &amp; Entity Tracker — M1 Walking Skeleton.</p>
      <section
        style={{
          marginTop: '1.5rem',
          padding: '1.5rem',
          border: '1px solid #d1d5db',
          borderRadius: 8,
          background: '#f9fafb',
        }}
      >
        <h2 style={{ marginTop: 0 }}>Canvas2D Live Map (Milestone M4)</h2>
        <p style={{ marginBottom: 0 }}>
          Coalesced WebSocket delta feed and 60 FPS Canvas2D entity viewport will mount here.
        </p>
      </section>
    </main>
  );
}
