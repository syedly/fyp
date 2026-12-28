/**
 * Student blog: write plain-text posts and publish them. Published posts appear on the student's AI Site Studio
 * website as verified data (after "Sync LMS data" and an administrator's approval).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, PenLine, Plus, Trash2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as studio from '../lib/siteStudio';

const EMPTY = { id: null, title: '', body: '', status: 'draft' };

export default function MyBlogPage() {
  const [posts, setPosts] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      setPosts((await studio.listMyPosts()).posts);
      setError('');
    } catch (err) {
      setError(err.code === 'SITES_DISABLED' ? 'The blog is part of student websites, which are not turned on yet.' : friendlyError(err));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(status) {
    if (!editing.title.trim() || !editing.body.trim()) {
      setError('Add a title and some text first.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const data = { title: editing.title, body: editing.body, status };
      const { post } = editing.id ? await studio.updatePost(editing.id, data) : await studio.createPost(data);
      setEditing(null);
      setNotice(post.status === 'published'
        ? 'Published. Sync LMS data in the AI Site Studio to put it on your site.'
        : 'Saved as a draft. Only published posts can appear on your site.');
      await load();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(post) {
    if (!window.confirm(`Delete "${post.title}"? This cannot be undone.`)) return;
    try {
      await studio.deletePost(post.id);
      setNotice('Post deleted.');
      await load();
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  return (
    <AppShell
      kicker="Learning"
      title="My Blog"
      subtitle="Write about what you are learning. Published posts can appear on your personal website."
      actions={<Link to="/studio" className="tdash-btn-ghost inline-flex items-center gap-1"><Globe className="h-4 w-4" /> AI Site Studio</Link>}
      primaryAction={!editing && <button type="button" className="tdash-btn-primary inline-flex items-center gap-1" onClick={() => { setEditing({ ...EMPTY }); setNotice(''); }}><Plus className="h-4 w-4" /> New post</button>}
    >
      <div className="space-y-4">
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
        <ErrorState message={error} />

        {editing && (
          <form className="feham-card space-y-3 p-4" onSubmit={(event) => { event.preventDefault(); save(editing.status === 'published' ? 'published' : 'draft'); }}>
            <label className="block text-sm font-semibold text-[#14332f]" htmlFor="post-title">Title</label>
            <input id="post-title" value={editing.title} maxLength={150} onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200" />
            <label className="block text-sm font-semibold text-[#14332f]" htmlFor="post-body">Post</label>
            <textarea id="post-body" rows={12} value={editing.body} maxLength={20000} onChange={(e) => setEditing({ ...editing, body: e.target.value })}
              placeholder="Plain text. Leave a blank line between paragraphs."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-relaxed focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">{editing.body.length}/20,000</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="tdash-btn-ghost" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
                <button type="button" className="tdash-btn-ghost" disabled={saving} onClick={() => save('draft')}>{editing.status === 'published' ? 'Unpublish' : 'Save draft'}</button>
                <button type="button" className="tdash-btn-primary" disabled={saving} onClick={() => save('published')}>{saving ? 'Saving…' : editing.status === 'published' ? 'Save' : 'Publish'}</button>
              </div>
            </div>
          </form>
        )}

        {!posts && !error && <LoadingState />}
        {posts && !posts.length && !editing && (
          <EmptyState title="No posts yet" action={<button type="button" className="tdash-btn-primary" onClick={() => setEditing({ ...EMPTY })}>Write your first post</button>}>
            Share what you learned this week, a project, or how you prepared for a quiz.
          </EmptyState>
        )}
        {posts?.length > 0 && (
          <ul className="space-y-3">
            {posts.map((post) => (
              <li key={post.id} className="feham-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#14332f]">{post.title}</h3>
                    <p className="text-xs text-slate-500">
                      {post.status === 'published' ? `Published ${new Date(post.publishedAt).toLocaleDateString()}` : 'Draft'} · updated {new Date(post.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="tdash-btn-ghost inline-flex items-center gap-1" onClick={() => { setEditing({ ...post }); setNotice(''); }}><PenLine className="h-4 w-4" /> Edit</button>
                    <button type="button" className="tdash-btn-danger inline-flex items-center gap-1" onClick={() => remove(post)} aria-label={`Delete ${post.title}`}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">{post.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
