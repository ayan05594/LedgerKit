ALTER TABLE public.standalone_reimbursement_receipts
  ADD COLUMN account_id text REFERENCES public.accounts(id) ON DELETE SET NULL;

CREATE INDEX standalone_receipt_account_idx
  ON public.standalone_reimbursement_receipts(account_id);

CREATE TABLE public.expense_reimbursement_receipts (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  expense_id text NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  account_id text REFERENCES public.accounts(id) ON DELETE SET NULL,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  received_at text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at text NOT NULL
);

CREATE INDEX expense_reimbursement_receipt_user_idx
  ON public.expense_reimbursement_receipts(user_id);
CREATE INDEX expense_reimbursement_receipt_expense_idx
  ON public.expense_reimbursement_receipts(expense_id);
CREATE INDEX expense_reimbursement_receipt_account_idx
  ON public.expense_reimbursement_receipts(account_id);

ALTER TABLE public.expense_reimbursement_receipts ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.ledgerkit_record_standalone_receipt(
  p_user_id text,
  p_reimbursement_id text,
  p_receipt_id text,
  p_amount_paise integer,
  p_account_id text,
  p_received_at text,
  p_note text,
  p_created_at text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  expected_amount integer;
  already_received bigint;
  is_written_off boolean;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RAISE EXCEPTION 'A user is required.' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Receipt amount must be positive.' USING ERRCODE = '22023';
  END IF;
  IF p_account_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.accounts WHERE id = p_account_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Receiving account not found.' USING ERRCODE = '23503';
  END IF;

  SELECT expected_paise, written_off
  INTO expected_amount, is_written_off
  FROM public.standalone_reimbursements
  WHERE id = p_reimbursement_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reimbursement not found.' USING ERRCODE = 'P0002';
  END IF;
  IF is_written_off THEN
    RAISE EXCEPTION 'A payment cannot be recorded for a written-off reimbursement.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(sum(amount_paise), 0)
  INTO already_received
  FROM public.standalone_reimbursement_receipts
  WHERE reimbursement_id = p_reimbursement_id AND user_id = p_user_id;

  IF already_received + p_amount_paise > expected_amount THEN
    RAISE EXCEPTION 'Payment cannot exceed the outstanding reimbursement amount.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.standalone_reimbursement_receipts (
    id, user_id, reimbursement_id, account_id, amount_paise, received_at, note, created_at
  ) VALUES (
    p_receipt_id,
    p_user_id,
    p_reimbursement_id,
    p_account_id,
    p_amount_paise,
    p_received_at,
    COALESCE(p_note, ''),
    p_created_at
  );

  RETURN p_receipt_id;
END;
$$;

CREATE FUNCTION public.ledgerkit_record_expense_reimbursement_receipt(
  p_user_id text,
  p_expense_id text,
  p_receipt_id text,
  p_amount_paise integer,
  p_account_id text,
  p_received_at text,
  p_note text,
  p_created_at text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  expected_amount integer;
  already_received integer;
  is_reimbursable boolean;
  current_status text;
BEGIN
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Receipt amount must be positive.' USING ERRCODE = '22023';
  END IF;
  IF p_account_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.accounts WHERE id = p_account_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Receiving account not found.' USING ERRCODE = '23503';
  END IF;

  SELECT reimbursement_expected_paise, reimbursement_received_paise, reimbursable, reimbursement_status
  INTO expected_amount, already_received, is_reimbursable, current_status
  FROM public.expenses
  WHERE id = p_expense_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reimbursement not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT is_reimbursable OR expected_amount <= 0 OR current_status = 'written_off' THEN
    RAISE EXCEPTION 'Expense is not reimbursable.' USING ERRCODE = '23514';
  END IF;
  IF already_received + p_amount_paise > expected_amount THEN
    RAISE EXCEPTION 'Payment cannot exceed the outstanding reimbursement amount.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.expense_reimbursement_receipts (
    id, user_id, expense_id, account_id, amount_paise, received_at, note, created_at
  ) VALUES (
    p_receipt_id,
    p_user_id,
    p_expense_id,
    p_account_id,
    p_amount_paise,
    p_received_at,
    COALESCE(p_note, ''),
    p_created_at
  );

  UPDATE public.expenses
  SET reimbursement_received_paise = already_received + p_amount_paise,
      reimbursement_status = CASE
        WHEN already_received + p_amount_paise >= expected_amount THEN 'settled'
        ELSE 'partial'
      END,
      reimbursement_note = CASE
        WHEN btrim(COALESCE(p_note, '')) <> '' THEN p_note
        ELSE reimbursement_note
      END,
      updated_at = p_created_at
  WHERE id = p_expense_id AND user_id = p_user_id;

  RETURN p_receipt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ledgerkit_record_standalone_receipt(
  text, text, text, integer, text, text, text, text
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ledgerkit_record_expense_reimbursement_receipt(
  text, text, text, integer, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledgerkit_record_standalone_receipt(
  text, text, text, integer, text, text, text, text
) TO service_role;
GRANT EXECUTE ON FUNCTION public.ledgerkit_record_expense_reimbursement_receipt(
  text, text, text, integer, text, text, text, text
) TO service_role;
