-- Harden first-time member account linking.
-- Require a verified auth email, serialize attempts per email, and return clear
-- outcomes for missing, duplicate, or already-linked member profiles.
CREATE OR REPLACE FUNCTION public.link_member_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid;
  v_email text;
  v_member uuid;
  v_member_auth_user uuid;
  v_matches integer;
  v_email_confirmed_at timestamptz;
BEGIN
  v_user := auth.uid();
  v_email := lower(btrim(COALESCE(auth.jwt()->>'email','')));

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'You must be logged in.';
  END IF;
  IF v_email = '' THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','Your login account does not contain an email address. Please contact reception.');
  END IF;

  SELECT email_confirmed_at INTO v_email_confirmed_at
  FROM auth.users
  WHERE id = v_user AND lower(btrim(COALESCE(email,''))) = v_email;

  IF v_email_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','Please verify your email address before connecting your gym membership.');
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('member-link:' || v_email, 0));

  SELECT id INTO v_member
  FROM public.members
  WHERE auth_user_id = v_user
  LIMIT 1;

  IF v_member IS NOT NULL THEN
    RETURN jsonb_build_object('success',true,'already_linked',true,'linked',true,'member_id',v_member);
  END IF;

  SELECT count(*)::integer INTO v_matches
  FROM public.members
  WHERE lower(btrim(COALESCE(email,''))) = v_email;

  IF v_matches = 0 THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','No gym member profile was found for this email. Please ask reception to confirm the email on your membership.');
  END IF;

  IF v_matches > 1 THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','Multiple gym records share this email. Ask reception to correct the duplicate contact details before signing in.');
  END IF;

  SELECT id, auth_user_id INTO v_member, v_member_auth_user
  FROM public.members
  WHERE lower(btrim(COALESCE(email,''))) = v_email
  LIMIT 1
  FOR UPDATE;

  IF v_member_auth_user IS NOT NULL AND v_member_auth_user <> v_user THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','This gym profile is already connected to another login. Please contact reception to verify and recover your account.');
  END IF;

  UPDATE public.members
  SET auth_user_id = v_user
  WHERE id = v_member AND auth_user_id IS NULL
  RETURNING id INTO v_member;

  IF v_member IS NULL THEN
    RETURN jsonb_build_object('success',false,'linked',false,'reason','Your membership is being connected by another request. Please sign in again.');
  END IF;

  RETURN jsonb_build_object('success',true,'linked',true,'member_id',v_member);
END;
$function$;

REVOKE ALL ON FUNCTION public.link_member_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_member_account() TO authenticated;
