-- LC Unhas e Beleza: base segura para reservas e confirmações WhatsApp
create extension if not exists pgcrypto;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  phone_e164 text not null,
  gender text not null check (gender in ('Feminino','Masculino')),
  service text not null check (service in ('Fazer a mão','Fazer o pé','Mão e pé')),
  price_brl numeric(10,2) not null check (price_brl > 0),
  appointment_at timestamptz not null,
  status text not null default 'booked'
    check (status in ('booked','confirmed','cancelled','no_show','completed')),
  whatsapp_opt_in boolean not null default false,
  reminder_sent_at timestamptz,
  confirmation_received_at timestamptz,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Não permite duas reservas ativas no mesmo horário.
create unique index if not exists bookings_one_active_per_slot
on public.bookings (appointment_at)
where status in ('booked','confirmed');

create index if not exists bookings_reminder_due
on public.bookings (appointment_at)
where status = 'booked' and reminder_sent_at is null;

alter table public.bookings enable row level security;
-- Nenhuma política pública: gravações e leituras passam pelas Edge Functions
-- usando a chave service_role, guardada somente no servidor.
