# Phoebe + Jack: wedding RSVP site

A static site (plain HTML, CSS and JS, no build step) styled to match the Save the Date.

- `index.html`: the public page (hero, details, RSVP form)
- `admin.html`: the private guest-list page (sign-in required)
- `css/styles.css`: colours, fonts and layout. The palette is in the `:root` variables at the top.
- `css/admin.css`: extra styles for the admin page
- `js/config.js`: your Supabase connection settings (fill these in)
- `js/script.js`: countdown and RSVP form
- `js/admin.js`: the admin page
- `supabase/schema.sql`: sets up the database and its security rules

## Preview locally

Open `index.html` in a browser.

## The Casey font

The names, headings and buttons use **Casey** from Adobe Fonts. It is loaded by this embed link in the `<head>` of `index.html`:

```html
<link rel="stylesheet" href="https://use.typekit.net/mxv3tio.css">
```

The link belongs to a web project at fonts.adobe.com (My Adobe Fonts → Web Projects). Add the live site's domain to that project so the font loads there. If Casey ever fails to load, the site falls back to Lobster.

## How RSVPs work

Each invitation in your guest list gets a 6-character code, such as `K7P2QX`, and a personal link such as `https://your-site/?invite=K7P2QX`.

- A guest opens their link, or types their code into the RSVP form, and sees their name with the form already filled in.
- Their name is shown but can't be changed. Their email is filled in if you added one, and they can update it.
- They can bring up to the number of guests on their invitation, and can come back later to change their reply.
- Only invitations where you've ticked **Allow a plus one** are asked "Bringing a plus one?", with a box for the plus one's name. Everyone else never sees the question.
- Their reply goes straight into the database, and you see it on the admin page.

Nobody without a valid code can RSVP. Guests can only see and answer their own invitation.

## Setting up the database (once)

The guest list lives in [Supabase](https://supabase.com). The free plan is plenty for this.

1. **Create a project.** Sign up at supabase.com and create a new project. Any name and region work; pick London if offered.
2. **Create the tables.** Open **SQL Editor → New query**, paste in all of `supabase/schema.sql`, and click **Run**.
3. **Create your login.** Go to **Authentication → Users → Add user → Create new user**. Enter your email and a strong password, and tick "Auto Confirm User".
4. **Make yourself an admin.** Back in the SQL Editor, run this with your email:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
   Repeat for anyone else who should manage the list, after creating their login in step 3.
5. **Turn off public sign-ups.** In **Authentication → Sign In / Providers**, switch off "Allow new users to sign up". The admin page is safe even if you forget, because only accounts in the `admins` table can see anything, but there's no reason to leave it on.
6. **Connect the site.** In **Project Settings → API**, copy the **Project URL** and the **anon public** (or **publishable**) key into `js/config.js`. That key is designed to be public; the security rules in step 2 decide what it can do. Never put the `service_role` or **secret** key in the site.

**Already ran `schema.sql` before plus ones were added?** Run the whole file again. It adds the new columns and updates the functions without touching your guest list.

## Managing the guest list

Open `admin.html` (for example `https://your-site/admin.html`) and sign in. From there you can:

- Add invitations one at a time, or paste many at once (`Name(s), guests invited, email, plus one`, one per line, with `yes` in the last column to allow a plus one).
- **Copy link** for each invitation, to send to that guest.
- See every reply, with totals for guests coming (plus ones included), declined and awaiting.
- Edit an invitation, including recording a reply someone gave you by phone.
- Delete invitations, which also stops their link working.
- **Export CSV** for a spreadsheet of everything, with personal links included.

Set `siteUrl` in `js/config.js` to your live address so copied links point to the real site, even when you open the admin page somewhere else.

The admin page isn't linked from the public page, but the database is what keeps it locked down, not the page being hidden.

## Hosting

Because it's all static files, you can host it free on:

- **GitHub Pages**: push the repo, then go to Settings → Pages → deploy from the `main` branch.
- **Netlify**: drag the folder onto app.netlify.com/drop.
