# ⚡ Sweeyam Frontend Dashboard (React + Vite)

Modern React single-page application for the **Sweeyam Autonomous Observability & AI Code Repair** platform.

## Available Scripts

In the `app/frontend` directory:

### `npm run dev`
Runs the app in development mode with Hot Module Replacement (HMR) on **[http://localhost:5173](http://localhost:5173)**.
All `/api` requests are automatically proxied to the backend on `http://localhost:4001`.

### `npm run build`
Builds the app for production to the `dist` folder.
The backend Express server (`app/backend/src/server.js`) automatically serves this compiled build when running on `http://localhost:4001`.

### `npm run preview`
Locally preview the production build output.
