// In-memory conversational context store, keyed by a Slack message ts (thread root).
// Lets features answer natural follow-up questions ("which channels?", "who's on call again?")
// without re-running the full intent-classification pipeline. TTL-bound so it doesn't grow forever.
const TTL_MS = 30 * 60 * 1000; // 30 minutes

const store = new Map(); // key: message ts (string) -> { question, data, createdAt }

function setContext(key, value) {
  if (!key) return;
  const existing = store.get(key);
  store.set(key, { ...existing, ...value, createdAt: Date.now() });
}

function getContext(key) {
  if (!key) return null;
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > TTL_MS) {
    store.delete(key);
    return null;
  }
  return entry;
}

// Periodic sweep so the Map doesn't grow unbounded over a long-running process
const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of store) {
    if (now - v.createdAt > TTL_MS) store.delete(k);
  }
}, 5 * 60 * 1000);
sweeper.unref?.();

// Flattens a Block Kit blocks array (or plain text) into a readable transcript
// so a follow-up question can be answered by grounding Claude in exactly what the user saw.
function flattenBlocksToText(response) {
  if (!response) return '';
  if (Array.isArray(response.blocks) && response.blocks.length > 0) {
    return response.blocks
      .map(b => {
        if (b.text?.text) return b.text.text;
        if (b.fields) return b.fields.map(f => f.text).join(' | ');
        if (b.elements) {
          return b.elements
            .map(e => e.text?.text || (e.type === 'button' ? `[button: ${e.text?.text}]` : ''))
            .filter(Boolean)
            .join(' ');
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return response.text || '';
}

module.exports = { setContext, getContext, flattenBlocksToText };
