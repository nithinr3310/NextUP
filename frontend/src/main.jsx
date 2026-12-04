import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Check, Clock, Copy, LayoutGrid, ListOrdered, QrCode, Users } from 'lucide-react';
import QRCode from 'qrcode';
import './style.css';

async function api(path, { method = 'GET', data, key } = {}) {
  const headers = {};
  if (method !== 'GET' && !path.startsWith('/public/')) {
    const response = await fetch('/api/auth/csrf', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not start a secure request. Try again.');
    const { token, header } = await response.json();
    headers[header] = token;
  }
  if (data && !(data instanceof URLSearchParams)) {
    headers['Content-Type'] = 'application/json';
  }
  if (key) headers['X-Ticket-Key'] = key;

  const response = await fetch('/api' + path, {
    method, headers, cache: 'no-store',
    body: data instanceof URLSearchParams ? data : data && JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.message || ({
      401: 'Sign in to continue.', 403: 'Access denied.', 404: 'This queue or ticket could not be found.',
    })[response.status] || 'Something went wrong. Try again.');
    error.status = response.status;
    throw error;
  }
  if (response.headers.get('content-type')?.includes('application/json')) return response.json();
}

function usePolling(path, key, interval = 3500) {
  const [snapshot, setSnapshot] = useState({});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let timer;
    async function load() {
      try {
        const data = await api(path, { key });
        if (active) setSnapshot({ path, key, data });
      } catch (error) {
        if (active) setSnapshot(old => ({ path, key, data: old.path === path && old.key === key ? old.data : undefined, error }));
        if ([401, 403, 404].includes(error.status)) return;
      }
      if (active && interval) timer = setTimeout(load, interval);
    }
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [path, key, interval, revision]);
  return {
    ...(snapshot.path === path && snapshot.key === key ? snapshot : {}),
    refresh: () => setRevision(value => value + 1),
  };
}

function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run(action) {
    setPending(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }
  return { pending, error, run };
}

function ErrorMessage({ error }) {
  return error ? <p className="error" role="alert">{error.message || error}</p> : null;
}

function Badge({ status }) {
  return <span className={`badge ${status.toLowerCase()}`}>{status.toLowerCase()}</span>;
}

function QueuePreview() {
  const [serving, setServing] = useState(4);
  const yourNumber = 8;
  const yourTurn = serving === yourNumber;
  const ahead = Math.max(0, yourNumber - serving - 1);
  const minutes = (yourNumber - serving) * 3;
  const number = value => 'A' + String(value).padStart(3, '0');

  return <aside className="station-board" aria-label="Interactive queue demo">
    <div className="board-top">
      <span className="board-brand"><span className="board-mark" aria-hidden="true">N</span> STUDENT SERVICES</span>
      <span className="board-live">INTERACTIVE DEMO</span>
    </div>
    <div className="board-content" aria-live="polite" aria-atomic="true">
      <div className="board-section-label">NOW SERVING</div>
      <div className="serving-number">{number(serving)}</div>
      <div className="board-divider"><span/> YOUR TICKET</div>
      <div className="board-ticket">
        <div><span className="board-section-label">YOUR NUMBER</span><strong>{number(yourNumber)}</strong></div>
        <div className="board-ticket-side">
          <strong>{yourTurn ? 'It’s your turn' : ahead ? ahead + (ahead === 1 ? ' person ahead' : ' people ahead') : 'You’re next'}</strong>
          <span className="board-eta">{yourTurn ? 'Go to the counter' : 'Est. ' + minutes + ' min'}</span>
        </div>
      </div>
      <div className="queue-track" aria-hidden="true">
        {[4, 5, 6, 7, 8].map(value => <span key={value} className={value === serving ? 'track-current' : value < serving ? 'track-done' : ''}/>)}
      </div>
    </div>
    <button className="preview-action" onClick={() => setServing(yourTurn ? 4 : serving + 1)}>
      {yourTurn ? 'Replay demo' : 'Call next ticket'} <ArrowRight size={18}/>
    </button>
  </aside>;
}

function Home() {
  return <main className="home">
    <section className="hero">
      <h1>Make room<br/>for <em>your day.</em></h1>
      <p>Take a number from your phone. Check your place in line and come back when your ticket is called.</p>
      <div className="buttons">
        <Link className="button primary" to="/join">Join a queue <ArrowRight size={17}/></Link>
        <Link className="quiet-link" to="/register">Create a queue <ArrowRight size={15}/></Link>
      </div>
    </section>
    <QueuePreview/>
  </main>;
}

function Auth({ register = false }) {
  const navigate = useNavigate();
  const action = useAction();
  function submit(event) {
    event.preventDefault();
    const { name, email, password } = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      if (register) await api('/auth/register', { method: 'POST', data: { name, email, password } });
      try {
        await api('/auth/login', { method: 'POST', data: new URLSearchParams({ username: email, password }) });
      } catch (error) {
        if (error.status === 401) throw new Error('Check your email and password.');
        throw error;
      }
      navigate('/admin');
    });
  }
  return <main className="narrow panel">
    <h1>{register ? 'Create your account' : 'Staff sign in'}</h1>
    <form onSubmit={submit}>
      {register && <label>Name<input name="name" autoComplete="name" maxLength="80" required/></label>}
      <label>Email<input name="email" type="email" autoComplete="username" maxLength="254" required/></label>
      <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined} maxLength="72" required/></label>
      <ErrorMessage error={action.error}/>
      <button className="primary" disabled={action.pending}>{register ? 'Create account' : 'Sign in'}</button>
    </form>
    <Link className="text-link" to={register ? '/login' : '/register'}>{register ? 'Already have an account? Sign in' : 'Create an account'}</Link>
  </main>;
}

function Dashboard() {
  const list = usePolling('/queues');
  const action = useAction();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  function create(event) {
    event.preventDefault();
    const { name, description, serviceMinutes } = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      const queue = await api('/queues', { method: 'POST', data: { name, description, serviceMinutes: Number(serviceMinutes) } });
      navigate('/admin/' + queue.id);
    });
  }
  if (list.error?.status === 401) return <SignInPrompt/>;
  return <main className="workspace">
    <div className="row page-heading">
      <h1>Your queues</h1>
      <div className="buttons">
        <button onClick={() => action.run(async () => { await api('/auth/logout', { method: 'POST' }); navigate('/login'); })}>Sign out</button>
        <button className="primary" onClick={() => setCreating(value => !value)}>{creating ? 'Hide form' : 'New queue'}</button>
      </div>
    </div>
    <ErrorMessage error={list.error || action.error}/>
    {creating && <form className="panel queue-form" onSubmit={create}>
      <label>Queue name<input name="name" placeholder="Student Services" maxLength="100" required/></label>
      <label>Description<textarea name="description" maxLength="300" rows="2"/></label>
      <label>Typical service time in minutes<input name="serviceMinutes" type="number" min="1" max="120" defaultValue="4" required/></label>
      <button className="primary" disabled={action.pending}>Create queue</button>
    </form>}
    {!list.data && !list.error && <p role="status">Loading queues…</p>}
    {list.data?.length === 0 && !creating && <div className="panel muted">Create a queue to get a shareable join link.</div>}
    <div className="queue-list">{list.data?.map(queue => <Link className="panel queue-card" to={'/admin/' + queue.id} key={queue.id}>
      <Badge status={queue.status}/><h2>{queue.name}</h2><p>{queue.waiting} waiting</p><ArrowRight size={17}/>
    </Link>)}</div>
  </main>;
}

function SignInPrompt() {
  return <main className="narrow panel"><h1>Staff sign in required</h1><Link className="button primary" to="/login">Sign in</Link></main>;
}

function Metric({ label, value, icon: Icon }) {
  return <div className="metric">
    <span className="label">{Icon && <Icon size={16}/>} {label}</span><strong>{value}</strong>
  </div>;
}

function Share({ code }) {
  const url = new URL('/join/' + code, window.location.origin).toString();
  const [qr, setQr] = useState('');
  const [copyState, setCopyState] = useState('');
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, { width: 208, margin: 2 }).then(image => {
      if (active) setQr(image);
    }).catch(() => { if (active) setQr(''); });
    return () => { active = false; };
  }, [url]);
  return <aside className="panel share">
    <h2><QrCode size={19}/> Share queue</h2>
    {qr && <img src={qr} width="168" height="168" alt="QR code that opens the queue join page"/>}
    <div className="share-code">Queue code <code>{code}</code></div>
    <input readOnly value={url} aria-label="Public queue link" onFocus={event => event.currentTarget.select()}/>
    <div className="buttons">
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopyState('Link copied'); }
        catch { setCopyState('Select the link above to copy it.'); }
      }}><Copy size={15}/> Copy link</button>
      <Link className="button" to={'/join/' + code} target="_blank" rel="noopener">Open join page</Link>
    </div>
    {qr && <a className="text-link" href={qr} download={'nextup-' + code + '.png'}>Download QR code</a>}
    <span role="status" className="muted">{copyState}</span>
  </aside>;
}

function Control() {
  const { id } = useParams();
  const path = '/queues/' + id;
  const control = usePolling(path);
  const action = useAction();
  if (control.error?.status === 401) return <SignInPrompt/>;
  if (!control.data) return <main className="narrow">{control.error ? <ErrorMessage error={control.error}/> : <p role="status">Loading queue…</p>}</main>;
  const { queue, tokens } = control.data;
  function update(suffix, method = 'POST', data) {
    action.run(async () => { await api(path + suffix, { method, data }); control.refresh(); });
  }
  return <main className="workspace">
    <Link className="text-link" to="/admin">← Your queues</Link>
    <div className="row page-heading"><h1>{queue.name}</h1><Badge status={queue.status}/></div>
    {queue.description && <p className="muted">{queue.description}</p>}
    <ErrorMessage error={action.error || control.error}/>
    <div className="control-grid">
      <section className="panel">
        <div className="metrics">
          <Metric label="Now serving" value={queue.serving || '—'} icon={ListOrdered}/>
          <Metric label="Waiting" value={queue.waiting} icon={Users}/>
        </div>
        <div className="buttons controls">
          <button className="primary" disabled={action.pending || !!queue.serving || !queue.waiting || queue.status === 'CLOSED'} onClick={() => update('/next')}>Call next <ArrowRight size={16}/></button>
          {Object.entries({ OPEN: 'Open', PAUSED: 'Pause', CLOSED: 'Close' }).map(([status, label]) =>
            <button key={status} disabled={action.pending || queue.status === status || (status === 'CLOSED' && !!(queue.waiting || queue.serving))}
              onClick={() => update('/status', 'PATCH', { status })}>{label}</button>
          )}
        </div>
        <h2>Active tickets</h2>
        {tokens.length === 0 && <p className="muted">No active tickets. Share your queue to get started.</p>}
        <ul className="token-list">{tokens.map(token => <li key={token.id}>
          <div><strong>{token.number}</strong><span>{token.name}</span><Badge status={token.status}/></div>
          <div className="buttons">
            {token.status === 'SERVING'
              ? <button disabled={action.pending} onClick={() => update('/tokens/' + token.id + '/COMPLETE')}><Check size={15}/> Complete</button>
              : <button disabled={action.pending} onClick={() => update('/tokens/' + token.id + '/CANCEL')}>Cancel</button>}
            <button disabled={action.pending} onClick={() => update('/tokens/' + token.id + '/SKIP')}>Skip</button>
          </div>
        </li>)}</ul>
      </section>
      <Share code={queue.code}/>
    </div>
  </main>;
}

function JoinLookup() {
  const navigate = useNavigate();
  return <main className="narrow panel"><h1>Join a queue</h1>
    <form onSubmit={event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('code').trim();
      if (code) navigate('/join/' + encodeURIComponent(code));
    }}>
      <label>Queue code<input name="code" maxLength="32" required/></label>
      <button className="primary">Find queue <ArrowRight size={16}/></button>
    </form>
  </main>;
}

function Join() {
  const { code } = useParams();
  return <QueueJoin key={code} code={code}/>;
}

function QueueJoin({ code }) {
  const storageKey = 'nextup-ticket:' + code;
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey)); }
    catch { return null; }
  });
  const [initial, setInitial] = useState(null);
  const queue = usePolling(saved ? null : '/public/queues/' + encodeURIComponent(code));
  const tracking = usePolling(saved ? '/public/tokens/' + saved.id : null, saved?.key);
  const action = useAction();
  function clear() {
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be unavailable. */ }
    setSaved(null);
    setInitial(null);
  }
  function join(event) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    action.run(async () => {
      const result = await api('/public/queues/' + encodeURIComponent(code) + '/join', { method: 'POST', data: { name } });
      const ticket = { id: result.ticket.id, key: result.credential };
      try { sessionStorage.setItem(storageKey, JSON.stringify(ticket)); } catch { /* Keep the ticket in memory. */ }
      setInitial(result.ticket);
      setSaved(ticket);
    });
  }
  if (saved) {
    const ticket = tracking.data || initial;
    if (tracking.error?.status === 404) return <main className="narrow panel"><ErrorMessage error={tracking.error}/><button onClick={clear}>Back to queue</button></main>;
    if (!ticket) return <main className="narrow panel">{tracking.error ? <ErrorMessage error={tracking.error}/> : <p role="status">Loading ticket…</p>}</main>;
    const statusText = { WAITING: 'Waiting for your turn', SERVING: 'It’s your turn', COMPLETED: 'Service completed', CANCELLED: 'Ticket cancelled', SKIPPED: 'Ticket skipped' };
    return <main className="narrow panel ticket" data-status={ticket.status}>
      <span className="label">{ticket.queue.name}</span>
      <p className="ticket-number">{ticket.number}</p>
      <h1 role="status">{statusText[ticket.status]}</h1>
      <div className="metrics">
        <Metric label="Now serving" value={ticket.queue.serving || '—'}/>
        {ticket.status === 'WAITING' && <>
          <Metric label="People ahead" value={ticket.ahead}/>
          <Metric label="Position" value={ticket.position}/>
          <Metric label="Estimated wait" value={ticket.estimatedMinutes + ' min'}/>
        </>}
      </div>
      {tracking.error && <p role="status" className="error">Showing your last known place. Reconnecting…</p>}
      <ErrorMessage error={action.error}/>
      {ticket.status === 'WAITING' && <button disabled={action.pending} onClick={() => action.run(async () => {
        await api('/public/tokens/' + ticket.id + '/cancel', { method: 'POST', key: saved.key }); tracking.refresh();
      })}>Cancel ticket</button>}
      {!['WAITING', 'SERVING'].includes(ticket.status) && <button onClick={clear}>Back to queue</button>}
    </main>;
  }
  return <main className="narrow panel">
    <ErrorMessage error={queue.error || action.error}/>
    {!queue.data && !queue.error && <p role="status">Loading queue…</p>}
    {queue.data && <>
      <div className="row"><h1>{queue.data.name}</h1><Badge status={queue.data.status}/></div>
      {queue.data.description && <p className="muted">{queue.data.description}</p>}
      <div className="metrics">
        <Metric label="Waiting" value={queue.data.waiting} icon={Users}/>
        <Metric label="Estimated wait" value={queue.data.estimatedMinutes + ' min'} icon={Clock}/>
      </div>
      {queue.data.status === 'OPEN' ? <form onSubmit={join}>
        <label>Your name<input name="name" autoComplete="name" maxLength="80" required/></label>
        <button className="primary" disabled={action.pending}>Join queue <ArrowRight size={16}/></button>
      </form> : <p className="muted">This queue is {queue.data.status.toLowerCase()}.</p>}
    </>}
  </main>;
}

function App() {
  return <BrowserRouter>
    <header className="topbar">
      <Link to="/" className="brand"><span><ListOrdered size={20}/></span>NextUp</Link>
      <nav><Link to="/join">Join queue</Link><Link to="/admin"><LayoutGrid size={16}/> Staff dashboard</Link></nav>
    </header>
    <Routes>
      <Route path="/" element={<Home/>}/>
      <Route path="/login" element={<Auth key="login"/>}/>
      <Route path="/register" element={<Auth key="register" register/>}/>
      <Route path="/admin" element={<Dashboard/>}/>
      <Route path="/admin/:id" element={<Control/>}/>
      <Route path="/join" element={<JoinLookup/>}/>
      <Route path="/join/:code" element={<Join/>}/>
      <Route path="*" element={<main className="narrow"><h1>Page not found</h1><Link to="/">Back to NextUp</Link></main>}/>
    </Routes>
  </BrowserRouter>;
}

createRoot(document.getElementById('root')).render(<App/>);
