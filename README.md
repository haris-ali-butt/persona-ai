# PersonaAI

PersonaAI is a Next.js app with serverless routes for Groq chat. Profile and memory changes are stored locally in `frontend/personal_data.json` or in a private Vercel Blob store when deployed.

## Deploy on Vercel

1. Import this repository into Vercel.
2. Set the project **Root Directory** to `frontend`.
3. Add `GROQ_API_KEY` to the Vercel project environment variables. `GROQ_MODEL` is optional.
4. Create a **private Vercel Blob** store and connect it to the project’s Production and Preview environments.
5. Deploy with the Next.js preset and default build settings.

Never expose the Groq key using a `NEXT_PUBLIC_` variable. Anyone who can access a public deployment can use its chat quota; protect the deployment before sharing it broadly.

## Local development

On Windows, run `run_app.bat`. Or, in `frontend`, copy `.env.example` to `.env.local`, set `GROQ_API_KEY`, then run `npm install` and `npm run dev`.

Creating a profile or adding/deleting a memory while running locally writes the change to `frontend/personal_data.json`. On Vercel, the app seeds a private Blob file from `personal_data.json` and saves future changes there; Vercel cannot commit edits back into the Git repository. The Blob copy becomes authoritative after its first seed, so later source-file edits do not replace it. If Blob is not connected, profile and memory changes are saved in the current browser and copied to Blob the next time that browser opens the app after storage is connected.

The starting profiles in `frontend/personal_data.json` can be selected in the app. Use the **+** button beside the profile selector to create a profile with optional education, interests, and hobbies. Use the **×** button to delete the selected profile and its memories. To replace profiles, edit the `users` object in `frontend/personal_data.json`.

In local development, default profiles and memories come from `personal_data.json`. On Vercel, private Blob storage is used when connected; otherwise browser local storage is used as a fallback. Conversation history stays in browser local storage, and profile context is sent to Groq when chatting. This app does not provide accounts.
