# Lovely Weather London

**The room decides London's weather.** Pick a faction (**Rain**, **Fog**, or **Sun**), cast weather from your phone onto a shared monochrome sodium-amber London skyline, watch the city transform in real time from the room's last 60 seconds of casts, and compare the room's verdict against actual live London weather.

An interactive homage to Olafur Eliasson's *The Weather Project* (Tate Modern, 2003), built for **Supabase Builder Day London**.

## Demo Video

https://github.com/user-attachments/assets/4ef514aa-28dd-4155-9904-f446834ae044

## Live Demo

- **Master Stage / Interactive View** (desktop shows scannable QR code out of the box; phones control the sky in real time): https://lovely-weather-london.vercel.app/
- **Clean Big Screen Mode** (hides touch buttons for auditorium projection): https://lovely-weather-london.vercel.app/?screen
- **Audience Phone Stage-Sync Mode** (QR destination — auto-mutes phone soundtrack so the stage PA owns the master mix): https://lovely-weather-london.vercel.app/?stage=1
- **Visual & Audio Tuning Drawer**: https://lovely-weather-london.vercel.app/?tune

## Supabase Features Used

Hosted in **`eu-west-2` (London)** for minimal venue latency:

1. **Anonymous Auth** — Silent background `signInAnonymously()` so every audience member immediately casts weather with a verified `auth.uid()` and zero login friction.
2. **Postgres Database + Row Level Security** — Two RLS-protected tables:
   - `public.casts` (`supabase/migrations/20261210191500_create_casts_table.sql`): 60-second rolling weather casts indexed on `created_at desc`, public `SELECT` (`anon`, `authenticated`) and ownership-checked `INSERT` (`(select auth.uid()) = user_id`).
   - `public.verdicts` (`supabase/migrations/20261210195500_create_verdicts_table.sql`): persists completed stage battle verdicts and tracks how many times London's weather has been overruled.
3. **Realtime (All Three Pillars on One Multiplexed Channel)**:
   - **Postgres Changes (`INSERT`)** — Sub-second weather synchronization across phones and the master screen.
   - **Presence** — Live `N online` counter as the audience scans the QR code.
   - **Broadcast** — Synchronizes the customizable battle countdown (default `60s`, editable right in the UI) and Big Ben verdict simultaneously across the master display and every connected phone.
4. **Edge Functions (`london-weather`)** — Deno Edge Function (`supabase/functions/london-weather/index.ts`) querying live Open-Meteo London weather with a 3-minute cache and deadpan British condition mapping (`Spitting`, `Pea-souper`, `Miserably grey`, `Scorchio`). Automatically mirrors real London when the room has 0 casts in the last minute.

## Highlights

- **Strict Sodium-Lamp Monochrome Canvas 2D (`hue = 35`)**: `globalCompositeOperation = 'screen'` across every light layer, offscreen `skylineCanvas` (Big Ben, 24-spoke London Eye, Tate Modern chimney, St Paul's, Gherkin, The Shard) with 36-strip horizontal wave-sliced Thames reflections, 58-layer solar water shimmer, Victorian lampposts, swaying London Plane trees, and progressive living worlds starting at 18% (7 duck families, crawling double-decker bus & inverting umbrellas in Rain; 6 searchlight ghost ships in Fog; 3 bird flocks, rowing sculls & 22 Tate Modern embankment spectators in Sun).
- **100% Web Audio Real-Time Synth**: Fixed-tempo (86 BPM) D-major *London Bridge Is Falling Down* loop with weather FX (rain window lowpass + 0.348s drip delay + thunder, fog 4.4s convolution reverb + 0.24 Hz LFO pitch drift + Thames fifth foghorn, sun 4-voice chord pad + high-octave shimmer), Big Ben church-bell partials, 18 voices/sec crowd glitch-shatter protection, and `?stage=1` anti-echo silence.
- **Opt-in iPhone Sensors**: Low-frequency (`<350Hz`) breath-to-fog microphone detection (1-second venue noise calibration) and `DeviceMotionEvent` shake-to-rain directional tilt.

## Local Development

1. Clone and install dependencies:
   ```bash
   npm install
   ```
2. Create `.env.local` from `.env.example` (never commit keys or use a service role key in client code):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
   ```
3. Enable **Anonymous sign-ins** in Supabase Dashboard → Authentication → Sign In / Providers, apply the migrations in `supabase/migrations/`, and deploy `supabase/functions/london-weather/index.ts`.
4. Start the dev server:
   ```bash
   npm run dev
   ```
