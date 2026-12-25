# GNP — Guess Number Position

**Think fast. Guess smarter.**

GNP (Guess Number Position) is a two-player number-guessing game built with Next.js, TypeScript, and Supabase. Each player picks a secret 4-digit number with no repeated digits, then players take turns guessing each other's number. Every guess returns two clues:

- **Number** — how many guessed digits appear in the secret number.
- **Position** — how many of those digits are also in the correct place.

The first player to crack all four positions wins.

## Features

- **Create a game** and share the room code with a friend.
- **Join a game** with a room code.
- **Play vs AI**, with easy and hard difficulty modes. Hard mode filters every possible 4-digit combination against the clues it has received.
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
app/          Routes: home, create, join, game room, and vs-ai
components/   Game and UI components
lib/game/     Scoring, validation, and AI logic
lib/supabase/ Supabase client
tests/        Vitest tests for the scoring logic
```

## Deployment

GNP can be deployed for free on [Vercel](https://vercel.com) using the Hobby plan. Import this repository into Vercel, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as environment variables, and deploy. Vercel detects Next.js automatically, so no extra build configuration is needed.

## Author

Built by [Dawit Kumsa](https://github.com/dave8635).
