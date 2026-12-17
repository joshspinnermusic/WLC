create schema if not exists wlc;
revoke all on schema wlc from public;
create table if not exists wlc.club(id integer primary key check(id=1), data jsonb not null);
create table if not exists wlc.sessions(token text primary key,uid text,deadline bigint,cart jsonb default '[]');
create index if not exists by_member on wlc.sessions(uid);
create table if not exists wlc.files(id text primary key, mime text, body bytea);
create table if not exists wlc.mail(id text primary key, recipient text, subject text, body text, sent boolean default false);
create table if not exists wlc.limits(id text primary key,n int,deadline bigint);
revoke all on all tables in schema wlc from public;
