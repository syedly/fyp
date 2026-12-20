import { AlignLeft, CodeXml, FileText, Image, ListChecks, Paperclip } from 'lucide-react';
import { ACCESS_LABELS, SOURCE_LABELS, TYPE_LABELS, TYPE_STYLES } from '../lib/workspace';

const TYPE_ICONS = {
  note: FileText, summary: AlignLeft, quiz: ListChecks, diagram: Image, code: CodeXml, file: Paperclip,
};

export function ArtifactTypeIcon({ type, size = 16, className = '' }) {
  const Icon = TYPE_ICONS[type] || FileText;
  return <Icon size={size} className={className} aria-hidden="true" />;
}

// Type, version, and (optionally) source of a Workspace item.
export function ArtifactBadges({ artifact, showSource = true }) {
  return (
    <span className="flex flex-wrap items-center gap-1 text-[11px] font-medium">
      <span className={`rounded-full px-2 py-0.5 ${TYPE_STYLES[artifact.type] || TYPE_STYLES.note}`}>
        {TYPE_LABELS[artifact.type] || 'Item'}
      </span>
      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700" title={`Version ${artifact.version}`}>
        v{artifact.version}
      </span>
      {artifact.access && artifact.access !== 'owner' ? (
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700" title={artifact.owner ? `Shared by ${artifact.owner.name}` : 'Shared with you'}>
          Shared · {ACCESS_LABELS[artifact.access]}
        </span>
      ) : showSource && artifact.source && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{SOURCE_LABELS[artifact.source]}</span>
      )}
      {artifact.access === 'owner' && artifact.sharedWith?.length > 0 && (
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Shared with {artifact.sharedWith.length}</span>
      )}
    </span>
  );
}
