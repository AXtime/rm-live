# RM Live (live.axti.me) features

RM Live is the online companion to AXti.me RM. RM runs an autocross event on a laptop at the site with no internet needed. When that laptop does have internet, RM can also push the event to RM Live, so anyone anywhere can watch results as they happen, and clubs get a few cloud services around the software.

This page lists what the current RM Live (version 0.4.2, last changed July 2015) does, screen by screen, organized by who uses it. It describes the old app as it is, including the parts that are hidden, half-built or broken, so that nothing is lost by accident in the rebuild. The technical inventory with feature IDs, routes, data and open questions is [conversion/feature-parity.md](../conversion/feature-parity.md); keep the two in step.

## Built so far in the new app

- **Accounts (L1).** Anyone can create an account with their name, email and a password of at least 10 characters. RM Live emails a link to confirm the address (valid 3 days), which asks for the account's password so nobody can confirm an account someone else started with their address. Signing up again with an address that was never confirmed sends a "finish setting up" link to choose the password instead. People can log in before confirming, but must confirm before they can register or manage a club. Forgot password sends a reset link (valid 1 hour) that also logs out every other device. On the account page people change their name or password and log out. A login on the platform and a login on a club's site are separate. When the server has a Cloudflare Turnstile key, the sign-up, log in, password reset, claim and invitation forms also check that a person is sending them; most people see nothing, and Cloudflare shows a box to tick only when it isn't sure.

- **Clubs and people (L2, server part).** A person with a confirmed email registers a club on live.axti.me: name, short name, web address on axti.me (with suggestions), website, sanctioning body and time zone. A club that clearly already exists is refused with "ask its Admin to invite you"; one that looks close, or uses a sanctioning-body or brand name such as `scca` or `porsche`, waits for Chris's approval. Otherwise it goes live at once, and the person becomes its first Admin and gets the club key for RM, shown once. Admins invite people by email as Admin or Manager; Managers can see the club's people and key but not change them. Every change to a club's people or key is logged and emailed to all its Admins, and a club always keeps at least one Admin. Logins are per site, so a "manage this club" link carries the login from live.axti.me to the club's address. Pages (L2b): **Register a club** at live.axti.me/clubs/new; **Your clubs** on the account page; the invitation page at `<club>.axti.me/invite`; and `<club>.axti.me/admin` with the club's people, invitations, key and history.
- **Results from RM 3 (L3a, server).** With the club key pasted into its live results settings, RM 3 can check the key (it shows the club's name) and send each published event: drivers, runs and the event's stats, and every change after that. Only what a results sheet shows is kept: names, car, number, class, times and ranks, never contact details, member ids, notes or payments. Each event gets an address on the club's site such as `nwr.axti.me/e/2027-04-11-season-opener`, which RM shows; it stays the same if the event is renamed. Retries and late or repeated sends are harmless, and after RM restores a backup it sends each event whole again. The pages that show these results come in L5.
- **Results for viewers (L3b, server).** A club's address lists its events and serves each event's drivers, runs and stats, and pushes every change to open pages as it arrives from RM, so the live page (L5) updates without reloading. Events RM removed don't show. Details for developers: [public-api.md](public-api.md).
- **RM 2.3 keeps working (L4a).** Laptops still on AXti.me RM 2.3 publish live results as before, with a separate RM 2.3 key made on the club admin page and entered as RM 2.3's Cloud Key. Their events look and update like RM 3's. RM 2.3's version check is told it is up to date. Posted results reports and cloud backups from RM 2.3 come next (L4b, L6).
- **Posted results reports (L4b, server).** RM 2.3's "upload results" button works again: the report is kept, one per event, and RM 2.3 is given its permanent link. Posting the event again replaces it at the same link. Pages to view reports come in L5b.
- **Live results pages (L5a).** A club's address lists its events with today's on top. Each event's page shows next up and the latest runs, Overall, Class (one class or ALL) and PAX standings with gaps, top times, driver search and a driver's runs, and updates by itself as RM sends runs. A watch list of drivers is kept on your device for each event. It stays as the final results after the event. Not yet built: the platform home's today's events and club list, posted results reports and the embed widget (L5b, after L4).
- **Platform home and posted results (L5b).** live.axti.me shows today's live events in every club, results posted in the last week and the clubs on RM Live. Posted results sheets have their own pages, `/results` and `/results/<id>`, shown safely in a frame.
- **Live results on a club's website (L5c).** The club admin page gives a snippet to paste into the club's own website. It shows the current event's live standings and keeps updating, with options for PAX, one class, how many drivers and a light or dark look.
- **Cloud backups (L6).** RM 3 and RM 2.3 can save the club's data to RM Live and restore it from there, as RM 2.3 always could. Backups are encrypted on the server. Admins and Managers see them on the club admin page, where they can download or delete one. Old RM 2.3 backups from the previous site come back in L7.
- **Backups from the old site (L7).** The RM 2.3 backups saved to the old live.axti.me are kept. A club's Admin brings theirs over by entering the club's old cloud key from RM 2.3 on the backups page. The backups then list with the club's own, with the date RM made them, and the key becomes the club's RM 2.3 key, so laptops still set up with it keep working. Backups nobody has claimed are only visible to the site admin, who can give an old club's backups to a club that lost its key.
- **Club admin (L8).** The club admin page now also has the club's details, which Admins can change (a new name can't look like another club's, and every change is emailed to the Admins); the club's events, which Admins and Managers can hide from the public pages or ask RM to send again, and Admins can delete; the club's posted results, which can be deleted; and steps for connecting RM 3 and RM 2.3.
- **Site admin (L9).** On live.axti.me, site admins see every club (status, the RM version that last sent results and when, people, events, posted results, backups and their size) and can suspend or reactivate one, merge a club that was registered twice into the other, or delete a suspended club. They see every account and can disable one or make it a site admin. They see the whole history, and can email the Admins of every club; each email has a link to stop them. Only an account that has confirmed its email can be made a site admin. The first site admin is made on the server with `npm run db -- site-admin <email>` (L17), which prints a one-time link to set the password when the account is new.
- **Site admin area (L23).** The site admin page has tabs: Overview, Clubs, Accounts, Storage, Mail and History. The Overview says first what needs a site admin (clubs waiting for approval, clubs with no Admin, reported photos, unclaimed old backups, and server problems such as a failed or late nightly copy or email not going out), then how many clubs, accounts and events there are, the space they use, and how the server is doing, with the published commit and a link to compare it with `main` on GitHub.
- **Site admin accounts (L24).** The Accounts tab filters accounts (site admins, email not confirmed, disabled, old-site accounts not back yet), and each account has its own page with its clubs, sign-ins and history. From there a site admin can email the person a password-reset link or a new verification email (sent to their own address, never shown), sign them out everywhere, move them to a new address (it changes only when they follow the link sent there and enter their password; the old address is told), or delete the account for a privacy request; the history then shows "deleted account" in place of their name and address. An account that is a club's only Admin can't be deleted until the club has another.
- **Site admin clubs (L25).** The Clubs tab sorts clubs into Active, Waiting for approval, Unclaimed (from the old site) and Suspended, lists clubs that look like duplicates, and each club has its own page: its details, people, RM computers, keys, events, space used and history. From there a site admin can move a club to a new web address, add an Admin by email (for a club whose Admins are gone: they become Admin when they follow the invitation's link), remove someone (the last Admin only after confirming), stop a leaked key working, show or hide a claimed club's old results, and delete an unclaimed old-site club without suspending it first. Merging shows both clubs side by side before it happens.
- **New web address for a club (L25).** A club's Admins can change its web address on the club admin page (site admins can for any club). The old address keeps sending people to the new one, so shared links still work, and no other club can take it. RM keeps working without a change, and every Admin is emailed.
- **Site admin storage (L26).** The Storage tab shows the space cloud backups, photos and photo backups take, in all and per club against each club's photo limits; the last two weeks of nightly database copies and any problems; files waiting to be removed, with a Try now button; and which clubs have results from the old site (shown or hidden) or events they hid. Unclaimed old backups and timer captures are below.
- **Site admin mail and history (L27).** The Mail tab says how mail goes out: whether Amazon SES is still in the sandbox (when only verified addresses get mail), whether sending is on, and how much of the day's quota is used. It lists what went out in the last 90 days by kind (password resets, invitations, news and so on), with failures, but never addresses or messages. The History tab can be narrowed to one club, one account, a kind of change or a date range, and each entry links to its club and account.
- **Launch (L10).** A privacy page, linked from every page's footer, says what RM Live keeps and why. Behind the scenes the database is copied to file storage every night, encrypted, and the site admins are emailed if that fails or the certificate is about to run out.
- **My clubs menu.** Logged in, the header has a **My clubs** menu with each club the person belongs to and their role there, leading to the club's site (logged in there too when opened from live.axti.me). Clubs that have no site yet say why: waiting for approval, turned off, from the old site and not claimed, or a rejoin request waiting for the club's Admins. It ends with Manage your clubs (the account page) and Register a club. On phones it is an account button that also holds your account and, on a club's site, RM Live home, so the club's name fits.
- **Links to the other AXti.me sites.** Every page's footer links AXti.me, Docs, Download RM (RM's releases on GitHub) and RM on GitHub, beside RM Live's own source code and privacy page. On a club's address the header has an **RM Live home** link (**RM Live** on phones) back to live.axti.me, since the logo leads to the club's own home.
- **The old site's results come back (L11).** A 2020 copy of the old live.axti.me's database is brought in: its clubs, their past events and posted results sheets, and the accounts that ran them. None of it is public. A club comes back when one of its old Admins takes their account back (by asking for a password-reset email, which proves the address is theirs) and claims it, or when anyone with the club's old RM 2.3 cloud key claims it. Both start at "Claim your old account and club" (`/claim`), linked from the home page, the login and reset pages, and the account page while a club is waiting: enter the old account's email for a link that sets a new password (the page always says it was sent), or log in and enter the cloud key. Six steps show where you are: confirm your email, choose a password, pick your club, choose its web address (free to change until the club is back; after that its Admins can move it, L25), decide whether its old results are public now, and explore the club (its admin page and its own page). The club then goes live with a new RM 3 key, laptops still set up with the old cloud key keep working, and its RM 2.3 backups from the old site come with it. Its old events and results stay hidden until an Admin chooses "Show them" on the club admin page; from then on, old `live.axti.me/results/…`, `/live/…` and `/club/…` links lead to them. Someone registering a club that matches one waiting to be claimed is pointed to claiming instead. Whoever brings a club back decides who else runs it: its other Admins from the old site see it under "Already back" on the claim page and press **Ask to rejoin**; the club's Admins get an email and, on the People card of the club admin page, let them in as Admin or Manager, or decline. Phone numbers, passwords, member ids and contact details were not brought in.
- **Connecting RM without copying keys (L12, server).** RM 3 can connect to its club with one button: RM shows a short code and opens live.axti.me, where one of the club's Admins approves it, and RM gets the club's key by itself. A computer that can't reach the internet uses a connect code an Admin makes on the club admin page (it works for 7 days, once). Every computer a club connects gets the same key, so connecting a new one never cuts off another, and every connection is emailed to the club's Admins. The club admin page will list the connected computers. The pages for this come in L13.
- **Connecting RM: the pages (L13).** RM's Connect button opens live.axti.me/link/<code>. After logging in, an Admin sees the computer's name and the code, picks the club and presses Connect; RM finishes by itself. Someone with no club yet registers one from there, filled in from what RM sent, and registering it also connects RM ("Also connect <computer> to this club", ticked by default), with no second Connect press. "Not my computer" turns it down. If RM came from RM 2.3 with the club's old cloud key and the club is waiting on RM Live from the old site, the page offers to claim it. The club admin page has a "Computers running RM" card: every connected computer with when it was last heard from, Remove, and a connect code for a computer that is offline while it is set up.
- **Notifications for followed drivers (L16, web push).** On an event's page, a driver's runs have "Notify me of their runs". That phone or computer then gets a notification as each of the car's runs finishes, with the time, cones and class place, and a follow-up if the run changes afterwards (cones added, a DNF). Tapping it opens the event. Nothing is sent for runs that finished more than 5 minutes before RM Live heard of them, and nothing twice. What the event announces comes the same way (L36): a message to everyone goes to all its followers, "Blue: head to grid" only to those following a car in Blue, each once, only on the event's day, and at most five in five minutes; messages from before someone followed aren't sent. It works in Chrome, Edge, Firefox and Samsung Internet on Android and computers, and in Safari on a Mac. On iPhone and iPad, Apple allows it only once the site is added to the Home Screen and opened from there, and the page says so. No account is needed; follows end a week after the event. The iPhone app (later) will use the same follows.
- **Event photos (L19).** When the club's RM sends photos (approved at the event), the event's page gets a **Photos** tab next to Results: thumbnails, which can be narrowed to one car, and a large view with previous and next (swipe on a phone, arrow keys on a computer) showing the caption, the cars in the photo and who took it. New photos appear without reloading. A driver's info shows their car's photo from check-in or tech and "Photos of this car". Clubs choose on RM whether event photos and car photos go to RM Live at all. The club's home shows its newest photos, each opening its event's Photos tab.
- **Photos for club admins (L20).** Anyone looking at a photo can press **Report**, say why (they're in it and want it taken down, it shouldn't be shown, or something else) and add a note; the club's Admins get an email, once while the photo has reports waiting. The club admin page has a **Photos** card: how much of the club's photo space is used (50 GB by default), the reports waiting (hide the photo, or keep it showing), and each event's photos. Admins and Managers hide a photo or show it again; Admins delete one or all of an event's. A hidden photo stays hidden even if RM sends it again; a deleted one also loses its files on RM Live, so it can't come back. Changes show on open pages without reloading.
- **Photo backups (L21).** RM can keep the club's full-size photo originals, and the photos it doesn't show publicly, on RM Live as a backup. They're encrypted like cloud backups, only the club's RM can fetch them, and they never appear on any page. The Photos card shows how many there are and the space they use (100 GB per club by default).
- **Multi-day events (L22).** When a club runs one competition over two or more days in RM 3, each day's page on live says so ("Turkey Trot Weekend, Day 2 of 2") and links the other days. From day 2 on, the page opens on **Combined** results (Overall, Class, PAX) with each day's best and the total, as RM placed them; drivers of an earlier day who didn't come back are listed too, without a place, linking to the day they drove ("Day 1 only"). **Day 2 only** shows the day by itself, and the driver dialog shows the combined places. The club home lists the days of one event on one row, led by the combined leader, with a link to each day; the featured event goes by the whole event's name with a Combined lead tile. Notifications for followed drivers add the combined class place ("3rd in STR, 2nd combined").
- **Timer captures from RM's timer test (L33).** RM's timer test records what a club's timer sends while volunteers follow guided steps, and its **Send to AXti.me** button uploads the recording here from an RM paired with the club (it sends the club's key; an RM that isn't paired offers **Download and email** to captures@axti.me instead). The club gets a receipt such as `CAP-7K3Q-M9XA` to quote when they write to us. Captures are private: they're encrypted, only site admins see them (a **Timer captures** card on the site admin page lists each one with its timer, club, note and files, to download or delete), and they're never published or sent anywhere else. The sender agrees they may be used, anonymized, as test data; a developer picks by hand the few that become test fixtures. Each is at most 5 MB, and one address or one club may send 10 an hour. Live reads every upload through before keeping it (only the files RM writes, each one parsed) and keeps a zip it builds again from what it read, never the upload as it came; site admins can stop a club sending more (**Stop club** on the card). RM's event-day recordings come the same way, from **Send to AXti.me** on an RM event page: an anonymized recording of the day (up to 10 MB), listed on the same card as an "event-day recording", private like the rest.
- **Old results sheets as results (L34).** A posted RM 2.3 results sheet now opens like an event's results page: Overall, Class (one class or ALL) and PAX with gaps, a driver search, a watch list, and each driver's runs with cones, DNF, OFF and reruns. The view, class and open driver are in the address, so a link shares them. "Original sheet" opens it as RM made it, and a sheet that can't be read is shown that way, as before. Drivers without a time were never on the sheet, so they aren't listed.
- **Announcements and the run group on course (A6).** What the Time Keeper or an admin announces in RM, to everyone or one run group ("Blue: head to grid"), shows on top of the event's page as soon as RM sends it, for as long as they chose (30 minutes, 2 hours or all day). Viewers can close one on their own device, and earlier messages stay in a list. The event page and the club home also name the run group on course. Only on the day of the event, by the club's time zone. Messages are written in RM only.
- **The club home, redesigned.** A club's address opens on a page about the club: its short name as a badge, name, sanctioning body, how many events this season and its website, with tabs to Events, Standings and the results archive and a Share button. Below, the event of the day leads (live, with its session, top time, top PAX and latest run, updating as RM sends runs) or, between events, the latest results (top time, top PAX, top woman). Beside it: the season standings' top five on PAX (or each class's leader), the drivers you follow at today's event (from the event page's watch list or notifications) with their places, recent photos and a note on where the times come from. The events are listed one season at a time with each one's number, date, place and who set the top time, and every season can be picked however many events the club has (a list to choose from past six seasons); the posted RM 2 results sheets are counted per season, all of them, each season linking to its sheets. The club's `/results` page shows one season at a time with a season picker, so every sheet can be reached. On a phone it is one column, most useful first.
- **Live links instead of posted results pages (L38).** RM Live no longer keeps HTML results pages posted from RM, so drivers' choices on RM Live about how their name shows apply to every result it shows (Chris, 2026-12-19). RM 2.3's **Post Results** button now answers with the event's live results page as "the link" when RM 2.3 has sent the event as live results, and otherwise explains how to turn on Online Live Results for it. On the club admin page, **Share** beside each event gives its link and the code to embed its results on the club's website. Results pages posted before (and the old site's) stay, and can still be deleted.
- **Results views: Table, Classes and Live (L39).** An event's page has one header line: back to the club, the event's name with its season, place and date, buttons for **Table**, **Classes** and **Live**, and the run count with when it last updated (two lines on a phone). The view is in the address (`?view=classes`), so a link shares it. **Table** is the standings with every driver's runs lined up under Run 1, Run 2… and the best run outlined in orange. **Classes** shows the top time of the day large and each class as a card with its first six drivers ("All 12 in SS" for the rest); on a phone, one class at a time with Previous and Next. **Live** shows the drivers on your watch list as cards (class place, best, last run and how far to the driver ahead) and a **Just finished** feed of what each run did ("Now P3 in SS", ▲2, "No improvement") beside the standings and top times. Car numbers show in orange.

## Decided for the rebuild (2026-12-08)

- **Both RM 3 and RM 2.3 keep working.** RM 2.3 clubs can keep streaming live results and using cloud backups without updating RM. (Posting results pages stopped in L38: Post Results gives the event's live link instead.)
- **Licenses go; clubs register themselves.** A person signs up, verifies their email and registers their club, becoming its first Admin. The site stops duplicate clubs (near matches wait for Chris's approval) and stops anyone taking over an existing club: people join a club only by invitation from one of its Admins, and every change to a club's people or key is emailed to all of its Admins.
- **Invitations with roles.** An Admin invites people by email as **Admin** (people, key, club details) or **Manager** (events, results, backups). One account can belong to several clubs.
- **Software downloads go.** RM releases are published elsewhere now that RM is open source.
- **Cloud backups stay**, holding the club's RM data only, and RM can **restore from a cloud backup** from inside RM.
- **Old cloud backups come along.** RM 2.3's cloud backups are still on AWS. They move to the new site and are matched to each club when it registers, so clubs can still restore them from RM. The old live and posted results are gone. Later, the backups could also fill in each club's past results.
- **Later:** club members sign up themselves and link their account to their driver records by email, so they can see their past events and seasons; and clubs can import results from other timing software such as Pronto and AXware. The first version is built to leave room for both.

The details, and the questions still open, are in [conversion/feature-parity.md](../conversion/feature-parity.md#decisions-2026-12-08).

- [Who uses RM Live](#who-uses-rm-live)
- [Spectators and drivers (no login)](#spectators-and-drivers-no-login)
- [What RM (the timing laptop) does with RM Live](#what-rm-the-timing-laptop-does-with-rm-live)
- [Club admins](#club-admins)
- [Registered users](#registered-users)
- [Site admin (Chris)](#site-admin-chris)
- [Emails and text messages](#emails-and-text-messages)
- [Half-built, hidden or broken](#half-built-hidden-or-broken)

---

## Who uses RM Live

| Who | How they get in | What they do |
|---|---|---|
| **Spectators and drivers** | No login | Watch live results, look up a driver, keep a watch list, read posted results |
| **RM, the timing laptop** | The club's **cloud key**, a secret string entered in RM's club settings | Streams live results, posts the final results report, uploads and restores backups, checks for and downloads new versions |
| **Club admin** | Email and password, account created by Chris when the club buys RM | Downloads RM, sees the club's cloud backups, manages the club's synced events |
| **Registered user** | Email and password (registration is switched off in the page, see below) | Edits a profile; nothing else yet |
| **Site admin** | Email and password with the admin role | Manages clubs, users, software builds, posted results, events and backups; emails customers |

## Spectators and drivers (no login)

### Home page
- **Today's Live Events**: every event that RM is streaming today, shown as a tile with the event number, the club name and the location. Tapping a tile opens its live results. "Today" was worked out on Pacific time; the new site uses each club's own time zone.
- **Recent Results**: the five most recent results reports that clubs posted in the last 7 days, with event number, club and date, plus a **View All** link.
- A **Features** section that advertises Online Live Results, Cloud Sync, Cloud Backups and Software Download.
- Top menu: Today's Events, Recent Results, Log In, Register. Footer shows the copyright and the site version.
- **New site:** a welcome banner with the AXti.me car that slides between two messages every 8 seconds (your club's results, standings and photos live from the timer, with a "2 events on today" badge; then "Used the old live.axti.me?" with the Claim button), with dots to pick one and a Pause button, holding still under the pointer, during keyboard focus and with reduced motion, counts of today's events, this week's results and clubs, live-today and recent-result tiles (with a calendar date), a three-step "How it works", a grid of what RM Live does (live results, ticker and next up, watch list, every run, event results, cloud backups, club pages, the embed widget, and season standings), a searchable club list, and a "Run a club?" box with Register and Claim links. It fits phones, tablets and laptops, in every theme.

### Season standings (new site)
- `/standings` on a club's address shows the latest season; `/standings/<year>` any season RM sent. RM 3 works the standings out and sends them; the site never computes points.
- **Class**, **PAX**, **Ladies** and **Rookies** boards (the last two only when anyone is on them), a class filter, and a driver search.
- Each driver's place and how it moved since the event before (▲2, ▼1, new), the total with drops (and every event's total under it when they differ), events attended, and each event's points, dropped ones struck through. Drivers short of the events to qualify are greyed and marked. Each event's column links to its live page when it is on the site.
- On a phone the event columns scroll sideways under a fixed place and name. The club home lists the club's seasons.

### Live results (`/live/<club>/<event>`)
This is the heart of RM Live: a phone-friendly page that updates by itself within a second or two of each run, without reloading.

- **Title and freshness**: season, event number and location, and "Updated: 2 minutes ago", which keeps ticking.
- **Connection spinner** in the top bar. It spins while the page has lost its connection; the tooltip says to refresh.
- **Ticker bar** across the top: the most recent 16 runs as small tiles showing the car number and the time, with "+2" for cones, or DNF, RERUN or OFF. Runs that improved the driver's best are highlighted, and a new run flashes in.
  - The first tile is **Next up**: the car number and class of the next car in the queue.
  - Tapping a run tile opens a drop-down: the driver's name and run number, whether the run improved them and by how much, how their overall, class and PAX places changed, and an **Add to Watch List** button.
- **Overall / Class / PAX** buttons switch the standings.
  - **Class** shows a row of class buttons, including **ALL**, which lists every class with a heading for each.
  - PAX classes show PAX time in the class view.
- **Standings cards**, one per driver: the place in the chosen view, all three places as "overall-class-PAX", car number, class, driver name, best time (or PAX time), and the gap to the leader and to the car ahead. Drivers with no time show **DNS**.
  - When a run changes the standings, the driver's card fades out and back in at its new place, and every other affected card updates its places and gaps.
  - Tapping a card opens a small menu: **Add to Watch List** and **Driver Info**.
- **Watch List**: drivers you chose to follow, kept in a cookie on your phone so it's still there next time. Each shows name, best time, car number and class, counted runs and all three places. A driver is highlighted while their car is in the queue. Tapping one gives **Remove**, **Driver Info** and **Scroll to** (jumps to their card).
- **Top Times**: Top Time of the Day (raw), TTOD PAX, Top Man, Top Woman (from the class's ladies flag), and three fun awards: **Cone Killer** (most cones), **Got Practice** (most reruns) and **Lost in the woods** (most DNFs).
- **By the numbers** (L37): when the club ticks **Share event stats on live.axti.me** in RM 3, the event page shows the day's counts: entries, drivers, first-timers, runs, cones, DNFs, reruns, runs per hour, runs per heat and classes by size, updating as RM sends runs. Only counts: never names, payments or check-in.
- **Search**: type a driver's name (any part) or exact car number; up to 10 matches show with the run group color and label. Choosing one opens Driver Info.
- **Driver Info**: name, car number, class, car description, the three places, and a table of every run: run number, time, penalty (cones, or cones by station such as "1 @ Station 4", or DNF/RERUN/OFF), how much the run improved their best, and their overall, class and PAX place after that run.
- Built for phones: big touch targets with fast taps, add-to-home-screen icons.

### Posted results
- **Recent Results** (`/results`): a table of the 20 most recently posted results reports: club, season and event number, name, when it was uploaded, event date, and a **View Results** link.
- **A results report** (`/results/<id>`): the full HTML results sheet that RM generated at the end of the event, exactly as RM made it. This is a permanent link clubs can share or embed. If a club posts the same event again, the link stays the same and the content is replaced.

### Club events (`/club/<club>`)
- Every event the club has streamed, newest first, as season and event number, date and location, with a **View results** button that opens the live results page (it keeps working after the event as a final results page).
- A **Delete** button also shows here, to everyone, but only a signed-in club admin or the site admin can actually delete.

### Today's Events page (`/today`)
- A "coming soon" page explaining live results. It doesn't list any events (the home page does that).

## What RM (the timing laptop) does with RM Live

All of these use the club's cloud key, which RM sends with each request.

- **Online live results**: while an event runs, RM sends:
  - the **whole event** (event details, every driver and their standings, every run, the car queue) when it starts streaming, and whenever it wants to resync;
  - each **new or edited run**, together with the driver's new standings and every other driver whose places changed;
  - each **deleted run**, with the same standings changes;
  - **queue changes**: the whole queue, a car added, or a car removed;
  - each **new or changed registration**.
  RM Live saves each change and pushes it to everyone watching that event. Data is compressed to save mobile data at the site. RM Live records how long each upload took and how big it was.
- **Post results**: at the end of the event, RM uploads its HTML results report, and RM Live answers with the permanent link to it.
- **Cloud backup**: RM uploads a backup file (a zip named with a label and the date and time), lists the club's cloud backups, downloads one to restore it, and deletes old ones.
- **Version check**: when RM starts, it tells RM Live its version, the computer's name and details, and the names of the clubs on that laptop, and gets back the latest released version number. RM Live keeps a log of these check-ins and the club's last version and check-in date.
- **One-click upgrade**: RM asks for builds newer than its own for its operating system (Windows or Mac) and 32 or 64 bit, then downloads the build file.

## Club admins

Menu: Downloads, Backups, Synced Events, profile, Log Out.

- **Downloads**: the list of public RM releases: version, build type (Complete installer, or Full Web App for manual upgrades), Windows or Mac, 32 or 64 bit, size, date, and a **Download** link (older builds show "Deprecated"). The page has OS / bits / build type pickers and a "Latest Release" box, but they don't do anything (see below).
- **Backups** (Your Cloud Backups): every backup RM uploaded for the club, newest first, with file name, label, date and size; click a name to download it.
- **Synced Events**: the club events page above, where a club admin can delete an event (after a confirm dialog that notes RM can sync it again).
- **Profile**: see below.

## Registered users

- **Profile**: name, mobile, email, club (read only), new password, and two check boxes: send me alert emails and send me alert text messages (new results, new releases). Changing the mobile number sends a 4-digit code by text message and asks for it on a **Verify your mobile** page. Changing the email is meant to send a verification link.
- "Clubs" and "Events" sections on the profile say "soon".
- **Log in** with email and password. The page also shows **Log in with Twitter** and **Log in with Facebook** buttons, greyed out, and a **Forgot Password?** link that goes nowhere.
- **Register** page: says RM Live is in beta and open registration isn't available yet; the Register button is greyed out.

## Site admin (Chris)

An **Admin** menu with: Admin Home, Tools, Synced Events, Users, New User, Builds, Clubs, Download History, Checkins, Posted Results, Backups, Send Email.

- **Admin Home**: big buttons to each admin page, and every club sorted by when its license expires ("in 3 months").
- **Clubs**: count of clubs and a table of each club's name, short name, cloud key, last RM version that checked in and when, purchase date and expiry date.
  - **New club** form: name, short name, cloud key, purchase and expiry dates, website, national body (PCA, SCCA, NASA…), plus an optional **primary contact** (name, email, a pre-generated password). Creating it also creates that person as the club admin and can send them the welcome email.
  - **Edit club**: the same fields plus an Active check box.
- **Users**: everyone with login type (Facebook, Twitter or email), ID, name, club, email, mobile, role and last login, with Edit links.
  - **New / edit user**: name, email, mobile, password (pre-generated for new users), club, role (User, Club Admin, Admin), enabled, and email/SMS alert flags.
- **Builds**: upload a new RM release (a zip) with version, build type (Complete, Full Web Site, Web Site), OS (Windows, OSX, All), bits (64, 32, All), Node version, release notes link, notes, public and beta flags, and **email all club admins** about it. The list shows enabled and public status, version, type, OS, bits, date, download count and size, with download, release notes, notes and delete buttons.
  - **Edit build**: change any field, enable or disable it (disabled shows as "Deprecated" to clubs).
- **Download History**: the last 50 downloads: whether from the site or from RM's upgrade, who, which build, version, type, OS, bits, size and date.
- **Checkins**: the last 500 RM version checks: club (or Unknown), IP address, date, version, club names on that laptop, computer name and computer details.
- **Posted Results**: every posted results report, with View and Delete.
- **Backups** (all clubs): a count and last backup date per club, and every backup file with club, label, size and date and a download link.
- **Synced Events** (all clubs): club, date, season, event number, location, with Results and Delete links.
- **Tools**: **Resend Club Welcome Email** to a chosen club's admins.
- **Send Email**: send an email to all club admins, all users or everyone, with `#name` and `#email` filled in for each person.

## Emails and text messages

- **Club welcome email** (HTML, from AXti.me Support): welcome note from Chris, link to the community forum, what RM Live offers, the login password, the club's **cloud key**, and installation steps.
- **New build email** to every club admin when Chris uploads a build and ticks the box: version, OS, bits, size, release notes link.
- **Bulk email** from the Send Email page.
- **Mobile verification** text message with a 4-digit code.
- **Email verification** link (broken, see below).

## Half-built, hidden or broken

These exist in the old app but don't work, or are switched off. They're listed so the rebuild can decide on each one.

- **Trash Talk chat** on the live results page: a message box that broadcasts to everyone watching the event. It's built but hidden.
- **Next Up** queue list and **Recent Finishes** list on the live results page: built but hidden (the ticker does the same job).
- **A stopwatch** on the Next Up ticker tile meant to count up from the car's start; RM Live never receives start signals, so it never runs.
- **Print** button on the live results page does nothing.
- **Downloads page** pickers and "Latest Release" box don't work; the page's script has an error.
- **Alerts** (results posted, new releases, "your ranking changed", "class ranking changed"): users can opt in, but nothing is ever sent.
- **Email verification** sends nothing and the link it would send leads nowhere.
- **Forgot password** has no page.
- **Open registration** and **Twitter / Facebook login**: greyed out in the pages, though the server still accepts them.
- **Club licenses**: purchase and expiry dates are stored and shown, but an expired or inactive club still works.
- **Disabled users** can still log in.
- **An older results page** (`/result/<id>`, with Raw / Class / PAX and a chart of each driver's runs) and its upload method from before Online Live Results; replaced by the live results page and no longer fed.
- **Driver page** and **All runs page** (`/driver/<id>`, `/runs/<id>`): stubs.
- **Upgrade download through the API**, a "post one run" API and a "features" page: placeholders that answer "not implemented" or nothing.
- **Admin Home** links "Backups" and "Checkins" per club go nowhere; the delete icon on the admin Backups page does nothing.
- Dates on many admin pages are shifted by a fixed 17 hours to look right in Pacific time.
