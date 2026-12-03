import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import type { Category, Task, TaskInput } from '../types';

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activities, setActivities] = useState<Array<{ id: string; action: string; details: string; created_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [nextTasks, nextCategories, nextActivities] = await Promise.all([
        api<Task[]>('/tasks'), api<Category[]>('/categories'),
        api<Array<{ id: string; action: string; details: string; created_at: string }>>('/activity'),
      ]);
      setTasks(nextTasks);
      setCategories(nextCategories);
      setActivities(nextActivities);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load your tasks.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const refreshActivities = async () => {
    try {
      const nextActivities = await api<Array<{ id: string; action: string; details: string; created_at: string }>>('/activity');
      setActivities(nextActivities);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to refresh recent activity.');
    }
  };

  const createTask = async (input: TaskInput) => {
    const created = await api<Task>('/tasks', { method: 'POST', body: JSON.stringify(input) });
    setTasks((current) => [created, ...current]);
    void refreshActivities();
  };
  const updateTask = async (id: string, input: TaskInput) => {
    const updated = await api<Task>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    setTasks((current) => current.map((task) => task.id === id ? updated : task));
    void refreshActivities();
  };
  const removeTask = async (id: string) => {
    await api<void>(`/tasks/${id}`, { method: 'DELETE' });
    setTasks((current) => current.filter((task) => task.id !== id));
    void refreshActivities();
  };
  const createCategory = async (name: string) => {
    const category = await api<Category>('/categories', { method: 'POST', body: JSON.stringify({ name }) });
    setCategories((current) => [...current, category].sort((a, b) => a.name.localeCompare(b.name)));
    return category;
  };
  return { tasks, categories, activities, loading, error, refresh, createTask, updateTask, removeTask, createCategory };
}
