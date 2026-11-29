<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/695ddbfe-331f-4861-953c-8b4467b7efa5

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in `.env.local` or `.env` to your Gemini API key
3. Run the app:
   `npm run dev`

## Free hobby hosting with Render

The app's Express server serves both the built UI and `/api/ai/*`, so Render can host them together without Firebase Cloud Functions. Firebase can continue storing sign-ins and user data.

1. Push this repository to a GitHub repo and create a new Blueprint on Render from that repo. Render will read `render.yaml` and create a Free web service.
2. Enter the existing `GEMINI_API_KEY` when Render asks for the secret. Never add it to the source code or a `VITE_` variable.
3. In Firebase Console → Authentication → Settings → Authorized domains, add the Render hostname (for example, `strideforge.onrender.com`) so Google sign-in accepts the new app URL.

`GEMINI_SEARCH_ENABLED` is false by default so free Gemini API keys can generate estimates without requesting Search grounding. Search grounding can be enabled by setting it to `true` only if the Gemini project has access; it can have separate usage limits or charges.

Render Free is intended for hobby projects. It sleeps after 15 minutes without traffic; waking it can take about a minute. It also has monthly usage and bandwidth limits. Firebase remains the persistent store, so Render's temporary filesystem is not used for user data.

## Deploy to Firebase Hosting

Firebase Hosting forwards `/api/**` to the `api` Cloud Function so Gemini keys stay on the server.
For the first deployment, install the function dependencies, set the server secret, and deploy both:

```sh
npm --prefix functions install
firebase functions:secrets:set GEMINI_API_KEY --project fitness-tracker-a1244
firebase deploy --only firestore:ai-studio-strideforge-695ddbfe-331f-4861-953c-8b4467b7efa5,functions,hosting --project fitness-tracker-a1244
```

The secret command prompts for the key; use the existing Gemini key there instead of committing it or sharing it in chat. Firebase Cloud Functions deployment requires a billing-enabled Firebase project.
