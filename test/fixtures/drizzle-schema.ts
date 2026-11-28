import { pgTable, serial, text, integer, timestamp } from 'drizzle-orm/pg-core';
export const teams = pgTable('teams', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
});
export const members = pgTable('team_members', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  joinedAt: timestamp('joined_at').defaultNow(),
});
