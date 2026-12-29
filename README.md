# GNP & Bingo — Games by Dawit.K

**Think fast. Guess smarter. Shout Bingo.**

Play live at [gnpapp.vercel.app](https://gnpapp.vercel.app).

One app with two games, built with Next.js, TypeScript, and Supabase:

- **GNP (Guess Number Position)** — a real-time number-guessing game for 2–20 players.
- **Bingo** — 75-ball, 5×5 B-I-N-G-O cards with a free center, at [/bingo](https://gnpapp.vercel.app/bingo).

## GNP — Guess Number Position Each player picks a secret 4-digit number with no repeated digits. In rotation mode each player guesses the next player's number (the last player guesses the first), taking turns until someone cracks their target. Every guess returns two clues:

- **Number** — how many guessed digits appear in the secret number.
- **Position** — how many of those digits are also in the correct place.

The first player to crack all four positions wins, with an equal-guesses finish: anyone with fewer guesses gets a final chance to crack their target too, so equal cracks draw.

## Features

- **Create a game for 2–20 players** and share the room code. In rotation mode each player guesses the next player's number, and rematch targets shuffle each time so everyone guesses someone new.
- **Join a game** with a room code, **resume after reload**, or **rejoin an active match** with the room code and the exact name you joined with.
- **Pass & Play** — two players, one phone, with pass-the-phone privacy screens.
- **Play vs AI**, with easy and hard difficulty modes. Hard mode filters every possible 4-digit combination against the clues it has received.
- **Head-to-head history** — wins, losses, and draws against each opponent, kept in your browser only.
- **Real-time multiplayer** powered by Supabase, including rooms, players, secrets, guesses, turns, and rematches.
- Animated interface built with Framer Motion and Lucide icons.
- Scoring logic covered by Vitest tests.

## Bingo

Classic 75-ball Bingo: every player gets a 5×5 card (B 1–15, I 16–30, N 31–45, G 46–60, O 61–75) with a free center. Balls are called one by one; the first complete row, column, or diagonal shouts BINGO. If two cards complete on the same calls, they share the win.

- **Online with friends** — create a room, share the `BNG-XXXX` code (up to 30 players). The host calls balls manually or with auto-call at three speeds; everyone sees the big current ball, recent calls, and the full 1–75 called board in sync. Cards are generated on the server and BINGO claims are validated in Supabase, so a false claim can't win. Rejoin an active game with the room code and the exact name you joined with, resume after reload, and play again with fresh cards.
- **Solo vs computer** — your card against 1–5 computer cards, with easy/normal/hard difficulty (how fast the computers shout BINGO).
- **Local, one device** — 2–4 named cards side by side on one phone or computer.
- **Auto-daub toggle** — numbers mark themselves, or switch it off and tap called numbers yourself.
- **Bingo record** — wins, losses, and draws kept in your browser only, like GNP's head-to-head history.
- Card generation, win detection (rows/columns/diagonals, false claims), and ball calling covered by Vitest tests.

## Tech stack

- [Next.js](https://nextjs.org) (App Router)
- [React](https://react.dev)
- [TypeScript](https://www.typescriptlang.org)
- [Tailwind CSS](https://tailwindcss.com)
- [Supabase](https://supabase.com) (database and real-time updates)
- [Framer Motion](https://www.framer.com/motion/)
- [Vitest](https://vitest.dev)

## Getting started

### 1. Install dependencies

```bash
npm install
```

### 2. Set up Supabase

Create a Supabase project, then run the SQL in `supabase_schema.sql` (GNP) and `supabase_bingo.sql` (Bingo) in the Supabase SQL editor. To enable real-time updates for GNP, also run `enable_realtime.sql` (the Bingo migration enables its own realtime).

Create a `.env.local` file in the project root:

```bash
NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Play vs AI, Solo Bingo, and Local Bingo work without Supabase, but creating and joining multiplayer games (GNP and Bingo) requires these variables.

### 3. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

```bash
npm run dev     # Start the development server
npm run build   # Create a production build
npm run start   # Start the production server
npm run lint    # Run ESLint
npx vitest run  # Run the game-logic tests
```

## Project structure

```text
app/          Routes: home (games lobby), GNP create/join/game room/vs-ai/pass-and-play, bingo hub/room/solo/local
components/   Game, Bingo, and UI components
lib/game/     GNP scoring, validation, AI, session resume, head-to-head history
lib/bingo/    Bingo card/win logic, browser-only sessions and win history
lib/supabase/ Supabase client
tests/        Vitest tests for GNP and Bingo logic
```

## Deployment

The app can be deployed for free on [Vercel](https://vercel.com) using the Hobby plan. Import this repository into Vercel, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as environment variables, and deploy. Vercel detects Next.js automatically, so no extra build configuration is needed.

## Author

Built by [Dawit Kumsa](https://github.com/dave8635).
