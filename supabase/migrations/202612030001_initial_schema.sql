create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  theme text not null default 'light' check (theme in ('light', 'dark')),
  notifications jsonb not null default '{"email": true, "reminders": true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null default '#7667f8' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'completed')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  due_date date,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint task_category_owner foreign key (category_id, user_id)
    references public.categories(id, user_id) on delete set null (category_id)
);

create table public.subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subtask_task_owner foreign key (task_id, user_id)
    references public.tasks(id, user_id) on delete cascade
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  action text not null check (action in ('created', 'updated', 'completed', 'deleted')),
  details text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_user_created_idx on public.tasks (user_id, created_at desc);
create index tasks_user_due_idx on public.tasks (user_id, due_date);
create index tasks_user_status_idx on public.tasks (user_id, status);
create index subtasks_task_idx on public.subtasks (task_id);
create index activity_user_created_idx on public.activity_logs (user_id, created_at desc);

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger tasks_updated_at before update on public.tasks
for each row execute function public.set_updated_at();
create trigger categories_updated_at before update on public.categories
for each row execute function public.set_updated_at();
create trigger subtasks_updated_at before update on public.subtasks
for each row execute function public.set_updated_at();
create trigger activity_logs_updated_at before update on public.activity_logs
for each row execute function public.set_updated_at();

create function public.create_task_with_subtasks(p_task jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  created_task_id uuid;
  item jsonb;
begin
  insert into public.tasks (user_id, title, description, status, priority, due_date, category_id, tags)
  values (
    (select auth.uid()),
    p_task ->> 'title',
    coalesce(p_task ->> 'description', ''),
    coalesce(p_task ->> 'status', 'todo'),
    coalesce(p_task ->> 'priority', 'medium'),
    nullif(p_task ->> 'due_date', '')::date,
    nullif(p_task ->> 'category_id', '')::uuid,
    coalesce(array(select jsonb_array_elements_text(coalesce(p_task -> 'tags', '[]'::jsonb))), '{}'::text[])
  )
  returning id into created_task_id;

  for item in select value from jsonb_array_elements(coalesce(p_task -> 'subtasks', '[]'::jsonb)) as entries(value)
  loop
    insert into public.subtasks (task_id, user_id, title, completed)
    values (created_task_id, (select auth.uid()), item ->> 'title', coalesce((item ->> 'completed')::boolean, false));
  end loop;

  return created_task_id;
end;
$$;

create function public.update_task_with_subtasks(p_task_id uuid, p_task jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
begin
  update public.tasks set
    title = case when p_task ? 'title' then p_task ->> 'title' else title end,
    description = case when p_task ? 'description' then p_task ->> 'description' else description end,
    status = case when p_task ? 'status' then p_task ->> 'status' else status end,
    priority = case when p_task ? 'priority' then p_task ->> 'priority' else priority end,
    due_date = case when p_task ? 'due_date' then nullif(p_task ->> 'due_date', '')::date else due_date end,
    category_id = case when p_task ? 'category_id' then nullif(p_task ->> 'category_id', '')::uuid else category_id end,
    tags = case when p_task ? 'tags'
      then coalesce(array(select jsonb_array_elements_text(p_task -> 'tags')), '{}'::text[])
      else tags end
  where id = p_task_id and user_id = (select auth.uid());

  if not found then return false; end if;

  if p_task ? 'subtasks' then
    delete from public.subtasks where task_id = p_task_id and user_id = (select auth.uid());
    for item in select value from jsonb_array_elements(p_task -> 'subtasks') as entries(value)
    loop
      insert into public.subtasks (task_id, user_id, title, completed)
      values (p_task_id, (select auth.uid()), item ->> 'title', coalesce((item ->> 'completed')::boolean, false));
    end loop;
  end if;

  return true;
end;
$$;

create function public.log_task_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  task_owner uuid;
  task_title text;
  event_action text;
  event_task_id uuid;
begin
  if tg_op = 'DELETE' then
    task_owner := old.user_id;
    task_title := old.title;
    event_action := 'deleted';
    event_task_id := null;
  elsif tg_op = 'INSERT' then
    task_owner := new.user_id;
    task_title := new.title;
    event_action := 'created';
    event_task_id := new.id;
  else
    task_owner := new.user_id;
    task_title := new.title;
    event_action := case when new.status = 'completed' and old.status <> 'completed' then 'completed' else 'updated' end;
    event_task_id := new.id;
  end if;

  insert into public.activity_logs (user_id, task_id, action, details)
  values (task_owner, event_task_id, event_action, task_title);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger tasks_activity_log after insert or update or delete on public.tasks
for each row execute function public.log_task_activity();

create function public.create_profile_for_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.create_profile_for_new_user();

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.tasks enable row level security;
alter table public.subtasks enable row level security;
alter table public.activity_logs enable row level security;

create policy "Profiles are private to their owner" on public.profiles
for all using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "Categories are private to their owner" on public.categories
for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Tasks are private to their owner" on public.tasks
for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Subtasks are private to their owner" on public.subtasks
for all using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.tasks where tasks.id = subtasks.task_id and tasks.user_id = (select auth.uid())
  )
);
create policy "Activity is private to its owner" on public.activity_logs
for all using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and (task_id is null or exists (
    select 1 from public.tasks where tasks.id = activity_logs.task_id and tasks.user_id = (select auth.uid())
  ))
);

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.categories, public.tasks, public.subtasks, public.activity_logs to authenticated;
grant execute on function public.create_task_with_subtasks(jsonb) to authenticated;
grant execute on function public.update_task_with_subtasks(uuid, jsonb) to authenticated;
