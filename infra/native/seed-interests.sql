-- Seed catalogue for production/native deploys.
-- Onboarding requires at least one active interest; load after migrations:
--   psql "$DATABASE_URL" -f seed-interests.sql
-- Safe to re-run (ON CONFLICT (slug) DO NOTHING). This is only the interest subset of
-- packages/database/src/seed.ts; it creates no users, staff or demo data.
INSERT INTO interests (slug, name, description, category) VALUES
  ('art', 'Art', 'Drawing, painting, design and museums.', 'arts'),
  ('books', 'Books', 'Fiction, non-fiction and reading circles.', 'arts'),
  ('comedy', 'Comedy', 'Stand-up, improv and sketches.', 'culture'),
  ('cooking', 'Cooking', 'Recipes, kitchens and shared meals.', 'lifestyle'),
  ('fashion', 'Fashion', 'Style, thrifting and sustainable wardrobes.', 'lifestyle'),
  ('film', 'Film', 'Cinema, series and weekend watch parties.', 'arts'),
  ('fitness', 'Fitness', 'Running, climbing, yoga and more.', 'lifestyle'),
  ('gaming', 'Gaming', 'Co-op nights, indies and esports.', 'culture'),
  ('languages', 'Languages', 'Practising and swapping languages.', 'culture'),
  ('music', 'Music', 'Discovering artists, playlists and live shows.', 'arts'),
  ('nature', 'Nature', 'Hiking, camping and the outdoors.', 'outdoors'),
  ('photography', 'Photography', 'Cameras, street shots and darkrooms.', 'arts'),
  ('science', 'Science', 'Space, biology and how things work.', 'tech'),
  ('sports', 'Sports', 'Watching, playing and talking sport.', 'lifestyle'),
  ('technology', 'Technology', 'Software, hardware and the future.', 'tech'),
  ('travel', 'Travel', 'Places to go and stories from the road.', 'lifestyle')
ON CONFLICT (slug) DO NOTHING;
