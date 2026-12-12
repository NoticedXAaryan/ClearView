create table orders (id text primary key, title text not null, status text not null, items jsonb not null);
create table order_events (id bigint primary key, order_id text not null references orders(id), kind text not null);
