-- Все рабочие записи принадлежат платформе (workspace_id). Ключ составной, поэтому данные разных людей не пересекаются.
create table workspaces (id text primary key, name text not null, settings jsonb not null default '{}', created_at timestamptz not null default now());
create table users (
  id text primary key, login text not null unique, email text, name text not null, password_hash text, is_platform_owner boolean not null default false,
  blocked boolean not null default false, totp_secret text, totp_enabled boolean not null default false, totp_last bigint, created_at timestamptz not null default now(), last_login_at timestamptz);
create unique index users_email on users (lower(email)) where email is not null;
create table memberships (user_id text not null references users(id) on delete cascade, workspace_id text not null references workspaces(id) on delete cascade, role text not null, primary key (user_id, workspace_id));
create table project_access (user_id text not null references users(id) on delete cascade, workspace_id text not null, project_id text not null, primary key (user_id, workspace_id, project_id));
create table sessions (token_hash text primary key, user_id text not null references users(id) on delete cascade, workspace_id text not null references workspaces(id) on delete cascade, agent text, created_at timestamptz not null default now(), seen_at timestamptz not null default now(), expires_at timestamptz not null);
create table login_attempts (login text primary key, fails integer not null default 0, locked_until timestamptz, updated_at timestamptz not null default now());
create table user_tokens (token_hash text primary key, user_id text not null references users(id) on delete cascade, kind text not null, expires_at timestamptz not null);
create table app_settings (key text primary key, value jsonb not null);

create table projects (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "name" text not null,
  "logo" text,
  "color" text,
  "country" text,
  "currency" text,
  "timezone" text,
  "sheet_url" text,
  "thresholds" jsonb,
  "notes" text,
  "archived" boolean not null default false,
  "is_demo" boolean not null default false,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table platforms (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "name" text not null,
  "color" text,
  "archived" boolean not null default false,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table metrics (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "key" text not null,
  "name" text not null,
  "unit" text,
  "agg" text,
  "builtin" boolean not null default false,
  "archived" boolean not null default false,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table options (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "list" text not null,
  "name" text not null,
  "color" text,
  "role" text,
  "archived" boolean not null default false,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table project_platforms (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "platform_id" text not null,
  "account_url" text,
  "metric_keys" jsonb,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table stages (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "name" text not null,
  "color" text,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table sprints (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text,
  "name" text not null,
  "goal" text,
  "start_date" date not null,
  "end_date" date not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table tasks (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "stage_id" text,
  "sprint_id" text,
  "title" text not null,
  "start_date" date,
  "due_date" date,
  "status_id" text,
  "priority" text,
  "assignee" text,
  "description" text,
  "checklist" jsonb,
  "links" jsonb,
  "post_id" text,
  "depends_on" jsonb,
  "comment" text,
  "repeat" text,
  "sort" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table posts (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "platform_id" text not null,
  "date" date,
  "time" text,
  "format_id" text,
  "rubric_id" text,
  "topic" text not null,
  "text" text,
  "media" jsonb,
  "goal_id" text,
  "cta" text,
  "link_target" text,
  "status_id" text,
  "url" text,
  "url_auto" boolean not null default false,
  "date_id" text,
  "note" text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table post_comments (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "post_id" text not null,
  "author" text,
  "text" text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table post_stats (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "post_id" text not null,
  "measured_at" date,
  "reach" double precision,
  "views" double precision,
  "reactions" double precision,
  "comments" double precision,
  "reposts" double precision,
  "saves" double precision,
  "clicks" double precision,
  "leads" double precision,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table period_stats (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "platform_id" text not null,
  "period_type" text not null,
  "start_date" date not null,
  "values" jsonb,
  "comment" text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table important_dates (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text,
  "date" date not null,
  "title" text not null,
  "kind" text,
  "remind_days" integer,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table goals (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "platform_id" text,
  "metric_key" text not null,
  "period_type" text not null,
  "start_date" date,
  "plan" double precision not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));
create table insights (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null,
  "project_id" text not null,
  "period_key" text not null,
  "text" text,
  "approved" boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (workspace_id, id));

create unique index period_stats_one on period_stats (workspace_id, project_id, platform_id, period_type, start_date) where deleted_at is null;
create unique index project_platforms_one on project_platforms (workspace_id, project_id, platform_id) where deleted_at is null;
create unique index insights_one on insights (workspace_id, project_id, period_key) where deleted_at is null;
create unique index metrics_key on metrics (workspace_id, key) where deleted_at is null;

create table reports (
  workspace_id text not null references workspaces(id) on delete cascade, id text not null, project_id text not null, title text not null, period_key text not null,
  version integer not null, snapshot jsonb not null, share_token text unique, share_expires timestamptz, created_by text,
  created_at timestamptz not null default now(), deleted_at timestamptz, primary key (workspace_id, id), unique (workspace_id, project_id, period_key, version));
create table files (id text primary key, workspace_id text not null references workspaces(id) on delete cascade, project_id text, name text, mime text not null, size integer not null, data bytea not null, created_at timestamptz not null default now());
create table audit_log (
  id bigserial primary key, workspace_id text not null references workspaces(id) on delete cascade, user_id text, user_name text, group_id text not null, op text not null,
  entity text not null, record_id text not null, project_id text, title text, before jsonb, after jsonb, undone boolean not null default false, created_at timestamptz not null default now());
create index audit_ws on audit_log (workspace_id, id desc);
create index audit_rec on audit_log (workspace_id, entity, record_id);

create table integrations (
  id text primary key, workspace_id text not null references workspaces(id) on delete cascade, kind text not null, name text not null, config jsonb not null default '{}', secret text, secret_tail text,
  status text not null default 'on', last_sync_at timestamptz, last_error text, created_at timestamptz not null default now());
create table field_mappings (id text primary key, integration_id text not null references integrations(id) on delete cascade, sheet text not null, entity text not null, mapping jsonb not null, default_project text, header_row integer not null default 1);
create table sync_rows (
  integration_id text not null references integrations(id) on delete cascade, mapping_id text not null references field_mappings(id) on delete cascade, workspace_id text not null, entity text not null, record_id text not null,
  row_key text not null, base jsonb not null, conflict jsonb, seen_at timestamptz not null default now(), primary key (mapping_id, record_id));
create index sync_rows_rec on sync_rows (workspace_id, entity, record_id);
create table sync_log (id bigserial primary key, workspace_id text not null references workspaces(id) on delete cascade, integration_id text, level text not null, sheet text, row integer, message text not null, created_at timestamptz not null default now());
create table found_posts (
  id text primary key, workspace_id text not null references workspaces(id) on delete cascade, project_id text not null, platform_id text not null, url text not null, text text, published_at timestamptz not null,
  status text not null, post_id text, unique (workspace_id, url));
