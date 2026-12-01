BEGIN;

-- Wikimedia now serves resized images from thumb.wikimedia.org as well as upload.wikimedia.org.
ALTER TABLE public.cems_place_photo DROP CONSTRAINT IF EXISTS cems_place_photo_url_check;
ALTER TABLE public.cems_place_photo ADD CONSTRAINT cems_place_photo_url_check
  CHECK (length(url) <= 2000 AND url ~ '^https://((upload|thumb)\.wikimedia\.org|images\.unsplash\.com|images\.pexels\.com)/');

COMMIT;
