-- The sign-up page now asks for the whole profile (phone, university, academic year, and
-- optionally the department), so an application can be created as soon as the email is
-- confirmed instead of waiting for the student to finish the profile afterwards.
--
-- Confirming the email is the point where the account becomes real, so that is where the
-- details land on the profile. The profile only counts as complete when every value the
-- profile page requires is there and valid (the same rules complete_profile enforces), and
-- only then does apply_signup_applications write the applications. An account that confirms
-- with an incomplete profile still waits for the profile page, exactly as before.
--
-- Metadata is client-controlled, so each value is checked here before it is stored.

create or replace function public.apply_signup_answers()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := btrim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
  v_university text := btrim(coalesce(new.raw_user_meta_data ->> 'university', ''));
  v_year text := btrim(coalesce(new.raw_user_meta_data ->> 'academic_year', ''));
  v_department text := btrim(coalesce(new.raw_user_meta_data ->> 'department', ''));
  v_phone_ok boolean := v_phone ~ '^[+0-9 ()-]{7,20}$';
  v_complete boolean;
begin
  v_complete := v_phone_ok
            and char_length(v_university) >= 2
            and v_year in ('Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Graduate');

  update public.profiles p
     set phone = coalesce(nullif(btrim(coalesce(p.phone, '')), ''), nullif(v_phone, '')),
         university = coalesce(nullif(btrim(coalesce(p.university, '')), ''), nullif(left(v_university, 200), '')),
         department = coalesce(nullif(btrim(coalesce(p.department, '')), ''), nullif(left(v_department, 200), '')),
         academic_year = coalesce(nullif(btrim(coalesce(p.academic_year, '')), ''), nullif(v_year, '')),
         -- Completing the profile here is what lets the answers below become applications.
         profile_completed_at = case
           when v_complete then coalesce(p.profile_completed_at, now())
           else p.profile_completed_at
         end
   where p.id = new.id;

  -- Imported Google Form applications are claimed by phone, exactly as complete_profile does, so
  -- the profile page is not needed for that to happen.
  if v_phone_ok then
    perform public.claim_legacy_applications(new.id, v_phone);
  end if;

  perform public.apply_signup_applications(new.id);
  return new;
exception when others then
  -- Never let a sign-up detail block a confirmation.
  return new;
end;
$$;
revoke all on function public.apply_signup_answers() from public, anon, authenticated;

comment on function public.apply_signup_answers() is
  'At email confirmation: stores the profile details collected on the sign-up page, completes the profile when they are all valid, then turns the sign-up answers into applications.';
