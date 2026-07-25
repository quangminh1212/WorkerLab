/** Services — HTTP client. */
export async function fetchDashboard() {
  const [summaryRes, agentsRes, contextRes] = await Promise.all([
    fetch('/api/summary'),
    fetch('/api/agents'),
    fetch('/api/context'),
  ]);
  if (!summaryRes.ok) throw new Error(`HTTP ${summaryRes.status}`);
  if (!agentsRes.ok) throw new Error(`HTTP ${agentsRes.status}`);
  const summaryBody = await summaryRes.json();
  const agents = await agentsRes.json();
  let context = null;
  if (contextRes.ok) {
    try { context = await contextRes.json(); } catch { context = null; }
  }
  return { summaryBody, agents, context };
}
