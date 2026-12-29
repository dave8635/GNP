# GNP — Guess Number Position

**Think fast. Guess smarter.**

Play it live at [gnpapp.vercel.app](https://gnpapp.vercel.app).

GNP (Guess Number Position) is a real-time number-guessing game for 2–20 players, built with Next.js, TypeScript, and Supabase. Each player picks a secret 4-digit number with no repeated digits. In rotation mode each player guesses the next player's number (the last player guesses the first), taking turns until someone cracks their target. Every guess returns two clues:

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

Create a Supabase project, then run the SQL in `supabase_schema.sql` in the Supabase SQL editor. To enable real-time updates, also run `enable_realtime.sql`.

Create a `.env.local` file in the project root:

```bash
NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

The Play vs AI mode works without Supabase, but creating and joining multiplayer games requires these variables.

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
npx vitest run  # Run the scoring tests
```

## Project structure

```text
app/          Routes: home, create, join, game room, vs-ai, and pass-and-play
components/   Game and UI components
lib/game/     Scoring, validation, and AI logic
lib/supabase/ Supabase client
tests/        Vitest tests for the scoring logic
```

## Deployment

GNP can be deployed for free on [Vercel](https://vercel.com) using the Hobby plan. Import this repository into Vercel, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as environment variables, and deploy. Vercel detects Next.js automatically, so no extra build configuration is needed.

## Author

Built by [Dawit Kumsa](https://github.com/dave8635).
