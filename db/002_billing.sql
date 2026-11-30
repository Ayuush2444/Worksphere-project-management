CREATE TABLE organization_billing (
  org_id uuid PRIMARY KEY REFERENCES organizations,
  stripe_customer_id text UNIQUE,
  stripe_subscription_id text UNIQUE,
  status text CHECK (status IN ('trialing','active','incomplete','incomplete_expired','past_due','canceled','unpaid','paused')),
  checkout_id uuid UNIQUE,
  checkout_expires_at timestamptz,
  stripe_checkout_session_id text UNIQUE,
  checkout_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
