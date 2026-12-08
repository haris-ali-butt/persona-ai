# PersonaAI

PersonaAI is a Next.js app with serverless routes for Groq chat. Local profile and memory changes are saved in `frontend/personal_data.json`; deployed editing needs persistent storage.

## Deploy on Vercel

1. Import this repository into Vercel.
2. Set the project **Root Directory** to `frontend`.
3. Add `GROQ_API_KEY` to the Vercel project environment variables. `GROQ_MODEL` is optional.
4. Deploy with the Next.js preset and default build settings.

Never expose the Groq key using a `NEXT_PUBLIC_` variable. Anyone who can access a public deployment can use its chat quota; protect the deployment before sharing it broadly.

## Local development

On Windows, run `run_app.bat`. Or, in `frontend`, copy `.env.example` to `.env.local`, set `GROQ_API_KEY`, then run `npm install` and `npm run dev`.

Creating a profile or adding/deleting a memory while running locally writes the change to `frontend/personal_data.json`. Vercel deployments cannot persist edits to bundled files; hosted profile and memory editing needs a writable database or storage service.

The starting profiles in `frontend/personal_data.json` can be selected in the app. Use the **+** button beside the profile selector to create a profile with optional education, interests, and hobbies. To replace or remove profiles, edit the `users` object in `frontend/personal_data.json`.

Profile definitions and saved memories come from `personal_data.json`. Conversation history is kept in browser local storage, and profile context is sent to Groq when chatting. This app does not provide accounts or cross-device sync.
