# Lovely Weather We're Having

**The room decides London's weather.** Pick a faction (**Rain**, **Fog**, or **Sun**), cast weather from your phone onto a shared monochrome sodium-amber London skyline, watch the city transform in real time from the room's last 60 seconds of casts, and compare the room's verdict against actual live London weather.

An interactive homage to Olafur Eliasson's *The Weather Project* (Tate Modern, 2003), built for **Supabase Builder Day London**.

## Live Demo

- **Interactive Mobile / Web View**: https://lovely-weather-london.vercel.app/
- **Big Screen Stage Mode** (QR code + 30-second battle + Big Ben verdict): https://lovely-weather-london.vercel.app/?screen
- **Audience Stage-Sync Mode** (auto-mutes phone soundtrack for room PA): https://lovely-weather-london.vercel.app/?stage=1
- **Visual & Audio Tuning Drawer**: https://lovely-weather-london.vercel.app/?tune

## Supabase Features Used

Hosted in **`eu-west-2` (London)** for minimal venue latency:

1. **Anonymous Auth** — Silent background `signInAnonymously()` so every visitor can immediately cast weather with a verified `auth.uid()` and zero login friction.
2. **Postgres Database + Row Level Security** — `public.casts` table (`supabase/migrations/20261210191500_create_casts_table.sql`) indexed on `created_at desc`, with RLS allowing public `SELECT` (`anon`, `authenticated`) and ownership-checked `INSERT` (`(select auth.uid()) = user_id` for `authenticated` anonymous sessions).
3. **Realtime (`postgres_changes`)** — Subscribes to `INSERT` events on `public.casts` (added to `supabase_realtime` publication) for sub-second cross-device synchronization across phones and the big screen, with 60-second rolling decay.
4. **Edge Functions (`london-weather`)** — Deno Edge Function (`supabase/functions/london-weather/index.ts`) querying live Open-Meteo London weather with a 3-minute cache and mapping conditions into deadpan British forecasts (`Spitting`, `Pea-souper`, `Miserably grey`, `Scorchio`). Automatically drives the scene whenever the room has 0 casts in the last minute.

## Highlights

- **Strict Sodium-Lamp Monochrome Canvas 2D**: London skyline silhouettes (Big Ben & Palace of Westminster, rotating London Eye, Tate Modern chimney, St Paul's Cathedral, The Gherkin, The Shard), horizontal-slice wave reflections on the Thames, Victorian lampposts, swaying London Plane trees, and progressive living worlds starting at 18% (duck empire & inverting umbrellas in Rain, ghost ships & searchlights in Fog, bird flocks, rowing shells & Tate Modern embankment crowd in Sun).
- **100% Web Audio Real-Time Synth**: Fixed-tempo (86 BPM) *London Bridge Is Falling Down* music-box loop modulated live by weather (window lowpass & distant thunder, 4.4s convolution fog reverb & Thames foghorn, sun chord pads & harmonic shimmer), high-density crowd glitch-shatter protection (`18 voices/sec` cap + `DynamicsCompressor`), and Big Ben metallic bell strike.
- **Opt-in iPhone Sensors**: Low-frequency (`<350Hz`) wind-shear breath-to-fog microphone detection (with 1-second venue noise-floor calibration) and `DeviceMotionEvent` shake-to-rain directional tilt.

## Local Development

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Create `.env.local` from `.env.example` using your Supabase project URL and publishable key (never use a service role key in client code):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
   ```
3. Enable **Anonymous sign-ins** in Supabase Dashboard → Authentication → Sign In / Providers, apply `supabase/migrations/20261210191500_create_casts_table.sql`, and deploy `supabase/functions/london-weather/index.ts`.
4. Run the development server:
   ```bash
   npm run dev
   ```
