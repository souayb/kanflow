import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Eye, EyeOff, Github, KeyRound, X, LockKeyhole, BookMarked, Search, Check } from 'lucide-react';
import { api, type GithubIntegrationStatus, type GithubRepository } from '../lib/api';

const SELECTION_KEY = 'kanflow:github-selection';

interface GithubIntegrationModalProps {
  result: string | null;
  status: GithubIntegrationStatus;
  online?: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

function callbackError(result: string | null) {
  switch (result) {
    case null: case 'registered': case 'choose': return '';
    case 'denied': return 'GitHub authorization was canceled. Your connection is unchanged.';
    case 'setup_failed': return 'GitHub App setup could not finish. Restart setup and approve it within ten minutes.';
    case 'invalid_state': return 'Your sign-in expired. Sign in again to continue.';
    default: return 'GitHub could not complete sign-in. Please try again.';
  }
}

async function registerApp() {
  const { state, manifest } = await api.startGithubSetup();
  // GitHub accepts the manifest as a form POST, never as URL parameters.
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://github.com/settings/apps/new?state=' + encodeURIComponent(state);
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'manifest';
  input.value = JSON.stringify(manifest);
  form.append(input);
  document.body.append(form);
  form.submit();
  form.remove();
}

function OtherMethods({ collapse, children }: { collapse: boolean; children: React.ReactNode }) {
  if (!collapse) return <>{children}</>;
  return <details className="space-y-3">
    <summary className="cursor-pointer text-xs text-kf-slate">Other connection options</summary>
    {children}
  </details>;
}

export default function GithubIntegrationModal({ result, status, online = true, onClose, onChanged }: GithubIntegrationModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selectionId, setSelectionId] = useState(() => {
    try {
      return result === 'choose' ? sessionStorage.getItem(SELECTION_KEY) : null;
    } catch { return null; }
  });
  const [mode, setMode] = useState<'start' | 'pat' | 'choose' | 'disconnect'>(selectionId ? 'choose' : 'start');
  const [token, setToken] = useState('');
  const [visible, setVisible] = useState(false);
  const [owner, setOwner] = useState(status.owner ?? '');
  const [repo, setRepo] = useState(status.repo ?? '');
  const [projectNumber, setProjectNumber] = useState('');
  const [ownerIsOrg, setOwnerIsOrg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(() => result === 'choose' && !selectionId
    ? 'Open GitHub sign-in again in this tab.' : callbackError(result));
  const [repositories, setRepositories] = useState<GithubRepository[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(selectionId));
  const [cliLogin, setCliLogin] = useState('');
  const [search, setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const matches = repositories.filter(r => (r.owner + '/' + r.repo).toLowerCase().includes(search.trim().toLowerCase()));
  const [selected, setSelected] = useState('');
  const chosen = repositories.find(r => r.owner + '/' + r.repo === selected);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    try { sessionStorage.removeItem(SELECTION_KEY); } catch { /* Storage is optional for token setup. */ }
    return () => node.close();
  }, []);

  useEffect(() => {
    if (mode !== 'choose' || !selectionId) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api.githubRepositories(selectionId, page, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setRepositories(previous => {
        const items = page === 1 ? data.repositories : [...previous, ...data.repositories];
        return [...new Map(items.map(item => [item.owner + '/' + item.repo, item])).values()];
      });
      // Preload a second page so medium-sized accounts can search immediately.
      if (page === 1 && data.more) setPage(2);
      else setMore(data.more);
    }).catch(err => {
      if (controller.signal.aborted) return;
      setError(err.message === 'selection_expired'
        ? 'Your selection expired. Go back and sign in again.'
        : cliLogin ? 'Could not list repositories. Check that the same GitHub CLI account is still signed in.'
        : 'Could not load repositories. Check your GitHub App installation and sign in again.');
      setMore(false);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [mode, selectionId, page, cliLogin]);

  async function run(action: () => Promise<void>, fallback: string) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error && err.message === 'selection_expired'
        ? 'Your selection expired. Go back and sign in again.' : fallback);
      setSaving(false);
    }
  }

  async function useLocalAccount() {
    const { selectionId: id, login } = await api.startGithubCli();
    setSelectionId(id);
    setCliLogin(login);
    setPage(1);
    setSearch('');
    setSelected('');
    setRepositories([]);
    setMore(false);
    setLoading(true);
    setMode('choose');
    setSaving(false);
  }

  async function signIn() {
    const { authorizeUrl, selectionId } = await api.startGithubAuth();
    sessionStorage.setItem(SELECTION_KEY, selectionId);
    window.location.assign(authorizeUrl);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    void run(async () => {
      const project = projectNumber ? Number(projectNumber) : undefined;
      if (mode === 'choose' && chosen && selectionId) {
        await api.configureGithub({ selectionId, owner: chosen.owner, repo: chosen.repo,
          ownerIsOrg: chosen.ownerIsOrg, projectNumber: project });
      } else if (mode === 'pat') {
        await api.configureGithub({ token, owner, repo, ownerIsOrg, projectNumber: project });
      } else return;
      await onChanged();
      onClose();
    }, 'Could not connect. Check repository access and try again.');
  }

  const install = status.appSlug && (
    <a className="inline-flex items-center gap-1 underline underline-offset-4 text-kf-charcoal" target="_blank"
      rel="noopener noreferrer" href={'https://github.com/apps/' + encodeURIComponent(status.appSlug) + '/installations/new'}>
      Install or manage repository access <ExternalLink size={13}/>
    </a>
  );

  return (
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
      aria-labelledby="github-title" className="kf-dialog custom-scrollbar">
      <header className="flex items-center gap-3 mb-4">
        {mode !== 'start' && <button aria-label="Back" disabled={saving} onClick={() => {
          setMode('start'); setCliLogin(''); setSelectionId(null); setToken(''); setVisible(false); setError(''); setProjectNumber('');
        }}><ArrowLeft size={18}/></button>}
        <span className="icon-tile"><Github size={18}/></span>
        <h2 id="github-title" className="text-lg tracking-tight font-medium">
          {mode === 'choose' ? 'Choose a repository' : mode === 'pat' ? 'Personal access token' : 'Connect GitHub'}
        </h2>
        <button onClick={onClose} disabled={saving} aria-label="Close" className="ml-auto p-2 rounded-xl hover:bg-kf-warm-gray"><X size={18}/></button>
      </header>

      {status.restricted && <p className="text-sm text-kf-slate">The local GitHub connection can only be managed by the Kanflow account that connected it.</p>}
      {mode === 'start' && !status.restricted && <div className="space-y-4 text-sm">
        {status.configured && <div className="rounded-xl border border-kf-divider p-3 break-all">
          <span className="block text-xs text-kf-slate mb-1">{status.connected ? (status.authMethod === 'github_cli' ? 'Connected via GitHub CLI' : 'Connected repository') : 'Connection failed'}</span>
          {status.owner}/{status.repo}
        </div>}
        <p className="text-kf-slate leading-relaxed">Choose a repository for issues, branches and pull requests.</p>
        {online && status.cliAvailable && <>
          <button type="button" className="kf-btn-primary w-full" disabled={saving}
            onClick={() => void run(useLocalAccount, 'Could not access GitHub CLI. Run gh auth login on this computer and try again.')}>
            <Github size={17}/>{saving ? 'Connecting…' : 'Continue with GitHub CLI'}
          </button>
          <p className="text-center text-xs text-kf-slate">Use the GitHub account signed in on this computer.</p>
        </>}
        <OtherMethods collapse={Boolean(status.cliAvailable && result !== 'registered')}>
        {!online ? <p role="alert" className="text-kf-error">Kanflow is offline. Reconnect to the server to set up GitHub.</p> : status.appAvailable ? <>
          {install && <div className="text-xs leading-relaxed">
            {result === 'registered' && <p className="mb-2">Your GitHub App is ready. Install it on the repositories you want to use, then return here to sign in.</p>}
            {install}
          </div>}
          <button className="kf-btn-primary w-full" disabled={saving}
            onClick={() => void run(signIn, 'Could not start sign-in. Allow session storage and try again.')}>
            <Github size={17}/>{saving ? 'Opening GitHub…' : 'Sign in with GitHub'}
          </button>
        </> : status.setupAvailable ? <>
          <div className="rounded-xl bg-kf-warm-gray p-4 text-xs leading-relaxed text-kf-slate">
            <h3 className="font-medium text-sm text-kf-charcoal mb-1">One-time setup</h3>
            Register a private GitHub App, then install it on selected repositories. GitHub will ask for write access to contents, issues and pull requests.
          </div>
          <button className="kf-btn-primary w-full" disabled={saving}
            onClick={() => void run(registerApp, 'Could not start GitHub App setup. Please try again.')}>
            <Github size={17}/>{saving ? 'Opening GitHub…' : 'Set up GitHub sign-in'}<ExternalLink size={14}/>
          </button>
        </> : <p className="rounded-xl bg-kf-warm-gray p-3 text-kf-slate text-xs leading-relaxed">
          {status.appAvailable === undefined ? 'GitHub sign-in is unavailable. Refresh the connection and try again.' : 'Ask your administrator to enable GitHub sign-in, or connect with a personal token.'}
        </p>}
        <button className="kf-btn-secondary w-full" disabled={saving || !online} onClick={() => { setMode('pat'); setError(''); }}>
          <KeyRound size={15}/>Use a personal access token
        </button>
        </OtherMethods>
        {status.configured && <button className="w-full text-kf-error text-xs" disabled={saving}
          onClick={() => { setMode('disconnect'); setError(''); }}>Disconnect GitHub</button>}
      </div>}

      {mode === 'disconnect' && <div className="space-y-4 text-sm">
        <p>Disconnect {status.owner}/{status.repo} from Kanflow? This stops future synchronization.
          {status.authMethod === 'github_cli' && ' GitHub CLI will stay signed in.'}
          {status.authMethod === 'github_app' && ' The GitHub access token will also be revoked.'}</p>
        <button className="kf-btn-secondary w-full text-kf-error" disabled={saving} onClick={() => void run(async () => {
          await api.disconnectGithub(); await onChanged(); onClose();
        }, 'Could not disconnect GitHub. Try again.')}>{saving ? 'Disconnecting…' : 'Confirm disconnect'}</button>
      </div>}

      {(mode === 'pat' || mode === 'choose') && <form onSubmit={submit} className="space-y-4 text-sm">
        {mode === 'pat' ? <>
          <label className="block">Token
            <span className="relative block mt-1">
              <input className="kf-input text-sm pr-12" required autoComplete="off" type={visible ? 'text' : 'password'}
                placeholder="github_pat_…" value={token} onChange={event => setToken(event.target.value)}/>
              <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                aria-label={visible ? 'Hide token' : 'Show token'} onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={16}/> : <Eye size={16}/>}
              </button>
            </span>
          </label>
          <p className="text-xs text-kf-slate">Grant read and write access to Contents, Issues and Pull requests.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label>Owner<input className="kf-input text-sm mt-1" required value={owner} onChange={event => setOwner(event.target.value)}/></label>
            <label>Repository<input className="kf-input text-sm mt-1" required value={repo} onChange={event => setRepo(event.target.value)}/></label>
          </div>
          <label className="flex gap-2"><input type="checkbox" checked={ownerIsOrg} onChange={event => setOwnerIsOrg(event.target.checked)}/>Owner is an organization</label>
        </> : <>
          {cliLogin && <p className="text-xs text-kf-slate">Signed in as <strong className="text-kf-charcoal">@{cliLogin}</strong> via GitHub CLI</p>}
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-kf-slate"/>
            <input ref={searchInput} className="kf-input pl-9 pr-9 text-sm" aria-label="Search repositories" placeholder="Search by owner or repository"
              value={search} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
              onChange={e => { setSearch(e.target.value); setSelected(''); }}/>
            {search && <button type="button" aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2"
              onClick={() => { setSearch(''); setSelected(''); searchInput.current?.focus(); }}><X size={15}/></button>}
          </div>
          {matches.length > 0 && <fieldset className="relative min-w-0 w-full max-h-[min(32dvh,17rem)] overflow-y-auto custom-scrollbar rounded-xl border border-kf-divider-gray">
            <legend className="sr-only">Repository</legend>
            {matches.map(r => {
              const name = r.owner + '/' + r.repo;
              return <label key={name} className="relative flex min-w-0 items-center gap-2.5 px-3 py-3 cursor-pointer hover:bg-kf-warm-gray has-checked:bg-kf-baby-blue focus-within:ring-2 focus-within:ring-inset focus-within:ring-kf-slate">
                <input type="radio" aria-label={name + (r.private ? " · Private" : "")} name="repository" className="sr-only" checked={selected === name} value={name} onChange={() => setSelected(name)}/>
                {r.private ? <LockKeyhole size={14} className="shrink-0 text-kf-slate"/> : <BookMarked size={14} className="shrink-0 text-kf-slate"/>}
                <span className="min-w-0 truncate text-[13px]" title={name}><span className="text-kf-slate">{r.owner}/</span>{r.repo}</span>
                {selected === name && <Check size={16} className="ml-auto shrink-0"/>}
              </label>;
            })}
          </fieldset>}
          {loading && <p role="status" className="text-kf-slate">Loading repositories…</p>}
          {!loading && !!repositories.length && !matches.length && <p role="status">No matches in the loaded repositories.</p>}
          {!loading && !repositories.length && !error && <p className="text-kf-slate">No active repositories found. Check your repository access.</p>}
          {more && <button type="button" disabled={loading} className="underline" onClick={() => setPage(page + 1)}>Load more repositories</button>}
          {!cliLogin && install}
        </>}
        <details>
          <summary className="cursor-pointer text-xs text-kf-slate">GitHub Projects (optional)</summary>
          <label className="block mt-2">Project number<input type="number" min="1" className="kf-input mt-1 text-sm"
            value={projectNumber} onChange={event => setProjectNumber(event.target.value)}/></label>
        </details>
        {selected && mode === 'choose' && <p className="break-all font-medium">{selected}</p>}
        <p className="text-xs text-kf-slate leading-relaxed">
          {status.configured && 'This replaces the current connection for everyone. '}
          {cliLogin ? 'Only your local Kanflow login can use this connection. New tasks you create will open GitHub issues in this repository.' : 'This connection is shared across Kanflow. New tasks will open GitHub issues.'}
        </p>
        <button className="kf-btn-primary w-full" disabled={saving || (mode === 'choose' && !chosen)}>
          {saving ? 'Connecting…' : 'Connect repository'}
        </button>
      </form>}
      {error && <p role="alert" className="text-kf-error text-sm mt-4">{error}</p>}
    </dialog>
  );
}
