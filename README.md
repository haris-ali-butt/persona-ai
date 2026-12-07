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

The fictional profiles in `personal_data.json` can be imported together from the profile dialog.

Profiles, memories, and conversation history are kept in browser local storage. The profile dialog can import `personal_data.json` locally; profile context is sent to Groq when chatting. This app does not provide accounts or cross-device sync.
