import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDown, ArrowDownUp, ArrowRight, Bell, CalendarDays, Check, CheckCheck, ChevronDown, ChevronLeft,
  ChevronRight, Circle, CircleCheck, Clock3, Command, LayoutDashboard, LayoutGrid, ListFilter, LoaderCircle,
  LogOut, Menu, MoreHorizontal, Plus, Search, Settings2, SlidersHorizontal, Sparkles, Sun, Moon, Trash2,
  TrendingUp, X,
} from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { useTheme } from './context/ThemeContext';
import { useTasks } from './hooks/useTasks';
import { api } from './services/api';
import { formatDate, isOverdue, localDateString } from './lib/date';
import { isSupabaseConfigured } from './lib/supabase';
import type { Category, Task, TaskInput, TaskStatus } from './types';
import AuthPage from './components/AuthPage';
import TaskDialog from './components/TaskDialog';

type View = 'dashboard' | 'tasks' | 'board' | 'calendar' | 'settings';
const viewPaths: Record<View, string> = { dashboard: '/app/dashboard', tasks: '/app/tasks', board: '/app/board', calendar: '/app/calendar', settings: '/app/settings' };
const viewLabels: Record<View, string> = { dashboard: 'Overview', tasks: 'My tasks', board: 'Board', calendar: 'Calendar', settings: 'Settings' };

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="full-loading"><LoaderCircle className="spin" size={24} /><span>Getting things ready…</span></div>;
  return user ? <>{children}</> : <Navigate to="/login" replace />;
}

function Layout() {
  const { user, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState('');
  const [dialogTask, setDialogTask] = useState<Task | null | undefined>(undefined);
  const [dialogStatus, setDialogStatus] = useState<TaskStatus>('todo');
  const [profile, setProfile] = useState({ display_name: '', notifications: { email: true, reminders: true } });
  const [savingProfile, setSavingProfile] = useState(false);
  const { tasks, categories, activities, loading, error, createTask, updateTask, removeTask, createCategory } = useTasks();
  const view = (Object.keys(viewPaths) as View[]).find((key) => location.pathname === viewPaths[key]) ?? 'dashboard';
  const metadataName = user?.user_metadata.display_name;
  const userName: string = profile.display_name || (typeof metadataName === 'string' ? metadataName : '') || user?.email?.split('@')[0] || 'there';
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void api<{ display_name: string; theme: 'light' | 'dark'; notifications: { email: boolean; reminders: boolean } }>('/profile')
      .then((data) => {
        setProfile({ display_name: data.display_name, notifications: data.notifications });
        if (data.theme === 'light' || data.theme === 'dark') setTheme(data.theme);
      }).catch((reason: unknown) => setToast(reason instanceof Error ? reason.message : 'Could not load your profile.'));
  }, [setTheme]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const openTask = (event: Event) => {
      const detail = (event as CustomEvent<TaskStatus>).detail;
      setDialogStatus(detail);
      setDialogTask(null);
    };
    window.addEventListener('taskflow:new-task', openTask);
    return () => window.removeEventListener('taskflow:new-task', openTask);
  }, []);

  const today = localDateString();
  const counts = useMemo(() => ({
    total: tasks.length,
    completed: tasks.filter((task) => task.status === 'completed').length,
    pending: tasks.filter((task) => task.status === 'todo').length,
    inProgress: tasks.filter((task) => task.status === 'in_progress').length,
    overdue: tasks.filter((task) => isOverdue(task.due_date, task.status)).length,
    today: tasks.filter((task) => task.due_date === today && task.status !== 'completed').length,
  }), [tasks, today]);
  const completionRate = counts.total ? Math.round((counts.completed / counts.total) * 100) : 0;
  const upcoming = tasks.filter((task) => task.due_date && task.due_date >= today && task.status !== 'completed').sort((a, b) => a.due_date!.localeCompare(b.due_date!)).slice(0, 4);

  async function saveTask(input: TaskInput) {
    if (dialogTask) await updateTask(dialogTask.id, input);
    else await createTask(input);
    setDialogTask(undefined);
    setToast(dialogTask ? 'Your changes are saved.' : 'Your new task is ready.');
  }
  async function changeStatus(task: Task, status: TaskStatus) {
    try { await updateTask(task.id, { ...task, status, subtasks: task.subtasks.map(({ title, completed }) => ({ title, completed })) }); }
    catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not update task status.'); }
  }
  async function deleteTask(task: Task) {
    if (!window.confirm(`Delete “${task.title}”? This can’t be undone.`)) return;
    try { await removeTask(task.id); setToast('Task deleted.'); }
    catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not delete the task.'); }
  }
  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setSavingProfile(true);
    try {
      const saved = await api<typeof profile & { theme: 'light' | 'dark' }>('/profile', {
        method: 'PATCH', body: JSON.stringify({ display_name: profile.display_name, theme, notifications: profile.notifications }),
      });
      setProfile({ display_name: saved.display_name, notifications: saved.notifications });
      setToast('Your preferences are saved.');
    } catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not save your settings.'); }
    finally { setSavingProfile(false); }
  }

  const navItems: Array<{ key: View; icon: typeof LayoutDashboard }> = [
    { key: 'dashboard', icon: LayoutDashboard }, { key: 'tasks', icon: CheckCheck },
    { key: 'board', icon: LayoutGrid }, { key: 'calendar', icon: CalendarDays },
  ];

  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <Link to={viewPaths.dashboard} className="brand"><span className="brand-mark"><Layers3Icon /></span>taskflow<span className="brand-dot">.</span></Link>
        <div className="workspace-switch"><span className="workspace-avatar">S</span><span className="workspace-copy"><strong>My workspace</strong><small>Personal plan</small></span><ChevronDown size={15} /></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map(({ key, icon: Icon }) => <Link key={key} to={viewPaths[key]} onClick={() => setMobileNav(false)} className={`nav-link ${view === key ? 'active' : ''}`}><Icon size={18} /><span>{viewLabels[key]}</span>{key === 'tasks' && <span className="nav-count">{counts.pending}</span>}</Link>)}
        </nav>
        <div className="sidebar-category-heading"><span className="nav-caption">YOUR CATEGORIES</span><button aria-label="Create category" className="icon-button tiny-icon" onClick={() => { const name = window.prompt('Name your new category'); if (name?.trim()) void createCategory(name.trim()).then(() => setToast('Category created.')).catch((reason: Error) => setToast(reason.message)); }}><Plus size={15} /></button></div>
        <div className="category-nav">{categories.length ? categories.slice(0, 5).map((category) => <Link key={category.id} to={`${viewPaths.tasks}?category=${encodeURIComponent(category.id)}`} className="category-link"><span className="category-dot" style={{ backgroundColor: category.color }} />{category.name}<span>{tasks.filter((task) => task.category_id === category.id).length}</span></Link>) : <span className="empty-sidebar">Your categories live here</span>}</div>
        <div className="sidebar-spacer" />
        <div className="sidebar-tip"><div className="tip-icon"><Sparkles size={16} /></div><strong>Small steps add up.</strong><p>Make today a little more intentional.</p><div className="tip-progress"><span style={{ width: `${completionRate}%` }} /></div><small>{completionRate}% of tasks complete</small></div>
        <Link to={viewPaths.settings} onClick={() => setMobileNav(false)} className={`nav-link settings-link ${view === 'settings' ? 'active' : ''}`}><Settings2 size={18} /><span>Settings</span></Link>
        <div className="sidebar-user"><span className="user-avatar">{initials || 'U'}</span><span className="user-copy"><strong>{userName}</strong><small>{user?.email}</small></span><button aria-label="Sign out" className="icon-button signout-button" onClick={() => void signOut().then(() => navigate('/login')).catch((reason: Error) => setToast(reason.message))}><LogOut size={17} /></button></div>
      </aside>
      <main className="main-area">
        <header className="topbar"><button aria-label="Open navigation" className="icon-button mobile-menu" onClick={() => setMobileNav(true)}><Menu size={21} /></button><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{viewLabels[view]}</strong></div><div className="topbar-actions"><div className="today-label"><span className="today-dot" /> All systems in flow</div><button aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} className="icon-button theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button><button className="topbar-avatar" aria-label="Open settings" onClick={() => navigate(viewPaths.settings)}>{initials || 'U'}</button></div></header>
        {error && <div role="alert" className="page-error"><span>{error}</span><button className="icon-button" onClick={() => window.location.reload()} aria-label="Retry"><ArrowRight size={16} /></button></div>}
        {loading ? <LoadingSkeleton /> :
          <div className="page-content">
            {view === 'dashboard' && <Dashboard tasks={tasks} activities={activities} counts={counts} rate={completionRate} upcoming={upcoming} onNew={() => setDialogTask(null)} onEdit={(task) => setDialogTask(task)} onStatus={changeStatus} />}
            {view === 'tasks' && <TasksView tasks={tasks} categories={categories} onNew={() => setDialogTask(null)} onEdit={(task) => setDialogTask(task)} onDelete={deleteTask} onStatus={changeStatus} />}
            {view === 'board' && <BoardView tasks={tasks} onEdit={(task) => setDialogTask(task)} onStatus={changeStatus} />}
            {view === 'calendar' && <CalendarView tasks={tasks} onEdit={(task) => setDialogTask(task)} />}
            {view === 'settings' && <SettingsView profile={profile} setProfile={setProfile} theme={theme} setTheme={setTheme} onSave={saveProfile} saving={savingProfile} onSignOut={() => void signOut().then(() => navigate('/login')).catch((reason: Error) => setToast(reason.message))} />}
          </div>}
        <footer className="app-footer"><span>Made for thoughtful work</span><span><span className="footer-spark">✳</span> Keep your flow</span></footer>
      </main>
      {dialogTask !== undefined && <TaskDialog task={dialogTask} initialStatus={dialogStatus} categories={categories} onClose={() => setDialogTask(undefined)} onSave={saveTask} onCreateCategory={createCategory} />}
      {toast && <div role="status" className="toast"><CircleCheck size={18} />{toast}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></button></div>}
    </div>
  );
}

function Layers3Icon() { return <Command size={19} strokeWidth={2.2} />; }

interface Counts { total: number; completed: number; pending: number; inProgress: number; overdue: number; today: number; }

function Dashboard({ tasks, activities, counts, rate, upcoming, onNew, onEdit, onStatus }: {
  tasks: Task[]; activities: Array<{ id: string; action: string; details: string; created_at: string }>;
  counts: Counts; rate: number; upcoming: Task[]; onNew: () => void; onEdit: (task: Task) => void; onStatus: (task: Task, status: TaskStatus) => void;
}) {
  const { user } = useAuth();
  const firstName = user?.user_metadata.display_name?.split(' ')[0] || user?.email?.split('@')[0] || 'there';
  const recent = [...tasks].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5);
  const startOfWeek = new Date();
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(startOfWeek);
    date.setDate(startOfWeek.getDate() + index);
    return { label: date.toLocaleDateString(undefined, { weekday: 'short' }), date: localDateString(date) };
  });
  const dailyCompletions = weekDays.map(({ date }) => tasks.filter((task) => task.status === 'completed' && localDateString(new Date(task.updated_at)) === date).length);
  const maxDailyCompletions = Math.max(1, ...dailyCompletions);
  const todayIndex = (new Date().getDay() + 6) % 7;
  const cardStats = [
    { label: 'Total tasks', value: counts.total, note: 'Across all your work', icon: CheckCheck, style: 'lavender' },
    { label: 'In progress', value: counts.inProgress, note: 'Keeping the momentum', icon: TrendingUp, style: 'blue' },
    { label: 'Completed', value: counts.completed, note: `${rate}% of your tasks`, icon: CircleCheck, style: 'green' },
    { label: 'Overdue', value: counts.overdue, note: counts.overdue ? 'A gentle nudge to review' : 'You’re all caught up', icon: Clock3, style: 'peach' },
  ];
  return <>
    <div className="welcome-row"><div><div className="eyebrow welcome-eyebrow"><span className="welcome-sun">✳</span> {new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</div><h1>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, {firstName}<span className="wave"> ✨</span></h1><p>You have {counts.today ? `${counts.today} task${counts.today === 1 ? '' : 's'} due today` : 'a fresh day to make progress'}.</p></div><button className="button button-primary new-task-button" onClick={onNew}><Plus size={18} /> New task</button></div>
    <div className="stat-grid">{cardStats.map(({ label, value, note, icon: Icon, style }) => <article className={`stat-card ${style}`} key={label}><div className="stat-card-top"><span>{label}</span><span className="stat-icon"><Icon size={17} /></span></div><div className="stat-number">{value}</div><div className="stat-note">{note}</div><div className="stat-decoration" /></article>)}</div>
    <div className="dashboard-grid">
      <section className="panel progress-panel"><div className="panel-header"><div><h2>Your progress</h2><p>A little progress is still progress.</p></div><span className="panel-action">THIS WEEK <ChevronDown size={14} /></span></div>
        <div className="progress-body"><div className="progress-ring" style={{ '--progress': `${rate}%` } as React.CSSProperties}><div><strong>{rate}%</strong><span>complete</span></div></div><div className="progress-details"><div className="progress-summary"><strong>{counts.completed} <span>of {counts.total} tasks completed</span></strong><p>You’re building a nice rhythm. Keep it gentle.</p></div><div className="mini-bars">{weekDays.map(({ label, date }, index) => <div className="mini-bar-col" key={date}><span className={`mini-bar ${index === todayIndex ? 'bar-today' : ''}`} style={{ height: `${Math.max(6, dailyCompletions[index] / maxDailyCompletions * 100)}%` }} title={`${dailyCompletions[index]} completed`} /><small>{label}</small></div>)}</div></div></div>
        <div className="progress-legend"><span><i className="legend-dot done-dot" /> Completed <strong>{counts.completed}</strong></span><span><i className="legend-dot inprogress-dot" /> In progress <strong>{counts.inProgress}</strong></span><span><i className="legend-dot pending-dot" /> To do <strong>{counts.pending}</strong></span></div>
      </section>
      <section className="panel upcoming-panel"><div className="panel-header"><div><h2>Coming up</h2><p>Deadlines on your horizon.</p></div><Link to={viewPaths.calendar} className="panel-link">View calendar <ArrowRight size={14} /></Link></div>
        {upcoming.length ? <div className="upcoming-list">{upcoming.map((task) => <button key={task.id} className="upcoming-item" onClick={() => onEdit(task)}><span className={`date-chip ${isOverdue(task.due_date, task.status) ? 'date-chip-overdue' : ''}`}><strong>{new Date(`${task.due_date}T00:00:00`).getDate()}</strong><small>{new Date(`${task.due_date}T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</small></span><span className="upcoming-copy"><strong>{task.title}</strong><small>{task.category?.name ?? 'Personal'} · {task.priority} priority</small></span><ChevronRight size={16} /></button>)}</div> : <EmptyState title="A clear horizon" detail="Tasks with deadlines will show up here." compact />}
      </section>
    </div>
    <section className="panel recent-panel"><div className="panel-header"><div><h2>Recent tasks</h2><p>Pick up where you left off.</p></div><Link to={viewPaths.tasks} className="panel-link">See all tasks <ArrowRight size={14} /></Link></div>
      {recent.length ? <div className="recent-list">{recent.map((task) => <TaskRow key={task.id} task={task} onEdit={onEdit} onStatus={onStatus} compact />)}</div> : <EmptyState title="Your day starts here" detail="Create a task to turn that good intention into a plan." action={<button className="button button-primary" onClick={onNew}><Plus size={16} /> Create first task</button>} />}
    </section>
    <section className="activity-strip"><div className="activity-icon"><Sparkles size={17} /></div><div><strong>A quieter kind of productivity.</strong><span>{activities[0] ? `${activities[0].action === 'completed' ? 'Completed' : activities[0].action === 'deleted' ? 'Removed' : activities[0].action === 'created' ? 'Created' : 'Updated'} “${activities[0].details}” recently.` : 'Start with one small thing. The rest can wait.'}</span></div><span className="activity-today">{counts.today} DUE TODAY <span>·</span> {counts.pending} TO DO</span></section>
  </>;
}

function TasksView({ tasks, categories, onNew, onEdit, onDelete, onStatus }: {
  tasks: Task[]; categories: Category[]; onNew: () => void; onEdit: (task: Task) => void; onDelete: (task: Task) => void; onStatus: (task: Task, status: TaskStatus) => void;
}) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState(params.get('category') ?? '');
  const [deadline, setDeadline] = useState('');
  const [sort, setSort] = useState('created');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [filterOpen, setFilterOpen] = useState(false);
  const filtered = useMemo(() => tasks.filter((task) => {
    if (search && !task.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (status && task.status !== status) return false;
    if (priority && task.priority !== priority) return false;
    if (category && task.category_id !== category) return false;
    if (deadline === 'overdue' && !isOverdue(task.due_date, task.status)) return false;
    if (deadline === 'today' && task.due_date !== localDateString()) return false;
    if (deadline === 'upcoming' && (!task.due_date || task.due_date < localDateString())) return false;
    if (deadline === 'no_date' && task.due_date) return false;
    return true;
  }).sort((a, b) => {
    let order = 0;
    if (sort === 'due') order = (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31');
    else if (sort === 'priority') order = ['low', 'medium', 'high', 'urgent'].indexOf(a.priority) - ['low', 'medium', 'high', 'urgent'].indexOf(b.priority);
    else order = a.created_at.localeCompare(b.created_at);
    return direction === 'asc' ? order : -order;
  }), [tasks, search, status, priority, category, deadline, sort, direction]);
  const filterCount = [status, priority, category, deadline].filter(Boolean).length;
  return <>
    <div className="page-heading"><div><span className="eyebrow">YOUR SPACE, YOUR PACE</span><h1>My tasks</h1><p>Keep it clear. Keep it moving.</p></div><button onClick={onNew} className="button button-primary"><Plus size={17} /> New task</button></div>
    <section className="panel task-list-panel">
      <div className="task-toolbar"><div className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks…" aria-label="Search tasks by title" />{search && <button aria-label="Clear search" onClick={() => setSearch('')} className="icon-button tiny-icon"><X size={14} /></button>}</div><div className="toolbar-actions"><button className={`button button-quiet filter-toggle ${filterOpen ? 'selected' : ''}`} onClick={() => setFilterOpen(!filterOpen)}><SlidersHorizontal size={16} /> Filters {filterCount > 0 && <span className="filter-count">{filterCount}</span>}</button><label className="sort-select"><ArrowDownUp size={15} /><select aria-label="Sort tasks" value={sort} onChange={(event) => setSort(event.target.value)}><option value="created">Created date</option><option value="due">Due date</option><option value="priority">Priority</option></select></label><button aria-label={`Sort ${direction === 'desc' ? 'ascending' : 'descending'}`} className="icon-button" onClick={() => setDirection(direction === 'desc' ? 'asc' : 'desc')}><ArrowDown size={16} className={direction === 'asc' ? 'flip-icon' : ''} /></button></div></div>
      {filterOpen && <div className="filter-row"><label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="todo">To do</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label><label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label><label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Deadline<select value={deadline} onChange={(event) => setDeadline(event.target.value)}><option value="">Any deadline</option><option value="today">Due today</option><option value="upcoming">Upcoming</option><option value="overdue">Overdue</option><option value="no_date">No deadline</option></select></label>{filterCount > 0 && <button className="text-button clear-filters" onClick={() => { setStatus(''); setPriority(''); setCategory(''); setDeadline(''); }}>Clear filters</button>}</div>}
      <div className="list-count-row"><span>{filtered.length} {filtered.length === 1 ? 'task' : 'tasks'}<span className="count-separator">·</span> {tasks.filter((task) => task.status === 'completed').length} completed</span><span className="list-view-label"><ListFilter size={14} /> PERSONAL TASKS</span></div>
      {filtered.length ? <div className="task-table">{filtered.map((task) => <TaskRow key={task.id} task={task} onEdit={onEdit} onStatus={onStatus} onDelete={onDelete} />)}</div> : <EmptyState title={tasks.length ? 'Nothing matches just yet' : 'A fresh page, just for you'} detail={tasks.length ? 'Try adjusting your search or filters.' : 'Create your first task and make a little progress.'} action={!tasks.length ? <button className="button button-primary" onClick={onNew}><Plus size={16} /> Create a task</button> : undefined} />}
    </section>
  </>;
}

function TaskRow({ task, onEdit, onStatus, onDelete, compact = false }: {
  task: Task; onEdit: (task: Task) => void; onStatus: (task: Task, status: TaskStatus) => void; onDelete?: (task: Task) => void; compact?: boolean;
}) {
  const nextStatus: TaskStatus = task.status === 'completed' ? 'todo' : 'completed';
  const overdue = isOverdue(task.due_date, task.status);
  return <article className={`task-row ${compact ? 'compact-row' : ''}`}>
    <button className={`task-check ${task.status === 'completed' ? 'task-checked' : ''}`} aria-label={task.status === 'completed' ? 'Mark task as to do' : 'Mark task completed'} onClick={() => onStatus(task, nextStatus)}>{task.status === 'completed' ? <Check size={14} /> : <span />}</button>
    <button className="task-title-area" onClick={() => onEdit(task)}><strong className={task.status === 'completed' ? 'completed-title' : ''}>{task.title}</strong>{task.description && !compact && <small>{task.description}</small>}{task.subtasks.length > 0 && <small className="subtask-count"><CheckCheck size={12} /> {task.subtasks.filter((item) => item.completed).length}/{task.subtasks.length} subtasks</small>}</button>
    {!compact && <span className="task-category">{task.category && <><i style={{ background: task.category.color }} />{task.category.name}</>}</span>}
    <span className={`priority-pill priority-${task.priority}`}>{task.priority}</span>
    {!compact && <span className={`status-pill status-${task.status}`}>{task.status === 'todo' ? 'To do' : task.status === 'in_progress' ? 'In progress' : 'Completed'}</span>}
    <span className={`task-deadline ${overdue ? 'overdue-text' : ''}`}>{task.due_date && <CalendarDays size={14} />}{formatDate(task.due_date)}</span>
    <div className="task-actions"><button className="icon-button tiny-icon" title="Edit task" aria-label={`Edit ${task.title}`} onClick={() => onEdit(task)}><MoreHorizontal size={17} /></button>{onDelete && <button className="icon-button tiny-icon delete-task" title="Delete task" aria-label={`Delete ${task.title}`} onClick={() => onDelete(task)}><Trash2 size={15} /></button>}</div>
  </article>;
}

function BoardView({ tasks, onEdit, onStatus }: { tasks: Task[]; onEdit: (task: Task) => void; onStatus: (task: Task, status: TaskStatus) => void }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const columns: Array<{ status: TaskStatus; label: string; icon: typeof Circle; color: string }> = [
    { status: 'todo', label: 'To do', icon: Circle, color: 'column-lavender' },
    { status: 'in_progress', label: 'In progress', icon: Clock3, color: 'column-blue' },
    { status: 'completed', label: 'Completed', icon: CircleCheck, color: 'column-green' },
  ];
  return <>
    <div className="page-heading"><div><span className="eyebrow">ONE THING AT A TIME</span><h1>Your board</h1><p>Move work forward, one card at a time.</p></div><span className="board-count">{tasks.length} tasks in your flow</span></div>
    <div className="kanban-board">{columns.map(({ status, label, icon: Icon, color }) => {
      const items = tasks.filter((task) => task.status === status);
      return <section key={status} className={`kanban-column ${color} ${dragging ? 'drop-ready' : ''}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const id = event.dataTransfer.getData('text/plain'); const task = tasks.find((item) => item.id === id); if (task && task.status !== status) void onStatus(task, status); setDragging(null); }}>
        <header className="column-heading"><div><Icon size={17} /><h2>{label}</h2><span className="column-count">{items.length}</span></div><button className="icon-button tiny-icon" aria-label={`Add task in ${label}`} onClick={() => window.dispatchEvent(new CustomEvent('taskflow:new-task', { detail: status }))}><Plus size={16} /></button></header>
        <div className="kanban-cards">{items.map((task) => <article key={task.id} draggable onDragStart={(event) => { setDragging(task.id); event.dataTransfer.setData('text/plain', task.id); }} onDragEnd={() => setDragging(null)} className={`kanban-card ${dragging === task.id ? 'dragging-card' : ''}`}>
          <button className="kanban-card-title" onClick={() => onEdit(task)}>{task.title}</button>{task.description && <p>{task.description}</p>}
          <div className="kanban-tags"><span className={`priority-pill priority-${task.priority}`}>{task.priority}</span>{task.category && <span className="kanban-category"><i style={{ background: task.category.color }} />{task.category.name}</span>}</div>
          <footer>{task.due_date ? <span className={`task-deadline ${isOverdue(task.due_date, task.status) ? 'overdue-text' : ''}`}><CalendarDays size={13} />{formatDate(task.due_date)}</span> : <span className="kanban-no-date">No deadline</span>}{task.subtasks.length > 0 && <span className="subtask-count"><CheckCheck size={13} />{task.subtasks.filter((item) => item.completed).length}/{task.subtasks.length}</span>}</footer>
        </article>)}{items.length === 0 && <div className="column-empty"><span>Nothing here yet</span><small>Drop a task here when it feels right.</small></div>}</div>
      </section>;
    })}</div>
    <p className="board-hint"><ArrowDownUp size={14} /> Drag a card between columns to update its status.</p>
  </>;
}

function CalendarView({ tasks, onEdit }: { tasks: Task[]; onEdit: (task: Task) => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysCount = new Date(year, monthIndex + 1, 0).getDate();
  const today = localDateString();
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysCount }, (_, index) => index + 1)];
  while (cells.length % 7) cells.push(null);
  const tasksOnDate = (day: number) => tasks.filter((task) => task.due_date === `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  return <>
    <div className="page-heading"><div><span className="eyebrow">THE BIGGER PICTURE</span><h1>Your calendar</h1><p>Give every deadline a little breathing room.</p></div><div className="calendar-month-controls"><button className="icon-button" aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={18} /></button><strong>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong><button className="icon-button" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={18} /></button><button className="button button-quiet today-button" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button></div></div>
    <section className="panel calendar-panel"><div className="calendar-grid">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-weekday" key={day}>{day}</div>)}{cells.map((day, index) => {
      if (!day) return <div className="calendar-cell calendar-blank" key={`blank-${index}`} />;
      const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dateTasks = tasksOnDate(day);
      return <div className={`calendar-cell ${iso === today ? 'calendar-today' : ''}`} key={iso}><div className="calendar-day-number">{day}{iso === today && <span>Today</span>}</div><div className="calendar-day-tasks">{dateTasks.slice(0, 3).map((task) => <button className={`calendar-task priority-bg-${task.priority} ${task.status === 'completed' ? 'calendar-task-complete' : ''}`} key={task.id} title={task.title} onClick={() => onEdit(task)}><span />{task.title}</button>)}{dateTasks.length > 3 && <span className="calendar-more">+{dateTasks.length - 3} more</span>}</div></div>;
    })}</div></section>
    <div className="calendar-legend"><span><i className="legend-dot done-dot" /> Completed</span><span><i className="legend-dot inprogress-dot" /> In progress</span><span><i className="legend-dot pending-dot" /> To do</span><span>{tasks.filter((task) => task.due_date?.startsWith(`${year}-${String(monthIndex + 1).padStart(2, '0')}`)).length} tasks this month</span></div>
  </>;
}

function SettingsView({ profile, setProfile, theme, setTheme, onSave, saving, onSignOut }: {
  profile: { display_name: string; notifications: { email: boolean; reminders: boolean } }; setProfile: (value: { display_name: string; notifications: { email: boolean; reminders: boolean } }) => void;
  theme: 'light' | 'dark'; setTheme: (theme: 'light' | 'dark') => void; onSave: (event: React.FormEvent) => void; saving: boolean; onSignOut: () => void;
}) {
  const { user } = useAuth();
  return <>
    <div className="page-heading"><div><span className="eyebrow">MAKE IT FEEL LIKE YOURS</span><h1>Settings</h1><p>A few little things to make TaskFlow feel more like you.</p></div></div>
    <form className="settings-layout" onSubmit={onSave}>
      <section className="panel settings-card"><div className="settings-card-heading"><span className="settings-icon"><Settings2 size={18} /></span><div><h2>Your profile</h2><p>The name we’ll use around your workspace.</p></div></div><label className="settings-label">Display name<input value={profile.display_name} maxLength={80} onChange={(event) => setProfile({ ...profile, display_name: event.target.value })} placeholder="Your name" /></label><label className="settings-label">Email address<div className="readonly-field">{user?.email}<span>Managed securely by Supabase Auth</span></div></label></section>
      <section className="panel settings-card"><div className="settings-card-heading"><span className="settings-icon theme-settings-icon"><Sun size={18} /></span><div><h2>Appearance</h2><p>Choose the light that feels right.</p></div></div><div className="theme-choices"><button type="button" className={`theme-choice ${theme === 'light' ? 'theme-choice-active' : ''}`} onClick={() => setTheme('light')}><span className="theme-preview light-preview"><span /></span><span>Light</span>{theme === 'light' && <Check size={15} />}</button><button type="button" className={`theme-choice ${theme === 'dark' ? 'theme-choice-active' : ''}`} onClick={() => setTheme('dark')}><span className="theme-preview dark-preview"><span /></span><span>Dark</span>{theme === 'dark' && <Check size={15} />}</button></div></section>
      <section className="panel settings-card"><div className="settings-card-heading"><span className="settings-icon notification-icon"><Bell size={18} /></span><div><h2>Notifications</h2><p>A gentle nudge, only when you want one.</p></div></div><label className="toggle-row"><span><strong>Email updates</strong><small>Occasional updates about your workspace.</small></span><input type="checkbox" checked={profile.notifications.email} onChange={(event) => setProfile({ ...profile, notifications: { ...profile.notifications, email: event.target.checked } })} /></label><label className="toggle-row"><span><strong>Deadline reminders</strong><small>Stay ahead of upcoming due dates.</small></span><input type="checkbox" checked={profile.notifications.reminders} onChange={(event) => setProfile({ ...profile, notifications: { ...profile.notifications, reminders: event.target.checked } })} /></label></section>
      <section className="panel settings-card account-card"><div className="settings-card-heading"><span className="settings-icon account-icon"><LogOut size={18} /></span><div><h2>Your account</h2><p>Sign out of TaskFlow on this device.</p></div></div><button type="button" className="button button-quiet signout-action" onClick={onSignOut}><LogOut size={16} /> Sign out</button></section>
      <div className="settings-save-row"><span>Your preferences are saved to your account.</span><button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button></div>
    </form>
  </>;
}

function EmptyState({ title, detail, action, compact = false }: { title: string; detail: string; action?: React.ReactNode; compact?: boolean }) {
  return <div className={`empty-state ${compact ? 'compact-empty' : ''}`}><span className="empty-art"><Sparkles size={20} /></span><strong>{title}</strong><p>{detail}</p>{action}</div>;
}

function LoadingSkeleton() {
  return <div className="loading-skeleton-page" aria-label="Loading your workspace" aria-busy="true">
    <div className="skeleton-heading"><span className="skeleton skeleton-kicker" /><span className="skeleton skeleton-title" /><span className="skeleton skeleton-copy" /></div>
    <div className="skeleton-stats">{[1, 2, 3, 4].map((item) => <div className="skeleton skeleton-stat" key={item}><span /><span /></div>)}</div>
    <div className="skeleton-panels"><div className="skeleton skeleton-panel" /><div className="skeleton skeleton-panel" /></div>
    <div className="skeleton skeleton-list" />
  </div>;
}

export default function App() {
  return <Routes><Route path="/login" element={<AuthPage />} /><Route path="/register" element={<Navigate to="/login" replace />} /><Route path="/" element={<Navigate to="/app/dashboard" replace />} /><Route path="/app/*" element={<Protected><Layout /></Protected>} /><Route path="*" element={<Navigate to="/app/dashboard" replace />} /></Routes>;
}
