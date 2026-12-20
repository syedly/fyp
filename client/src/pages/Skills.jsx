import React, { useEffect, useState } from 'react';
import { BookOpen, Loader2, Pencil, Plus, Sparkles, Trash2, WandSparkles, X } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ErrorState, PageNav } from '../components/ui';

const EMPTY_FORM = {
  name: '',
  description: '',
  instructions: '',
  action: 'none',
};

const ACTION_LABELS = {
  none: 'Chat-only workflow',
  create_quiz: 'Quiz Builder',
  get_my_learning_data: 'My EduPulse Data',
  build_study_plan: 'Study Plan Builder',
  create_lesson_plan: 'Lesson Plan Maker',
};

export default function Skills() {
  const { user } = useAuth();
  const [builtInSkills, setBuiltInSkills] = useState([]);
  const [customSkills, setCustomSkills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingSkillId, setEditingSkillId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadSkills() {
    setError('');
    try {
      const result = await apiJSON('/skills');
      setBuiltInSkills((result.builtInSkills || []).filter((skill) => skill.audience?.includes(user?.role)));
      setCustomSkills(result.customSkills || []);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSkills();
  }, []);

  async function toggleBuiltIn(skill) {
    setBusy(skill.id);
    setError('');
    setNotice('');
    try {
      await apiJSON(`/skills/builtins/${encodeURIComponent(skill.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !skill.enabled }),
      });
      setBuiltInSkills((current) => current.map((item) =>
        item.id === skill.id ? { ...item, enabled: !item.enabled } : item,
      ));
      setNotice(`${skill.name} ${skill.enabled ? 'disabled' : 'enabled'}.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  async function createCustomSkill(event) {
    event.preventDefault();
    setBusy('create');
    setError('');
    setNotice('');
    try {
      const { skill } = await apiJSON(
        editingSkillId ? `/skills/custom/${encodeURIComponent(editingSkillId)}` : '/skills/custom',
        {
        method: editingSkillId ? 'PATCH' : 'POST',
        body: JSON.stringify(form),
        },
      );
      setCustomSkills((current) => editingSkillId
        ? current.map((item) => item.id === skill.id ? skill : item)
        : [skill, ...current]);
      setForm(EMPTY_FORM);
      setShowForm(false);
      setEditingSkillId('');
      setNotice(editingSkillId ? `${skill.name} updated.` : `${skill.name} added to your skills.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  function editCustomSkill(skill) {
    setForm({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      action: skill.action,
    });
    setEditingSkillId(skill.id);
    setShowForm(true);
    setError('');
  }

  function closeForm() {
    setShowForm(false);
    setEditingSkillId('');
    setForm(EMPTY_FORM);
    setError('');
  }

  function openCreateForm() {
    setShowForm(true);
    setEditingSkillId('');
    setForm(EMPTY_FORM);
    setError('');
  }

  async function toggleCustomSkill(skill) {
    setBusy(skill.id);
    setError('');
    setNotice('');
    try {
      const { skill: updated } = await apiJSON(`/skills/custom/${encodeURIComponent(skill.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !skill.enabled }),
      });
      setCustomSkills((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(`${skill.name} ${updated.enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  async function deleteCustomSkill(skill) {
    if (!window.confirm(`Remove "${skill.name}" from your skills?`)) return;
    setBusy(skill.id);
    setError('');
    setNotice('');
    try {
      await apiJSON(`/skills/custom/${encodeURIComponent(skill.id)}`, { method: 'DELETE' });
      setCustomSkills((current) => current.filter((item) => item.id !== skill.id));
      setNotice(`${skill.name} removed.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav>
        <span className="text-sm text-gray-500">Skills</span>
      </PageNav>
      <main className="mx-auto max-w-5xl p-4 sm:p-6">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
              <Sparkles className="h-6 w-6 text-indigo-600" /> AI Skills
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Choose what your EduPulse assistant can do. Enabled skills are available while chatting.
            </p>
          </div>
        </div>

        <ErrorState message={error} onRetry={loadSkills} />
        {notice && <p role="status" className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>}

        <section>
          <h2 className="mb-3 text-lg font-semibold text-slate-900">Built-in skills</h2>
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading skills…</p>
          ) : builtInSkills.length === 0 ? (
            <p className="rounded-xl border bg-white p-5 text-sm text-slate-500">No built-in skills are available for this account.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {builtInSkills.map((skill) => (
                <article key={skill.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex gap-3">
                      <span className="rounded-lg bg-indigo-50 p-2 text-indigo-600"><BookOpen className="h-5 w-5" /></span>
                      <div>
                        <h3 className="font-semibold text-slate-900">{skill.name}</h3>
                        <p className="mt-1 text-xs font-medium text-indigo-700">{skill.category}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => toggleBuiltIn(skill)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
                        skill.enabled ? 'border border-slate-300 text-slate-700 hover:bg-slate-50' : 'bg-indigo-600 text-white hover:bg-indigo-700'
                      }`}
                    >
                      {busy === skill.id ? 'Saving…' : skill.enabled ? 'Added' : 'Add skill'}
                    </button>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-600">{skill.description}</p>
                  <p className="mt-2 text-xs text-slate-400">{skill.enabled ? 'Available in chat' : 'Disabled for chat'}</p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-9">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Custom skills</h2>
              <p className="text-sm text-slate-600">Create up to 20 private, reusable instructions for the assistant.</p>
            </div>
            <button
              type="button"
              onClick={() => (showForm ? closeForm() : openCreateForm())}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {showForm ? 'Close form' : 'Create custom skill'}
            </button>
          </div>

          <div className="mb-4 flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-sm text-indigo-900">
            <WandSparkles className="mt-0.5 h-4 w-4 shrink-0" />
            <p>You can also ask the chat assistant, “Create a skill that helps me review vocabulary,” and it can save one here for you.</p>
          </div>

          {showForm && (
            <form onSubmit={createCustomSkill} className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                Skill name
                <input required minLength={2} maxLength={60} value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  className="rounded-lg border px-3 py-2 font-normal" placeholder="e.g. Vocabulary Review" />
              </label>
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                Description
                <input required minLength={5} maxLength={240} value={form.description}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                  className="rounded-lg border px-3 py-2 font-normal" placeholder="What should this skill help with?" />
              </label>
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                Instructions
                <textarea required minLength={20} maxLength={2000} rows={5} value={form.instructions}
                  onChange={(event) => setForm({ ...form, instructions: event.target.value })}
                  className="rounded-lg border px-3 py-2 font-normal"
                  placeholder="Describe the steps the assistant should follow. Skills are instructions only; they do not run code." />
              </label>
              <label className="grid gap-1 text-sm font-medium text-slate-700">
                EduPulse capability
                <select value={form.action} onChange={(event) => setForm({ ...form, action: event.target.value })}
                  className="rounded-lg border bg-white px-3 py-2 font-normal">
                  {Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <div>
                <button type="submit" disabled={busy === 'create'}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                  {busy === 'create' && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editingSkillId ? 'Update skill' : 'Save skill'}
                </button>
                {editingSkillId && (
                  <button type="button" onClick={closeForm} className="ml-2 rounded-lg border px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}

          {loading ? null : customSkills.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              No custom skills yet. Create one here or ask the assistant to make one in chat.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {customSkills.map((skill) => (
                <article key={skill.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">{skill.name}</h3>
                      <p className="mt-1 text-sm text-slate-600">{skill.description}</p>
                    </div>
                    <button type="button" disabled={Boolean(busy)} onClick={() => deleteCustomSkill(skill)}
                      aria-label={`Delete ${skill.name}`} title="Delete skill"
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <details className="mt-3 text-sm text-slate-600">
                    <summary className="cursor-pointer text-xs font-medium text-indigo-700">View instructions</summary>
                    <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs leading-5">{skill.instructions}</p>
                  </details>
                  <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
                    <span className="text-xs text-slate-500">{ACTION_LABELS[skill.action] || ACTION_LABELS.none}</span>
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={Boolean(busy)} onClick={() => editCustomSkill(skill)}
                        aria-label={`Edit ${skill.name}`} title="Edit skill"
                        className="rounded-lg p-2 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" disabled={Boolean(busy)} onClick={() => toggleCustomSkill(skill)}
                        className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
                          skill.enabled ? 'border border-slate-300 text-slate-700 hover:bg-slate-50' : 'bg-indigo-600 text-white hover:bg-indigo-700'
                        }`}>
                        {busy === skill.id ? 'Saving…' : skill.enabled ? 'Enabled' : 'Enable'}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
