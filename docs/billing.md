# Stripe sandbox billing

Organization owners can open **Billing** to view the Free and Team plans, start a Stripe-hosted sandbox checkout, and open Stripe's test customer portal to manage payment details or cancel. Team is a demonstrable subscription tier. Existing project features remain available to both plans. Use synthetic users, Stripe test cards, and test-mode Stripe resources.

1. In your Stripe sandbox, create a product called **WorkSphere Team** with one recurring monthly price. Copy the `price_…` ID. Enable the sandbox customer portal and configure it to allow cancellation and payment-method changes. Leave plan switching disabled, because WorkSphere expects the configured Team price.
2. In the local WorkSphere `.env`, set `STRIPE_SECRET_KEY` to your sandbox secret key, `STRIPE_TEAM_PRICE_ID` to your sandbox price, and `STRIPE_WEBHOOK_SECRET` to the signing secret for your sandbox event destination. These values stay server-side. Live keys are rejected.
3. In Stripe's sandbox, configure the event destination for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`. For local testing, Stripe CLI can forward events to `http://localhost:3000/api/v1/webhooks/stripe`. Use the signing secret printed by the current listener when using CLI forwarding.

   ```powershell
   stripe listen --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted --forward-to http://localhost:3000/api/v1/webhooks/stripe
   ```

4. Rebuild the local API and web service using the existing Compose project. The API applies the billing migration to your existing PostgreSQL database during startup.

   ```powershell
   docker compose -f compose.yaml -f compose.local.yaml up -d --build --wait api worker web
   ```

5. Sign in as an organization owner. Under **Billing**, choose **Start test checkout**. Complete Stripe's hosted flow using the official sandbox test card. Verify that the workspace changes to Team after the signed event arrives. Open **Manage test subscription**, cancel a test subscription, and verify the workspace reflects Stripe's new status when the cancellation takes effect.

## What is verified in the automated suite

The application saves checkout attempts before contacting Stripe and sends a stable provider idempotency key for retries and concurrent submissions. Returning from checkout does not activate Team. The webhook checks its timestamp and exact-body signature, rejects live events, matches the tenant and checkout or subscription reference, deduplicates deliveries, and retrieves the current subscription state from Stripe before changing the account. It logs billing status changes without logging provider credentials, payment fields, or checkout URLs. The application never collects test card details.

The tests use a controlled Stripe response fixture to cover those decisions and rollback on provider failure. A live sandbox round trip requires an external Stripe test account, configured price, and webhook access.

If a checkout attempt expires before the API saves the Stripe session reference, WorkSphere searches Stripe's sandbox for the matching organization and checkout attempt. A completed or still-open session blocks a new attempt. A new checkout can start when the search confirms no unfinished session exists.

Official references: [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment), [Stripe CLI](https://docs.stripe.com/stripe-cli/use-cli), [test cards](https://docs.stripe.com/testing), [customer portal](https://docs.stripe.com/customer-management).

