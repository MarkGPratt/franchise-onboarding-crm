import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileCheck, Download, Link2, Upload, History, Loader2, AlertCircle, FileText, Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

const BUCKET = 'admin-final-documents';

type DocKey = 'master' | 'drain' | 'electro' | 'aircon';
type FileType = 'docx' | 'pdf';

interface FinalDoc {
  id: string;
  doc_key: DocKey;
  file_type: FileType;
  version_label: string;
  file_name: string;
  file_path: string;
  size_bytes: number | null;
  notes: string | null;
  is_current: boolean;
  uploaded_by: string | null;
  uploaded_at: string;
}

const DOCS: { key: DocKey; title: string; blurb: string }[] = [
  { key: 'master', title: 'Master Franchise Agreement', blurb: 'The main agreement signed by every franchisee.' },
  { key: 'drain', title: 'Division Annexure: The Drain Surgeon', blurb: 'Drain division terms, fees and operating rules.' },
  { key: 'electro', title: 'Division Annexure: The Electro Surgeon', blurb: 'Electro division terms, fees and operating rules.' },
  { key: 'aircon', title: 'Division Annexure: The Aircon Surgeon', blurb: 'Aircon division terms, fees and operating rules.' },
];

const TYPES: { type: FileType; label: string; accept: string }[] = [
  { type: 'docx', label: 'Word', accept: '.docx' },
  { type: 'pdf', label: 'PDF', accept: '.pdf,application/pdf' },
];

const fmtSize = (b: number | null) => {
  if (!b) return '';
  return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
};
const fmtDate = (s: string) => new Date(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });

const FinalDocumentsPage: React.FC = () => {
  const { user } = useAuth();
  const [rows, setRows] = useState<FinalDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [pending, setPending] = useState<{ key: DocKey; type: FileType } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isAdmin = user?.role === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase
      .from('final_documents')
      .select('*')
      .order('uploaded_at', { ascending: false });
    if (e) setError(e.message);
    else setRows((data || []) as FinalDoc[]);
    setLoading(false);
  }, []);

  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-8 text-center text-gray-600">
        <Lock className="h-8 w-8 mx-auto mb-2 text-gray-400" />
        This section is for administrators only.
      </div>
    );
  }

  const current = (key: DocKey, type: FileType) =>
    rows.find(r => r.doc_key === key && r.file_type === type && r.is_current);
  const history = (key: DocKey, type: FileType) =>
    rows.filter(r => r.doc_key === key && r.file_type === type);

  const signed = async (path: string, seconds: number, download?: string) => {
    const { data, error: e } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, seconds, download ? { download } : undefined);
    if (e || !data?.signedUrl) throw new Error(e?.message || 'Could not create link');
    return data.signedUrl;
  };

  const download = async (r: FinalDoc) => {
    setError(null);
    try {
      const url = await signed(r.file_path, 120, r.file_name);
      window.open(url, '_blank');
    } catch (e: any) { setError(e.message); }
  };

  const copyLink = async (r: FinalDoc) => {
    setError(null);
    try {
      const url = await signed(r.file_path, 60 * 60 * 24 * 7, r.file_name);
      await navigator.clipboard.writeText(url);
      setNotice(`Share link for "${r.file_name}" copied. It works for 7 days, then expires.`);
      setTimeout(() => setNotice(null), 6000);
    } catch (e: any) { setError(e.message); }
  };

  const startUpload = (key: DocKey, type: FileType) => {
    setPending({ key, type });
    fileRef.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !pending) return;
    const { key, type } = pending;
    setPending(null);
    setError(null);
    if (!file.name.toLowerCase().endsWith('.' + type)) {
      setError(`Please choose a .${type} file for this slot.`);
      return;
    }
    const label = window.prompt('Version label (e.g. "Final 10 Dec 2026" or "Draft 6")', `Final ${new Date().toLocaleDateString('en-ZA')}`);
    if (!label) return;
    const slotId = `${key}-${type}`;
    setBusy(slotId);
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${key}/${type}/${Date.now()}_${safe}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
      if (up.error) throw new Error(up.error.message);
      const prev = current(key, type);
      if (prev) {
        const { error: pe } = await supabase.from('final_documents').update({ is_current: false }).eq('id', prev.id);
        if (pe) throw new Error(pe.message);
      }
      const { error: ie } = await supabase.from('final_documents').insert({
        doc_key: key, file_type: type, version_label: label, file_name: file.name,
        file_path: path, size_bytes: file.size, is_current: true,
        uploaded_by: user?.email || user?.name || null,
      });
      if (ie) throw new Error(ie.message);
      await load();
      setNotice('New version saved. The previous version is kept in the history.');
      setTimeout(() => setNotice(null), 6000);
    } catch (err: any) { setError(err.message); }
    setBusy(null);
  };

  const restore = async (r: FinalDoc) => {
    setError(null);
    try {
      const prev = current(r.doc_key, r.file_type);
      if (prev && prev.id !== r.id) {
        await supabase.from('final_documents').update({ is_current: false }).eq('id', prev.id);
      }
      const { error: e } = await supabase.from('final_documents').update({ is_current: true }).eq('id', r.id);
      if (e) throw new Error(e.message);
      await load();
    } catch (err: any) { setError(err.message); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-3">
          <FileCheck className="h-8 w-8 text-[#C41E3A]" /> Final Documents
        </h1>
        <p className="text-gray-500 mt-1 flex items-center gap-1.5">
          <Lock className="h-4 w-4" /> Admin only. The final Word and PDF versions of the franchise agreement and annexures.
          Download to edit, then upload the new version here; old versions are kept.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm flex gap-2">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {notice && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm">{notice}</div>
      )}

      <input ref={fileRef} type="file" className="hidden" accept={pending ? TYPES.find(t => t.type === pending.type)?.accept : undefined} onChange={onFile} />

      {loading ? (
        <div className="flex items-center gap-2 text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-4">
          {DOCS.map(d => (
            <div key={d.key} className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div className="flex gap-3">
                <div className="h-10 w-10 rounded-lg bg-red-50 text-[#C41E3A] flex items-center justify-center shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-gray-900">{d.title}</div>
                  <div className="text-sm text-gray-500">{d.blurb}</div>
                </div>
              </div>

              {TYPES.map(t => {
                const cur = current(d.key, t.type);
                const slot = `${d.key}-${t.type}`;
                const hist = history(d.key, t.type);
                return (
                  <div key={t.type} className="border border-gray-100 rounded-lg p-3 bg-gray-50/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold uppercase tracking-wide text-gray-500">{t.label}</div>
                        {cur ? (
                          <div className="text-sm text-gray-800 truncate">
                            {cur.version_label} <span className="text-gray-400">· {fmtDate(cur.uploaded_at)} · {fmtSize(cur.size_bytes)}</span>
                          </div>
                        ) : (
                          <div className="text-sm text-gray-400">Not uploaded yet</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cur && (
                          <>
                            <button onClick={() => download(cur)} className="px-2.5 py-1.5 text-sm rounded-md border border-gray-200 bg-white hover:bg-gray-50 flex items-center gap-1"><Download className="h-3.5 w-3.5" /> Download</button>
                            <button onClick={() => copyLink(cur)} className="px-2.5 py-1.5 text-sm rounded-md border border-gray-200 bg-white hover:bg-gray-50 flex items-center gap-1"><Link2 className="h-3.5 w-3.5" /> Share link</button>
                          </>
                        )}
                        <button disabled={busy === slot} onClick={() => startUpload(d.key, t.type)} className="px-2.5 py-1.5 text-sm rounded-md bg-[#C41E3A] hover:bg-[#a01830] text-white flex items-center gap-1 disabled:opacity-60">
                          {busy === slot ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          {cur ? 'New version' : 'Upload'}
                        </button>
                        {hist.length > 1 && (
                          <button onClick={() => setHistoryOpen(historyOpen === slot ? null : slot)} className="px-2 py-1.5 text-sm rounded-md border border-gray-200 bg-white hover:bg-gray-50" title="Version history"><History className="h-3.5 w-3.5" /></button>
                        )}
                      </div>
                    </div>
                    {historyOpen === slot && (
                      <ul className="mt-3 divide-y divide-gray-100 text-sm">
                        {hist.map(h => (
                          <li key={h.id} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="truncate">{h.version_label} <span className="text-gray-400">· {fmtDate(h.uploaded_at)}{h.is_current ? ' · current' : ''}</span></span>
                            <span className="flex gap-2 shrink-0">
                              <button onClick={() => download(h)} className="text-[#C41E3A] hover:underline">Download</button>
                              {!h.is_current && <button onClick={() => restore(h)} className="text-gray-600 hover:underline">Make current</button>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FinalDocumentsPage;
