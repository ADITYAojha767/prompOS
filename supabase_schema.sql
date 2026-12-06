-- PromptOS Supabase Schema & Row Level Security (RLS)
-- Run this script in your Supabase project's SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.prompt_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  raw_prompt text not null,
  enhanced_prompt text not null,
  model_used text,
  created_at timestamptz not null default now()
);

create index if not exists idx_prompt_history_user_created_at
  on public.prompt_history (user_id, created_at desc);

alter table public.prompt_history enable row level security;

drop policy if exists "Users can insert their own prompt history" on public.prompt_history;
create policy "Users can insert their own prompt history"
  on public.prompt_history
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can view their own prompt history" on public.prompt_history;
create policy "Users can view their own prompt history"
  on public.prompt_history
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own prompt history" on public.prompt_history;
create policy "Users can delete their own prompt history"
  on public.prompt_history
  for delete
  to authenticated
  using (auth.uid() = user_id);
