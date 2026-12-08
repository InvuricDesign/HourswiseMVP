# After the build: things Ankit does (with Claude's help)

Kept up to date during the build. Claude walks through each item step by step when we get here.

- [ ] **Add the Supabase service role key to `.env.local`** on the Mac (never paste it in chat). Without it, daily check-ins
      are not sent, reminders and Missed don't run, the "answer from email without signing in" link doesn't work, and the
      end of day summaries aren't written. Everything else works. (Spec C Part 2, 8 Dec 2026)
- [ ] Set role titles (My availability and leave) and effort in hours on tasks, so workload and the forecast mean something. (Spec C Part 3)
- [ ] Before real users: a production timer that calls the scheduled jobs every few minutes (today they run only while the app runs). (Spec C Part 2)
