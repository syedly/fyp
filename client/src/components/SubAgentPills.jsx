// Sub-agents a reply started: a pill per run with its live status, and an inspector showing its
// instruction, steps (thinking summaries, tools, output), result, and the Workspace items it made.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle, Brain, Check, Clock, FileText, Loader2, Workflow, Wrench, X,
} from 'lucide-react';
import {
  ACTIVE_STATUSES, STATUS_LABELS, useSubAgentRun,
} from '../lib/subagents';
import { listArtifacts, timeAgo } from '../lib/workspace';
import MarkdownPreview from './MarkdownPreview';
import { ArtifactTypeIcon } from './WorkspaceBadges';

const STATUS_STYLES = {
  queued: 'border-slate-300 bg-white text-slate-600',
  running: 'border-indigo-300 bg-indigo-50 text-indigo-800',
  completed: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  failed: 'border-red-300 bg-red-50 text-red-700',
};

function StatusIcon({ status, size = 13 }) {
  if (status === 'running') return <Loader2 size={size} className="animate-spin" aria-hidden="true" />;
  if (status === 'completed') return <Check size={size} aria-hidden="true" />;
  if (status === 'failed') return <AlertTriangle size={size} aria-hidden="true" />;
  return <Clock size={size} aria-hidden="true" />;
}

function SubAgentPill({ subagent, onOpen, onStatus }) {
  // Runs whose final status is known are not read again.
  const { run } = useSubAgentRun(subagent.id, { enabled: ACTIVE_STATUSES.has(subagent.status) });
  const status = run?.status || subagent.status;

  useEffect(() => {
    if (run && run.status !== subagent.status) onStatus?.(subagent.id, run.status);
  }, [run, subagent.id, subagent.status, onStatus]);

  return (
    <button
      type="button"
      onClick={() => onOpen(subagent.id)}
      className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium shadow-sm hover:shadow ${STATUS_STYLES[status] || STATUS_STYLES.queued}`}
      title={`${subagent.role}: ${subagent.title} (${STATUS_LABELS[status]}). Open to see its steps.`}
    >
      <StatusIcon status={status} />
      <span className="shrink-0 opacity-80">{subagent.role}</span>
      <span className="max-w-40 truncate">{subagent.title}</span>
      <span className="shrink-0 opacity-70">· {STATUS_LABELS[status]}</span>
    </button>
  );
}

export function SubAgentPills({ subagents, onOpen, onStatus }) {
  if (!subagents?.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Sub-agents">
      {subagents.map((subagent) => (
        <SubAgentPill key={subagent.id} subagent={subagent} onOpen={onOpen} onStatus={onStatus} />
      ))}
    </div>
  );
}

const STEP_ICONS = { thought: Brain, tool: Wrench, output: FileText };
const STEP_LABELS = { thought: 'Thinking', tool: 'Tool', output: 'Output' };

export function SubAgentInspector({ runId, onClose, onOpenArtifact }) {
  const { run, error } = useSubAgentRun(runId);
  const [artifacts, setArtifacts] = useState([]);
  const artifactKey = (run?.artifactIds || []).join(',');

  useEffect(() => {
    if (!artifactKey) return undefined;
    let active = true;
    listArtifacts({ ids: artifactKey.split(','), scope: 'all' })
      .then((items) => { if (active) setArtifacts(items); })
      .catch(() => {});
    return () => { active = false; };
  }, [artifactKey]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !document.querySelector('#artifact-preview-title')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const status = run?.status || 'queued';
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="subagent-inspector-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
          <Workflow size={20} className="mt-1 shrink-0 text-indigo-600" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="subagent-inspector-title" className="break-words text-lg font-semibold text-slate-900">
              {run ? run.title : 'Sub-agent'}
            </h2>
            {run && (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${STATUS_STYLES[status]}`}>
                  <StatusIcon status={status} size={12} /> {STATUS_LABELS[status]}
                </span>
                <span>{run.role}</span>
                <span>Started {timeAgo(run.createdAt)}</span>
                {!ACTIVE_STATUSES.has(status) && <span>Finished {timeAgo(run.updatedAt)}</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close sub-agent details">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {!run && !error && (
            <p className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading…</p>
          )}
          {run && (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Instruction</h3>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{run.instruction}</p>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Steps</h3>
                {run.steps?.length ? (
                  <ol className="mt-2 space-y-2">
                    {run.steps.map((step, index) => {
                      const Icon = STEP_ICONS[step.kind] || Wrench;
                      return (
                        <li key={`${step.ts}-${index}`} className="flex gap-2 text-sm">
                          <Icon size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-medium text-slate-400">
                              {STEP_LABELS[step.kind]} · {new Date(step.ts).toLocaleTimeString()}
                            </p>
                            <p className="whitespace-pre-wrap break-words text-slate-700">{step.text}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="mt-1 text-sm text-slate-500">Waiting to start…</p>
                )}
                {ACTIVE_STATUSES.has(status) && (
                  <p className="mt-2 flex items-center gap-2 text-xs text-indigo-700">
                    <Loader2 size={12} className="animate-spin" /> Working… this updates by itself.
                  </p>
                )}
              </div>

              {run.status === 'completed' && run.resultSummary && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Result</h3>
                  <div className="mt-1 rounded-lg border border-slate-200 p-3">
                    <MarkdownPreview content={run.resultSummary} compact />
                  </div>
                </div>
              )}
              {run.status === 'failed' && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{run.error || 'The sub-agent could not finish.'}</p>
              )}

              {artifacts.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Workspace items</h3>
                  <ul className="mt-2 space-y-1">
                    {artifacts.map((artifact) => (
                      <li key={artifact._id}>
                        <button
                          type="button"
                          onClick={() => onOpenArtifact(String(artifact._id))}
                          className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-indigo-300"
                        >
                          <ArtifactTypeIcon type={artifact.type} className="shrink-0 text-slate-500" />
                          <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{artifact.title}</span>
                          <span className="shrink-0 text-xs text-slate-500">v{artifact.version}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
