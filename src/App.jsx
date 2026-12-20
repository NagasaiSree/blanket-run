import { useCallback, useEffect, useRef, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const ITEM_TYPES = ["Blankets", "Jackets", "Sweaters"];
const FILTERS = ["All", "Available", "Mine"];
const ORDER = { Available: 0, Claimed: 1, Delivered: 2 };

// Only send a content-type header when there is a body, so plain GETs skip the CORS preflight.
async function call(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: options.body ? { "content-type": "application/json" } : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }
  return { ok: res.ok, status: res.status, data };
}

function timeAgo(iso) {
  if (!iso) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

export default function App() {
  const [bundles, setBundles] = useState([]);
  const [name, setName] = useState(() => {
    try { return localStorage.getItem("volunteer") || ""; } catch { return ""; }
  });
  const [note, setNote] = useState(null); // { kind: "success" | "error", text }
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(null); // id of the bundle being updated
  const [filter, setFilter] = useState("All");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ itemType: "Blankets", quantity: "10", collectionPoint: "", destinationShelter: "" });
  const nameRef = useRef(null);
  const timer = useRef(null);

  const say = useCallback((kind, text) => {
    setNote({ kind, text });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 6000);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await call("/bundles");
      if (r.ok && Array.isArray(r.data)) { setBundles(r.data); setOffline(false); }
      else setOffline(true);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(() => { if (!document.hidden) load(); }, 5000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(poll); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  useEffect(() => {
    try { localStorage.setItem("volunteer", name.trim()); } catch { /* ignore */ }
  }, [name]);

  async function act(id, action) {
    const who = name.trim();
    if (!who) { say("error", "Enter your name first."); nameRef.current?.focus(); return; }
    setBusy(id);
    try {
      const r = await call(`/bundles/${id}/${action}`, { method: "POST", body: JSON.stringify({ name: who }) });
      if (r.ok) {
        if (action === "deliver") say("success", "Marked as delivered. Thank you!");
        else say("success", r.data?.alreadyYours ? "You already claimed this one." : "Claimed! Please pick it up and deliver it.");
      } else {
        say("error", r.data?.error || "Something went wrong. Try again.");
      }
    } catch {
      say("error", "Could not reach the server. Check your connection.");
    } finally {
      setBusy(null);
      load();
    }
  }

  async function addBundle(e) {
    e.preventDefault();
    setAdding(true);
    try {
      const r = await call("/bundles", { method: "POST", body: JSON.stringify({ ...form, quantity: Number(form.quantity) }) });
      if (r.ok) {
        say("success", "Stock added.");
        setForm({ ...form, collectionPoint: "", destinationShelter: "" });
      } else {
        say("error", r.data?.error || "Could not add stock.");
      }
    } catch {
      say("error", "Could not reach the server. Check your connection.");
    } finally {
      setAdding(false);
      load();
    }
  }

  const me = name.trim().toLowerCase();
  const isMine = (b) => me && String(b.claimedBy || "").toLowerCase() === me;
  const count = (s) => bundles.filter((b) => b.status === s).length;
  const itemsDelivered = bundles.filter((b) => b.status === "Delivered").reduce((n, b) => n + (Number(b.quantity) || 0), 0);

  const visible = bundles
    .filter((b) => filter === "All" || (filter === "Available" && b.status === "Available") || (filter === "Mine" && isMine(b)))
    .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

  return (
    <main>
      <h1>Blanket Run</h1>
      <p className="sub">Claim a pickup. Get warmth to a shelter this winter.</p>

      {!API && (
        <div className="banner" role="alert">
          This build is not connected to an API. Set <code>VITE_API_URL</code> (in <code>.env</code> locally, or under Environment variables in Amplify) and rebuild.
        </div>
      )}
      {API && offline && !loading && (
        <div className="banner" role="alert">Can't reach the server right now. Retrying every few seconds.</div>
      )}

      <label className="field">
        <span>Your name</span>
        <input ref={nameRef} placeholder="Your name" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {note && <div className={`msg ${note.kind}`} role="status">{note.text}</div>}

      <div className="stats">
        <div className="stat"><b>{count("Available")}</b>Available</div>
        <div className="stat"><b>{count("Claimed")}</b>Claimed</div>
        <div className="stat"><b>{count("Delivered")}</b>Delivered</div>
      </div>
      {itemsDelivered > 0 && <p className="impact">{itemsDelivered} items delivered to shelters so far</p>}

      <div className="tabs" role="tablist" aria-label="Filter bundles">
        {FILTERS.map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={`tab ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>

      {loading && <p className="muted">Loading...</p>}
      {!loading && bundles.length === 0 && !offline && <p className="muted">No bundles yet. Add some below.</p>}
      {!loading && bundles.length > 0 && visible.length === 0 && (
        <p className="muted">{filter === "Mine" ? (me ? "You haven't claimed anything yet." : "Enter your name to see your claims.") : "Nothing here right now."}</p>
      )}

      {visible.map((b) => (
        <section className={`card ${isMine(b) ? "mine" : ""}`} key={b.id}>
          <div className="row">
            <strong>{b.quantity} x {b.itemType}</strong>
            <span className={`badge ${b.status}`}>{b.status}</span>
          </div>
          <div className="muted">Pick up: {b.collectionPoint}</div>
          <div className="muted">Deliver to: {b.destinationShelter}</div>
          {b.claimedBy && (
            <div className="muted">
              Volunteer: {b.claimedBy}{isMine(b) ? " (you)" : ""}
              {b.status === "Claimed" && b.claimedAt ? ` · claimed ${timeAgo(b.claimedAt)}` : ""}
              {b.status === "Delivered" && b.deliveredAt ? ` · delivered ${timeAgo(b.deliveredAt)}` : ""}
            </div>
          )}
          {b.status === "Available" && (
            <button disabled={busy === b.id} onClick={() => act(b.id, "claim")}>{busy === b.id ? "Claiming..." : "Claim pickup"}</button>
          )}
          {b.status === "Claimed" && (
            <button className="secondary" disabled={busy === b.id} onClick={() => act(b.id, "deliver")}>{busy === b.id ? "Saving..." : "Mark delivered"}</button>
          )}
        </section>
      ))}

      <details>
        <summary>Add stock (collection point)</summary>
        <form onSubmit={addBundle} className="card">
          <label className="field"><span>Item</span>
            <select value={form.itemType} onChange={(e) => setForm({ ...form, itemType: e.target.value })}>
              {ITEM_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field"><span>Quantity</span>
            <input type="number" inputMode="numeric" min="1" max="1000" required value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </label>
          <label className="field"><span>Collection point</span>
            <input placeholder="e.g. Anna Nagar Community Hall" required maxLength={80} value={form.collectionPoint}
              onChange={(e) => setForm({ ...form, collectionPoint: e.target.value })} />
          </label>
          <label className="field"><span>Shelter that needs it</span>
            <input placeholder="e.g. Sample Shelter A" required maxLength={80} value={form.destinationShelter}
              onChange={(e) => setForm({ ...form, destinationShelter: e.target.value })} />
          </label>
          <button type="submit" disabled={adding}>{adding ? "Adding..." : "Add stock"}</button>
        </form>
      </details>

      <p className="footnote">Demo uses sample data. Shelter names are placeholders.</p>
    </main>
  );
}
