CREATE TABLE items (
  id bigserial PRIMARY KEY,
  team_id integer NOT NULL REFERENCES teams (id),
  title text NOT NULL,
  body text
);
ALTER TABLE items ADD COLUMN owner_id uuid REFERENCES users(id);
ALTER TABLE items DROP COLUMN body;
CREATE UNIQUE INDEX items_title_idx ON items (team_id, title);
CREATE OR REPLACE FUNCTION touch() RETURNS trigger AS $$ BEGIN NEW.title := trim(NEW.title); RETURN NEW; END; $$ LANGUAGE plpgsql;
