# Outgoings

Live at **https://outgoings.co.za** (landing page and waitlist). The app itself is at **https://outgoings.co.za/app/**.

Expense and subscription tracker that installs as an app on Windows, Mac, Android and iPhone.
Your entries sync through your own Supabase project, so every device shows the same data.

- **Overview:** this month's spending, subscription cost per month and year, renewals due in the next 30 days, spending by category, and the last 6 months.
- **Expenses / Subscriptions:** add, edit, delete and search. **Log payment** on a subscription records the expense and moves the next payment date forward.
- **Import:** upload a bank statement CSV. Columns are detected automatically, or you match them once and the app remembers the layout. Merchants are categorised by keyword and by the categories you've used before. Duplicates and transfers between your own accounts are unticked for review.
- Works offline for viewing. Saving needs a connection.

## 1. Set up Supabase (once, about 5 minutes)

1. Create a free account and a new project at https://supabase.com.
2. Go to **SQL Editor > New query**, paste the contents of `supabase/schema.sql`, and click **Run**.
3. Go to **Project Settings > API**. Copy the **Project URL** and the **anon public** key into `config.js` (at the site root; the app and the landing page both read it).
   The anon key is safe to publish: row level security limits every user to their own rows.
4. Go to **Authentication > URL Configuration** and set **Site URL** to the app's address, e.g. `https://outgoings.co.za/app/`, and add it under **Redirect URLs**. The confirmation email links there.

## 2. Host it

Any static host with HTTPS works. HTTPS is needed for installing.

- **GitHub Pages:** push this folder to a repository, then **Settings > Pages > Deploy from branch** (`main`, root). On a free GitHub plan the repository must be public. That's fine: it contains no secrets.
  - **Custom domain:** the `CNAME` file holds `outgoings.co.za`. At the registrar, the domain has A records for `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153`, and `www` is a CNAME to `notdeshlan.github.io`. Turn on **Enforce HTTPS** in **Settings > Pages** once the certificate is issued.
- **Netlify or Cloudflare Pages:** drag the folder onto their deploy page.

To try it locally first: run `npx serve .` in this folder and open http://localhost:3000/app/ (the landing page is at http://localhost:3000/). Signing in works on localhost too.

## 3. Create your account and lock sign-ups

1. Open the app, choose **Create an account**, and confirm the email Supabase sends you.
2. In Supabase, go to **Authentication > Providers > Email** (or **Sign In / Providers**) and turn off **Allow new users to sign up**, so nobody else can create an account on your project.

## 4. Install on each device

- **Windows / Mac (Chrome or Edge):** click the install icon in the address bar, or **Account > Install Outgoings** in the app.
- **Android (Chrome):** menu > **Install app** (or **Add to Home screen**).
- **iPhone / iPad (Safari):** Share button > **Add to Home Screen**.

## Landing page and waitlist

The site root is the pre-launch page: `index.html`, `landing.css`, `landing.js` and `privacy.html`. The waitlist form posts to Supabase using the key in `config.js`.

1. In Supabase **SQL Editor**, run `supabase/waitlist.sql` once. Visitors can only add themselves. Nobody can read the list with the public key.
2. Fill in your name and contact email where `privacy.html` shows highlighted placeholders.
3. Optional, an email to you for every sign-up: follow the steps at the top of `supabase/waitlist-alerts.sql` (a free Resend account, two Vault secrets), then run the file.
4. Share links with `?ref=` so you can see which channel worked, e.g. `https://outgoings.co.za/?ref=mybroadband`. Read results in **Table Editor > waitlist**, or with the queries at the bottom of `waitlist.sql`.

## Notes

- **Free Supabase projects pause after a week with no activity.** If the app says it can't load your entries, open the Supabase dashboard and click **Restore project**. Your data is kept.
- **Absa statement:** in online banking or the app, download your transaction history as CSV. PDF statements aren't supported.
- **Updating:** after you change any file, bump `VERSION` in `app/sw.js` so installed copies pick up the new version.
- **Files:** the app is in `app/`: `index.html` (layout), `styles.css`, `app.js` (app logic), `csv.js` (statement parsing and categories; pure functions), `sw.js` (offline cache, scoped to `app/`), `manifest.webmanifest`, `vendor/supabase.js` (supabase-js 2.45.4). Shared at the root: `config.js`, `icons/`. Landing page at the root: `index.html`, `landing.css`, `landing.js`, `privacy.html`.
