import 'dotenv/config';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { createClient, type User } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { getDatabasePool } from './database.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Authorization', 'Content-Type'] }));
app.use(express.json({ limit: '100kb' }));

type AuthenticatedRequest = Request & { user?: User };
type CategoryRow = RowDataPacket & { id: string; name: string; color: string };
type TaskRow = RowDataPacket & {
  id: string;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'completed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  due_date: string | null;
  created_at: Date;
  updated_at: Date;
  category_id: string | null;
  tags: string[] | string;
  category_name: string | null;
  category_color: string | null;
};
type SubtaskRow = RowDataPacket & { id: string; task_id: string; title: string; completed: number | boolean };

const taskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(5000).default(''),
  status: z.enum(['todo', 'in_progress', 'completed']).default('todo'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  due_date: z.string().date().nullable().default(null),
  category_id: z.string().uuid().nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
  subtasks: z.array(z.object({ title: z.string().trim().min(1).max(160), completed: z.boolean().default(false) })).max(30).default([]),
});
const taskIdSchema = z.string().uuid();

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  void (async () => {
    const token = req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_ANON_KEY;
    if (!url || !key) {
      res.status(503).json({ error: 'The service is not configured. Add the Supabase environment variables.' });
      return;
    }
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error } = await client.auth.getUser(token);
    if (error || !user) {
      res.status(401).json({ error: 'Your session is invalid or expired. Please sign in again.' });
      return;
    }
    const pool = await getDatabasePool();
    const displayName = typeof user.user_metadata.display_name === 'string' ? user.user_metadata.display_name.slice(0, 80) : '';
    await pool.execute(
      `INSERT INTO profiles (id, display_name, notifications)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE id = VALUES(id)`,
      [user.id, displayName, JSON.stringify({ email: true, reminders: true })],
    );
    req.user = user;
    next();
  })().catch(next);
}

function handleError(res: Response, error: unknown): void {
  console.error('TaskFlow API error:', error);
  res.status(500).json({ error: 'Something went wrong while processing your request.' });
}

function userId(req: AuthenticatedRequest): string {
  if (!req.user) throw new Error('Authenticated user unavailable');
  return req.user.id;
}

function parseJsonArray(value: string[] | string): string[] {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error('Unexpected JSON array returned from MySQL.');
  }
  return parsed;
}

function mapTask(row: TaskRow, subtasks: SubtaskRow[]) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    due_date: row.due_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
    category_id: row.category_id,
    category: row.category_id && row.category_name && row.category_color
      ? { id: row.category_id, name: row.category_name, color: row.category_color }
      : null,
    tags: parseJsonArray(row.tags),
    subtasks: subtasks.map(({ id, title, completed }) => ({ id, title, completed: Boolean(completed) })),
  };
}

const taskQuery = `SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date,
  t.created_at, t.updated_at, t.category_id, t.tags, c.name AS category_name, c.color AS category_color
  FROM tasks t LEFT JOIN categories c ON c.id = t.category_id`;

async function fetchTasks(ownerId: string) {
  const pool = await getDatabasePool();
  const [rows] = await pool.execute<TaskRow[]>(`${taskQuery} WHERE t.user_id = ? ORDER BY t.created_at DESC`, [ownerId]);
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [children] = await pool.query<SubtaskRow[]>(
    `SELECT id, task_id, title, completed FROM subtasks WHERE user_id = ? AND task_id IN (${ids.map(() => '?').join(',')})`,
    [ownerId, ...ids],
  );
  const grouped = new Map<string, SubtaskRow[]>();
  for (const child of children) grouped.set(child.task_id, [...(grouped.get(child.task_id) ?? []), child]);
  return rows.map((row) => mapTask(row, grouped.get(row.id) ?? []));
}

async function fetchTask(ownerId: string, id: string) {
  const pool = await getDatabasePool();
  const [rows] = await pool.execute<TaskRow[]>(`${taskQuery} WHERE t.user_id = ? AND t.id = ?`, [ownerId, id]);
  if (!rows[0]) return null;
  const [children] = await pool.execute<SubtaskRow[]>(
    'SELECT id, task_id, title, completed FROM subtasks WHERE user_id = ? AND task_id = ?',
    [ownerId, id],
  );
  return mapTask(rows[0], children);
}

async function validateCategory(ownerId: string, categoryId: string | null, res: Response): Promise<boolean> {
  if (!categoryId) return true;
  const pool = await getDatabasePool();
  const [categories] = await pool.execute<CategoryRow[]>(
    'SELECT id, name, color FROM categories WHERE id = ? AND user_id = ?',
    [categoryId, ownerId],
  );
  if (categories.length) return true;
  res.status(400).json({ error: 'Choose a category from your workspace.' });
  return false;
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/api/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pool = await getDatabasePool();
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, display_name, theme, notifications FROM profiles WHERE id = ?',
      [userId(req)],
    );
    if (!rows[0]) { res.status(404).json({ error: 'Profile not found.' }); return; }
    res.json({ ...rows[0], notifications: typeof rows[0].notifications === 'string' ? JSON.parse(rows[0].notifications) : rows[0].notifications });
  } catch (error) { handleError(res, error); }
});

app.patch('/api/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z.object({
    display_name: z.string().trim().min(1).max(80).optional(),
    theme: z.enum(['light', 'dark']).optional(),
    notifications: z.object({ email: z.boolean(), reminders: z.boolean() }).optional(),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Please check the profile details and try again.' }); return; }
  if (!Object.keys(parsed.data).length) { res.status(400).json({ error: 'Provide at least one profile preference to update.' }); return; }
  try {
    const pool = await getDatabasePool();
    const values: Array<string | boolean> = [];
    const assignments: string[] = [];
    for (const [field, value] of Object.entries(parsed.data)) {
      assignments.push(`${field} = ?`);
      if (field === 'notifications') values.push(JSON.stringify(value));
      else if (typeof value === 'string' || typeof value === 'boolean') values.push(value);
    }
    values.push(userId(req));
    await pool.execute(`UPDATE profiles SET ${assignments.join(', ')} WHERE id = ?`, values);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, display_name, theme, notifications FROM profiles WHERE id = ?',
      [userId(req)],
    );
    res.json({ ...rows[0], notifications: typeof rows[0].notifications === 'string' ? JSON.parse(rows[0].notifications) : rows[0].notifications });
  } catch (error) { handleError(res, error); }
});

app.get('/api/tasks', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try { res.json(await fetchTasks(userId(req))); }
  catch (error) { handleError(res, error); }
});

app.post('/api/tasks', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = taskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid task details.' }); return; }
  const ownerId = userId(req);
  try {
    if (!await validateCategory(ownerId, parsed.data.category_id, res)) return;
    const pool = await getDatabasePool();
    const id = randomUUID();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO tasks (id, user_id, title, description, status, priority, due_date, category_id, tags)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, ownerId, parsed.data.title, parsed.data.description, parsed.data.status, parsed.data.priority,
          parsed.data.due_date, parsed.data.category_id, JSON.stringify(parsed.data.tags)],
      );
      for (const subtask of parsed.data.subtasks) {
        await connection.execute(
          'INSERT INTO subtasks (id, task_id, user_id, title, completed) VALUES (?, ?, ?, ?, ?)',
          [randomUUID(), id, ownerId, subtask.title, subtask.completed],
        );
      }
      await connection.execute(
        'INSERT INTO activity_logs (id, user_id, task_id, action, details) VALUES (?, ?, ?, ?, ?)',
        [randomUUID(), ownerId, id, 'created', parsed.data.title],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    const created = await fetchTask(ownerId, id);
    if (!created) throw new Error('Created task could not be loaded.');
    res.status(201).json(created);
  } catch (error) { handleError(res, error); }
});

app.patch('/api/tasks/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const taskId = taskIdSchema.safeParse(req.params.id);
  if (!taskId.success) { res.status(400).json({ error: 'Invalid task identifier.' }); return; }
  const parsed = taskSchema.partial().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid task details.' }); return; }
  if (!Object.keys(parsed.data).length) { res.status(400).json({ error: 'Provide at least one task field to update.' }); return; }
  const ownerId = userId(req);
  try {
    if (!await validateCategory(ownerId, parsed.data.category_id ?? null, res)) return;
    const pool = await getDatabasePool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.execute<RowDataPacket[]>(
        'SELECT id, title, status FROM tasks WHERE id = ? AND user_id = ? FOR UPDATE',
        [taskId.data, ownerId],
      );
      if (!existing[0]) {
        await connection.rollback();
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      const { subtasks, ...fields } = parsed.data;
      const assignments: string[] = [];
      const values: Array<string | null> = [];
      for (const [field, value] of Object.entries(fields)) {
        assignments.push(`${field} = ?`);
        if (field === 'tags') values.push(JSON.stringify(value));
        else if (typeof value === 'string' || value === null) values.push(value);
      }
      if (assignments.length) {
        await connection.execute(
          `UPDATE tasks SET ${assignments.join(', ')} WHERE id = ? AND user_id = ?`,
          [...values, taskId.data, ownerId],
        );
      }
      if (subtasks !== undefined) {
        await connection.execute('DELETE FROM subtasks WHERE task_id = ? AND user_id = ?', [taskId.data, ownerId]);
        for (const subtask of subtasks) {
          await connection.execute(
            'INSERT INTO subtasks (id, task_id, user_id, title, completed) VALUES (?, ?, ?, ?, ?)',
            [randomUUID(), taskId.data, ownerId, subtask.title, subtask.completed],
          );
        }
      }
      const action = fields.status === 'completed' && existing[0].status !== 'completed' ? 'completed' : 'updated';
      await connection.execute(
        'INSERT INTO activity_logs (id, user_id, task_id, action, details) VALUES (?, ?, ?, ?, ?)',
        [randomUUID(), ownerId, taskId.data, action, fields.title ?? existing[0].title],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    const updated = await fetchTask(ownerId, taskId.data);
    if (!updated) { res.status(404).json({ error: 'Task not found.' }); return; }
    res.json(updated);
  } catch (error) { handleError(res, error); }
});

app.delete('/api/tasks/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const taskId = taskIdSchema.safeParse(req.params.id);
  if (!taskId.success) { res.status(400).json({ error: 'Invalid task identifier.' }); return; }
  const ownerId = userId(req);
  try {
    const pool = await getDatabasePool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>(
        'SELECT title FROM tasks WHERE id = ? AND user_id = ? FOR UPDATE',
        [taskId.data, ownerId],
      );
      if (!rows[0]) {
        await connection.rollback();
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      await connection.execute(
        'INSERT INTO activity_logs (id, user_id, task_id, action, details) VALUES (?, ?, NULL, ?, ?)',
        [randomUUID(), ownerId, 'deleted', rows[0].title],
      );
      await connection.execute('DELETE FROM tasks WHERE id = ? AND user_id = ?', [taskId.data, ownerId]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
    res.status(204).end();
  } catch (error) { handleError(res, error); }
});

app.get('/api/categories', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pool = await getDatabasePool();
    const [rows] = await pool.execute<CategoryRow[]>(
      'SELECT id, name, color FROM categories WHERE user_id = ? ORDER BY name',
      [userId(req)],
    );
    res.json(rows);
  } catch (error) { handleError(res, error); }
});

app.post('/api/categories', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#7667f8') }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Enter a category name and a valid color.' }); return; }
  try {
    const pool = await getDatabasePool();
    const category = { id: randomUUID(), ...parsed.data };
    await pool.execute(
      'INSERT INTO categories (id, user_id, name, color) VALUES (?, ?, ?, ?)',
      [category.id, userId(req), category.name, category.color],
    );
    res.status(201).json(category);
  } catch (error) { handleError(res, error); }
});

app.get('/api/activity', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pool = await getDatabasePool();
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, action, details, created_at FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 8',
      [userId(req)],
    );
    res.json(rows);
  } catch (error) { handleError(res, error); }
});

app.use((_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  handleError(res, error);
});

export default app;
