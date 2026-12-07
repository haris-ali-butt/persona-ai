# PersonaAI

PersonaAI is a Next.js app with Vercel serverless routes for Groq chat. No separate Python backend or database is required.

## Deploy on Vercel

1. Import this repository into Vercel.
2. Set the project **Root Directory** to `frontend`.
3. Add `GROQ_API_KEY` to the Vercel project environment variables. `GROQ_MODEL` is optional.
4. Deploy with the Next.js preset and default build settings.

Never expose the Groq key using a `NEXT_PUBLIC_` variable. Anyone who can access a public deployment can use its chat quota; protect the deployment before sharing it broadly.

## Local development

On Windows, run `run_app.bat`. Or, in `frontend`, copy `.env.example` to `.env.local`, set `GROQ_API_KEY`, then run `npm install` and `npm run dev`.

The profiles in `frontend/personal_data.json` are built in. The app reads the `users` object from that file and lets users select one of those profiles; it does not create profiles in the browser. To add, replace, or remove profiles, edit the `users` object in `frontend/personal_data.json`.

Profile definitions come from `personal_data.json`. Saved memories and conversation history are kept in browser local storage, and profile context is sent to Groq when chatting. This app does not provide accounts or cross-device sync.
