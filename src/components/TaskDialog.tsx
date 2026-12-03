import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { Category, Priority, Task, TaskInput, TaskStatus } from '../types';

interface Props {
  task: Task | null;
  initialStatus?: TaskStatus;
  categories: Category[];
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
  onCreateCategory: (name: string) => Promise<Category>;
}

export default function TaskDialog({ task, initialStatus = 'todo', categories, onClose, onSave, onCreateCategory }: Props) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? initialStatus);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [dueDate, setDueDate] = useState(task?.due_date ?? '');
  const [categoryId, setCategoryId] = useState(task?.category_id ?? '');
  const [tags, setTags] = useState(task?.tags.join(', ') ?? '');
  const [subtasks, setSubtasks] = useState(task?.subtasks.map((item) => ({ title: item.title, completed: item.completed })) ?? []);
  const [newSubtask, setNewSubtask] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [showCategory, setShowCategory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSave({
        title: title.trim(), description, status, priority, due_date: dueDate || null,
        category_id: categoryId || null,
        tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
        subtasks: subtasks.map((item) => ({ ...item, title: item.title.trim() })).filter((item) => item.title),
      });
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save this task.'); }
    finally { setBusy(false); }
  }

  async function addCategory() {
    if (!categoryName.trim()) return;
    try {
      const category = await onCreateCategory(categoryName.trim());
      setCategoryId(category.id);
      setCategoryName('');
      setShowCategory(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to create category.'); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="task-dialog-title" className="task-dialog">
        <header className="dialog-header"><div><span className="eyebrow">{task ? 'MAKE IT BETTER' : 'A NEW BEGINNING'}</span><h2 id="task-dialog-title">{task ? 'Edit task' : 'Create a task'}</h2></div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></header>
        {error && <div role="alert" className="inline-notice error-notice">{error}</div>}
        <form className="task-form" onSubmit={save}>
          <label>Task name<input autoFocus required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What needs to get done?" /></label>
          <label>Description<textarea rows={3} maxLength={5000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add a few helpful details…" /></label>
          <div className="form-grid">
            <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}><option value="todo">To do</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>
            <label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value as Priority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
            <label>Due date<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
            <label>Category<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">No category</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
          </div>
          <div className="category-create-row">{showCategory ? <><input aria-label="New category name" maxLength={40} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void addCategory(); } }} placeholder="Category name" /><button type="button" className="text-button" onClick={() => void addCategory()}>Add</button><button type="button" className="text-button muted-text" onClick={() => setShowCategory(false)}>Cancel</button></> : <button type="button" className="text-button" onClick={() => setShowCategory(true)}><Plus size={14} /> Add a category</button>}</div>
          <label>Tags<input maxLength={400} value={tags} onChange={(event) => setTags(event.target.value)} placeholder="Design, planning, personal (comma separated)" /></label>
          <div className="subtask-editor"><div className="subtask-title">Subtasks <span>{subtasks.length}</span></div>{subtasks.map((subtask, index) => <label className="subtask-input-row" key={`${index}-${subtask.title}`}><input type="checkbox" checked={subtask.completed} onChange={(event) => setSubtasks((items) => items.map((item, current) => current === index ? { ...item, completed: event.target.checked } : item))} /><input aria-label="Subtask name" maxLength={160} value={subtask.title} onChange={(event) => setSubtasks((items) => items.map((item, current) => current === index ? { ...item, title: event.target.value } : item))} /><button type="button" className="icon-button small-icon" aria-label="Remove subtask" onClick={() => setSubtasks((items) => items.filter((_, current) => current !== index))}><X size={15} /></button></label>)}<div className="add-subtask"><input value={newSubtask} maxLength={160} onChange={(event) => setNewSubtask(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (newSubtask.trim()) { setSubtasks((items) => [...items, { title: newSubtask.trim(), completed: false }]); setNewSubtask(''); } } }} placeholder="Add a subtask…" /><button type="button" aria-label="Add subtask" className="icon-button" onClick={() => { if (newSubtask.trim()) { setSubtasks((items) => [...items, { title: newSubtask.trim(), completed: false }]); setNewSubtask(''); } }}><Plus size={17} /></button></div></div>
          <footer className="dialog-footer"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : task ? 'Save changes' : 'Create task'}</button></footer>
        </form>
      </section>
    </div>
  );
}
