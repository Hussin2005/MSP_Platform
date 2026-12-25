-- A track can be closed: it stays in the catalog, it just takes no new applications.
-- (The new enum value has to be committed before it can be used - see the logic file that follows,
--  the same split the waiting application status used on Dec 4.)
alter type public.track_status add value if not exists 'closed' after 'published';
