import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageNav } from '../components/ui';
import WorkspaceBrowser from '../components/WorkspaceBrowser';

// /workspace, or /workspace?artifact=<id> to open one item (links from chat references).
export default function Workspace() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const selectedId = params.get('artifact');

  return (
    <div className="min-h-screen bg-slate-50">
      <PageNav />
      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <header className="mb-5">
          <h1 className="text-2xl font-bold text-slate-900">Workspace</h1>
          <p className="mt-1 text-sm text-slate-600">
            Notes, quizzes, diagrams, and summaries saved from your chats and schedules, plus files you upload.
            Type @ in the chat to pin any of them as context; edits update the same item as a new version.
          </p>
        </header>
        <WorkspaceBrowser
          selectedId={selectedId}
          onSelect={(id) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('artifact', id); else n.delete('artifact'); return n; }, { replace: !id })}
          onOpenChat={(threadId) => navigate(`/dashboard?threadId=${encodeURIComponent(threadId)}`)}
        />
      </main>
    </div>
  );
}
