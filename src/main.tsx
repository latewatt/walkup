import { render } from "preact";

function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "24px", maxWidth: "420px", margin: "0 auto" }}>
      <h1>Walkup</h1>
      <p>Say what you need in your own language.</p>
    </main>
  );
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
