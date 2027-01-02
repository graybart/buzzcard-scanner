import * as React from 'react';
import { Button, Checkbox, FormDialog, snack } from '../../ui';
import { ApiError } from '../../lib/api';
import type { RosterImport, RosterPreview } from '../../lib/types';
import { api } from './shared';

const ENDPOINT = '/api/roster/import';

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <b className="label-l">{title}</b>
      {note && <span className="body-s muted">{note}</span>}
      <div className="import-list body-m">{children}</div>
    </div>
  );
}

/** Gets active members from the roster database, shows what would change, then saves it. */
export function ImportRoster() {
  const [open, setOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<RosterPreview | null>(null);
  const [remove, setRemove] = React.useState<Set<string>>(new Set());
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const show = (p: RosterPreview | null, text = '') => { setPreview(p); setRemove(new Set()); setNote(text); };
  const call = async (run: () => Promise<void>) => {
    setBusy(true);
    try { await run(); }
    catch (e) { show(null, e instanceof ApiError ? e.message : String(e)); }
    setBusy(false);
  };
  const start = () => { setOpen(true); show(null); void call(async () => show(await api<RosterPreview>(ENDPOINT))); };
  const save = () => call(async () => {
    if (!preview) return;
    const r = await api<RosterImport>(ENDPOINT, 'POST', { key: preview.key, remove: [...remove] });
    if ('preview' in r) return show(r.preview, 'Something changed since you opened this, so nothing was saved. Check the new list.');
    setOpen(false);
    snack(`Added ${r.added}, updated ${r.updated}, removed ${r.removed}. The roster now has ${r.total}.`);
  });
  const toggle = (uid: string) => setRemove(old => { const next = new Set(old); if (!next.delete(uid)) next.add(uid); return next; });

  const p = preview;
  const all = !!p && p.missing.length > 0 && remove.size === p.missing.length;
  const nothing = !p || p.add.length + p.change.length + remove.size === 0;
  return (
    <>
      <Button variant="filled" icon="groups" className="import-btn" onClick={start}>Import active members from roster database</Button>
      <FormDialog open={open} onOpenChange={setOpen} title="Import active members" submitLabel="Import" onSubmit={save} busy={busy || nothing}>
        <span className="body-m muted">Nothing is saved until you click Import. Past check-ins never change.</span>
        {note && <b role="status" className="body-m">{note}</b>}
        {busy && !p && <span className="body-m">Getting the member list…</span>}
        {p && <>
          {p.add.length + p.change.length === 0 && <span className="body-m">No one to add or update.</span>}
          {p.add.length > 0 && <Group title={`Add ${p.add.length}`}>
            {p.add.map((m, i) => <div key={i}>{m.name} <span className="muted num">•••••{m.last4}</span></div>)}
          </Group>}
          {p.change.length > 0 && <Group title={`Update ${p.change.length}`}>
            {p.change.map(m => <div key={m.uid}>{m.name} <span className="muted">becomes</span> {m.newName}</div>)}
          </Group>}
          {p.missing.length > 0 && <Group title={`Not active in the roster database (${p.missing.length})`}
            note="Tick anyone to take off this roster. Their past check-ins are kept.">
            <Checkbox checked={all} onChange={v => setRemove(new Set(v ? p.missing.map(m => m.uid) : []))}><b>Everyone listed</b></Checkbox>
            {p.missing.map(m => <Checkbox key={m.uid} checked={remove.has(m.uid)} onChange={() => toggle(m.uid)}>{m.name}</Checkbox>)}
          </Group>}
          {p.noId.length > 0 && <Group title={`Left out: no ID number (${p.noId.length})`}
            note="Add their ID in the roster database, then import again.">
            {p.noId.map((name, i) => <div key={i}>{name}</div>)}
          </Group>}
          {p.unchanged > 0 && <span className="body-s muted">{p.unchanged} already up to date.</span>}
        </>}
      </FormDialog>
    </>
  );
}
